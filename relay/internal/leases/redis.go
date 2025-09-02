package leases

import (
    "context"
    "encoding/json"
    "fmt"
    "time"

    redis "github.com/redis/go-redis/v9"
)

type RedisStore struct {
    cli    *redis.Client
    prefix string
    ttl    time.Duration
}

type RedisConfig struct {
    Addr     string
    Username string
    Password string
    DB       int
    Prefix   string
}

func NewRedisStore(rc RedisConfig, ttl time.Duration) (*RedisStore, error) {
    if rc.Prefix == "" { rc.Prefix = "relay" }
    cli := redis.NewClient(&redis.Options{
        Addr:     rc.Addr,
        Username: rc.Username,
        Password: rc.Password,
        DB:       rc.DB,
    })
    // try ping (non-fatal)
    ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
    defer cancel()
    _ = cli.Ping(ctx).Err()
    return &RedisStore{cli: cli, prefix: rc.Prefix, ttl: ttl}, nil
}

func (s *RedisStore) key(leaseID string) string { return fmt.Sprintf("%s:lease:%s", s.prefix, leaseID) }

func (s *RedisStore) New(jobID, providerID string) (Lease, error) {
    id, err := newID()
    if err != nil { return Lease{}, err }
    l := Lease{LeaseID: id, JobID: jobID, ProviderID: providerID, ExpiresAt: time.Now().Add(s.ttl)}
    raw, _ := json.Marshal(l)
    if err := s.cli.Set(context.Background(), s.key(id), raw, s.ttl).Err(); err != nil {
        return Lease{}, err
    }
    return l, nil
}

func (s *RedisStore) Refresh(leaseID string) (Lease, bool) {
    ctx := context.Background()
    b, err := s.cli.Get(ctx, s.key(leaseID)).Bytes()
    if err != nil { return Lease{}, false }
    var l Lease
    if err := json.Unmarshal(b, &l); err != nil { return Lease{}, false }
    l.ExpiresAt = time.Now().Add(s.ttl)
    raw, _ := json.Marshal(l)
    if err := s.cli.Set(ctx, s.key(leaseID), raw, s.ttl).Err(); err != nil {
        return Lease{}, false
    }
    return l, true
}

func (s *RedisStore) Get(leaseID string) (Lease, bool) {
    b, err := s.cli.Get(context.Background(), s.key(leaseID)).Bytes()
    if err != nil { return Lease{}, false }
    var l Lease
    if err := json.Unmarshal(b, &l); err != nil { return Lease{}, false }
    return l, true
}

func (s *RedisStore) Close() { _ = s.cli.Close() }

