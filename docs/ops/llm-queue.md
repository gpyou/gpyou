# Inference jobs, leases and recovery

[Chat request flow](../inference.md) · [Job status API](../api/jobs.md) · [Grafana dashboard](../../ops/grafana/dashboards/llm.json)

The [chat handler](../../gateway/crates/api-gateway/src/routes/chat.rs) dispatches work during the HTTP request. PostgreSQL holds job state for inspection and recovery. The background tasks sample the queue and expire leases. Returning a job to `PENDING` does not by itself start a new inference call.

## Read the records at the right level

| Record | What it represents | What can go wrong |
| --- | --- | --- |
| `llm_jobs` | A logical job with project, model, request, routing metadata, status and timestamps | A retry may reuse an ID. The request specification can include conversation text. |
| `llm_leases` | One provider attempt associated with a job | A primary and backup can both start. Some routes skip persistence when IDs fail UUID parsing. |
| `usage_receipts` | A usage record written separately from response delivery | A write can lag or fail. Stream counts can reflect a partial snapshot. |

The [queue migration](../../gateway/migrations/0043_llm_queue_upgrade.sql) permits one flagged winner per job. The [hedging migration](../../gateway/migrations/0050_dispatch_hedging_contract.sql) permits one receipt per non-null hedge group. Neither constraint requires a row to exist. Joining every attempt to every receipt can multiply the reported usage.

For one job in a local PostgreSQL database, set the psql variable `job_id` to the UUID. This read-only query counts attempts separately and omits prompt text.

```sql
SELECT j.id, j.model, j.status, j.created_at, j.started_at, j.completed_at,
       COUNT(l.id) AS recorded_attempts,
       COUNT(l.id) FILTER (WHERE l.is_winner) AS recorded_winners
FROM llm_jobs j
LEFT JOIN llm_leases l ON l.job_id = j.id
WHERE j.id = :'job_id'::uuid
GROUP BY j.id, j.model, j.status, j.created_at, j.started_at, j.completed_at;
```

## Investigate a slow or missing reply

1. **Check the runtime.** Compare the gateway and model server responses to `GET /v1/models`. Confirm that the model ID resolves. Test a non-streaming call first.
2. **Inspect routing.** Check `GET /v1/providers` on the relay for capacity and model information. Confirm that the gateway reaches the same completion path the agent serves. See the [simnet path and ID constraints](../inference.md#current-integration-limits).
3. **Separate first response from completion.** The [dispatch policy](../../gateway/crates/api-gateway/src/dispatch/hedge.rs) can schedule a delayed backup. The gateway selects a stream at the first upstream chunk and tries to cancel competing attempts. Compare that timestamp with the first visible text and the last event in the client.
4. **Reconcile the result.** Use the request ID in logs and the job ID in the [status API](../api/jobs.md). The scheduled path waits up to 30 seconds for a winner before returning 504 and attempting to mark the job expired. Check the client result before retrying.

## Expiry and retries

The [expiry task](../../gateway/crates/api-gateway/src/llm_queue.rs) checks roughly every two seconds. It expires overdue assigned or running leases. An assigned or running job with no winner and no remaining active leases can return to `PENDING`. This can include a job with no recorded leases. The [startup code](../../gateway/crates/api-gateway/src/main.rs) runs this task alongside metrics collection.

If adding a separate retry worker, select due pending rows by priority and creation time, claim them transactionally with `FOR UPDATE SKIP LOCKED`, and bound retries with backoff. Treat this as a proposed recovery strategy. Check the [idempotency behavior](../api/jobs.md#retries-and-idempotency) before replaying a request.

## Metrics

The gateway exposes Prometheus metrics at `/metrics`. Check the [instrument definitions](../../gateway/crates/api-gateway/src/metrics.rs) and actual observations together.

- `gpy_llm_queue_depth` groups pending jobs by region and model. The sampler runs about every five seconds.
- `gpy_llm_queue_age_seconds_bucket` samples the oldest 200 pending rows. A long-waiting job can appear in multiple samples.
- `ttft_ms` and `gpy_first_token_latency_ms` track the start of a winning stream. The first chunk may carry only metadata.
- `gpy_llm_jobs_total`, `gpy_llm_leases_total` and `gpy_llm_job_latency_seconds` are defined for lifecycle reporting. Verify coverage of the path under test before treating these as end-to-end totals.
