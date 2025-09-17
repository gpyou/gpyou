package registry

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/gpyou/relay/internal/types"
	redis "github.com/redis/go-redis/v9"
)

// RedisRegistry is a Redis-backed implementation of the provider registry.
//
// Keys (prefix configurable, default "relay"):
//   - <pfx>:providers            Set of provider IDs (superset; entries may be stale)
//   - <pfx>:prov:<id>            JSON(types.Heartbeat) with TTL = heartbeat TTL
//   - <pfx>:prov:<id>:inuse      Integer, provisional assignments; TTL aligned to heartbeat TTL
//   - <pfx>:prov:<id>:ewma       Float64 as string; no TTL (optional), refreshed on heartbeats
//
// We treat expiry of <pfx>:prov:<id> as liveness signal. Snapshot/Candidates skip
// missing or expired providers.
type RedisRegistry struct {
    log    *slog.Logger
    cli    *redis.Client
    prefix string
    ttl    time.Duration
}

type RedisConfig struct {
	Addr     string
	Username string
	Password string
	DB       int
	Prefix   string
}

func NewRedisRegistry(l *slog.Logger, rc RedisConfig, hbTTL time.Duration) (*RedisRegistry, error) {
	if rc.Prefix == "" {
		rc.Prefix = "relay"
	}
	cli := redis.NewClient(&redis.Options{
		Addr:     rc.Addr,
		Username: rc.Username,
		Password: rc.Password,
		DB:       rc.DB,
	})
	// quick ping to validate config (non-fatal if fails; Ready() will report)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := cli.Ping(ctx).Err(); err != nil {
		l.Warn("redis ping failed", "err", err)
	}
	return &RedisRegistry{log: l, cli: cli, prefix: rc.Prefix, ttl: hbTTL}, nil
}

func (r *RedisRegistry) keyProv(id string) string { return fmt.Sprintf("%s:prov:%s", r.prefix, id) }
func (r *RedisRegistry) keyProvInUse(id string) string {
	return fmt.Sprintf("%s:prov:%s:inuse", r.prefix, id)
}
func (r *RedisRegistry) keyProvEWMA(id string) string {
    return fmt.Sprintf("%s:prov:%s:ewma", r.prefix, id)
}
func (r *RedisRegistry) keyProvCacheSet(id string) string {
    return fmt.Sprintf("%s:prov:%s:cset", r.prefix, id)
}
func (r *RedisRegistry) keyProvCacheItem(id, model string) string {
    // model already expected to be lowercased by callers
    return fmt.Sprintf("%s:prov:%s:cache:%s", r.prefix, id, model)
}
func (r *RedisRegistry) keySet() string { return fmt.Sprintf("%s:providers", r.prefix) }

func (r *RedisRegistry) Upsert(hb types.Heartbeat) {
    ctx := context.Background()
    // store heartbeat JSON w/ TTL
    raw, _ := json.Marshal(hb)
    if err := r.cli.Set(ctx, r.keyProv(hb.ProviderID), raw, r.ttl).Err(); err != nil {
        r.log.Error("redis set provider", "err", err)
    }
    // ensure membership in provider set
    if err := r.cli.SAdd(ctx, r.keySet(), hb.ProviderID).Err(); err != nil {
        r.log.Warn("redis sadd provider", "err", err)
    }
    // refresh inuse TTL to keep it in step with presence (avoid orphan negative)
    _ = r.cli.Expire(ctx, r.keyProvInUse(hb.ProviderID), r.ttl).Err()

    // Update cache inventory with per-entry TTLs
    // Maintain a set of candidate models for introspection, and per-model keys with TTL
    for _, m := range hb.Cache.BaseModels {
        mm := strings.ToLower(m)
        // best-effort; ignore errors individually
        _ = r.cli.SAdd(ctx, r.keyProvCacheSet(hb.ProviderID), mm).Err()
        _ = r.cli.Set(ctx, r.keyProvCacheItem(hb.ProviderID, mm), "1", r.ttl).Err()
    }
}

func (r *RedisRegistry) Close() { _ = r.cli.Close() }

func (r *RedisRegistry) Ready(ctx context.Context) error { return r.cli.Ping(ctx).Err() }

