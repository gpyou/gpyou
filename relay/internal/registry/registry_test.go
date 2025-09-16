package registry

import (
	"bytes"
	"io"
	"log/slog"
	"runtime/pprof"
	"strings"
	"testing"
	"time"

	"github.com/gpyou/relay/internal/types"
)

func TestRegistryCloseStopsGC(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	r := NewRegistry(logger, time.Second)
	// Allow goroutine to start
	time.Sleep(10 * time.Millisecond)
	if countRegistryGC() == 0 {
		t.Fatalf("gc goroutine not running")
	}
	r.Close()
	// Allow goroutine to exit
	time.Sleep(10 * time.Millisecond)
	if countRegistryGC() != 0 {
		t.Fatalf("gc goroutine still running after close")
	}
}

func countRegistryGC() int {
	p := pprof.Lookup("goroutine")
	var buf bytes.Buffer
	_ = p.WriteTo(&buf, 1)
	return strings.Count(buf.String(), "registry.(*Registry).gc")
}
func TestRegistryExpiry(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	r := &Registry{byID: make(map[string]*Provider), logger: logger, ttl: 50 * time.Millisecond}
	r.ticker = time.NewTicker(10 * time.Millisecond)
	r.done = make(chan struct{})
	go r.gc()
	defer r.Close()

	r.Upsert(types.Heartbeat{ProviderID: "p1", ProviderURL: "http://p1", MaxConcurrency: 1})
	if r.Size() != 1 {
		t.Fatalf("expected size 1 got %d", r.Size())
	}
	time.Sleep(150 * time.Millisecond)
	if r.Size() != 0 {
		t.Fatalf("expected registry empty after expiry, got %d", r.Size())
	}
}

func TestRegistryCandidates(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	r := NewRegistry(logger, time.Minute)
	defer r.Close()

	gpu := []types.GPU{{Name: "gpu", VRAMGB: 24}}
	r.Upsert(types.Heartbeat{ProviderID: "good", ProviderURL: "http://good", MaxConcurrency: 2, Capabilities: []string{"llm"}, Region: "us", AvailableVRAM: 16, GPUs: gpu})
	r.Upsert(types.Heartbeat{ProviderID: "badcap", ProviderURL: "http://bad", MaxConcurrency: 2, Capabilities: []string{"whisper"}, Region: "us", AvailableVRAM: 16, GPUs: gpu})
	r.Upsert(types.Heartbeat{ProviderID: "badreg", ProviderURL: "http://badreg", MaxConcurrency: 2, Capabilities: []string{"llm"}, Region: "eu", AvailableVRAM: 16, GPUs: gpu})
	r.Upsert(types.Heartbeat{ProviderID: "lowvram", ProviderURL: "http://low", MaxConcurrency: 2, Capabilities: []string{"llm"}, Region: "us", AvailableVRAM: 2, GPUs: gpu})
	r.Upsert(types.Heartbeat{ProviderID: "busy", ProviderURL: "http://busy", MaxConcurrency: 1, Capabilities: []string{"llm"}, Region: "us", AvailableVRAM: 16, RunningJobs: 1, GPUs: gpu})
	r.Upsert(types.Heartbeat{ProviderID: "nourl", ProviderURL: "", MaxConcurrency: 1, Capabilities: []string{"llm"}, Region: "us", AvailableVRAM: 16, GPUs: gpu})

	cands := r.Candidates("llm", "us", 4, 1)
	if len(cands) != 1 || cands[0].HB.ProviderID != "good" {
		t.Fatalf("unexpected candidates: %+v", cands)
	}
	if c2 := r.Candidates("llm", "us", 4, 2); len(c2) != 0 {
		t.Fatalf("expected no 2-GPU candidates, got %+v", c2)
	}
}

func TestCacheTTLNormalization(t *testing.T) {
    logger := slog.New(slog.NewTextHandler(io.Discard, nil))
    r := &Registry{byID: make(map[string]*Provider), logger: logger, ttl: 50 * time.Millisecond}
    r.ticker = time.NewTicker(10 * time.Millisecond)
    r.done = make(chan struct{})
    go r.gc()
    defer r.Close()

    // First heartbeat advertises model A
    r.Upsert(types.Heartbeat{ProviderID: "p1", ProviderURL: "http://p1", MaxConcurrency: 1, Cache: types.CacheInfo{BaseModels: []string{"A"}}})
    snap := r.Snapshot()
    if got := snap["p1"].HB.Cache.BaseModels; len(got) != 1 || strings.ToLower(got[0]) != "a" {
        t.Fatalf("expected cache [a], got %+v", got)
    }
    // Wait past TTL without re-advertising; cache entry should drop
    time.Sleep(60 * time.Millisecond)
    r.Upsert(types.Heartbeat{ProviderID: "p1", ProviderURL: "http://p1", MaxConcurrency: 1})
    snap2 := r.Snapshot()
    if got := snap2["p1"].HB.Cache.BaseModels; len(got) != 0 {
        t.Fatalf("expected cache to expire, got %+v", got)
    }
}
