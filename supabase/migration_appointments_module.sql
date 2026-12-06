-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسم «المواعيد والتذكيرات»
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- ============================================================================

ALTER TABLE our_staff
  ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#142840';

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'appointments'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%appointment_type%' OR pg_get_constraintdef(oid) ILIKE '%status%')
  LOOP
    EXECUTE format('ALTER TABLE appointments DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE appointments
  ALTER COLUMN employee_id DROP NOT NULL;

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS appointment_kind TEXT NOT NULL DEFAULT 'meeting',
  ADD COLUMN IF NOT EXISTS staff_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS start_at TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS end_at TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_all_day BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS person_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS person_phone TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS location TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS request_id BIGINT REFERENCES client_requests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reminder_minutes INTEGER NOT NULL DEFAULT 30;

CREATE INDEX IF NOT EXISTS idx_appointments_dates ON appointments(start_at, end_at, status);
