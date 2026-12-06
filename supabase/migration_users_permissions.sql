-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسم «المستخدمين والصلاحيات»
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- يحافظ على جميع البيانات والحسابات الحالية.
-- ============================================================================

CREATE TABLE IF NOT EXISTS internal_job_roles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  permissions_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  data_scope TEXT NOT NULL DEFAULT 'own' CHECK (data_scope IN ('own', 'office')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO internal_job_roles (name, permissions_json, data_scope, is_active, is_system, sort_order) VALUES
  ('مدير عام', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":true,"delete_data":true,"view_sources_phones":true,"matching_access":true,"dispatch_offers":true,"review_external_entries":true,"reports_view":true,"reports_print":true,"reports_export":true,"manage_users_permissions":true,"manage_settings":true,"backup_restore":true,"view_audit_logs":true}'::jsonb, 'office', TRUE, TRUE, 1),
  ('مدير', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":true,"delete_data":false,"view_sources_phones":true,"matching_access":true,"dispatch_offers":true,"review_external_entries":true,"reports_view":true,"reports_print":true,"reports_export":true,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":true}'::jsonb, 'office', TRUE, TRUE, 2),
  ('مسؤول أول', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":true,"matching_access":true,"dispatch_offers":true,"review_external_entries":true,"reports_view":true,"reports_print":true,"reports_export":true,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}'::jsonb, 'office', TRUE, TRUE, 3),
  ('مسؤول', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":false,"matching_access":true,"dispatch_offers":true,"review_external_entries":false,"reports_view":true,"reports_print":true,"reports_export":false,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}'::jsonb, 'own', TRUE, TRUE, 4),
  ('موظف', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":false,"matching_access":true,"dispatch_offers":false,"review_external_entries":false,"reports_view":false,"reports_print":false,"reports_export":false,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}'::jsonb, 'own', TRUE, TRUE, 5),
  ('سكرتير', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":false,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":false,"matching_access":false,"dispatch_offers":false,"review_external_entries":false,"reports_view":false,"reports_print":true,"reports_export":false,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}'::jsonb, 'own', TRUE, TRUE, 6)
ON CONFLICT (name) DO NOTHING;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS user_type TEXT NOT NULL DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS internal_role_id BIGINT REFERENCES internal_job_roles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS custom_permissions_json JSONB,
  ADD COLUMN IF NOT EXISTS data_scope TEXT NOT NULL DEFAULT 'inherit',
  ADD COLUMN IF NOT EXISTS source_kind TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_id BIGINT,
  ADD COLUMN IF NOT EXISTS source_person_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS external_broker_id BIGINT,
  ADD COLUMN IF NOT EXISTS external_permissions_json JSONB NOT NULL DEFAULT '{"add_property":false,"add_request":false}'::jsonb,
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS two_factor_secret TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_primary_admin BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE users
SET is_primary_admin = TRUE,
    internal_role_id = (SELECT id FROM internal_job_roles WHERE name = 'مدير عام' LIMIT 1)
WHERE username = 'admin';
