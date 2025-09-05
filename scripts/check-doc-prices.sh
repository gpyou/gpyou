#!/usr/bin/env bash
set -euo pipefail

matches=$(rg --no-messages -n '\\b[0-9]+\\.[0-9]{2,}\\b' website/app/docs || true)
if [[ -n "$matches" ]]; then
  echo "Found hardcoded price values in docs:" >&2
  echo "$matches" >&2
  exit 1
fi
