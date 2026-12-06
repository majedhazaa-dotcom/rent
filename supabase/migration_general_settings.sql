-- General Settings & Lists Management Migration

CREATE TABLE IF NOT EXISTS managed_lists (
  id BIGSERIAL PRIMARY KEY,
  list_key TEXT NOT NULL,
  value TEXT NOT NULL,
  label TEXT NOT NULL,
  extra_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(list_key, value)
);

CREATE TABLE IF NOT EXISTS managed_locations (
  id BIGSERIAL PRIMARY KEY,
  governorate TEXT NOT NULL,
  area TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(governorate, area)
);

CREATE TABLE IF NOT EXISTS custom_field_definitions (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('property', 'request')),
  property_type TEXT NOT NULL DEFAULT 'all',
  field_key TEXT NOT NULL,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text',
  options_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_required BOOLEAN NOT NULL DEFAULT false,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  searchable BOOLEAN NOT NULL DEFAULT false,
  reportable BOOLEAN NOT NULL DEFAULT false,
  matchable BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(entity_type, property_type, field_key)
);

CREATE TABLE IF NOT EXISTS message_templates (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('whatsapp', 'property_offer', 'client_request', 'login_credentials')),
  name TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS print_templates (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_managed_lists_key ON managed_lists(list_key, sort_order);
CREATE INDEX IF NOT EXISTS idx_managed_locations_gov ON managed_locations(governorate, sort_order);
CREATE INDEX IF NOT EXISTS idx_custom_fields_entity ON custom_field_definitions(entity_type, property_type, sort_order);
