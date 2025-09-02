-- 0003_idempotency.sql
-- Idempotency store. Unique/CONCURRENT indexes are added in a later migration.

CREATE TABLE IF NOT EXISTS idempotency_keys (
  project_id    uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  idem_key      text NOT NULL,            -- client-supplied Idempotency-Key
  dedup_sha     bytea NOT NULL,           -- sha256(method|path|headers|body)
  response_json jsonb NOT NULL,           -- canonical response to replay
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, idem_key)
);
