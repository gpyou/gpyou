// relay/internal/scheduler/scheduler.go
package scheduler

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log/slog"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/gpyou/relay/internal/config"
	"github.com/gpyou/relay/internal/leases"
	"github.com/gpyou/relay/internal/metrics"
	"github.com/gpyou/relay/internal/registry"
	"github.com/gpyou/relay/internal/types"
)

type Scheduler struct {
	log        *slog.Logger
	reg        registry.Store
	leases     leases.StoreIface
	weights    config.ScoreWeights
	region     string
	hedging    bool
	hedgeAfter time.Duration
}

func NewScheduler(l *slog.Logger, r registry.Store, ls leases.StoreIface, w config.ScoreWeights, region string, hedging bool, hedgeAfter time.Duration) *Scheduler {
	return &Scheduler{log: l, reg: r, leases: ls, weights: w, region: region, hedging: hedging, hedgeAfter: hedgeAfter}
}

func (s *Scheduler) ScheduleChat(req types.ScheduleChatRequest) (types.ScheduleChatResponse, bool) {
	minGPUs := req.GPUCount
	if minGPUs < 1 {
		minGPUs = 1
	}
	regionLabel := first(req.Region, s.region)
	cands := s.reg.Candidates(req.Kind, regionLabel, req.MinVRAMGB, minGPUs)
	if len(cands) == 0 {
		return types.ScheduleChatResponse{}, false
	}

	type scoredCandidate struct {
		provider     *registry.Provider
		score        float64
		price        float64
		pricePenalty float64
	}

	minPrice := math.MaxFloat64
	maxPrice := 0.0
	for _, cand := range cands {
		price := priceFor(cand, req.Kind)
		if price < minPrice {
			minPrice = price
		}
		if price > maxPrice {
			maxPrice = price
		}
	}

	priceRange := maxPrice - minPrice
	s.log.Debug("scheduler price normalization", "min_price", minPrice, "max_price", maxPrice, "theta", s.weights.Price)

	var scored []scoredCandidate
	for _, cand := range cands {
		price := priceFor(cand, req.Kind)
		metrics.SchedulerCandidatePriceUSDPer1kOutput.WithLabelValues(req.Model, regionLabel).Observe(price)

		penalty := 0.0
		if priceRange > 0 {
			penalty = (price - minPrice) / priceRange
		}

		score := s.score(cand, req, penalty)
		s.log.Debug(
			"scheduler candidate score",
			"provider_id", cand.HB.ProviderID,
			"score", score,
			"price", price,
			"price_penalty", penalty,
			"theta", s.weights.Price,
		)

		scored = append(scored, scoredCandidate{
			provider:     cand,
			score:        score,
			price:        price,
			pricePenalty: penalty,
		})
	}

	sort.Slice(scored, func(i, j int) bool {
		return scored[i].score > scored[j].score
	})

	primary := scored[0]
	metrics.SchedulerSelectedPriceUSDPer1kOutput.WithLabelValues(req.Model, regionLabel).Observe(primary.price)
	s.log.Debug(
		"scheduler primary selected",
		"provider_id", primary.provider.HB.ProviderID,
		"score", primary.score,
		"price_penalty", primary.pricePenalty,
		"theta", s.weights.Price,
	)

	// Create lease & bump usage
	jobID := req.JobID
	if jobID == "" {
		var err error
		jobID, err = newID()
		if err != nil {
			s.log.Error("failed to generate job id", "err", err)
			return types.ScheduleChatResponse{}, false
		}
	}
	lease, err := s.leases.New(jobID, primary.provider.HB.ProviderID)
	if err != nil {
		s.log.Error("failed to create lease", "err", err)
		return types.ScheduleChatResponse{}, false
	}
	s.reg.IncUse(primary.provider.HB.ProviderID)
	metrics.LeasesActive.Inc()

	decisionID, err := newID()
	if err != nil {
		s.log.Error("failed to generate decision id", "err", err)
		return types.ScheduleChatResponse{}, false
	}

	// Compute hedge_after_ms from provider EWMA when available, fallback to configured default.
	// Formula: min(max(200, 0.8 * p95_ms), 1200). Use provider EWMA as a proxy for p95.
	hedgeAfter := s.hedgeAfter
	if s.hedging {
		base := primary.provider.EWMAms
		if base <= 0 {
			base = 800 // conservative default in ms when no telemetry yet
		}
		ms := time.Duration(minInt(1200, max(200, int(0.8*base)))) * time.Millisecond
		hedgeAfter = ms
	}
	// Approximate TTL seconds from current lease expiry
	ttlSecs := int(time.Until(lease.ExpiresAt).Seconds())
	if ttlSecs < 0 {
		ttlSecs = 0
	}
	out := types.ScheduleChatResponse{
		DecisionID:   decisionID,
		LeaseID:      lease.LeaseID,
		ExpiresAt:    lease.ExpiresAt,
		Primary:      types.ProviderTarget{ProviderID: primary.provider.HB.ProviderID, BaseURL: primary.provider.HB.ProviderURL, Region: primary.provider.HB.Region},
		HedgeAfterMS: int(hedgeAfter.Milliseconds()),
		TTLSeconds:   ttlSecs,
		HedgeGroupID: decisionID,
	}

	if s.hedging && req.AllowHedge && len(scored) > 1 {
		backup := scored[1].provider
		out.Backup = &types.ProviderTarget{
			ProviderID: backup.HB.ProviderID,
			BaseURL:    backup.HB.ProviderURL,
			Region:     backup.HB.Region,
		}
	}
	return out, true
}

