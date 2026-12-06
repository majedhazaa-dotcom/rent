-- Accounting v3: Receipt reasons category + payroll split payment columns

ALTER TABLE acc_categories DROP CONSTRAINT IF EXISTS acc_categories_kind_check;
ALTER TABLE acc_categories ADD CONSTRAINT acc_categories_kind_check CHECK (kind IN ('expense', 'revenue', 'receipt_reason'));

INSERT INTO acc_categories (kind, name, is_active, is_system, sort_order) VALUES
  ('receipt_reason', 'عمولة عقارية', true, true, 1),
  ('receipt_reason', 'إيرادات أخرى', true, true, 2),
  ('receipt_reason', 'مصروفات مستردة', true, true, 3),
  ('receipt_reason', 'تسوية مستحقات مالية', true, true, 4),
  ('receipt_reason', 'أسباب أخرى', true, true, 5)
ON CONFLICT (kind, name) DO NOTHING;

ALTER TABLE acc_payroll_runs ADD COLUMN IF NOT EXISTS bank_paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE acc_payroll_runs ADD COLUMN IF NOT EXISTS cash_paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE acc_payroll_runs ADD COLUMN IF NOT EXISTS bank_account_id BIGINT;
ALTER TABLE acc_payroll_runs ADD COLUMN IF NOT EXISTS cash_account_id BIGINT;
