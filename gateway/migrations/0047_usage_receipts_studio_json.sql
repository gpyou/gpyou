-- 0047_usage_receipts_studio_json.sql — attach Studio metadata to receipts (e.g., moderation)

ALTER TABLE usage_receipts
  ADD COLUMN IF NOT EXISTS studio_json jsonb;

