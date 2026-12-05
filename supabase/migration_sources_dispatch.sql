-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسم «المصادر العقارية» ونظام الإرسال الموحد
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- يحافظ على جميع البيانات الحالية ولا يحذف أي جداول أو سجلات.
-- ============================================================================

CREATE TABLE IF NOT EXISTS source_groups (
  id BIGSERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO source_groups (name, sort_order, is_active) VALUES
  ('A', 1, TRUE),
  ('B', 2, TRUE),
  ('C', 3, TRUE),
  ('D', 4, TRUE)
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS source_job_titles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO source_job_titles (name, sort_order, is_active) VALUES
  ('مدير', 1, TRUE),
  ('مسؤول', 2, TRUE),
  ('موظف', 3, TRUE)
ON CONFLICT (name) DO NOTHING;

ALTER TABLE cooperating_offices
  ADD COLUMN IF NOT EXISTS address TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS landline_phone TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS group_id BIGINT REFERENCES source_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS staff_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE our_staff
  ADD COLUMN IF NOT EXISTS group_id BIGINT REFERENCES source_groups(id) ON DELETE SET NULL;

ALTER TABLE external_brokers
  ADD COLUMN IF NOT EXISTS group_id BIGINT REFERENCES source_groups(id) ON DELETE SET NULL;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS assigned_staff_id BIGINT REFERENCES our_staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS coop_person_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS coop_person_phone TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS dispatch_logs (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('property', 'client_request')),
  entity_id BIGINT NOT NULL,
  entity_code TEXT DEFAULT '',
  recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  groups_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  message_text TEXT NOT NULL DEFAULT '',
  media_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  status TEXT NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'confirmed', 'cancelled')),
  sent_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_dispatch_logs_entity
  ON dispatch_logs(entity_type, entity_id);
