-- 0020_pricing_adjustments.sql — temporary pricing multipliers

CREATE TABLE IF NOT EXISTS pricing_adjustments (
  id serial PRIMARY KEY,
  region text,
  queue_depth integer,
  multiplier double precision NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pricing_adjustments_region ON pricing_adjustments(region);
CREATE INDEX IF NOT EXISTS idx_pricing_adjustments_queue ON pricing_adjustments(queue_depth);

ALTER TABLE usage_receipts
  ADD COLUMN IF NOT EXISTS multiplier double precision NOT NULL DEFAULT 1.0;

ALTER TABLE providers
  ADD COLUMN IF NOT EXISTS min_multiplier double precision;
