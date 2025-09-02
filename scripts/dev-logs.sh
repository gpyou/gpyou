#!/usr/bin/env bash
set -euo pipefail

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  docker compose logs -f --tail=200 gateway relay postgres redis mock-vllm
elif command -v docker-compose >/dev/null 2>&1; then
  docker-compose logs -f --tail=200 gateway relay postgres redis mock-vllm
else
  echo "[gpyou] Docker Compose not found." >&2
  exit 1
fi
