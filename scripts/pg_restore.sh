#!/usr/bin/env bash
set -euo pipefail

# Usage: PG_URL=postgres://... ./scripts/pg_restore.sh backups/pgdump-YYYYmmdd-HHMMSS.sql.gz

if [[ $# -lt 1 ]]; then
  echo "usage: PG_URL=postgres://... $0 <dump.sql.gz>" >&2
  exit 1
fi

if [[ -z "${PG_URL:-}" ]]; then
  echo "PG_URL env is required" >&2
  exit 1
fi

INPUT="$1"
if [[ ! -f "$INPUT" ]]; then
  echo "file not found: $INPUT" >&2
  exit 1
fi

echo "[restore] restoring $INPUT to $PG_URL"
gunzip -c "$INPUT" | psql "$PG_URL"
echo "[restore] complete"

