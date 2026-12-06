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
  DEFAULT_MATCH_SETTINGS,
  DEFAULT_MESSAGE_TEMPLATES,
  DEFAULT_PRINT_CONFIG,
} from '../../shared/generalSettingsDefaults.js';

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

async function ensureSeededSb(sb) {
  const { count: listCount } = await sb.from('managed_lists').select('*', { count: 'exact', head: true });
  if (!listCount) {
    const rows = [];
    PROPERTY_TYPES.forEach((t, i) => rows.push({ list_key: 'property_types', value: t.value, label: t.label, extra_json: { code: t.code, category: t.category }, sort_order: i + 1, is_active: true, is_system: true }));
    OPERATION_TYPES.forEach((o, i) => rows.push({ list_key: 'operation_types', value: o.value, label: o.label, extra_json: {}, sort_order: i + 1, is_active: true, is_system: true }));
    FOLLOW_UP_STATUSES.forEach((s, i) => rows.push({ list_key: 'property_statuses', value: s.value, label: s.label, extra_json: { color: s.color }, sort_order: i + 1, is_active: true, is_system: true }));
    [
      { value: 'new', label: 'جديد' },
      { value: 'active', label: 'نشط' },
      { value: 'pending_confirm', label: 'بانتظار التأكيد' },
      { value: 'matched', label: 'تمت المطابقة' },
      { value: 'closed', label: 'مغلق' },
    ].forEach((s, i) => rows.push({ list_key: 'request_statuses', value: s.value, label: s.label, extra_json: {}, sort_order: i + 1, is_active: true, is_system: true }));
    ['زاوية', 'بطن وظهر', 'شارع واحد', 'مسبح', 'مصعد', 'سرداب', 'ديوانية', 'تكييف مركزي', 'موقف مظلل'].forEach((sp, i) =>
      rows.push({ list_key: 'property_specs', value: `spec_${i + 1}`, label: sp, extra_json: {}, sort_order: i + 1, is_active: true, is_system: false })
    );
    SOURCE_TYPES.forEach((s, i) => rows.push({ list_key: 'source_types', value: s.value, label: s.label, extra_json: {}, sort_order: i + 1, is_active: true, is_system: true }));
    APPOINTMENT_KINDS.forEach((a, i) => rows.push({ list_key: 'appointment_types', value: a.value, label: a.label, extra_json: {}, sort_order: i + 1, is_active: true, is_system: true }));
    await sb.from('managed_lists').upsert(rows, { onConflict: 'list_key,value', ignoreDuplicates: true });
  }

  const { count: locCount } = await sb.from('managed_locations').select('*', { count: 'exact', head: true });
  if (!locCount) {
    const locRows = [];
    let order = 1;
    for (const [gov, areas] of Object.entries(KUWAIT_LOCATIONS)) {
      for (const area of areas) locRows.push({ governorate: gov, area, sort_order: order++, is_active: true });
    }
    await sb.from('managed_locations').upsert(locRows, { onConflict: 'governorate,area', ignoreDuplicates: true });
  }

  const { count: fieldCount } = await sb.from('custom_field_definitions').select('*', { count: 'exact', head: true });
  if (!fieldCount) {
    await sb.from('custom_field_definitions').upsert([
      { entity_type: 'property', property_type: 'all', field_key: 'property_type', label: 'نوع العقار', field_type: 'select', is_required: true, is_visible: true, is_system: true, searchable: true, reportable: true, matchable: true, sort_order: 1 },
      { entity_type: 'property', property_type: 'all', field_key: 'operation_type', label: 'نوع العملية', field_type: 'select', is_required: true, is_visible: true, is_system: true, searchable: true, reportable: true, matchable: true, sort_order: 2 },
      { entity_type: 'property', property_type: 'all', field_key: 'governorate', label: 'المحافظة', field_type: 'select', is_required: true, is_visible: true, is_system: true, searchable: true, reportable: true, matchable: true, sort_order: 3 },
      { entity_type: 'property', property_type: 'all', field_key: 'area', label: 'المنطقة', field_type: 'select', is_required: true, is_visible: true, is_system: true, searchable: true, reportable: true, matchable: true, sort_order: 4 },
      { entity_type: 'property', property_type: 'all', field_key: 'price', label: 'السعر', field_type: 'number', is_required: true, is_visible: true, is_system: true, searchable: true, reportable: true, matchable: true, sort_order: 5 },
      { entity_type: 'request', property_type: 'all', field_key: 'property_type', label: 'نوع العقار المطلوب', field_type: 'select', is_required: true, is_visible: true, is_system: true, searchable: true, reportable: true, matchable: true, sort_order: 1 },
      { entity_type: 'request', property_type: 'all', field_key: 'governorate', label: 'المحافظة المطلوبة', field_type: 'select', is_required: true, is_visible: true, is_system: true, searchable: true, reportable: true, matchable: true, sort_order: 2 },
    ], { onConflict: 'entity_type,property_type,field_key', ignoreDuplicates: true });
  }

  const { count: tplCount } = await sb.from('message_templates').select('*', { count: 'exact', head: true });
  if (!tplCount) {
    await sb.from('message_templates').insert(DEFAULT_MESSAGE_TEMPLATES.map((t) => ({ ...t, is_default: Boolean(t.is_default), is_active: true })));
  }

  const { count: printCount } = await sb.from('print_templates').select('*', { count: 'exact', head: true });
  if (!printCount) {
    await sb.from('print_templates').insert({ name: 'القالب الافتراضي لشركة فيلا', is_default: true, config_json: DEFAULT_PRINT_CONFIG });
  }
}

