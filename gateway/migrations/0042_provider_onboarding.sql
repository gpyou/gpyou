-- 0042_provider_onboarding.sql — provider onboarding (KYC-lite + devices + benchmarks + audit)

CREATE EXTENSION IF NOT EXISTS citext;

-- Enum for provider status
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'provider_status') THEN
    CREATE TYPE provider_status AS ENUM ('pending','approved','suspended','retired');
  END IF;
END$$;

-- Extend existing providers table with onboarding fields
ALTER TABLE providers
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS email citext,
  ADD COLUMN IF NOT EXISTS phone_e164 text,
  ADD COLUMN IF NOT EXISTS payout_address text,
  ADD COLUMN IF NOT EXISTS status provider_status NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS registry_provider_id bytea, -- bytes32 keccak; nullable until approved
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Unique + lookup indexes
CREATE UNIQUE INDEX IF NOT EXISTS uq_providers_email ON providers(email);
CREATE UNIQUE INDEX IF NOT EXISTS uq_providers_phone ON providers(phone_e164);
CREATE INDEX IF NOT EXISTS idx_providers_payout ON providers(payout_address);

-- Verification codes for email/phone (store only hashed codes)
CREATE TABLE IF NOT EXISTS provider_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_fk uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('email','phone')),
  code_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_provider_verif_provider ON provider_verifications(provider_fk);
CREATE INDEX IF NOT EXISTS idx_provider_verif_kind ON provider_verifications(kind);

-- Devices observed for a provider (sybil resistance)
CREATE TABLE IF NOT EXISTS provider_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_fk uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  agent_pubkey text,              -- hex
  device_fingerprint text,        -- sha256 hex of stable identifiers
  gpu_pci_ids jsonb,
  driver_version text,
  os text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
-- Unique partial index on device_fingerprint when present
CREATE UNIQUE INDEX IF NOT EXISTS uq_provider_devices_fingerprint
  ON provider_devices(device_fingerprint)
  WHERE device_fingerprint IS NOT NULL;

-- GPU benchmark reports submitted by provider's agent
CREATE TABLE IF NOT EXISTS gpu_benchmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_fk uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  agent_pubkey text NOT NULL,
  report_json jsonb NOT NULL,
  report_sig text NOT NULL,
  score_overall integer,
  constraints jsonb,
  accepted boolean,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bench_provider_time ON gpu_benchmarks(provider_fk, created_at DESC);

-- Simple audit log
CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  action text NOT NULL,
  meta jsonb,
  ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_logs(ts);

