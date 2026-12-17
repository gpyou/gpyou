# From a browser prompt to a GPU response

[GPYou Network](../README.md) / Inference integration

A chat user wants to see the answer arrive as the model writes it. A sales tool needs the whole answer before it can check a recommendation. Both clients can use `POST /v1/chat/completions`. The request's `stream` flag and the available provider route determine how the response comes back.

## Send a request

Start the [local gateway and model server](../DEVELOPMENT.md#single-server-development). In Bash, export a disposable development project key as `GPYOU_API_KEY`. These commands need `curl` and `jq`. Use invented notes only. The gateway can store the full request in `llm_jobs.spec`, and the chat UI also stores messages in PostgreSQL.

```bash
export GPYOU_BASE=http://127.0.0.1:8787
GPYOU_MODEL=$(curl -fsS "$GPYOU_BASE/v1/models" |
  jq -er 'first(.data[] | select(.id != "gpy/auto") | .id)')
export GPYOU_MODEL
printf 'Using %s\n' "${GPYOU_MODEL:?No concrete model found}"
```

The [model list](../gateway/crates/api-gateway/src/routes/models.rs) includes a virtual routing option, `gpy/auto`. For reproducible comparisons, select a concrete ID served by the runtime. If several models are available, set `GPYOU_MODEL` to the one under test.

```bash
payload=$(jq -cn --arg model "$GPYOU_MODEL" '{
  model: $model,
  stream: false,
  temperature: 0,
  max_tokens: 96,
  messages: [
    {role: "system", content: "Identify the latest requested contact method. Cite its note number."},
    {role: "user", content: "1. Call about the spring offer. 2. Service starts at noon. Email the details instead."}
  ]
}')
curl -fsS -D - "$GPYOU_BASE/v1/chat/completions" \
  -H "Authorization: Bearer ${GPYOU_API_KEY:?Set a development key}" \
  -H 'Content-Type: application/json' --data "$payload"
```

Look for `choices[0].message.content` in the JSON. The merchant requested email in note 2. An HTTP 200 alone cannot tell you whether the model caught the correction. The [six-case evaluation](examples/merchant-follow-up.md) checks both the action and the supporting note.

On a fresh response, keep `X-Request-ID` to trace the call and `GPY-Job-ID` to [inspect job status](api/jobs.md). A cached response can omit both. This API accepts [text messages and a subset of generation settings](../gateway/crates/api-gateway/src/types/openai.rs). Check the request type before using other SDK features.

## How the browser gets an answer

```mermaid
sequenceDiagram
    participant UI as Browser
    participant G as Gateway
    participant R as Relay
    participant A as Provider agent
    participant M as Model server
    UI->>G: Save user message to thread
    UI->>G: Send history and prompt
    opt Scheduling enabled
        G->>R: Request a provider
        R-->>G: Targets or no assignment
    end
    alt Scheduled streaming request
        G->>A: Start inference
        A->>M: Request completion
        M-->>A: Text deltas
        A-->>G: Event stream
        G-->>UI: Forward winning stream
    else No assignment
        G->>M: Use configured upstream
        M-->>G: Response
        G-->>UI: Buffered body
    end
    opt Nonempty answer parsed
        UI->>G: Save assistant text to thread
    end
```

1. **Build the context.** The [Next.js client](../website/app/chat/page.tsx) saves the user turn, then sends earlier messages plus the new turn. The model sees the supplied text. The [thread API](../gateway/crates/api-gateway/src/routes/chat_ui.rs) separately checks project ownership, stores history and supports search.
2. **Choose a route.** The [Rust handler](../gateway/crates/api-gateway/src/routes/chat.rs) authenticates the project, attempts to record the job and asks the [relay client](../gateway/crates/api-gateway/src/relay.rs) for a provider when configured. The [Go scheduler](../relay/internal/scheduler/scheduler.go) weighs cached models, queue estimates, latency, price and affinity among eligible providers.
3. **Run inference.** A [provider agent](../agent/src/llm/mod.rs) proxies requests to an inference server. A scheduled request with `stream: false` uses just the primary. With no assignment the gateway calls `VLLM_BASE_URL` directly. That path buffers the body and sets a JSON content type, even when the upstream sends events. Use `stream: false` for that path.
4. **Render the reply.** On a scheduled stream the browser appends `choices[0].delta.content` to a temporary reply. **Stop** aborts the browser request. After reading a nonempty answer the client posts the assistant text to the thread. The simulation's [Python validator](../scripts/parse_chat_stream.py) checks stream termination more strictly than the browser does.

## What if a provider stalls?

A second GPU can reduce the wait, but it may do duplicate work. When hedging is enabled and a backup is available, the [dispatch policy](../gateway/crates/api-gateway/src/dispatch/hedge.rs) limits the number of attempts and varies their start times. The first upstream chunk determines which stream to forward. The gateway tries to stop the other attempt. It returns HTTP 504 if the scheduled stream has no winner within its 30-second wait.

The [scheduler test](../relay/internal/scheduler/scheduler_test.go) supplies a 1,000 ms moving average and expects an 800 ms backup delay hint. This is a policy example. The [mock provider tests](../gateway/crates/api-gateway/tests/hedge_stream_test.rs) cover a fast primary and a backup that wins. To decide whether to enable hedging, compare time to first **visible text**, failed requests and GPU work per completed response on the same prompts. A first byte can contain only metadata.

## Verify a scheduled stream

Once a provider route is working, reuse `payload` from above in the same Bash session. This command waits for all events before printing the reconstructed text and finish reason. Omit the last pipe to watch the raw stream.

```bash
set -o pipefail
curl -fsSN "$GPYOU_BASE/v1/chat/completions" \
  -H "Authorization: Bearer $GPYOU_API_KEY" \
  -H 'Content-Type: application/json' \
  --data "$(jq -c '.stream = true' <<<"$payload")" |
  python3 scripts/parse_chat_stream.py
```

Require a nonempty answer and a terminal `[DONE]` event. Check `finish` separately for truncation. The parser prints its input on error, so keep sensitive material out of these examples.

### Current integration limits

- **Provider paths.** [Simnet](../docker-compose.simnet.yml) advertises bare provider origins. The [relay](../relay/internal/httpserver/server.go) accepts a root path, the [agent](../agent/src/llm/mod.rs) defaults to `/v1`, and the gateway appends `/chat/completions` to the advertised base. Verify the resulting path end to end. A healthy heartbeat can coexist with a failed chat request.
- **Job tracking.** The [relay lease generator](../relay/internal/leases/leases.go) emits 16 hex characters. The gateway expects UUIDs for lease and provider IDs in its primary lease write. Simulated names such as `agent-a` also fail that check. A response can reach the browser without a matching durable lease. See [queue operations](ops/llm-queue.md).
- **Usage.** The [daily query](../gateway/crates/api-gateway/src/routes/usage.rs) groups receipt rows by project and day. Non-streaming output counts use upstream completion tokens when available. Streaming counts are [estimates](../gateway/crates/api-gateway/src/tokenization.rs) from a background snapshot that can precede the final event. Use client observations for completion and quality checks.
