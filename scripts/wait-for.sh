#!/usr/bin/env bash
set -euo pipefail

HOSTPORT="${1:-}"
TIMEOUT="${2:-60}"

if [[ -z "$HOSTPORT" ]]; then
  echo "usage: wait-for.sh host:port [timeout_seconds]" >&2
  exit 1
fi

HOST="${HOSTPORT%%:*}"
PORT="${HOSTPORT##*:}"

echo "Waiting for $HOST:$PORT (timeout ${TIMEOUT}s)..."
for i in $(seq 1 "$TIMEOUT"); do
  if nc -z "$HOST" "$PORT" 2>/dev/null; then
    echo "Ready: $HOST:$PORT"
    exit 0
  fi
  sleep 1
done

echo "Timeout waiting for $HOST:$PORT" >&2
exit 1

