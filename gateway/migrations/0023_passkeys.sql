-- 0023_passkeys.sql — WebAuthn passkeys

CREATE TABLE IF NOT EXISTS passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text NOT NULL,
  public_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_passkeys_credential ON passkeys(credential_id);
CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys(user_id);
