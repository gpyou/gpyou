#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

# Parse flags
START_AGENT="${START_AGENT:-0}"
AGENT_PORT="${AGENT_PORT:-8001}"
for arg in "$@"; do
  case "$arg" in
    --agent) START_AGENT=1 ;;
    --no-agent) START_AGENT=0 ;;
  esac
done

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

AGENT_BASE="http://127.0.0.1:${AGENT_PORT}/v1"

if [[ "$START_AGENT" == "1" ]]; then
  echo "[gpyou] Building agent (Rust) ..."
  if ! command -v cargo >/dev/null 2>&1; then
    echo "[gpyou] WARN: cargo not found. Skipping agent bring-up." >&2
  else
    (
      cd "$root/agent"
      cargo build >/dev/null
    )
    mkdir -p "$root/dev"
    # Stop an existing agent if PID file exists
    if [[ -f "$root/dev/agent.pid" ]]; then
      if kill -0 "$(cat "$root/dev/agent.pid")" 2>/dev/null; then
        echo "[gpyou] Stopping existing agent (pid $(cat "$root/dev/agent.pid"))"
        kill "$(cat "$root/dev/agent.pid")" || true
        sleep 1
      fi
      rm -f "$root/dev/agent.pid"
    fi

    echo "[gpyou] Starting agent on ${AGENT_BASE} ..."
    (
      set -a
      # Core wiring
      RELAY_BASE="${RELAY_BASE:-http://127.0.0.1:9090}"
      PROVIDER_ID="${PROVIDER_ID:-dev-local-provider}"
      PROVIDER_URL="$AGENT_BASE"
      REGION="${REGION:-us-central1}"
      MODELS="${MODELS:-gpt-4o-mini,gpt-4o-realtime-preview}"
      GPU_NAME="${GPU_NAME:-DEV-GPU}"
      GPU_VRAM_GB="${GPU_VRAM_GB:-24}"
      PERF_NORM="${PERF_NORM:-1.0}"
      MAX_CONCURRENCY="${MAX_CONCURRENCY:-2}"
      HEARTBEAT_MS="${HEARTBEAT_MS:-2000}"
      # Studio + proxy wiring
      GATEWAY_BASE="${GATEWAY_BASE:-http://127.0.0.1:8787}"
      VLLM_BASE_URL="${VLLM_BASE_URL:-http://127.0.0.1:3001/v1}"
      RUST_LOG="${RUST_LOG:-info}"
      export RELAY_BASE PROVIDER_ID PROVIDER_URL REGION MODELS GPU_NAME GPU_VRAM_GB PERF_NORM MAX_CONCURRENCY HEARTBEAT_MS GATEWAY_BASE VLLM_BASE_URL RUST_LOG
      set +a
      nohup "$root/agent/target/debug/gpyou-agent" >"$root/dev/agent.log" 2>&1 & echo $! >"$root/dev/agent.pid"
    )
    # Wait for agent to listen
    "$root/scripts/wait-for.sh" "127.0.0.1:${AGENT_PORT}" 30 || true
  fi
fi

echo "[gpyou] Ready. Endpoints:"
echo "  Gateway:   http://127.0.0.1:8787 (health at /health)"
echo "  Relay:     http://127.0.0.1:9090"
echo "  Mock vLLM: http://127.0.0.1:3001/v1/models"
if [[ "$START_AGENT" == "1" && -s "$root/dev/agent.pid" ]]; then
  echo "  Agent:     ${AGENT_BASE} (models at /models)"
fi
echo
echo "Use website/.env.local defaults or set localStorage in Admin UI:"
echo "  Gateway = http://127.0.0.1:8787"
echo "  Relay   = http://127.0.0.1:9090"
echo "  API key = sk_dev_ChangeMe (DEV override)"
echo "  Provider key = pk_dev_ChangeMe (DEV override)"
