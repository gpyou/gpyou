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
  resp=$(docker compose -p gpyou-simnet exec -T gateway curl -fsS http://agent-b:8000/v1/models 2>&1) || {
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
  resp=$(docker compose -p gpyou-simnet exec -T -e PAYLOAD="$payload" gateway \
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
  python3 - <<'PY'
import json
import sys

raw_stream = sys.stdin.read()


def fail(reason: str) -> None:
    print(reason, file=sys.stderr)
    print("--- offending stream ---", file=sys.stderr)
    print(raw_stream, file=sys.stderr)
    print("--- end stream ---", file=sys.stderr)
    raise SystemExit(1)


events = []
current = []
for raw_line in raw_stream.splitlines():
    line = raw_line.rstrip("\r")
    if not line.strip():
        if current:
            events.append(current)
            current = []
        continue
    if not line.startswith("data:"):
        continue
    current.append(line[5:].lstrip())

if current:
    events.append(current)

if not events:
    fail("stream contained no data frames")

text_parts = []
finish = ""
seen_nonempty_chunk = False
seen_done = False

for idx, event_lines in enumerate(events):
    payload = "\n".join(event_lines)
    payload_stripped = payload.strip()
    if payload_stripped == "[DONE]":
        if idx != len(events) - 1:
            fail("terminal [DONE] frame must be last in stream")
        seen_done = True
        continue

    if not payload_stripped:
        continue

    try:
        data = json.loads(payload)
    except json.JSONDecodeError as exc:
        fail(f"invalid json: {exc}")

    choices = data.get("choices")
    if not isinstance(choices, list):
        continue

    for choice in choices:
        if not isinstance(choice, dict):
            continue

        delta = choice.get("delta")
        if isinstance(delta, dict):
            content = delta.get("content")
            if isinstance(content, str):
                text_parts.append(content)
                if content.strip():
                    seen_nonempty_chunk = True

        finish_reason = choice.get("finish_reason")
        if isinstance(finish_reason, str) and not finish:
            finish = finish_reason

if not seen_done:
    fail("stream missing terminal [DONE] frame")

if not seen_nonempty_chunk:
    fail("stream emitted no non-empty delta.content chunks")

print(json.dumps({"text": "".join(text_parts), "finish": finish}))
PY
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
embeddings_request() {
  local model="$1"
  local payload tmp status rc
  payload=$(jq -nc --arg model "$model" '{model:$model,input:"hi"}')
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
  local expected_msg="Model $model does not support Embeddings API"
  if [ "$status" != "400" ]; then
    echo "expected HTTP 400 for embeddings on $model, got $status" >&2
    return 1
  fi
  echo "$body" | jq -e --arg msg "$expected_msg" '
    .error.message == $msg
    and .error.type == "invalid_request_error"
    and (.error.param | type == "null")
    and (.error.code | type == "null")
  ' >/dev/null || {
    echo "$body"
    return 1
  }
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
  if ! assert_embeddings_error "$fail_model" "$fail_status" "$fail_body"; then
    echo "$fail_body"
    return 1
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
  docker compose -p gpyou-simnet exec -T gateway printenv DEV_OVERRIDE_API_KEY 2>/dev/null || echo sk_dev_ChangeMe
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

check gateway gateway_chat_completion
check gateway gateway_chat_completion_stream
check relay curl -fsS http://127.0.0.1:9090/readyz
check relay relay_providers_ok
check vllm curl -fsS http://localhost:8000/v1/models
check vllm vllm_chat_completion
check vllm vllm_chat_completion_stream
check vllm vllm_embeddings
check agent-b agent_models
check agent-b agent_chat_completion

# --- Basic load test against Gateway /v1/chat/completions ---
# Emits: total, successes, success%, p50, p95 (ms). Fails if success% < target.

load_test_gateway_chat() {
  local rps="${LT_RPS:-50}"
  local duration_s="${LT_DURATION_S:-4}"
  local max_time_s="${LT_REQ_TIMEOUT_S:-30}"
  local target_success="${LT_MIN_SUCCESS_RATE:-0.99}"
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

load_test_gateway_chat

load_test_gateway_chat_stream() {
  local rps="${LT_STREAM_RPS:-15}"
  local duration_s="${LT_STREAM_DURATION_S:-6}"
  local max_time_s="${LT_STREAM_REQ_TIMEOUT_S:-45}"
  local target_success="${LT_STREAM_MIN_SUCCESS_RATE:-0.98}"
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

load_test_gateway_chat_stream
