-- 0033_users_is_admin.sql — add is_admin flag to users
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
