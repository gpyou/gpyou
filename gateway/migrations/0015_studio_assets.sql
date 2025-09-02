-- 0015_studio_assets.sql — result assets metadata

CREATE TABLE IF NOT EXISTS studio_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES studio_jobs(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'unknown',     -- image|video|thumb|...
  url text NOT NULL,                        -- external or signed URL (future)
  bytes bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_studio_assets_job ON studio_assets(job_id);
