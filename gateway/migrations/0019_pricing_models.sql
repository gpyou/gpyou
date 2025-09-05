-- 0019_pricing_models.sql — pricing table for dynamic model rates

CREATE TABLE IF NOT EXISTS pricing_models (
  model text NOT NULL,
  usd_per_1k_prompt double precision NOT NULL,
  usd_per_1k_output double precision NOT NULL,
  wu_per_1k_prompt double precision NOT NULL,
  wu_per_1k_output double precision NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (model, effective_from)
);

CREATE INDEX IF NOT EXISTS idx_pricing_models_lookup
  ON pricing_models (model, effective_from DESC);
