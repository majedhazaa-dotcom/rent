import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import { syncMatches, ensureMatchTables, MATCH_SETTING_DEFAULTS, getMatchSettings } from '../utils/opportunityEngine.js';
import {
  OPERATION_TYPES,
  PROPERTY_TYPES,
  FOLLOW_UP_STATUSES,
  SOURCE_TYPES,
  KUWAIT_LOCATIONS,
} from '../../shared/constants.js';
import { APPOINTMENT_KINDS } from '../../shared/appointmentsHelpers.js';
import {
  DEFAULT_GENERAL_SETTINGS,
  DEFAULT_MESSAGE_TEMPLATES,
  DEFAULT_PRINT_CONFIG,
} from '../../shared/generalSettingsDefaults.js';

const router = express.Router();

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

const isInternalOnly = (req, res, next) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'قسم الإعدادات العامة متاح لموظفي شركة فيلا الداخليين فقط' });
  }
  next();
};

const hasSettingPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
  if (user?.effective_permissions?.manage_settings) return true;
  return Boolean(user?.effective_permissions?.[key]);
};

function ensureSeeded() {
  const insSetting = db.prepare('INSERT OR IGNORE INTO system_settings (key, value, label, category) VALUES (?, ?, ?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_GENERAL_SETTINGS)) {
    insSetting.run(k, String(v), k, 'general');
  }

  const listCount = db.prepare('SELECT COUNT(*) AS c FROM managed_lists').get()?.c || 0;
  if (listCount === 0) {
    const insList = db.prepare(
      'INSERT OR IGNORE INTO managed_lists (list_key, value, label, extra_json, sort_order, is_active, is_system) VALUES (?, ?, ?, ?, ?, 1, ?)'
    );
    PROPERTY_TYPES.forEach((t, i) => insList.run('property_types', t.value, t.label, JSON.stringify({ code: t.code, category: t.category }), i + 1, 1));
    OPERATION_TYPES.forEach((o, i) => insList.run('operation_types', o.value, o.label, '{}', i + 1, 1));
    FOLLOW_UP_STATUSES.forEach((s, i) => insList.run('property_statuses', s.value, s.label, JSON.stringify({ color: s.color }), i + 1, 1));
    [
      { value: 'new', label: 'جديد' },
      { value: 'active', label: 'نشط' },
      { value: 'pending_confirm', label: 'بانتظار التأكيد' },
      { value: 'matched', label: 'تمت المطابقة' },
      { value: 'closed', label: 'مغلق' },
    ].forEach((s, i) => insList.run('request_statuses', s.value, s.label, '{}', i + 1, 1));
    ['زاوية', 'بطن وظهر', 'شارع واحد', 'مسبح', 'مصعد', 'سرداب', 'ديوانية', 'تكييف مركزي', 'موقف مظلل'].forEach((sp, i) =>
      insList.run('property_specs', `spec_${i + 1}`, sp, '{}', i + 1, 0)
    );
    SOURCE_TYPES.forEach((s, i) => insList.run('source_types', s.value, s.label, '{}', i + 1, 1));
    APPOINTMENT_KINDS.forEach((a, i) => insList.run('appointment_types', a.value, a.label, '{}', i + 1, 1));

    const roles = db.prepare('SELECT id, name FROM internal_job_roles ORDER BY id ASC').all();
    roles.forEach((r, i) => insList.run('job_titles', String(r.id), r.name, '{}', i + 1, 1));

    const govTypes = db.prepare('SELECT id, name FROM gov_transaction_types ORDER BY id ASC').all();
    govTypes.forEach((g, i) => insList.run('gov_transaction_types', String(g.id), g.name, '{}', i + 1, 1));
  }

  const locCount = db.prepare('SELECT COUNT(*) AS c FROM managed_locations').get()?.c || 0;
  if (locCount === 0) {
    const insLoc = db.prepare('INSERT OR IGNORE INTO managed_locations (governorate, area, sort_order, is_active) VALUES (?, ?, ?, 1)');
    let order = 1;
    for (const [gov, areas] of Object.entries(KUWAIT_LOCATIONS)) {
      for (const area of areas) {
        insLoc.run(gov, area, order++);
      }
    }
  }

  const fieldCount = db.prepare('SELECT COUNT(*) AS c FROM custom_field_definitions').get()?.c || 0;
  if (fieldCount === 0) {
    const insField = db.prepare(
      `INSERT OR IGNORE INTO custom_field_definitions
       (entity_type, property_type, field_key, label, field_type, options_json, is_required, is_visible, is_system, searchable, reportable, matchable, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
    );
    [
      ['property', 'all', 'property_type', 'نوع العقار', 'select', '[]', 1, 1, 1, 1, 1, 1],
      ['property', 'all', 'operation_type', 'نوع العملية', 'select', '[]', 1, 1, 1, 1, 1, 2],
      ['property', 'all', 'governorate', 'المحافظة', 'select', '[]', 1, 1, 1, 1, 1, 3],
      ['property', 'all', 'area', 'المنطقة', 'select', '[]', 1, 1, 1, 1, 1, 4],
      ['property', 'all', 'price', 'السعر', 'number', '[]', 1, 1, 1, 1, 1, 5],
      ['property', 'all', 'area_sqm', 'المساحة (م²)', 'number', '[]', 0, 1, 1, 1, 1, 6],
      ['request', 'all', 'property_type', 'نوع العقار المطلوب', 'select', '[]', 1, 1, 1, 1, 1, 1],
      ['request', 'all', 'governorate', 'المحافظة المطلوبة', 'select', '[]', 1, 1, 1, 1, 1, 2],
      ['request', 'all', 'budget_max', 'الميزانية القصوى', 'number', '[]', 0, 1, 1, 1, 1, 3],
    ].forEach((row) => insField.run(...row));
  }

  const tplCount = db.prepare('SELECT COUNT(*) AS c FROM message_templates').get()?.c || 0;
  if (tplCount === 0) {
    const insTpl = db.prepare(
      'INSERT INTO message_templates (category, name, subject, body, is_default, is_active) VALUES (?, ?, ?, ?, ?, 1)'
    );
    for (const t of DEFAULT_MESSAGE_TEMPLATES) {
      insTpl.run(t.category, t.name, t.subject, t.body, t.is_default);
    }
  }

  const printCount = db.prepare('SELECT COUNT(*) AS c FROM print_templates').get()?.c || 0;
  if (printCount === 0) {
    db.prepare('INSERT INTO print_templates (name, is_default, config_json) VALUES (?, 1, ?)').run(
      'القالب الافتراضي لشركة فيلا',
      JSON.stringify(DEFAULT_PRINT_CONFIG)
    );
  }
}

function getSettingsMap() {
  const rows = db.prepare('SELECT key, value FROM system_settings').all();
  const map = { ...DEFAULT_GENERAL_SETTINGS };
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function upsertSettings(entries) {
  const stmt = db.prepare(`
    INSERT INTO system_settings (key, value, label, category, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `);
  for (const [key, val, category = 'general'] of entries) {
    stmt.run(key, String(val ?? ''), key, category);
  }
}

router.get('/public', requireAuth, (req, res) => {
  ensureSeeded();
  const settings = getSettingsMap();
  const defaultPrint = db.prepare('SELECT * FROM print_templates WHERE is_default = 1 ORDER BY id ASC LIMIT 1').get();
  const lists = db.prepare('SELECT * FROM managed_lists WHERE is_active = 1 ORDER BY list_key, sort_order, id').all()
    .map((l) => ({ ...l, extra_json: parseJson(l.extra_json, {}) }));
  const locations = db.prepare('SELECT * FROM managed_locations WHERE is_active = 1 ORDER BY governorate, sort_order, id').all();
  res.json({
    settings,
    default_print_config: defaultPrint ? { ...DEFAULT_PRINT_CONFIG, ...parseJson(defaultPrint.config_json, {}) } : DEFAULT_PRINT_CONFIG,
    lists,
    locations,
  });
});

router.get('/bootstrap', requireAuth, isInternalOnly, (req, res) => {
  ensureSeeded();
  const settings = getSettingsMap();
  const lists = db.prepare('SELECT * FROM managed_lists ORDER BY list_key, sort_order, id').all()
    .map((l) => ({ ...l, extra_json: parseJson(l.extra_json, {}) }));
  const locations = db.prepare('SELECT * FROM managed_locations ORDER BY governorate, sort_order, id').all();
  const fields = db.prepare('SELECT * FROM custom_field_definitions ORDER BY entity_type, property_type, sort_order, id').all()
    .map((f) => ({ ...f, options_json: parseJson(f.options_json, []) }));
  const templates = db.prepare('SELECT * FROM message_templates ORDER BY category, is_default DESC, id ASC').all();
  const printTemplates = db.prepare('SELECT * FROM print_templates ORDER BY is_default DESC, id ASC').all()
    .map((p) => ({ ...p, config_json: { ...DEFAULT_PRINT_CONFIG, ...parseJson(p.config_json, {}) } }));
  const matchSettings = getMatchSettings();

  res.json({
    settings,
    lists,
    locations,
    fields,
    templates,
    print_templates: printTemplates,
    match_settings: matchSettings,
    match_defaults: Object.fromEntries(Object.entries(MATCH_SETTING_DEFAULTS).map(([k, v]) => [k, v.value])),
    default_print_config: DEFAULT_PRINT_CONFIG,
  });
});

router.put('/company', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_company')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل بيانات الشركة والهوية' });
  ensureSeeded();
  const keys = ['company_name', 'company_name_en', 'company_logo', 'company_address', 'company_phone', 'company_phones', 'company_whatsapp', 'company_email', 'company_website', 'company_license_no'];
  const oldMap = getSettingsMap();
  const oldVals = {};
  const newVals = {};
  const entries = [];
  for (const k of keys) {
    if (req.body?.[k] !== undefined) {
      oldVals[k] = oldMap[k] || '';
      newVals[k] = String(req.body[k]);
      entries.push([k, newVals[k], 'company']);
      if (k === 'company_phones' && !req.body.company_phone) {
        entries.push(['company_phone', String(req.body[k]).split(/[,،/]/)[0]?.trim() || '', 'company']);
      }
    }
  }
  upsertSettings(entries);
  logAudit(req.user.id, 'settings_company_updated', 'system_settings', null, 'تحديث بيانات الشركة والهوية', JSON.stringify(oldVals), JSON.stringify(newVals));
  res.json({ message: 'تم حفظ بيانات الشركة والهوية بنجاح', settings: getSettingsMap() });
});

router.post('/lists', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوائم' });
  ensureSeeded();
  const { list_key, value, label, extra_json = {}, sort_order = 99 } = req.body || {};
  if (!list_key || !String(label || '').trim()) return res.status(400).json({ error: 'القائمة والمسمى مطلوبان' });
  const val = String(value || `item_${Date.now()}`).trim();
  const existing = db.prepare('SELECT id FROM managed_lists WHERE list_key = ? AND value = ?').get(list_key, val);
  if (existing) return res.status(409).json({ error: 'هذا الخيار موجود مسبقاً في القائمة' });
  const info = db.prepare('INSERT INTO managed_lists (list_key, value, label, extra_json, sort_order, is_active, is_system) VALUES (?, ?, ?, ?, ?, 1, 0)')
    .run(list_key, val, String(label).trim(), JSON.stringify(extra_json), Number(sort_order) || 99);
  if (list_key === 'gov_transaction_types') {
    db.prepare('INSERT OR IGNORE INTO gov_transaction_types (name, is_active, is_system) VALUES (?, 1, 0)').run(String(label).trim());
  }
  logAudit(req.user.id, 'settings_list_added', 'managed_lists', Number(info.lastInsertRowid), `إضافة خيار في ${list_key}: ${label}`, '', JSON.stringify({ list_key, value: val, label }));
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تمت إضافة الخيار بنجاح' });
});

router.put('/lists/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوائم' });
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM managed_lists WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الخيار غير موجود' });
  const { label = existing.label, sort_order = existing.sort_order, is_active = existing.is_active, extra_json } = req.body || {};
  db.prepare('UPDATE managed_lists SET label = ?, sort_order = ?, is_active = ?, extra_json = ?, updated_at = datetime(\'now\') WHERE id = ?')
    .run(String(label).trim(), Number(sort_order), is_active ? 1 : 0, extra_json !== undefined ? JSON.stringify(extra_json) : existing.extra_json, id);
  logAudit(req.user.id, 'settings_list_updated', 'managed_lists', id, `تعديل خيار القائمة: ${label}`, JSON.stringify(existing), JSON.stringify({ label, sort_order, is_active }));
  res.json({ message: 'تم تحديث الخيار بنجاح' });
});

router.post('/locations', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة المحافظات والمناطق' });
  ensureSeeded();
  const { governorate, area, sort_order = 999, lat = null, lng = null } = req.body || {};
  const gov = String(governorate || '').trim();
  const ar = String(area || '').trim();
  if (!gov || !ar) return res.status(400).json({ error: 'المحافظة واسم المنطقة مطلوبان' });
  const dup = db.prepare('SELECT id FROM managed_locations WHERE governorate = ? AND area = ?').get(gov, ar);
  if (dup) return res.status(409).json({ error: 'هذه المنطقة مسجلة مسبقاً في نفس المحافظة' });
  const info = db.prepare('INSERT INTO managed_locations (governorate, area, sort_order, is_active, lat, lng) VALUES (?, ?, ?, 1, ?, ?)')
    .run(gov, ar, Number(sort_order) || 999, lat !== null && lat !== '' ? Number(lat) : null, lng !== null && lng !== '' ? Number(lng) : null);
  logAudit(req.user.id, 'settings_location_added', 'managed_locations', Number(info.lastInsertRowid), `إضافة منطقة ${ar} (${gov})`, '', JSON.stringify({ governorate: gov, area: ar }));
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تمت إضافة المنطقة بنجاح' });
});

router.put('/locations/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة المحافظات والمناطق' });
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM managed_locations WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المنطقة غير موجودة' });
  const gov = String(req.body?.governorate ?? existing.governorate).trim();
  const ar = String(req.body?.area ?? existing.area).trim();
  const dup = db.prepare('SELECT id FROM managed_locations WHERE governorate = ? AND area = ? AND id != ?').get(gov, ar, id);
  if (dup) return res.status(409).json({ error: 'توجد منطقة بنفس الاسم في هذه المحافظة' });
  db.prepare('UPDATE managed_locations SET governorate = ?, area = ?, sort_order = ?, is_active = ? WHERE id = ?')
    .run(gov, ar, Number(req.body?.sort_order ?? existing.sort_order), req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active, id);
  logAudit(req.user.id, 'settings_location_updated', 'managed_locations', id, `تعديل منطقة ${ar}`, JSON.stringify(existing), JSON.stringify({ governorate: gov, area: ar }));
  res.json({ message: 'تم تحديث المنطقة بنجاح' });
});

router.post('/fields', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_fields')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الحقول' });
  const b = req.body || {};
  const entity_type = b.entity_type === 'request' ? 'request' : 'property';
  const property_type = String(b.property_type || 'all');
  const label = String(b.label || '').trim();
  if (!label) return res.status(400).json({ error: 'اسم الحقل مطلوب' });
  const field_key = String(b.field_key || `custom_${Date.now()}`).trim();
  const info = db.prepare(`
    INSERT INTO custom_field_definitions (entity_type, property_type, field_key, label, field_type, options_json, is_required, is_visible, is_system, searchable, reportable, matchable, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)
  `).run(
    entity_type, property_type, field_key, label, String(b.field_type || 'text'),
    JSON.stringify(Array.isArray(b.options_json) ? b.options_json : []),
    b.is_required ? 1 : 0, b.searchable ? 1 : 0, b.reportable ? 1 : 0, b.matchable ? 1 : 0, Number(b.sort_order) || 50
  );
  logAudit(req.user.id, 'settings_field_added', 'custom_field_definitions', Number(info.lastInsertRowid), `إضافة حقل: ${label}`, '', JSON.stringify(b));
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تمت إضافة الحقل بنجاح' });
});

router.put('/fields/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_fields')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الحقول' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM custom_field_definitions WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'الحقل غير موجود' });
  const b = req.body || {};
  if (ex.is_system && b.is_visible === false) return res.status(400).json({ error: 'لا يمكن إخفاء حقل أساسي يعتمد عليه النظام' });
  db.prepare(`
    UPDATE custom_field_definitions SET label = ?, is_required = ?, is_visible = ?, searchable = ?, reportable = ?, matchable = ?, sort_order = ?
    WHERE id = ?
  `).run(
    String(b.label ?? ex.label).trim(),
    b.is_required !== undefined ? (b.is_required ? 1 : 0) : ex.is_required,
    b.is_visible !== undefined ? (b.is_visible ? 1 : 0) : ex.is_visible,
    b.searchable !== undefined ? (b.searchable ? 1 : 0) : ex.searchable,
    b.reportable !== undefined ? (b.reportable ? 1 : 0) : ex.reportable,
    b.matchable !== undefined ? (b.matchable ? 1 : 0) : ex.matchable,
    Number(b.sort_order ?? ex.sort_order),
    id
  );
  logAudit(req.user.id, 'settings_field_updated', 'custom_field_definitions', id, `تعديل الحقل: ${b.label || ex.label}`, JSON.stringify(ex), JSON.stringify(b));
  res.json({ message: 'تم تحديث الحقل بنجاح' });
});

router.delete('/fields/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_fields')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الحقول' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM custom_field_definitions WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'الحقل غير موجود' });
  if (ex.is_system) return res.status(400).json({ error: 'لا يمكن حذف الحقول الأساسية للنظام' });
  db.prepare('DELETE FROM custom_field_definitions WHERE id = ?').run(id);
  logAudit(req.user.id, 'settings_field_deleted', 'custom_field_definitions', id, `حذف الحقل: ${ex.label}`, JSON.stringify(ex), '');
  res.json({ message: 'تم حذف الحقل المخصص' });
});

router.put('/matching', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_matching')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل إعدادات المطابقة' });
  const body = req.body || {};
  const oldVals = getMatchSettings();
  const next = { ...oldVals };
  for (const key of Object.keys(MATCH_SETTING_DEFAULTS)) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n < 0 || n > 100) return res.status(400).json({ error: `قيمة غير صالحة: ${MATCH_SETTING_DEFAULTS[key].label}` });
    next[key] = n;
  }
  if (next.match_weight_area + next.match_weight_price + next.match_weight_specs !== 100) {
    return res.status(400).json({ error: 'مجموع أوزان المنطقة والسعر والمواصفات يجب أن يساوي 100%' });
  }
  if (next.match_chalet_weight_area + next.match_chalet_weight_price + next.match_chalet_weight_phase + next.match_chalet_weight_row !== 100) {
    return res.status(400).json({ error: 'مجموع أوزان الشاليهات يجب أن يساوي 100%' });
  }
  if (!(next.match_grade_exact > next.match_grade_near && next.match_grade_near > next.match_grade_partial)) {
    return res.status(400).json({ error: 'يجب أن يكون حد المطابقة التامة أعلى من القريبة، والقريبة أعلى من الجزئية' });
  }
  upsertSettings(Object.keys(MATCH_SETTING_DEFAULTS).map((k) => [k, next[k], 'matching']));
  logAudit(req.user.id, 'settings_matching_updated', 'system_settings', null, 'تعديل أوزان وحدود المطابقة', JSON.stringify(oldVals), JSON.stringify(next));
  ensureMatchTables();
  syncMatches({ force: true });
  res.json({ message: 'تم حفظ إعدادات المطابقة وإعادة احتساب الفرص بنجاح', settings: next });
});

router.post('/matching/reset', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_matching')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل إعدادات المطابقة' });
  const oldVals = getMatchSettings();
  const defaults = Object.fromEntries(Object.entries(MATCH_SETTING_DEFAULTS).map(([k, v]) => [k, v.value]));
  upsertSettings(Object.entries(defaults).map(([k, v]) => [k, v, 'matching']));
  logAudit(req.user.id, 'settings_matching_reset', 'system_settings', null, 'استعادة إعدادات المطابقة الافتراضية', JSON.stringify(oldVals), JSON.stringify(defaults));
  ensureMatchTables();
  syncMatches({ force: true });
  res.json({ message: 'تمت استعادة الإعدادات الافتراضية وإعادة احتساب المطابقات', settings: defaults });
});

router.put('/alerts', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_alerts')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل إعدادات التنبيهات' });
  ensureSeeded();
  const oldMap = getSettingsMap();
  const b = req.body || {};
  const entries = [];
  const oldVals = {};
  const newVals = {};
  for (const k of ['stale_property_days', 'request_confirm_days', 'gov_yellow_days', 'gov_red_days']) {
    if (b[k] !== undefined) {
      oldVals[k] = oldMap[k];
      newVals[k] = String(Number(b[k]) || 0);
      entries.push([k, newVals[k], 'alerts']);
    }
  }
  if (b.default_appointment_reminders !== undefined) {
    oldVals.default_appointment_reminders = oldMap.default_appointment_reminders;
    newVals.default_appointment_reminders = JSON.stringify(b.default_appointment_reminders);
    entries.push(['default_appointment_reminders', newVals.default_appointment_reminders, 'alerts']);
  }
  if (b.home_alerts_config !== undefined) {
    oldVals.home_alerts_config = oldMap.home_alerts_config;
    newVals.home_alerts_config = JSON.stringify(b.home_alerts_config);
    entries.push(['home_alerts_config', newVals.home_alerts_config, 'alerts']);
  }
  upsertSettings(entries);
  logAudit(req.user.id, 'settings_alerts_updated', 'system_settings', null, 'تعديل إعدادات التنبيهات والمتابعة', JSON.stringify(oldVals), JSON.stringify(newVals));
  res.json({ message: 'تم حفظ إعدادات التنبيهات والمتابعة بنجاح', settings: getSettingsMap() });
});

router.post('/templates', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_templates')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوالب' });
  const { category = 'whatsapp', name, subject = '', body, is_default = false } = req.body || {};
  if (!String(name || '').trim() || !String(body || '').trim()) return res.status(400).json({ error: 'اسم القالب ونص الرسالة مطلوبان' });
  if (is_default) db.prepare('UPDATE message_templates SET is_default = 0 WHERE category = ?').run(category);
  const info = db.prepare('INSERT INTO message_templates (category, name, subject, body, is_default, is_active) VALUES (?, ?, ?, ?, ?, 1)')
    .run(category, String(name).trim(), String(subject), String(body), is_default ? 1 : 0);
  logAudit(req.user.id, 'settings_template_added', 'message_templates', Number(info.lastInsertRowid), `إضافة قالب: ${name}`, '', JSON.stringify({ category, name, is_default }));
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تم حفظ القالب بنجاح' });
});

router.put('/templates/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_templates')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوالب' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'القالب غير موجود' });
  const b = req.body || {};
  if (b.is_default) db.prepare('UPDATE message_templates SET is_default = 0 WHERE category = ?').run(ex.category);
  db.prepare('UPDATE message_templates SET name = ?, subject = ?, body = ?, is_default = ?, is_active = ?, updated_at = datetime(\'now\') WHERE id = ?')
    .run(String(b.name ?? ex.name).trim(), String(b.subject ?? ex.subject), String(b.body ?? ex.body), b.is_default !== undefined ? (b.is_default ? 1 : 0) : ex.is_default, b.is_active !== undefined ? (b.is_active ? 1 : 0) : ex.is_active, id);
  logAudit(req.user.id, 'settings_template_updated', 'message_templates', id, `تعديل القالب: ${b.name || ex.name}`, JSON.stringify(ex), JSON.stringify(b));
  res.json({ message: 'تم تحديث القالب بنجاح' });
});

router.delete('/templates/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_templates')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوالب' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'القالب غير موجود' });
  db.prepare('DELETE FROM message_templates WHERE id = ?').run(id);
  logAudit(req.user.id, 'settings_template_deleted', 'message_templates', id, `حذف القالب: ${ex.name}`, JSON.stringify(ex), '');
  res.json({ message: 'تم حذف القالب' });
});

router.post('/print-templates', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
  const { name, is_default = false, config_json = {} } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'اسم قالب الطباعة مطلوب' });
  if (is_default) db.prepare('UPDATE print_templates SET is_default = 0').run();
  const cfg = { ...DEFAULT_PRINT_CONFIG, ...config_json };
  const info = db.prepare('INSERT INTO print_templates (name, is_default, config_json) VALUES (?, ?, ?)').run(String(name).trim(), is_default ? 1 : 0, JSON.stringify(cfg));
  logAudit(req.user.id, 'settings_print_added', 'print_templates', Number(info.lastInsertRowid), `إضافة قالب طباعة: ${name}`, '', JSON.stringify(cfg));
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تم حفظ قالب الطباعة بنجاح' });
});

router.put('/print-templates/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM print_templates WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'قالب الطباعة غير موجود' });
  const b = req.body || {};
  if (b.is_default) db.prepare('UPDATE print_templates SET is_default = 0').run();
  const nextCfg = { ...DEFAULT_PRINT_CONFIG, ...parseJson(ex.config_json, {}), ...(b.config_json || {}) };
  db.prepare('UPDATE print_templates SET name = ?, is_default = ?, config_json = ?, updated_at = datetime(\'now\') WHERE id = ?')
    .run(String(b.name ?? ex.name).trim(), b.is_default !== undefined ? (b.is_default ? 1 : 0) : ex.is_default, JSON.stringify(nextCfg), id);
  logAudit(req.user.id, 'settings_print_updated', 'print_templates', id, `تعديل قالب الطباعة: ${b.name || ex.name}`, ex.config_json, JSON.stringify(nextCfg));
  res.json({ message: 'تم تحديث قالب الطباعة بنجاح' });
});

router.post('/print-templates/reset', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
  const def = db.prepare('SELECT * FROM print_templates WHERE is_default = 1 ORDER BY id ASC LIMIT 1').get();
  if (def) {
    db.prepare('UPDATE print_templates SET config_json = ?, updated_at = datetime(\'now\') WHERE id = ?').run(JSON.stringify(DEFAULT_PRINT_CONFIG), def.id);
  } else {
    db.prepare('INSERT INTO print_templates (name, is_default, config_json) VALUES (?, 1, ?)').run('القالب الافتراضي لشركة فيلا', JSON.stringify(DEFAULT_PRINT_CONFIG));
  }
  logAudit(req.user.id, 'settings_print_reset', 'print_templates', def?.id || null, 'استعادة قالب الطباعة الافتراضي', def?.config_json || '', JSON.stringify(DEFAULT_PRINT_CONFIG));
  res.json({ message: 'تمت استعادة قالب الطباعة الافتراضي', config: DEFAULT_PRINT_CONFIG });
});

router.delete('/print-templates/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM print_templates WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'قالب الطباعة غير موجود' });
  if (ex.is_default) return res.status(400).json({ error: 'لا يمكن حذف قالب الطباعة الافتراضي' });
  db.prepare('DELETE FROM print_templates WHERE id = ?').run(id);
  logAudit(req.user.id, 'settings_print_deleted', 'print_templates', id, `حذف قالب الطباعة: ${ex.name}`, ex.config_json, '');
  res.json({ message: 'تم حذف قالب الطباعة' });
});

router.put('/operations', requireAuth, isInternalOnly, (req, res) => {
  if (!hasSettingPerm(req.user, 'settings_operations')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل الإعدادات التشغيلية' });
  ensureSeeded();
  const oldMap = getSettingsMap();
  const b = req.body || {};
  const scalarKeys = [
    'property_code_prefix', 'property_next_seq', 'request_code_prefix', 'request_next_seq',
    'require_external_approval', 'default_commission_pct', 'max_images', 'max_videos', 'max_attachment_mb',
  ];
  const entries = [];
  const oldVals = {};
  const newVals = {};
  for (const k of scalarKeys) {
    if (b[k] !== undefined) {
      oldVals[k] = oldMap[k];
      newVals[k] = String(b[k]);
      entries.push([k, newVals[k], 'operations']);
    }
  }
  if (b.home_counters_config !== undefined) {
    oldVals.home_counters_config = oldMap.home_counters_config;
    newVals.home_counters_config = JSON.stringify(b.home_counters_config);
    entries.push(['home_counters_config', newVals.home_counters_config, 'operations']);
  }
  upsertSettings(entries);
  logAudit(req.user.id, 'settings_operations_updated', 'system_settings', null, 'تعديل الإعدادات التشغيلية', JSON.stringify(oldVals), JSON.stringify(newVals));
  res.json({ message: 'تم حفظ الإعدادات التشغيلية بنجاح', settings: getSettingsMap() });
});

export default router;
