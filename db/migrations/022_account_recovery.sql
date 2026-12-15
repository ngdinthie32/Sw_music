-- db/migrations/022_account_recovery.sql
-- Account email verification column, one-time SHA-256 recovery codes, and SHA-256 password reset tokens.

ALTER TABLE app.account_users
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

CREATE TABLE IF NOT EXISTS app.account_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.account_users(id) ON DELETE CASCADE,
  code_hash text NOT NULL CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);

CREATE INDEX IF NOT EXISTS account_recovery_codes_user_unused
  ON app.account_recovery_codes (user_id)
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS app.account_password_resets (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid NOT NULL REFERENCES app.account_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS account_password_resets_user
  ON app.account_password_resets (user_id);

CREATE INDEX IF NOT EXISTS account_password_resets_expiry
  ON app.account_password_resets (expires_at);

ALTER TABLE app.account_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.account_password_resets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app.account_recovery_codes, app.account_password_resets FROM PUBLIC;
