package types

import "time"

type GPU struct {
	Name   string  `json:"name"`
	VRAMGB float64 `json:"vram_gb"`
}

type CacheInfo struct {
	BaseModels  []string `json:"base_models"`
	Loras       int      `json:"loras"`
	ControlNets int      `json:"controlnets"`
}

type Heartbeat struct {
    ProviderID   string   `json:"provider_id"`
    ProviderURL  string   `json:"provider_url"`
    Region       string   `json:"region"`
    Capabilities []string `json:"capabilities"`
    GPUs         []GPU    `json:"gpus"`
    // Back-compat: accept legacy single `gpu` field
    GPU                 *GPU      `json:"gpu,omitempty"`
    AvailableVRAM       float64   `json:"available_vram_gb"`
    RunningJobs         int       `json:"running_jobs"`
    MaxConcurrency      int       `json:"max_concurrency"`
    PerfNorm            float64   `json:"perf_norm"`
    // Recent performance as tokens/sec (optional; used to derive PerfNorm when unset)
    PerfTPS             float64   `json:"perf_tps,omitempty"`
    // Current load [0..1] (optional; advisory)
    Load                float64   `json:"load,omitempty"`
    Cache               CacheInfo `json:"cache"`
    PriceUSDPer1kOutput float64   `json:"price_usd_per_1k_output,omitempty"`
    PriceUSDPerWU       float64   `json:"price_usd_per_wu,omitempty"`
    ETAms               int       `json:"queue_eta_ms"`
    Models              []string  `json:"models"`
    P95ms               float64   `json:"p95_ms,omitempty"`
    Ts                  time.Time `json:"ts"`
    Version             string    `json:"version"`
    // Optional WebSocket endpoint hint advertised by the agent when WS is supported.
    // Example: ws(s)://relay.example.com/v1/provider/ws
    WSEndpoint          string    `json:"ws_endpoint,omitempty"`
}

// ——— Provider WS channel messages ———

// WSProviderMsg is sent by providers (agents) to Relay over the persistent WS channel.
// Currently used for lease keepalives.
type WSProviderMsg struct {
    Type    string `json:"type"`     // "keepalive"
    LeaseID string `json:"lease_id"` // target lease to refresh (Relay lease id)
}

// WSAssignment represents a single assignment delivered to a provider over WS.
type WSAssignment struct {
    LeaseID    string `json:"lease_id"`          // Relay lease id
    JobID      string `json:"job_id,omitempty"`  // optional context
    TTLSeconds int    `json:"ttl_seconds,omitempty"`
}

// WSRelayMsg is sent by Relay to providers. "assign" may bundle multiple assignments.
type WSRelayMsg struct {
    Type        string         `json:"type"` // "hello" | "assign"
    Role        string         `json:"role,omitempty"`
    Assignments []WSAssignment `json:"assignments,omitempty"`
}

// ——— Schedule (Gateway → Relay) ———

type ScheduleChatRequest struct {
	JobID      string   `json:"job_id"`
	Region     string   `json:"region,omitempty"`
	Kind       string   `json:"kind"` // e.g. "llm.chat"
	Model      string   `json:"model"`
	Priority   string   `json:"priority"` // "priority"|"standard"|"sponsored"
	MinVRAMGB  float64  `json:"min_vram_gb"`
	GPUCount   int      `json:"gpu_count,omitempty"`
	CacheKeys  []string `json:"cache_keys"`
	AllowHedge bool     `json:"allow_hedge"`

	// sticky lease compatibility: accept either sticky_lease or legacy lease_id
	StickyLease string `json:"sticky_lease,omitempty"`
	LeaseID     string `json:"lease_id,omitempty"`
}

type ProviderTarget struct {
	ProviderID string `json:"provider_id"`
	BaseURL    string `json:"base_url"`
	Region     string `json:"region"`
}

type ScheduleChatResponse struct {
    DecisionID   string          `json:"decision_id"`
    LeaseID      string          `json:"lease_id"`
    ExpiresAt    time.Time       `json:"expires_at"`
    Primary      ProviderTarget  `json:"primary"`
    HedgeAfterMS int             `json:"hedge_after_ms"`
    Backup       *ProviderTarget `json:"backup,omitempty"`
    QuoteID      string          `json:"quote_id,omitempty"`
    // TTL in seconds for the lease; helpful to consumers that don't want to diff ExpiresAt.
    TTLSeconds   int             `json:"ttl_seconds,omitempty"`
    // Hedge group identifier: all concurrent attempts for a given decision share this.
    HedgeGroupID string          `json:"hedge_group_id,omitempty"`
}

// ——— Back-compat shim for /v1/jobs/assign ———

type AssignRequest struct {
	JobID      string   `json:"job_id"`
	Region     string   `json:"region,omitempty"`
	Kind       string   `json:"kind"` // e.g. "llm.chat"
	Model      string   `json:"model"`
	Priority   string   `json:"priority"`
	MinVRAMGB  float64  `json:"min_vram_gb"`
	GPUCount   int      `json:"gpu_count,omitempty"`
	CacheKeys  []string `json:"cache_keys"`
	LeaseID    string   `json:"lease_id,omitempty"`
	AllowHedge bool     `json:"allow_hedge,omitempty"`
}

// ——— Telemetry / finish (Gateway → Relay) ———

type DecisionFinish struct {
	ProviderID   string `json:"provider_id"`
	OK           bool   `json:"ok"`
	LatencyMS    int64  `json:"latency_ms"`
	PromptTokens int    `json:"prompt_tokens"`
	OutputTokens int    `json:"output_tokens"`
}

// Also accepted by /v1/jobs/release; decision_id may come from path param
type ReleaseRequest struct {
	DecisionID   string `json:"decision_id,omitempty"`
	LeaseID      string `json:"lease_id,omitempty"`
	ProviderID   string `json:"provider_id"`
	OK           bool   `json:"ok"`
	LatencyMS    int64  `json:"latency_ms"`
	PromptTokens int    `json:"prompt_tokens"`
	OutputTokens int    `json:"output_tokens"`
}
