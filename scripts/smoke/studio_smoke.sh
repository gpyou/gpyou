#!/usr/bin/env bash
set -euo pipefail

GATEWAY_BASE="${GATEWAY_BASE:-http://127.0.0.1:8787}"
API_KEY="${API_KEY:-sk_dev_ChangeMe}"

spec_json='{"kind":"image-generate","model":"sdxl-1.0","width":256,"height":256,"steps":8}'

echo "[studio] creating job at ${GATEWAY_BASE}"
resp=$(curl -fsS -H "Authorization: Bearer ${API_KEY}" -H 'Content-Type: application/json' \
  -d "${spec_json}" \
  "${GATEWAY_BASE%/}/v1/studio/jobs")
job_id=$(printf '%s' "$resp" | jq -r '.job_id // .id // empty')
if [[ -z "$job_id" ]]; then
  echo "[studio] failed to create job: $resp" >&2
  exit 1
fi
echo "[studio] job_id=$job_id"

echo "[studio] waiting for completion..."
deadline=$((SECONDS+60))
status=""
while (( SECONDS < deadline )); do
  st=$(curl -fsS -H "Authorization: Bearer ${API_KEY}" "${GATEWAY_BASE%/}/v1/studio/jobs/${job_id}" | jq -r '.status // .job_status // empty') || st=""
  status="$st"
  if [[ "$status" == "COMPLETED" ]]; then
    echo "[studio] completed"
    exit 0
  fi
  if [[ "$status" == "FAILED" || "$status" == "CANCELED" ]]; then
    echo "[studio] finished with status=$status" >&2
    exit 1
  fi
  sleep 2
done
echo "[studio] timeout waiting for job completion (last status=$status)" >&2
exit 1
