-- 0031_org_sso_domain_scim.sql — add domain and SCIM config to org_sso_configs
-- Make idempotent for repeated runs in simnet
ALTER TABLE org_sso_configs ADD COLUMN IF NOT EXISTS domain text;
ALTER TABLE org_sso_configs ADD COLUMN IF NOT EXISTS scim_url text;
ALTER TABLE org_sso_configs ADD COLUMN IF NOT EXISTS scim_secret text;
