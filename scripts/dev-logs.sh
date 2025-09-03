#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

# If agent log exists, tail it in the background
agent_log="$root/dev/agent.log"
if [[ -f "$agent_log" ]]; then
  echo "[gpyou] Tailing agent log: $agent_log"
  # shellcheck disable=SC2091
  ( tail -n 200 -F "$agent_log" & )
fi

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  docker compose logs -f --tail=200 gateway relay postgres redis mock-vllm
elif command -v docker-compose >/dev/null 2>&1; then
  docker-compose logs -f --tail=200 gateway relay postgres redis mock-vllm
else
  echo "[gpyou] Docker Compose not found." >&2
  exit 1
fi
