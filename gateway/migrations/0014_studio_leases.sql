-- 0014_studio_leases.sql — assignments/leases from providers to jobs

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'studio_lease_status') THEN
    CREATE TYPE studio_lease_status AS ENUM ('ASSIGNED','RUNNING','COMPLETED','FAILED','CANCELED');
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS studio_leases (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES studio_jobs(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  status studio_lease_status NOT NULL DEFAULT 'ASSIGNED',
  leased_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  completed_at timestamptz,
  last_progress timestamptz,
  progress_note text
);

CREATE INDEX IF NOT EXISTS idx_studio_leases_job ON studio_leases(job_id);
CREATE INDEX IF NOT EXISTS idx_studio_leases_provider ON studio_leases(provider_id, status);
