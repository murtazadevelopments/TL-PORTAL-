-- Scope each place/item to one assigned Office Maintenance person.
-- Safe to re-run.

BEGIN;

ALTER TABLE office_maintenance_places
  ADD COLUMN IF NOT EXISTS owner_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;

-- Attach any existing unscoped places to the creator when possible.
UPDATE office_maintenance_places
SET owner_user_id = created_by
WHERE owner_user_id IS NULL
  AND created_by IS NOT NULL;

-- Drop leftovers that still have no owner (cannot show on a person dashboard).
DELETE FROM office_maintenance_places
WHERE owner_user_id IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'office_maintenance_places_owner_user_id_fkey'
  ) THEN
    NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS office_maintenance_places_owner_active_idx
  ON office_maintenance_places (owner_user_id, is_active, LOWER(name));

COMMIT;
