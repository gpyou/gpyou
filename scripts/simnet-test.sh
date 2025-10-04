#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

SIMNET_PROJECT="${SIMNET_PROJECT:-gpyou-simnet}"
SIMNET_ENV_FILE="${SIMNET_ENV:-$root/.env.simnet}"
SIMNET_COMPOSE_FILE="${SIMNET_COMPOSE_FILE:-$root/docker-compose.simnet.yml}"
SIMNET_ENV_BASENAME="$(basename "$SIMNET_ENV_FILE")"

compose_args=()
if [ -f "$SIMNET_ENV_FILE" ]; then
  compose_args+=(--env-file "$SIMNET_ENV_FILE")
  # shellcheck disable=SC1090
  . "$SIMNET_ENV_FILE"
fi
compose_args+=(-f "$SIMNET_COMPOSE_FILE" -p "$SIMNET_PROJECT")

dc() {
  docker compose "${compose_args[@]}" "$@"
}

# Detect the active LLM backend for timeout hints. The llama.cpp CPU profile can
# take several minutes to load large GGUF models, so adjust waits accordingly.
llm_backend_variant() {
  local base="${LLM_BASE_URL:-}"
  if printf '%s' "$base" | grep -qi 'llama-cpp-cpu'; then
    echo llama-cpp-cpu
    return
  fi

  if printf '%s' "$base" | grep -qi 'llama-cpp'; then
    echo llama-cpp
    return
  fi

  local services
  if services=$(dc ps --services 2>/dev/null); then
    if printf '%s' "$services" | grep -Eq '^llama-cpp-cpu$'; then
      echo llama-cpp-cpu
      return
    fi
    if printf '%s' "$services" | grep -Eq '^llama-cpp$'; then
      echo llama-cpp
      return
    fi
  fi

  echo vllm
}

llm_backend_hint() {
  case "$(llm_backend_variant)" in
    llama-cpp|llama-cpp-cpu)
      echo llama-cpp
      ;;
    *)
      echo vllm
      ;;
  esac
}

