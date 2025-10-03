#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

# Load optional environment overrides (mirrors simnet configuration)
DEV_ENV_FILE_CANDIDATE="${DEV_ENV_FILE:-}"
if [[ -z "$DEV_ENV_FILE_CANDIDATE" ]]; then
  if [[ -f "$root/.env.dev" ]]; then
    DEV_ENV_FILE_CANDIDATE="$root/.env.dev"
  elif [[ -f "$root/.env.simnet" ]]; then
    DEV_ENV_FILE_CANDIDATE="$root/.env.simnet"
  fi
elif [[ "$DEV_ENV_FILE_CANDIDATE" != /* ]]; then
  DEV_ENV_FILE_CANDIDATE="$root/${DEV_ENV_FILE_CANDIDATE##./}"
fi

if [[ -n "$DEV_ENV_FILE_CANDIDATE" ]]; then
  if [[ -f "$DEV_ENV_FILE_CANDIDATE" ]]; then
    echo "[gpyou] INFO: Loading environment overrides from $DEV_ENV_FILE_CANDIDATE"
    set -a
    # shellcheck disable=SC1090
    source "$DEV_ENV_FILE_CANDIDATE"
    set +a
  else
    echo "[gpyou] WARN: DEV_ENV_FILE points to $DEV_ENV_FILE_CANDIDATE but the file was not found; continuing with defaults." >&2
  fi
fi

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

CPU_LLM_MODEL_FILENAME="${CPU_LLM_MODEL_FILENAME:-tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf}"
CPU_LLM_MODEL_URL="${CPU_LLM_MODEL_URL:-https://huggingface.co/TheBloke/TinyLlama-1.1B-Chat-v1.0-GGUF/resolve/main/tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf?download=1}"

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

gpu_available=0
if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi >/dev/null 2>&1; then
  gpu_available=1
fi

if [[ "${FORCE_CPU_LLM:-0}" == "1" ]]; then
  gpu_available=0
fi

if [[ "${FORCE_GPU_LLM:-0}" == "1" ]]; then
  gpu_available=1
fi

compose_files=()
if [[ -n "${COMPOSE_FILE:-}" ]]; then
  IFS=':' read -r -a compose_files <<<"$COMPOSE_FILE"
fi

ensure_base_compose() {
  if [[ ${#compose_files[@]} -eq 0 ]]; then
    compose_files+=("docker-compose.yml")
    return
  fi
  for cf in "${compose_files[@]}"; do
    if [[ "$cf" == "docker-compose.yml" ]]; then
      return
    fi
  done
  compose_files=("docker-compose.yml" "${compose_files[@]}")
}

ensure_cpu_model() {
  local dest_dir="$1"
  local filename="$2"
  local url="$3"
  mkdir -p "$dest_dir"
  local dest_file="$dest_dir/$filename"
  if [[ -f "$dest_file" ]]; then
    return
  fi
  if ! command -v curl >/dev/null 2>&1; then
    echo "[gpyou] ERROR: curl is required to download CPU fallback model ($filename)." >&2
    exit 1
  fi
  echo "[gpyou] INFO: Downloading $filename for CPU fallback (~0.5GB)."
  local tmp_file="$dest_file.part"
  if ! curl -L --fail --show-error --progress-bar "$url" -o "$tmp_file"; then
    echo "[gpyou] ERROR: failed to download $filename from $url" >&2
    rm -f "$tmp_file"
    exit 1
  fi
  mv "$tmp_file" "$dest_file"
}

if [[ "$gpu_available" == "0" ]]; then
  echo "[gpyou] INFO: No NVIDIA GPU/runtime detected; enabling llama.cpp CPU fallback."
  if [[ -n "${COMPOSE_FILE:-}" ]]; then
    echo "[gpyou] INFO: Ignoring user-provided COMPOSE_FILE in favor of docker-compose.cpu.yml for CPU fallback." >&2
  fi
  compose_files=("docker-compose.cpu.yml")

  auto_llm_dir=0
  if [[ -z "${LOCAL_LLM_DIR:-}" ]]; then
    LOCAL_LLM_DIR="$root/models/gguf"
    auto_llm_dir=1
  elif [[ "${LOCAL_LLM_DIR}" != /* ]]; then
    LOCAL_LLM_DIR="$root/${LOCAL_LLM_DIR##./}"
  fi

  if [[ ! -d "$LOCAL_LLM_DIR" ]]; then
    if [[ "$auto_llm_dir" == "1" ]]; then
      mkdir -p "$LOCAL_LLM_DIR"
    else
      echo "[gpyou] ERROR: LOCAL_LLM_DIR=$LOCAL_LLM_DIR does not exist. Update your env overrides or create the directory." >&2
      exit 1
    fi
  fi

  if [[ -n "${LLAMA_MODEL_PATH:-}" && "${LLAMA_MODEL_PATH}" != /models/* ]]; then
    echo "[gpyou] ERROR: LLAMA_MODEL_PATH must start with /models/ (current: ${LLAMA_MODEL_PATH})." >&2
    exit 1
  fi

  resolved_model_filename=""
  if [[ -n "${LLAMA_MODEL_PATH:-}" ]]; then
    resolved_model_filename="${LLAMA_MODEL_PATH#/models/}"
  elif [[ -n "${CPU_LLM_MODEL_FILENAME:-}" ]]; then
    resolved_model_filename="$CPU_LLM_MODEL_FILENAME"
  else
    resolved_model_filename="tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf"
  fi

  host_model_path="$LOCAL_LLM_DIR/$resolved_model_filename"
  if [[ -f "$host_model_path" ]]; then
    echo "[gpyou] INFO: Found local GGUF model at $host_model_path"
  else
    if [[ -n "${LLAMA_MODEL_PATH:-}" ]]; then
      echo "[gpyou] ERROR: Expected GGUF model at $host_model_path but it was not found." >&2
      echo "        Check LOCAL_LLM_DIR ($LOCAL_LLM_DIR) and LLAMA_MODEL_PATH (${LLAMA_MODEL_PATH})." >&2
      exit 1
    fi
    if [[ -z "${CPU_LLM_MODEL_URL:-}" ]]; then
      echo "[gpyou] ERROR: CPU_LLM_MODEL_URL is not set and no local model was found." >&2
      exit 1
    fi
    CPU_LLM_MODEL_FILENAME="$resolved_model_filename"
    ensure_cpu_model "$LOCAL_LLM_DIR" "$CPU_LLM_MODEL_FILENAME" "$CPU_LLM_MODEL_URL"
    host_model_path="$LOCAL_LLM_DIR/$CPU_LLM_MODEL_FILENAME"
    echo "[gpyou] INFO: llama.cpp fallback model available at $host_model_path"
  fi

  CPU_LLM_MODEL_FILENAME="$resolved_model_filename"
  if [[ -z "${LLAMA_MODEL_PATH:-}" ]]; then
    LLAMA_MODEL_PATH="/models/$CPU_LLM_MODEL_FILENAME"
  fi
  if [[ -z "${LLAMA_CONTEXT_LENGTH:-}" ]]; then
    LLAMA_CONTEXT_LENGTH=4096
  fi
  if [[ -z "${LLAMA_PARALLEL_REQUESTS:-}" ]]; then
    LLAMA_PARALLEL_REQUESTS=1
  fi
  if [[ -z "${LLAMA_MODEL_ALIAS:-}" ]]; then
    trimmed_name="${CPU_LLM_MODEL_FILENAME%.gguf}"
    LLAMA_MODEL_ALIAS="cpu-${trimmed_name:-model}"
  fi
  # Make sure gateway prints a meaningful model id in the ready banner.
  if [[ -z "${VLLM_MODEL_PATH:-}" || "$VLLM_MODEL_PATH" == "$DEFAULT_VLLM_MODEL" || "$VLLM_MODEL_PATH" == "$FALLBACK_VLLM_MODEL" ]]; then
    VLLM_MODEL_PATH="cpu::$CPU_LLM_MODEL_FILENAME"
  fi
  export LOCAL_LLM_DIR LLAMA_MODEL_PATH LLAMA_CONTEXT_LENGTH LLAMA_PARALLEL_REQUESTS LLAMA_MODEL_ALIAS VLLM_MODEL_PATH CPU_LLM_MODEL_FILENAME
else
  echo "[gpyou] INFO: NVIDIA GPU/runtime detected; using vLLM CUDA path."
  ensure_base_compose

  if [[ "${VLLM_MODEL_PATH:-}" == /models/* ]]; then
    auto_llm_dir=0
    if [[ -z "${LOCAL_LLM_DIR:-}" ]]; then
      LOCAL_LLM_DIR="$root/models/llm"
      auto_llm_dir=1
    elif [[ "${LOCAL_LLM_DIR}" != /* ]]; then
      LOCAL_LLM_DIR="$root/${LOCAL_LLM_DIR##./}"
    fi

    if [[ ! -d "$LOCAL_LLM_DIR" ]]; then
      if [[ "$auto_llm_dir" == "1" ]]; then
        mkdir -p "$LOCAL_LLM_DIR"
      else
        echo "[gpyou] ERROR: LOCAL_LLM_DIR=$LOCAL_LLM_DIR does not exist. Update your env overrides or create the directory." >&2
        exit 1
      fi
    fi

    rel="${VLLM_MODEL_PATH#/models/}"
    if [[ -z "$rel" ]]; then
      echo "[gpyou] ERROR: VLLM_MODEL_PATH must reference a directory under /models (current: ${VLLM_MODEL_PATH})." >&2
      exit 1
    fi

    host_model_path="$LOCAL_LLM_DIR/$rel"
    if [[ ! -d "$host_model_path" ]]; then
      echo "[gpyou] ERROR: Expected model directory at $host_model_path but it was not found." >&2
      echo "        Check LOCAL_LLM_DIR ($LOCAL_LLM_DIR) and VLLM_MODEL_PATH (${VLLM_MODEL_PATH})." >&2
      exit 1
    fi

    export LOCAL_LLM_DIR
    compose_files+=("docker-compose.vllm-local.yml")
  fi
fi

export COMPOSE_FILE="$(IFS=:; printf '%s' "${compose_files[*]}")"

if [[ "$gpu_available" == "0" ]]; then
  echo "[gpyou] INFO: COMPOSE_FILE=$COMPOSE_FILE"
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
