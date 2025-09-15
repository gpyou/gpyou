-- 0043_llM queue upgrade: richer job + lease lifecycle, idempotency, indexes

-- Extend job status enum: rename QUEUED->PENDING, add EXPIRED
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'llm_job_status') THEN
    -- PG10+: rename value if present
    IF EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'llm_job_status' AND e.enumlabel = 'QUEUED'
    ) THEN
      ALTER TYPE llm_job_status RENAME VALUE 'QUEUED' TO 'PENDING';
    END IF;
    -- Add EXPIRED if missing
    IF NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'llm_job_status' AND e.enumlabel = 'EXPIRED'
    ) THEN
      ALTER TYPE llm_job_status ADD VALUE 'EXPIRED';
    END IF;
    -- Ensure CANCELED exists
    IF NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'llm_job_status' AND e.enumlabel = 'CANCELED'
    ) THEN
      ALTER TYPE llm_job_status ADD VALUE 'CANCELED';
    END IF;
  END IF;
END$$;

-- Extend lease status enum: add WINNER, EXPIRED
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'llm_lease_status') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'llm_lease_status' AND e.enumlabel = 'WINNER'
    ) THEN
      ALTER TYPE llm_lease_status ADD VALUE 'WINNER';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'llm_lease_status' AND e.enumlabel = 'EXPIRED'
    ) THEN
      ALTER TYPE llm_lease_status ADD VALUE 'EXPIRED';
    END IF;
  END IF;
END$$;

-- llm_jobs: add columns for queueing, idempotency, accounting and traceability
ALTER TABLE llm_jobs
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS params jsonb,
  ADD COLUMN IF NOT EXISTS priority smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS dequeued_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS prompt_tokens int,
  ADD COLUMN IF NOT EXISTS completion_tokens int,
  ADD COLUMN IF NOT EXISTS output_tokens int,
  ADD COLUMN IF NOT EXISTS cost_credits bigint,
  ADD COLUMN IF NOT EXISTS trace_id uuid,
  ADD COLUMN IF NOT EXISTS client_request_id text,
  ADD COLUMN IF NOT EXISTS ip_hash bytea,
  ADD COLUMN IF NOT EXISTS error_code text,
  ADD COLUMN IF NOT EXISTS error_detail text;

-- Back-compat: map old ended_at into new completed_at when missing
UPDATE llm_jobs SET completed_at = ended_at WHERE completed_at IS NULL AND ended_at IS NOT NULL;

-- Ensure default status uses PENDING going forward
ALTER TABLE llm_jobs ALTER COLUMN status SET DEFAULT 'PENDING';

-- Indexes for queue + idempotency + admin queries
CREATE INDEX IF NOT EXISTS idx_llm_jobs_status_sched ON llm_jobs(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_llm_jobs_created_desc ON llm_jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_llm_jobs_trace_id ON llm_jobs(trace_id);

-- Partial unique index for idempotency across active/completed jobs
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_llm_jobs_idem_active'
  ) THEN
    EXECUTE 'CREATE UNIQUE INDEX uq_llm_jobs_idem_active ON llm_jobs(idempotency_key) WHERE status IN (''COMPLETED'',''RUNNING'',''ASSIGNED'')';
  END IF;
END$$;

-- llm_leases: add winner flag, timing and perf/accounting columns
ALTER TABLE llm_leases
  ADD COLUMN IF NOT EXISTS relay_id text,
  ADD COLUMN IF NOT EXISTS acked_at timestamptz,
  ADD COLUMN IF NOT EXISTS winner_at timestamptz,
  ADD COLUMN IF NOT EXISTS ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS latency_ms int,
  ADD COLUMN IF NOT EXISTS throughput_tok_s real,
  ADD COLUMN IF NOT EXISTS input_tokens int,
  ADD COLUMN IF NOT EXISTS output_tokens int,
  ADD COLUMN IF NOT EXISTS cost_credits bigint,
  ADD COLUMN IF NOT EXISTS error_code text,
  ADD COLUMN IF NOT EXISTS error_detail text,
  ADD COLUMN IF NOT EXISTS is_winner boolean NOT NULL DEFAULT false;

-- Unique winner per job (partial)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_llm_leases_winner_per_job'
  ) THEN
    EXECUTE 'CREATE UNIQUE INDEX uq_llm_leases_winner_per_job ON llm_leases(job_id) WHERE is_winner = true';
  END IF;
END$$;

