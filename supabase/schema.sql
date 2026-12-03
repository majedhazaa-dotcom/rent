-- فيلا لأعمال السمسرة - قاعدة بيانات Supabase (PostgreSQL)
-- انسخ هذا الملف بالكامل وشغّله في Supabase SQL Editor مرة واحدة

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'employee', 'super_admin', 'sales_manager', 'agent', 'coordinator')),
  job_role TEXT NOT NULL DEFAULT 'agent',
  phone TEXT DEFAULT '',
  default_commission_pct NUMERIC NOT NULL DEFAULT 50,
  can_view_owner_details BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS locations (
  id BIGSERIAL PRIMARY KEY,
  governorate TEXT NOT NULL,
  area TEXT NOT NULL,
  area_code TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE(governorate, area)
);

CREATE TABLE IF NOT EXISTS property_types (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  short_code TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS property_sequences (
  property_type TEXT PRIMARY KEY,
  prefix TEXT NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cooperating_offices (
  id BIGSERIAL PRIMARY KEY,
  office_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  phones JSONB NOT NULL DEFAULT '[]'::jsonb,
  covered_areas JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_commission_split NUMERIC NOT NULL DEFAULT 50,
  notes TEXT DEFAULT '',
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clients (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  civil_id TEXT DEFAULT '',
  phone TEXT NOT NULL,
  secondary_phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  client_type TEXT NOT NULL DEFAULT 'both' CHECK (client_type IN ('owner', 'buyer', 'tenant', 'investor', 'both')),
  budget_min NUMERIC,
  budget_max NUMERIC,
  notes TEXT DEFAULT '',
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS client_communications (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id),
  contact_date TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('call', 'whatsapp', 'meeting', 'viewing')),
  summary TEXT NOT NULL,
  next_followup_date TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS properties (
  id BIGSERIAL PRIMARY KEY,
  property_code TEXT UNIQUE,
  is_draft BOOLEAN NOT NULL DEFAULT FALSE,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('sale', 'buy', 'rent', 'exchange')),
  property_type TEXT NOT NULL,
  governorate TEXT NOT NULL,
  area TEXT NOT NULL,
  block TEXT DEFAULT '',
  street TEXT DEFAULT '',
  avenue TEXT DEFAULT '',
  plot_number TEXT DEFAULT '',
  map_url TEXT DEFAULT '',
  kuwait_finder_url TEXT DEFAULT '',
  paci_number TEXT DEFAULT '',
  area_sqm NUMERIC,
  dimensions TEXT DEFAULT '',
  frontage TEXT DEFAULT '',
  land_depth TEXT DEFAULT '',
  setback TEXT DEFAULT '',
  land_shape TEXT DEFAULT 'مستطيلة',
  site_nature TEXT DEFAULT '',
  site_nature_details TEXT DEFAULT '',
  public_description TEXT DEFAULT '',
  general_specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  technical_specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  sale_method TEXT DEFAULT 'fixed_price',
  asking_price NUMERIC,
  current_offer_price NUMERIC,
  monthly_income NUMERIC DEFAULT 0,
  annual_income NUMERIC DEFAULT 0,
  roi_percent NUMERIC DEFAULT 0,
  source_type TEXT NOT NULL DEFAULT 'direct_owner' CHECK (source_type IN ('direct_owner', 'cooperating_office')),
  owner_client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  owner_name_override TEXT DEFAULT '',
  owner_phone_override TEXT DEFAULT '',
  hide_owner_from_staff BOOLEAN NOT NULL DEFAULT FALSE,
  cooperating_office_id BIGINT REFERENCES cooperating_offices(id) ON DELETE SET NULL,
  office_commission_agreement TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_followup_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  next_followup_date TEXT,
  followup_status TEXT NOT NULL DEFAULT 'available' CHECK (followup_status IN ('available', 'negotiating', 'reserved', 'sold', 'rented', 'archived'))
);

CREATE INDEX IF NOT EXISTS idx_properties_dup ON properties(governorate, area, block, plot_number);
CREATE INDEX IF NOT EXISTS idx_properties_type ON properties(property_type, is_draft, followup_status);

CREATE TABLE IF NOT EXISTS property_offers (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  offer_amount NUMERIC NOT NULL,
  offer_date TEXT NOT NULL,
  bidder_name TEXT DEFAULT '',
  bidder_phone TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  recorded_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS property_income_units (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_category TEXT NOT NULL CHECK (unit_category IN ('apartment_model', 'shop', 'office', 'showroom', 'basement', 'floor')),
  model_name TEXT NOT NULL,
  unit_count INTEGER NOT NULL DEFAULT 1,
  monthly_rent NUMERIC NOT NULL DEFAULT 0,
  area_sqm NUMERIC,
  rooms_count INTEGER,
  bathrooms_count INTEGER,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS property_media (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  media_category TEXT NOT NULL DEFAULT 'photo',
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_cover BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS deals (
  id BIGSERIAL PRIMARY KEY,
  deal_number TEXT UNIQUE NOT NULL,
  property_id BIGINT NOT NULL REFERENCES properties(id),
  client_id BIGINT NOT NULL REFERENCES clients(id),
  cooperating_office_id BIGINT REFERENCES cooperating_offices(id) ON DELETE SET NULL,
  employee_id BIGINT NOT NULL REFERENCES users(id),
  deal_type TEXT NOT NULL,
  deal_value NUMERIC NOT NULL,
  commission_rate NUMERIC NOT NULL,
  total_commission NUMERIC NOT NULL,
  office_share NUMERIC NOT NULL,
  employee_share NUMERIC NOT NULL,
  cooperating_office_share NUMERIC NOT NULL DEFAULT 0,
  commission_status TEXT NOT NULL DEFAULT 'pending' CHECK (commission_status IN ('pending', 'collected', 'partial')),
  approval_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (approval_status IN ('pending_approval', 'approved', 'rejected')),
  approved_by BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  deal_date TEXT NOT NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT PRIMARY KEY CHECK (role IN ('admin', 'employee')),
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id BIGINT,
  details TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS deal_splits (
  id BIGSERIAL PRIMARY KEY,
  deal_id BIGINT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('office', 'employee', 'co_broker')),
  recipient_name TEXT NOT NULL,
  share_percent NUMERIC NOT NULL,
  share_amount NUMERIC NOT NULL
);

CREATE TABLE IF NOT EXISTS property_documents (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT REFERENCES properties(id) ON DELETE CASCADE,
  deal_id BIGINT REFERENCES deals(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL DEFAULT 'other',
  title TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  uploaded_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS client_requests (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('sale', 'buy', 'rent', 'exchange')),
  property_type TEXT NOT NULL,
  preferred_governorates JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_areas JSONB NOT NULL DEFAULT '[]'::jsonb,
  budget_min NUMERIC,
  budget_max NUMERIC,
  min_area_sqm NUMERIC,
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'matched', 'closed')),
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT REFERENCES properties(id) ON DELETE CASCADE,
  client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  employee_id BIGINT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  appointment_type TEXT NOT NULL CHECK (appointment_type IN ('viewing', 'followup', 'signing')),
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  approval_status TEXT NOT NULL DEFAULT 'pending',
  approved_until TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- البيانات الأساسية (التسلسل والإعدادات والمستخدمين)
INSERT INTO property_sequences (property_type, prefix, last_number) VALUES
  ('land', 'L', 1),
  ('gov_house', 'H', 0),
  ('villa', 'V', 1),
  ('investment_building', 'B', 1),
  ('commercial_building', 'CB', 0),
  ('commercial_complex', 'CC', 0),
  ('ownership_apartment', 'A', 0),
  ('industrial_plot', 'I', 0),
  ('commercial_property', 'CP', 0),
  ('shop', 'S', 0),
  ('chalet', 'CH', 0)
ON CONFLICT (property_type) DO NOTHING;

INSERT INTO system_settings (key, value, label, category) VALUES
  ('company_name', 'فيلا لأعمال السمسرة', 'اسم الشركة في الواجهة والمطبوعات', 'general'),
  ('company_activity', 'إدارة العقارات والاستثمارات — الكويت', 'نشاط الشركة في الواجهة والمطبوعات', 'general'),
  ('company_phone', '22458899 / 99887766', 'تليفونات الشركة الرسمية', 'general'),
  ('company_address', 'الكويت - شرق - برج العاصمة التجاري - الدور 14', 'عنوان الشركة في المطبوعات والكتب', 'general'),
  ('company_email', 'villa.kw@hotmail.com', 'البريد الإلكتروني', 'social'),
  ('company_twitter', 'villaa_kw', 'حساب تويتر (X)', 'social'),
  ('company_instagram', 'villa.kw', 'حساب الانستغرام', 'social'),
  ('company_tiktok', 'villa_kw', 'حساب تيكتوك', 'social'),
  ('company_logo', '/villa-logo.png', 'شعار الشركة (اللوغو)', 'general'),
  ('code_pad_length', '4', 'عدد خانات التسلسل الرقمي لرمز العقار', 'numbering'),
  ('stale_alert_days', '30', 'عدد الأيام لإصدار تنبيه عدم التحديث/المتابعة', 'alerts'),
  ('default_commission_rate', '1.0', 'نسبة العمولة الافتراضية (%)', 'commissions'),
  ('default_office_share_percent', '50', 'نسبة المكتب من صافي العمولة (%)', 'commissions'),
  ('default_employee_share_percent', '50', 'نسبة الموظف من صافي العمولة (%)', 'commissions')
ON CONFLICT (key) DO NOTHING;

INSERT INTO users (username, password_hash, full_name, role, phone, can_view_owner_details, is_active) VALUES
  ('admin', '$2b$10$YhOotUJwTyXZv7XOYbNJv.uD97vHRbMnT6PquM4OsFbVk9ExtIuY2', 'علي (المدير العام)', 'admin', '99001122', TRUE, TRUE),
  ('khaled', '$2b$10$vtSfNQnhFiVEf9oceGDw2OLPf8xdjln/uxU2GuHqPQXwVcK2Rp5F.', 'خالد العتيبي', 'employee', '99112233', FALSE, TRUE),
  ('sara', '$2b$10$vtSfNQnhFiVEf9oceGDw2OLPf8xdjln/uxU2GuHqPQXwVcK2Rp5F.', 'سارة المطيري', 'employee', '99445566', FALSE, TRUE)
ON CONFLICT (username) DO NOTHING;
