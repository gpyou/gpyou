-- no-transaction

-- 0009_concurrent_index_receipts_status_code.sql

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_receipts_status_code
  ON usage_receipts(status_code);

