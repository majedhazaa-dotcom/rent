-- Accounting Module Migration

CREATE TABLE IF NOT EXISTS acc_categories (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'revenue')),
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(kind, name)
);

CREATE TABLE IF NOT EXISTS acc_accounts (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank')),
  bank_name TEXT NOT NULL DEFAULT '',
  account_number TEXT NOT NULL DEFAULT '',
  opening_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  current_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  actual_balance DOUBLE PRECISION,
  last_reconciled_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_account_transfers (
  id BIGSERIAL PRIMARY KEY,
  from_account_id BIGINT NOT NULL,
  to_account_id BIGINT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  transfer_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_deals (
  id BIGSERIAL PRIMARY KEY,
  deal_code TEXT NOT NULL UNIQUE,
  property_id BIGINT,
  property_code TEXT NOT NULL DEFAULT '',
  is_external_deal BOOLEAN NOT NULL DEFAULT false,
  property_type TEXT NOT NULL DEFAULT '',
  operation_type TEXT NOT NULL DEFAULT 'sale',
  area TEXT NOT NULL DEFAULT '',
  property_summary TEXT NOT NULL DEFAULT '',
  deal_date TEXT NOT NULL,
  deal_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  commission_mode TEXT NOT NULL DEFAULT 'percent',
  commission_rate DOUBLE PRECISION NOT NULL DEFAULT 1,
  total_commission DOUBLE PRECISION NOT NULL DEFAULT 0,
  villa_share_mode TEXT NOT NULL DEFAULT 'percent',
  villa_share_value DOUBLE PRECISION NOT NULL DEFAULT 100,
  villa_share_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  parties_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  collected_by TEXT NOT NULL DEFAULT 'villa',
  received_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  remaining_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'confirmed',
  notes TEXT NOT NULL DEFAULT '',
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_revenues (
  id BIGSERIAL PRIMARY KEY,
  rev_code TEXT NOT NULL UNIQUE,
  category_id BIGINT,
  category_name TEXT NOT NULL,
  deal_id BIGINT,
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  received_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  remaining_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'partial', 'due')),
  rev_date TEXT NOT NULL,
  payer_name TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'تحويل بنكي',
  account_id BIGINT,
  notes TEXT NOT NULL DEFAULT '',
  created_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_expenses (
  id BIGSERIAL PRIMARY KEY,
  exp_code TEXT NOT NULL UNIQUE,
  category_id BIGINT,
  category_name TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  remaining_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'due', 'partial')),
  exp_date TEXT NOT NULL,
  beneficiary_name TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'نقدي',
  account_id BIGINT,
  is_recurring BOOLEAN NOT NULL DEFAULT false,
  recurring_day INTEGER,
  next_due_date TEXT,
  attachment_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by BIGINT,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_receivables (
  id BIGSERIAL PRIMARY KEY,
  rec_code TEXT NOT NULL UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('receivable', 'payable')),
  party_type TEXT NOT NULL,
  party_id BIGINT,
  party_name TEXT NOT NULL,
  deal_id BIGINT,
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  remaining_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'settled')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_vouchers (
  id BIGSERIAL PRIMARY KEY,
  voucher_code TEXT NOT NULL UNIQUE,
  voucher_type TEXT NOT NULL CHECK (voucher_type IN ('receipt', 'payment')),
  voucher_date TEXT NOT NULL,
  party_name TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  amount_words TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  category_name TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'نقدي',
  account_id BIGINT NOT NULL,
  deal_id BIGINT,
  receivable_id BIGINT,
  revenue_id BIGINT,
  expense_id BIGINT,
  notes TEXT NOT NULL DEFAULT '',
  issuer_name TEXT NOT NULL DEFAULT '',
  created_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_employees (
  id BIGSERIAL PRIMARY KEY,
  emp_code TEXT NOT NULL UNIQUE,
  staff_id BIGINT,
  full_name TEXT NOT NULL,
  job_title TEXT NOT NULL DEFAULT '',
  hire_date TEXT NOT NULL DEFAULT '',
  base_salary DOUBLE PRECISION NOT NULL DEFAULT 0,
  allowances DOUBLE PRECISION NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'تحويل بنكي',
  employment_status TEXT NOT NULL DEFAULT 'active',
  salary_eligibility TEXT NOT NULL DEFAULT 'eligible',
  stop_from TEXT,
  stop_to TEXT,
  notes TEXT NOT NULL DEFAULT '',
  salary_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acc_payroll_runs (
  id BIGSERIAL PRIMARY KEY,
  month_key TEXT NOT NULL,
  employee_id BIGINT NOT NULL,
  employee_name TEXT NOT NULL,
  base_salary DOUBLE PRECISION NOT NULL DEFAULT 0,
  allowances DOUBLE PRECISION NOT NULL DEFAULT 0,
  bonuses DOUBLE PRECISION NOT NULL DEFAULT 0,
  deductions DOUBLE PRECISION NOT NULL DEFAULT 0,
  net_due DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  remaining_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  paid_date TEXT,
  payment_method TEXT NOT NULL DEFAULT 'تحويل بنكي',
  account_id BIGINT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(month_key, employee_id)
);

CREATE TABLE IF NOT EXISTS acc_monthly_closings (
  id BIGSERIAL PRIMARY KEY,
  month_key TEXT NOT NULL UNIQUE,
  total_revenues DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_expenses DOUBLE PRECISION NOT NULL DEFAULT 0,
  net_profit DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_balances DOUBLE PRECISION NOT NULL DEFAULT 0,
  closed_by BIGINT,
  closed_by_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  closed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role, authenticated, anon;
