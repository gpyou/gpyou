package registry

import (
    "io"
    "log/slog"
    "testing"
    "time"

    miniredis "github.com/alicebob/miniredis/v2"
    "github.com/gpyou/relay/internal/types"
)

// TestRedisCacheTTLFiltering verifies that the Redis-backed registry respects per-model
// TTL for cache entries and filters out stale items in Snapshot.
func TestRedisCacheTTLFiltering(t *testing.T) {
    mr, err := miniredis.Run()
    if err != nil { t.Fatalf("miniredis: %v", err) }
    defer mr.Close()

    logger := slog.New(slog.NewTextHandler(io.Discard, nil))
    // miniredis truncates TTLs below 1s; use 1s TTL
    rr, err := NewRedisRegistry(logger, RedisConfig{Addr: mr.Addr(), Prefix: "tt"}, 1*time.Second)
    if err != nil { t.Fatalf("NewRedisRegistry: %v", err) }
    defer rr.Close()

    // Advertise a cached model
    rr.Upsert(types.Heartbeat{ProviderID: "p1", ProviderURL: "http://p1", MaxConcurrency: 1, Cache: types.CacheInfo{BaseModels: []string{"Foo"}}})
    snap := rr.Snapshot()
    if p := snap["p1"]; p == nil || len(p.HB.Cache.BaseModels) != 1 || p.HB.Cache.BaseModels[0] != "foo" {
        t.Fatalf("expected cache [foo], got %+v", p)
    }

    // Fast-forward time beyond TTL and ensure snapshot filters the stale entry
    mr.FastForward(2 * time.Second)
    snap2 := rr.Snapshot()
    if p := snap2["p1"]; p == nil || len(p.HB.Cache.BaseModels) != 0 {
        t.Fatalf("expected empty cache after ttl, got %+v", p)
    }
}
