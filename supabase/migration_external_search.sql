-- ============================================================================
-- فيلا لأعمال السمسرة — ترحيل آمن لقسم «البحث العقاري الخارجي»
-- Safe, idempotent migration for Supabase (PostgreSQL).
-- يحافظ على جميع البيانات الحالية ولا يحذف أي جداول أو سجلات.
-- ============================================================================

CREATE TABLE IF NOT EXISTS external_sites (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT UNIQUE NOT NULL,
  site_type TEXT NOT NULL DEFAULT 'auto',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  supports_offers BOOLEAN NOT NULL DEFAULT TRUE,
  supports_buyers BOOLEAN NOT NULL DEFAULT FALSE,
  last_checked_at TIMESTAMPTZ,
  last_status TEXT NOT NULL DEFAULT 'unchecked',
  last_status_note TEXT DEFAULT '',
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO external_sites (name, url, site_type, is_active, supports_offers, supports_buyers, last_status, last_status_note)
VALUES (
  'عقارات الصغير (Alsughayer)',
  'https://alsughayer.co/collections/عقارات-و-أراضي-للبيع-و-الإيجار-في-الكويت',
  'shopify_json',
  TRUE,
  TRUE,
  FALSE,
  'ready',
  'يدعم قراءة الإعلانات العامة بصيغة JSON المسموحة'
)
ON CONFLICT (url) DO NOTHING;

CREATE TABLE IF NOT EXISTS external_search_runs (
  id BIGSERIAL PRIMARY KEY,
  search_mode TEXT NOT NULL CHECK (search_mode IN ('offers', 'buyers', 'custom')),
  criteria_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  site_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_results INTEGER NOT NULL DEFAULT 0,
  site_summaries_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS external_search_results (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT REFERENCES external_search_runs(id) ON DELETE SET NULL,
  site_id BIGINT REFERENCES external_sites(id) ON DELETE CASCADE,
  site_name TEXT NOT NULL DEFAULT '',
  external_ad_id TEXT DEFAULT '',
  external_url TEXT NOT NULL,
  listing_kind TEXT NOT NULL DEFAULT 'offer' CHECK (listing_kind IN ('offer', 'buyer_request')),
  advertiser_name TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  operation_type TEXT DEFAULT '',
  property_type TEXT DEFAULT '',
  governorate TEXT DEFAULT '',
  area TEXT DEFAULT '',
  area_sqm NUMERIC,
  price NUMERIC,
  specs_text TEXT DEFAULT '',
  ad_date TEXT DEFAULT '',
  matched_request_id BIGINT REFERENCES client_requests(id) ON DELETE SET NULL,
  matched_property_id BIGINT REFERENCES properties(id) ON DELETE SET NULL,
  match_score INTEGER,
  match_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  match_differences JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'following', 'excluded', 'imported')),
  imported_entity_type TEXT,
  imported_entity_id BIGINT,
  follow_note TEXT DEFAULT '',
  exclusion_reason TEXT DEFAULT '',
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(site_id, external_url)
);

CREATE INDEX IF NOT EXISTS idx_ext_results_status ON external_search_results(status, site_id);
