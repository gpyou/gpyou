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

var gpu = []types.GPU{{Name: "gpu", VRAMGB: 24}}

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
		GPUs:           gpu,
	})
	reg.Upsert(types.Heartbeat{
		ProviderID:     "B",
		ProviderURL:    "http://b",
		Region:         "us",
		PerfNorm:       1.0,
		MaxConcurrency: 1,
		Cache:          types.CacheInfo{BaseModels: []string{}},
		GPUs:           gpu,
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
		GPUs:           gpu,
	})

	orig := randRead
	randRead = func([]byte) (int, error) { return 0, errors.New("rand fail") }
	defer func() { randRead = orig }()

	if _, ok := s.ScheduleChat(types.ScheduleChatRequest{Kind: "llm.chat"}); ok {
		t.Fatalf("expected failure")
	}
}

func TestHedgeAfterFromEWMA(t *testing.T) {
	reg := registry.NewRegistry(slog.Default(), 30*time.Second)
	ls := leases.NewStore(180 * time.Second)
	s := NewScheduler(slog.Default(), reg, ls, config.ScoreWeights{}, "eu", true, 300*time.Millisecond)

	// Seed provider with p95_ms which initializes EWMAms
	reg.Upsert(types.Heartbeat{
		ProviderID:     "A",
		ProviderURL:    "http://a",
		Region:         "eu",
		MaxConcurrency: 1,
		P95ms:          1000, // ms
		GPUs:           gpu,
	})
	resp, ok := s.ScheduleChat(types.ScheduleChatRequest{Kind: "llm.chat", Region: "eu"})
	if !ok {
		t.Fatal("no candidate")
	}
	if resp.HedgeAfterMS != 800 { // 0.8 * 1000, clamped to [200,1200]
		t.Fatalf("expected hedge_after_ms=800, got %d", resp.HedgeAfterMS)
	}

	// Low p95 should clamp to minimum 200ms
	reg.Upsert(types.Heartbeat{
		ProviderID:     "B",
		ProviderURL:    "http://b",
		Region:         "eu",
		MaxConcurrency: 1,
		P95ms:          100, // 0.8*100=80 < 200 -> 200
		GPUs:           gpu,
	})
	resp2, ok := s.ScheduleChat(types.ScheduleChatRequest{Kind: "llm.chat", Region: "eu"})
	if !ok {
		t.Fatal("no candidate")
	}
	if resp2.HedgeAfterMS < 200 {
		t.Fatalf("expected hedge_after_ms >= 200, got %d", resp2.HedgeAfterMS)
	}
}

func TestPricePenaltyPrefersCheaperLLM(t *testing.T) {
	reg := registry.NewRegistry(slog.Default(), 30*time.Second)
	ls := leases.NewStore(180 * time.Second)
	s := NewScheduler(slog.Default(), reg, ls, config.ScoreWeights{Price: 1}, "eu", false, 300*time.Millisecond)

	reg.Upsert(types.Heartbeat{
		ProviderID:          "cheap",
		ProviderURL:         "http://cheap",
		Region:              "eu",
		MaxConcurrency:      1,
		GPUs:                gpu,
		PriceUSDPer1kOutput: 0.05,
	})
	reg.Upsert(types.Heartbeat{
		ProviderID:          "expensive",
		ProviderURL:         "http://expensive",
		Region:              "eu",
		MaxConcurrency:      1,
		GPUs:                gpu,
		PriceUSDPer1kOutput: 0.10,
	})
	resp, ok := s.ScheduleChat(types.ScheduleChatRequest{Kind: "llm.chat", Region: "eu"})
	if !ok {
		t.Fatal("no candidate")
	}
	if resp.Primary.ProviderID != "cheap" {
		t.Fatalf("expected cheap provider, got %s", resp.Primary.ProviderID)
	}
}

func TestPricePenaltyPrefersCheaperStudio(t *testing.T) {
	reg := registry.NewRegistry(slog.Default(), 30*time.Second)
	ls := leases.NewStore(180 * time.Second)
	s := NewScheduler(slog.Default(), reg, ls, config.ScoreWeights{Price: 1}, "eu", false, 300*time.Millisecond)

	reg.Upsert(types.Heartbeat{
		ProviderID:     "cheap",
		ProviderURL:    "http://cheap",
		Region:         "eu",
		MaxConcurrency: 1,
		GPUs:           gpu,
		PriceUSDPerWU:  0.01,
	})
	reg.Upsert(types.Heartbeat{
		ProviderID:     "expensive",
		ProviderURL:    "http://expensive",
		Region:         "eu",
		MaxConcurrency: 1,
		GPUs:           gpu,
		PriceUSDPerWU:  0.02,
	})
	resp, ok := s.ScheduleChat(types.ScheduleChatRequest{Kind: "studio.image", Region: "eu"})
	if !ok {
		t.Fatal("no candidate")
	}
	if resp.Primary.ProviderID != "cheap" {
		t.Fatalf("expected cheap provider, got %s", resp.Primary.ProviderID)
	}
}
