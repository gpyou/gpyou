# KYC‑lite Scope, Retention, and Abuse Controls

This onboarding phase collects minimal PII to enable basic fraud controls and contact for operations. Government KYC is not performed at this stage.

## Data Collected

- Email address (unique)
- Phone (E.164, unique)
- Payout wallet (EVM address)
- Device attributes (GPU PCI ID, driver, OS) and a device fingerprint
- Benchmark reports and agent public key

## Verification & Security

- Verification codes are 6‑digit, stored hashed (SHA‑256) and expire in ~10 minutes.
- Short‑lived onboarding JWT (HS256) gates sensitive steps.
- Redis‑cached nonces for benchmark submission prevent replay.
- Ethereum addresses are checksummed and validated; denylists may be applied.
- Audit logs record admin/system/provider actions.

## Retention & Redaction

- Verification rows auto‑expire and are periodically cleaned.
- On suspended/retired accounts, PII may be redacted after N days (configurable); device fingerprints may be retained for abuse prevention.

## Abuse Controls

- Rate limiting at the route level (per IP/email/phone) is recommended (basic limits can be applied via Redis counters).
- Duplicate device fingerprints are rejected by a unique partial index.
- HMAC signatures are applied on webhooks; all mutation routes require CSRF protection or token auth (onboarding token fulfills this for onboard routes).

