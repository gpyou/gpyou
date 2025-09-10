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

Dev login

Visit http://localhost:3000/auth/dev-login and enter the master key. The page POSTs to `/api/auth/dev-login` with `Authorization: Bearer <key>` and redirects to `/dashboard` on success.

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
- Frontend shared helpers:
  - `website/lib/env.ts` resolves bases from env → localStorage → defaults.
  - `website/lib/http.ts` provides `fetchJson` and `withProviderAuth`.

