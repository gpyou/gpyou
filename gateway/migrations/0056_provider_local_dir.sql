-- 0055_provider_local_dir.sql — per-provider local model directory

ALTER TABLE providers
  ADD COLUMN IF NOT EXISTS local_llm_dir text;

