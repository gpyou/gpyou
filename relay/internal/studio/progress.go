package studio

import (
    "sync"
    "time"
)

// ProgressDebouncer throttles progress forwards per lease.
type ProgressDebouncer struct {
    mu   sync.Mutex
    last map[string]time.Time
}

func NewProgressDebouncer() *ProgressDebouncer {
    return &ProgressDebouncer{last: make(map[string]time.Time)}
}

// Allow returns true if forwarding should occur (i.e., last send older than minGap).
func (d *ProgressDebouncer) Allow(leaseID string, minGap time.Duration) bool {
    now := time.Now()
    d.mu.Lock()
    defer d.mu.Unlock()
    if t, ok := d.last[leaseID]; ok {
        if now.Sub(t) < minGap { return false }
    }
    d.last[leaseID] = now
    return true
}

