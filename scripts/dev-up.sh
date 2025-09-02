#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

DC=""
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  echo "[gpyou] ERROR: Docker Compose is not installed. Install docker-compose-plugin or docker-compose." >&2
  exit 1
fi

echo "[gpyou] Building containers..."
$DC build

echo "[gpyou] Starting core services (postgres, redis, relay, mock-vllm)..."
$DC up -d postgres redis relay mock-vllm

echo "[gpyou] Waiting for postgres to be healthy..."
$DC run --rm db-migrate

echo "[gpyou] Seeding dev project/api key + provider key..."
$DC run --rm seed-dev || true
$DC run --rm seed-provider || true

echo "[gpyou] Starting gateway..."
$DC up -d gateway

echo "[gpyou] Ready. Endpoints:"
echo "  Gateway:   http://127.0.0.1:8787 (health at /health)"
echo "  Relay:     http://127.0.0.1:9090"
echo "  Mock vLLM: http://127.0.0.1:3001/v1/models"
echo
echo "Use website/.env.local defaults or set localStorage in Admin UI:"
echo "  Gateway = http://127.0.0.1:8787"
echo "  Relay   = http://127.0.0.1:9090"
echo "  API key = sk_dev_ChangeMe (DEV override)"
echo "  Provider key = pk_dev_ChangeMe (DEV override)"
