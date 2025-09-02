-- no-transaction

-- 0007_concurrent_index_receipts_sig_kid.sql

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_receipts_sig_kid
  ON usage_receipts(sig_kid);