validate_llama_model_path() {
  local backend="$1"
  case "$backend" in
    llama-cpp|llama-cpp-cpu)
      local path="${LLAMA_MODEL_PATH:-}"
      if [ -z "$path" ]; then
        echo "[error] LLAMA_MODEL_PATH is not set. Update $SIMNET_ENV_BASENAME (see .env.simnet.example)." >&2
        exit 1
      fi
      case "$path" in
        /models/*) ;;
        *)
          echo "[error] LLAMA_MODEL_PATH must point to the in-container /models/ path (current: $path)." >&2
          echo "[error] Update $SIMNET_ENV_BASENAME to match the mounted GGUF directory (see .env.simnet.example)." >&2
          exit 1
          ;;
      esac
      ;;
  esac
}

# Wait for core services
llm_backend="$(llm_backend_variant)"
validate_llama_model_path "$llm_backend"
case "$llm_backend" in
  llama-cpp-cpu)
    llm_wait_timeout=600
    ;;
  *)
    llm_wait_timeout=60
    ;;
esac
"$here/wait-for.sh" 127.0.0.1:8787 60
"$here/wait-for.sh" 127.0.0.1:9090 60
"$here/wait-for.sh" 127.0.0.1:8000 "$llm_wait_timeout"

# Extra: wait for LLM HTTP readiness (the TCP port can be open before models load)
wait_http_ok() {
  local url="$1"; shift
  local timeout="${1:-120}"
  local service="${2:-}"
  local prefix=""

  if [ -n "$service" ]; then
    prefix="[$service] "
  fi

  echo "${prefix}Waiting for HTTP 200: $url (timeout ${timeout}s)..."
  local start ts now elapsed
  start=$(date +%s)
  while true; do
    if curl -fsS -o /dev/null "$url"; then
      echo "${prefix}Ready: $url"
      return 0
    fi
    ts=$(date +%s)
    elapsed=$((ts - start))
    if [ "$elapsed" -ge "$timeout" ]; then
      echo "${prefix}Timeout waiting for $url" >&2
      return 1
    fi
    sleep 2
  done
}

wait_for_llm_http() {
  local backend timeout
  backend="$(llm_backend_variant)"

  # Allow overrides for the different LLM stacks. The CPU llama.cpp profile can
  # take several minutes to load large GGUF models, so extend its default.
  case "$backend" in
    llama-cpp-cpu)
      timeout="${SIMNET_LLM_CPU_HTTP_TIMEOUT:-600}"
      ;;
    *)
      timeout="${SIMNET_LLM_HTTP_TIMEOUT:-180}"
      ;;
  esac

  wait_http_ok http://127.0.0.1:8000/v1/models "$timeout" "$backend"
}

wait_for_llm_http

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
    dc logs "$svc" --tail 50 || true
    dc logs vllm --tail 50 || true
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

relay_providers_ok() {
  local resp
  resp=$(curl -fsS http://127.0.0.1:9090/v1/providers 2>&1) || {
    echo "$resp"
    return 1
  }
  if ! echo "$resp" | jq -e '
    def provider_ok($id):
      [ .providers[]
        | select(.provider_id == $id)
        | select((.status // "") != "offline")
        | select((.available_vram_gb // 0) > 0)
        | select((.max_concurrency // 0) > 0)
      ] | length > 0;
    (.providers | length) >= 2
    and provider_ok("agent-a")
    and provider_ok("agent-b")
  ' >/dev/null; then
    echo "$resp" | jq . || echo "$resp"
    return 1
  fi
  echo "$resp" | jq .
}

agent_models() {
  local resp
  resp=$(dc exec -T gateway curl -fsS http://agent-b:8000/v1/models 2>&1) || {
    echo "$resp"
    return 1
  }
  echo "$resp" | jq . || {
    echo "$resp"
    return 1
  }
}

# Chat completion probes ask for a deterministic phrase, allow a full-sentence
# reply, and ensure the response is neither truncated nor empty.
agent_chat_completion() {
  local model payload resp
  model=$(vllm_model_id)
  payload=$(jq -nc --arg model "$model" --arg prompt 'Return the phrase "simnet hello." with no extra text.' '{model:$model,messages:[{role:"user",content:$prompt}],max_tokens:256,temperature:0}')
  resp=$(dc exec -T -e PAYLOAD="$payload" gateway \
    sh -lc 'curl -fsS -H "Content-Type: application/json" -d "$PAYLOAD" http://agent-b:8000/v1/chat/completions' 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '(.choices[0].finish_reason != "length") and (.choices[0].message.content | test("\\S")) and (.choices[0].message.content | test("simnet"))' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

vllm_model_id() {
  curl -fsS http://localhost:8000/v1/models | jq -r '.data[0].id'
}

vllm_chat_completion() {
  local model prompt payload resp
  model=$(vllm_model_id)
  prompt='Return the phrase "simnet hello." with no extra text.'
  payload=$(jq -nc --arg model "$model" --arg prompt "$prompt" '{model:$model,messages:[{role:"user",content:$prompt}],max_tokens:256,temperature:0}')
  resp=$(curl -fsS -H "Content-Type: application/json" \
    -d "$payload" \
    http://localhost:8000/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '(.choices[0].finish_reason != "length") and (.choices[0].message.content | test("\\S")) and (.choices[0].message.content | test("simnet")) and (.usage.total_tokens > 0)' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

# Helper that parses SSE chat deltas into a JSON blob containing the
# aggregated assistant text and the first non-empty finish_reason while
# asserting the stream produced tokens and ended with a terminal [DONE] frame.
parse_chat_stream() {
  python3 "$here/parse_chat_stream.py"
}

vllm_chat_completion_stream() {
  local model prompt payload resp resp_clean analysis text finish
  model=$(vllm_model_id)
  prompt='Return the phrase "simnet hello." with no extra text.'
  payload=$(jq -nc --arg model "$model" --arg prompt "$prompt" '{model:$model,messages:[{role:"user",content:$prompt}],max_tokens:256,temperature:0,stream:true}')
  resp=$(curl -fsS -N -H "Content-Type: application/json" \
    -d "$payload" \
    http://localhost:8000/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  resp_clean=$(printf '%s' "$resp" | tr -d '\r')
  echo "$resp_clean" | grep -Fq "data: [DONE]" || {
    echo "$resp"
    return 1
  }
  # Parse the server-sent events to reconstruct the message and confirm the
  # final chunk stopped naturally (not via length truncation).
  if ! analysis=$(printf '%s' "$resp_clean" | parse_chat_stream); then
    echo "$resp"
    return 1
  fi
  text=$(printf '%s' "$analysis" | jq -r '.text')
  finish=$(printf '%s' "$analysis" | jq -r '.finish')
  if ! printf '%s' "$text" | grep -Eq '\S'; then
    echo "$resp"
    return 1
  fi
  if ! printf '%s' "$text" | grep -Fqi 'simnet'; then
    echo "$resp"
    return 1
  fi
  if [ "$finish" = "length" ]; then
    echo "$resp"
    return 1
  fi
  echo "$resp"
}

# Embeddings probe verifies both the unsupported and supported code paths.
# - SIMNET_EMBEDDINGS_FAIL_MODEL overrides which model should reject embeddings
#   (defaults to the first /v1/models entry exposed by vLLM).
# - SIMNET_EMBEDDINGS_SUCCESS_MODEL forces an additional round-trip that must
#   return an embedding vector.
# - The active docker-compose profile swaps between vLLM (GPU) and llama.cpp
#   (GPU/CPU). llama.cpp exposes embeddings, so the HTTP 400 expectation must
#   be bypassed when that backend is live.

embeddings_backend_supports() {
  local status="$1"

  if [ "$status" = "200" ]; then
    return 0
  fi

  if [ -n "${SIMNET_EMBEDDINGS_SUCCESS_MODEL:-}" ]; then
    return 0
  fi

  if [ "$(llm_backend_hint)" = "llama-cpp" ]; then
    return 1
  fi

  return 1
}

embeddings_request() {
  local model="$1"
  local payload tmp status rc
  payload=$(jq -nc --arg model "$model" '{model:$model,input:"hi",pooling_type:"mean"}')
  tmp=$(mktemp)
  status=$(curl -sS -o "$tmp" -w '%{http_code}' \
    -H "Content-Type: application/json" \
    -d "$payload" \
    http://localhost:8000/v1/embeddings)
  rc=$?
  embeddings_body=$(cat "$tmp")
  rm -f "$tmp"
  embeddings_status="$status"
  return $rc
}

assert_embeddings_error() {
  local model="$1"
  local status="$2"
  local body="$3"
  if [ "$status" != "400" ]; then
    echo "expected HTTP 400 for embeddings on $model, got $status" >&2
    return 1
  fi
  local ok=0
  if echo "$body" | jq -e --arg msg "Model $model does not support Embeddings API" '
      .error.message == $msg
      and .error.type == "invalid_request_error"
    ' >/dev/null 2>&1; then
    ok=1
  elif echo "$body" | jq -e '
      .error.message | tostring | test("Pooling type .* is not OAI compatible")
    ' >/dev/null 2>&1; then
    ok=1
  fi
  if [ "$ok" -ne 1 ]; then
    echo "$body"
    return 1
  fi
  echo "[skip] validated embeddings unsupported for model: $model (HTTP $status)" >&2
}

assert_embeddings_success() {
  local model="$1"
  local status="$2"
  local body="$3"
  if [ "$status" != "200" ]; then
    echo "expected HTTP 200 for embeddings on $model, got $status" >&2
    return 1
  fi
  echo "$body" | jq -e '
    (.data | length) >= 1
    and (.data[0].object == "embedding")
    and (.data[0].embedding | type == "array" and length > 0)
    and (.model | type == "string")
  ' >/dev/null || {
    echo "$body"
    return 1
  }
  echo "[ok] embeddings vector returned for model: $model (HTTP $status)" >&2
}

vllm_embeddings() {
  local fail_model fail_status fail_body
  fail_model="${SIMNET_EMBEDDINGS_FAIL_MODEL:-$(vllm_model_id)}"
  if ! embeddings_request "$fail_model"; then
    echo "$embeddings_body"
    return 1
  fi
  fail_status="$embeddings_status"
  fail_body="$embeddings_body"

  if embeddings_backend_supports "$fail_status"; then
    if ! assert_embeddings_success "$fail_model" "$fail_status" "$fail_body"; then
      echo "$fail_body"
      return 1
    fi
  else
    if ! assert_embeddings_error "$fail_model" "$fail_status" "$fail_body"; then
      echo "$fail_body"
      return 1
    fi
  fi
  printf '%s\n' "$fail_body"

  local success_model="${SIMNET_EMBEDDINGS_SUCCESS_MODEL:-}"
  if [ -n "$success_model" ]; then
    local success_status success_body
    if ! embeddings_request "$success_model"; then
      echo "$embeddings_body"
      return 1
    fi
    success_status="$embeddings_status"
    success_body="$embeddings_body"
    if ! assert_embeddings_success "$success_model" "$success_status" "$success_body"; then
      echo "$success_body"
      return 1
    fi
    printf '%s\n' "$success_body"
  fi
}

check gateway gateway_health
check gateway gateway_models
 
# Gateway: chat completion via OpenAI-compatible endpoint (non-stream + stream)
gateway_api_key() {
  dc exec -T gateway printenv DEV_OVERRIDE_API_KEY 2>/dev/null || echo sk_dev_ChangeMe
}

gateway_chat_completion() {
  local model key prompt payload resp
  model=$(vllm_model_id)
  key=$(gateway_api_key)
  prompt='Return the phrase "simnet hello." with no extra text.'
  payload=$(jq -nc --arg model "$model" --arg prompt "$prompt" '{model:$model,messages:[{role:"user",content:$prompt}],max_tokens:256,temperature:0,stream:false}')
  resp=$(curl -fsS -H "Authorization: Bearer $key" -H "Content-Type: application/json" \
    -d "$payload" \
    http://localhost:8787/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  echo "$resp" | jq -e '(.choices[0].finish_reason != "length") and (.choices[0].message.content | test("\\S")) and (.choices[0].message.content | test("simnet")) and (.usage.total_tokens > 0)' >/dev/null || {
    echo "$resp"
    return 1
  }
  echo "$resp"
}

gateway_chat_completion_stream() {
  local model key prompt payload resp resp_clean analysis text finish
  model=$(vllm_model_id)
  key=$(gateway_api_key)
  prompt='Return the phrase "simnet hello." with no extra text.'
  payload=$(jq -nc --arg model "$model" --arg prompt "$prompt" '{model:$model,messages:[{role:"user",content:$prompt}],max_tokens:256,temperature:0,stream:true}')
  resp=$(curl -fsS -N -H "Authorization: Bearer $key" -H "Content-Type: application/json" \
    -d "$payload" \
    http://localhost:8787/v1/chat/completions 2>&1) || {
      echo "$resp"
      return 1
    }
  resp_clean=$(printf '%s' "$resp" | tr -d '\r')
  echo "$resp_clean" | grep -Fq "data: [DONE]" || {
    echo "$resp"
    return 1
  }
  # Parse the stream to rebuild the assistant message and ensure it ends
  # cleanly (i.e. no length-based truncation).
  if ! analysis=$(printf '%s' "$resp_clean" | parse_chat_stream); then
    echo "$resp"
    return 1
  fi
  text=$(printf '%s' "$analysis" | jq -r '.text')
  finish=$(printf '%s' "$analysis" | jq -r '.finish')
  if ! printf '%s' "$text" | grep -Eq '\S'; then
    echo "$resp"
    return 1
  fi
  if ! printf '%s' "$text" | grep -Fqi 'simnet'; then
    echo "$resp"
    return 1
  fi
  if [ "$finish" = "length" ]; then
    echo "$resp"
    return 1
  fi
  echo "$resp"
}

if [ "${SIMNET_SKIP_SMOKE:-0}" != "1" ]; then
  check gateway gateway_chat_completion
  check gateway gateway_chat_completion_stream
  check relay curl -fsS http://127.0.0.1:9090/readyz
  check relay relay_providers_ok
  check vllm curl -fsS http://localhost:8000/v1/models
  check vllm vllm_chat_completion
  check vllm vllm_chat_completion_stream
  if [ "${SIMNET_SKIP_EMBEDDINGS:-0}" = "1" ]; then
    echo "[vllm] skipping embeddings check (SIMNET_SKIP_EMBEDDINGS=1)"
  else
    check vllm vllm_embeddings
  fi
  check agent-b agent_models
  check agent-b agent_chat_completion
fi

# --- Basic load test against Gateway /v1/chat/completions ---
# Emits: total, successes, success%, p50, p95 (ms). Fails if success% < target.

load_test_gateway_chat() {
  local backend_variant default_rps default_timeout default_success
  backend_variant=$(llm_backend_variant)
  case "$backend_variant" in
    llama-cpp-cpu)
      default_rps=10
      default_timeout=25
      default_success=0.95
      ;;
    *)
      default_rps=50
      default_timeout=30
      default_success=0.99
      ;;
  esac

  local rps="${LT_RPS:-$default_rps}"
  local duration_s="${LT_DURATION_S:-4}"
  local max_time_s="${LT_REQ_TIMEOUT_S:-$default_timeout}"
  local target_success="${LT_MIN_SUCCESS_RATE:-$default_success}"
  local model key url total tmpfile

  model=$(vllm_model_id)
  key=$(gateway_api_key)
  url="${LT_CHAT_URL:-${LT_URL:-http://localhost:8787/v1/chat/completions}}"
  total=$((rps * duration_s))
  tmpfile=$(mktemp)

  echo "\n[load] Gateway /v1/chat/completions — ${rps} rps x ${duration_s}s → ${total} req"
  echo "[load] Model: ${model} | Target URL: ${url} | Timeout per req: ${max_time_s}s | Target success ≥ $(awk -v x=$target_success 'BEGIN{printf "%.2f%%", x*100}')"

  export LT_MODEL="$model"
  export LT_TARGET_URL="$url"
  export LT_KEY="$key"
  export LT_MAX_TIME="$max_time_s"

  one_req() {
    # Build payload each time to avoid quoting issues
    local payload
    payload=$(jq -nc --arg model "$LT_MODEL" '{model:$model, messages:[{role:"user", content:"ping"}], max_tokens:2, stream:false}')
    local start end code
    start=$(date +%s%3N)
    code=$(curl -sS -o /dev/null -w "%{http_code}" \
      -H "Authorization: Bearer $LT_KEY" -H "Content-Type: application/json" \
      --max-time "$LT_MAX_TIME" \
      -d "$payload" "$LT_TARGET_URL") || code=000
    end=$(date +%s%3N)
    echo "$((end-start)) $code"
  }

  export -f one_req

  # Fire a burst with concurrency ~= rps. Each task performs one request.
  seq "$total" | xargs -n1 -P "$rps" bash -lc 'one_req' >"$tmpfile"

  # Compute stats
  local ok total_count p50 p95 ok_pct
  total_count=$(wc -l <"$tmpfile" | tr -d ' ')
  ok=$(awk '$2==200{c++} END{print c+0}' "$tmpfile")
  ok_pct=$(awk -v ok="$ok" -v tot="$total_count" 'BEGIN{if(tot==0){print 0}else{printf "%.4f", ok/tot}}')

  # Use only successful latencies for percentiles
  if [ "$ok" -gt 0 ]; then
    p50=$(awk '$2==200{print $1}' "$tmpfile" | sort -n | awk ' {a[NR]=$1} END{if(NR==0){print 0}else{idx=int(0.50*(NR-1))+1; print a[idx]}}')
    p95=$(awk '$2==200{print $1}' "$tmpfile" | sort -n | awk ' {a[NR]=$1} END{if(NR==0){print 0}else{idx=int(0.95*(NR-1))+1; print a[idx]}}')
  else
    p50=0; p95=0
  fi

  echo "[load] Results: success=$ok/$total_count ($(awk -v x=$ok_pct 'BEGIN{printf "%.2f%%", x*100}')), p50=${p50}ms, p95=${p95}ms"

  # Enforce SLO target on success rate
  awk -v okp="$ok_pct" -v tgt="$target_success" 'BEGIN{exit (okp+0>=tgt+0)?0:1}' || {
    echo "[load] Failure: success rate $(awk -v x=$ok_pct 'BEGIN{printf "%.2f%%", x*100}') < target $(awk -v x=$target_success 'BEGIN{printf "%.2f%%", x*100}')" >&2
    rm -f "$tmpfile"
    unset -f one_req
    return 1
  }

  unset -f one_req
  rm -f "$tmpfile"
}

if [ "${SIMNET_SKIP_LOAD:-0}" != "1" ]; then
  load_test_gateway_chat
fi

load_test_gateway_chat_stream() {
  local backend_variant default_rps default_timeout default_success
  backend_variant=$(llm_backend_variant)
  case "$backend_variant" in
    llama-cpp-cpu)
      default_rps=6
      default_timeout=35
      default_success=0.9
      ;;
    *)
      default_rps=15
      default_timeout=45
      default_success=0.98
      ;;
  esac

  local rps="${LT_STREAM_RPS:-$default_rps}"
  local duration_s="${LT_STREAM_DURATION_S:-6}"
  local max_time_s="${LT_STREAM_REQ_TIMEOUT_S:-$default_timeout}"
  local target_success="${LT_STREAM_MIN_SUCCESS_RATE:-$default_success}"
  local model key url total tmpfile prompt

  model=$(vllm_model_id)
  key=$(gateway_api_key)
  url="${LT_STREAM_URL:-${LT_URL:-http://localhost:8787/v1/chat/completions}}"
  prompt="Provide a detailed two-sentence greeting that mentions the Simnet load test and today's weather in a whimsical way."
  total=$((rps * duration_s))
  tmpfile=$(mktemp)

  echo "\n[load][stream] Gateway /v1/chat/completions (stream=true) — ${rps} rps x ${duration_s}s → ${total} req"
  echo "[load][stream] Model: ${model} | Target URL: ${url} | Timeout per req: ${max_time_s}s | Target success ≥ $(awk -v x=$target_success 'BEGIN{printf "%.2f%%", x*100}')"

  export LT_STREAM_MODEL="$model"
  export LT_STREAM_URL_EFFECTIVE="$url"
  export LT_STREAM_KEY="$key"
  export LT_STREAM_MAX_TIME="$max_time_s"
  export LT_STREAM_PROMPT="$prompt"

  one_stream_req() {
    local payload
    payload=$(jq -nc --arg model "$LT_STREAM_MODEL" --arg prompt "$LT_STREAM_PROMPT" '{model:$model, messages:[{role:"user", content:$prompt}], max_tokens:128, temperature:0, stream:true}')
    local start end code
    start=$(date +%s%3N)
    code=$(curl -sS -o /dev/null -w "%{http_code}" \
      -H "Authorization: Bearer $LT_STREAM_KEY" -H "Content-Type: application/json" \
      --max-time "$LT_STREAM_MAX_TIME" \
      -d "$payload" "$LT_STREAM_URL_EFFECTIVE") || code=000
    end=$(date +%s%3N)
    echo "$((end-start)) $code"
  }

  export -f one_stream_req

  seq "$total" | xargs -n1 -P "$rps" bash -lc 'one_stream_req' >"$tmpfile"

  local ok total_count p50 p95 ok_pct
  total_count=$(wc -l <"$tmpfile" | tr -d ' ')
  ok=$(awk '$2==200{c++} END{print c+0}' "$tmpfile")
  ok_pct=$(awk -v ok="$ok" -v tot="$total_count" 'BEGIN{if(tot==0){print 0}else{printf "%.4f", ok/tot}}')

  if [ "$ok" -gt 0 ]; then
    p50=$(awk '$2==200{print $1}' "$tmpfile" | sort -n | awk ' {a[NR]=$1} END{if(NR==0){print 0}else{idx=int(0.50*(NR-1))+1; print a[idx]}}')
    p95=$(awk '$2==200{print $1}' "$tmpfile" | sort -n | awk ' {a[NR]=$1} END{if(NR==0){print 0}else{idx=int(0.95*(NR-1))+1; print a[idx]}}')
  else
    p50=0; p95=0
  fi

  echo "[load][stream] Results: success=$ok/$total_count ($(awk -v x=$ok_pct 'BEGIN{printf "%.2f%%", x*100}')), p50=${p50}ms, p95=${p95}ms"

  awk -v okp="$ok_pct" -v tgt="$target_success" 'BEGIN{exit (okp+0>=tgt+0)?0:1}' || {
    echo "[load][stream] Failure: success rate $(awk -v x=$ok_pct 'BEGIN{printf "%.2f%%", x*100}') < target $(awk -v x=$target_success 'BEGIN{printf "%.2f%%", x*100}')" >&2
    rm -f "$tmpfile"
    unset -f one_stream_req
    return 1
  }

  unset -f one_stream_req
  rm -f "$tmpfile"
}

if [ "${SIMNET_SKIP_LOAD:-0}" != "1" ]; then
  load_test_gateway_chat_stream
fi
