GPYou • Admin DEV Wiring

This document outlines how to exercise the Admin tools locally against a simulated network using the Relay and Gateway services.

Env

Create `website/.env.local` (copy from example):

```
NEXT_PUBLIC_GATEWAY_BASE=http://127.0.0.1:8787
NEXT_PUBLIC_RELAY_BASE=http://127.0.0.1:9090
NEXT_PUBLIC_ENABLE_DEV_ADMIN=1
```

These values can also be overridden in the Admin pages and are persisted in `localStorage` (`admin.gateway`, `admin.relay`).

CORS

Ensure Gateway and Relay allow CORS from `http://localhost:3000` for dev.

Admin requests rely on session cookies; API keys alone are insufficient. The website fetches include
`credentials: "include"` so the browser sends cookies. Configure your development stack to allow
credentials in CORS responses (`Access-Control-Allow-Credentials: true`).

Run local stack

- Website (Next.js dev): http://localhost:3000
- Relay: http://127.0.0.1:9090
- Gateway: http://127.0.0.1:8787

MinIO presigned URLs (browser access)

When running MinIO inside compose, Gateway talks to it via the internal hostname `minio:9000`. Presigned URLs returned to browsers will also use that host by default. To make links clickable from your host browser, set:

```
S3_PUBLIC_ENDPOINT=http://localhost:9000
```

in `.env.simnet` and re-up the stack. Gateway continues to use the internal endpoint for its S3 SDK calls while rewriting the presigned URL origins to `localhost:9000` for clients.

Website in simnet compose

The `make simnet-up` stack includes a `website` service that runs `npm run dev` with Turbopack. It mounts your local `website/` directory into the container for hot-reload. The app targets the local Gateway and Relay (http://localhost:8787 and http://localhost:9090) and requires Gateway CORS to allow `WEB_ORIGIN=http://localhost:3000` (already set in simnet compose).

Studio sidecar (optional profile)

To include the ComfyUI sidecar, enable the `studio` profile when bringing up simnet:

```
SIMNET_STUDIO=1 make simnet-up
```

Agents will run Studio jobs regardless (falling back to local synthetic generation if ComfyUI is not available). With the sidecar enabled, set `COMFY_DIRECT_URL=http://comfyui:8188` in your environment to route graph executions through ComfyUI.

Dev login

Visit http://localhost:3000/auth/dev-login and enter the master key. The page POSTs to `/api/auth/dev-login` with `Authorization: Bearer <key>` and redirects to `/dashboard` on success.

To surface magic-link tokens in the JSON response for troubleshooting, set `ENV=development` (any non-`production` value works) and `DEV_MAGIC_LINK_EXPOSE_TOKEN=true` before starting the Gateway. Leave the flag unset in shared environments so responses never leak tokens.

Testing steps

1) Start services (Gateway + Relay) and the website dev server.
2) Open Admin → Providers:
   - Relay: Send heartbeat → expect 200 and JSON echo/status.
   - Gateway: Provider heartbeat → expect 200 and, if available, any `assigned[]` leases render under Assignments.
   - Health panel pings `GET /readyz` for both bases (404 is handled gracefully).
   - DEV: Submit Studio smoke job → enqueues via `POST /v1/studio/jobs` and shows a local progress mock if streaming is not implemented.
3) Admin → Incidents:
   - With `NEXT_PUBLIC_ENABLE_DEV_ADMIN=1`, page uses Gateway dev endpoints:
     - `GET /v1/admin/incidents`, `POST /v1/admin/incidents`, `POST /v1/admin/incidents/:id/toggle`.
   - If endpoints are missing (404), automatically falls back to local storage.
4) Admin → Model Packs:
   - Uses Gateway dev endpoints with fallback to local storage:
     - `GET /v1/admin/packs`, `POST /v1/admin/packs`, `DELETE /v1/admin/packs/:id`.

Notes

