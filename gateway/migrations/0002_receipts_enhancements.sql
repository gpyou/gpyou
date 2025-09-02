-- 0002_receipts_enhancements.sql
-- Extend usage_receipts with additional metering & billing fields.

ALTER TABLE usage_receipts
  ADD COLUMN IF NOT EXISTS endpoint          text,               -- e.g. 'chat.completions'|'embeddings'
  ADD COLUMN IF NOT EXISTS request_id        uuid DEFAULT gen_random_uuid(),  -- server-assigned trace id
  ADD COLUMN IF NOT EXISTS input_bytes       integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS output_bytes      integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status_code       integer DEFAULT 200,
  ADD COLUMN IF NOT EXISTS price_usd         numeric(18,8),
  ADD COLUMN IF NOT EXISTS wu                numeric(18,8),      -- Work Units at time of request
  ADD COLUMN IF NOT EXISTS request_sha256    bytea,
  ADD COLUMN IF NOT EXISTS response_sha256   bytea;

-- Total tokens as a generated STORED column (safe if running PG 12+).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'usage_receipts' AND column_name = 'total_tokens'
  ) THEN
    EXECUTE 'ALTER TABLE usage_receipts
             ADD COLUMN total_tokens integer GENERATED ALWAYS AS (prompt_tokens + output_tokens) STORED';
  END IF;
END $$;

-- Backfill endpoint for older rows if needed, then enforce NOT NULL.
UPDATE usage_receipts SET endpoint = 'unknown' WHERE endpoint IS NULL;
ALTER TABLE usage_receipts ALTER COLUMN endpoint SET NOT NULL;
ALTER TABLE usage_receipts ALTER COLUMN request_id SET NOT NULL;
ALTER TABLE usage_receipts ALTER COLUMN input_bytes SET NOT NULL;
ALTER TABLE usage_receipts ALTER COLUMN output_bytes SET NOT NULL;
ALTER TABLE usage_receipts ALTER COLUMN status_code SET NOT NULL;

-- Guard rails.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'usage_receipts_prompt_tokens_nn' AND conrelid = 'usage_receipts'::regclass
  ) THEN
    ALTER TABLE usage_receipts ADD CONSTRAINT usage_receipts_prompt_tokens_nn CHECK (prompt_tokens >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'usage_receipts_output_tokens_nn' AND conrelid = 'usage_receipts'::regclass
  ) THEN
    ALTER TABLE usage_receipts ADD CONSTRAINT usage_receipts_output_tokens_nn CHECK (output_tokens >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'usage_receipts_input_bytes_nn' AND conrelid = 'usage_receipts'::regclass
  ) THEN
    ALTER TABLE usage_receipts ADD CONSTRAINT usage_receipts_input_bytes_nn CHECK (input_bytes >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'usage_receipts_output_bytes_nn' AND conrelid = 'usage_receipts'::regclass
  ) THEN
    ALTER TABLE usage_receipts ADD CONSTRAINT usage_receipts_output_bytes_nn CHECK (output_bytes >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'usage_receipts_latency_ms_nn' AND conrelid = 'usage_receipts'::regclass
  ) THEN
    ALTER TABLE usage_receipts ADD CONSTRAINT usage_receipts_latency_ms_nn CHECK (latency_ms >= 0);
  END IF;
END$$;
