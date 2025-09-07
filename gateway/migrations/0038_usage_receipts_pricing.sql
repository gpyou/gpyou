-- 0037_usage_receipts_pricing.sql — add quote-based pricing fields
ALTER TABLE usage_receipts
  ADD COLUMN IF NOT EXISTS price_usd_per_1k_prompt numeric(18,8),
  ADD COLUMN IF NOT EXISTS price_usd_per_1k_output numeric(18,8),
  ADD COLUMN IF NOT EXISTS price_usd_per_wu numeric(18,8),
  ADD COLUMN IF NOT EXISTS quote_id uuid REFERENCES price_quotes(id);
