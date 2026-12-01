-- Office maintenance places/items — each with its own daily/weekly check cadence.
-- Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS office_maintenance_places (
  id               BIGSERIAL PRIMARY KEY,
  name             TEXT NOT NULL,
  check_frequency  TEXT NOT NULL DEFAULT 'daily'
                   CHECK (check_frequency IN ('daily', 'weekly')),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS office_maintenance_places_active_name_idx
  ON office_maintenance_places (is_active, LOWER(name));

CREATE TABLE IF NOT EXISTS office_maintenance_place_checks (
  id           BIGSERIAL PRIMARY KEY,
  place_id     BIGINT NOT NULL REFERENCES office_maintenance_places(id) ON DELETE CASCADE,
  checked_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  checked_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_day    DATE NOT NULL,
  notes        TEXT,
  photo_path   TEXT NOT NULL,
  photo_mime   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT office_maintenance_place_checks_day_unique
    UNIQUE (place_id, check_day)
);

CREATE INDEX IF NOT EXISTS office_maintenance_place_checks_place_day_idx
  ON office_maintenance_place_checks (place_id, check_day DESC, id DESC);

COMMIT;
