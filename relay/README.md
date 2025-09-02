# GPYou Relay + Scheduler (Go) — v0.2

A small service for provider **heartbeats**, pluggable **registry** (in-memory or Redis), **sticky leases**, **configurable scoring**, and a gateway-friendly **schedule** API with optional **hedging hints** (dispatch and cancellation left to callers). It also accepts **decision finish** telemetry to feed an EWMA latency that improves scores.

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
- Regional sharding: run separate relay groups per region by setting different `REDIS_PREFIX` (and optionally different Redis clusters) and configuring providers to heartbeat with their region. The scheduler already weights/filters by region.

Environment vars:

```bash
# Use Redis-backed registry
REGISTRY_BACKEND=redis
REDIS_ADDR=localhost:6379
REDIS_USERNAME=
REDIS_PASSWORD=
REDIS_DB=0
REDIS_PREFIX=relay

# Use Redis-backed leases (recommended when scaling relay horizontally)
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
