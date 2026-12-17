# Track an inference job

[Inference walkthrough](../inference.md) · [Queue operations](../ops/llm-queue.md) · [Route definitions](../../gateway/crates/api-gateway/src/routes/mod.rs)

A chat completion carries the answer. A job record helps explain where the request ran, how long it took and what state the gateway last recorded. Use the `GPY-Job-ID` header from a fresh completion for lookups. Keep `X-Request-ID` for logs. A response served from the idempotency cache can omit those headers.

## Inspect one request

Use the same project bearer key as the original chat call. After [setting up the gateway](../inference.md#send-a-request), set `JOB_ID` to the returned UUID and run the following from Bash.

```bash
curl -fsS -H "Authorization: Bearer $GPYOU_API_KEY" \
  "$GPYOU_BASE/v1/jobs/${JOB_ID:?Set the job UUID}" | jq

curl -fsSN -H "Authorization: Bearer $GPYOU_API_KEY" \
  "$GPYOU_BASE/v1/jobs/$JOB_ID/events"
```

The [status stream](../../gateway/crates/api-gateway/src/routes/llm.rs) emits `event: status` with `job_id`, `status`, `model` and `ts`. It polls about every half second for up to roughly 30 seconds and can close sooner when `ended_at` is present. A missing row or lookup failure can produce `event: error` with `not_found`. Read status again if the stream closes before a terminal state. To display assistant text, use the [chat completion stream](../inference.md#verify-a-scheduled-stream).

## Project endpoints

| Method and path | Result |
| --- | --- |
| `GET /v1/jobs/{id}` | Stored status, model, region, timestamps, output tokens and error code. Omits the prompt. |
| `GET /v1/llm/jobs/{id}` or `GET /v1/jobs/llm/{id}` | Lowercase status with `created_at`, `updated_at` and a `meta` object for model, region, start, end and error code. |
| `GET /v1/jobs/{id}/events` | The same status events are available under `/v1/llm/jobs/{id}/events` and `/v1/jobs/llm/{id}/events`. |
| `GET /v1/llm/jobs?limit=10` | Recent jobs, newest first. The default limit is 50 and the maximum is 200. The [list includes the request specification](../../gateway/crates/api-gateway/src/routes/chat.rs), which can contain prompts. |
| `DELETE /v1/jobs/{id}` | Sets the job to `CANCELED` and cancels assigned or running lease records in a transaction. |

The raw status view distinguishes `PENDING`, `ASSIGNED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELED` and `EXPIRED`. The namespaced views map `PENDING` to `queued` and group failure, cancellation and expiry under `failed`. Use the raw view to distinguish them. Check the actual completion body and finish reason before accepting an answer.

**Cancellation can overwrite a finished status.** Both cancellation routes check project ownership but do not guard the job update by its prior state. Avoid canceling completed work. A database status change alone cannot confirm upstream GPU execution stopped.

Studio uses a separate handler. `GET /v1/jobs/studio/{id}` and `GET /v1/studio/jobs/{id}` expose the same Studio status. Append `/events` to either path for Studio progress.

## Admin endpoints

The [administrative handlers](../../gateway/crates/api-gateway/src/routes/admin.rs) require both an [admin session](../../gateway/crates/api-gateway/src/auth/admin.rs) and project authentication in normal operation. A configured development override is available locally.

- `GET /admin/jobs` lists up to 200 recent project jobs. Filter by `status`, `model`, `region` or `since` (creation timestamp).
- `GET /admin/jobs/{id}` includes the full job and its leases. Treat this response as sensitive.
- `POST /admin/jobs/{id}/cancel` commits the canceled job state, then requests cancellation of each active lease.

## Retries and idempotency

Send a unique `Idempotency-Key` per logical operation and reuse it only for identical retries. For non-streaming requests with the header, the [response cache](../../gateway/crates/api-gateway/src/idempotency.rs) checks the project and key first, then the request hash within that project. A key reused with different input can return the old answer.

For job tracking, the gateway looks for an assigned, running or completed job with the same project and key. Without the header it derives a key from the API key ID, model, request and a ten-second time bucket. A repeated job ID can still initiate another provider call. Never use job counts alone to infer how many attempts ran or how many people received an answer.
