-- 0050_studio_assets_watermarked.sql — mark watermarked assets

ALTER TABLE studio_assets
  ADD COLUMN IF NOT EXISTS watermarked boolean NOT NULL DEFAULT false;

