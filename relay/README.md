# GPYou Relay + Scheduler (Go) — v0.2

A small service for provider heartbeats, pluggable registry (in-memory or Redis), sticky leases, configurable scoring, and a gateway-friendly schedule API with optional hedging hints. In the current architecture, the Gateway streams to providers directly (gateway-direct-stream); Relay does not proxy or forward LLM streams. Relay focuses on scoring, selection, and telemetry (finish/lease lifecycle), while cancellation for hedge losers is initiated by the Gateway by dropping non-winner streams and sending best-effort control signals to providers.

## Quick start

```bash
make tidy
make run
# or
GO_PORT=9090 GO_REGION=global go run ./cmd/relay

## High availability & scaling

- Registry backend:
  - memory: simple in-process store (default; single instance).
  - redis: share state across multiple relay instances.
- Sticky leases:
  - memory: process-local (single instance).
  - redis: shared leases across instances for correct sticky behavior.
- Active/passive: set `SCHEDULER_READONLY=true` on passive nodes to accept heartbeats/metrics but return 503 for scheduling. You can toggle this for failover.
- Readiness: `/readyz` checks registry health and surfaces scheduling status via `X-Relay-Scheduling: enabled|disabled`.
- Provider WS channel: providers can connect to `GET /v1/provider/ws?id={PROVIDER_ID}` (optionally include `&key=...` when `RELAY_PROVIDER_KEYS` is set) for instant push of assignments and to send lease keepalives. The agent advertises its WS capability and endpoint in heartbeats.
- Pull fallback: `/v1/jobs/claim` lets providers poll for assignments if WS is unavailable (e.g., NAT/firewall). When WS is connected, Relay pushes assignments immediately; otherwise, providers should poll this endpoint.
- Regional sharding: run separate relay groups per region by setting different `REDIS_PREFIX` (and optionally different Redis clusters) and configuring providers to heartbeat with their region. The scheduler already weights/filters by region.

Endpoints

- `POST /v1/provider/heartbeat` — provider heartbeats (see types in `internal/types/types.go`).
- `GET  /v1/providers` — read-only snapshot of the current registry for dashboards (provider_id, region, GPUs, warm models, status, p95, etc.). Supports `?region=<id>` (case-insensitive), `?offset=<n>` and `?limit=<n>` (1–500).
- `POST /v1/jobs/assign` — new schedule surface mapping to scheduler AssignCompat.
- `POST /v1/jobs/release` — finish/telemetry for decisions (also `POST /v1/decisions/{id}/finish`).

Environment vars:

```bash
# Use Redis-backed registry
REGISTRY_BACKEND=redis
REDIS_ADDR=localhost:6379
REDIS_USERNAME=
REDIS_PASSWORD=
REDIS_DB=0
REDIS_PREFIX=relay

# Use Redis-backed leases (recommended when scaling relay horizontally). When using the Redis backend, Relay runs a lightweight expiry worker that proactively releases provider usage for near-expired leases to keep metrics/gauges accurate in cases where finish telemetry is lost.
LEASES_BACKEND=redis
# Keep a standby node passive (optional)
SCHEDULER_READONLY=false
```

With the Redis backend, run multiple relay instances behind a load balancer. The gateway is stateless and can be scaled similarly.

## Scoring Inputs

- Cache overlap: scheduler prefers providers that advertise the requested model in cache. Cache entries are tracked per-provider with a TTL equal to the heartbeat TTL; stale entries are ignored automatically.
- Performance: providers can send a normalized `perf_norm` in heartbeats. When absent, Relay derives a coarse normalization from `perf_tps` (tokens/sec).

## Auto Active/Passive (Leader Election)

- Enable Redis-backed leader election to automate active/passive:

```bash
REGISTRY_BACKEND=redis \
LEASES_BACKEND=redis \
REDIS_ADDR=localhost:6379 \
LEADER_ELECTION=true \
LEADER_TTL_SECONDS=10 \
REDIS_PREFIX=relay-demo \
go run ./cmd/relay
```

- The leader flips scheduling to enabled on itself and disabled on other nodes. Check readiness via `/readyz` and `X-Relay-Scheduling` header.

### Docker Compose (demo)

Spin up Redis and two relay nodes, plus simple curl probes for readiness:

```bash
docker compose up --build
# Observe probe outputs in logs; one node will be leader (200), the other passive (200 with X-Relay-Scheduling: disabled)
```

Ports:
- `relay1`: http://localhost:9091
- `relay2`: http://localhost:9092

Note: container images are distroless; health checks are provided by external probe containers.

## Scoring (with Price Penalty)

The scheduler computes a composite score per candidate provider using configurable weights. The scoring includes a price penalty term so that, holding latency and performance constant, cheaper providers are preferred.

Score components (each 0..1 unless noted), higher is better except penalty:

- cache: model pack overlap with job cache keys
- latency: inverse of EWMA latency (ms)
- perf_norm: normalized device performance
- eta: inverse of queue ETA
- price_penalty: normalized [0..1] penalty based on the candidate's price relative to the cheapest candidate in the pool (0 = cheapest, 1 = most expensive)

The effective score is roughly:

  score = w_cache*cache + w_latency*latency + w_perf*perf_norm + w_eta*eta - w_price*price_penalty + other terms (priority, sticky, region)

Default weights can be overridden via `SCORE_WEIGHTS` (JSON). See `internal/config/config.go` for the fields.

## Winner/Loser Handling

- Gateway informs Relay via `POST /v1/decisions/{id}/finish` with `provider_id` and `ok=true|false`. Relay updates EWMA and active lease metrics. When a backup is a hedge loser (`ok=false`), Relay increments `gpy_lease_canceled_total`.
- Streaming and cancellation are not routed through Relay in this architecture. If you need Relay-forwarded streaming and cancel routing to Agents, introduce a dedicated forwarder component or extend Relay with a proxy path; the schedule API remains compatible with either approach.
