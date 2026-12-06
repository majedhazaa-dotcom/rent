-- Property Management Module Migration

ALTER TABLE properties ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS deleted_by BIGINT;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE client_requests ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE client_requests ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE client_requests ADD COLUMN IF NOT EXISTS deleted_by BIGINT;
ALTER TABLE client_requests ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE client_requests ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE client_requests ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS property_price_history (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT NOT NULL,
  old_price DOUBLE PRECISION,
  new_price DOUBLE PRECISION,
  changed_by BIGINT,
  changed_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pm_user_preferences (
  user_id BIGINT PRIMARY KEY,
  saved_searches_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  view_prefs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  recent_viewed_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shared_offer_bundles (
  id BIGSERIAL PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT '',
  property_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  client_feedback_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_properties_pm_flags ON properties(is_deleted, is_archived, is_draft);
CREATE INDEX IF NOT EXISTS idx_requests_pm_flags ON client_requests(is_deleted, is_archived, is_draft);
