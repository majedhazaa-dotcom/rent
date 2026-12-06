-- Accounting v2 Enhancements (Cancellation/Reversal & Monthly Closing Details/Reopen)

ALTER TABLE acc_revenues ADD COLUMN IF NOT EXISTS is_cancelled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE acc_revenues ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE acc_revenues ADD COLUMN IF NOT EXISTS cancelled_by BIGINT;
ALTER TABLE acc_revenues ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE acc_expenses ADD COLUMN IF NOT EXISTS is_cancelled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE acc_expenses ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE acc_expenses ADD COLUMN IF NOT EXISTS cancelled_by BIGINT;
ALTER TABLE acc_expenses ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE acc_vouchers ADD COLUMN IF NOT EXISTS is_cancelled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE acc_vouchers ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE acc_vouchers ADD COLUMN IF NOT EXISTS cancelled_by BIGINT;
ALTER TABLE acc_vouchers ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE acc_monthly_closings ADD COLUMN IF NOT EXISTS is_closed BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE acc_monthly_closings ADD COLUMN IF NOT EXISTS details_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE acc_monthly_closings ADD COLUMN IF NOT EXISTS reopened_by BIGINT;
ALTER TABLE acc_monthly_closings ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ;
