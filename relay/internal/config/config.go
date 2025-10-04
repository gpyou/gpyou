package config

import (
	"encoding/json"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"
)

type ScoreWeights struct {
	Cache    float64 `json:"cache"`     // cache hit / model pack overlap (0..1)
	Priority float64 `json:"priority"`  // sponsored/standard/priority
	ETA      float64 `json:"eta"`       // queue ETA inverse (0..1)
	Latency  float64 `json:"latency"`   // EWMA inverse (0..1)
	PerfNorm float64 `json:"perf_norm"` // GPU perf normalization (0..1)
	Sticky   float64 `json:"sticky"`    // sticky lease bonus (0..1)
	Region   float64 `json:"region"`    // region match bonus (0..1)
	Price    float64 `json:"price"`     // price penalty (0..1)
}

func defaultWeights() ScoreWeights {
	return ScoreWeights{
		Cache: 0.30, Priority: 0.10, ETA: 0.15, Latency: 0.20,
		PerfNorm: 0.10, Sticky: 0.05, Region: 0.05, Price: 0.05,
	}
}

func (w *ScoreWeights) clamp() {
	clamp := func(name string, v float64) float64 {
		if v < 0 {
			slog.Warn("score weight below 0, clamping", "field", name, "value", v)
			return 0
		}
		if v > 1 {
			slog.Warn("score weight above 1, clamping", "field", name, "value", v)
			return 1
		}
		return v
	}
	w.Cache = clamp("cache", w.Cache)
	w.Priority = clamp("priority", w.Priority)
	w.ETA = clamp("eta", w.ETA)
	w.Latency = clamp("latency", w.Latency)
	w.PerfNorm = clamp("perf_norm", w.PerfNorm)
	w.Sticky = clamp("sticky", w.Sticky)
	w.Region = clamp("region", w.Region)
	w.Price = clamp("price", w.Price)
}

type Config struct {
	Bind          string
	Port          int
	Region        string
	LeaseTTL      time.Duration
	HeartbeatTTL  time.Duration
	ScoreWeights  ScoreWeights
	EnableHedging bool
	HedgeAfter    time.Duration
	LogLevel      slog.Level
	// HA/Scale
	RegistryBackend string // "memory" (default) or "redis"
	RedisAddr       string
	RedisUsername   string
	RedisPassword   string
	RedisDB         int
	RedisPrefix     string
	LeasesBackend   string // "memory" (default) or "redis"
	LeasesPrefix    string // optional, defaults to RedisPrefix when blank
	// If true, scheduling endpoints return 503 but heartbeats/metrics still work.
	Readonly bool
	// AllowAnonymousProviders permits provider endpoints to skip key auth.
	AllowAnonymousProviders bool
	// Leader election (Redis-backed)
	LeaderElection bool
	LeaderTTL      time.Duration
	LeaderKey      string

	// Gateway integration (for centralized lease persistence)
	GatewayBaseURL     string // e.g. http://gateway:8080
	GatewayInternalKey string // optional shared secret for internal calls
}

func FromEnv() Config {
	port := getenvInt("GO_PORT", 9090)
	lease := getenvInt("LEASE_TTL_SECONDS", 180)
	hb := getenvInt("HEARTBEAT_TTL_SECONDS", 30)
	hedgeMS := getenvInt("HEDGE_AFTER_MS", 300)
	lvl := slog.LevelInfo
	if os.Getenv("LOG_LEVEL") == "debug" {
		lvl = slog.LevelDebug
	}
	w := defaultWeights()
	if raw := os.Getenv("SCORE_WEIGHTS"); raw != "" {
		if err := json.Unmarshal([]byte(raw), &w); err != nil {
			slog.Warn("failed to parse SCORE_WEIGHTS, using defaults", "error", err)
			w = defaultWeights()
		} else {
			w.clamp()
		}
	}
	// Backend selection
	backend := getenv("REGISTRY_BACKEND", "memory")
	leasesBackend := getenv("LEASES_BACKEND", "memory")
	ro := os.Getenv("SCHEDULER_READONLY") == "true"
	redisDB := getenvInt("REDIS_DB", 0)
	// Leader election: default to enabled for redis registry unless explicitly disabled
	leaderEnv := os.Getenv("LEADER_ELECTION")
	leaderEnabled := false
	if leaderEnv == "" {
		leaderEnabled = strings.ToLower(backend) == "redis"
	} else {
		leaderEnabled = strings.ToLower(leaderEnv) != "false"
	}
	leaderTTL := getenvInt("LEADER_TTL_SECONDS", 10)
	leaderKey := getenv("LEADER_KEY", "")
	return Config{
		Bind:                    getenv("GO_BIND", "0.0.0.0"),
		Port:                    port,
		Region:                  getenv("GO_REGION", "auto"),
		LeaseTTL:                time.Duration(lease) * time.Second,
		HeartbeatTTL:            time.Duration(hb) * time.Second,
		ScoreWeights:            w,
		EnableHedging:           os.Getenv("ENABLE_HEDGING") != "false",
		HedgeAfter:              time.Duration(hedgeMS) * time.Millisecond,
		LogLevel:                lvl,
		RegistryBackend:         strings.ToLower(backend),
		RedisAddr:               getenv("REDIS_ADDR", ""),
		RedisUsername:           getenv("REDIS_USERNAME", ""),
		RedisPassword:           getenv("REDIS_PASSWORD", ""),
		RedisDB:                 redisDB,
		RedisPrefix:             getenv("REDIS_PREFIX", "relay"),
		LeasesBackend:           strings.ToLower(leasesBackend),
		LeasesPrefix:            getenv("LEASES_PREFIX", ""),
		Readonly:                ro,
		AllowAnonymousProviders: strings.ToLower(getenv("ALLOW_ANONYMOUS_PROVIDERS", "false")) == "true",
		LeaderElection:          leaderEnabled,
		LeaderTTL:               time.Duration(leaderTTL) * time.Second,
		LeaderKey:               leaderKey,
		GatewayBaseURL:          getenv("GATEWAY_BASE_URL", ""),
		GatewayInternalKey:      getenv("GATEWAY_INTERNAL_TOKEN", ""),
	}
}

func getenv(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
func getenvInt(k string, d int) int {
	if v := os.Getenv(k); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return d
}
