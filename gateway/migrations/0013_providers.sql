-- 0013_providers.sql — provider registry & auth

CREATE TABLE IF NOT EXISTS providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text,
  comfy_base_url text,
  capabilities jsonb,          -- { version, supports: { kinds:[], models:[] } }
  max_parallel integer NOT NULL DEFAULT 0,
  in_use integer NOT NULL DEFAULT 0,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS provider_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  prefix text NOT NULL,
  hash bytea NOT NULL,         -- argon2id hash
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_provider_keys_prefix ON provider_keys(prefix);
CREATE INDEX IF NOT EXISTS idx_providers_last_seen ON providers(last_seen_at);
