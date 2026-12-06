-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسم «سجل العمليات»
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- يحافظ على جميع السجلات الحالية ويمنع تعديل محتوى سجل العمليات.
-- ============================================================================

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id BIGINT,
  details TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS user_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS user_type TEXT DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS section TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS entity_code TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS entity_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS old_value TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS new_value TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS log_uid TEXT;

UPDATE audit_logs
SET log_uid = 'legacy_' || id::TEXT
WHERE log_uid IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_log_uid_key'
  ) THEN
    CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id BIGINT,
  details TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_log_uid_key UNIQUE (log_uid);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_section ON audit_logs(section, action);

-- منع تعديل محتويات سجل العمليات على مستوى قاعدة البيانات
CREATE OR REPLACE FUNCTION prevent_audit_log_update()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'غير مسموح بتعديل محتويات سجل العمليات';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_update();
