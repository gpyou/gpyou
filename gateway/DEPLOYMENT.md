Deployment

- Environment: Set `ENV=production` for production deployments. This disables any development-only overrides even if accidentally configured.
- Magic link debugging: Leave `DEV_MAGIC_LINK_EXPOSE_TOKEN` unset in production. Even if set, the Gateway suppresses tokens whenever `ENV` resolves to `production` (case-insensitive).
- Overrides: Ensure `DEV_OVERRIDE_API_KEY` and `DEV_OVERRIDE_PROVIDER_KEY` are unset or empty in production. These variables are intended for local development only.
- Scheduler: Set `SCHEDULER_BASE_URLS` to a comma-separated list of scheduler base URLs (e.g., `http://sched1:9090,http://sched2:9090`). The gateway will try each in order until one responds.
- Logging: When a dev override is used in non-production builds, the gateway emits a warning indicating that an override matched (only the key prefix is logged).
- Build Mode: Release builds with `ENV=production` never honor dev overrides.
- Pricing: Set `PRICING_DYNAMIC=true` to enable provider quotes and asks. When unset or `false`, the gateway falls back to fixed model pricing. Bounds can be tuned with `PRICE_MIN_MULTIPLIER` (default `0.25`), `PRICE_MAX_MULTIPLIER` (default `4.0`), and `QUOTE_TTL_SECONDS` (default `3600`).
- Receipts: For EIP-712 receipt signing, configure a file-backed signer in dev/staging:
  - `GPY_EIP712_KID=1`
  - `GPY_EIP712_PRIVKEY=0x<64-hex>`
  The Gateway will emit `GPY-Signature` (EIP-712) and `GPY-Signer` headers on finalized responses and publish `/.well-known/gpy-signers.json` for discovery.

Checklist

- Set `ENV=production`.
- Do not set `DEV_OVERRIDE_API_KEY`.
- Do not set `DEV_OVERRIDE_PROVIDER_KEY`.
- Configure `GPY_EIP712_*` for signing in non-prod; wire KMS/HSM in prod.
- Review logs for any override warnings before going live.
