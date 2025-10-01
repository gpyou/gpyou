-- 0056_chat_search.sql — full-text search for chat messages

-- Use generated tsvector with the simple configuration; index it for fast search.
ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS ts tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(content, ''))) STORED;

CREATE INDEX IF NOT EXISTS idx_chat_messages_fts ON chat_messages USING GIN (ts);

