-- 0017_llm_jobs.sql — LLM job lifecycle storage

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'llm_job_status') THEN
    CREATE TYPE llm_job_status AS ENUM (
      'QUEUED','ASSIGNED','RUNNING','COMPLETED','FAILED','CANCELED'
    );
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS llm_jobs (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  api_key_id uuid REFERENCES api_keys(id) ON DELETE SET NULL,
  model text NOT NULL,
  spec jsonb NOT NULL,
  status llm_job_status NOT NULL DEFAULT 'QUEUED',
  created_at timestamptz NOT NULL DEFAULT now(),
  queued_at   timestamptz,
  started_at  timestamptz,
  ended_at    timestamptz,
  error text
);

CREATE INDEX IF NOT EXISTS idx_llm_jobs_project ON llm_jobs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_llm_jobs_status  ON llm_jobs(status, created_at DESC);

