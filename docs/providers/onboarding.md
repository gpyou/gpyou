# Provider Onboarding (KYC‑lite)

This flow verifies basic contact info, links a payout wallet, and validates GPU capability via a signed benchmark report. Admins review and approve, assigning a canonical providerId used when registering on‑chain.

## API

Base: /v1/providers/onboard

- POST /start { email, phone_e164, display_name }
  - Creates or updates a pending provider row, sends verification codes (stored hashed).
- POST /verify-email { email, code }
- POST /verify-phone { phone_e164, code }
  - When both succeed, returns a short‑lived onboarding token (JWT, HS256).
- POST /wallet (Auth: Bearer onboarding token) { payout_address }
  - Validates checksum (EVM) and stores.
- POST /benchmark/init (Auth) { agent_pubkey }
  - Returns a nonce and a benchmark spec; server caches nonce briefly.
- POST /benchmark/submit (Auth) { agent_pubkey, report_json, report_sig }
  - Verifies Ed25519 signature over sha256(canonical_json). Computes score and thresholds.
- GET /me (Auth) → { status, payout_address, latest_benchmark }

Admin:

- GET /v1/admin/providers?status=pending|approved|suspended|retired
- GET /v1/admin/providers/:id
- POST /v1/admin/providers/:id/approve
  - Sets status=approved and derives registry_provider_id = keccak256(agent_pubkey || payout_address || created_at_rfc3339)
- POST /v1/admin/providers/:id/suspend { reason? }
- POST /v1/admin/providers/:id/set-wallet { payout_address }
- POST /v1/admin/providers/:id/set-provider-id { provider_id_hex }

## Benchmark Report (Agent)

Schema (v1):

```
{
  "schema": "gpy-bench/v1",
  "agent_pubkey": "0x…",  // Ed25519 public key (32 bytes)
  "device": { "vendor": "NVIDIA", "model": "RTX 4090", "vram_gb": 24, "pcie_id": "10DE:2684", "driver": "535.183.06", "cuda": "12.4", "os": "Ubuntu 22.04" },
  "metrics": {
    "fp16_tflops": 130.2,
    "int8_tops": 880.1,
    "mem_bw_gbps": 960.5,
    "llm_tok_s": { "q4_7b": 300, "q8_7b": 180, "fp8_70b_tp2": 21 },
    "sdxlt_it_s": 12.5
  },
  "attest": { "nonce": "base64…", "started_at": "…Z", "finished_at": "…Z", "agent_version": "x.y.z" }
}
```

Signature: report_sig = ed25519_sign(sha256(canonical_report_json)) by the Agent key.

Canonicalization: keys are recursively sorted before serialization.

Server checks:

- Signature matches agent_pubkey
- Nonce matches /benchmark/init response
- Thresholds: VRAM ≥ 16GB and q4_7b ≥ 100 tok/s (v1)

Device fingerprint: sha256 of vendor|model|pcie_id|driver|os; stored in provider_devices.

## Data Model

Tables added:

- providers: display_name, email, phone_e164, payout_address, status (enum), registry_provider_id, updated_at
- provider_verifications: lifecycle for codes
- provider_devices: per‑device metadata + fingerprint
- gpu_benchmarks: report + derived score
- audit_logs: admin/system/provider actions

## Business Rules

- Approval requires: email ✓, phone ✓, payout_address ✓, accepted benchmark ✓
- providerId deterministic: keccak256(agent_pubkey || payout_address || created_at_rfc3339)
- Duplicate device fingerprints are unique (partial index)

## Security / Abuse

- Codes hashed at rest; short expiry
- JWT onboarding token (HS256, 30 min)
- Basic input validation (E.164), checksum wallet validation (EVM)
- Redis‑cached nonces for benchmark
- Audit logs for sensitive actions

## Web UI

- /providers/join: multi‑step wizard
- /admin/providers-onboarding: list + detail view + approve/suspend

