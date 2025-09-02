package main

import (
    "context"
    "fmt"
    "log/slog"
    "net/http"
    "os"
    "os/signal"
    "syscall"
    "time"

    "github.com/gpyou/relay/internal/config"
    "github.com/gpyou/relay/internal/httpserver"
    "github.com/gpyou/relay/internal/leases"
    "github.com/gpyou/relay/internal/ha"
    "github.com/gpyou/relay/internal/registry"
    "github.com/gpyou/relay/internal/scheduler"
    redis "github.com/redis/go-redis/v9"
)

func main() {
	cfg := config.FromEnv()

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: cfg.LogLevel}))
	slog.SetDefault(logger)

    // Registry backend selection
    var reg registry.Store
    if cfg.RegistryBackend == "redis" {
        rr, err := registry.NewRedisRegistry(logger, registry.RedisConfig{
            Addr:     cfg.RedisAddr,
            Username: cfg.RedisUsername,
            Password: cfg.RedisPassword,
            DB:       cfg.RedisDB,
            Prefix:   cfg.RedisPrefix,
        }, cfg.HeartbeatTTL)
        if err != nil {
            logger.Error("failed to init redis registry, falling back to memory", "err", err)
            reg = registry.NewRegistry(logger, cfg.HeartbeatTTL)
        } else {
            reg = rr
        }
    } else {
        reg = registry.NewRegistry(logger, cfg.HeartbeatTTL)
    }
    var ls leases.StoreIface
    if cfg.LeasesBackend == "redis" {
        rls, err := leases.NewRedisStore(leases.RedisConfig{
            Addr:     cfg.RedisAddr,
            Username: cfg.RedisUsername,
            Password: cfg.RedisPassword,
            DB:       cfg.RedisDB,
            Prefix:   firstNonEmpty(cfg.LeasesPrefix, cfg.RedisPrefix),
        }, cfg.LeaseTTL)
        if err != nil {
            logger.Error("failed to init redis leases, using memory", "err", err)
            ls = leases.NewStore(cfg.LeaseTTL)
        } else {
            ls = rls
        }
    } else {
        ls = leases.NewStore(cfg.LeaseTTL)
    }
    sched := scheduler.NewScheduler(logger, reg, ls, cfg.ScoreWeights, cfg.Region, cfg.EnableHedging, cfg.HedgeAfter)

    mux := httpserver.New(logger, cfg, reg, sched, ls)

	srv := &http.Server{
		Addr:              fmt.Sprintf("%s:%d", cfg.Bind, cfg.Port),
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       90 * time.Second,
	}

    // Leader election (optional, defaults to enabled for redis registry)
    var leaderCancel context.CancelFunc
    if cfg.LeaderElection && cfg.RegistryBackend == "redis" {
        key := cfg.LeaderKey
        if key == "" { key = cfg.RedisPrefix + ":leader" }
        cli := redis.NewClient(&redis.Options{ Addr: cfg.RedisAddr, Username: cfg.RedisUsername, Password: cfg.RedisPassword, DB: cfg.RedisDB })
        ctx, cancel := context.WithCancel(context.Background())
        leaderCancel = cancel
        ld, err := ha.NewLeader(logger, cli, key, cfg.LeaderTTL, func(){ mux.SetReadonly(false) }, func(){ mux.SetReadonly(true) })
        if err != nil {
            logger.Error("leader init failed", "err", err)
        } else {
            logger.Info("leader election enabled", "key", key, "ttl", cfg.LeaderTTL)
            go ld.Start(ctx)
        }
    }

    go func() {
        logger.Info("relay starting", "addr", srv.Addr, "region", cfg.Region, "backend", cfg.RegistryBackend, "readonly", cfg.Readonly)
        if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
            logger.Error("server error", "err", err)
            os.Exit(1)
        }
    }()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	logger.Info("shutting down")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
    _ = srv.Shutdown(ctx)
    reg.Close()
    ls.Close()
    if leaderCancel != nil { leaderCancel() }
}

// local helper; avoid import churn
func firstNonEmpty(a, b string) string { if a != "" { return a }; return b }
