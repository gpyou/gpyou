-- no-transaction

-- 0010_concurrent_unique_index_idempotency_dedup.sql

-- Idempotency: fast dedup by (project, body-hash)
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_idempotency_dedup
  ON idempotency_keys(project_id, dedup_sha);

