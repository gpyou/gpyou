-- 0029_org_sso_configs.sql — SSO configuration per organization

CREATE TABLE IF NOT EXISTS org_sso_configs (
  org_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  issuer text NOT NULL,
  client_id text NOT NULL,
  client_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
