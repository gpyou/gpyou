package leases

import (
	"errors"
	"testing"
	"time"
)

func TestStoreNewRandFailure(t *testing.T) {
	ls := NewStore(180 * time.Second)
	orig := randRead
	randRead = func([]byte) (int, error) { return 0, errors.New("rand fail") }
	defer func() { randRead = orig }()

	if _, err := ls.New("job", "provider"); err == nil {
		t.Fatalf("expected error")
	}
	if len(ls.items) != 0 {
		t.Fatalf("expected no leases, got %d", len(ls.items))
	}
}

func TestStoreRefreshExtendsExpiry(t *testing.T) {
	ls := NewStore(50 * time.Millisecond)
	defer ls.Close()
	l, err := ls.New("job", "provider")
	if err != nil {
		t.Fatalf("new lease: %v", err)
	}
	old := l.ExpiresAt
	time.Sleep(20 * time.Millisecond)
	l, ok := ls.Refresh(l.LeaseID)
	if !ok {
		t.Fatalf("refresh failed")
	}
	if !l.ExpiresAt.After(old) {
		t.Fatalf("expected expiry extended")
	}
}

func TestStoreGCExpiresLeases(t *testing.T) {
	ls := &Store{items: make(map[string]Lease), ttl: 50 * time.Millisecond}
	ls.ticker = time.NewTicker(10 * time.Millisecond)
	ls.done = make(chan struct{})
	go ls.gc()
	defer ls.Close()

	l, err := ls.New("job", "provider")
	if err != nil {
		t.Fatalf("new lease: %v", err)
	}
	time.Sleep(150 * time.Millisecond)
	if _, ok := ls.Get(l.LeaseID); ok {
		t.Fatalf("expected lease expired")
	}
}
