# GPYou Admin and simulated services

[Development setup](DEVELOPMENT.md) · [Web app](website/README.md) · [Trace an inference request](docs/inference.md)

Use the Admin tools to see which providers are available, confirm what the gateway can reach and compare an inference request with the usage it records. Run these checks on an isolated development machine with synthetic data.

## Connect the browser

The [simulation](DEVELOPMENT.md#simulated-network) launches the website on `http://localhost:3000`. For a standalone web server, copy the relevant settings from [the website template](website/.env.example) into `website/.env.local` before starting Next.js.

```dotenv
NEXT_PUBLIC_GATEWAY_BASE=http://localhost:8787
NEXT_PUBLIC_RELAY_BASE=http://localhost:9090
NEXT_PUBLIC_ENABLE_DEV_ADMIN=1
```

1. Open [Admin](http://localhost:3000/admin), enter the development project key and choose **Save**. The browser stores the gateway, relay and keys locally. See the [environment helpers](website/lib/env.ts) and [HTTP client](website/lib/http.ts).
2. Choose **Gateway health** and **List models**. A passing health check only confirms that the process is running. Compare the model list with the one served on port 8000.
3. For a local admin session, open [Dev login](http://localhost:3000/auth/dev-login). The page posts the configured development override key to `/api/auth/dev-login` and redirects to the dashboard. Use the same hostname throughout the session.
4. Check the project usage table after [sending a completion](docs/inference.md#send-a-request). Usage writes run in the background. Refresh the table and compare the daily receipt count with your request log.

Browser calls that depend on a session need cookies and an explicit allowed origin. Simnet uses `WEB_ORIGIN=http://localhost:3000`. For a separate setup, check gateway and relay CORS settings, including credential support. The local admin page can open without a session in development. The backend still applies its own authentication checks.

For isolated magic-link debugging only, the gateway can include the token in its JSON response with `ENV=development` and `DEV_MAGIC_LINK_EXPOSE_TOKEN=true`. Leave this off in shared environments.

## Inspect provider state

| Check | What to verify |
| --- | --- |
| Relay heartbeat | The [Providers page](website/app/(admin)/admin/providers/page.tsx) posts to `/v1/provider/heartbeat`. A successful heartbeat returns HTTP 204. Check `GET /v1/providers` for the registration. |
| Gateway heartbeat | `POST /v1/providers/heartbeat` requires provider authentication. The response can include assignments under `assigned`. |
| Readiness | Check `/readyz` on both services. The gateway checks PostgreSQL and Redis. Use a completion to test actual inference. |
| Incidents and model packs | The [incidents](website/app/(admin)/admin/incidents/page.tsx) and [packs](website/app/(admin)/admin/packs/page.tsx) pages can fall back to browser storage when the dev routes are unavailable. Confirm the backing store before relying on changes across browsers. |

The [smoke checks](scripts/simnet-test.sh) expect `agent-a` and `agent-b` to report positive available VRAM and concurrency. A registration alone cannot prove the chat route works. Review the [provider path and lease limits](docs/inference.md#current-integration-limits).

The default embeddings probe expects a rejection if the active chat model cannot produce embeddings. Set `SIMNET_EMBEDDINGS_FAIL_MODEL` to select that model. Set `SIMNET_EMBEDDINGS_SUCCESS_MODEL` to add a positive test that requires a populated vector.

## Studio and storage

Run `SIMNET_STUDIO=1 make simnet-up` with your model profile flags to include ComfyUI. The Compose agents use `COMFY_DIRECT_URL=http://comfyui:8188`. For a manual setup, configure that URL to match your sidecar. Check agent logs to distinguish model execution from synthetic output. The provider page can submit a smoke job through `POST /v1/studio/jobs`.

When using MinIO, the gateway can reach `minio:9000` inside Compose. If the host browser cannot resolve that name, set `S3_PUBLIC_ENDPOINT=http://localhost:9000` in `.env.simnet` and recreate the affected services. The gateway can then return a browser-facing origin for signed links.

## Pricing and usage

| Operation | Endpoint |
| --- | --- |
| Public pricing and effective model rates | `GET /v1/pricing` and `GET /v1/pricing/models` |
| Read or update a provider's rates and expiry | `GET` or `PUT /v1/provider/pricing` |
| Request a time-limited quote | `POST /v1/provider/quote` |
| Provider-specific pricing | `GET` or `POST /v1/internal/providers/{id}/pricing` |
| Development pricing import | `POST /internal/provider_pricing` with provider or admin authentication |

The [provider pricing handler](gateway/crates/api-gateway/src/routes/provider_pricing.rs) checks whether dynamic pricing is enabled. See [gateway pricing](gateway/README.md#model-pricing) for the separate admin model rate table.

## Exercise a development settlement

Use a disposable simulated network. These commands create development records and can generate inference traffic. Keep the same model profile flags used at startup.

1. `make simnet-seed` starts the stack, creates a development admin session, grants simulated credits, configures provider wallets and sends sample chat requests. The [seed script](scripts/simnet-seed.sh) uses an internal webhook for test credits.
2. Check the dashboard for the balance and the usage table for receipts. The billing summary at `GET /v1/billing/credits/summary` needs a session cookie.
3. Run `make simnet-epoch-test` on the running stack to seed receipts if necessary, run the weekly aggregator and check the generated manifest, summaries and proofs. Use `make run-epoch` for aggregation alone.

Look under `gateway/crates/epoch-aggregator/artifacts/<epoch>` for the output. See the [aggregator guide](gateway/crates/epoch-aggregator/README.md) and [settlement design](docs/onchain/merkle-payouts.md) for details.
