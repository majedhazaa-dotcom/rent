-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسم «المعاملات الحكومية والتجديدات»
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- ============================================================================

CREATE TABLE IF NOT EXISTS gov_transaction_types (
  id BIGSERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO gov_transaction_types (name, is_active, sort_order) VALUES
  ('الترخيص التجاري', TRUE, 1),
  ('ترخيص الإطفاء', TRUE, 2),
  ('تجديد إقامات الموظفين', TRUE, 3),
  ('أذونات العمل', TRUE, 4),
  ('التراخيص والمعاملات الحكومية الأخرى', TRUE, 5)
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS gov_transactions (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  type_id BIGINT REFERENCES gov_transaction_types(id) ON DELETE SET NULL,
  type_name TEXT DEFAULT '',
  reference_number TEXT DEFAULT '',
  issue_date TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NOT NULL,
  assigned_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  supervisor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reminder_days JSONB NOT NULL DEFAULT '[30,14,7,3,1]'::jsonb,
  yellow_days INTEGER NOT NULL DEFAULT 30,
  red_days INTEGER NOT NULL DEFAULT 7,
  notes TEXT DEFAULT '',
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS gov_renewal_history (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL REFERENCES gov_transactions(id) ON DELETE CASCADE,
  old_issue_date TEXT DEFAULT '',
  old_expiry_date TEXT DEFAULT '',
  new_issue_date TEXT DEFAULT '',
  new_expiry_date TEXT DEFAULT '',
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  renewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  renewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gov_tx_expiry ON gov_transactions(expiry_date);
CREATE INDEX IF NOT EXISTS idx_gov_history_tx ON gov_renewal_history(transaction_id);
