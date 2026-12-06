-- Backup & Data Restore Migration

CREATE TABLE IF NOT EXISTS system_backups (
  id BIGSERIAL PRIMARY KEY,
  backup_code TEXT NOT NULL UNIQUE,
  backup_type TEXT NOT NULL CHECK (backup_type IN ('full', 'partial')),
  sections_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  record_counts_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL,
  encrypted_payload TEXT NOT NULL,
  storage_location TEXT NOT NULL DEFAULT 'database',
  status TEXT NOT NULL DEFAULT 'verified' CHECK (status IN ('verified', 'failed')),
  is_pre_restore BOOLEAN NOT NULL DEFAULT false,
  notes TEXT NOT NULL DEFAULT '',
  created_by BIGINT,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS backup_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  auto_enabled BOOLEAN NOT NULL DEFAULT false,
  schedule_type TEXT NOT NULL DEFAULT 'daily',
  custom_days INTEGER NOT NULL DEFAULT 7,
  max_backups INTEGER NOT NULL DEFAULT 10,
  retention_days INTEGER NOT NULL DEFAULT 30,
  storage_location TEXT NOT NULL DEFAULT 'database',
  last_run_at TIMESTAMPTZ,
  last_status TEXT NOT NULL DEFAULT '',
  last_message TEXT NOT NULL DEFAULT '',
  last_backup_code TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO backup_settings (id, auto_enabled, schedule_type, custom_days, max_backups, retention_days, storage_location)
VALUES (1, false, 'daily', 7, 10, 30, 'database')
ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_system_backups_created ON system_backups(created_at DESC);
