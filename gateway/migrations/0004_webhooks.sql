-- 0004_webhooks.sql
-- Project-level webhook configuration + per-receipt delivery attempts.

-- Project webhook settings (HMAC secret may reuse a global if NULL)
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS webhook_url    text,
  ADD COLUMN IF NOT EXISTS webhook_secret text;

-- Delivery attempts per receipt
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id       uuid NOT NULL REFERENCES usage_receipts(id) ON DELETE CASCADE,
  attempt          integer NOT NULL DEFAULT 0,
  status           text    NOT NULL,  -- 'pending' | 'ok' | 'error'
  http_code        integer,
  response_body    text,              -- truncated by app logic
  last_error       text,
  next_attempt_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
