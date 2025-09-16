-- 0044_credits_ledger.sql — durable credits ledger (accounts + transactions)

-- Credit accounts per user with running integer balance (credits)
CREATE TABLE IF NOT EXISTS credit_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  balance_credits bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Transaction journal with idempotency for external events
CREATE TABLE IF NOT EXISTS credit_tx (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES credit_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('purchase','grant','debit_studio','refund','adjustment')),
  amount bigint NOT NULL,
  balance_after bigint NOT NULL,
  ref text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Idempotent inserts by external event key when provided
CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_tx_idem
  ON credit_tx(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Studio jobs can carry an associated reservation debit transaction
ALTER TABLE studio_jobs
  ADD COLUMN IF NOT EXISTS reservation_tx_id uuid;

