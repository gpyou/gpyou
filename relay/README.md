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
- Pull fallback: `/v1/jobs/claim` is a stub endpoint for providers to poll for assignments. It currently returns 204 No Content unless a future queue is enabled.
- Regional sharding: run separate relay groups per region by setting different `REDIS_PREFIX` (and optionally different Redis clusters) and configuring providers to heartbeat with their region. The scheduler already weights/filters by region.

Endpoints

- `POST /v1/provider/heartbeat` — provider heartbeats (see types in `internal/types/types.go`).
- `GET  /v1/providers` — read-only snapshot of the current registry for dashboards (provider_id, region, GPUs, warm models, status, p95, etc.).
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

## Winner/Loser Handling

- Gateway informs Relay via `POST /v1/decisions/{id}/finish` with `provider_id` and `ok=true|false`. Relay updates EWMA and active lease metrics. When a backup is a hedge loser (`ok=false`), Relay increments `gpy_lease_canceled_total`.
- Streaming and cancellation are not routed through Relay in this architecture. If you need Relay-forwarded streaming and cancel routing to Agents, introduce a dedicated forwarder component or extend Relay with a proxy path; the schedule API remains compatible with either approach.
