# Run GPYou locally

[Project overview](README.md) · [Inference walkthrough](docs/inference.md) · [Admin and Studio](README-dev.md)

Start with the smallest check that answers your question. Run commands from the repository root. Keep development ports on an isolated machine and use synthetic data. The Compose files enable development credentials and publish ports.

| Goal | Start here | What it checks |
| --- | --- | --- |
| Inspect streaming behavior without a model | [Offline tests](#offline-tests) | Content assembly, bad JSON and stream termination |
| Request an actual answer | [Single-server development](#single-server-development) | Model discovery and non-streaming inference |
| Compare answers with known labels | [Merchant follow-up](docs/examples/merchant-follow-up.md) | Contact choice and source citation |
| Exercise scheduling and streaming | [Simulated network](#simulated-network) | Two provider identities, chat, embeddings and optional load |

## Offline tests

Use Python 3.9 or newer. No dependency installation is required.

```bash
python3 -m unittest discover -s tests/simnet -p 'test_parse_chat_stream.py' -v
```

To see what a client reconstructs from two text fragments, pipe these sample events into the [same parser](scripts/parse_chat_stream.py) used by the simulation.

```bash
python3 scripts/parse_chat_stream.py <<'SSE'
data: {"choices":[{"delta":{"content":"Email"},"finish_reason":null}]}

data: {"choices":[{"delta":{"content":" the details."},"finish_reason":"stop"}]}

data: [DONE]
SSE
```

Expect `{"text": "Email the details.", "finish": "stop"}`. Delete the last data line to see an incomplete stream rejected. The example uses hand-written events.

## Single-server development

Use Bash, Docker with Compose, `curl` and `jq`. The first run can download images and model weights. The [startup script](scripts/dev-up.sh) uses vLLM with an NVIDIA runtime or [llama.cpp on CPU](docker-compose.cpu.yml). Set `FORCE_CPU_LLM=1` to select the latter. To supply a GGUF file, set `LOCAL_LLM_DIR` to its host directory and `LLAMA_MODEL_PATH` to `/models/<filename>.gguf` inside the container.

```bash
./scripts/dev-up.sh --no-agent
curl -fsS http://127.0.0.1:8787/readyz
curl -fsS http://127.0.0.1:8787/v1/models | jq -r '.data[].id'
```

This starts PostgreSQL, Redis, the relay, a model server and the gateway. It applies [migrations](gateway/migrations) and seeds development records. With no registered provider, the gateway uses its configured model server. Use **non-streaming** requests on this path.

Set the project key in the current Bash session, then [send a completion](docs/inference.md#send-a-request). The default local override in [Compose](docker-compose.yml) is `sk_dev_ChangeMe` for the project and `pk_dev_ChangeMe` for provider operations. Keep these values confined to development.

```bash
read -rsp 'Development project key > ' GPYOU_API_KEY
export GPYOU_API_KEY
printf '\n'
```

| Check | Expected signal |
| --- | --- |
| Gateway `/health` on port 8787 | The process responds with HTTP 200 |
| Gateway `/readyz` | PostgreSQL and Redis respond |
| Runtime `/v1/models` on port 8000 | The server lists a loaded model |
| Gateway `/v1/models` | The gateway can reach the runtime and can add the `gpy/auto` routing option |
| [Chat completion](docs/inference.md#send-a-request) | A nonempty assistant answer that addresses the prompt |

Start the [web app](website/README.md) separately for this stack. The browser asks for streaming by default. Use the scheduled path below to test incremental rendering. For backend logs run `./scripts/dev-logs.sh`. The cleanup script `./scripts/dev-down.sh` **removes volumes**. Use `docker compose stop` with the matching Compose file to preserve local data.

## Simulated network

Use this stack separately because it shares ports with the single-server setup. You also need GNU Make, Python 3 and `nc`. The [Makefile](Makefile) selects a [Compose profile](docker-compose.simnet.yml) and starts the website on port 3000, the gateway on 8787, the relay on 9090 and two provider agents. Both agents use the same inference backend.

Create `.env.simnet` from the template if you have no local configuration yet.

```bash
test -f .env.simnet || cp .env.simnet.example .env.simnet
```

Choose one profile. The GGUF options require `LOCAL_LLM_DIR` and `LLAMA_MODEL_PATH` as described above. For a local vLLM model, point `VLLM_MODEL_PATH` at a model directory under the `/models` mount.

| Runtime | Start and run smoke checks without load |
| --- | --- |
| vLLM on NVIDIA | `make smoke USE_GGUF=0 USE_GGUF_CPU=0` |
| llama.cpp with GPU offload | `make smoke USE_GGUF=1` |
| llama.cpp on CPU | `make smoke USE_GGUF=0 USE_GGUF_CPU=1` |

The [smoke script](scripts/simnet-test.sh) probes model discovery, JSON and streaming chat, relay registration, embeddings and direct agent access. A healthy model server alone is insufficient. If scheduled chat returns 404 or 504, compare the agent route with the advertised provider URL and see the [current integration limits](docs/inference.md#current-integration-limits).

Use `make simnet-up` to start without tests, `make simnet-ps` to check containers and `make simnet-logs` to tail them. Keep the same profile flags across commands. For a non-destructive pause, run the following with the profile and URL for your backend. This example uses CPU GGUF.

```bash
LLM_BASE_URL=http://llama-cpp-cpu:8000/v1 docker compose \
  --env-file .env.simnet --profile gguf-cpu -f docker-compose.simnet.yml \
  -p gpyou-simnet stop
```

**Cleanup warning.** `make simnet-down`, `make simnet-test-down` and `make simnet-reup` can delete volumes, remove containers attached to the simnet network and stop unrelated vLLM containers. Inspect the [cleanup recipe](Makefile) before using them on a shared host.

### Load checks

After a successful smoke run, `make load` exercises JSON and streaming requests. `make simnet-test` runs both smoke and load. Use an isolated test target. The runner sends the development key to the configured URL.

| Scenario | Default workload outside the CPU profile | Overrides |
| --- | --- | --- |
| Short JSON reply | 50 workers, 200 requests | `LT_RPS`, `LT_DURATION_S`, `LT_MIN_SUCCESS_RATE`, `LT_REQ_TIMEOUT_S`, `LT_CHAT_URL` |
| Streamed reply | 15 workers, 90 requests | `LT_STREAM_RPS`, `LT_STREAM_DURATION_S`, `LT_STREAM_MIN_SUCCESS_RATE`, `LT_STREAM_REQ_TIMEOUT_S`, `LT_STREAM_URL` |

`LT_URL` sets a common target. The script multiplies the configured rate by duration for request count and uses the rate as a concurrency limit. Actual throughput depends on response time. The report counts HTTP 200 responses and computes p50 and p95 elapsed times over successes. Check stream contents and answer quality separately.

## Optional billing checks

Billing setup is independent of the chat examples.

1. `stripe login` to authenticate the Stripe CLI.
2. Get your API keys from the Stripe Dashboard in test mode. Set them as `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`.
   The website exposes the publishable key as `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` via [`next.config.ts`](website/next.config.ts).
3. To test webhooks, run `stripe listen --forward-to http://localhost:8787/webhooks/stripe` and set the printed `STRIPE_WEBHOOK_SECRET`.

For a local test, the internal webhook accepts either payload below. Substitute an existing test checkout session. If configured, include the shared secret in the `X-Internal-Stripe-Secret` header. The balance endpoint needs a signed-in session.

```bash
curl -X POST http://localhost:8787/internal/stripe/webhook \
  -H 'Content-Type: application/json' \
  -d '{"stripe_session_id":"cs_test_123"}'

# Alternatively, use the event format
curl -X POST http://localhost:8787/internal/stripe/webhook \
  -H 'Content-Type: application/json' \
  -d '{"id":"evt_test_1","type":"checkout.session.completed","data":{"object":{"id":"cs_test_123"}}}'

# Inspect balance and recent credits transactions for the logged-in user
curl -s --cookie "session=..." http://localhost:8787/v1/billing/credits/summary | jq
```
