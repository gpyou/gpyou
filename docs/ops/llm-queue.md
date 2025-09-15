# LLM Queue Operations

This doc explains scheduling, timeouts, retries, and hedging behavior for the LLM job queue.

## Data Model

- `llm_jobs`: durable record for every request, including `status`, timestamps (`created_at`, `scheduled_at`, `dequeued_at`, `started_at`, `completed_at`), and accounting.
- `llm_leases`: multiple per job for hedging. Only one winner (`is_winner = true`) is allowed by a partial unique index.

## Scheduling

Jobs eligible for scheduling have `status='PENDING'` and `scheduled_at <= now()`.

Recommended selection pattern (SKIP LOCKED):

```sql
WITH next AS (
  SELECT id
  FROM llm_jobs
  WHERE status = 'PENDING'
    AND scheduled_at <= now()
  ORDER BY priority DESC, created_at
  FOR UPDATE SKIP LOCKED
  LIMIT $N
)
UPDATE llm_jobs j
SET status = 'ASSIGNED', dequeued_at = now()
FROM next
WHERE j.id = next.id
RETURNING j.id;
```

## Hedging

- A job may fan out to multiple providers (leases). On first token from a provider:
  - Mark that lease `is_winner=true`, `status='WINNER'`, `winner_at=now()` and cancel others (`status='CANCELED'`).
  - Gateways should only stream from the winner; all other streams are ignored.

## Timeouts

- `ASSIGNED` TTL: 3–5s (no ACK → `EXPIRED`).
- `RUNNING` TTL: rolling extension on token output; idle beyond threshold (e.g., 20s) → `EXPIRED` and optionally reschedule.
- A background task (`expire_llm_leases`) marks timed-out leases `EXPIRED` and reschedules jobs to `PENDING` if no winner and no active leases remain.

## Retries

- Use exponential backoff in `scheduled_at` upon a total failure (no winner), e.g.
  - retry 1: +1s
  - retry 2: +4s
  - retry 3: +16s
- Store retry count (`params->>'retry'`) or a dedicated column if stricter control is needed.

## Cancellation

- Client: `DELETE /v1/jobs/{id}` soft-cancels the job. Active leases become `CANCELED`. If the job already finished, no changes are made.
- Admin: `POST /admin/jobs/{id}/cancel` same effect, intended for operator intervention.

## Crash Recovery

- Durable state allows clean recovery after restarts.
- Orphaned `ASSIGNED`/`RUNNING` leases will be marked `EXPIRED` by the expiry task based on `lease_expires_at` and lack of updates.
- Jobs with no winner and no active leases are rescheduled to `PENDING`.

## Idempotency

- `idempotency_key` is recorded on `llm_jobs` to deduplicate rapid duplicates:
  - If a job is already `COMPLETED|RUNNING|ASSIGNED` with the same key, reuse the same `job_id`.
- For non-streaming requests, the response is also cached using the `Idempotency-Key` header (if provided) or request hash fallback.

## Metrics (Prometheus)

- `gpy_llm_queue_depth{region,model}` — PENDING jobs gauge.
- `gpy_llm_queue_age_seconds_bucket{bucket}` — age histogram for PENDING jobs.
- `gpy_llm_jobs_total{status,model,region}` — job lifecycle counters.
- `gpy_llm_leases_total{status}` — lease lifecycle counters.
- `gpy_llm_job_latency_seconds_bucket{model,region}` — time from created→completed (todo: wire exact observation on finalization).
- `ttft_ms{provider,model,region}` — time to first token, from hedging stream path.

## Dashboards

- A reference Grafana dashboard is provided at `/ops/grafana/dashboards/llm.json`.

## Operational Tips

- Keep `lease_ttl` short enough to fail fast but long enough for slow providers to ACK.
- Monitor p95 TTFT and queue age; rising values indicate provider backpressure or model hot spots.
- Use admin list filters to inspect specific model/region queues when debugging.

