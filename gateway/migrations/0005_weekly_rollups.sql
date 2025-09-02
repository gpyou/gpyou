-- 0005_weekly_rollups.sql
-- Weekly rollups for payouts transparency + a weekly Merkle root.

CREATE TABLE IF NOT EXISTS weekly_project_summaries (
  week_start   date NOT NULL,           -- Monday (or chosen) in UTC week
  project_id   uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  wu_sum       numeric(18,8) NOT NULL DEFAULT 0,
  price_usd_sum numeric(18,8) NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (week_start, project_id)
);

CREATE TABLE IF NOT EXISTS weekly_roots (
  week_start   date PRIMARY KEY,
  merkle_root  bytea NOT NULL,          -- sha256 over sorted leaves
  created_at   timestamptz NOT NULL DEFAULT now()
);
