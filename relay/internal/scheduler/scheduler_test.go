// relay/internal/scheduler/scheduler_test.go
package scheduler

import (
	"errors"
	"log/slog"
	"testing"
	"time"

	"github.com/gpyou/relay/internal/config"
	"github.com/gpyou/relay/internal/leases"
	"github.com/gpyou/relay/internal/registry"
	"github.com/gpyou/relay/internal/types"
)

func TestScorePrefersCacheAndRegion(t *testing.T) {
	reg := registry.NewRegistry(slog.Default(), 30*time.Second)
	ls := leases.NewStore(180 * time.Second)
	s := NewScheduler(slog.Default(), reg, ls, config.ScoreWeights{}, "eu", false, 300*time.Millisecond)

	reg.Upsert(types.Heartbeat{
		ProviderID:     "A",
		ProviderURL:    "http://a",
		Region:         "eu",
		PerfNorm:       1.0,
		MaxConcurrency: 1,
		Cache:          types.CacheInfo{BaseModels: []string{"qwen"}},
	})
	reg.Upsert(types.Heartbeat{
		ProviderID:     "B",
		ProviderURL:    "http://b",
		Region:         "us",
		PerfNorm:       1.0,
		MaxConcurrency: 1,
		Cache:          types.CacheInfo{BaseModels: []string{}},
	})
	resp, ok := s.ScheduleChat(types.ScheduleChatRequest{
		Kind: "llm.chat", Model: "qwen", Region: "eu", CacheKeys: []string{"qwen"},
	})
	if !ok {
		t.Fatal("no candidate")
	}
	if resp.Primary.ProviderID != "A" {
		t.Fatalf("expected A, got %s", resp.Primary.ProviderID)
	}
}

func TestScheduleChatRandFailure(t *testing.T) {
	reg := registry.NewRegistry(slog.Default(), 30*time.Second)
	ls := leases.NewStore(180 * time.Second)
	s := NewScheduler(slog.Default(), reg, ls, config.ScoreWeights{}, "eu", false, 300*time.Millisecond)

	reg.Upsert(types.Heartbeat{
		ProviderID:     "A",
		ProviderURL:    "http://a",
		Region:         "eu",
		MaxConcurrency: 1,
	})

	orig := randRead
	randRead = func([]byte) (int, error) { return 0, errors.New("rand fail") }
	defer func() { randRead = orig }()

	if _, ok := s.ScheduleChat(types.ScheduleChatRequest{Kind: "llm.chat"}); ok {
		t.Fatalf("expected failure")
	}
}
