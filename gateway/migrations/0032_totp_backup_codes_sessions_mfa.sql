-- 0032_totp_backup_codes_sessions_mfa.sql — add backup codes and session MFA

ALTER TABLE totp_secrets
  ADD COLUMN IF NOT EXISTS backup_codes text[];

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS mfa_verified_at timestamptz;
