#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)

SIMNET_ENV=${SIMNET_ENV:-.env.simnet}
COMPOSE_FILE=${COMPOSE_FILE:-docker-compose.simnet.yml}
PROJECT_NAME=${PROJECT_NAME:-gpyou-simnet}
ARTIFACTS_DIR="$REPO_ROOT/gateway/crates/epoch-aggregator/artifacts"

require_cmd() {
  local cmd=$1
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: required command '$cmd' not found in PATH" >&2
    exit 1
  fi
}

require_cmd docker
require_cmd jq
require_cmd python3

COMPOSE_CMD=(docker compose --env-file "$SIMNET_ENV" -f "$COMPOSE_FILE" -p "$PROJECT_NAME")

# Ensure the weekly-runner container is up before proceeding.
if ! "${COMPOSE_CMD[@]}" ps --services --status running | grep -Fxq "weekly-runner"; then
  echo "weekly-runner is not running. Start the simnet stack with 'make simnet-up' before running this script." >&2
  exit 1
fi

# Check whether receipts exist; seed the simnet if necessary.
need_seed=0
if "${COMPOSE_CMD[@]}" ps --services --status running | grep -Fxq "postgres"; then
  set +e
  receipt_count=$("${COMPOSE_CMD[@]}" exec -T postgres psql -U gpyou -d gpyou -Atqc 'SELECT COUNT(*) FROM usage_receipts;' 2>/dev/null)
  psql_status=$?
  set -e
  receipt_count=${receipt_count//$'\r'/}
  receipt_count=${receipt_count//[[:space:]]/}
  if [ $psql_status -ne 0 ] || ! [[ "${receipt_count:-}" =~ ^[0-9]+$ ]] || [ "$receipt_count" -eq 0 ]; then
    need_seed=1
  fi
else
  echo "postgres service is not running; cannot check for receipts. Attempting to seed simnet." >&2
  need_seed=1
fi

if [ $need_seed -eq 1 ]; then
  echo "Seeding simnet to ensure sample receipts exist..."
  bash "$REPO_ROOT/scripts/simnet-seed.sh"
fi

if [ ! -d "$ARTIFACTS_DIR" ]; then
  mkdir -p "$ARTIFACTS_DIR"
fi

EPOCH_ARGS=(--out /artifacts --with-proofs)
if [ -n "${EPOCH_WEEK:-}" ]; then
  EPOCH_ARGS+=(--epoch-week "$EPOCH_WEEK")
fi
if [ -n "${START:-}" ]; then
  EPOCH_ARGS+=(--start "$START")
fi
if [ -n "${END:-}" ]; then
  EPOCH_ARGS+=(--end "$END")
fi

echo "Running epoch-aggregator via weekly-runner..."
set +e
"${COMPOSE_CMD[@]}" exec -T weekly-runner epoch-aggregator "${EPOCH_ARGS[@]}"
agg_status=$?
set -e
if [ $agg_status -ne 0 ]; then
  echo "epoch-aggregator exited with status $agg_status" >&2
  exit $agg_status
fi

if ! [ -d "$ARTIFACTS_DIR" ]; then
  echo "Artifacts directory '$ARTIFACTS_DIR' not found after epoch run." >&2
  exit 1
fi

latest_dir=$(python3 - "$ARTIFACTS_DIR" <<'PY'
import pathlib, sys
base = pathlib.Path(sys.argv[1])
if not base.exists():
    raise SystemExit(f"Artifacts directory {base} does not exist")
dirs = [p for p in base.iterdir() if p.is_dir()]
if not dirs:
    raise SystemExit(f"No epoch artifacts were found under {base}")
latest = max(dirs, key=lambda p: p.stat().st_mtime)
print(latest)
PY
)

if [ -z "${latest_dir:-}" ] || [ ! -d "$latest_dir" ]; then
  echo "Failed to locate latest epoch artifacts under '$ARTIFACTS_DIR'." >&2
  exit 1
fi

echo "Validating artifacts in $latest_dir"
required_files=(manifest.json summary.json root.txt leaves.csv)
for file in "${required_files[@]}"; do
  if [ ! -f "$latest_dir/$file" ]; then
    echo "Missing required artifact: $file" >&2
    exit 1
  fi
done

proofs_dir="$latest_dir/proofs"
if [ ! -d "$proofs_dir" ]; then
  echo "Missing proofs directory in $latest_dir" >&2
  exit 1
fi

if ! find "$proofs_dir" -maxdepth 1 -type f -name '*.json' -print -quit | grep -q .; then
  echo "No proof JSON files found under $proofs_dir" >&2
  exit 1
fi

summary_path="$latest_dir/summary.json"
if ! jq -e '(.sha256["manifest.json"] | type == "string" and length > 0) and (.sha256["root.txt"] | type == "string" and length > 0) and (.sha256["leaves.csv"] | type == "string" and length > 0)' "$summary_path" >/dev/null; then
  echo "summary.json is missing expected sha256 entries." >&2
  exit 1
fi

echo "Epoch aggregation artifacts verified at $latest_dir"
