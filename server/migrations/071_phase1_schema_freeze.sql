-- Phase 1: schema freeze — columns/tables the app expects that were previously
-- ensured via runtime ALTER/CREATE in request handlers. All statements are
-- idempotent (IF NOT EXISTS). Prefer this file + npm run migrate; do not ALTER
-- from route handlers.

-- schema_migrations is created by server/scripts/migrate.js

-- Account exit / block (formerly ensureBlockedColumn)
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_reason TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_day_in_office DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS resigned_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS terminated_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS exit_remarks TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_status_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_status_check
      CHECK (
        LOWER(TRIM(COALESCE(status::text, ''))) IN (
          'active', 'inactive', 'pending', 'resigned', 'terminated', ''
        )
      );
  END IF;
END $$;

-- Salary / employment / staff kind
ALTER TABLE users ADD COLUMN IF NOT EXISTS salary NUMERIC;
ALTER TABLE users ADD COLUMN IF NOT EXISTS employment_type TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_kind TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_1_kind TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_1_label TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_1_text TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_1_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_2_kind TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_2_label TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_2_text TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_extra_2_url TEXT;

-- Profile / photo alerts
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_alert_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_alert_fields TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_alert_sent_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_alert_sent_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_alert_seen_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_alert_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_alert_locked_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_alert_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_incomplete_locked_at TIMESTAMPTZ;

-- Attendance review email stamp
ALTER TABLE users ADD COLUMN IF NOT EXISTS attendance_review_email_at TIMESTAMPTZ;

-- Face check
ALTER TABLE users ADD COLUMN IF NOT EXISTS face_check_capture BOOLEAN NOT NULL DEFAULT false;

-- Flexible hours / work days / attendance flags (may already exist from earlier migrations)
ALTER TABLE users ADD COLUMN IF NOT EXISTS flexible_hours BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_start_hour INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_end_hour INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS attendance_enabled BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS remote_check_count INTEGER;

-- T-Pin / TL view PIN OTP columns
ALTER TABLE users ADD COLUMN IF NOT EXISTS t_pin_otp_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS t_pin_otp_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS t_pin_change_until TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tl_view_pin_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tl_view_pin_otp_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tl_view_pin_otp_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tl_view_pin_change_until TIMESTAMPTZ;

-- Sensitive PII columns the app reads/writes (must exist; never ALTER at request time)
ALTER TABLE users ADD COLUMN IF NOT EXISTS cnic_number TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_title TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS iban TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_number TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS contact_number TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;

-- Export logs (attendance + employee exports)
CREATE TABLE IF NOT EXISTS employee_export_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT,
  actor_name TEXT,
  actor_username TEXT,
  actor_employee_id TEXT,
  format TEXT NOT NULL,
  data_limit TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS employee_export_logs_created_at_idx
  ON employee_export_logs (created_at DESC);

-- Push endpoint uniqueness (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'push_subscriptions_endpoint_unique'
  ) THEN
    ALTER TABLE push_subscriptions
      ADD CONSTRAINT push_subscriptions_endpoint_unique UNIQUE (endpoint);
  END IF;
EXCEPTION
  WHEN undefined_table THEN
    NULL; -- push_subscriptions created in earlier migration
END $$;
