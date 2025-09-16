-- 0035_provider_pricing.sql — provider-specific pricing rates
CREATE TABLE IF NOT EXISTS provider_pricing (
  provider text NOT NULL,
  model text NOT NULL,
  price_usd_per_1k_prompt numeric(18,8) NOT NULL,
  price_usd_per_1k_output numeric(18,8) NOT NULL,
  price_usd_per_wu numeric(18,8) NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, model, effective_from)
);

CREATE INDEX IF NOT EXISTS idx_provider_pricing_lookup
  ON provider_pricing (provider, model, effective_from DESC);

-- Create the initial view only if it does not already exist. Later migrations
-- (0039, 0049) redefine the view shape; avoiding OR REPLACE here prevents
-- "cannot drop columns from view" when reapplying migrations out of band.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'current_provider_pricing'
  ) THEN
    EXECUTE 'CREATE VIEW current_provider_pricing AS
      SELECT DISTINCT ON (provider, model)
        provider,
        model,
        price_usd_per_1k_prompt,
        price_usd_per_1k_output,
        price_usd_per_wu,
        effective_from
      FROM provider_pricing
      WHERE effective_from <= now()
      ORDER BY provider, model, effective_from DESC;';
  END IF;
END$$;
