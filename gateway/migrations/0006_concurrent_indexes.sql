-- no-transaction

-- 0006_concurrent_indexes.sql (part 1)
-- NOTE: SQLx must run exactly one CONCURRENT statement per migration to avoid implicit transaction blocks.

-- Hot-path lookups and filters on receipts
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_receipts_request_id
  ON usage_receipts(request_id);
