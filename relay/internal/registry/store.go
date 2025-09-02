package registry

import (
    "context"

    "github.com/gpyou/relay/internal/types"
)

// Store abstracts provider registry storage to enable both in-memory and
// distributed (e.g., Redis) backends.
type Store interface {
    // Upsert inserts or updates a provider heartbeat.
    Upsert(hb types.Heartbeat)

    // Snapshot returns a copy of current providers keyed by provider_id.
    Snapshot() map[string]*Provider

    // Size returns the number of active providers.
    Size() int

    // Candidates filters providers that can handle a request.
    Candidates(kind, region string, minVRAM float64) []*Provider

    // Accounting hooks used by scheduler for provisional assignment.
    IncUse(providerID string)
    DecUse(providerID string)
    UpdateEWMA(providerID string, obsMS int64, alpha float64)

    // Ready returns nil when the backend is healthy for serving.
    Ready(ctx context.Context) error

    // Close frees resources and stops background work.
    Close()
}

