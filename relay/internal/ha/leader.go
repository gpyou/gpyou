package ha

import (
    "context"
    "crypto/rand"
    "encoding/hex"
    "fmt"
    "log/slog"
    "time"

    redis "github.com/redis/go-redis/v9"
)

// Leader manages a minimal Redis-backed leader election using SET NX with TTL.
// If leadership is held, it periodically renews the TTL using a compare-and-renew
// Lua script to avoid extending a lock it does not own.
type Leader struct {
    log   *slog.Logger
    cli   *redis.Client
    key   string
    id    string
    ttl   time.Duration
    onUp  func()
    onDown func()
}

// NewLeader creates a leader election instance. onUp is called when leadership is
// acquired; onDown is called when leadership is lost or context is canceled.
func NewLeader(l *slog.Logger, cli *redis.Client, key string, ttl time.Duration, onUp, onDown func()) (*Leader, error) {
    if key == "" {
        return nil, fmt.Errorf("leader key must not be empty")
    }
    id, err := newID()
    if err != nil { return nil, err }
    return &Leader{log: l, cli: cli, key: key, id: id, ttl: ttl, onUp: onUp, onDown: onDown}, nil
}

// Start runs the election loop until ctx is canceled.
func (l *Leader) Start(ctx context.Context) {
    // Try to acquire immediately, then tick.
    l.tryAcquire(ctx)
    tick := time.NewTicker(maxDuration(l.ttl/3, time.Second))
    defer tick.Stop()
    held := false
    for {
        select {
        case <-ctx.Done():
            if held {
                l.stepDown()
            }
            return
        case <-tick.C:
            if held {
                if l.renew(ctx) {
                    continue
                }
                // Lost leadership
                l.onLost()
                held = false
            }
            // Try acquire
            if l.tryAcquire(ctx) {
                held = true
            }
        }
    }
}

func (l *Leader) tryAcquire(ctx context.Context) bool {
    ok, err := l.cli.SetNX(ctx, l.key, l.id, l.ttl).Result()
    if err != nil { l.log.Warn("leader SetNX error", "err", err); return false }
    if ok {
        l.log.Info("acquired leadership", "key", l.key, "id", l.id)
        if l.onUp != nil { l.onUp() }
        return true
    }
    return false
}

// renew extends TTL if we still own the key.
func (l *Leader) renew(ctx context.Context) bool {
    const lua = `
        if redis.call('GET', KEYS[1]) == ARGV[1] then
            return redis.call('PEXPIRE', KEYS[1], ARGV[2])
        else
            return 0
        end`
    ms := int(l.ttl / time.Millisecond)
    res, err := l.cli.Eval(ctx, lua, []string{l.key}, l.id, ms).Result()
    if err != nil { l.log.Warn("leader renew error", "err", err); return false }
    // PEXPIRE returns 1 on success
    n, _ := asInt(res)
    if n == 1 { return true }
    return false
}

func (l *Leader) onLost() { l.log.Warn("lost leadership", "key", l.key, "id", l.id); if l.onDown != nil { l.onDown() } }
func (l *Leader) stepDown() { l.onLost() }

func asInt(v any) (int64, bool) {
    switch t := v.(type) {
    case int64:
        return t, true
    case int:
        return int64(t), true
    default:
        return 0, false
    }
}

func newID() (string, error) {
    b := make([]byte, 8)
    if _, err := rand.Read(b); err != nil { return "", err }
    return hex.EncodeToString(b), nil
}

func maxDuration(a, b time.Duration) time.Duration { if a > b { return a }; return b }

