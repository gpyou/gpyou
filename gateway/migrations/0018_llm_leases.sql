-- 0018_llm_leases.sql — optional leases for LLM job assignments

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'llm_lease_status') THEN
    CREATE TYPE llm_lease_status AS ENUM ('ASSIGNED','RUNNING','COMPLETED','FAILED','CANCELED');
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS llm_leases (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES llm_jobs(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  status llm_lease_status NOT NULL DEFAULT 'ASSIGNED',
  leased_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_llm_leases_job ON llm_leases(job_id);
CREATE INDEX IF NOT EXISTS idx_llm_leases_provider ON llm_leases(provider_id, status);

