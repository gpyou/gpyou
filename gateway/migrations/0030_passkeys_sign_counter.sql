-- 0030_passkeys_sign_counter.sql - add sign_counter to passkeys
ALTER TABLE passkeys ADD COLUMN sign_counter bigint NOT NULL DEFAULT 0;
