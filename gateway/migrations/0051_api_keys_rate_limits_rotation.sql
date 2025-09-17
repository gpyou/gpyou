-- 0051_api_keys_rate_limits_rotation.sql
-- Add per-key rate limits and rotation metadata to api_keys

ALTER TABLE api_keys
  ADD COLUMN IF NOT EXISTS rl_refill integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS rl_burst integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS rotated_at timestamptz,
  ADD COLUMN IF NOT EXISTS disabled_at timestamptz,
  ADD COLUMN IF NOT EXISTS replaced_by uuid REFERENCES api_keys(id);

UPDATE api_keys SET rl_refill = COALESCE(rl_refill, 1), rl_burst = COALESCE(rl_burst, 60)
WHERE rl_refill IS NULL OR rl_burst IS NULL;

