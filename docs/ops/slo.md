# SLOs

Service level objectives for the public API and scheduling path.

- Availability: 99.9% monthly for `/v1/chat/completions` (excluding third‑party upstream outages).
- Latency: p95 end‑to‑end job latency (created→completed) under 4s during normal load; p99 under 10s.
- Error budget: Job failure ratio under 2% per 30‑day window (FAILED + EXPIRED + CANCELED over total).
- Freshness: Provider registry ≥ 95% of expected capacity online during peak hours.

These are measured via Prometheus metrics and Grafana dashboards:

- Latency: `gpy_llm_job_latency_seconds_bucket` → p95/p99 via histogram_quantile
- Error ratio: `gpy_llm_jobs_total{status=…}` rates
- Capacity: `relay_registry_providers`, `relay_provider_join_total`, `relay_provider_leave_total`