func (r *RedisRegistry) Snapshot() map[string]*Provider {
	ctx := context.Background()
	ids, err := r.cli.SMembers(ctx, r.keySet()).Result()
	if err != nil {
		r.log.Error("redis smembers", "err", err)
		return map[string]*Provider{}
	}
	out := make(map[string]*Provider, len(ids))
	for _, id := range ids {
		hbRaw, err := r.cli.Get(ctx, r.keyProv(id)).Bytes()
		if err != nil {
			// skip expired/missing
			continue
		}
        var hb types.Heartbeat
        if e := json.Unmarshal(hbRaw, &hb); e != nil {
            r.log.Warn("bad provider json", "id", id, "err", e)
            continue
        }
        // Reconstruct fresh cache set by intersecting candidate set with live item keys
        if members, e := r.cli.SMembers(ctx, r.keyProvCacheSet(id)).Result(); e == nil {
            fresh := make([]string, 0, len(members))
            for _, m := range members {
                if ok := r.cli.Exists(ctx, r.keyProvCacheItem(id, strings.ToLower(m))).Val(); ok > 0 {
                    fresh = append(fresh, strings.ToLower(m))
                } else {
                    // opportunistically prune dead members from the set
                    _ = r.cli.SRem(ctx, r.keyProvCacheSet(id), m).Err()
                }
            }
            hb.Cache.BaseModels = fresh
        }
        p := &Provider{HB: hb, LastSeen: time.Now()}
		if in, e := r.cli.Get(ctx, r.keyProvInUse(id)).Int(); e == nil {
			p.InUse = in
		}
		if ew, e := r.cli.Get(ctx, r.keyProvEWMA(id)).Result(); e == nil {
			if f, fe := strconv.ParseFloat(ew, 64); fe == nil {
				p.EWMAms = f
			}
		}
		out[id] = p
	}
	return out
}

func (r *RedisRegistry) Size() int { return len(r.Snapshot()) }

func (r *RedisRegistry) Candidates(kind, region string, minVRAM float64, minGPUs int) []*Provider {
	snap := r.Snapshot()
	out := make([]*Provider, 0, len(snap))
	for _, p := range snap {
		if !capable(p, kind) {
			continue
		}
		if region != "" && p.HB.Region != "" && !strings.EqualFold(region, p.HB.Region) {
			continue
		}
		if p.HB.AvailableVRAM < minVRAM {
			continue
		}
		if minGPUs > 0 {
			cnt := len(p.HB.GPUs)
			if cnt == 0 {
				cnt = 1
			}
			if cnt < minGPUs {
				continue
			}
		}
		if (p.HB.RunningJobs + p.InUse) >= p.HB.MaxConcurrency {
			continue
		}
		if p.HB.ProviderURL == "" {
			continue
		}
		out = append(out, p)
	}
	return out
}

func (r *RedisRegistry) IncUse(providerID string) {
	ctx := context.Background()
	if err := r.cli.Incr(ctx, r.keyProvInUse(providerID)).Err(); err != nil {
		r.log.Warn("redis incr inuse", "id", providerID, "err", err)
		return
	}
	// keep TTL renewed to avoid dangling keys
	_ = r.cli.Expire(ctx, r.keyProvInUse(providerID), r.ttl).Err()
}

func (r *RedisRegistry) DecUse(providerID string) {
	ctx := context.Background()
	// DECR; if negative, clamp to 0
	n, err := r.cli.Decr(ctx, r.keyProvInUse(providerID)).Result()
	if err != nil {
		r.log.Warn("redis decr inuse", "id", providerID, "err", err)
		return
	}
	if n < 0 {
		_ = r.cli.Set(ctx, r.keyProvInUse(providerID), 0, r.ttl).Err()
	} else {
		_ = r.cli.Expire(ctx, r.keyProvInUse(providerID), r.ttl).Err()
	}
}

func (r *RedisRegistry) UpdateEWMA(providerID string, obsMS int64, alpha float64) {
	if obsMS <= 0 {
		return
	}
	ctx := context.Background()
	key := r.keyProvEWMA(providerID)
	curStr, err := r.cli.Get(ctx, key).Result()
	if err != nil && err != redis.Nil {
		r.log.Warn("redis get ewma", "id", providerID, "err", err)
		return
	}
	if err == redis.Nil || curStr == "" {
		_ = r.cli.Set(ctx, key, fmt.Sprintf("%f", float64(obsMS)), 0).Err()
		return
	}
	cur, perr := strconv.ParseFloat(curStr, 64)
	if perr != nil {
		cur = float64(obsMS)
	} else {
		cur = alpha*float64(obsMS) + (1.0-alpha)*cur
	}
	_ = r.cli.Set(ctx, key, fmt.Sprintf("%f", cur), 0).Err()
}
