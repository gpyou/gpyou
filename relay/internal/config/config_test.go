package config

import (
	"log/slog"
	"testing"
	"time"
)

func TestFromEnvMalformedScoreWeights(t *testing.T) {
	t.Setenv("SCORE_WEIGHTS", "{")
	cfg := FromEnv()
	if cfg.ScoreWeights != defaultWeights() {
		t.Fatalf("expected default weights on malformed input, got %+v", cfg.ScoreWeights)
	}
}

func TestFromEnvScoreWeightsClamp(t *testing.T) {
	t.Setenv("SCORE_WEIGHTS", `{"cache": -0.2, "priority": 1.5}`)
	cfg := FromEnv()
	if cfg.ScoreWeights.Cache != 0 {
		t.Fatalf("expected cache weight clamped to 0, got %v", cfg.ScoreWeights.Cache)
	}
	if cfg.ScoreWeights.Priority != 1 {
		t.Fatalf("expected priority weight clamped to 1, got %v", cfg.ScoreWeights.Priority)
	}
}

func TestFromEnvParsing(t *testing.T) {
	t.Setenv("GO_BIND", "127.0.0.1")
	t.Setenv("GO_PORT", "8081")
	t.Setenv("GO_REGION", "us-east")
	t.Setenv("LEASE_TTL_SECONDS", "300")
	t.Setenv("HEARTBEAT_TTL_SECONDS", "60")
	t.Setenv("ENABLE_HEDGING", "false")
	t.Setenv("HEDGE_AFTER_MS", "1500")
	t.Setenv("LOG_LEVEL", "debug")
	t.Setenv("SCORE_WEIGHTS", `{"cache":0.1}`)

	cfg := FromEnv()
	if cfg.Bind != "127.0.0.1" || cfg.Port != 8081 || cfg.Region != "us-east" {
		t.Fatalf("basic fields not parsed: %+v", cfg)
	}
	if cfg.LeaseTTL != 300*time.Second || cfg.HeartbeatTTL != 60*time.Second {
		t.Fatalf("ttl parsing failed: %+v", cfg)
	}
	if cfg.EnableHedging || cfg.HedgeAfter != 1500*time.Millisecond {
		t.Fatalf("hedge config wrong: %+v", cfg)
	}
	if cfg.LogLevel != slog.LevelDebug {
		t.Fatalf("expected debug level, got %v", cfg.LogLevel)
	}
	if cfg.ScoreWeights.Cache != 0.1 {
		t.Fatalf("expected cache weight 0.1 got %v", cfg.ScoreWeights.Cache)
	}
}
