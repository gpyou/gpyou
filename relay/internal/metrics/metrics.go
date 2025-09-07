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

	SchedulerCandidatePriceUSDPer1kOutput = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name: "scheduler_candidate_price_usd_per_1k_output",
			Help: "Resolved provider price per 1k output tokens (USD) for all candidates",
		},
	)

	SchedulerSelectedPriceUSDPer1kOutput = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name: "scheduler_selected_price_usd_per_1k_output",
			Help: "Resolved provider price per 1k output tokens (USD) for the selected provider",
		},
	)
)

func init() {
	prometheus.MustRegister(HeartbeatTotal, DecisionTotal, LeasesActive, ProvidersGauge,
		SchedulerCandidatePriceUSDPer1kOutput, SchedulerSelectedPriceUSDPer1kOutput)
}
