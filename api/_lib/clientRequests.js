import { PROPERTY_TYPE_MAP } from '../../shared/constants.js';
import { validateClientRequestV2, requestStatusLabel } from '../../shared/requestRules.js';
import { isValidPhone, isValidFullName } from '../../shared/validationRules.js';
import { MATCH_SETTING_DEFAULTS, scorePair, syncMatchesSupabase } from './matching.js';

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};
const numOrNull = (v) => (v === undefined || v === null || v === '' ? null : Number(String(v).replace(/,/g, '')));
const maskPhoneDigits = (phone) => {
  const s = String(phone || '').trim();
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}****${s.slice(-2)}`;
};

export function registerClientRequestRoutes(app, { requireAuth, getSupabase, normalizeJobRole, maskPropertyOwner, logAudit, getSetting }) {
  const roleOf = (user) => (user?.cooperating_office_id ? 'office_partner' : normalizeJobRole(user));
  const isManager = (user) => ['super_admin', 'sales_manager'].includes(roleOf(user));
  const isOfficePartner = (user) => roleOf(user) === 'office_partner';

  function canViewRequest(user, r) {
    if (!r || r.is_deleted) return false;
    if (isOfficePartner(user)) return Number(r.cooperating_office_id) === Number(user.cooperating_office_id);
    if (r.is_draft) return isManager(user) || r.created_by === user.id;
    return true;
  }

  function canEditRequest(user, r) {
    if (!canViewRequest(user, r)) return false;
    if (isManager(user)) return true;
    if (isOfficePartner(user)) return ['pending', 'needs_info', 'rejected'].includes(r.approval_status) || Boolean(r.is_draft);
    return r.created_by === user.id;
  }

  function canSeeClientData(user, r) {
    if (isManager(user)) return true;
    if (r.created_by === user.id) return true;
    if (isOfficePartner(user)) return Number(r.cooperating_office_id) === Number(user.cooperating_office_id);
    return false;
  }

  function sanitizeRequest(r, user) {
    const full = canSeeClientData(user, r);
    const name = r.joined_client_name || r.client_name_text || '';
    const phone = r.joined_client_phone || r.client_phone_text || '';
    let clientName = name;
    let clientPhone = phone;
    let masked = false;
    if (!full) {
      if (r.source_type !== 'direct_office') {
        clientName = name ? 'محجوب (عميل جهة خارجية)' : '';
        clientPhone = '';
        masked = Boolean(name || phone);
      } else {
        clientPhone = phone ? maskPhoneDigits(phone) : '';
        masked = Boolean(phone);
      }
    }
    const out = {
      ...r,
      client_name: clientName,
      client_phone: clientPhone,
      client_data_masked: masked,
      client_notes: full ? r.client_notes : '',
      coop_person_phone: full || !isOfficePartner(user) ? r.coop_person_phone : '',
      preferred_governorates: parseJson(r.preferred_governorates, []),
      preferred_areas: parseJson(r.preferred_areas, []),
      area_blocks: parseJson(r.area_blocks, {}),
      specs: parseJson(r.specs_json, {}),
      status_label: requestStatusLabel(r.status),
    };
    delete out.joined_client_name;
    delete out.joined_client_phone;
    delete out.client_name_text;
    delete out.client_phone_text;
    delete out.specs_json;
    delete out.submit_token;
    return out;
  }

  async function hydrateRequests(sb, rows) {
    if (!rows.length) return [];
    const [{ data: clients }, { data: staff }, { data: offices }, { data: brokers }, { data: users }, { data: props }] = await Promise.all([
      sb.from('clients').select('id, full_name, phone'),
      sb.from('our_staff').select('id, full_name, phone'),
      sb.from('cooperating_offices').select('id, office_name'),
      sb.from('external_brokers').select('id, full_name'),
      sb.from('users').select('id, full_name'),
      sb.from('properties').select('id, property_code'),
    ]);
    const cMap = new Map((clients || []).map((x) => [x.id, x]));
    const sMap = new Map((staff || []).map((x) => [x.id, x]));
    const oMap = new Map((offices || []).map((x) => [x.id, x]));
    const bMap = new Map((brokers || []).map((x) => [x.id, x]));
    const uMap = new Map((users || []).map((x) => [x.id, x]));
    const pMap = new Map((props || []).map((x) => [x.id, x]));

    return rows.map((r) => ({
      ...r,
      joined_client_name: cMap.get(r.client_id)?.full_name || '',
      joined_client_phone: cMap.get(r.client_id)?.phone || '',
      assigned_staff_name: sMap.get(r.assigned_staff_id)?.full_name || '',
      assigned_staff_phone: sMap.get(r.assigned_staff_id)?.phone || '',
      transfer_to_staff_name: sMap.get(r.transfer_to_staff_id)?.full_name || '',
      created_by_name: uMap.get(r.created_by)?.full_name || '',
      approved_by_name: uMap.get(r.approved_by)?.full_name || '',
      cooperating_office_name: oMap.get(r.cooperating_office_id)?.office_name || '',
      external_broker_name: bMap.get(r.external_broker_id)?.full_name || '',
      fulfilled_property_code: pMap.get(r.fulfilled_property_id)?.property_code || '',
    }));
  }

  async function loadRequest(sb, id) {
    const { data } = await sb.from('client_requests').select('*').eq('id', Number(id)).maybeSingle();
    if (!data) return null;
    const [hydrated] = await hydrateRequests(sb, [data]);
    return hydrated;
  }

  async function generateNextRequestCode(sb) {
    const { data: seq } = await sb.from('client_request_sequence').select('prefix, last_number').eq('id', 1).maybeSingle();
    const prefix = seq?.prefix || 'REQ';
    let next = (seq?.last_number || 0) + 1;
    let candidate = `${prefix}-${String(next).padStart(4, '0')}`;
    while (true) {
      const { data: ex } = await sb.from('client_requests').select('id').eq('request_code', candidate).maybeSingle();
      if (!ex) break;
      next += 1;
      candidate = `${prefix}-${String(next).padStart(4, '0')}`;
    }
    await sb.from('client_request_sequence').upsert({ id: 1, prefix, last_number: next });
    return candidate;
  }

  async function getDefaultExternalStaffId(sb) {
    const val = await getSetting(sb, 'default_external_request_staff_id', '');
    const id = Number(val);
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  async function getConfirmDays(sb) {
    const val = Number(await getSetting(sb, 'request_confirm_days', '30'));
    return val > 0 ? val : 30;
  }

  function needsFollowup(r, cDays) {
    if (r.is_draft || !['active', 'negotiating'].includes(r.status)) return false;
    const today = new Date().toISOString().slice(0, 10);
    if (r.next_followup_date && r.next_followup_date <= today) return true;
    const base = r.last_confirmed_at || r.created_at;
    const days = (Date.now() - new Date(base).getTime()) / 86400000;
    return days >= cDays;
  }

  function staleDays(r) {
    const base = r.updated_at || r.created_at;
    return Math.floor((Date.now() - new Date(base).getTime()) / 86400000);
  }

  function normalizeBody(body, user, existing = null, defaultExternalStaffId = null) {
    const b = { ...(body || {}) };
    b.is_draft = Boolean(b.is_draft);
    if (isOfficePartner(user)) {
      b.source_type = 'cooperating_office';
      b.cooperating_office_id = user.cooperating_office_id;
      b.external_broker_id = null;
    }
    b.source_type = b.source_type || 'direct_office';
    if (b.source_type !== 'cooperating_office') {
      b.cooperating_office_id = null;
      b.coop_person_name = '';
      b.coop_person_phone = '';
    }
    if (b.source_type !== 'external_broker') b.external_broker_id = null;
    if (!b.assigned_staff_id && b.source_type !== 'direct_office') {
      b.assigned_staff_id = existing?.assigned_staff_id || defaultExternalStaffId;
    }
    b.preferred_areas = Array.isArray(b.preferred_areas) ? [...new Set(b.preferred_areas.map((a) => String(a).trim()).filter(Boolean))] : [];
    b.preferred_governorates = Array.isArray(b.preferred_governorates) ? [...new Set(b.preferred_governorates.filter(Boolean))] : [];
    b.all_kuwait = Boolean(b.all_kuwait);
    if (b.all_kuwait) {
      b.preferred_areas = [];
      b.preferred_governorates = [];
    }
    const blocks = b.area_blocks && typeof b.area_blocks === 'object' ? b.area_blocks : {};
    b.area_blocks = Object.fromEntries(Object.entries(blocks).filter(([k, v]) => b.preferred_areas.includes(k) && String(v || '').trim()));
    b.specs = b.specs && typeof b.specs === 'object' ? b.specs : {};
    b.budget_mode = ['strict', 'flex', 'open'].includes(b.budget_mode) ? b.budget_mode : 'strict';
    if (b.budget_mode !== 'flex') b.budget_flex_pct = 0;
    if (b.budget_mode === 'open') {
      b.budget_min = null;
      b.budget_max = null;
    }
    b.rent_period = b.operation_type === 'rent' && b.rent_period === 'yearly' ? 'yearly' : 'monthly';
    return b;
  }

  async function validateSources(sb, b, fieldErrors) {
    if (b.assigned_staff_id) {
      const { data: st } = await sb.from('our_staff').select('id').eq('id', Number(b.assigned_staff_id)).eq('is_active', true).maybeSingle();
      if (!st) fieldErrors.assigned_staff_id = 'الموظف المسؤول غير مسجل ضمن موظفي شركة فيلا';
    }
    if (b.source_type === 'cooperating_office' && b.cooperating_office_id) {
      const { data: office } = await sb.from('cooperating_offices').select('id').eq('id', Number(b.cooperating_office_id)).maybeSingle();
      if (!office) fieldErrors.cooperating_office_id = 'المكتب المتعاون غير مسجل';
    }
    if (b.source_type === 'external_broker' && b.external_broker_id) {
      const { data: br } = await sb.from('external_brokers').select('id').eq('id', Number(b.external_broker_id)).eq('is_active', true).maybeSingle();
      if (!br) fieldErrors.external_broker_id = 'المسوق الخارجي غير مسجل';
    }
    if (b.client_id) {
      const { data: cl } = await sb.from('clients').select('id').eq('id', Number(b.client_id)).maybeSingle();
      if (!cl) fieldErrors.client_name = 'العميل المختار غير موجود';
    }
  }

  async function resolveClient(sb, b, user) {
    if (b.source_type !== 'direct_office') return Number(b.client_id) || null;
    if (b.client_id) return Number(b.client_id);
    const phone = String(b.client_phone || '').trim();
    const name = String(b.client_name || '').trim();
    if (!isValidPhone(phone) || !isValidFullName(name)) return null;
    const { data: existing } = await sb.from('clients').select('id').eq('phone', phone).maybeSingle();
    if (existing) return existing.id;
    const { data: created } = await sb.from('clients').insert({
      full_name: name,
      civil_id: '',
      phone,
      secondary_phone: '',
      address: 'الكويت - مسجل عبر طلبات العملاء',
      client_type: b.operation_type === 'rent' ? 'tenant' : 'buyer',
      notes: String(b.client_notes || ''),
      created_by: user.id,
    }).select('id').single();
    return created?.id || null;
  }

  async function findDuplicateRequests(sb, b, excludeId = null) {
    const phone = String(b.client_phone || '').trim();
    if (!b.client_id && !phone) return [];
    const { data: rows } = await sb
      .from('client_requests')
      .select('id, request_code, client_id, client_phone_text, property_type, operation_type, preferred_areas, all_kuwait, status, created_at, is_deleted, clients(phone)')
      .eq('property_type', b.property_type)
      .eq('operation_type', b.operation_type)
      .not('status', 'in', '("fulfilled","cancelled","closed")');
    return (rows || [])
      .filter((r) => !r.is_deleted && (!excludeId || r.id !== Number(excludeId)))
      .filter((r) => (b.client_id && Number(r.client_id) === Number(b.client_id)) || (phone && (r.clients?.phone === phone || r.client_phone_text === phone)))
      .filter((r) => {
        const areas = parseJson(r.preferred_areas, []);
        if (b.all_kuwait || r.all_kuwait || areas.length === 0 || b.preferred_areas.length === 0) return true;
        return areas.some((a) => b.preferred_areas.includes(a));
      })
      .map((r) => ({
        id: r.id,
        request_code: r.request_code || 'مسودة',
        status: r.status,
        status_label: requestStatusLabel(r.status),
        created_at: r.created_at,
      }));
  }

  function findMatchesInMemory(req, activeProps, matchSettings) {
    if (req.is_draft || req.approval_status !== 'approved' || !['active', 'negotiating'].includes(req.status)) return [];
    const matches = [];
    for (const p of activeProps) {
      const scored = scorePair(req, p, matchSettings);
      if (!scored) continue;
      matches.push({
        ...p,
        match_type: scored.grade === 'exact' ? 'exact' : 'near',
        match_score: scored.score,
        match_reasons: scored.reasons,
        unconfirmed_fields: scored.differences,
      });
    }
    return matches.sort((a, b) => b.match_score - a.match_score);
  }

  async function getMatchSettingsMap(sb) {
    const { data } = await sb.from('system_settings').select('key, value').like('key', 'match_%');
    const map = Object.fromEntries(Object.entries(MATCH_SETTING_DEFAULTS).map(([k, d]) => [k, Number(d.value)]));
    for (const r of data || []) {
      const n = Number(r.value);
      if (r.key in map && Number.isFinite(n)) map[r.key] = n;
    }
    return map;
  }

  // ---------- Endpoints ----------
  app.get('/api/client-requests/meta', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const officePartner = isOfficePartner(req.user);
    const [{ data: staff }, { data: offices }, { data: brokers }, defaultExt, cDays] = await Promise.all([
      sb.from('our_staff').select('id, full_name, job_title, phone').eq('is_active', true).order('full_name'),
      sb.from('cooperating_offices').select('id, office_name').order('office_name'),
      officePartner ? { data: [] } : sb.from('external_brokers').select('id, full_name, phone').eq('is_active', true).order('full_name'),
      getDefaultExternalStaffId(sb),
      getConfirmDays(sb),
    ]);
    const filteredOffices = (offices || [])
      .filter((o) => !officePartner || o.id === Number(req.user.cooperating_office_id))
      .map((o) => ({ id: o.id, office_name: o.office_name, staff_members: [] }));
    res.json({
      staff: staff || [],
      offices: filteredOffices,
      external_brokers: brokers || [],
      default_external_staff_id: defaultExt,
      confirm_days: cDays,
      role: roleOf(req.user),
      is_manager: isManager(req.user),
      is_office_partner: officePartner,
      office_id: req.user.cooperating_office_id || null,
    });
  });

  app.get('/api/client-requests/clients/search', requireAuth, async (req, res) => {
    if (isOfficePartner(req.user)) return res.json([]);
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const sb = getSupabase();
    const { data: clients } = await sb
      .from('clients')
      .select('id, full_name, phone, created_by')
      .or(`full_name.ilike.%${q}%,phone.ilike.%${q}%`)
      .order('full_name')
      .limit(15);
    const ids = (clients || []).map((c) => c.id);
    const { data: reqs } = ids.length
      ? await sb.from('client_requests').select('id, client_id, is_deleted').in('client_id', ids)
      : { data: [] };
    res.json((clients || []).map((c) => {
      const full = isManager(req.user) || c.created_by === req.user.id;
      const count = (reqs || []).filter((r) => r.client_id === c.id && !r.is_deleted).length;
      return { id: c.id, full_name: c.full_name, phone: full ? c.phone : maskPhoneDigits(c.phone), phone_masked: !full, requests_count: count };
    }));
  });

  app.get('/api/client-requests/clients/:clientId/requests', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const { data } = await sb.from('client_requests').select('*').eq('client_id', Number(req.params.clientId)).order('id', { ascending: false });
    const rows = await hydrateRequests(sb, data || []);
    res.json(rows.filter((r) => canViewRequest(req.user, r)).map((r) => {
      const s = sanitizeRequest(r, req.user);
      return {
        id: s.id, request_code: s.request_code, property_type: s.property_type, operation_type: s.operation_type,
        status: s.status, status_label: s.status_label, preferred_areas: s.preferred_areas, all_kuwait: s.all_kuwait, created_at: s.created_at,
      };
    }));
  });

  app.get('/api/client-requests', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const [{ data: rawReqs }, { data: rawProps }, matchSettings, cDays] = await Promise.all([
      sb.from('client_requests').select('*').order('id', { ascending: false }),
      sb.from('properties').select('*').eq('is_draft', false).in('followup_status', ['available', 'negotiating']),
      getMatchSettingsMap(sb),
      getConfirmDays(sb),
    ]);
    const rows = await hydrateRequests(sb, rawReqs || []);
    const activeProps = (rawProps || []).filter((p) => !p.is_deleted);
    const visible = rows.filter((r) => canViewRequest(req.user, r));

    const items = visible.map((r) => {
      const matches = isOfficePartner(req.user) ? [] : findMatchesInMemory(r, activeProps, matchSettings);
      const exact = matches.filter((m) => m.match_type === 'exact').length;
      return {
        ...sanitizeRequest(r, req.user),
        matches_count: matches.length,
        exact_matches_count: exact,
        near_matches_count: matches.length - exact,
        needs_followup: needsFollowup(r, cDays),
        days_since_update: staleDays(r),
        can_edit: canEditRequest(req.user, r),
      };
    });

    const finals = items.filter((r) => !r.is_draft);
    const counters = {
      total: finals.length,
      active: finals.filter((r) => r.status === 'active').length,
      negotiating: finals.filter((r) => ['negotiating', 'matched'].includes(r.status)).length,
      pending_approval: finals.filter((r) => ['pending', 'needs_info'].includes(r.approval_status)).length,
      needs_followup: finals.filter((r) => r.needs_followup).length,
      with_matches: finals.filter((r) => r.matches_count > 0).length,
      without_matches: finals.filter((r) => r.matches_count === 0 && ['active', 'negotiating'].includes(r.status) && r.approval_status === 'approved').length,
      paused: finals.filter((r) => r.status === 'paused').length,
      fulfilled: finals.filter((r) => ['fulfilled', 'closed'].includes(r.status)).length,
      cancelled: finals.filter((r) => r.status === 'cancelled').length,
      drafts: items.length - finals.length,
    };
    res.json({ items, counters });
  });

  app.get('/api/client-requests/:id', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود أو لا تملك صلاحية الاطلاع عليه' });

    const [{ data: rawProps }, matchSettings, cDays, { data: pres }, { data: folls }, { data: hist }, { data: users }, { data: staff }] = await Promise.all([
      sb.from('properties').select('*').eq('is_draft', false).in('followup_status', ['available', 'negotiating']),
      getMatchSettingsMap(sb),
      getConfirmDays(sb),
      sb.from('client_request_presented').select('*, properties(property_code, area, asking_price)').eq('request_id', r.id).order('id', { ascending: false }),
      sb.from('client_request_followups').select('*').eq('request_id', r.id).order('id', { ascending: false }),
      sb.from('audit_logs').select('*').eq('entity_type', 'client_request').eq('entity_id', r.id).order('id', { ascending: false }),
      sb.from('users').select('id, full_name'),
      sb.from('our_staff').select('id, full_name'),
    ]);

    const uMap = new Map((users || []).map((u) => [u.id, u.full_name]));
    const sMap = new Map((staff || []).map((s) => [s.id, s.full_name]));
    const activeProps = (rawProps || []).filter((p) => !p.is_deleted);
    const matches = (isOfficePartner(req.user) ? [] : findMatchesInMemory(r, activeProps, matchSettings)).map((m) => {
      const masked = maskPropertyOwner(m, req.user);
      return {
        id: m.id, property_code: m.property_code, property_type: m.property_type, governorate: m.governorate, area: m.area,
        block: isOfficePartner(req.user) ? '' : masked.block, area_sqm: m.area_sqm, asking_price: m.asking_price, rent_period: m.rent_period,
        site_nature: m.site_nature, match_type: m.match_type, match_reasons: m.match_reasons, unconfirmed_fields: m.unconfirmed_fields,
      };
    });

    const presented = (pres || []).map((p) => ({
      ...p,
      property_code: p.properties?.property_code || '',
      area: p.properties?.area || '',
      asking_price: p.properties?.asking_price || null,
      presented_by_name: uMap.get(p.presented_by) || '',
    }));
    const followups = (folls || []).map((f) => ({
      ...f,
      staff_name: sMap.get(f.staff_id) || '',
      user_name: uMap.get(f.user_id) || '',
    }));
    const history = (hist || []).map((h) => ({ ...h, user_name: uMap.get(h.user_id) || '' }));

    const presentedIds = new Set(presented.map((p) => p.property_id));
    const latestByProperty = new Map();
    for (const p of presented) if (!latestByProperty.has(p.property_id)) latestByProperty.set(p.property_id, p);
    const latest = [...latestByProperty.values()];
    const card = {
      matches: matches.length,
      exact_matches: matches.filter((m) => m.match_type === 'exact').length,
      presented: presentedIds.size,
      not_presented: matches.filter((m) => !presentedIds.has(m.id)).length,
      liked: latest.filter((p) => p.feedback === 'liked').length,
      disliked: latest.filter((p) => p.feedback === 'disliked').length,
      wants_viewing: latest.filter((p) => p.feedback === 'wants_viewing').length,
      communications: followups.filter((f) => ['call', 'whatsapp', 'meeting'].includes(f.entry_type)).length,
      followups: followups.length,
      history: history.length,
      next_followup_date: r.next_followup_date,
    };

    res.json({
      ...sanitizeRequest(r, req.user),
      needs_followup: needsFollowup(r, cDays),
      can_edit: canEditRequest(req.user, r),
      matches,
      presented,
      followups,
      history,
      card,
    });
  });

  app.post('/api/client-requests/check-duplicate', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const defaultExt = await getDefaultExternalStaffId(sb);
    const b = normalizeBody(req.body, req.user, null, defaultExt);
    res.json({ duplicates: await findDuplicateRequests(sb, b, req.body?.exclude_id) });
  });

  app.post('/api/client-requests', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const defaultExt = await getDefaultExternalStaffId(sb);
    const b = normalizeBody(req.body, req.user, null, defaultExt);

    if (b.submit_token) {
      const { data: already } = await sb.from('client_requests').select('id, request_code, is_draft').eq('submit_token', String(b.submit_token)).maybeSingle();
      if (already) {
        return res.json({ id: already.id, request_code: already.request_code, is_draft: already.is_draft, duplicate_submit: true, message: 'تم استلام هذا الطلب مسبقاً (منع تكرار الحفظ)' });
      }
    }

    const { errors, fieldErrors } = validateClientRequestV2(b, { isDraft: b.is_draft });
    await validateSources(sb, b, fieldErrors);
    const allErrors = [...new Set([...errors, ...Object.values(fieldErrors)])];
    if (allErrors.length > 0) return res.status(400).json({ error: allErrors[0], errors: allErrors, fieldErrors });

    if (!b.is_draft && !b.confirm_duplicate) {
      const duplicates = await findDuplicateRequests(sb, b);
      if (duplicates.length > 0) {
        return res.status(409).json({ error: 'تنبيه: يوجد طلب مشابه مسجل لنفس العميل', duplicates, requires_confirmation: true });
      }
    }

    const clientId = await resolveClient(sb, b, req.user);
    const code = b.is_draft ? null : await generateNextRequestCode(sb);
    const approvalStatus = b.source_type === 'cooperating_office' ? 'pending' : 'approved';
    const nowIso = new Date().toISOString();

    const { data: inserted, error } = await sb.from('client_requests').insert({
      request_code: code,
      is_draft: b.is_draft,
      client_id: clientId,
      client_name_text: String(b.client_name || '').trim(),
      client_phone_text: String(b.client_phone || '').trim(),
      client_notes: String(b.client_notes || ''),
      operation_type: b.operation_type || 'buy',
      property_type: b.property_type || 'land',
      preferred_governorates: b.preferred_governorates,
      preferred_areas: b.preferred_areas,
      area_blocks: b.area_blocks,
      all_kuwait: b.all_kuwait,
      budget_min: numOrNull(b.budget_min),
      budget_max: numOrNull(b.budget_max),
      budget_mode: b.budget_mode,
      budget_flex_pct: numOrNull(b.budget_flex_pct) || 0,
      rent_period: b.rent_period,
      min_area_sqm: numOrNull(b.min_area_sqm),
      max_area_sqm: numOrNull(b.max_area_sqm),
      specs_json: b.specs,
      notes: String(b.notes || ''),
      internal_notes: String(b.internal_notes || ''),
      status: 'active',
      approval_status: approvalStatus,
      source_type: b.source_type,
      cooperating_office_id: b.cooperating_office_id ? Number(b.cooperating_office_id) : null,
      coop_person_name: String(b.coop_person_name || ''),
      coop_person_phone: String(b.coop_person_phone || ''),
      external_broker_id: b.external_broker_id ? Number(b.external_broker_id) : null,
      assigned_staff_id: b.assigned_staff_id ? Number(b.assigned_staff_id) : null,
      next_followup_date: b.next_followup_date || null,
      last_confirmed_at: nowIso,
      submit_token: b.submit_token ? String(b.submit_token) : null,
      created_by: req.user.id,
      updated_at: nowIso,
    }).select('*').single();

    if (error) return res.status(400).json({ error: error.message });

    await logAudit(sb, req.user.id, b.is_draft ? 'request_draft_created' : 'request_created', 'client_request', inserted.id,
      b.is_draft ? 'حفظ طلب عميل كمسودة' : `إنشاء طلب العميل ${code}`);
    await syncMatchesSupabase(sb);

    const [{ data: rawProps }, matchSettings] = await Promise.all([
      sb.from('properties').select('*').eq('is_draft', false).in('followup_status', ['available', 'negotiating']),
      getMatchSettingsMap(sb),
    ]);
    const matches = findMatchesInMemory(inserted, (rawProps || []).filter((p) => !p.is_deleted), matchSettings);

    res.status(201).json({
      id: inserted.id,
      request_code: code,
      is_draft: b.is_draft,
      approval_status: inserted.approval_status,
      matches_count: matches.length,
      message: b.is_draft
        ? 'تم حفظ الطلب كمسودة (بدون رقم نهائي)'
        : inserted.approval_status === 'pending'
        ? `تم حفظ الطلب ${code} وهو بانتظار اعتماد المدير قبل دخوله المطابقة`
        : `تم حفظ الطلب ${code} والعثور على ${matches.length} عقار مطابق`,
    });
  });

  app.put('/api/client-requests/:id', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const existing = await loadRequest(sb, req.params.id);
    if (!existing || !canViewRequest(req.user, existing)) return res.status(404).json({ error: 'الطلب غير موجود' });
    if (!canEditRequest(req.user, existing)) return res.status(403).json({ error: 'لا تملك صلاحية تعديل هذا الطلب' });

    const defaultExt = await getDefaultExternalStaffId(sb);
    const b = normalizeBody(req.body, req.user, existing, defaultExt);
    if (!existing.is_draft) b.is_draft = false;
    if (!isManager(req.user) && existing.assigned_staff_id && Number(b.assigned_staff_id) !== Number(existing.assigned_staff_id)) {
      return res.status(403).json({ error: 'نقل مسؤولية الطلب يتم عبر إجراء «نقل المسؤولية» وبموافقة المدير' });
    }

    const { errors, fieldErrors } = validateClientRequestV2({ ...b, client_id: b.client_id || existing.client_id }, { isDraft: b.is_draft });
    await validateSources(sb, b, fieldErrors);
    const allErrors = [...new Set([...errors, ...Object.values(fieldErrors)])];
    if (allErrors.length > 0) return res.status(400).json({ error: allErrors[0], errors: allErrors, fieldErrors });

    const clientId = await resolveClient(sb, { ...b, client_id: b.client_id || existing.client_id }, req.user);
    const code = !b.is_draft && !existing.request_code ? await generateNextRequestCode(sb) : existing.request_code;
    let approval = existing.approval_status;
    let approvedBy = existing.approved_by;
    if (b.source_type === 'cooperating_office' && (existing.source_type !== 'cooperating_office' || ['rejected', 'needs_info'].includes(approval))) {
      approval = 'pending';
      approvedBy = null;
    } else if (b.source_type !== 'cooperating_office' && existing.source_type === 'cooperating_office') {
      approval = 'approved';
    }

    const { data: updated, error } = await sb.from('client_requests').update({
      request_code: code,
      is_draft: b.is_draft,
      client_id: clientId,
      client_name_text: String(b.client_name ?? existing.client_name_text ?? '').trim(),
      client_phone_text: String(b.client_phone ?? existing.client_phone_text ?? '').trim(),
      client_notes: String(b.client_notes ?? existing.client_notes ?? ''),
      operation_type: b.operation_type || existing.operation_type,
      property_type: b.property_type || existing.property_type,
      preferred_governorates: b.preferred_governorates,
      preferred_areas: b.preferred_areas,
      area_blocks: b.area_blocks,
      all_kuwait: b.all_kuwait,
      budget_min: numOrNull(b.budget_min),
      budget_max: numOrNull(b.budget_max),
      budget_mode: b.budget_mode,
      budget_flex_pct: numOrNull(b.budget_flex_pct) || 0,
      rent_period: b.rent_period,
      min_area_sqm: numOrNull(b.min_area_sqm),
      max_area_sqm: numOrNull(b.max_area_sqm),
      specs_json: b.specs,
      notes: String(b.notes ?? existing.notes ?? ''),
      internal_notes: String(b.internal_notes ?? existing.internal_notes ?? ''),
      approval_status: approval,
      approved_by: approvedBy,
      source_type: b.source_type,
      cooperating_office_id: b.cooperating_office_id ? Number(b.cooperating_office_id) : null,
      coop_person_name: String(b.coop_person_name || ''),
      coop_person_phone: String(b.coop_person_phone || ''),
      external_broker_id: b.external_broker_id ? Number(b.external_broker_id) : null,
      assigned_staff_id: b.assigned_staff_id ? Number(b.assigned_staff_id) : null,
      next_followup_date: b.next_followup_date || null,
      updated_at: new Date().toISOString(),
    }).eq('id', existing.id).select('*').single();

    if (error) return res.status(400).json({ error: error.message });

    await logAudit(sb, req.user.id, existing.is_draft && code ? 'request_finalized' : 'request_updated', 'client_request', existing.id,
      existing.is_draft && code ? `اعتماد المسودة وإصدار رقم الطلب ${code}` : 'تعديل رغبات العميل وإعادة المطابقة');
    await syncMatchesSupabase(sb);

    const [{ data: rawProps }, matchSettings] = await Promise.all([
      sb.from('properties').select('*').eq('is_draft', false).in('followup_status', ['available', 'negotiating']),
      getMatchSettingsMap(sb),
    ]);
    const matches = findMatchesInMemory(updated, (rawProps || []).filter((p) => !p.is_deleted), matchSettings);
    res.json({ id: existing.id, request_code: code, matches_count: matches.length, message: `تم تحديث الطلب وإعادة المطابقة (${matches.length} عقار مطابق)` });
  });

  app.post('/api/client-requests/:id/approval', requireAuth, async (req, res) => {
    if (!isManager(req.user)) return res.status(403).json({ error: 'اعتماد الطلبات متاح للمدير فقط' });
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
    const { decision, note = '' } = req.body || {};
    const map = { approve: 'approved', reject: 'rejected', needs_info: 'needs_info' };
    if (!map[decision]) return res.status(400).json({ error: 'قرار الاعتماد غير صالح' });
    if (decision !== 'approve' && !String(note).trim()) return res.status(400).json({ error: 'يرجى توضيح سبب الرفض أو البيانات المطلوب استكمالها' });
    const nowIso = new Date().toISOString();
    await sb.from('client_requests').update({
      approval_status: map[decision],
      approval_note: String(note).trim(),
      approved_by: decision === 'approve' ? req.user.id : null,
      approved_at: nowIso,
      updated_at: nowIso,
    }).eq('id', r.id);
    await logAudit(sb, req.user.id, `request_${map[decision]}`, 'client_request', r.id, `قرار الاعتماد: ${map[decision]}${note ? ` — ${note}` : ''}`);
    await syncMatchesSupabase(sb);
    res.json({ message: decision === 'approve' ? 'تم اعتماد الطلب وإدخاله في المطابقة' : decision === 'reject' ? 'تم رفض الطلب' : 'تم طلب استكمال البيانات' });
  });

  app.patch('/api/client-requests/:id/status', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
    if (!canEditRequest(req.user, r) && !isManager(req.user)) return res.status(403).json({ error: 'لا تملك صلاحية تغيير حالة هذا الطلب' });
    if (r.is_draft) return res.status(400).json({ error: 'يجب حفظ المسودة كطلب نهائي قبل تغيير حالته' });
    const { status, note = '' } = req.body || {};
    if (!['active', 'negotiating', 'paused', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: status === 'fulfilled' ? 'تنفيذ الطلب يتم عبر إجراء «ربط الطلب بالصفقة المنفذة»' : 'حالة الطلب غير صالحة' });
    }
    const nowIso = new Date().toISOString();
    const upd = { status, updated_at: nowIso };
    if (status === 'active') upd.last_confirmed_at = nowIso;
    await sb.from('client_requests').update(upd).eq('id', r.id);
    await logAudit(sb, req.user.id, r.status === 'paused' && status === 'active' ? 'request_reactivated' : 'request_status_changed', 'client_request', r.id,
      `تغيير حالة الطلب إلى «${requestStatusLabel(status)}»${note ? ` — ${note}` : ''}`);
    await syncMatchesSupabase(sb);
    res.json({ message: `تم تحديث حالة الطلب إلى «${requestStatusLabel(status)}»` });
  });

  app.post('/api/client-requests/:id/confirm', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
    const nowIso = new Date().toISOString();
    await sb.from('client_requests').update({ last_confirmed_at: nowIso, updated_at: nowIso }).eq('id', r.id);
    await logAudit(sb, req.user.id, 'request_confirmed', 'client_request', r.id, 'تأكيد استمرار رغبة العميل في الطلب');
    res.json({ message: 'تم تأكيد استمرار الطلب' });
  });

  app.post('/api/client-requests/:id/followups', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
    const { entry_type = 'followup', summary = '', result = '', delivery_confirmed = false, next_followup_date = null, staff_id = null } = req.body || {};
    if (!['call', 'whatsapp', 'meeting', 'followup', 'note'].includes(entry_type)) return res.status(400).json({ error: 'نوع التواصل غير صالح' });
    if (!String(summary).trim()) return res.status(400).json({ error: 'يرجى كتابة ملخص التواصل أو المتابعة' });
    await sb.from('client_request_followups').insert({
      request_id: r.id,
      entry_type,
      summary: String(summary).trim(),
      result: String(result || ''),
      delivery_confirmed: entry_type === 'whatsapp' && Boolean(delivery_confirmed),
      next_followup_date: next_followup_date || null,
      staff_id: staff_id ? Number(staff_id) : r.assigned_staff_id,
      user_id: req.user.id,
    });
    const upd = { updated_at: new Date().toISOString() };
    if (next_followup_date) upd.next_followup_date = next_followup_date;
    await sb.from('client_requests').update(upd).eq('id', r.id);
    res.status(201).json({ message: 'تم تسجيل المتابعة' });
  });

  app.post('/api/client-requests/:id/presented', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
    const { property_id, channel = 'whatsapp', delivery_confirmed = false, notes = '', confirm_repeat = false } = req.body || {};
    const { data: prop } = await sb.from('properties').select('id, property_code, is_draft').eq('id', Number(property_id)).maybeSingle();
    if (!prop || prop.is_draft) return res.status(404).json({ error: 'العقار غير موجود' });
    const { data: prev } = await sb.from('client_request_presented').select('presented_at').eq('request_id', r.id).eq('property_id', prop.id).order('id', { ascending: false }).limit(1).maybeSingle();
    if (prev && !confirm_repeat) {
      return res.status(409).json({ error: `تنبيه: سبق عرض العقار ${prop.property_code} على العميل بتاريخ ${String(prev.presented_at).slice(0, 10)}`, requires_confirmation: true });
    }
    await sb.from('client_request_presented').insert({
      request_id: r.id,
      property_id: prop.id,
      channel: ['whatsapp', 'call', 'meeting', 'viewing', 'other'].includes(channel) ? channel : 'other',
      delivery_confirmed: Boolean(delivery_confirmed),
      notes: String(notes || ''),
      presented_by: req.user.id,
    });
    await sb.from('client_requests').update({ updated_at: new Date().toISOString() }).eq('id', r.id);
    res.status(201).json({ message: delivery_confirmed ? 'تم تسجيل عرض العقار (إرسال مؤكد)' : 'تم تسجيل عرض العقار (بانتظار تأكيد الإرسال)' });
  });

  app.patch('/api/client-requests/:id/presented/:logId', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
    const { feedback, feedback_reason = '', notes, delivery_confirmed } = req.body || {};
    if (feedback && !['liked', 'disliked', 'wants_viewing'].includes(feedback)) return res.status(400).json({ error: 'رأي العميل غير صالح' });
    const { data: log } = await sb.from('client_request_presented').select('*').eq('id', Number(req.params.logId)).eq('request_id', r.id).maybeSingle();
    if (!log) return res.status(404).json({ error: 'سجل العرض غير موجود' });
    const upd = { feedback_reason: String(feedback_reason || '') };
    if (feedback) { upd.feedback = feedback; upd.feedback_at = new Date().toISOString(); }
    if (notes !== undefined) upd.notes = notes;
    if (delivery_confirmed !== undefined) upd.delivery_confirmed = Boolean(delivery_confirmed);
    await sb.from('client_request_presented').update(upd).eq('id', log.id);
    res.json({ message: 'تم تسجيل رأي العميل' });
  });

  app.post('/api/client-requests/:id/transfer', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r) || isOfficePartner(req.user)) return res.status(404).json({ error: 'الطلب غير موجود' });
    const { to_staff_id, reason = '' } = req.body || {};
    const { data: staff } = await sb.from('our_staff').select('id, full_name').eq('id', Number(to_staff_id)).eq('is_active', true).maybeSingle();
    if (!staff) return res.status(400).json({ error: 'يرجى اختيار موظف فيلا المحوّل إليه' });
    if (Number(staff.id) === Number(r.assigned_staff_id)) return res.status(400).json({ error: 'الموظف المختار هو المسؤول الحالي عن الطلب' });
    const nowIso = new Date().toISOString();
    if (isManager(req.user)) {
      await sb.from('client_requests').update({
        assigned_staff_id: staff.id, transfer_to_staff_id: null, transfer_requested_by: null, transfer_reason: '', updated_at: nowIso,
      }).eq('id', r.id);
      await logAudit(sb, req.user.id, 'request_transferred', 'client_request', r.id, `نقل مسؤولية الطلب إلى ${staff.full_name}${reason ? ` — ${reason}` : ''}`);
      return res.json({ message: `تم نقل مسؤولية الطلب إلى ${staff.full_name}` });
    }
    await sb.from('client_requests').update({
      transfer_to_staff_id: staff.id, transfer_requested_by: req.user.id, transfer_reason: String(reason || ''), updated_at: nowIso,
    }).eq('id', r.id);
    await logAudit(sb, req.user.id, 'request_transfer_requested', 'client_request', r.id, `طلب نقل المسؤولية إلى ${staff.full_name} (بانتظار موافقة المدير)`);
    res.json({ message: 'تم إرسال طلب نقل المسؤولية للمدير للموافقة' });
  });

  app.post('/api/client-requests/:id/transfer/decision', requireAuth, async (req, res) => {
    if (!isManager(req.user)) return res.status(403).json({ error: 'الموافقة على نقل المسؤولية متاحة للمدير فقط' });
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !r.transfer_to_staff_id) return res.status(404).json({ error: 'لا يوجد طلب نقل مسؤولية معلق' });
    const approve = Boolean(req.body?.approve);
    const upd = { transfer_to_staff_id: null, transfer_requested_by: null, transfer_reason: '' };
    if (approve) { upd.assigned_staff_id = r.transfer_to_staff_id; upd.updated_at = new Date().toISOString(); }
    await sb.from('client_requests').update(upd).eq('id', r.id);
    await logAudit(sb, req.user.id, approve ? 'request_transferred' : 'request_transfer_rejected', 'client_request', r.id,
      approve ? `الموافقة على نقل المسؤولية إلى ${r.transfer_to_staff_name}` : 'رفض طلب نقل المسؤولية');
    res.json({ message: approve ? 'تمت الموافقة على نقل المسؤولية' : 'تم رفض طلب نقل المسؤولية' });
  });

  app.post('/api/client-requests/:id/fulfil', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r) || isOfficePartner(req.user)) return res.status(404).json({ error: 'الطلب غير موجود' });
    if (!canEditRequest(req.user, r) && !isManager(req.user)) return res.status(403).json({ error: 'لا تملك صلاحية تنفيذ هذا الطلب' });
    const { property_code = '', fulfilled_date, fulfilled_price = null, deal_id = null } = req.body || {};
    const { data: prop } = await sb.from('properties').select('id, property_code').eq('property_code', String(property_code).trim()).maybeSingle();
    if (!prop) return res.status(400).json({ error: 'يرجى إدخال رمز عقار صحيح ومسجل لربطه بالطلب' });
    if (deal_id) {
      const { data: dl } = await sb.from('deals').select('id').eq('id', Number(deal_id)).maybeSingle();
      if (!dl) return res.status(400).json({ error: 'الصفقة المحددة غير موجودة' });
    }
    const price = fulfilled_price === null || fulfilled_price === '' ? null : Number(String(fulfilled_price).replace(/,/g, ''));
    if (price !== null && (!Number.isFinite(price) || price <= 0)) return res.status(400).json({ error: 'السعر الفعلي غير صالح (اتركه فارغاً إن لم يكن معروفاً)' });
    await sb.from('client_requests').update({
      status: 'fulfilled',
      fulfilled_property_id: prop.id,
      fulfilled_date: fulfilled_date || new Date().toISOString().slice(0, 10),
      fulfilled_price: price,
      fulfilled_deal_id: deal_id ? Number(deal_id) : null,
      updated_at: new Date().toISOString(),
    }).eq('id', r.id);
    await logAudit(sb, req.user.id, 'request_fulfilled', 'client_request', r.id, `تنفيذ الطلب وربطه بالعقار ${prop.property_code}`);
    await syncMatchesSupabase(sb);
    res.json({ message: `تم تنفيذ الطلب وربطه بالعقار ${prop.property_code}` });
  });

  app.get('/api/client-requests/:id/share', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const r = await loadRequest(sb, req.params.id);
    if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
    const kind = req.query.kind === 'circular' ? 'circular' : 'whatsapp';
    if (kind === 'circular' && r.is_draft) return res.status(400).json({ error: 'لا يمكن تعميم مسودة' });
    if (kind === 'circular' && r.approval_status !== 'approved') return res.status(400).json({ error: 'لا يمكن تعميم طلب غير معتمد' });
    const company = await getSetting(sb, 'company_name', 'فيلا لأعمال السمسرة');
    const phone = await getSetting(sb, 'company_phone', '');
    const areas = parseJson(r.preferred_areas, []);
    const blocks = parseJson(r.area_blocks, {});
    const fmt = (n) => Number(n).toLocaleString('en-US');
    const budget = r.budget_mode === 'open'
      ? 'مفتوحة'
      : r.budget_min && r.budget_max ? `من ${fmt(r.budget_min)} إلى ${fmt(r.budget_max)} د.ك`
      : r.budget_max ? `حتى ${fmt(r.budget_max)} د.ك` : r.budget_min ? `من ${fmt(r.budget_min)} د.ك` : 'غير محددة';
    const area = r.min_area_sqm && r.max_area_sqm ? `${fmt(r.min_area_sqm)} - ${fmt(r.max_area_sqm)} م²`
      : r.min_area_sqm ? `من ${fmt(r.min_area_sqm)} م²` : r.max_area_sqm ? `حتى ${fmt(r.max_area_sqm)} م²` : '';
    const lines = [
      `🏢 *${company}*`,
      kind === 'circular' ? '📣 *تعميم طلب عقاري*' : '📋 *طلب عميل*',
      r.request_code ? `🔖 رقم الطلب: ${r.request_code}` : null,
      `📌 مطلوب ${r.operation_type === 'rent' ? 'للإيجار' : 'للشراء'}: ${PROPERTY_TYPE_MAP[r.property_type]?.label || r.property_type}`,
      `📍 المناطق: ${r.all_kuwait ? 'جميع مناطق الكويت' : areas.map((a) => (blocks[a] ? `${a} (ق ${blocks[a]})` : a)).join('، ')}`,
      area ? `📐 المساحة: ${area}` : null,
      `💰 الميزانية${r.operation_type === 'rent' ? (r.rent_period === 'yearly' ? ' (سنوي)' : ' (شهري)') : ''}: ${budget}`,
      r.notes ? `📝 ملاحظات: ${r.notes}` : null,
      phone ? `📞 للتواصل: ${phone}` : null,
    ].filter(Boolean);
    if (kind === 'circular') await logAudit(sb, req.user.id, 'request_circular_generated', 'client_request', r.id, 'إنشاء نص تعميم للطلب (بدون بيانات العميل، دون إرسال تلقائي)');
    res.json({ text: lines.join('\n') });
  });
}
