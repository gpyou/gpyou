-- 0048_studio_leases_ext.sql — extend Studio jobs/leases for durable flow (winner + extras)

-- studio_jobs: add reservation_tx_id, output_manifest, completed_at (moderation may already exist)
ALTER TABLE studio_jobs
  ADD COLUMN IF NOT EXISTS reservation_tx_id uuid,
  ADD COLUMN IF NOT EXISTS output_manifest jsonb,
  ADD COLUMN IF NOT EXISTS moderation jsonb,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- studio_leases: add winner marker + error_code
ALTER TABLE studio_leases
  ADD COLUMN IF NOT EXISTS is_winner boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS winner_at timestamptz,
  ADD COLUMN IF NOT EXISTS error_code text;

-- ensure exactly one winner per job (partial unique)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'ux_studio_leases_winner_job'
  ) THEN
    CREATE UNIQUE INDEX ux_studio_leases_winner_job ON studio_leases(job_id) WHERE is_winner = true;
  END IF;
END$$;