- All new Admin wiring is DEV-only and guarded by `NEXT_PUBLIC_ENABLE_DEV_ADMIN`.
- Backend hints:
  - Incidents: `/v1/admin/incidents` backed by a simple table `incidents(id, when, severity, message, resolved)`.
  - Packs: `/v1/admin/packs` backed by `model_packs(id, name, cid, url, bytes)`.
  - Provider heartbeat (Gateway): `POST /v1/providers/heartbeat` requires ProviderAuth via `X-Provider-Key` or `Authorization: Provider <key>` and returns `assigned[]` leases.
- Simnet smoke (`scripts/simnet-test.sh`) now asserts Relay `/v1/providers` returns at least the `agent-a` and `agent-b` heartbeats with positive VRAM/concurrency; missing or offline entries will fail the check.
- The same smoke script enforces the embeddings contract:
  - By default it expects HTTP 400 with the canonical `Model <id> does not support Embeddings API` payload when the active chat model lacks embeddings support.
  - Set `SIMNET_EMBEDDINGS_SUCCESS_MODEL=<embedding-model>` to require a second request that must return a populated embedding vector, and optionally use `SIMNET_EMBEDDINGS_FAIL_MODEL=<chat-model>` to control which model is probed for the unsupported path.
- Frontend shared helpers:
  - `website/lib/env.ts` resolves bases from env → localStorage → defaults.
  - `website/lib/http.ts` provides `fetchJson` and `withProviderAuth`.

Pricing & Quotes (DEV)

- Public pricing endpoints:
  - `GET /v1/pricing` — summary with Studio WU
  - `GET /v1/pricing/models` — effective model pricing in credits with TTL hints
- Provider pricing (dynamic):
  - `PUT /v1/provider/pricing` — upsert asks (supports USD or credits, optional TTL)
  - `GET /v1/provider/pricing` — view current asks (includes TTL and expiry)
  - `POST /v1/provider/quote` — generate a time-limited quote id
  - `POST /v1/internal/providers/{id}/pricing` — internal variant (auth: Provider)
  - `POST /internal/provider_pricing` — simple ingest for local testing (no auth):
    `{ "provider_id":"p1", "model":"qwen", "price_per_1k_tokens":0.0003, "ttl_sec":120 }`

Simnet Bring-Up (One-File)

- make simnet-up — starts Postgres, Redis, Relay, Gateway, two agents, and an LLM backend (vLLM if GPU available; llama.cpp CPU fallback)
- make simnet-seed — seeds an admin session, grants credits (simulated), assigns provider payout wallets, and fires a few chat requests to generate receipts
- make simnet-epoch-test — while the simnet stack is running, seeds receipts if needed, runs the weekly aggregator, and validates the emitted artifacts/proofs under gateway/crates/epoch-aggregator/artifacts/<epoch>
- make run-epoch — runs the weekly aggregator once and writes artifacts under gateway/crates/epoch-aggregator/artifacts/<epoch>

End-to-end walkthrough (≈10 minutes)

1) Bring up the stack

   make simnet-up

2) Seed data (admin + credits + providers + sample jobs)

   make simnet-seed

3) Buy credits → In simnet, credits are granted via the internal webhook; check your balance:

   curl -fsS -H "Authorization: Bearer sk_dev_ChangeMe" http://localhost:8787/api/auth/dev-login
   curl -fsS http://localhost:8787/v1/billing/credits/summary | jq

4) Run chat via Gateway

   MODEL=$(curl -fsS http://localhost:8787/v1/models | jq -r '.data[0].id')
   curl -fsS -H "Authorization: Bearer sk_dev_ChangeMe" -H 'Content-Type: application/json' \
     -d '{"model":"'"$MODEL"'","messages":[{"role":"user","content":"ping"}],"max_tokens":8}' \
     http://localhost:8787/v1/chat/completions | jq

5) View invoices/rebates → Use the website dashboard in simnet; rebates finalize when running the weekly pipeline.

6) Run epoch aggregation (with artifact validation)

   make simnet-epoch-test

This target assumes `make simnet-up` is already running. It ensures sample receipts exist, runs the aggregator via the `weekly-runner` service, and validates that manifests, summaries, and proofs were produced under gateway/crates/epoch-aggregator/artifacts/<epoch>. Use `make run-epoch` if you simply want to execute the aggregator without the extra checks.
