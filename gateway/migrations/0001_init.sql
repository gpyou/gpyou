-- 0001_init.sql — projects, api_keys, hmac_keys, usage_receipts
-- NOTE: SQLx will run these in a transaction by default. Avoid long DDL locks in prod.


CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- Organizations are implied but optional for v1
CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  org_id uuid,
  plan text NOT NULL DEFAULT 'free',
  created_at timestamptz NOT NULL DEFAULT now()
);


-- API keys are hashed at rest; we keep a short prefix for UX
CREATE TABLE IF NOT EXISTS api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  prefix text NOT NULL, -- e.g. sk_live_abc123 (first 8–12 chars)
  hash bytea NOT NULL, -- argon2id hash of the secret
  scopes text[] NOT NULL DEFAULT ARRAY['api']::text[],
  ip_allowlist cidr[],
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_api_keys_project ON api_keys(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_api_keys_prefix ON api_keys(prefix);


-- HMAC keys for signing receipts
CREATE TABLE IF NOT EXISTS hmac_keys (
  kid text PRIMARY KEY, -- key id
  alg text NOT NULL DEFAULT 'HMAC_SHA256',
  key_b64 text NOT NULL, -- base64url-encoded secret key material
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  disabled_at timestamptz
);


-- Immutable usage receipts
CREATE TABLE IF NOT EXISTS usage_receipts (
  id uuid PRIMARY KEY, -- UUID v7 (time-ordered)
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  api_key_id uuid REFERENCES api_keys(id),
  model_id text NOT NULL,
  region text,
  started_at timestamptz NOT NULL,
  ended_at timestamptz NOT NULL,
  latency_ms integer NOT NULL,
  prompt_tokens integer NOT NULL,
  output_tokens integer NOT NULL,
  body_sha256 bytea NOT NULL, -- hash of canonical body
  sig_kid text NOT NULL,
  sig_mac_b64 text NOT NULL, -- base64url signature (HMAC)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_receipts_project_time ON usage_receipts(project_id, started_at);