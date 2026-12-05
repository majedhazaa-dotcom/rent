-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسمي «طلبات العملاء» و«المطابقة والفرص العقارية»
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- يحافظ على جميع البيانات الحالية ولا يحذف أي جداول أو سجلات.
-- شغّل هذا الملف مرة واحدة في Supabase SQL Editor.
-- ============================================================================

-- 1) تحديث جدول المستخدمين والمكاتب والأنواع والعقارات
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS cooperating_office_id BIGINT REFERENCES cooperating_offices(id) ON DELETE SET NULL;

ALTER TABLE cooperating_offices
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS property_types (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  short_code TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

ALTER TABLE property_types
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS value_key TEXT,
  ADD COLUMN IF NOT EXISTS icon_name TEXT,
  ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS show_group3 BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS show_group4 BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS enable_revenue BOOLEAN NOT NULL DEFAULT FALSE;

-- 2) جداول موظفي فيلا والمسوقين الخارجيين (لربط الطلبات والمطابقة)
CREATE TABLE IF NOT EXISTS our_staff (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  job_title TEXT NOT NULL DEFAULT 'موظف',
  phone TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS external_brokers (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS external_broker_id BIGINT REFERENCES external_brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rent_period TEXT DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS chalet_row TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS complex_type TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS has_private_parking BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS private_parking_count INTEGER,
  ADD COLUMN IF NOT EXISTS floor_number INTEGER,
  ADD COLUMN IF NOT EXISTS rental_status TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS expected_monthly_income NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_roi_percent NUMERIC DEFAULT 0;

-- 3) تحديث جدول client_requests دون حذف أي بيانات
ALTER TABLE client_requests
  ALTER COLUMN client_id DROP NOT NULL;

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'client_requests'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%operation_type%'
        OR pg_get_constraintdef(oid) ILIKE '%status%'
        OR conname IN (
          'client_requests_operation_type_check',
          'client_requests_status_check',
          'client_requests_budget_mode_check',
          'client_requests_approval_status_check',
          'client_requests_source_type_check'
        )
      )
  LOOP
    EXECUTE format('ALTER TABLE client_requests DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE client_requests
  ADD COLUMN IF NOT EXISTS request_code TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS client_name_text TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS client_phone_text TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS client_notes TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS area_blocks JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS all_kuwait BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS budget_mode TEXT NOT NULL DEFAULT 'strict',
  ADD COLUMN IF NOT EXISTS budget_flex_pct NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rent_period TEXT DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS max_area_sqm NUMERIC,
  ADD COLUMN IF NOT EXISTS specs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS internal_notes TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approval_note TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS approved_by BIGINT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'direct_office',
  ADD COLUMN IF NOT EXISTS cooperating_office_id BIGINT REFERENCES cooperating_offices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS coop_person_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS coop_person_phone TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS external_broker_id BIGINT REFERENCES external_brokers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_staff_id BIGINT REFERENCES our_staff(id),
  ADD COLUMN IF NOT EXISTS transfer_to_staff_id BIGINT REFERENCES our_staff(id),
  ADD COLUMN IF NOT EXISTS transfer_requested_by BIGINT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS transfer_reason TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS next_followup_date TEXT,
  ADD COLUMN IF NOT EXISTS last_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fulfilled_property_id BIGINT REFERENCES properties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fulfilled_date TEXT,
  ADD COLUMN IF NOT EXISTS fulfilled_price NUMERIC,
  ADD COLUMN IF NOT EXISTS fulfilled_deal_id BIGINT REFERENCES deals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submit_token TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES users(id);

ALTER TABLE client_requests
  ADD CONSTRAINT client_requests_operation_type_check
    CHECK (operation_type IN ('buy', 'rent', 'sale', 'exchange', 'other')),
  ADD CONSTRAINT client_requests_status_check
    CHECK (status IN ('active', 'negotiating', 'paused', 'fulfilled', 'cancelled', 'matched', 'closed')),
  ADD CONSTRAINT client_requests_budget_mode_check
    CHECK (budget_mode IN ('strict', 'flex', 'open')),
  ADD CONSTRAINT client_requests_approval_status_check
    CHECK (approval_status IN ('approved', 'pending', 'rejected', 'needs_info')),
  ADD CONSTRAINT client_requests_source_type_check
    CHECK (source_type IN ('direct_office', 'cooperating_office', 'external_broker'));

CREATE INDEX IF NOT EXISTS idx_client_requests_status
  ON client_requests(status, approval_status, is_draft);
CREATE INDEX IF NOT EXISTS idx_client_requests_client
  ON client_requests(client_id);

-- 4) تسلسل أرقام الطلبات + سجل العروض المقدمة + سجل المتابعات
CREATE TABLE IF NOT EXISTS client_request_sequence (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  prefix TEXT NOT NULL DEFAULT 'REQ',
  last_number INTEGER NOT NULL DEFAULT 0
);
INSERT INTO client_request_sequence (id, prefix, last_number)
VALUES (1, 'REQ', 0)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS client_request_presented (
  id BIGSERIAL PRIMARY KEY,
  request_id BIGINT NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
  property_id BIGINT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'call', 'meeting', 'viewing', 'other')),
  delivery_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  feedback TEXT CHECK (feedback IS NULL OR feedback IN ('liked', 'disliked', 'wants_viewing')),
  feedback_reason TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  presented_by BIGINT REFERENCES users(id),
  presented_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  feedback_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_crp_request
  ON client_request_presented(request_id, property_id);

