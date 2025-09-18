-- 0053_emissions_config.sql — emissions policy config (singleton row)

CREATE TABLE IF NOT EXISTS emissions_config (
  singleton boolean PRIMARY KEY DEFAULT true,
  prov_pool_gpy numeric(24,8),
  prov_halflife_weeks double precision,
  prov_genesis_epoch bigint,
  prov_h0 double precision,
  prov_heart_halflife_weeks double precision,
  prov_beta double precision,
  prov_theta double precision,
  prov_vram_baseline_gb double precision,
  updated_at timestamptz NOT NULL DEFAULT now()
);