// /v1/jobs/assign compatibility shim
func (s *Scheduler) AssignCompat(req types.AssignRequest) (types.ScheduleChatResponse, bool) {
	return s.ScheduleChat(types.ScheduleChatRequest{
		JobID:      req.JobID,
		Region:     req.Region,
		Kind:       req.Kind,
		Model:      req.Model,
		Priority:   req.Priority,
		MinVRAMGB:  req.MinVRAMGB,
		GPUCount:   req.GPUCount,
		CacheKeys:  req.CacheKeys,
		AllowHedge: req.AllowHedge,
		StickyLease: func() string {
			if req.LeaseID != "" {
				return req.LeaseID
			}
			return ""
		}(),
	})
}

// Called by /v1/jobs/release and /v1/decisions/{id}/finish
func (s *Scheduler) OnRelease(rr types.ReleaseRequest) {
	s.Finish(rr.DecisionID, rr.ProviderID, rr.OK, rr.LatencyMS)
}

func (s *Scheduler) Finish(_ string, providerID string, _ bool, latencyMS int64) {
	s.reg.DecUse(providerID)
	metrics.LeasesActive.Dec()
	// EWMA update (alpha=0.2)
	const alpha = 0.2
	s.reg.UpdateEWMA(providerID, latencyMS, alpha)
}

func (s *Scheduler) score(p *registry.Provider, req types.ScheduleChatRequest, pricePenalty float64) float64 {
	w := s.weights
	cache := overlap(p.HB.Cache.BaseModels, req.CacheKeys) // 0..1
	prio := priority(req.Priority)                         // 0.3/0.6/1.0
	eta := clamp01(1.0 - float64(p.HB.ETAms)/5000.0)
	lat := clamp01(inv(ms(p.EWMAms))) // 1/ewma
	perf := clamp01(p.HB.PerfNorm / 1.5)
	sticky := 0.0
	if req.StickyLease != "" {
		if l, ok := s.leases.Get(req.StickyLease); ok && l.ProviderID == p.HB.ProviderID && l.ExpiresAt.After(time.Now()) {
			sticky = 1.0
		}
	}
	region := 0.0
	if eqFold(first(req.Region, s.region), p.HB.Region) || req.Region == "" {
		region = 1.0
	}
	return cache*w.Cache + prio*w.Priority + eta*w.ETA + lat*w.Latency + perf*w.PerfNorm + sticky*w.Sticky + region*w.Region - pricePenalty*w.Price
}

func priceFor(p *registry.Provider, kind string) float64 {
	if strings.HasPrefix(strings.ToLower(kind), "studio") {
		return p.HB.PriceUSDPerWU
	}
	return p.HB.PriceUSDPer1kOutput
}

// ——— helpers ———
func overlap(a, b []string) float64 {
	if len(a) == 0 || len(b) == 0 {
		return 0
	}
	set := map[string]struct{}{}
	for _, x := range a {
		set[strings.ToLower(x)] = struct{}{}
	}
	n := 0
	for _, y := range b {
		if _, ok := set[strings.ToLower(y)]; ok {
			n++
		}
	}
	den := float64(max(len(a), len(b)))
	return float64(n) / den
}
func priority(p string) float64 {
	switch strings.ToLower(p) {
	case "priority":
		return 1.0
	case "standard":
		return 0.6
	case "sponsored":
		return 0.3
	default:
		return 0.5
	}
}
func ms(x float64) float64 {
	if x <= 0 {
		return 800
	}
	return x
}
func inv(x float64) float64 {
	if x <= 0 {
		return 0.001
	}
	return 1.0 / x
}
func clamp01(x float64) float64 {
	if x < 0 {
		return 0
	}
	if x > 1 {
		return 1
	}
	return x
}
func eqFold(a, b string) bool { return strings.EqualFold(a, b) }
func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}
func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

var randRead = rand.Read

func newID() (string, error) {
	buf := make([]byte, 8)
	if _, err := randRead(buf); err != nil {
		return "", fmt.Errorf("rand.Read: %w", err)
	}
	return hex.EncodeToString(buf), nil
}
func first(a, b string) string {
	if a != "" {
		return a
	}
	return b
}