CREATE TABLE IF NOT EXISTS client_request_followups (
  id BIGSERIAL PRIMARY KEY,
  request_id BIGINT NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('call', 'whatsapp', 'meeting', 'followup', 'note')),
  summary TEXT NOT NULL,
  result TEXT DEFAULT '',
  delivery_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  next_followup_date TEXT,
  staff_id BIGINT REFERENCES our_staff(id),
  user_id BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crf_request
  ON client_request_followups(request_id);

-- ترقيم الطلبات القديمة غير المسودة التي ليس لها request_code
DO $$
DECLARE
  rec RECORD;
  next_num INTEGER;
  candidate TEXT;
BEGIN
  SELECT COALESCE(last_number, 0) INTO next_num FROM client_request_sequence WHERE id = 1;
  FOR rec IN
    SELECT id FROM client_requests
    WHERE request_code IS NULL AND COALESCE(is_draft, FALSE) = FALSE
    ORDER BY id ASC
  LOOP
    LOOP
      next_num := next_num + 1;
      candidate := 'REQ-' || LPAD(next_num::TEXT, 4, '0');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM client_requests WHERE request_code = candidate);
    END LOOP;
    UPDATE client_requests SET request_code = candidate WHERE id = rec.id;
  END LOOP;
  UPDATE client_request_sequence SET last_number = next_num WHERE id = 1;
END $$;

-- 5) جدول المطابقة والفرص العقارية
CREATE TABLE IF NOT EXISTS match_opportunities (
  id BIGSERIAL PRIMARY KEY,
  request_id BIGINT NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
  property_id BIGINT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  grade TEXT NOT NULL CHECK (grade IN ('exact', 'near', 'partial')),
  area_rank INTEGER NOT NULL DEFAULT 0,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  differences JSONB NOT NULL DEFAULT '[]'::jsonb,
  breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  request_side TEXT NOT NULL DEFAULT 'villa',
  property_side TEXT NOT NULL DEFAULT 'villa',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'following', 'offer_prepared', 'shared', 'excluded')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  follow_note TEXT DEFAULT '',
  shared_note TEXT DEFAULT '',
  exclusion_reason TEXT DEFAULT '',
  action_by BIGINT REFERENCES users(id),
  action_at TIMESTAMPTZ,
  first_matched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(request_id, property_id)
);
CREATE INDEX IF NOT EXISTS idx_match_opps_status
  ON match_opportunities(is_active, status, grade);

-- 6) إعدادات طلبات العملاء والمطابقة (دون استبدال الإعدادات الحالية)
INSERT INTO system_settings (key, value, label, category) VALUES
  ('default_external_request_staff_id', '', 'الموظف المسؤول افتراضياً عن طلبات المكاتب والمسوقين الخارجيين', 'requests'),
  ('request_confirm_days', '30', 'عدد الأيام لطلب تأكيد استمرار طلب العميل', 'requests'),
  ('match_weight_area', '70', 'وزن المنطقة (شرط أساسي) %', 'matching'),
  ('match_weight_price', '20', 'وزن السعر أو العائد %', 'matching'),
  ('match_weight_specs', '10', 'وزن المساحة والمواصفات والطلبات الخاصة %', 'matching'),
  ('match_price_tolerance_pct', '5', 'سماحية السعر فوق الميزانية %', 'matching'),
  ('match_chalet_weight_area', '70', 'الشاليهات: وزن المنطقة %', 'matching'),
  ('match_chalet_weight_price', '10', 'الشاليهات: وزن السعر %', 'matching'),
  ('match_chalet_weight_phase', '10', 'الشاليهات: وزن المرحلة %', 'matching'),
  ('match_chalet_weight_row', '10', 'الشاليهات: وزن الصف %', 'matching'),
  ('match_grade_exact', '100', 'حد المطابقة التامة %', 'matching'),
  ('match_grade_near', '90', 'حد المطابقة القريبة %', 'matching'),
  ('match_grade_partial', '70', 'حد المطابقة الجزئية (الحد الأدنى للعرض) %', 'matching')
ON CONFLICT (key) DO NOTHING;
