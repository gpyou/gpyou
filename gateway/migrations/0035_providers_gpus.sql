-- 0035_providers_gpus.sql — add gpus column to providers
ALTER TABLE providers ADD COLUMN IF NOT EXISTS gpus jsonb;
