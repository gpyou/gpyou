// relay/internal/registry/registry.go
package registry

import (
    "context"
    "log/slog"
    "maps"
    "slices"
    "strings"
    "sync"
    "time"

    "github.com/gpyou/relay/internal/types"
    "github.com/gpyou/relay/internal/metrics"
)

type Provider struct {
    HB       types.Heartbeat
    LastSeen time.Time
    // Learned metrics
    EWMAms float64
    InUse  int
    // Cache inventory timestamps (per-key TTL)
    cacheLast map[string]time.Time
}

type Registry struct {
	mu     sync.RWMutex
	byID   map[string]*Provider
	logger *slog.Logger
	ttl    time.Duration
	ticker *time.Ticker
	done   chan struct{}
}

func NewRegistry(l *slog.Logger, heartbeatTTL time.Duration) *Registry {
	r := &Registry{byID: make(map[string]*Provider), logger: l, ttl: heartbeatTTL}
	r.ticker = time.NewTicker(5 * time.Second)
	r.done = make(chan struct{})
	go r.gc()
	return r
}

func (r *Registry) Upsert(hb types.Heartbeat) {
    now := time.Now()
    r.mu.Lock()
    defer r.mu.Unlock()
	// Normalize legacy heartbeats that send single `gpu` instead of `gpus`
	if len(hb.GPUs) == 0 && hb.GPU != nil {
		hb.GPUs = []types.GPU{*hb.GPU}
	}
    p := r.byID[hb.ProviderID]
    if p == nil {
        p = &Provider{cacheLast: make(map[string]time.Time)}
        // Count provider joins
        metrics.ProviderJoinTotal.WithLabelValues(strings.ToLower(hb.Region)).Inc()
    }
	// Seed EWMA if provided and not set
	if p.EWMAms <= 0 && hb.P95ms > 0 {
		p.EWMAms = hb.P95ms
	}
    // Update cache TTLs based on advertised base models
    if p.cacheLast == nil { p.cacheLast = make(map[string]time.Time) }
    for _, m := range hb.Cache.BaseModels {
        pm := strings.ToLower(m)
        p.cacheLast[pm] = now
    }
    // Normalize Heartbeat cache to only include fresh entries within TTL
    fresh := make([]string, 0, len(p.cacheLast))
    for m, ts := range p.cacheLast {
        if now.Sub(ts) <= r.ttl {
            fresh = append(fresh, m)
        }
    }
    hb.Cache.BaseModels = fresh
    p.HB = hb
	p.LastSeen = now
	if p.InUse < 0 {
		p.InUse = 0
	}
	r.byID[hb.ProviderID] = p
}

func (r *Registry) gc() {
	for {
		select {
		case <-r.ticker.C:
			exp := time.Now().Add(-r.ttl)
			r.mu.Lock()
			for id, p := range r.byID {
				if p.LastSeen.Before(exp) {
            		r.logger.Warn("provider expired", "provider_id", id)
                    // Count provider leaves with reason=expired
                    metrics.ProviderLeaveTotal.WithLabelValues(strings.ToLower(p.HB.Region), "expired").Inc()
            		delete(r.byID, id)
				}
			}
			r.mu.Unlock()
		case <-r.done:
			return
		}
	}
}

func (r *Registry) Close() {
	r.ticker.Stop()
	close(r.done)
}

// Ready implements the Store readiness check for the in-memory registry.
// In-memory needs no external deps, so it's always ready.
func (r *Registry) Ready(_ context.Context) error { return nil }

func (r *Registry) Snapshot() map[string]*Provider {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return maps.Clone(r.byID)
}

func (r *Registry) Size() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return len(r.byID)
}

func (r *Registry) Candidates(kind, region string, minVRAM float64, minGPUs int) []*Provider {
	snap := r.Snapshot()
	out := make([]*Provider, 0, len(snap))
	for _, p := range snap {
		if !capable(p, kind) {
			continue
		}
		if region != "" && p.HB.Region != "" && !strings.EqualFold(region, p.HB.Region) {
			continue
		}
		// Basic VRAM check against total available
		if p.HB.AvailableVRAM < minVRAM {
			continue
		}
		// GPU count and per-GPU VRAM checks
		if minGPUs > 0 {
			// If detailed GPU list is present, require at least `minGPUs` entries meeting per-GPU VRAM threshold when provided
			if len(p.HB.GPUs) > 0 {
				if minVRAM > 0 {
					okCount := 0
					for _, g := range p.HB.GPUs {
						if g.VRAMGB >= minVRAM {
							okCount++
						}
						if okCount >= minGPUs {
							break
						}
					}
					if okCount < minGPUs {
						continue
					}
				} else {
					// No per-GPU requirement; just count entries
					if len(p.HB.GPUs) < minGPUs {
						continue
					}
				}
			} else {
				// Legacy providers without GPU details: require at least the count based on a conservative VRAM check
				// If minVRAM specified, require total available to cover minVRAM * minGPUs
				if minVRAM > 0 {
					if p.HB.AvailableVRAM < (minVRAM * float64(minGPUs)) {
						continue
					}
				} else {
					// Fall back to assuming at least one GPU when details are missing
					if 1 < minGPUs {
						continue
					}
				}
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

func capable(p *Provider, kind string) bool {
	if len(p.HB.Capabilities) == 0 {
		return true
	}
	kind = strings.ToLower(kind)
	return slices.Contains(p.HB.Capabilities, kind) ||
		(strings.HasPrefix(kind, "studio.") && slices.Contains(p.HB.Capabilities, "studio")) ||
		(strings.HasPrefix(kind, "llm") && slices.Contains(p.HB.Capabilities, "llm"))
}

// Accounting hooks
func (r *Registry) IncUse(providerID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if p, ok := r.byID[providerID]; ok {
		p.InUse++
	}
}

func (r *Registry) DecUse(providerID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if p, ok := r.byID[providerID]; ok && p.InUse > 0 {
		p.InUse--
	}
}

func (r *Registry) UpdateEWMA(providerID string, obsMS int64, alpha float64) {
	if obsMS <= 0 {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if p, ok := r.byID[providerID]; ok {
		if p.EWMAms <= 0 {
			p.EWMAms = float64(obsMS)
			return
		}
		p.EWMAms = alpha*float64(obsMS) + (1.0-alpha)*p.EWMAms
	}
}
