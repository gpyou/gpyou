#!/usr/bin/env bash
set -euo pipefail

BASE=${BASE:-http://127.0.0.1:8787}
DEV_KEY=${DEV_KEY:-sk_dev_ChangeMe}

wait_http_ok() {
  local url="$1"; shift
  local timeout="${1:-120}"
  echo "Waiting for HTTP 200: $url (timeout ${timeout}s)..."
  local start ts now elapsed
  start=$(date +%s)
  while true; do
    if curl -fsS -o /dev/null "$url"; then
      echo "Ready: $url"; return 0
    fi
    ts=$(date +%s); elapsed=$((ts - start))
    if [ "$elapsed" -ge "$timeout" ]; then echo "Timeout waiting for $url" >&2; return 1; fi
    sleep 2
  done
}

wait_http_ok "$BASE/health" 120

# 1) Dev-admin session
echo "Creating dev-admin session..."
# Persist session cookie from dev-login so admin endpoints (which require SessionAuth) work
COOKIE_JAR=${COOKIE_JAR:-"$(mktemp -t simnet_cookies.XXXXXX)"}
LOGIN_JSON=$(curl -fsS -X POST -c "$COOKIE_JAR" -H "Authorization: Bearer $DEV_KEY" "$BASE/api/auth/dev-login")
USER_ID=$(echo "$LOGIN_JSON" | jq -r '.id')
if [ -z "$USER_ID" ] || [ "$USER_ID" = "null" ]; then
  echo "Failed to create dev session" >&2; echo "$LOGIN_JSON"; exit 1
fi
echo "Admin user_id=$USER_ID"

# 2) Credit the admin via internal webhook (no real Stripe needed)
echo "Granting credits to admin..."
curl -fsS -X POST -H 'Content-Type: application/json' -d "{\"user_id\":\"$USER_ID\",\"credits\":100000}" "$BASE/internal/stripe/webhook" >/dev/null

# 3) Set provider payout wallets (required for aggregator leaves)
echo "Setting payout wallets for providers..."
# Admin endpoints authorize via session cookie; include cookie jar
PROVIDERS=$(curl -fsS -b "$COOKIE_JAR" -H "Authorization: Bearer $DEV_KEY" "$BASE/v1/admin/providers" | jq -r '.[].id')
SEQ=1
for pid in $PROVIDERS; do
  # Deterministic demo addresses: 0x...01, 0x...02
  HEX=$(printf "0x%040x" $SEQ)
  curl -fsS -X POST -b "$COOKIE_JAR" -H "Authorization: Bearer $DEV_KEY" -H 'Content-Type: application/json' \
    -d "{\"payout_address\":\"$HEX\"}" \
    "$BASE/v1/admin/providers/$pid/set-wallet" >/dev/null || true
  SEQ=$((SEQ+1))
done

# 4) Run a few sample chats to generate receipts (best-effort)
echo "Submitting sample chat jobs..."
# Be resilient if the model backend isn't ready; fall back to a known ID
MODEL=""
set +e
MODELS_JSON=$(curl -sS "$BASE/v1/models")
RC=$?
set -e
if [ $RC -eq 0 ] && [ -n "$MODELS_JSON" ]; then
  MODEL=$(echo "$MODELS_JSON" | jq -r '.data[0].id // empty')
fi
if [ -z "$MODEL" ] || [ "$MODEL" = "null" ]; then
  MODEL="gpt-4o-mini"
fi
for i in $(seq 1 5); do
  curl -sS -H "Authorization: Bearer $DEV_KEY" -H 'Content-Type: application/json' \
    -d "{\"model\":\"$MODEL\",\"messages\":[{\"role\":\"user\",\"content\":\"hello $i\"}],\"max_tokens\":8}" \
    "$BASE/v1/chat/completions" >/dev/null || true
done

echo "Seed complete."

# Cleanup cookie jar if we created it
if [ -n "${COOKIE_JAR:-}" ] && [ -f "$COOKIE_JAR" ]; then
  rm -f "$COOKIE_JAR" || true
fi
