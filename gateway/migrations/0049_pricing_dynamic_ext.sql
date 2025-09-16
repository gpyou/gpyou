-- 0049_pricing_dynamic_ext.sql — extend dynamic provider pricing: region/source, overrides, TTL-aware view

-- Add missing columns to provider_pricing
ALTER TABLE provider_pricing
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS source text;

-- Backfill defaults
UPDATE provider_pricing SET region = COALESCE(region, '*');
UPDATE provider_pricing SET source = COALESCE(source, 'provider');

-- TTL column was introduced in 0039; keep as-is if present
-- Ensure current view includes region and respects TTL
DROP VIEW IF EXISTS current_provider_pricing;
CREATE OR REPLACE VIEW current_provider_pricing AS
  SELECT DISTINCT ON (provider, model, COALESCE(region, '*'))
    provider,
    model,
    COALESCE(region, '*') AS region,
    price_usd_per_1k_prompt,
    price_usd_per_1k_output,
    price_usd_per_wu,
    ttl_secs,
    effective_from,
    CASE WHEN ttl_secs IS NOT NULL
         THEN effective_from + make_interval(secs => ttl_secs)
         ELSE NULL
    END AS expires_at
  FROM provider_pricing
  WHERE effective_from <= now()
    AND (ttl_secs IS NULL OR (effective_from + make_interval(secs => ttl_secs) > now()))
  ORDER BY provider, model, COALESCE(region, '*'), effective_from DESC;

-- Admin overrides table: optional scoping by provider/model/region; delta/floor/ceiling
CREATE TABLE IF NOT EXISTS provider_pricing_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid,
  model_id text,
  region text,
  delta_pct double precision,
  floor double precision,
  ceiling double precision,
  reason text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pricing_overrides_scope
  ON provider_pricing_overrides (provider_id, model_id, region, created_at DESC);

