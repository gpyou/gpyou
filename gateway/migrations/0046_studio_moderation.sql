-- 0046_studio_moderation.sql — store moderation decision JSON

ALTER TABLE studio_jobs
  ADD COLUMN IF NOT EXISTS moderation jsonb;

