-- 0055_pricing_overrides_ttl.sql — add TTL/expiry to provider pricing overrides

ALTER TABLE provider_pricing_overrides
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_pricing_overrides_expires
  ON provider_pricing_overrides (expires_at);

