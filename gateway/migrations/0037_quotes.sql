-- 0036_quotes.sql — price quote terms per provider/model
CREATE TABLE IF NOT EXISTS price_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  model text NOT NULL,
  price_usd_per_1k_prompt numeric(18,8) NOT NULL,
  price_usd_per_1k_output numeric(18,8) NOT NULL,
  price_usd_per_wu numeric(18,8) NOT NULL,
  quoted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_price_quotes_provider_model
  ON price_quotes (provider, model, quoted_at DESC);
