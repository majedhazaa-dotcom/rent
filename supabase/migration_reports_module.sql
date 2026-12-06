-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسم «التقارير والإحصائيات»
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- يحافظ على جميع البيانات والصلاحيات الحالية ولا يحذف أي سجلات.
-- ============================================================================

CREATE TABLE IF NOT EXISTS saved_reports (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  report_type TEXT NOT NULL DEFAULT 'custom',
  filters_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  columns_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort_by TEXT DEFAULT 'created_at',
  sort_dir TEXT NOT NULL DEFAULT 'desc',
  created_by BIGINT REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saved_reports_user ON saved_reports(created_by);