async function getSettingsMapSb(sb) {
  const { data } = await sb.from('system_settings').select('key, value');
  const map = { ...DEFAULT_GENERAL_SETTINGS };
  for (const r of data || []) map[r.key] = r.value;
  return map;
}

async function upsertSettingsSb(sb, entries) {
  if (!entries.length) return;
  const rows = entries.map(([key, value, category = 'general']) => ({
    key,
    value: String(value ?? ''),
    label: key,
    category,
    updated_at: new Date().toISOString(),
  }));
  await sb.from('system_settings').upsert(rows, { onConflict: 'key' });
}

export function registerGeneralSettingsRoutes(app, { requireAuth, getSupabase, logAudit }) {
  app.get('/api/general-settings/public', requireAuth, async (req, res) => {
    const sb = getSupabase();
    await ensureSeededSb(sb);
    const [settings, { data: printRows }, { data: lists }, { data: locations }] = await Promise.all([
      getSettingsMapSb(sb),
      sb.from('print_templates').select('*').eq('is_default', true).limit(1),
      sb.from('managed_lists').select('*').eq('is_active', true).order('list_key').order('sort_order'),
      sb.from('managed_locations').select('*').eq('is_active', true).order('governorate').order('sort_order'),
    ]);
    const defPrint = printRows?.[0];
    res.json({
      settings,
      default_print_config: defPrint ? { ...DEFAULT_PRINT_CONFIG, ...parseJson(defPrint.config_json, {}) } : DEFAULT_PRINT_CONFIG,
      lists: lists || [],
      locations: locations || [],
    });
  });

  app.get('/api/general-settings/bootstrap', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    await ensureSeededSb(sb);
    const [settings, { data: lists }, { data: locations }, { data: fields }, { data: templates }, { data: printTemplates }] = await Promise.all([
      getSettingsMapSb(sb),
      sb.from('managed_lists').select('*').order('list_key').order('sort_order'),
      sb.from('managed_locations').select('*').order('governorate').order('sort_order'),
      sb.from('custom_field_definitions').select('*').order('entity_type').order('sort_order'),
      sb.from('message_templates').select('*').order('category').order('id'),
      sb.from('print_templates').select('*').order('is_default', { ascending: false }).order('id'),
    ]);
    const matchSettings = { ...DEFAULT_MATCH_SETTINGS };
    for (const k of Object.keys(DEFAULT_MATCH_SETTINGS)) {
      if (settings[k] !== undefined) matchSettings[k] = Number(settings[k]);
    }
    res.json({
      settings,
      lists: lists || [],
      locations: locations || [],
      fields: fields || [],
      templates: templates || [],
      print_templates: (printTemplates || []).map((p) => ({ ...p, config_json: { ...DEFAULT_PRINT_CONFIG, ...parseJson(p.config_json, {}) } })),
      match_settings: matchSettings,
      match_defaults: DEFAULT_MATCH_SETTINGS,
      default_print_config: DEFAULT_PRINT_CONFIG,
    });
  });

  app.put('/api/general-settings/company', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_company')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل بيانات الشركة والهوية' });
    const sb = getSupabase();
    const keys = ['company_name', 'company_name_en', 'company_logo', 'company_address', 'company_phone', 'company_phones', 'company_whatsapp', 'company_email', 'company_website', 'company_license_no'];
    const oldMap = await getSettingsMapSb(sb);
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
    await upsertSettingsSb(sb, entries);
    await logAudit(req.user.id, 'settings_company_updated', 'system_settings', null, 'تحديث بيانات الشركة والهوية', JSON.stringify(oldVals), JSON.stringify(newVals));
    res.json({ message: 'تم حفظ بيانات الشركة والهوية بنجاح', settings: await getSettingsMapSb(sb) });
  });

  app.post('/api/general-settings/lists', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوائم' });
    const sb = getSupabase();
    const { list_key, value, label, extra_json = {}, sort_order = 99 } = req.body || {};
    if (!list_key || !String(label || '').trim()) return res.status(400).json({ error: 'القائمة والمسمى مطلوبان' });
    const val = String(value || `item_${Date.now()}`).trim();
    const { data, error } = await sb.from('managed_lists').insert({ list_key, value: val, label: String(label).trim(), extra_json, sort_order: Number(sort_order) || 99, is_active: true, is_system: false }).select().single();
    if (error) return res.status(409).json({ error: 'هذا الخيار موجود مسبقاً في القائمة' });
    await logAudit(req.user.id, 'settings_list_added', 'managed_lists', data.id, `إضافة خيار في ${list_key}: ${label}`, '', JSON.stringify({ list_key, value: val, label }));
    res.status(201).json({ id: data.id, message: 'تمت إضافة الخيار بنجاح' });
  });

  app.put('/api/general-settings/lists/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوائم' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('managed_lists').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'الخيار غير موجود' });
    const { label = ex.label, sort_order = ex.sort_order, is_active = ex.is_active, extra_json = ex.extra_json } = req.body || {};
    await sb.from('managed_lists').update({ label: String(label).trim(), sort_order: Number(sort_order), is_active: Boolean(is_active), extra_json, updated_at: new Date().toISOString() }).eq('id', id);
    await logAudit(req.user.id, 'settings_list_updated', 'managed_lists', id, `تعديل خيار القائمة: ${label}`, JSON.stringify(ex), JSON.stringify({ label, sort_order, is_active }));
    res.json({ message: 'تم تحديث الخيار بنجاح' });
  });

  app.post('/api/general-settings/locations', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة المحافظات والمناطق' });
    const sb = getSupabase();
    const gov = String(req.body?.governorate || '').trim();
    const ar = String(req.body?.area || '').trim();
    if (!gov || !ar) return res.status(400).json({ error: 'المحافظة واسم المنطقة مطلوبان' });
    const { data, error } = await sb.from('managed_locations').insert({ governorate: gov, area: ar, sort_order: Number(req.body?.sort_order) || 999, is_active: true }).select().single();
    if (error) return res.status(409).json({ error: 'هذه المنطقة مسجلة مسبقاً في نفس المحافظة' });
    await logAudit(req.user.id, 'settings_location_added', 'managed_locations', data.id, `إضافة منطقة ${ar} (${gov})`, '', JSON.stringify({ governorate: gov, area: ar }));
    res.status(201).json({ id: data.id, message: 'تمت إضافة المنطقة بنجاح' });
  });

  app.put('/api/general-settings/locations/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_lists')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة المحافظات والمناطق' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('managed_locations').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'المنطقة غير موجودة' });
    const gov = String(req.body?.governorate ?? ex.governorate).trim();
    const ar = String(req.body?.area ?? ex.area).trim();
    const { error } = await sb.from('managed_locations').update({
      governorate: gov,
      area: ar,
      sort_order: Number(req.body?.sort_order ?? ex.sort_order),
      is_active: req.body?.is_active !== undefined ? Boolean(req.body.is_active) : ex.is_active,
    }).eq('id', id);
    if (error) return res.status(409).json({ error: 'توجد منطقة بنفس الاسم في هذه المحافظة' });
    await logAudit(req.user.id, 'settings_location_updated', 'managed_locations', id, `تعديل منطقة ${ar}`, JSON.stringify(ex), JSON.stringify({ governorate: gov, area: ar }));
    res.json({ message: 'تم تحديث المنطقة بنجاح' });
  });

  app.post('/api/general-settings/fields', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_fields')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الحقول' });
    const sb = getSupabase();
    const b = req.body || {};
    const label = String(b.label || '').trim();
    if (!label) return res.status(400).json({ error: 'اسم الحقل مطلوب' });
    const { data, error } = await sb.from('custom_field_definitions').insert({
      entity_type: b.entity_type === 'request' ? 'request' : 'property',
      property_type: String(b.property_type || 'all'),
      field_key: String(b.field_key || `custom_${Date.now()}`).trim(),
      label,
      field_type: String(b.field_type || 'text'),
      options_json: Array.isArray(b.options_json) ? b.options_json : [],
      is_required: Boolean(b.is_required),
      is_visible: true,
      is_system: false,
      searchable: Boolean(b.searchable),
      reportable: Boolean(b.reportable),
      matchable: Boolean(b.matchable),
      sort_order: Number(b.sort_order) || 50,
    }).select().single();
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(req.user.id, 'settings_field_added', 'custom_field_definitions', data.id, `إضافة حقل: ${label}`, '', JSON.stringify(b));
    res.status(201).json({ id: data.id, message: 'تمت إضافة الحقل بنجاح' });
  });

  app.put('/api/general-settings/fields/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_fields')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الحقول' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('custom_field_definitions').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'الحقل غير موجود' });
    const b = req.body || {};
    if (ex.is_system && b.is_visible === false) return res.status(400).json({ error: 'لا يمكن إخفاء حقل أساسي يعتمد عليه النظام' });
    await sb.from('custom_field_definitions').update({
      label: String(b.label ?? ex.label).trim(),
      is_required: b.is_required !== undefined ? Boolean(b.is_required) : ex.is_required,
      is_visible: b.is_visible !== undefined ? Boolean(b.is_visible) : ex.is_visible,
      searchable: b.searchable !== undefined ? Boolean(b.searchable) : ex.searchable,
      reportable: b.reportable !== undefined ? Boolean(b.reportable) : ex.reportable,
      matchable: b.matchable !== undefined ? Boolean(b.matchable) : ex.matchable,
      sort_order: Number(b.sort_order ?? ex.sort_order),
    }).eq('id', id);
    await logAudit(req.user.id, 'settings_field_updated', 'custom_field_definitions', id, `تعديل الحقل: ${b.label || ex.label}`, JSON.stringify(ex), JSON.stringify(b));
    res.json({ message: 'تم تحديث الحقل بنجاح' });
  });

  app.delete('/api/general-settings/fields/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_fields')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الحقول' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('custom_field_definitions').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'الحقل غير موجود' });
    if (ex.is_system) return res.status(400).json({ error: 'لا يمكن حذف الحقول الأساسية للنظام' });
    await sb.from('custom_field_definitions').delete().eq('id', id);
    await logAudit(req.user.id, 'settings_field_deleted', 'custom_field_definitions', id, `حذف الحقل: ${ex.label}`, JSON.stringify(ex), '');
    res.json({ message: 'تم حذف الحقل المخصص' });
  });

  app.put('/api/general-settings/matching', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_matching')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل إعدادات المطابقة' });
    const sb = getSupabase();
    const oldMap = await getSettingsMapSb(sb);
    const next = { ...DEFAULT_MATCH_SETTINGS };
    for (const k of Object.keys(DEFAULT_MATCH_SETTINGS)) {
      next[k] = req.body?.[k] !== undefined ? Number(req.body[k]) : (oldMap[k] !== undefined ? Number(oldMap[k]) : DEFAULT_MATCH_SETTINGS[k]);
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
    await upsertSettingsSb(sb, Object.entries(next).map(([k, v]) => [k, v, 'matching']));
    await logAudit(req.user.id, 'settings_matching_updated', 'system_settings', null, 'تعديل أوزان وحدود المطابقة', JSON.stringify(oldMap), JSON.stringify(next));
    res.json({ message: 'تم حفظ إعدادات المطابقة بنجاح', settings: next });
  });

  app.post('/api/general-settings/matching/reset', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_matching')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل إعدادات المطابقة' });
    const sb = getSupabase();
    await upsertSettingsSb(sb, Object.entries(DEFAULT_MATCH_SETTINGS).map(([k, v]) => [k, v, 'matching']));
    await logAudit(req.user.id, 'settings_matching_reset', 'system_settings', null, 'استعادة إعدادات المطابقة الافتراضية', '', JSON.stringify(DEFAULT_MATCH_SETTINGS));
    res.json({ message: 'تمت استعادة الإعدادات الافتراضية للمطابقة', settings: DEFAULT_MATCH_SETTINGS });
  });

  app.put('/api/general-settings/alerts', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_alerts')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل إعدادات التنبيهات' });
    const sb = getSupabase();
    const oldMap = await getSettingsMapSb(sb);
    const b = req.body || {};
    const entries = [];
    for (const k of ['stale_property_days', 'request_confirm_days', 'gov_yellow_days', 'gov_red_days']) {
      if (b[k] !== undefined) entries.push([k, String(Number(b[k]) || 0), 'alerts']);
    }
    if (b.default_appointment_reminders !== undefined) entries.push(['default_appointment_reminders', JSON.stringify(b.default_appointment_reminders), 'alerts']);
    if (b.home_alerts_config !== undefined) entries.push(['home_alerts_config', JSON.stringify(b.home_alerts_config), 'alerts']);
    await upsertSettingsSb(sb, entries);
    await logAudit(req.user.id, 'settings_alerts_updated', 'system_settings', null, 'تعديل إعدادات التنبيهات والمتابعة', JSON.stringify(oldMap), JSON.stringify(b));
    res.json({ message: 'تم حفظ إعدادات التنبيهات والمتابعة بنجاح', settings: await getSettingsMapSb(sb) });
  });

  app.post('/api/general-settings/templates', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_templates')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوالب' });
    const sb = getSupabase();
    const { category = 'whatsapp', name, subject = '', body, is_default = false } = req.body || {};
    if (!String(name || '').trim() || !String(body || '').trim()) return res.status(400).json({ error: 'اسم القالب ونص الرسالة مطلوبان' });
    if (is_default) await sb.from('message_templates').update({ is_default: false }).eq('category', category);
    const { data } = await sb.from('message_templates').insert({ category, name: String(name).trim(), subject: String(subject), body: String(body), is_default: Boolean(is_default), is_active: true }).select().single();
    await logAudit(req.user.id, 'settings_template_added', 'message_templates', data.id, `إضافة قالب: ${name}`, '', JSON.stringify({ category, name, is_default }));
    res.status(201).json({ id: data.id, message: 'تم حفظ القالب بنجاح' });
  });

  app.put('/api/general-settings/templates/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_templates')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوالب' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('message_templates').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'القالب غير موجود' });
    const b = req.body || {};
    if (b.is_default) await sb.from('message_templates').update({ is_default: false }).eq('category', ex.category);
    await sb.from('message_templates').update({
      name: String(b.name ?? ex.name).trim(),
      subject: String(b.subject ?? ex.subject),
      body: String(b.body ?? ex.body),
      is_default: b.is_default !== undefined ? Boolean(b.is_default) : ex.is_default,
      is_active: b.is_active !== undefined ? Boolean(b.is_active) : ex.is_active,
      updated_at: new Date().toISOString(),
    }).eq('id', id);
    await logAudit(req.user.id, 'settings_template_updated', 'message_templates', id, `تعديل القالب: ${b.name || ex.name}`, JSON.stringify(ex), JSON.stringify(b));
    res.json({ message: 'تم تحديث القالب بنجاح' });
  });

  app.delete('/api/general-settings/templates/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_templates')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة القوالب' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('message_templates').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'القالب غير موجود' });
    await sb.from('message_templates').delete().eq('id', id);
    await logAudit(req.user.id, 'settings_template_deleted', 'message_templates', id, `حذف القالب: ${ex.name}`, JSON.stringify(ex), '');
    res.json({ message: 'تم حذف القالب' });
  });

  app.post('/api/general-settings/print-templates', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
    const sb = getSupabase();
    const { name, is_default = false, config_json = {} } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'اسم قالب الطباعة مطلوب' });
    if (is_default) await sb.from('print_templates').update({ is_default: false }).neq('id', 0);
    const cfg = { ...DEFAULT_PRINT_CONFIG, ...config_json };
    const { data } = await sb.from('print_templates').insert({ name: String(name).trim(), is_default: Boolean(is_default), config_json: cfg }).select().single();
    await logAudit(req.user.id, 'settings_print_added', 'print_templates', data.id, `إضافة قالب طباعة: ${name}`, '', JSON.stringify(cfg));
    res.status(201).json({ id: data.id, message: 'تم حفظ قالب الطباعة بنجاح' });
  });

  app.put('/api/general-settings/print-templates/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('print_templates').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'قالب الطباعة غير موجود' });
    const b = req.body || {};
    if (b.is_default) await sb.from('print_templates').update({ is_default: false }).neq('id', id);
    const nextCfg = { ...DEFAULT_PRINT_CONFIG, ...parseJson(ex.config_json, {}), ...(b.config_json || {}) };
    await sb.from('print_templates').update({
      name: String(b.name ?? ex.name).trim(),
      is_default: b.is_default !== undefined ? Boolean(b.is_default) : ex.is_default,
      config_json: nextCfg,
      updated_at: new Date().toISOString(),
    }).eq('id', id);
    await logAudit(req.user.id, 'settings_print_updated', 'print_templates', id, `تعديل قالب الطباعة: ${b.name || ex.name}`, JSON.stringify(ex.config_json), JSON.stringify(nextCfg));
    res.json({ message: 'تم تحديث قالب الطباعة بنجاح' });
  });

  app.post('/api/general-settings/print-templates/reset', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
    const sb = getSupabase();
    const { data: defs } = await sb.from('print_templates').select('*').eq('is_default', true).limit(1);
    const def = defs?.[0];
    if (def) {
      await sb.from('print_templates').update({ config_json: DEFAULT_PRINT_CONFIG, updated_at: new Date().toISOString() }).eq('id', def.id);
    } else {
      await sb.from('print_templates').insert({ name: 'القالب الافتراضي لشركة فيلا', is_default: true, config_json: DEFAULT_PRINT_CONFIG });
    }
    await logAudit(req.user.id, 'settings_print_reset', 'print_templates', def?.id || null, 'استعادة قالب الطباعة الافتراضي', '', JSON.stringify(DEFAULT_PRINT_CONFIG));
    res.json({ message: 'تمت استعادة قالب الطباعة الافتراضي', config: DEFAULT_PRINT_CONFIG });
  });

  app.delete('/api/general-settings/print-templates/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_print')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل قوالب الطباعة' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('print_templates').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'قالب الطباعة غير موجود' });
    if (ex.is_default) return res.status(400).json({ error: 'لا يمكن حذف قالب الطباعة الافتراضي' });
    await sb.from('print_templates').delete().eq('id', id);
    await logAudit(req.user.id, 'settings_print_deleted', 'print_templates', id, `حذف قالب الطباعة: ${ex.name}`, JSON.stringify(ex.config_json), '');
    res.json({ message: 'تم حذف قالب الطباعة' });
  });

  app.put('/api/general-settings/operations', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasSettingPerm(req.user, 'settings_operations')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل الإعدادات التشغيلية' });
    const sb = getSupabase();
    const oldMap = await getSettingsMapSb(sb);
    const b = req.body || {};
    const scalarKeys = [
      'property_code_prefix', 'property_next_seq', 'request_code_prefix', 'request_next_seq',
      'require_external_approval', 'default_commission_pct', 'max_images', 'max_videos', 'max_attachment_mb',
    ];
    const entries = [];
    for (const k of scalarKeys) {
      if (b[k] !== undefined) entries.push([k, String(b[k]), 'operations']);
    }
    if (b.home_counters_config !== undefined) entries.push(['home_counters_config', JSON.stringify(b.home_counters_config), 'operations']);
    await upsertSettingsSb(sb, entries);
    await logAudit(req.user.id, 'settings_operations_updated', 'system_settings', null, 'تعديل الإعدادات التشغيلية', JSON.stringify(oldMap), JSON.stringify(b));
    res.json({ message: 'تم حفظ الإعدادات التشغيلية بنجاح', settings: await getSettingsMapSb(sb) });
  });
}
