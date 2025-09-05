-- Make idempotent for repeated runs in simnet
ALTER TABLE passkeys ADD COLUMN IF NOT EXISTS sign_counter bigint NOT NULL DEFAULT 0;
