-- Dedup Office Maintenance morning reminders (push + email).
-- Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS office_maintenance_reminder_log (
  id           BIGSERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remind_day   DATE NOT NULL,
  kind         TEXT NOT NULL
               CHECK (kind IN ('daily', 'weekly')),
  place_count  INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT office_maintenance_reminder_log_unique
    UNIQUE (user_id, remind_day, kind)
);

CREATE INDEX IF NOT EXISTS office_maintenance_reminder_log_day_idx
  ON office_maintenance_reminder_log (remind_day DESC, kind);

COMMIT;
