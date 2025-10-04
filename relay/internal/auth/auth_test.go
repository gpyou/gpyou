package auth

import "testing"

func TestProviderKeyAuthCheck(t *testing.T) {
	p := &ProviderKeyAuth{enabled: true, byID: map[string]string{"prov": "abc123"}}
	tests := []struct {
		name      string
		presented string
		want      bool
	}{
		{"match", "abc123", true},
		{"mismatch", "abc124", false},
		{"wrong-length", "abc12", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := p.Check("prov", tt.presented); got != tt.want {
				t.Errorf("Check(%q) = %v, want %v", tt.presented, got, tt.want)
			}
		})
	}
}

func TestProviderKeyAuthFailsClosedWithoutKeys(t *testing.T) {
	p := &ProviderKeyAuth{enabled: false, allowAnonymous: false, byID: map[string]string{}}
	if p.Check("prov", "") {
		t.Fatal("expected Check to fail when anonymous providers disabled")
	}
	p.SetAllowAnonymousProviders(true)
	if !p.Check("prov", "") {
		t.Fatal("expected Check to allow when anonymous providers enabled")
	}
}
