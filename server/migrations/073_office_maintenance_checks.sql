-- Office maintenance: enrolled employees + cleanliness checks with photos.
-- Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS office_maintenance_assignees (
  user_id          INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  check_frequency  TEXT NOT NULL DEFAULT 'daily'
                   CHECK (check_frequency IN ('daily', 'weekly')),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS office_maintenance_assignees_active_idx
  ON office_maintenance_assignees (is_active, check_frequency);

CREATE TABLE IF NOT EXISTS office_maintenance_checks (
  id                 BIGSERIAL PRIMARY KEY,
  assignee_user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checked_by         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  checked_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_day          DATE NOT NULL,
  notes              TEXT,
  photo_path         TEXT NOT NULL,
  photo_mime         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT office_maintenance_checks_day_unique
    UNIQUE (assignee_user_id, check_day)
);

CREATE INDEX IF NOT EXISTS office_maintenance_checks_assignee_day_idx
  ON office_maintenance_checks (assignee_user_id, check_day DESC, id DESC);

COMMIT;
