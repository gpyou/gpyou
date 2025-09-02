// relay/internal/auth/auth.go
package auth

import (
	"crypto/subtle"
	"os"
	"strings"
)

type ProviderKeyAuth struct {
	enabled bool
	byID    map[string]string // provider_id -> key
}

func NewProviderKeyAuthFromEnv() *ProviderKeyAuth {
	raw := os.Getenv("RELAY_PROVIDER_KEYS") // format: "provA=keyA,provB=keyB"
	m := map[string]string{}
	if strings.TrimSpace(raw) == "" {
		return &ProviderKeyAuth{enabled: false, byID: m}
	}
	for _, pair := range strings.Split(raw, ",") {
		pair = strings.TrimSpace(pair)
		if pair == "" || !strings.Contains(pair, "=") {
			continue
		}
		parts := strings.SplitN(pair, "=", 2)
		id := strings.TrimSpace(parts[0])
		key := strings.TrimSpace(parts[1])
		if id != "" && key != "" {
			m[id] = key
		}
	}
	return &ProviderKeyAuth{enabled: true, byID: m}
}

func (p *ProviderKeyAuth) Enabled() bool { return p.enabled }

// Check returns true if provider_id is known and the provided key matches.
func (p *ProviderKeyAuth) Check(providerID, presented string) bool {
	if !p.enabled {
		return true
	}
	want, ok := p.byID[providerID]
	if !ok {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(want), []byte(presented)) == 1
}
