#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"

# Stop local agent if started via dev-up.sh --agent
agent_pid_file="$root/dev/agent.pid"
if [[ -f "$agent_pid_file" ]]; then
  pid="$(cat "$agent_pid_file" 2>/dev/null || echo)"
  if [[ -n "${pid}" ]]; then
    if kill -0 "$pid" 2>/dev/null; then
      echo "[gpyou] Stopping local agent (pid $pid)..."
      kill "$pid" 2>/dev/null || true
      # Wait up to 10s for graceful shutdown
      for i in $(seq 1 10); do
        if kill -0 "$pid" 2>/dev/null; then
          sleep 1
        else
          break
        fi
      done
      if kill -0 "$pid" 2>/dev/null; then
        echo "[gpyou] Agent not exiting; sending SIGKILL"
        kill -9 "$pid" 2>/dev/null || true
      fi
    fi
  fi
  rm -f "$agent_pid_file"
fi
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  docker compose down -v
elif command -v docker-compose >/dev/null 2>&1; then
  docker-compose down -v
else
  echo "[gpyou] Docker Compose not found. Nothing to stop." >&2
fi
