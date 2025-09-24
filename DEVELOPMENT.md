# GPYou Dev Backend Environment

This repo contains a Rust API Gateway, a Go Relay/Scheduler, and a Next.js website. This guide sets up a local, production-like backend using Docker Compose so you can use the website’s Admin UI against a live backend.

## Stack
- Gateway (Rust, `api-gateway`): HTTP API, receipts, providers, OpenAI-compatible routes.
- Relay (Go): provider heartbeats, scheduling decisions.
- Postgres 16: primary data store (migrations in `gateway/migrations`).
- Redis 7: caching and rate limiting.
- vLLM: GPU-backed model runtime exposing OpenAI-compatible `/v1` routes.

## Quick start

1) Start everything and seed dev rows:

./scripts/dev-up.sh

This:
- Builds images
- Starts Postgres, Redis, Relay, vLLM
- Applies DB migrations
- Seeds a dev project/API key and a provider + provider key
- Starts the Gateway on `http://127.0.0.1:8787`

2) Run the website (Admin UI):

cd website
npm install
npm run dev

Defaults in `website/.env.local` point the Admin UI to:
- Gateway = `http://127.0.0.1:8787`
- Relay   = `http://127.0.0.1:9090`

You can also set these in the Admin UI (stored in localStorage).

## Dev credentials (overrides)
- API key: `sk_dev_ChangeMe` (DEV override)
- Provider key: `pk_dev_ChangeMe` (DEV override)

These are enabled only in non-production and are intended for local development. Real API/provider key auth is backed by Argon2 hashes in the DB and Redis cache.

## Stripe setup
1. `stripe login` to authenticate the Stripe CLI.
2. Get your API keys from the Stripe Dashboard (Developers → API keys). Use test keys (`sk_test...`/`pk_test...`) for development and live keys (`sk_live...`/`pk_live...`) in production. Set them as `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`.
The publishable key is re-exposed to the browser as `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` via `next.config.ts`.
3. To test webhooks, run `stripe listen --forward-to http://localhost:8787/stripe/webhook` and set the printed `STRIPE_WEBHOOK_SECRET`.

For local/manual testing without Stripe CLI you can simulate a successful checkout using the internal webhook shim:

```
curl -X POST http://localhost:8080/internal/stripe/webhook \
  -H 'Content-Type: application/json' \
  -d '{"stripe_session_id":"cs_test_123"}'

# Or with a Stripe-like payload (subset):
curl -X POST http://localhost:8080/internal/stripe/webhook \
  -H 'Content-Type: application/json' \
  -d '{"id":"evt_test_1","type":"checkout.session.completed","data":{"object":{"id":"cs_test_123"}}}'

# Inspect balance and recent credits transactions for the logged-in user
curl -s --cookie "session=..." http://localhost:8080/v1/billing/credits/summary | jq
```


Use test keys for local/staging and live keys in production. Switch modes by updating these environment variables in your deployment config.

## Services
- Gateway: `http://127.0.0.1:8787` (health: `/health`)
- Relay: `http://127.0.0.1:9090`
- vLLM: `http://127.0.0.1:8000/v1/models`
- Postgres: `localhost:5432` (user/pass/db: `gpyou`)
- Redis: `localhost:6379`

## Common tasks
- Tail logs:

./scripts/dev-logs.sh

- Stop & clean volumes:

./scripts/dev-down.sh

## Simnet Testing
Bring up the simulated network and run smoke tests:

```
make simnet-up
./scripts/simnet-test.sh
# optional teardown
make simnet-down
```

The test script requires `jq` and `curl` to be installed. On a failure it
prints the last 50 lines of logs for the failing service (and `vllm`) using
`docker compose logs` so you can inspect what went wrong. As part of the
smoke it now exercises Gateway's chat completions in both non-streaming and
streaming modes to ensure SSE responses terminate with the `[DONE]`
sentinel.

Convenience targets are available:

```
make simnet-test       # simnet-up + simnet-test.sh
make simnet-test-down  # run tests then simnet-down
```

### Load test
The simnet test script now runs two Gateway load scenarios and reports per-scenario success rate and latency percentiles.

1. **Short non-streaming burst** — 50 RPS for 4 seconds (200 requests total) by default.
2. **Streamed prompt burst** — 15 RPS for 6 seconds (90 requests total) using a longer prompt with `stream=true`.

Both scenarios fail independently if their success rate drops below their configurable thresholds. The target Relay/Gateway URL can be overridden to isolate a specific provider during triage.

Tune with environment variables:

```
LT_URL="https://relay-dev.example.com/v1/chat/completions" make simnet-test
LT_RPS=75 LT_DURATION_S=6 LT_MIN_SUCCESS_RATE=0.995 make simnet-test
LT_STREAM_RPS=10 LT_STREAM_MIN_SUCCESS_RATE=0.97 make simnet-test
```

Additional knobs:
- `LT_REQ_TIMEOUT_S` — per-request timeout in seconds (default 30)
- `LT_CHAT_URL` — override only the non-streaming scenario URL
- `LT_STREAM_URL` — override only the streaming scenario URL
- `LT_STREAM_DURATION_S`, `LT_STREAM_REQ_TIMEOUT_S` — streaming scenario duration/timeout overrides

## Notes
- Migrations are applied by the `db-migrate` one-off service using `psql` against `gateway/migrations/*.sql` in lexical order.
- Gateway binds to `0.0.0.0:8787` inside the container; exposed as `localhost:8787`.
- CORS defaults to permissive for local hacking unless `CORS_ORIGINS` is set.
- Gateway is configured with `SCHEDULER_BASE_URLS=http://relay:9090` to talk to the Relay.

## What to test in Admin
- Settings page: Gateway health, list models (proxied to vLLM), daily usage, mint/list API keys.
- Providers page: send Relay heartbeat (registers provider in Relay), send Gateway heartbeat (updates provider row; requires provider key or DEV override).
