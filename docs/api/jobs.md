# Jobs API

Minimal, user-safe job status plus admin controls for queued LLM requests.

Base path: `/v1`

## Public Endpoints

- GET `/v1/jobs/{id}`
  - Returns minimal status safe for end users.
  - Response:
    - `id` (UUID)
    - `status` (`PENDING|ASSIGNED|RUNNING|COMPLETED|FAILED|CANCELED|EXPIRED`)
    - `created_at`, `started_at?`, `completed_at?`
    - `model` (string)
    - `region?` (string)
    - `output_tokens?` (int)
    - `error_code?` (string)
  - Notes: no prompts, inputs or sensitive params are exposed.

- GET `/v1/jobs/{id}/events` (SSE)
  - Emits `status` changes as Server-Sent Events while the job runs.
  - Event: `status`, `model`, `ts`.

- DELETE `/v1/jobs/{id}`
  - Soft-cancel a job if still active (auth required). Cancels active leases and transitions job to `CANCELED`.

## Namespaced Endpoints

Explicit namespaces for client clarity. These are aliases of the above:

- GET `/v1/jobs/llm/{id}` — LLM job status (alias of `/v1/llm/jobs/{id}`)
- GET `/v1/jobs/llm/{id}/events` — LLM SSE (alias of `/v1/llm/jobs/{id}/events`)
- GET `/v1/jobs/studio/{id}` — Studio job status (alias of `/v1/studio/jobs/{id}`)
- GET `/v1/jobs/studio/{id}/events` — Studio SSE (alias of `/v1/studio/jobs/{id}/events`)
- GET `/v1/llm/jobs/{id}` — LLM status (compat)
- GET `/v1/llm/jobs/{id}/events` — LLM SSE (compat)

## Admin Endpoints

Admin endpoints require admin scope on the API key.

- GET `/admin/jobs?status=…&model=…&region=…&since=…`
  - Lists latest 200 jobs for the project (filters optional).
  - Returns rows with: `id, project_id, api_key_id?, model, region?, status, priority, created_at, scheduled_at?, dequeued_at?, started_at?, completed_at?`.

- GET `/admin/jobs/{id}`
  - Full job details as JSON plus all leases.

- POST `/admin/jobs/{id}/cancel`
  - Soft-cancel the job and mark active leases `CANCELED`.

## Idempotency

- For non-streaming requests, the Gateway supports the `Idempotency-Key` header and deduplicates by the canonical request hash as a fallback.
- For streaming chat, jobs are persisted with an `idempotency_key`:
  - If a prior job with the same key is `COMPLETED|RUNNING|ASSIGNED`, the same `job_id` is reused.

## Job Lifecycle

Queued → Assigned → Running → Completed | Failed | Canceled (| Expired)

- PENDING (Queued): persisted and ready to schedule (`scheduled_at <= now()`).
- ASSIGNED: dequeued for relay/provider; `dequeued_at` set.
- RUNNING: provider ACK/first token; `started_at` set.
- COMPLETED: final result persisted; token counts and `completed_at` set.
- FAILED: error_code/detail set.
- CANCELED: client/admin cancel; active leases marked `CANCELED`.
- EXPIRED: timeout; will be rescheduled unless limits reached.

## SSE Usage Example

```bash
curl -N -H "Authorization: Bearer sk_..." \
  https://api.yourdomain/v1/jobs/00000000-0000-7000-8000-000000000001/events
```

Each message is `event: status\ndata: {…}\n\n`.
