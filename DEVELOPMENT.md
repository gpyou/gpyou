# GPYou Dev Backend Environment

This repo contains a Rust API Gateway, a Go Relay/Scheduler, and a Next.js website. This guide sets up a local, production-like backend using Docker Compose so you can use the website’s Admin UI against a live backend.

## Stack
- Gateway (Rust, `api-gateway`): HTTP API, receipts, providers, OpenAI-compatible routes.
- Relay (Go): provider heartbeats, scheduling decisions.
- Postgres 16: primary data store (migrations in `gateway/migrations`).
- Redis 7: caching and rate limiting.
- Mock vLLM: minimal `/v1/models` so Admin can list models without a heavy model runtime.

## Quick start

1) Start everything and seed dev rows:

./scripts/dev-up.sh

This:
- Builds images
- Starts Postgres, Redis, Relay, Mock vLLM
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

## Services
- Gateway: `http://127.0.0.1:8787` (health: `/health`)
- Relay: `http://127.0.0.1:9090`
- Mock vLLM: `http://127.0.0.1:3001/v1/models`
- Postgres: `localhost:5432` (user/pass/db: `gpyou`)
- Redis: `localhost:6379`

## Common tasks
- Tail logs:

./scripts/dev-logs.sh

- Stop & clean volumes:

./scripts/dev-down.sh

## Notes
- Migrations are applied by the `db-migrate` one-off service using `psql` against `gateway/migrations/*.sql` in lexical order.
- Gateway binds to `0.0.0.0:8787` inside the container; exposed as `localhost:8787`.
- CORS defaults to permissive for local hacking unless `CORS_ORIGINS` is set.
- Gateway is configured with `SCHEDULER_BASE_URLS=http://relay:9090` to talk to the Relay.

## What to test in Admin
- Settings page: Gateway health, list models (proxied to Mock vLLM), daily usage, mint/list API keys.
- Providers page: send Relay heartbeat (registers provider in Relay), send Gateway heartbeat (updates provider row; requires provider key or DEV override).

If you want to test real model backends, replace `mock-vllm` with your runtime and set `VLLM_BASE_URL` accordingly.

