#!/usr/bin/env bash
set -euo pipefail

# 1) Ensure docs don't hardcode prices
matches=$(rg --no-messages -n '\\b[0-9]+\\.[0-9]{2,}\\b' website/app/docs || true)
if [[ -n "$matches" ]]; then
  echo "Found hardcoded price values in docs:" >&2
  echo "$matches" >&2
  exit 1
fi

# 2) Compare Public Pricing API vs website snapshot (optional if services are up)
GATEWAY_BASE="${GATEWAY_BASE:-http://127.0.0.1:8787}"
WEBSITE_BASE="${WEBSITE_BASE:-http://127.0.0.1:3009}"

if command -v jq >/dev/null 2>&1; then
  tmpdir=$(mktemp -d)
  trap 'rm -rf "$tmpdir"' EXIT

  api_json="$tmpdir/api.json"
  site_json="$tmpdir/site.json"

  if curl -fsS "$GATEWAY_BASE/v1/pricing" -o "$api_json" && curl -fsS "$WEBSITE_BASE/pricing.json" -o "$site_json"; then
    # Canonicalize order for stable diff
    canon() {
      jq '{ updatedAt, models: ( .models // [] | sort_by(.modelId, .region) ), studioWU: ( .studioWU // [] | sort_by(.op, .modelId) ) }' "$1"
    }
    canon "$api_json" >"$tmpdir/api.canon.json" || true
    canon "$site_json" >"$tmpdir/site.canon.json" || true
    if ! diff -u "$tmpdir/api.canon.json" "$tmpdir/site.canon.json" >/dev/null; then
      echo "Public pricing mismatch: API vs website snapshot" >&2
      diff -u "$tmpdir/api.canon.json" "$tmpdir/site.canon.json" || true
      exit 1
    fi
  else
    echo "Skipping API vs website pricing diff (services not reachable)" >&2
  fi
else
  echo "jq not installed; skipping API vs website pricing diff" >&2
fi
