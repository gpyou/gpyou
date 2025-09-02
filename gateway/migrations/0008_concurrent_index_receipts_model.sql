-- no-transaction

-- 0008_concurrent_index_receipts_model.sql

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_receipts_model
  ON usage_receipts(model_id);

