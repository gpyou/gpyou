-- 0039_provider_pricing_ttl.sql — store TTL for provider pricing
ALTER TABLE provider_pricing ADD COLUMN IF NOT EXISTS ttl_secs integer;

DROP VIEW IF EXISTS current_provider_pricing;
CREATE OR REPLACE VIEW current_provider_pricing AS
  SELECT DISTINCT ON (provider, model)
    provider,
    model,
    price_usd_per_1k_prompt,
    price_usd_per_1k_output,
    price_usd_per_wu,
    ttl_secs,
    effective_from
  FROM provider_pricing
  WHERE effective_from <= now()
  ORDER BY provider, model, effective_from DESC;
