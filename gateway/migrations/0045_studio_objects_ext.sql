-- 0045_studio_objects_ext.sql — align studio_assets for object storage (signed URLs + retention)

-- Add new columns if missing
ALTER TABLE studio_assets
  ADD COLUMN IF NOT EXISTS bucket text,
  ADD COLUMN IF NOT EXISTS object_key text,
  ADD COLUMN IF NOT EXISTS content_type text,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- Relax legacy columns to be optional for object-backed workflow
DO $$
BEGIN
  -- provider_id nullable
  BEGIN
    ALTER TABLE studio_assets ALTER COLUMN provider_id DROP NOT NULL;
  EXCEPTION WHEN others THEN
    -- ignore if column doesn't exist
    NULL;
  END;

  -- url nullable
  BEGIN
    ALTER TABLE studio_assets ALTER COLUMN url DROP NOT NULL;
  EXCEPTION WHEN others THEN
    NULL;
  END;
END$$;

-- Ensure created_at exists
ALTER TABLE studio_assets
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

