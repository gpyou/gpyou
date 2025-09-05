-- 0025_totp_secrets.sql — TOTP secrets for MFA

CREATE TABLE IF NOT EXISTS totp_secrets (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);
