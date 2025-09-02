#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  docker compose down -v
elif command -v docker-compose >/dev/null 2>&1; then
  docker-compose down -v
else
  echo "[gpyou] Docker Compose not found. Nothing to stop." >&2
fi
