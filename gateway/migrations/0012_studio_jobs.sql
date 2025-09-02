-- 0012_studio_jobs.sql — basic Studio job lifecycle storage

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'studio_job_status') THEN
    CREATE TYPE studio_job_status AS ENUM (
      'PENDING', 'ASSIGNED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELED'
    );
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS studio_jobs (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  api_key_id uuid REFERENCES api_keys(id) ON DELETE SET NULL,

  kind text NOT NULL,              -- e.g. 'image.generate', 'image.upscale', 'video.generate'
  model text NOT NULL,
  spec jsonb NOT NULL,             -- original job spec
  status studio_job_status NOT NULL DEFAULT 'PENDING',

  wu_est numeric(18,6),
  wu_final numeric(18,6),
  price_usd numeric(18,6),

  created_at timestamptz NOT NULL DEFAULT now(),
  queued_at   timestamptz,
  started_at  timestamptz,
  ended_at    timestamptz,

  error text
);

CREATE INDEX IF NOT EXISTS idx_studio_jobs_project ON studio_jobs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_studio_jobs_status  ON studio_jobs(status, created_at DESC);
