# Incident Runbooks

This document outlines common incidents and the steps to triage and mitigate them.

## High Job Error Rate

- Signal: `GatewayHighErrorRate` alert firing.
- Check Grafana: Gateway Overview → Error Rate panel; filter by model/region.
- Inspect recent failures in `llm_jobs` (admin UI or `SELECT * FROM llm_jobs WHERE status='FAILED' ORDER BY completed_at DESC LIMIT 50`).
- Look for provider clusters failing via Relay dashboard; consider disabling affected providers.
- Mitigation:
  - Reduce ingress (rate limits) on affected projects.
  - Scale provider capacity or failover to alternative regions/models.
  - Roll back recent deploys if correlated.

## Deep Queue

- Signal: `GatewayDeepQueue` alert firing.
- Check queue depth per model in Grafana; spot hot models/regions.
- Verify Relay providers online and concurrency.
- Mitigation:
  - Temporarily lower `hedge_after` to speed winners.
  - Increase provider concurrency or spin up additional nodes.
  - Enable admission control for low‑priority traffic.

## Low Providers Online

- Signal: `LowProvidersOnline` alert firing.
- Check Relay health (`/readyz`) and provider heartbeats.
- Review recent provider join/leave events in Grafana.
- Mitigation:
  - Investigate networking or auth issues blocking heartbeats.
  - Restart Relay if stuck; verify Redis/DB connectivity if used.
  - Page provider on‑call if a fleet outage.

## Restore Drill

- Run the documented restore procedure in `docs/ops/backups.md` quarterly.
- Record drill metadata (date, operator, duration, any issues) in this file.

## Gateway Environment Vars

- `S3_EPOCH_BUCKET` — S3 bucket that stores published epoch artifacts (required to serve `/admin/epochs/:epoch`).
- `S3_EPOCH_REGION` — Region for the epoch bucket; falls back to `S3_REGION` if unset.
- `S3_EPOCH_ENDPOINT` — Optional custom S3 endpoint URL (e.g., LocalStack/MinIO) for epoch fetches.
- `S3_EPOCH_PREFIX` — Key prefix (without the epoch number) where artifacts live, for example `artifacts/epochs`.
- `S3_EPOCH_CDN_BASE_URL` — Optional CDN or public HTTP base used when presenting canonical download links.
