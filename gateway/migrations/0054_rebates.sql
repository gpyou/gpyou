-- 0051_rebates.sql — customer usage rebates ledger

CREATE TABLE IF NOT EXISTS rebate_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rebate_tx (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES rebate_accounts(id) ON DELETE CASCADE,
  epoch bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('grant','clawback')),
  amount_gpy numeric(24,8) NOT NULL,
  usd_reference numeric(18,8),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Stable listing
CREATE INDEX IF NOT EXISTS idx_rebate_tx_account_created ON rebate_tx(account_id, created_at DESC, id DESC);

-- Idempotency by (account_id, epoch, kind)
CREATE UNIQUE INDEX IF NOT EXISTS uq_rebate_tx_epoch_kind ON rebate_tx(account_id, epoch, kind);

-- Optional per-epoch summary for UI and auditing
CREATE TABLE IF NOT EXISTS rebate_epoch_summaries (
  epoch bigint PRIMARY KEY,
  rebate_pool_emitted_gpy numeric(24,8) NOT NULL,
  usd_spend_usd numeric(18,8) NOT NULL,
  r_cap_gpy_per_usd numeric(18,8) NOT NULL,
  r_effective_gpy_per_usd numeric(18,8) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

