-- Server-side auth sessions (Phase 2). JWT jti maps to sessions.id.
CREATE TABLE IF NOT EXISTS auth_sessions (
  id            UUID PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at    TIMESTAMPTZ NOT NULL,
  revoked_at    TIMESTAMPTZ,
  user_agent    TEXT,
  ip            TEXT
);

CREATE INDEX IF NOT EXISTS auth_sessions_user_id_idx
  ON auth_sessions (user_id);

CREATE INDEX IF NOT EXISTS auth_sessions_expires_at_idx
  ON auth_sessions (expires_at)
  WHERE revoked_at IS NULL;

-- Directory list filters / sort helpers (pagination Phase 2.3)
CREATE INDEX IF NOT EXISTS users_directory_active_name_idx
  ON users (LOWER(COALESCE(name, '')), id)
  WHERE is_active IS TRUE;

CREATE INDEX IF NOT EXISTS users_directory_department_idx
  ON users (LOWER(COALESCE(TRIM(department), '')), id)
  WHERE is_active IS TRUE;

CREATE INDEX IF NOT EXISTS users_directory_branch_idx
  ON users (COALESCE(TRIM(branch), ''), id)
  WHERE is_active IS TRUE;

CREATE INDEX IF NOT EXISTS users_directory_status_idx
  ON users (LOWER(COALESCE(TRIM(status), '')), id)
  WHERE is_active IS TRUE;

CREATE INDEX IF NOT EXISTS users_cnic_digits_idx
  ON users (regexp_replace(COALESCE(cnic_number, ''), '[^0-9]', '', 'g'))
  WHERE cnic_number IS NOT NULL AND TRIM(cnic_number) <> '';
