#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

# Wait for core services
"$here/wait-for.sh" 127.0.0.1:8787 60
"$here/wait-for.sh" 127.0.0.1:9090 60
"$here/wait-for.sh" 127.0.0.1:8000 60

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
  local resp
  resp=$(docker compose -p gpyou-simnet exec agent-b \
    curl -fsS -H "Content-Type: application/json" \
    -d '{"model":"gpt-4o-mini","messages":[{"role":"user","content":"ping"}],"max_tokens":5}' \
    http://localhost:8000/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '.choices[0].message.content | length > 0' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

vllm_chat_completion() {
  local model="${VLLM_MODEL_PATH:-mistralai/Mistral-7B-Instruct-v0.2}"
  local resp
  resp=$(curl -fsS -H "Content-Type: application/json" \
    -d "{\"model\":\"$model\",\"messages\":[{\"role\":\"user\",\"content\":\"ping\"}],\"max_tokens\":5}" \
    http://localhost:8000/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '.choices[0].message.content | length > 0 and .usage.total_tokens > 0' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

vllm_chat_completion_stream() {
  local model="${VLLM_MODEL_PATH:-mistralai/Mistral-7B-Instruct-v0.2}"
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
  local model="${VLLM_MODEL_PATH:-mistralai/Mistral-7B-Instruct-v0.2}"
  local resp
  resp=$(curl -fsS -H "Content-Type: application/json" \
    -d "{\"model\":\"$model\",\"input\":\"hi\"}" \
    http://localhost:8000/v1/embeddings 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '.data[0].embedding | length > 0' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

check gateway gateway_health
check gateway gateway_models
check relay curl -fsS http://127.0.0.1:9090/readyz
check vllm curl -fsS http://localhost:8000/v1/models
check vllm vllm_chat_completion
check vllm vllm_chat_completion_stream
check vllm vllm_embeddings
check agent-b docker compose -p gpyou-simnet exec agent-b curl -fsS http://localhost:8000/v1/models
check agent-b agent_chat_completion
