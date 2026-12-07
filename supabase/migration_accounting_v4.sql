-- تحديثات غير هدامة لجدول الحسابات (الإصدار الرابع) مع المحافظة على جميع البيانات الحالية

ALTER TABLE public.acc_categories DROP CONSTRAINT IF EXISTS acc_categories_kind_check;
ALTER TABLE public.acc_categories
  ADD CONSTRAINT acc_categories_kind_check
  CHECK (kind IN ('expense', 'revenue', 'receipt_reason', 'payment_method'));

INSERT INTO public.acc_categories (kind, name, is_active, is_system, sort_order)
VALUES
  ('payment_method', 'نقدي', true, true, 1),
  ('payment_method', 'تحويل بنكي', true, true, 2),
  ('payment_method', 'شيك', true, true, 3),
  ('payment_method', 'كي نت KNET', true, true, 4),
  ('payment_method', 'رابط دفع', true, true, 5)
ON CONFLICT (kind, name) DO NOTHING;

ALTER TABLE public.acc_vouchers
  ADD COLUMN IF NOT EXISTS reference_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_collected BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payroll_run_id BIGINT;

ALTER TABLE public.acc_employees
  ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';

ALTER TABLE public.acc_payroll_runs
  ADD COLUMN IF NOT EXISTS employee_phone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_excluded BOOLEAN NOT NULL DEFAULT false;
