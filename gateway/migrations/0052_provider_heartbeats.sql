-- 0052_provider_heartbeats.sql — per-minute provider heartbeats for emissions

CREATE TABLE IF NOT EXISTS provider_heartbeats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  ts timestamptz NOT NULL DEFAULT now(),
  online boolean NOT NULL DEFAULT true,
  readiness_ok boolean NOT NULL DEFAULT true,
  perf_norm double precision,
  vram_gb integer
);

CREATE INDEX IF NOT EXISTS idx_provider_hb_time ON provider_heartbeats(provider_id, ts DESC);

