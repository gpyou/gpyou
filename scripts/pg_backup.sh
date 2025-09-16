#!/usr/bin/env bash
set -euo pipefail

# Usage: PG_URL=postgres://... S3_BUCKET=s3://my-bucket/backups ./scripts/pg_backup.sh
# Optional: RETAIN_DAYS (default 7)

STAMP="$(date -u +%Y%m%d-%H%M%S)"
RETAIN_DAYS="${RETAIN_DAYS:-7}"
OUTDIR="${OUTDIR:-backups}"
mkdir -p "$OUTDIR"

if [[ -z "${PG_URL:-}" && "${DRY_RUN:-0}" != "1" ]]; then
  echo "PG_URL env is required (or set DRY_RUN=1)" >&2
  exit 1
fi

FILE_BASENAME="pgdump-${STAMP}.sql.gz"
LOCAL_PATH="$OUTDIR/$FILE_BASENAME"

echo "[backup] writing $LOCAL_PATH"
if [[ "${DRY_RUN:-0}" == "1" ]]; then
  echo "-- dry run backup $(date -u) --" | gzip -9 > "$LOCAL_PATH"
else
  pg_dump --no-owner --no-privileges --format=plain "$PG_URL" | gzip -9 > "$LOCAL_PATH"
fi

echo "[backup] local file size: $(du -h "$LOCAL_PATH" | cut -f1)"

# Local retention
echo "[backup] pruning local files older than ${RETAIN_DAYS} days"
find "$OUTDIR" -name 'pgdump-*.sql.gz' -type f -mtime +"$RETAIN_DAYS" -print -delete || true

# Optional S3 upload
if [[ -n "${S3_BUCKET:-}" ]]; then
  echo "[backup] uploading to ${S3_BUCKET}/$FILE_BASENAME"
  aws s3 cp "$LOCAL_PATH" "${S3_BUCKET}/$FILE_BASENAME"
fi

echo "[backup] done: $LOCAL_PATH"
