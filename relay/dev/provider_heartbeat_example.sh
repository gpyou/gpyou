#!/usr/bin/env bash
set -euo pipefail
RELAY="${RELAY:-http://127.0.0.1:9090}"

PROVIDER_ID="${PROVIDER_ID:-00000000-0000-7000-0000-000000000001}"
PROVIDER_URL="${PROVIDER_URL:-http://127.0.0.1:8000/v1}"

curl -sS -X POST "$RELAY/v1/provider/heartbeat" \
  -H 'content-type: application/json' \
  -d @- <<JSON
{
  "provider_id": "$PROVIDER_ID",
  "provider_url": "$PROVIDER_URL",
  "region": "global",
  "capabilities": ["llm"],
  "gpus": [{"name":"RTX 4090","vram_gb":24}],
  "available_vram_gb": 20,
  "running_jobs": 0,
  "max_concurrency": 4,
  "perf_norm": 1.0,
  "cache": { "base_models": ["qwen2.5:14b"], "loras": 0, "controlnets": 0 },
  "queue_eta_ms": 0,
  "models": ["qwen2.5:14b","mistral","llama3.1:8b"],
  "p95_ms": 800,
  "version": "0.1.0"
}
JSON
echo
