-- 0034_org_sso_domains.sql — Allowed email domains for SSO
CREATE TABLE IF NOT EXISTS org_sso_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  domain text NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_sso_domains_org_id ON org_sso_domains(org_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_sso_domains_unique ON org_sso_domains(org_id, domain);
