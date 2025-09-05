-- 0031_org_sso_domain_scim.sql — add domain and SCIM config to org_sso_configs
ALTER TABLE org_sso_configs ADD COLUMN domain text;
ALTER TABLE org_sso_configs ADD COLUMN scim_url text;
ALTER TABLE org_sso_configs ADD COLUMN scim_secret text;
