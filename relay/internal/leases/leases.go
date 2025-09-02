package leases

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log/slog"
	"sync"
	"time"
)

type Lease struct {
	LeaseID    string
	JobID      string
	ProviderID string
	ExpiresAt  time.Time
}

type Store struct {
	mu     sync.RWMutex
	items  map[string]Lease
	ttl    time.Duration
	ticker *time.Ticker
	done   chan struct{}
}

func NewStore(ttl time.Duration) *Store {
	s := &Store{items: make(map[string]Lease), ttl: ttl}
	s.ticker = time.NewTicker(5 * time.Second)
	s.done = make(chan struct{})
	go s.gc()
	return s
}

func (s *Store) New(jobID, providerID string) (Lease, error) {
	id, err := newID()
	if err != nil {
		slog.Error("failed to generate lease id", "err", err)
		return Lease{}, err
	}
	l := Lease{LeaseID: id, JobID: jobID, ProviderID: providerID, ExpiresAt: time.Now().Add(s.ttl)}
	s.mu.Lock()
	s.items[id] = l
	s.mu.Unlock()
	return l, nil
}

func (s *Store) Refresh(leaseID string) (Lease, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	l, ok := s.items[leaseID]
	if !ok {
		return Lease{}, false
	}
	l.ExpiresAt = time.Now().Add(s.ttl)
	s.items[leaseID] = l
	return l, true
}

func (s *Store) Get(leaseID string) (Lease, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	l, ok := s.items[leaseID]
	return l, ok
}

func (s *Store) gc() {
	for {
		select {
		case <-s.ticker.C:
			exp := time.Now()
			s.mu.Lock()
			for k, v := range s.items {
				if v.ExpiresAt.Before(exp) {
					delete(s.items, k)
				}
			}
			s.mu.Unlock()
		case <-s.done:
			return
		}
	}
}

func (s *Store) Close() {
	s.ticker.Stop()
	close(s.done)
}

var randRead = rand.Read

func newID() (string, error) {
	buf := make([]byte, 8)
	if _, err := randRead(buf); err != nil {
		return "", fmt.Errorf("rand.Read: %w", err)
	}
	return hex.EncodeToString(buf), nil
}
