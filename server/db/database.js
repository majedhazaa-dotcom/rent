import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const DB_PATH = process.env.VILLA_DB_PATH ? path.resolve(process.env.VILLA_DB_PATH) : path.join(DATA_DIR, 'villa_brokerage.sqlite');

if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

// Enable foreign keys and WAL mode for reliability
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'employee')),
      phone TEXT,
      can_view_owner_details INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      label TEXT NOT NULL,
      category TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS property_sequences (
      property_type TEXT PRIMARY KEY,
      prefix TEXT NOT NULL,
      last_number INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS cooperating_offices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      office_name TEXT NOT NULL,
      contact_person TEXT NOT NULL,
      phones TEXT NOT NULL,
      covered_areas TEXT NOT NULL,
      default_commission_split REAL NOT NULL DEFAULT 50,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      civil_id TEXT,
      phone TEXT NOT NULL,
      secondary_phone TEXT,
      address TEXT,
      client_type TEXT NOT NULL DEFAULT 'both' CHECK(client_type IN ('owner', 'buyer', 'tenant', 'investor', 'both')),
      budget_min REAL,
      budget_max REAL,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS client_communications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id),
      contact_date TEXT NOT NULL,
      channel TEXT NOT NULL CHECK(channel IN ('call', 'whatsapp', 'meeting', 'viewing')),
      summary TEXT NOT NULL,
      next_followup_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_code TEXT UNIQUE,
      is_draft INTEGER NOT NULL DEFAULT 0,
      operation_type TEXT NOT NULL CHECK(operation_type IN ('sale', 'buy', 'rent', 'exchange', 'other')),
      property_type TEXT NOT NULL,
      governorate TEXT NOT NULL,
      area TEXT NOT NULL,
      block TEXT DEFAULT '',
      street TEXT DEFAULT '',
      avenue TEXT DEFAULT '',
      plot_number TEXT DEFAULT '',
      area_sqm REAL,
      dimensions TEXT DEFAULT '',
      frontage TEXT DEFAULT '',
      setback TEXT DEFAULT '',
      site_nature TEXT DEFAULT '',
      general_specs TEXT DEFAULT '{}',
      technical_specs TEXT DEFAULT '{}',
      asking_price REAL,
      current_offer_price REAL,
      monthly_income REAL DEFAULT 0,
      annual_income REAL DEFAULT 0,
      roi_percent REAL DEFAULT 0,
      source_type TEXT NOT NULL DEFAULT 'direct_office' CHECK(source_type IN ('direct_owner', 'direct_office', 'cooperating_office', 'external_broker')),
      owner_client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      owner_name_override TEXT DEFAULT '',
      owner_phone_override TEXT DEFAULT '',
      hide_owner_from_staff INTEGER NOT NULL DEFAULT 0,
      cooperating_office_id INTEGER REFERENCES cooperating_offices(id) ON DELETE SET NULL,
      office_commission_agreement TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_followup_at TEXT NOT NULL DEFAULT (datetime('now')),
      next_followup_date TEXT,
      followup_status TEXT NOT NULL DEFAULT 'available' CHECK(followup_status IN ('available', 'negotiating', 'reserved', 'sold', 'rented', 'withdrawn', 'stopped', 'archived'))
    );

    CREATE INDEX IF NOT EXISTS idx_properties_dup ON properties(governorate, area, block, plot_number);
    CREATE INDEX IF NOT EXISTS idx_properties_type ON properties(property_type, is_draft, followup_status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_phone_unique ON clients(phone);

    CREATE TABLE IF NOT EXISTS property_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      offer_amount REAL NOT NULL,
      offer_date TEXT NOT NULL,
      bidder_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      recorded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS property_income_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      unit_category TEXT NOT NULL CHECK(unit_category IN ('apartment_model', 'shop', 'office', 'showroom', 'basement', 'floor')),
      model_name TEXT NOT NULL,
      unit_count INTEGER NOT NULL DEFAULT 1,
      monthly_rent REAL NOT NULL DEFAULT 0,
      area_sqm REAL,
      rooms_count INTEGER,
      bathrooms_count INTEGER,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS property_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      media_type TEXT NOT NULL CHECK(media_type IN ('image', 'video')),
      file_path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_cover INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS deals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deal_number TEXT UNIQUE NOT NULL,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      client_id INTEGER NOT NULL REFERENCES clients(id),
      cooperating_office_id INTEGER REFERENCES cooperating_offices(id) ON DELETE SET NULL,
      employee_id INTEGER NOT NULL REFERENCES users(id),
      deal_type TEXT NOT NULL,
      deal_value REAL NOT NULL,
      commission_rate REAL NOT NULL,
      total_commission REAL NOT NULL,
      office_share REAL NOT NULL,
      employee_share REAL NOT NULL,
      cooperating_office_share REAL NOT NULL DEFAULT 0,
      commission_status TEXT NOT NULL DEFAULT 'pending' CHECK(commission_status IN ('pending', 'collected', 'partial')),
      deal_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS property_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
      deal_id INTEGER REFERENCES deals(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL DEFAULT 'other',
      title TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      uploaded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS client_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      operation_type TEXT NOT NULL CHECK(operation_type IN ('sale', 'buy', 'rent', 'exchange', 'other')),
      property_type TEXT NOT NULL,
      preferred_governorates TEXT NOT NULL DEFAULT '[]',
      preferred_areas TEXT NOT NULL DEFAULT '[]',
      budget_min REAL,
      budget_max REAL,
      min_area_sqm REAL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'matched', 'closed')),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      employee_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      appointment_type TEXT NOT NULL CHECK(appointment_type IN ('viewing', 'followup', 'signing')),
      scheduled_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'completed', 'cancelled')),
      notes DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe migrations for additional UI fields (map_url, site_nature_details, land_depth, land_shape, sale_method, bidder_phone)
  const propCols = db.prepare(`PRAGMA table_info(properties)`).all().map((c) => c.name);
  const addPropCol = (name, def) => {
    if (!propCols.includes(name)) {
      db.exec(`ALTER TABLE properties ADD COLUMN ${name} ${def};`);
      propCols.push(name);
    }
  };
  addPropCol('map_url', "TEXT DEFAULT ''");
  addPropCol('kuwait_finder_url', "TEXT DEFAULT ''");
  addPropCol('paci_number', "TEXT DEFAULT ''");
  addPropCol('site_nature_details', "TEXT DEFAULT ''");
  addPropCol('public_description', "TEXT DEFAULT ''");

  const mediaCols = db.prepare(`PRAGMA table_info(property_media)`).all().map((c) => c.name);
  if (!mediaCols.includes('media_category')) {
    db.exec(`ALTER TABLE property_media ADD COLUMN media_category TEXT DEFAULT 'photo';`);
  }
  if (!mediaCols.includes('file_hash')) {
    db.exec(`ALTER TABLE property_media ADD COLUMN file_hash TEXT DEFAULT '';`);
  }
  addPropCol('land_depth', "TEXT DEFAULT ''");
  addPropCol('land_shape', "TEXT DEFAULT 'مستطيلة'");
  addPropCol('sale_method', "TEXT DEFAULT 'fixed_price'");

  const offerCols = db.prepare(`PRAGMA table_info(property_offers)`).all().map((c) => c.name);
  if (!offerCols.includes('bidder_phone')) {
    db.exec(`ALTER TABLE property_offers ADD COLUMN bidder_phone TEXT DEFAULT '';`);
  }

  // Relational RBAC, Audit Logs, Deal Splits & Admin Deal Approval
  db.exec(`
    CREATE TABLE IF NOT EXISTS role_permissions (
      role TEXT PRIMARY KEY CHECK(role IN ('admin', 'employee')),
      permissions TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS deal_splits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
      recipient_type TEXT NOT NULL CHECK(recipient_type IN ('office', 'employee', 'co_broker')),
      recipient_name TEXT NOT NULL,
      share_percent REAL NOT NULL,
      share_amount REAL NOT NULL
    );
  `);

  const dealCols = db.prepare(`PRAGMA table_info(deals)`).all().map((c) => c.name);
  if (!dealCols.includes('approval_status')) {
    db.exec(`ALTER TABLE deals ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'pending_approval';`);
  }
  if (!dealCols.includes('approved_by')) {
    db.exec(`ALTER TABLE deals ADD COLUMN approved_by INTEGER REFERENCES users(id);`);
  }
  if (!dealCols.includes('approved_at')) {
    db.exec(`ALTER TABLE deals ADD COLUMN approved_at TEXT;`);
  }

  const userCols = db.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
  if (!userCols.includes('default_commission_pct')) {
    db.exec(`ALTER TABLE users ADD COLUMN default_commission_pct REAL NOT NULL DEFAULT 50;`);
  }
  if (!userCols.includes('job_role')) {
    db.exec(`ALTER TABLE users ADD COLUMN job_role TEXT NOT NULL DEFAULT 'agent';`);
    db.exec(`UPDATE users SET job_role = CASE WHEN role = 'admin' THEN 'super_admin' ELSE 'agent' END;`);
  }

  const apptCols = db.prepare(`PRAGMA table_info(appointments)`).all().map((c) => c.name);
  if (!apptCols.includes('approval_status')) {
    db.exec(`ALTER TABLE appointments ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'pending';`);
  }
  if (!apptCols.includes('approved_until')) {
    db.exec(`ALTER TABLE appointments ADD COLUMN approved_until TEXT;`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      governorate TEXT NOT NULL,
      area TEXT NOT NULL,
      area_code TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(governorate, area)
    );

    CREATE TABLE IF NOT EXISTS property_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      short_code TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS shared_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      employee_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'opened', 'responded')),
      opened_at TEXT,
      responded_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shared_offer_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_id INTEGER NOT NULL REFERENCES shared_offers(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      response_status TEXT NOT NULL DEFAULT 'pending' CHECK(response_status IN ('pending', 'interested', 'not_interested')),
      rejection_reasons TEXT NOT NULL DEFAULT '[]',
      client_note TEXT DEFAULT '',
      responded_at TEXT,
      UNIQUE(offer_id, property_id)
    );

    CREATE TABLE IF NOT EXISTS cooperation_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      requester_id INTEGER NOT NULL REFERENCES users(id),
      owner_agent_id INTEGER NOT NULL REFERENCES users(id),
      message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'closed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe migrations for Audit Log old/new values, Soft Delete, and Privacy Setting
  const auditCols = db.prepare(`PRAGMA table_info(audit_logs)`).all().map((c) => c.name);
  if (!auditCols.includes('old_value')) db.exec(`ALTER TABLE audit_logs ADD COLUMN old_value TEXT DEFAULT '';`);
  if (!auditCols.includes('new_value')) db.exec(`ALTER TABLE audit_logs ADD COLUMN new_value TEXT DEFAULT '';`);

  for (const tbl of ['properties', 'clients', 'client_requests']) {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);
    if (!cols.includes('is_deleted')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0;`);
    if (!cols.includes('deleted_at')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN deleted_at TEXT;`);
    if (!cols.includes('deleted_by')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN deleted_by INTEGER REFERENCES users(id);`);
  }

  db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value, label, category)
    VALUES ('mask_phones_for_staff', '1', 'إخفاء أرقام الملاك والعملاء عن بقية الموظفين', 'privacy')
  `).run();

  migrateClientRequestsModule();

  // Safe migrations for External Brokers Network (tier, rating, staff, brokers, address)
  const officeCols = db.prepare(`PRAGMA table_info(cooperating_offices)`).all().map((c) => c.name);
  if (!officeCols.includes('broker_tier')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN broker_tier TEXT DEFAULT 'مباشر مع المالك';`);
  if (!officeCols.includes('credibility_rating')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN credibility_rating TEXT DEFAULT 'متعاون';`);
  if (!officeCols.includes('office_address')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN office_address TEXT DEFAULT '';`);
  if (!officeCols.includes('staff_members')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN staff_members TEXT DEFAULT '[]';`);
  if (!officeCols.includes('external_brokers')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN external_brokers TEXT DEFAULT '[]';`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS office_property_dispatches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      office_id INTEGER NOT NULL REFERENCES cooperating_offices(id) ON DELETE CASCADE,
      recipient_name TEXT DEFAULT '',
      recipient_phone TEXT DEFAULT '',
      property_ids TEXT NOT NULL DEFAULT '[]',
      property_codes TEXT NOT NULL DEFAULT '[]',
      sent_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  addPropCol('broker_tier', "TEXT DEFAULT ''");
  addPropCol('broker_rating', "TEXT DEFAULT ''");
  addPropCol('commission_split_preset', "TEXT DEFAULT ''");
  addPropCol('assigned_agent_id', 'INTEGER REFERENCES users(id)');
  addPropCol('external_broker_id', 'INTEGER');
  addPropCol('source_notes', "TEXT DEFAULT ''");
  addPropCol('building_area_sqm', 'REAL');
  addPropCol('housing_system', "TEXT DEFAULT ''");
  addPropCol('complex_type', "TEXT DEFAULT ''");
  addPropCol('has_private_parking', 'INTEGER DEFAULT 0');
  addPropCol('revenue_mode', "TEXT DEFAULT 'total'");
  addPropCol('expected_monthly_income', 'REAL');
  addPropCol('expected_annual_income', 'REAL');
  addPropCol('expected_roi_percent', 'REAL');
  addPropCol('sold_price', 'REAL');
  addPropCol('sold_date', "TEXT DEFAULT ''");
  addPropCol('sold_source', "TEXT DEFAULT ''");
  addPropCol('custom_fields_json', "TEXT DEFAULT '{}'");
  addPropCol('floor_number', "TEXT DEFAULT ''");
  addPropCol('unit_number', "TEXT DEFAULT ''");
  addPropCol('activity_type', "TEXT DEFAULT ''");
  addPropCol('rental_status', "TEXT DEFAULT ''");
  addPropCol('sale_method', "TEXT DEFAULT ''");

  addPropCol('coop_broker_name', "TEXT DEFAULT ''");
  addPropCol('coop_broker_phone', "TEXT DEFAULT ''");
  addPropCol('chalet_row', "TEXT DEFAULT ''");
  addPropCol('property_directions', "TEXT DEFAULT ''");
  addPropCol('street_width', "TEXT DEFAULT ''");
  addPropCol('rent_period', "TEXT DEFAULT 'monthly'");
  addPropCol('address_verified', 'INTEGER DEFAULT 0');
  addPropCol('private_parking_count', 'INTEGER');
  addPropCol('location_provider', "TEXT DEFAULT 'google'");
  addPropCol('assigned_agent_name', "TEXT DEFAULT ''");
  addPropCol('assigned_agent_phone', "TEXT DEFAULT ''");

  // Upgrade properties table CHECK constraints on existing DBs safely (operation_type, source_type & followup_status)
  const propTableMeta = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'properties'`).get();
  if (propTableMeta?.sql && (!propTableMeta.sql.includes("'direct_office'") || !propTableMeta.sql.includes("'withdrawn'") || !propTableMeta.sql.includes("'other'"))) {
    let rebuiltSql = propTableMeta.sql
      .replace(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["'`]?properties["'`]?\s*\(/i, 'CREATE TABLE properties_rebuild (')
      .replace(
        /CHECK\s*\(\s*operation_type\s+IN\s*\([^)]+\)\s*\)/i,
        "CHECK(operation_type IN ('sale', 'buy', 'rent', 'exchange', 'other'))"
      )
      .replace(
        /CHECK\s*\(\s*source_type\s+IN\s*\([^)]+\)\s*\)/i,
        "CHECK(source_type IN ('direct_owner', 'direct_office', 'cooperating_office', 'external_broker'))"
      )
      .replace(
        /CHECK\s*\(\s*followup_status\s+IN\s*\([^)]+\)\s*\)/i,
        "CHECK(followup_status IN ('available', 'negotiating', 'reserved', 'sold', 'rented', 'withdrawn', 'stopped', 'archived'))"
      );
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN IMMEDIATE;');
      db.exec('DROP TABLE IF EXISTS properties_rebuild;');
      db.exec(rebuiltSql);
      db.exec('INSERT INTO properties_rebuild SELECT * FROM properties;');
      db.exec('DROP TABLE properties;');
      db.exec('ALTER TABLE properties_rebuild RENAME TO properties;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_properties_dup ON properties(governorate, area, block, plot_number);');
      db.exec('CREATE INDEX IF NOT EXISTS idx_properties_type ON properties(property_type, is_draft, followup_status);');
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Our Staff (موظفينا), External brokers & configurable site natures
  db.exec(`
    CREATE TABLE IF NOT EXISTS our_staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      job_title TEXT NOT NULL DEFAULT 'موظف',
      phone TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS external_brokers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      notes TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS site_natures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const ourStaffCols = db.prepare(`PRAGMA table_info(our_staff)`).all().map((c) => c.name);
  if (!ourStaffCols.includes('job_title')) db.exec(`ALTER TABLE our_staff ADD COLUMN job_title TEXT NOT NULL DEFAULT 'موظف';`);

  const coopCols2 = db.prepare(`PRAGMA table_info(cooperating_offices)`).all().map((c) => c.name);
  if (!coopCols2.includes('is_active')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;`);

  // Real Estate Sources & Unified Dispatch tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS source_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO source_groups (name, sort_order, is_active) VALUES ('A', 1, 1), ('B', 2, 1), ('C', 3, 1), ('D', 4, 1);

    CREATE TABLE IF NOT EXISTS source_job_titles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO source_job_titles (name, sort_order, is_active) VALUES ('مدير', 1, 1), ('مسؤول', 2, 1), ('موظف', 3, 1);

    CREATE TABLE IF NOT EXISTS dispatch_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('property', 'client_request')),
      entity_id INTEGER NOT NULL,
      entity_code TEXT DEFAULT '',
      recipients_json TEXT NOT NULL DEFAULT '[]',
      groups_json TEXT NOT NULL DEFAULT '[]',
      message_text TEXT NOT NULL DEFAULT '',
      media_urls TEXT NOT NULL DEFAULT '[]',
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      status TEXT NOT NULL DEFAULT 'prepared' CHECK(status IN ('prepared', 'confirmed', 'cancelled')),
      sent_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      confirmed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_dispatch_logs_entity ON dispatch_logs(entity_type, entity_id);
  `);
  const coopCols3 = db.prepare(`PRAGMA table_info(cooperating_offices)`).all().map((c) => c.name);
  if (!coopCols3.includes('landline_phone')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN landline_phone TEXT DEFAULT '';`);
  if (!coopCols3.includes('group_id')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN group_id INTEGER REFERENCES source_groups(id) ON DELETE SET NULL;`);
  if (!coopCols3.includes('address')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN address TEXT DEFAULT '';`);
  if (!coopCols3.includes('staff_members')) db.exec(`ALTER TABLE cooperating_offices ADD COLUMN staff_members TEXT NOT NULL DEFAULT '[]';`);
  if (!ourStaffCols.includes('group_id')) db.exec(`ALTER TABLE our_staff ADD COLUMN group_id INTEGER REFERENCES source_groups(id) ON DELETE SET NULL;`);
  const brokerCols2 = db.prepare(`PRAGMA table_info(external_brokers)`).all().map((c) => c.name);
  if (!brokerCols2.includes('group_id')) db.exec(`ALTER TABLE external_brokers ADD COLUMN group_id INTEGER REFERENCES source_groups(id) ON DELETE SET NULL;`);

  // External Real Estate Search tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS external_sites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT UNIQUE NOT NULL,
      site_type TEXT NOT NULL DEFAULT 'auto',
      is_active INTEGER NOT NULL DEFAULT 1,
      supports_offers INTEGER NOT NULL DEFAULT 1,
      supports_buyers INTEGER NOT NULL DEFAULT 0,
      last_checked_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'unchecked',
      last_status_note TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO external_sites (name, url, site_type, is_active, supports_offers, supports_buyers, last_status, last_status_note)
    VALUES (
      'عقارات الصغير (Alsughayer)',
      'https://alsughayer.co/collections/عقارات-و-أراضي-للبيع-و-الإيجار-في-الكويت',
      'shopify_json',
      1, 1, 0, 'ready', 'يدعم قراءة الإعلانات العامة بصيغة JSON المسموحة'
    );

    CREATE TABLE IF NOT EXISTS external_search_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      search_mode TEXT NOT NULL CHECK(search_mode IN ('offers', 'buyers', 'custom')),
      criteria_json TEXT NOT NULL DEFAULT '{}',
      site_ids_json TEXT NOT NULL DEFAULT '[]',
      total_results INTEGER NOT NULL DEFAULT 0,
      site_summaries_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS external_search_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER REFERENCES external_search_runs(id) ON DELETE SET NULL,
      site_id INTEGER REFERENCES external_sites(id) ON DELETE CASCADE,
      site_name TEXT NOT NULL DEFAULT '',
      external_ad_id TEXT DEFAULT '',
      external_url TEXT NOT NULL,
      listing_kind TEXT NOT NULL DEFAULT 'offer' CHECK(listing_kind IN ('offer', 'buyer_request')),
      advertiser_name TEXT DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      operation_type TEXT DEFAULT '',
      property_type TEXT DEFAULT '',
      governorate TEXT DEFAULT '',
      area TEXT DEFAULT '',
      area_sqm REAL,
      price REAL,
      specs_text TEXT DEFAULT '',
      ad_date TEXT DEFAULT '',
      matched_request_id INTEGER REFERENCES client_requests(id) ON DELETE SET NULL,
      matched_property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
      match_score INTEGER,
      match_reasons TEXT NOT NULL DEFAULT '[]',
      match_differences TEXT NOT NULL DEFAULT '[]',
      missing_fields TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'saved', 'following', 'excluded', 'imported')),
      imported_entity_type TEXT,
      imported_entity_id INTEGER,
      follow_note TEXT DEFAULT '',
      exclusion_reason TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(site_id, external_url)
    );
    CREATE INDEX IF NOT EXISTS idx_ext_results_status ON external_search_results(status, site_id);

    CREATE TABLE IF NOT EXISTS saved_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      report_type TEXT NOT NULL DEFAULT 'custom',
      filters_json TEXT NOT NULL DEFAULT '{}',
      columns_json TEXT NOT NULL DEFAULT '[]',
      sort_by TEXT DEFAULT 'created_at',
      sort_dir TEXT NOT NULL DEFAULT 'desc',
      created_by INTEGER REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS internal_job_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      permissions_json TEXT NOT NULL DEFAULT '{}',
      data_scope TEXT NOT NULL DEFAULT 'own' CHECK(data_scope IN ('own', 'office')),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_system INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO internal_job_roles (name, permissions_json, data_scope, is_active, is_system, sort_order) VALUES
      ('مدير عام', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":true,"delete_data":true,"view_sources_phones":true,"matching_access":true,"dispatch_offers":true,"review_external_entries":true,"reports_view":true,"reports_print":true,"reports_export":true,"manage_users_permissions":true,"manage_settings":true,"backup_restore":true,"view_audit_logs":true}', 'office', 1, 1, 1),
      ('مدير', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":true,"delete_data":false,"view_sources_phones":true,"matching_access":true,"dispatch_offers":true,"review_external_entries":true,"reports_view":true,"reports_print":true,"reports_export":true,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":true}', 'office', 1, 1, 2),
      ('مسؤول أول', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":true,"matching_access":true,"dispatch_offers":true,"review_external_entries":true,"reports_view":true,"reports_print":true,"reports_export":true,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}', 'office', 1, 1, 3),
      ('مسؤول', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":false,"matching_access":true,"dispatch_offers":true,"review_external_entries":false,"reports_view":true,"reports_print":true,"reports_export":false,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}', 'own', 1, 1, 4),
      ('موظف', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":true,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":false,"matching_access":true,"dispatch_offers":false,"review_external_entries":false,"reports_view":false,"reports_print":false,"reports_export":false,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}', 'own', 1, 1, 5),
      ('سكرتير', '{"view_data":true,"add_property":true,"add_request":true,"search_properties":false,"edit_own_data":true,"edit_others_data":false,"delete_data":false,"view_sources_phones":false,"matching_access":false,"dispatch_offers":false,"review_external_entries":false,"reports_view":false,"reports_print":true,"reports_export":false,"manage_users_permissions":false,"manage_settings":false,"backup_restore":false,"view_audit_logs":false}', 'own', 1, 1, 6);
  `);

  const userCols2 = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const addUCol = (col, def) => { if (!userCols2.includes(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def};`); };
  addUCol('user_type', "TEXT NOT NULL DEFAULT 'internal'");
  addUCol('internal_role_id', 'INTEGER REFERENCES internal_job_roles(id) ON DELETE SET NULL');
  addUCol('custom_permissions_json', 'TEXT');
  addUCol('data_scope', "TEXT NOT NULL DEFAULT 'inherit'");
  addUCol('source_kind', "TEXT DEFAULT ''");
  addUCol('source_id', 'INTEGER');
  addUCol('source_person_name', "TEXT DEFAULT ''");
  addUCol('external_broker_id', 'INTEGER');
  addUCol('external_permissions_json', `TEXT NOT NULL DEFAULT '{"add_property":false,"add_request":false}'`);
  addUCol('must_change_password', 'INTEGER NOT NULL DEFAULT 0');
  addUCol('last_login_at', 'TEXT');
  addUCol('two_factor_enabled', 'INTEGER NOT NULL DEFAULT 0');
  addUCol('two_factor_secret', "TEXT DEFAULT ''");
  addUCol('is_primary_admin', 'INTEGER NOT NULL DEFAULT 0');
  db.exec(`UPDATE users SET is_primary_admin = 1 WHERE username = 'admin';`);

  const auditCols2 = db.prepare('PRAGMA table_info(audit_logs)').all().map((c) => c.name);
  const addAuditCol = (col, def) => { if (!auditCols2.includes(col)) db.exec(`ALTER TABLE audit_logs ADD COLUMN ${col} ${def};`); };
  addAuditCol('user_name', "TEXT DEFAULT ''");
  addAuditCol('user_type', "TEXT DEFAULT 'internal'");
  addAuditCol('section', "TEXT DEFAULT ''");
  addAuditCol('entity_code', "TEXT DEFAULT ''");
  addAuditCol('entity_name', "TEXT DEFAULT ''");
  addAuditCol('old_value', "TEXT DEFAULT ''");
  addAuditCol('new_value', "TEXT DEFAULT ''");
  addAuditCol('log_uid', 'TEXT');
  const missingLogUid = db.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE log_uid IS NULL`).get()?.c || 0;
  if (missingLogUid > 0) {
    db.exec(`DROP TRIGGER IF EXISTS trg_audit_logs_immutable;`);
    db.exec(`UPDATE audit_logs SET log_uid = 'legacy_' || id WHERE log_uid IS NULL;`);
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_logs_uid ON audit_logs(log_uid);
    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_immutable
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'غير مسموح بتعديل محتويات سجل العمليات');
    END;
  `);

  const staffCols3 = db.prepare('PRAGMA table_info(our_staff)').all().map((c) => c.name);
  if (!staffCols3.includes('color')) db.exec(`ALTER TABLE our_staff ADD COLUMN color TEXT DEFAULT '#142840';`);

  const apptCols2 = db.prepare('PRAGMA table_info(appointments)').all().map((c) => c.name);
  const addApptCol = (col, def) => { if (!apptCols2.includes(col)) db.exec(`ALTER TABLE appointments ADD COLUMN ${col} ${def};`); };
  addApptCol('appointment_kind', "TEXT NOT NULL DEFAULT 'meeting'");
  addApptCol('staff_ids', "TEXT NOT NULL DEFAULT '[]'");
  addApptCol('start_at', "TEXT DEFAULT ''");
  addApptCol('end_at', "TEXT DEFAULT ''");
  addApptCol('is_all_day', 'INTEGER NOT NULL DEFAULT 0');
  addApptCol('person_name', "TEXT DEFAULT ''");
  addApptCol('person_phone', "TEXT DEFAULT ''");
  addApptCol('location', "TEXT DEFAULT ''");
  addApptCol('request_id', 'INTEGER REFERENCES client_requests(id) ON DELETE SET NULL');
  addApptCol('reminder_minutes', 'INTEGER NOT NULL DEFAULT 30');

  const apptSql = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'appointments'`).get()?.sql || '';
  if (apptSql.includes("'pending', 'completed'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`
        BEGIN;
        CREATE TABLE appointments_rebuild (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
          request_id INTEGER REFERENCES client_requests(id) ON DELETE SET NULL,
          client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
          employee_id INTEGER REFERENCES users(id),
          title TEXT NOT NULL,
          appointment_type TEXT NOT NULL DEFAULT 'followup',
          appointment_kind TEXT NOT NULL DEFAULT 'meeting',
          staff_ids TEXT NOT NULL DEFAULT '[]',
          scheduled_at TEXT NOT NULL DEFAULT '',
          start_at TEXT DEFAULT '',
          end_at TEXT DEFAULT '',
          is_all_day INTEGER NOT NULL DEFAULT 0,
          person_name TEXT DEFAULT '',
          person_phone TEXT DEFAULT '',
          location TEXT DEFAULT '',
          reminder_minutes INTEGER NOT NULL DEFAULT 30,
          status TEXT NOT NULL DEFAULT 'upcoming' CHECK(status IN ('upcoming', 'pending', 'completed', 'postponed', 'cancelled')),
          approval_status TEXT NOT NULL DEFAULT 'pending',
          approved_until TEXT,
          notes TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO appointments_rebuild (id, property_id, client_id, employee_id, title, appointment_type, scheduled_at, status, approval_status, approved_until, notes, created_at)
        SELECT id, property_id, client_id, employee_id, title, appointment_type, scheduled_at, status, approval_status, approved_until, notes, created_at FROM appointments;
        DROP TABLE appointments;
        ALTER TABLE appointments_rebuild RENAME TO appointments;
        COMMIT;
      `);
    } catch (e) { db.exec('ROLLBACK;'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON;'); }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS gov_transaction_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO gov_transaction_types (name, is_active, sort_order) VALUES
      ('الترخيص التجاري', 1, 1),
      ('ترخيص الإطفاء', 1, 2),
      ('تجديد إقامات الموظفين', 1, 3),
      ('أذونات العمل', 1, 4),
      ('التراخيص والمعاملات الحكومية الأخرى', 1, 5);

    CREATE TABLE IF NOT EXISTS gov_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      type_id INTEGER REFERENCES gov_transaction_types(id) ON DELETE SET NULL,
      type_name TEXT DEFAULT '',
      reference_number TEXT DEFAULT '',
      issue_date TEXT NOT NULL DEFAULT '',
      expiry_date TEXT NOT NULL,
      assigned_user_ids TEXT NOT NULL DEFAULT '[]',
      supervisor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reminder_days TEXT NOT NULL DEFAULT '[30,14,7,3,1]',
      yellow_days INTEGER NOT NULL DEFAULT 30,
      red_days INTEGER NOT NULL DEFAULT 7,
      notes TEXT DEFAULT '',
      attachments_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gov_renewal_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES gov_transactions(id) ON DELETE CASCADE,
      old_issue_date TEXT DEFAULT '',
      old_expiry_date TEXT DEFAULT '',
      new_issue_date TEXT DEFAULT '',
      new_expiry_date TEXT DEFAULT '',
      attachments_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT DEFAULT '',
      renewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      renewed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const orderedSiteNatures = [
    'شارع واحد',
    'شارع وسكة جانبية',
    'شارع وسكة خلفية',
    'بطن وظهر',
    'زاوية شارعين',
    'زاوية',
    'ثلاث واجهات',
    'ثلاث شوارع',
    'أخرى',
  ];
  const upsertSn = db.prepare(`
    INSERT INTO site_natures (name, sort_order, is_active) VALUES (?, ?, 1)
    ON CONFLICT(name) DO UPDATE SET sort_order = excluded.sort_order, is_active = 1
  `);
  orderedSiteNatures.forEach((name, idx) => upsertSn.run(name, idx + 1));
  db.prepare(`UPDATE site_natures SET is_active = 0 WHERE name = 'رأس'`).run();

  if (db.prepare('SELECT COUNT(*) AS cnt FROM our_staff').get().cnt === 0) {
    const activeUsers = db.prepare('SELECT full_name, phone FROM users WHERE is_active = 1').all();
    const insStaff = db.prepare('INSERT INTO our_staff (full_name, phone, is_active) VALUES (?, ?, 1)');
    for (const u of activeUsers) {
      if (u.full_name) insStaff.run(u.full_name, u.phone || '');
    }
  }

  // Safe migrations for property_types (custom types builder & ordering)
  const ptCols = db.prepare(`PRAGMA table_info(property_types)`).all().map((c) => c.name);
  if (!ptCols.includes('value_key')) db.exec(`ALTER TABLE property_types ADD COLUMN value_key TEXT DEFAULT '';`);
  if (!ptCols.includes('icon_name')) db.exec(`ALTER TABLE property_types ADD COLUMN icon_name TEXT DEFAULT 'Building2';`);
  if (!ptCols.includes('sort_order')) db.exec(`ALTER TABLE property_types ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;`);
  if (!ptCols.includes('is_active')) db.exec(`ALTER TABLE property_types ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;`);
  if (!ptCols.includes('is_system')) db.exec(`ALTER TABLE property_types ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0;`);
  if (!ptCols.includes('show_group3')) db.exec(`ALTER TABLE property_types ADD COLUMN show_group3 INTEGER NOT NULL DEFAULT 1;`);
  if (!ptCols.includes('show_group4')) db.exec(`ALTER TABLE property_types ADD COLUMN show_group4 INTEGER NOT NULL DEFAULT 1;`);
  if (!ptCols.includes('enable_revenue')) db.exec(`ALTER TABLE property_types ADD COLUMN enable_revenue INTEGER NOT NULL DEFAULT 0;`);
  if (!ptCols.includes('custom_fields_config')) db.exec(`ALTER TABLE property_types ADD COLUMN custom_fields_config TEXT DEFAULT '[]';`);

  // Seed default locations & property_types if empty
  if (db.prepare('SELECT COUNT(*) AS cnt FROM locations').get().cnt === 0) {
    const insLoc = db.prepare('INSERT OR IGNORE INTO locations (governorate, area, area_code) VALUES (?, ?, ?)');
    insLoc.run('حولي', 'السالمية', 'SLM');
    insLoc.run('حولي', 'حولي', 'HAW');
    insLoc.run('حولي', 'الجابرية', 'JAB');
    insLoc.run('العاصمة', 'السرة', 'SRH');
    insLoc.run('العاصمة', 'قرطبة', 'QRT');
    insLoc.run('مبارك الكبير', 'أبو فطيرة', 'ABF');
  }

  const coreTypes = [
    { name: 'أرض فضاء', code: 'L', short_code: 'LND', value_key: 'land', icon_name: 'Map', sort_order: 1, show_group3: 1, show_group4: 1, enable_revenue: 0 },
    { name: 'بيت', code: 'V', short_code: 'RES', value_key: 'villa', icon_name: 'Home', sort_order: 2, show_group3: 1, show_group4: 1, enable_revenue: 0 },
    { name: 'عمارة استثمارية', code: 'B', short_code: 'INV', value_key: 'investment_building', icon_name: 'Building2', sort_order: 4, show_group3: 1, show_group4: 1, enable_revenue: 1 },
    { name: 'مجمع تجاري', code: 'CC', short_code: 'CMP', value_key: 'commercial_complex', icon_name: 'Building', sort_order: 5, show_group3: 1, show_group4: 1, enable_revenue: 1 },
    { name: 'شقة تمليك', code: 'A', short_code: 'APT', value_key: 'ownership_apartment', icon_name: 'DoorOpen', sort_order: 6, show_group3: 0, show_group4: 1, enable_revenue: 1 },
    { name: 'محل تجاري', code: 'S', short_code: 'SHP', value_key: 'shop', icon_name: 'Store', sort_order: 7, show_group3: 0, show_group4: 1, enable_revenue: 1 },
    { name: 'مكتب تجاري', code: 'O', short_code: 'OFC', value_key: 'office', icon_name: 'Briefcase', sort_order: 8, show_group3: 0, show_group4: 1, enable_revenue: 1 },
    { name: 'شالية', code: 'CH', short_code: 'CHL', value_key: 'chalet', icon_name: 'Waves', sort_order: 3, show_group3: 1, show_group4: 1, enable_revenue: 0 },
  ];
  for (const ct of coreTypes) {
    const existingByCode = db.prepare('SELECT id FROM property_types WHERE code = ?').get(ct.code);
    if (existingByCode) {
      db.prepare(`
        UPDATE property_types
        SET name = ?, short_code = ?, value_key = ?, icon_name = ?, sort_order = ?, is_active = 1, is_system = 1,
            show_group3 = ?, show_group4 = ?, enable_revenue = ?
        WHERE id = ?
      `).run(ct.name, ct.short_code, ct.value_key, ct.icon_name, ct.sort_order, ct.show_group3, ct.show_group4, ct.enable_revenue, existingByCode.id);
    } else {
      db.prepare(`
        INSERT OR IGNORE INTO property_types (name, code, short_code, value_key, icon_name, sort_order, is_active, is_system, show_group3, show_group4, enable_revenue)
        VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)
      `).run(ct.name, ct.code, ct.short_code, ct.value_key, ct.icon_name, ct.sort_order, ct.show_group3, ct.show_group4, ct.enable_revenue);
    }
  }
  db.exec(`UPDATE property_types SET is_active = 0 WHERE code IN ('H', 'CB', 'I', 'CP') AND is_system = 0;`);

  // Database-level Mandatory Validation Triggers (CHECK Constraints on INSERT/UPDATE)
  db.exec(`
    DROP TRIGGER IF EXISTS trg_clients_validate_insert;
    DROP TRIGGER IF EXISTS trg_clients_validate_update;

    CREATE TRIGGER IF NOT EXISTS trg_clients_validate_insert
    BEFORE INSERT ON clients
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN NEW.full_name IS NULL OR length(trim(NEW.full_name)) < 5 OR instr(trim(NEW.full_name), ' ') = 0
          THEN RAISE(ABORT, 'DB_VALIDATION: اسم العميل يجب أن يكون ثنائياً (كلمتين على الأقل)')
        WHEN NEW.phone IS NULL OR length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]')
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.secondary_phone IS NOT NULL AND length(trim(NEW.secondary_phone)) > 0
             AND (length(NEW.secondary_phone) != 8 OR NOT (NEW.secondary_phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.secondary_phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.address IS NULL OR length(trim(NEW.address)) < 6
          THEN RAISE(ABORT, 'DB_VALIDATION: عنوان العميل مطلوب وبحد أدنى 6 أحرف')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_clients_validate_update
    BEFORE UPDATE ON clients
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN NEW.full_name IS NULL OR length(trim(NEW.full_name)) < 5 OR instr(trim(NEW.full_name), ' ') = 0
          THEN RAISE(ABORT, 'DB_VALIDATION: اسم العميل يجب أن يكون ثنائياً (كلمتين على الأقل)')
        WHEN NEW.phone IS NULL OR length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]')
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.secondary_phone IS NOT NULL AND length(trim(NEW.secondary_phone)) > 0
             AND (length(NEW.secondary_phone) != 8 OR NOT (NEW.secondary_phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.secondary_phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.address IS NULL OR length(trim(NEW.address)) < 6
          THEN RAISE(ABORT, 'DB_VALIDATION: عنوان العميل مطلوب وبحد أدنى 6 أحرف')
      END;
    END;

    DROP TRIGGER IF EXISTS trg_properties_validate_insert;
    DROP TRIGGER IF EXISTS trg_properties_validate_update;

    CREATE TRIGGER IF NOT EXISTS trg_properties_validate_insert
    BEFORE INSERT ON properties
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN NEW.is_draft = 0 AND (NEW.governorate IS NULL OR length(trim(NEW.governorate)) = 0)
          THEN RAISE(ABORT, 'DB_VALIDATION: المحافظة مطلوبة')
        WHEN NEW.is_draft = 0 AND (NEW.area IS NULL OR length(trim(NEW.area)) = 0)
          THEN RAISE(ABORT, 'DB_VALIDATION: المنطقة مطلوبة')
        WHEN NEW.owner_phone_override IS NOT NULL AND length(trim(NEW.owner_phone_override)) > 0
             AND (length(NEW.owner_phone_override) != 8 OR NOT (NEW.owner_phone_override GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.owner_phone_override GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.assigned_agent_phone IS NOT NULL AND length(trim(NEW.assigned_agent_phone)) > 0
             AND (length(NEW.assigned_agent_phone) != 8 OR NOT (NEW.assigned_agent_phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.assigned_agent_phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.coop_broker_phone IS NOT NULL AND length(trim(NEW.coop_broker_phone)) > 0
             AND (length(NEW.coop_broker_phone) != 8 OR NOT (NEW.coop_broker_phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.coop_broker_phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.assigned_agent_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM our_staff WHERE id = NEW.assigned_agent_id)
          THEN RAISE(ABORT, 'DB_VALIDATION: رقم الهاتف غير مسجل ضمن موظفي شركة فيلا')
        WHEN NEW.is_draft = 0 AND NEW.source_type = 'cooperating_office'
             AND (NEW.cooperating_office_id IS NULL OR NOT EXISTS (SELECT 1 FROM cooperating_offices WHERE id = NEW.cooperating_office_id))
          THEN RAISE(ABORT, 'DB_VALIDATION: رقم الهاتف غير مسجل ضمن المكتب العقاري المتعاون المحدد')
        WHEN NEW.is_draft = 0 AND NEW.source_type = 'external_broker'
             AND (NEW.external_broker_id IS NULL OR NOT EXISTS (SELECT 1 FROM external_brokers WHERE id = NEW.external_broker_id))
          THEN RAISE(ABORT, 'DB_VALIDATION: رقم الهاتف غير مسجل ضمن قائمة المسوقين الخارجيين')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_properties_validate_update
    BEFORE UPDATE ON properties
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN NEW.is_draft = 0 AND (NEW.governorate IS NULL OR length(trim(NEW.governorate)) = 0)
          THEN RAISE(ABORT, 'DB_VALIDATION: المحافظة مطلوبة')
        WHEN NEW.is_draft = 0 AND (NEW.area IS NULL OR length(trim(NEW.area)) = 0)
          THEN RAISE(ABORT, 'DB_VALIDATION: المنطقة مطلوبة')
        WHEN NEW.owner_phone_override IS NOT NULL AND length(trim(NEW.owner_phone_override)) > 0
             AND (length(NEW.owner_phone_override) != 8 OR NOT (NEW.owner_phone_override GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.owner_phone_override GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.assigned_agent_phone IS NOT NULL AND length(trim(NEW.assigned_agent_phone)) > 0
             AND (length(NEW.assigned_agent_phone) != 8 OR NOT (NEW.assigned_agent_phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.assigned_agent_phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.coop_broker_phone IS NOT NULL AND length(trim(NEW.coop_broker_phone)) > 0
             AND (length(NEW.coop_broker_phone) != 8 OR NOT (NEW.coop_broker_phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.coop_broker_phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
          THEN RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط')
        WHEN NEW.assigned_agent_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM our_staff WHERE id = NEW.assigned_agent_id)
          THEN RAISE(ABORT, 'DB_VALIDATION: رقم الهاتف غير مسجل ضمن موظفي شركة فيلا')
        WHEN NEW.is_draft = 0 AND NEW.source_type = 'cooperating_office'
             AND (NEW.cooperating_office_id IS NULL OR NOT EXISTS (SELECT 1 FROM cooperating_offices WHERE id = NEW.cooperating_office_id))
          THEN RAISE(ABORT, 'DB_VALIDATION: رقم الهاتف غير مسجل ضمن المكتب العقاري المتعاون المحدد')
        WHEN NEW.is_draft = 0 AND NEW.source_type = 'external_broker'
             AND (NEW.external_broker_id IS NULL OR NOT EXISTS (SELECT 1 FROM external_brokers WHERE id = NEW.external_broker_id))
          THEN RAISE(ABORT, 'DB_VALIDATION: رقم الهاتف غير مسجل ضمن قائمة المسوقين الخارجيين')
      END;
    END;

    DROP TRIGGER IF EXISTS trg_requests_validate_insert;
    CREATE TRIGGER IF NOT EXISTS trg_requests_validate_insert
    BEFORE INSERT ON client_requests
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN COALESCE(NEW.is_draft, 0) = 0 AND COALESCE(NEW.all_kuwait, 0) = 0
             AND (NEW.preferred_areas IS NULL OR trim(NEW.preferred_areas) = '' OR trim(NEW.preferred_areas) = '[]')
          THEN RAISE(ABORT, 'DB_VALIDATION: يجب تحديد منطقة مطلوبة واحدة على الأقل أو اختيار جميع مناطق الكويت')
        WHEN NEW.budget_min IS NOT NULL AND NEW.budget_max IS NOT NULL AND NEW.budget_min > NEW.budget_max
          THEN RAISE(ABORT, 'DB_VALIDATION: الحد الأدنى للميزانية لا يمكن أن يتجاوز الحد الأعلى')
        WHEN NEW.min_area_sqm IS NOT NULL AND NEW.max_area_sqm IS NOT NULL AND NEW.min_area_sqm > NEW.max_area_sqm
          THEN RAISE(ABORT, 'DB_VALIDATION: الحد الأدنى للمساحة لا يمكن أن يتجاوز الحد الأعلى')
        WHEN NEW.source_type = 'cooperating_office' AND NEW.approval_status = 'approved' AND NEW.approved_by IS NULL
          THEN RAISE(ABORT, 'DB_VALIDATION: طلبات المكاتب المتعاونة تتطلب اعتماد المدير')
        WHEN NEW.assigned_staff_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM our_staff WHERE id = NEW.assigned_staff_id)
          THEN RAISE(ABORT, 'DB_VALIDATION: الموظف المسؤول غير مسجل ضمن موظفي شركة فيلا')
      END;
    END;

    DROP TRIGGER IF EXISTS trg_our_staff_phone_insert;
    DROP TRIGGER IF EXISTS trg_our_staff_phone_update;
    CREATE TRIGGER IF NOT EXISTS trg_our_staff_phone_insert
    BEFORE INSERT ON our_staff
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;
    CREATE TRIGGER IF NOT EXISTS trg_our_staff_phone_update
    BEFORE UPDATE ON our_staff
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;

    DROP TRIGGER IF EXISTS trg_external_brokers_phone_insert;
    DROP TRIGGER IF EXISTS trg_external_brokers_phone_update;
    CREATE TRIGGER IF NOT EXISTS trg_external_brokers_phone_insert
    BEFORE INSERT ON external_brokers
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;
    CREATE TRIGGER IF NOT EXISTS trg_external_brokers_phone_update
    BEFORE UPDATE ON external_brokers
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;

    DROP TRIGGER IF EXISTS trg_requests_validate_update;
    CREATE TRIGGER IF NOT EXISTS trg_requests_validate_update
    BEFORE UPDATE ON client_requests
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN COALESCE(NEW.is_draft, 0) = 0 AND COALESCE(NEW.all_kuwait, 0) = 0
             AND (NEW.preferred_areas IS NULL OR trim(NEW.preferred_areas) = '' OR trim(NEW.preferred_areas) = '[]')
          THEN RAISE(ABORT, 'DB_VALIDATION: يجب تحديد منطقة مطلوبة واحدة على الأقل أو اختيار جميع مناطق الكويت')
        WHEN NEW.budget_min IS NOT NULL AND NEW.budget_max IS NOT NULL AND NEW.budget_min > NEW.budget_max
          THEN RAISE(ABORT, 'DB_VALIDATION: الحد الأدنى للميزانية لا يمكن أن يتجاوز الحد الأعلى')
        WHEN NEW.min_area_sqm IS NOT NULL AND NEW.max_area_sqm IS NOT NULL AND NEW.min_area_sqm > NEW.max_area_sqm
          THEN RAISE(ABORT, 'DB_VALIDATION: الحد الأدنى للمساحة لا يمكن أن يتجاوز الحد الأعلى')
        WHEN OLD.request_code IS NOT NULL AND (NEW.request_code IS NULL OR NEW.request_code != OLD.request_code)
          THEN RAISE(ABORT, 'DB_VALIDATION: لا يمكن تغيير رقم الطلب بعد إصداره')
        WHEN NEW.source_type = 'cooperating_office' AND NEW.approval_status = 'approved' AND NEW.approved_by IS NULL
          THEN RAISE(ABORT, 'DB_VALIDATION: طلبات المكاتب المتعاونة تتطلب اعتماد المدير')
        WHEN NEW.assigned_staff_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM our_staff WHERE id = NEW.assigned_staff_id)
          THEN RAISE(ABORT, 'DB_VALIDATION: الموظف المسؤول غير مسجل ضمن موظفي شركة فيلا')
      END;
    END;

    DROP TRIGGER IF EXISTS trg_our_staff_phone_insert;
    DROP TRIGGER IF EXISTS trg_our_staff_phone_update;
    CREATE TRIGGER IF NOT EXISTS trg_our_staff_phone_insert
    BEFORE INSERT ON our_staff
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;
    CREATE TRIGGER IF NOT EXISTS trg_our_staff_phone_update
    BEFORE UPDATE ON our_staff
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;

    DROP TRIGGER IF EXISTS trg_external_brokers_phone_insert;
    DROP TRIGGER IF EXISTS trg_external_brokers_phone_update;
    CREATE TRIGGER IF NOT EXISTS trg_external_brokers_phone_insert
    BEFORE INSERT ON external_brokers
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;
    CREATE TRIGGER IF NOT EXISTS trg_external_brokers_phone_update
    BEFORE UPDATE ON external_brokers
    FOR EACH ROW
    WHEN NEW.phone IS NOT NULL AND length(trim(NEW.phone)) > 0
      AND (length(NEW.phone) != 8 OR NOT (NEW.phone GLOB '[2569][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR NEW.phone GLOB '41[0-9][0-9][0-9][0-9][0-9][0-9]'))
    BEGIN
      SELECT RAISE(ABORT, 'DB_VALIDATION: يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط');
    END;
  `);
}

/**
 * Client Requests module migration (طلبات عملاء المكتب).
 * - Rebuilds client_requests without data loss (relaxed client_id, extended statuses, new columns).
 * - Adds request-scoped logs (presented properties + follow-up/contact log) and the REQ sequence.
 * - Back-fills REQ-xxxx numbers for existing finalized requests (no deletion or replacement of data).
 */
function migrateClientRequestsModule() {
  const tableSql = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'client_requests'`).get()?.sql || '';
  const needsRebuild = !tableSql.includes(`'paused'`);

  if (needsRebuild) {
    const oldCols = db.prepare('PRAGMA table_info(client_requests)').all().map((c) => c.name);
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN;');
      db.exec('DROP TABLE IF EXISTS client_requests_rebuild;');
      db.exec(`
        CREATE TABLE client_requests_rebuild (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          request_code TEXT UNIQUE,
          is_draft INTEGER NOT NULL DEFAULT 0,
          client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
          client_name_text TEXT DEFAULT '',
          client_phone_text TEXT DEFAULT '',
          client_notes TEXT DEFAULT '',
          operation_type TEXT NOT NULL CHECK(operation_type IN ('buy', 'rent', 'sale', 'exchange', 'other')),
          property_type TEXT NOT NULL,
          preferred_governorates TEXT NOT NULL DEFAULT '[]',
          preferred_areas TEXT NOT NULL DEFAULT '[]',
          area_blocks TEXT NOT NULL DEFAULT '{}',
          all_kuwait INTEGER NOT NULL DEFAULT 0,
          budget_min REAL,
          budget_max REAL,
          budget_mode TEXT NOT NULL DEFAULT 'strict' CHECK(budget_mode IN ('strict', 'flex', 'open')),
          budget_flex_pct REAL DEFAULT 0,
          rent_period TEXT DEFAULT 'monthly',
          min_area_sqm REAL,
          max_area_sqm REAL,
          specs_json TEXT NOT NULL DEFAULT '{}',
          notes TEXT DEFAULT '',
          internal_notes TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'negotiating', 'paused', 'fulfilled', 'cancelled', 'matched', 'closed')),
          approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('approved', 'pending', 'rejected', 'needs_info')),
          approval_note TEXT DEFAULT '',
          approved_by INTEGER REFERENCES users(id),
          approved_at TEXT,
          source_type TEXT NOT NULL DEFAULT 'direct_office' CHECK(source_type IN ('direct_office', 'cooperating_office', 'external_broker')),
          cooperating_office_id INTEGER REFERENCES cooperating_offices(id) ON DELETE SET NULL,
          coop_person_name TEXT DEFAULT '',
          coop_person_phone TEXT DEFAULT '',
          external_broker_id INTEGER REFERENCES external_brokers(id) ON DELETE SET NULL,
          assigned_staff_id INTEGER REFERENCES our_staff(id),
          transfer_to_staff_id INTEGER REFERENCES our_staff(id),
          transfer_requested_by INTEGER REFERENCES users(id),
          transfer_reason TEXT DEFAULT '',
          next_followup_date TEXT,
          last_confirmed_at TEXT,
          fulfilled_property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
          fulfilled_date TEXT,
          fulfilled_price REAL,
          fulfilled_deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
          submit_token TEXT UNIQUE,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          is_deleted INTEGER NOT NULL DEFAULT 0,
          deleted_at TEXT,
          deleted_by INTEGER REFERENCES users(id)
        );
      `);
      const copyCols = ['id', 'client_id', 'operation_type', 'property_type', 'preferred_governorates', 'preferred_areas',
        'budget_min', 'budget_max', 'min_area_sqm', 'notes', 'status', 'created_by', 'created_at', 'is_deleted', 'deleted_at', 'deleted_by']
        .filter((c) => oldCols.includes(c));
      db.exec(`
        INSERT INTO client_requests_rebuild (${copyCols.join(', ')}, updated_at)
        SELECT ${copyCols.join(', ')}, created_at FROM client_requests;
      `);
      db.exec('DROP TABLE client_requests;');
      db.exec('ALTER TABLE client_requests_rebuild RENAME TO client_requests;');
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_client_requests_status ON client_requests(status, approval_status, is_draft);
    CREATE INDEX IF NOT EXISTS idx_client_requests_client ON client_requests(client_id);

    CREATE TABLE IF NOT EXISTS client_request_sequence (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      prefix TEXT NOT NULL DEFAULT 'REQ',
      last_number INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO client_request_sequence (id, prefix, last_number) VALUES (1, 'REQ', 0);

    CREATE TABLE IF NOT EXISTS client_request_presented (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK(channel IN ('whatsapp', 'call', 'meeting', 'viewing', 'other')),
      delivery_confirmed INTEGER NOT NULL DEFAULT 0,
      feedback TEXT CHECK(feedback IS NULL OR feedback IN ('liked', 'disliked', 'wants_viewing')),
      feedback_reason TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      presented_by INTEGER REFERENCES users(id),
      presented_at TEXT NOT NULL DEFAULT (datetime('now')),
      feedback_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_crp_request ON client_request_presented(request_id, property_id);

    CREATE TABLE IF NOT EXISTS client_request_followups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('call', 'whatsapp', 'meeting', 'followup', 'note')),
      summary TEXT NOT NULL,
      result TEXT DEFAULT '',
      delivery_confirmed INTEGER NOT NULL DEFAULT 0,
      next_followup_date TEXT,
      staff_id INTEGER REFERENCES our_staff(id),
      user_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_crf_request ON client_request_followups(request_id);
  `);

  // Cooperating-office portal users: link a user account to its office (server-side data isolation)
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('cooperating_office_id')) {
    db.exec('ALTER TABLE users ADD COLUMN cooperating_office_id INTEGER REFERENCES cooperating_offices(id);');
  }

  db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value, label, category)
    VALUES ('default_external_request_staff_id', '', 'الموظف المسؤول افتراضياً عن طلبات المكاتب والمسوقين الخارجيين', 'requests')
  `).run();
  db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value, label, category)
    VALUES ('request_confirm_days', '30', 'عدد الأيام لطلب تأكيد استمرار طلب العميل', 'requests')
  `).run();

  // Back-fill request numbers for existing finalized requests (oldest first), never touching drafts
  const unnumbered = db.prepare(`
    SELECT id FROM client_requests WHERE request_code IS NULL AND COALESCE(is_draft, 0) = 0 ORDER BY id ASC
  `).all();
  if (unnumbered.length > 0) {
    const seq = db.prepare('SELECT last_number FROM client_request_sequence WHERE id = 1').get();
    let next = seq ? seq.last_number : 0;
    const setCode = db.prepare('UPDATE client_requests SET request_code = ? WHERE id = ?');
    for (const row of unnumbered) {
      let candidate;
      do {
        next += 1;
        candidate = `REQ-${String(next).padStart(4, '0')}`;
      } while (db.prepare('SELECT id FROM client_requests WHERE request_code = ?').get(candidate));
      setCode.run(candidate, row.id);
    }
    db.prepare('UPDATE client_request_sequence SET last_number = ? WHERE id = 1').run(next);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS managed_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_key TEXT NOT NULL,
      value TEXT NOT NULL,
      label TEXT NOT NULL,
      extra_json TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(list_key, value)
    );

    CREATE TABLE IF NOT EXISTS managed_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      governorate TEXT NOT NULL,
      area TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      lat REAL,
      lng REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(governorate, area)
    );

    CREATE TABLE IF NOT EXISTS custom_field_definitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('property', 'request')),
      property_type TEXT NOT NULL DEFAULT 'all',
      field_key TEXT NOT NULL,
      label TEXT NOT NULL,
      field_type TEXT NOT NULL DEFAULT 'text',
      options_json TEXT NOT NULL DEFAULT '[]',
      is_required INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      is_system INTEGER NOT NULL DEFAULT 0,
      searchable INTEGER NOT NULL DEFAULT 0,
      reportable INTEGER NOT NULL DEFAULT 0,
      matchable INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(entity_type, property_type, field_key)
    );

    CREATE TABLE IF NOT EXISTS message_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK(category IN ('whatsapp', 'property_offer', 'client_request', 'login_credentials')),
      name TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS print_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      config_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_managed_lists_key ON managed_lists(list_key, sort_order);
    CREATE INDEX IF NOT EXISTS idx_managed_locations_gov ON managed_locations(governorate, sort_order);
    CREATE INDEX IF NOT EXISTS idx_custom_fields_entity ON custom_field_definitions(entity_type, property_type, sort_order);

    CREATE TABLE IF NOT EXISTS system_backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      backup_code TEXT NOT NULL UNIQUE,
      backup_type TEXT NOT NULL CHECK(backup_type IN ('full', 'partial')),
      sections_json TEXT NOT NULL DEFAULT '[]',
      record_counts_json TEXT NOT NULL DEFAULT '{}',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      checksum_sha256 TEXT NOT NULL,
      encrypted_payload TEXT NOT NULL,
      storage_location TEXT NOT NULL DEFAULT 'database',
      status TEXT NOT NULL DEFAULT 'verified' CHECK(status IN ('verified', 'failed')),
      is_pre_restore INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS backup_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      auto_enabled INTEGER NOT NULL DEFAULT 0,
      schedule_type TEXT NOT NULL DEFAULT 'daily',
      custom_days INTEGER NOT NULL DEFAULT 7,
      max_backups INTEGER NOT NULL DEFAULT 10,
      retention_days INTEGER NOT NULL DEFAULT 30,
      storage_location TEXT NOT NULL DEFAULT 'database',
      last_run_at TEXT,
      last_status TEXT NOT NULL DEFAULT '',
      last_message TEXT NOT NULL DEFAULT '',
      last_backup_code TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT OR IGNORE INTO backup_settings (id, auto_enabled, schedule_type, custom_days, max_backups, retention_days, storage_location)
    VALUES (1, 0, 'daily', 7, 10, 30, 'database');

    CREATE TABLE IF NOT EXISTS property_price_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL,
      old_price REAL,
      new_price REAL,
      changed_by INTEGER,
      changed_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pm_user_preferences (
      user_id INTEGER PRIMARY KEY,
      saved_searches_json TEXT NOT NULL DEFAULT '[]',
      view_prefs_json TEXT NOT NULL DEFAULT '{}',
      recent_viewed_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shared_offer_bundles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL DEFAULT '',
      property_ids_json TEXT NOT NULL DEFAULT '[]',
      client_feedback_json TEXT NOT NULL DEFAULT '{}',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const propColsPm = db.prepare('PRAGMA table_info(properties)').all().map((c) => c.name);
  for (const [col, def] of [
    ['is_deleted', 'INTEGER NOT NULL DEFAULT 0'],
    ['deleted_at', 'TEXT'],
    ['deleted_by', 'INTEGER'],
    ['is_archived', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_favorite', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_pinned', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (!propColsPm.includes(col)) db.exec(`ALTER TABLE properties ADD COLUMN ${col} ${def};`);
  }

  const reqColsPm = db.prepare('PRAGMA table_info(client_requests)').all().map((c) => c.name);
  for (const [col, def] of [
    ['is_deleted', 'INTEGER NOT NULL DEFAULT 0'],
    ['deleted_at', 'TEXT'],
    ['deleted_by', 'INTEGER'],
    ['is_archived', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_favorite', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_pinned', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (!reqColsPm.includes(col)) db.exec(`ALTER TABLE client_requests ADD COLUMN ${col} ${def};`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS acc_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK(kind IN ('expense', 'revenue', 'receipt_reason', 'payment_method')),
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_system INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(kind, name)
    );

    CREATE TABLE IF NOT EXISTS acc_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK(account_type IN ('cash', 'bank')),
      bank_name TEXT NOT NULL DEFAULT '',
      account_number TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      current_balance REAL NOT NULL DEFAULT 0,
      actual_balance REAL,
      last_reconciled_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_account_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_account_id INTEGER NOT NULL,
      to_account_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      transfer_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_deals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deal_code TEXT NOT NULL UNIQUE,
      property_id INTEGER,
      property_code TEXT NOT NULL DEFAULT '',
      is_external_deal INTEGER NOT NULL DEFAULT 0,
      property_type TEXT NOT NULL DEFAULT '',
      operation_type TEXT NOT NULL DEFAULT 'sale',
      area TEXT NOT NULL DEFAULT '',
      property_summary TEXT NOT NULL DEFAULT '',
      deal_date TEXT NOT NULL,
      deal_value REAL NOT NULL DEFAULT 0,
      commission_mode TEXT NOT NULL DEFAULT 'percent',
      commission_rate REAL NOT NULL DEFAULT 1,
      total_commission REAL NOT NULL DEFAULT 0,
      villa_share_mode TEXT NOT NULL DEFAULT 'percent',
      villa_share_value REAL NOT NULL DEFAULT 100,
      villa_share_amount REAL NOT NULL DEFAULT 0,
      parties_json TEXT NOT NULL DEFAULT '[]',
      collected_by TEXT NOT NULL DEFAULT 'villa',
      received_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'confirmed',
      notes TEXT NOT NULL DEFAULT '',
      attachments_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_revenues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rev_code TEXT NOT NULL UNIQUE,
      category_id INTEGER,
      category_name TEXT NOT NULL,
      deal_id INTEGER,
      amount REAL NOT NULL DEFAULT 0,
      received_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'received' CHECK(status IN ('received', 'partial', 'due')),
      rev_date TEXT NOT NULL,
      payer_name TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'تحويل بنكي',
      account_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exp_code TEXT NOT NULL UNIQUE,
      category_id INTEGER,
      category_name TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'paid' CHECK(status IN ('paid', 'due', 'partial')),
      exp_date TEXT NOT NULL,
      beneficiary_name TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'نقدي',
      account_id INTEGER,
      is_recurring INTEGER NOT NULL DEFAULT 0,
      recurring_day INTEGER,
      next_due_date TEXT,
      attachment_url TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_receivables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rec_code TEXT NOT NULL UNIQUE,
      direction TEXT NOT NULL CHECK(direction IN ('receivable', 'payable')),
      party_type TEXT NOT NULL,
      party_id INTEGER,
      party_name TEXT NOT NULL,
      deal_id INTEGER,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'partial', 'settled')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_code TEXT NOT NULL UNIQUE,
      voucher_type TEXT NOT NULL CHECK(voucher_type IN ('receipt', 'payment')),
      voucher_date TEXT NOT NULL,
      party_name TEXT NOT NULL,
      amount REAL NOT NULL,
      amount_words TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      category_name TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'نقدي',
      account_id INTEGER NOT NULL,
      deal_id INTEGER,
      receivable_id INTEGER,
      revenue_id INTEGER,
      expense_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      issuer_name TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emp_code TEXT NOT NULL UNIQUE,
      staff_id INTEGER,
      full_name TEXT NOT NULL,
      job_title TEXT NOT NULL DEFAULT '',
      hire_date TEXT NOT NULL DEFAULT '',
      base_salary REAL NOT NULL DEFAULT 0,
      allowances REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'تحويل بنكي',
      employment_status TEXT NOT NULL DEFAULT 'active',
      salary_eligibility TEXT NOT NULL DEFAULT 'eligible',
      stop_from TEXT,
      stop_to TEXT,
      notes TEXT NOT NULL DEFAULT '',
      salary_history_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS acc_payroll_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_key TEXT NOT NULL,
      employee_id INTEGER NOT NULL,
      employee_name TEXT NOT NULL,
      base_salary REAL NOT NULL DEFAULT 0,
      allowances REAL NOT NULL DEFAULT 0,
      bonuses REAL NOT NULL DEFAULT 0,
      deductions REAL NOT NULL DEFAULT 0,
      net_due REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      paid_date TEXT,
      payment_method TEXT NOT NULL DEFAULT 'تحويل بنكي',
      account_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(month_key, employee_id)
    );

    CREATE TABLE IF NOT EXISTS acc_monthly_closings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_key TEXT NOT NULL UNIQUE,
      total_revenues REAL NOT NULL DEFAULT 0,
      total_expenses REAL NOT NULL DEFAULT 0,
      net_profit REAL NOT NULL DEFAULT 0,
      total_balances REAL NOT NULL DEFAULT 0,
      closed_by INTEGER,
      closed_by_name TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      closed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  for (const tbl of ['acc_revenues', 'acc_expenses', 'acc_vouchers']) {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);
    if (!cols.includes('is_cancelled')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN is_cancelled INTEGER NOT NULL DEFAULT 0;`);
    if (!cols.includes('cancel_reason')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';`);
    if (!cols.includes('cancelled_by')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN cancelled_by INTEGER;`);
    if (!cols.includes('cancelled_at')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN cancelled_at TEXT;`);
  }
  const clCols = db.prepare('PRAGMA table_info(acc_monthly_closings)').all().map((c) => c.name);
  const vCols = db.prepare('PRAGMA table_info(acc_vouchers)').all().map((c) => c.name);
  if (!vCols.includes('reference_number')) db.exec(`ALTER TABLE acc_vouchers ADD COLUMN reference_number TEXT NOT NULL DEFAULT '';`);
  if (!vCols.includes('is_collected')) db.exec(`ALTER TABLE acc_vouchers ADD COLUMN is_collected INTEGER NOT NULL DEFAULT 1;`);
  if (!vCols.includes('payroll_run_id')) db.exec(`ALTER TABLE acc_vouchers ADD COLUMN payroll_run_id INTEGER;`);
  const eCols = db.prepare('PRAGMA table_info(acc_employees)').all().map((c) => c.name);
  if (!eCols.includes('phone')) db.exec(`ALTER TABLE acc_employees ADD COLUMN phone TEXT NOT NULL DEFAULT '';`);
  const pCols = db.prepare('PRAGMA table_info(acc_payroll_runs)').all().map((c) => c.name);
  if (!pCols.includes('employee_phone')) db.exec(`ALTER TABLE acc_payroll_runs ADD COLUMN employee_phone TEXT NOT NULL DEFAULT '';`);
  if (!pCols.includes('is_excluded')) db.exec(`ALTER TABLE acc_payroll_runs ADD COLUMN is_excluded INTEGER NOT NULL DEFAULT 0;`);
  if (!clCols.includes('is_closed')) db.exec(`ALTER TABLE acc_monthly_closings ADD COLUMN is_closed INTEGER NOT NULL DEFAULT 1;`);
  if (!clCols.includes('details_json')) db.exec(`ALTER TABLE acc_monthly_closings ADD COLUMN details_json TEXT NOT NULL DEFAULT '{}';`);
  if (!clCols.includes('reopened_by')) db.exec(`ALTER TABLE acc_monthly_closings ADD COLUMN reopened_by INTEGER;`);
  if (!clCols.includes('reopened_at')) db.exec(`ALTER TABLE acc_monthly_closings ADD COLUMN reopened_at TEXT;`);

  const prCols = db.prepare('PRAGMA table_info(acc_payroll_runs)').all().map((c) => c.name);
  if (!prCols.includes('bank_paid_amount')) db.exec(`ALTER TABLE acc_payroll_runs ADD COLUMN bank_paid_amount REAL NOT NULL DEFAULT 0;`);
  if (!prCols.includes('cash_paid_amount')) db.exec(`ALTER TABLE acc_payroll_runs ADD COLUMN cash_paid_amount REAL NOT NULL DEFAULT 0;`);
  if (!prCols.includes('bank_account_id')) db.exec(`ALTER TABLE acc_payroll_runs ADD COLUMN bank_account_id INTEGER;`);
  if (!prCols.includes('cash_account_id')) db.exec(`ALTER TABLE acc_payroll_runs ADD COLUMN cash_account_id INTEGER;`);
}
