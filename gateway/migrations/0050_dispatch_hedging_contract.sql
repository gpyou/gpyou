-- 0050_dispatch_hedging_contract.sql — Dispatch hedging contract fields

-- Add hedge_group columns to correlate hedged attempts across leases and receipts.
ALTER TABLE llm_leases
  ADD COLUMN IF NOT EXISTS hedge_group text;

ALTER TABLE usage_receipts
  ADD COLUMN IF NOT EXISTS hedge_group text;

-- Ensure only one receipt is persisted per hedge_group (best-effort idempotency).
-- Use a partial unique index so NULL hedge_group rows are unrestricted.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_usage_receipts_hedge_group'
  ) THEN
    EXECUTE 'CREATE UNIQUE INDEX uq_usage_receipts_hedge_group ON usage_receipts(hedge_group) WHERE hedge_group IS NOT NULL';
  END IF;
END$$;

-- Helpful lookup indexes
CREATE INDEX IF NOT EXISTS idx_llm_leases_hedge_group ON llm_leases(hedge_group);
CREATE INDEX IF NOT EXISTS idx_usage_receipts_hedge_group ON usage_receipts(hedge_group);

