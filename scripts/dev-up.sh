#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

# Determine host port overrides
PYTHON_BIN="python3"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  if command -v python >/dev/null 2>&1; then
    PYTHON_BIN="python"
  else
    echo "[gpyou] ERROR: python3 (or python) is required to detect available ports." >&2
    exit 1
  fi
fi

if [[ -z "${POSTGRES_PORT+x}" ]]; then
  POSTGRES_PORT=5432
  POSTGRES_PORT_WAS_SET=0
else
  POSTGRES_PORT_WAS_SET=1
fi

if [[ -z "${REDIS_PORT+x}" ]]; then
  REDIS_PORT=6379
  REDIS_PORT_WAS_SET=0
else
  REDIS_PORT_WAS_SET=1
fi

is_port_available() {
  local port="$1"
  "$PYTHON_BIN" - "$port" <<'PY'
import errno
import socket
import sys

port = int(sys.argv[1])

def try_bind(family, address):
    sock = socket.socket(family, socket.SOCK_STREAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(address)
    except OSError as exc:
        sock.close()
        return exc.errno
    else:
        sock.close()
        return None

err_v4 = try_bind(socket.AF_INET, ("127.0.0.1", port))
if err_v4 is not None:
    sys.exit(1)

err_v6 = try_bind(socket.AF_INET6, ("::1", port, 0, 0))
if err_v6 == errno.EADDRINUSE:
    sys.exit(1)

sys.exit(0)
PY
}

find_fallback_port() {
  local start="$1"
  local end="$2"
  local candidate
  for candidate in $(seq "$start" "$end"); do
    if is_port_available "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

if ! is_port_available "$POSTGRES_PORT"; then
  if [[ "$POSTGRES_PORT_WAS_SET" == "0" ]]; then
    if fallback_port="$(find_fallback_port 5433 5449)"; then
      echo "[gpyou] WARN: postgres port $POSTGRES_PORT occupied. Using $fallback_port instead."
      POSTGRES_PORT="$fallback_port"
    else
      echo "[gpyou] ERROR: postgres port $POSTGRES_PORT is in use and no fallback port between 5433-5449 is available. Set POSTGRES_PORT to a free port." >&2
      exit 1
    fi
  else
    echo "[gpyou] ERROR: postgres port $POSTGRES_PORT is already in use. Choose another port via POSTGRES_PORT." >&2
    exit 1
  fi
fi

if ! is_port_available "$REDIS_PORT"; then
  if [[ "$REDIS_PORT_WAS_SET" == "0" ]]; then
    if fallback_port="$(find_fallback_port 6380 6399)"; then
      echo "[gpyou] WARN: redis port $REDIS_PORT occupied. Using $fallback_port instead."
      REDIS_PORT="$fallback_port"
    else
      echo "[gpyou] ERROR: redis port $REDIS_PORT is in use and no fallback port between 6380-6399 is available. Set REDIS_PORT to a free port." >&2
      exit 1
    fi
  else
    echo "[gpyou] ERROR: redis port $REDIS_PORT is already in use. Choose another port via REDIS_PORT." >&2
    exit 1
  fi
fi

export POSTGRES_PORT
export REDIS_PORT

DEFAULT_VLLM_MODEL="mistralai/Mistral-7B-Instruct-v0.2"
FALLBACK_VLLM_MODEL="TinyLlama/TinyLlama-1.1B-Chat-v1.0"
if [[ -z "${VLLM_MODEL_PATH:-}" ]]; then
  if [[ -z "${HUGGINGFACE_HUB_TOKEN:-}" ]]; then
    VLLM_MODEL_PATH="$FALLBACK_VLLM_MODEL"
    echo "[gpyou] WARN: HUGGINGFACE_HUB_TOKEN not set; using $VLLM_MODEL_PATH for vLLM."
  else
    VLLM_MODEL_PATH="$DEFAULT_VLLM_MODEL"
  fi
fi
export VLLM_MODEL_PATH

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

run_seed() {
  local service="$1"
  local label="$2"
  local output
  if output=$($DC run --rm "$service" 2>&1); then
    printf '%s\n' "$output"
  else
    if grep -qi 'duplicate key value' <<<"$output"; then
      echo "[gpyou] WARN: $label already present; skipping seed."
    else
      printf '%s\n' "$output" >&2
      echo "[gpyou] ERROR: failed to seed $label." >&2
      exit 1
    fi
  fi
}

echo "[gpyou] Building containers..."
$DC build

echo "[gpyou] Starting core services (postgres, redis, relay, vllm)..."
$DC up -d postgres redis relay vllm

echo "[gpyou] Waiting for postgres to be healthy..."
$DC run --rm db-migrate

echo "[gpyou] Seeding dev project/api key + provider key..."
run_seed seed-dev "dev project/api key"
run_seed seed-provider "provider key"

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
      VLLM_BASE_URL="${VLLM_BASE_URL:-http://127.0.0.1:8000/v1}" 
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
echo "  Postgres:  postgresql://127.0.0.1:${POSTGRES_PORT}"
echo "  Relay:     http://127.0.0.1:9090"
echo "  Redis:     redis://127.0.0.1:${REDIS_PORT}"
echo "  vLLM:     http://127.0.0.1:8000/v1/models"
echo "  vLLM model: ${VLLM_MODEL_PATH}"
if [[ "$START_AGENT" == "1" && -s "$root/dev/agent.pid" ]]; then
  echo "  Agent:     ${AGENT_BASE} (models at /models)"
fi
echo
echo "Use website/.env.local defaults or set localStorage in Admin UI:"
echo "  Gateway = http://127.0.0.1:8787"
echo "  Relay   = http://127.0.0.1:9090"
echo "  API key = sk_dev_ChangeMe (DEV override)"
echo "  Provider key = pk_dev_ChangeMe (DEV override)"
