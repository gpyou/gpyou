# Rate Limits

Gateway enforces two token-bucket rate limit classes backed by Redis:

- Per-key limits: each API key has its own sustained (`rl_refill` tokens/sec) and burst (`rl_burst` tokens) settings. These are stored on `api_keys` and applied to requests authenticated with that key. Defaults are `1 rps` with a `60` burst unless customized.
- Unauthenticated IP limits: for requests without an API key, a separate token bucket is keyed by client IP (via `X-Forwarded-For`/`X-Real-IP`) with independent defaults.

Configuration knobs (env via `Config`):

- `RATE_LIMIT_NAMESPACE` – Redis key namespace
- `RATE_LIMIT_REFILL`, `RATE_LIMIT_BURST` – defaults for authenticated keys
- `RATE_LIMIT_UNAUTH_REFILL`, `RATE_LIMIT_UNAUTH_BURST` – defaults for unauthenticated IP buckets

Behavior:

- Exemptions: `OPTIONS`, `/health`, `/readyz`, `/metrics`, and `/.well-known/gpy-signers.json` bypass limits.
- Exceeding a bucket returns `429 Too Many Requests`.

Per-key customization:

- Update `api_keys.rl_refill` and `api_keys.rl_burst` per key. Redis cache is automatically kept fresh on verification.

