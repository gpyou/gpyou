// relay/internal/auth/auth.go
package auth

import (
	"crypto/subtle"
	"os"
	"strings"
)

type ProviderKeyAuth struct {
	enabled        bool
	allowAnonymous bool
	byID           map[string]string // provider_id -> key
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

// SetAllowAnonymousProviders controls whether providers are allowed to connect
// without presenting a key when no keys are configured.
func (p *ProviderKeyAuth) SetAllowAnonymousProviders(v bool) {
	if p == nil {
		return
	}
	p.allowAnonymous = v
}

// Check returns true if provider_id is known and the provided key matches.
func (p *ProviderKeyAuth) Check(providerID, presented string) bool {
	if p == nil {
		return false
	}
	if !p.enabled {
		return p.allowAnonymous
	}
	want, ok := p.byID[providerID]
	if !ok {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(want), []byte(presented)) == 1
}
