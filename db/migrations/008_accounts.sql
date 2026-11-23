CREATE TABLE app.account_users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE CHECK (length(email) BETWEEN 3 AND 254 AND email = lower(email)),
    display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
    password_hash text NOT NULL,
    credential_version integer NOT NULL DEFAULT 1 CHECK (credential_version > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.account_sessions (
    token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    user_id uuid NOT NULL REFERENCES app.account_users(id) ON DELETE CASCADE,
    credential_version integer NOT NULL CHECK (credential_version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at)
);

CREATE INDEX account_sessions_user ON app.account_sessions (user_id);
CREATE INDEX account_sessions_expiry ON app.account_sessions (expires_at);

ALTER TABLE app.account_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.account_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app.account_users, app.account_sessions FROM PUBLIC;
