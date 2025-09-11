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
    return $status
  fi
}

check gateway curl -fsS http://127.0.0.1:8787/health
check relay curl -fsS http://127.0.0.1:9090/readyz
check agent-b curl -fsS -H "Authorization: Bearer sk_dev_ChangeMe" -H "Content-Type: application/json" \
  -d '{"model":"gpt-4o-mini","messages":[{"role":"user","content":"ping"}],"max_tokens":5}' \
  http://127.0.0.1:8787/v1/chat/completions
check vllm curl -fsS http://127.0.0.1:8000/v1/models
