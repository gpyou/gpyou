// relay/internal/metrics/metrics.go
package metrics

import "github.com/prometheus/client_golang/prometheus"

var (
	HeartbeatTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "relay_heartbeats_total",
			Help: "Count of provider heartbeats received",
		},
		[]string{"result"}, // ok|unauth|bad
	)

	DecisionTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "relay_decisions_total",
			Help: "Schedule decisions made",
		},
		[]string{"result", "hedged"}, // ok|none|error; true|false
	)

	LeasesActive = prometheus.NewGauge(
		prometheus.GaugeOpts{
			Name: "relay_leases_active",
			Help: "Number of active sticky leases",
		},
	)

	ProvidersGauge = prometheus.NewGauge(
		prometheus.GaugeOpts{
			Name: "relay_registry_providers",
			Help: "Number of providers currently in registry",
		},
	)

	SchedulerCandidatePriceUSDPer1kOutput = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name: "scheduler_candidate_price_usd_per_1k_output",
			Help: "Resolved provider price per 1k output tokens (USD) for all candidates",
		},
		[]string{"model", "region"},
	)

	SchedulerSelectedPriceUSDPer1kOutput = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name: "scheduler_selected_price_usd_per_1k_output",
			Help: "Resolved provider price per 1k output tokens (USD) for the selected provider",
		},
		[]string{"model", "region"},
	)

	// Hedging fanout (leases per job)
	HedgeFanoutGauge = prometheus.NewGaugeVec(
		prometheus.GaugeOpts{
			Name: "gpy_hedge_fanout",
			Help: "Concurrent leases per job (fanout)",
		},
		[]string{"model"},
	)

	HedgeFanoutHistogram = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name: "gpy_hedge_fanout_hist",
			Help: "Distribution of concurrent leases per job",
		},
		[]string{"model"},
	)

	LeaseCanceledTotal = prometheus.NewCounter(
		prometheus.CounterOpts{Name: "gpy_lease_canceled_total", Help: "Total canceled leases"},
	)
	LeaseExpiredTotal = prometheus.NewCounter(
		prometheus.CounterOpts{Name: "gpy_lease_expired_total", Help: "Total expired leases"},
	)

    FirstTokenLatencyMS = prometheus.NewHistogramVec(
        prometheus.HistogramOpts{
            Name: "gpy_first_token_latency_ms",
            Help: "Latency from assignment to first token",
        },
        []string{"provider", "model"},
    )

    // Provider churn
    ProviderJoinTotal = prometheus.NewCounterVec(
        prometheus.CounterOpts{Name: "relay_provider_join_total", Help: "Providers added to registry"},
        []string{"region"},
    )
    ProviderLeaveTotal = prometheus.NewCounterVec(
        prometheus.CounterOpts{Name: "relay_provider_leave_total", Help: "Providers removed from registry"},
        []string{"region", "reason"}, // reason: expired
    )
)

func init() {
    prometheus.MustRegister(HeartbeatTotal, DecisionTotal, LeasesActive, ProvidersGauge,
        SchedulerCandidatePriceUSDPer1kOutput, SchedulerSelectedPriceUSDPer1kOutput,
        HedgeFanoutGauge, HedgeFanoutHistogram, LeaseCanceledTotal, LeaseExpiredTotal, FirstTokenLatencyMS,
        ProviderJoinTotal, ProviderLeaveTotal)
}
