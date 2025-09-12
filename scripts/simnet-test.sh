#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

# Wait for core services
"$here/wait-for.sh" 127.0.0.1:8787 60
"$here/wait-for.sh" 127.0.0.1:9090 60
"$here/wait-for.sh" 127.0.0.1:8000 60

# Extra: wait for vLLM HTTP readiness (the TCP port can be open before models load)
wait_http_ok() {
  local url="$1"; shift
  local timeout="${1:-120}"
  echo "Waiting for HTTP 200: $url (timeout ${timeout}s)..."
  local start ts now elapsed
  start=$(date +%s)
  while true; do
    if curl -fsS -o /dev/null "$url"; then
      echo "Ready: $url"
      return 0
    fi
    ts=$(date +%s)
    elapsed=$((ts - start))
    if [ "$elapsed" -ge "$timeout" ]; then
      echo "Timeout waiting for $url" >&2
      return 1
    fi
    sleep 2
  done
}

wait_http_ok http://127.0.0.1:8000/v1/models 180

check() {
  local svc="$1"
  shift
  echo "[$svc] $*"
  set +e
  local output
  output=$("$@" 2>&1)
  local status=$?
  set -e
  echo "$output"
  if [[ $status -ne 0 ]]; then
    echo "[$svc] check failed, tailing logs"
    docker compose -p gpyou-simnet logs "$svc" --tail 50 || true
    docker compose -p gpyou-simnet logs vllm --tail 50 || true
    return $status
  fi
}

gateway_health() {
  curl -fsS http://localhost:8787/health
}

gateway_models() {
  local resp
  resp=$(curl -fsS http://localhost:8787/v1/models 2>&1) || {
    echo "$resp"
    return 1
  }
  echo "$resp" | jq . || {
    echo "$resp"
    return 1
  }
}

agent_chat_completion() {
  local model payload resp
  model=$(vllm_model_id)
  payload=$(printf '{"model":"%s","messages":[{"role":"user","content":"ping"}],"max_tokens":5}' "$model")
  resp=$(docker compose -p gpyou-simnet exec -T -e PAYLOAD="$payload" gateway \
    sh -lc 'curl -fsS -H "Content-Type: application/json" -d "$PAYLOAD" http://agent-b:8000/v1/chat/completions' 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '.choices[0].message.content | length > 0' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

vllm_model_id() {
  curl -fsS http://localhost:8000/v1/models | jq -r '.data[0].id'
}

vllm_chat_completion() {
  local model
  model=$(vllm_model_id)
  local resp
  resp=$(curl -fsS -H "Content-Type: application/json" \
    -d "{\"model\":\"$model\",\"messages\":[{\"role\":\"user\",\"content\":\"ping\"}],\"max_tokens\":5}" \
    http://localhost:8000/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '(.choices[0].message.content | length > 0) and (.usage.total_tokens > 0)' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

vllm_chat_completion_stream() {
  local model
  model=$(vllm_model_id)
  local resp
  resp=$(curl -fsS -N -H "Content-Type: application/json" \
    -d "{\"model\":\"$model\",\"messages\":[{\"role\":\"user\",\"content\":\"stream\"}],\"stream\":true,\"max_tokens\":5}" \
    http://localhost:8000/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | tail -n1 | grep -q "\[DONE\]" || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

vllm_embeddings() {
  local model
  model=$(vllm_model_id)
  local resp
  # Allow non-2xx to inspect JSON error for unsupported embeddings
  resp=$(curl -sS -H "Content-Type: application/json" \
    -d "{\"model\":\"$model\",\"input\":\"hi\"}" \
    http://localhost:8000/v1/embeddings 2>&1)
  # If embeddings not supported, treat as a skip/success
  if echo "$resp" | jq -e '.error.message | test("does not support Embeddings API")' >/dev/null 2>&1; then
    echo "[skip] embeddings unsupported for model: $model" >&2
    return 0
  fi
  echo "$resp" | jq -e '.data[0].embedding | length > 0' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

check gateway gateway_health
check gateway gateway_models
 
# Gateway: non-stream chat completion via OpenAI-compatible endpoint
gateway_api_key() {
  docker compose -p gpyou-simnet exec -T gateway printenv DEV_OVERRIDE_API_KEY 2>/dev/null || echo sk_dev_ChangeMe
}

gateway_chat_completion() {
  local model key resp
  model=$(vllm_model_id)
  key=$(gateway_api_key)
  resp=$(curl -fsS -H "Authorization: Bearer $key" -H "Content-Type: application/json" \
    -d "{\"model\":\"$model\",\"messages\":[{\"role\":\"user\",\"content\":\"ping\"}],\"max_tokens\":5,\"stream\":false}" \
    http://localhost:8787/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '(.choices[0].message.content | length > 0) and (.usage.total_tokens > 0)' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

check gateway gateway_chat_completion
check relay curl -fsS http://127.0.0.1:9090/readyz
check vllm curl -fsS http://localhost:8000/v1/models
check vllm vllm_chat_completion
check vllm vllm_chat_completion_stream
check vllm vllm_embeddings
check agent-b agent_chat_completion
