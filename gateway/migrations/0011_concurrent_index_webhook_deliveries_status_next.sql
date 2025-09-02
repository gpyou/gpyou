-- no-transaction

-- 0011_concurrent_index_webhook_deliveries_status_next.sql

-- Webhook dispatcher polling
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_webhook_deliveries_status_next
  ON webhook_deliveries(status, next_attempt_at);

