-- 0026_user_identities.sql — external identity links

CREATE TABLE IF NOT EXISTS user_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_identities_provider ON user_identities(provider, provider_id);
CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);
