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
    { name: 'عمارة استثمارية', code: 'B', short_code: 'INV', value_key: 'investment_building', icon_name: 'Building2', sort_order: 3, show_group3: 1, show_group4: 1, enable_revenue: 1 },
    { name: 'مجمع تجاري', code: 'CC', short_code: 'CMP', value_key: 'commercial_complex', icon_name: 'Building', sort_order: 4, show_group3: 1, show_group4: 1, enable_revenue: 1 },
    { name: 'شقة تمليك', code: 'A', short_code: 'APT', value_key: 'ownership_apartment', icon_name: 'DoorOpen', sort_order: 5, show_group3: 0, show_group4: 1, enable_revenue: 1 },
    { name: 'محل تجاري', code: 'S', short_code: 'SHP', value_key: 'shop', icon_name: 'Store', sort_order: 6, show_group3: 0, show_group4: 1, enable_revenue: 1 },
    { name: 'مكتب تجاري', code: 'O', short_code: 'OFC', value_key: 'office', icon_name: 'Briefcase', sort_order: 7, show_group3: 0, show_group4: 1, enable_revenue: 1 },
    { name: 'شالية', code: 'CH', short_code: 'CHL', value_key: 'chalet', icon_name: 'Waves', sort_order: 8, show_group3: 1, show_group4: 1, enable_revenue: 0 },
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

    CREATE TRIGGER IF NOT EXISTS trg_requests_validate_insert
    BEFORE INSERT ON client_requests
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN NEW.preferred_areas IS NULL OR trim(NEW.preferred_areas) = '' OR trim(NEW.preferred_areas) = '[]'
          THEN RAISE(ABORT, 'DB_VALIDATION: يجب تحديد منطقة مطلوبة واحدة على الأقل')
        WHEN NEW.budget_max IS NULL OR NEW.budget_max <= 0
          THEN RAISE(ABORT, 'DB_VALIDATION: الميزانية القصوى مطلوبة')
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

    CREATE TRIGGER IF NOT EXISTS trg_requests_validate_update
    BEFORE UPDATE ON client_requests
    FOR EACH ROW
    BEGIN
      SELECT CASE
        WHEN NEW.preferred_areas IS NULL OR trim(NEW.preferred_areas) = '' OR trim(NEW.preferred_areas) = '[]'
          THEN RAISE(ABORT, 'DB_VALIDATION: يجب تحديد منطقة مطلوبة واحدة على الأقل')
        WHEN NEW.budget_max IS NULL OR NEW.budget_max <= 0
          THEN RAISE(ABORT, 'DB_VALIDATION: الميزانية القصوى مطلوبة')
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
