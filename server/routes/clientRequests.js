import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, normalizeJobRole, logAudit, maskPhoneDigits, isPhonePrivacyEnabled, maskPropertyOwner } from '../middleware/auth.js';
import { findMatchesForClientRequest } from '../utils/matchingEngine.js';
import { generateNextRequestCode, getDefaultExternalRequestStaffId } from '../utils/requestHelpers.js';
import { validateClientRequestV2, requestStatusLabel } from '../../shared/requestRules.js';
import { isValidPhone, isValidFullName } from '../../shared/validationRules.js';
import { PROPERTY_TYPE_MAP } from '../../shared/constants.js';

const router = express.Router();

// ---------- Permissions & privacy (server-side, never UI-only) ----------
function roleOf(user) {
  const jr = normalizeJobRole(user);
  if (user?.cooperating_office_id) return 'office_partner';
  return jr;
}
const isManager = (user) => ['super_admin', 'sales_manager'].includes(roleOf(user));
const isOfficePartner = (user) => roleOf(user) === 'office_partner';

function canViewRequest(user, r) {
  if (!r || Number(r.is_deleted) === 1) return false;
  if (isOfficePartner(user)) return Number(r.cooperating_office_id) === Number(user.cooperating_office_id);
  if (Number(r.is_draft) === 1) return isManager(user) || r.created_by === user.id;
  return true;
}

function canEditRequest(user, r) {
  if (!canViewRequest(user, r)) return false;
  if (isManager(user)) return true;
  if (isOfficePartner(user)) return ['pending', 'needs_info', 'rejected'].includes(r.approval_status) || Number(r.is_draft) === 1;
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
    } else if (isPhonePrivacyEnabled()) {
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

function parseJson(raw, fallback) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '');
  } catch {
    return fallback;
  }
}

const BASE_SELECT = `
  SELECT cr.*,
    c.full_name AS joined_client_name, c.phone AS joined_client_phone,
    os.full_name AS assigned_staff_name, os.phone AS assigned_staff_phone,
    ts.full_name AS transfer_to_staff_name,
    u.full_name AS created_by_name,
    au.full_name AS approved_by_name,
    co.office_name AS cooperating_office_name,
    eb.full_name AS external_broker_name,
    fp.property_code AS fulfilled_property_code
  FROM client_requests cr
  LEFT JOIN clients c ON c.id = cr.client_id
  LEFT JOIN our_staff os ON os.id = cr.assigned_staff_id
  LEFT JOIN our_staff ts ON ts.id = cr.transfer_to_staff_id
  LEFT JOIN users u ON u.id = cr.created_by
  LEFT JOIN users au ON au.id = cr.approved_by
  LEFT JOIN cooperating_offices co ON co.id = cr.cooperating_office_id
  LEFT JOIN external_brokers eb ON eb.id = cr.external_broker_id
  LEFT JOIN properties fp ON fp.id = cr.fulfilled_property_id
`;

function loadRequest(id) {
  return db.prepare(`${BASE_SELECT} WHERE cr.id = ?`).get(Number(id));
}

function confirmDays() {
  const v = Number(db.prepare(`SELECT value FROM system_settings WHERE key = 'request_confirm_days'`).get()?.value);
  return v > 0 ? v : 30;
}

function needsFollowup(r) {
  if (Number(r.is_draft) === 1 || !['active', 'negotiating'].includes(r.status)) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (r.next_followup_date && r.next_followup_date <= today) return true;
  const base = r.last_confirmed_at || r.created_at;
  const days = (Date.now() - new Date(String(base).replace(' ', 'T') + 'Z').getTime()) / 86400000;
  return days >= confirmDays();
}

function staleDays(r) {
  const base = r.updated_at || r.created_at;
  return Math.floor((Date.now() - new Date(String(base).replace(' ', 'T') + 'Z').getTime()) / 86400000);
}

function snapshotForHistory(r) {
  return JSON.stringify({
    operation_type: r.operation_type,
    property_type: r.property_type,
    preferred_areas: parseJson(r.preferred_areas, []),
    all_kuwait: r.all_kuwait,
    area_blocks: parseJson(r.area_blocks, {}),
    budget_min: r.budget_min,
    budget_max: r.budget_max,
    budget_mode: r.budget_mode,
    budget_flex_pct: r.budget_flex_pct,
    min_area_sqm: r.min_area_sqm,
    max_area_sqm: r.max_area_sqm,
    specs: parseJson(r.specs_json, {}),
    status: r.status,
    assigned_staff_id: r.assigned_staff_id,
  });
}

// ---------- Input normalization ----------
function normalizeBody(body, user, existing = null) {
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
    b.assigned_staff_id = existing?.assigned_staff_id || getDefaultExternalRequestStaffId();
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

const numOrNull = (v) => (v === undefined || v === null || v === '' ? null : Number(String(v).replace(/,/g, '')));

function validateSources(b, fieldErrors) {
  if (b.assigned_staff_id && !db.prepare('SELECT id FROM our_staff WHERE id = ? AND is_active = 1').get(Number(b.assigned_staff_id))) {
    fieldErrors.assigned_staff_id = 'الموظف المسؤول غير مسجل ضمن موظفي شركة فيلا';
  }
  if (b.source_type === 'cooperating_office' && b.cooperating_office_id) {
    const office = db.prepare('SELECT id, staff_members FROM cooperating_offices WHERE id = ? AND COALESCE(is_active, 1) = 1').get(Number(b.cooperating_office_id));
    if (!office) {
      fieldErrors.cooperating_office_id = 'المكتب المتعاون غير مسجل';
    } else if (b.coop_person_phone) {
      const members = parseJson(office.staff_members, []);
      const person = members.find((m) => String(m?.phone || '').trim() === String(b.coop_person_phone).trim());
      if (!person) fieldErrors.coop_person_phone = 'رقم الهاتف غير مسجل ضمن المكتب العقاري المتعاون المحدد';
      else b.coop_person_name = person.name;
    }
  }
  if (b.source_type === 'external_broker' && b.external_broker_id
      && !db.prepare('SELECT id FROM external_brokers WHERE id = ? AND is_active = 1').get(Number(b.external_broker_id))) {
    fieldErrors.external_broker_id = 'المسوق الخارجي غير مسجل';
  }
  if (b.client_id && !db.prepare('SELECT id FROM clients WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(Number(b.client_id))) {
    fieldErrors.client_name = 'العميل المختار غير موجود';
  }
}

/** Direct requests link to (or create) the shared clients record; external-source clients stay private on the request. */
function resolveClient(b, user) {
  if (b.source_type !== 'direct_office') return Number(b.client_id) || null;
  if (b.client_id) return Number(b.client_id);
  const phone = String(b.client_phone || '').trim();
  const name = String(b.client_name || '').trim();
  if (!isValidPhone(phone) || !isValidFullName(name)) return null;
  const existing = db.prepare('SELECT id FROM clients WHERE phone = ? AND COALESCE(is_deleted, 0) = 0').get(phone);
  if (existing) return existing.id;
  const info = db.prepare(`
    INSERT INTO clients (full_name, civil_id, phone, secondary_phone, address, client_type, notes, created_by)
    VALUES (?, '', ?, '', 'الكويت - مسجل عبر طلبات العملاء', ?, ?, ?)
  `).run(name, phone, b.operation_type === 'rent' ? 'tenant' : 'buyer', String(b.client_notes || ''), user.id);
  return Number(info.lastInsertRowid);
}

function findDuplicateRequests(b, excludeId = null) {
  const phone = String(b.client_phone || '').trim();
  if (!b.client_id && !phone) return [];
  const rows = db.prepare(`
    SELECT cr.id, cr.request_code, cr.property_type, cr.operation_type, cr.preferred_areas, cr.all_kuwait, cr.status, cr.created_at
    FROM client_requests cr
    LEFT JOIN clients c ON c.id = cr.client_id
    WHERE COALESCE(cr.is_deleted, 0) = 0
      AND cr.status NOT IN ('fulfilled', 'cancelled', 'closed')
      AND cr.property_type = ? AND cr.operation_type = ?
      AND ((? IS NOT NULL AND cr.client_id = ?) OR (? != '' AND (c.phone = ? OR cr.client_phone_text = ?)))
      ${excludeId ? 'AND cr.id != ?' : ''}
  `).all(
    b.property_type, b.operation_type,
    b.client_id || null, b.client_id || null, phone, phone, phone,
    ...(excludeId ? [Number(excludeId)] : [])
  );
  return rows.filter((r) => {
    const areas = parseJson(r.preferred_areas, []);
    if (b.all_kuwait || Number(r.all_kuwait) === 1 || areas.length === 0 || b.preferred_areas.length === 0) return true;
    return areas.some((a) => b.preferred_areas.includes(a));
  }).map((r) => ({ id: r.id, request_code: r.request_code || 'مسودة', status: r.status, status_label: requestStatusLabel(r.status), created_at: r.created_at }));
}

// ---------- Endpoints ----------
router.get('/meta', requireAuth, (req, res) => {
  const officePartner = isOfficePartner(req.user);
  const offices = db.prepare(`SELECT id, office_name, staff_members FROM cooperating_offices WHERE COALESCE(is_active, 1) = 1 ORDER BY office_name`).all()
    .filter((o) => !officePartner || o.id === Number(req.user.cooperating_office_id))
    .map((o) => ({ id: o.id, office_name: o.office_name, staff_members: parseJson(o.staff_members, []) }));
  res.json({
    staff: db.prepare('SELECT id, full_name, job_title, phone FROM our_staff WHERE is_active = 1 ORDER BY full_name').all(),
    offices,
    external_brokers: officePartner ? [] : db.prepare('SELECT id, full_name, phone FROM external_brokers WHERE is_active = 1 ORDER BY full_name').all(),
    default_external_staff_id: getDefaultExternalRequestStaffId(),
    confirm_days: confirmDays(),
    role: roleOf(req.user),
    is_manager: isManager(req.user),
    is_office_partner: officePartner,
    office_id: req.user.cooperating_office_id || null,
  });
});

router.get('/clients/search', requireAuth, (req, res) => {
  if (isOfficePartner(req.user)) return res.json([]);
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  const like = `%${q}%`;
  const rows = db.prepare(`
    SELECT id, full_name, phone, created_by,
      (SELECT COUNT(*) FROM client_requests cr WHERE cr.client_id = clients.id AND COALESCE(cr.is_deleted, 0) = 0) AS requests_count
    FROM clients WHERE COALESCE(is_deleted, 0) = 0 AND (full_name LIKE ? OR phone LIKE ?)
    ORDER BY full_name LIMIT 15
  `).all(like, like);
  res.json(rows.map((c) => {
    const full = isManager(req.user) || c.created_by === req.user.id || !isPhonePrivacyEnabled();
    return { id: c.id, full_name: c.full_name, phone: full ? c.phone : maskPhoneDigits(c.phone), phone_masked: !full, requests_count: c.requests_count };
  }));
});

router.get('/clients/:clientId/requests', requireAuth, (req, res) => {
  const rows = db.prepare(`${BASE_SELECT} WHERE cr.client_id = ? AND COALESCE(cr.is_deleted, 0) = 0 ORDER BY cr.id DESC`).all(Number(req.params.clientId));
  res.json(rows.filter((r) => canViewRequest(req.user, r)).map((r) => {
    const s = sanitizeRequest(r, req.user);
    return { id: s.id, request_code: s.request_code, property_type: s.property_type, operation_type: s.operation_type, status: s.status, status_label: s.status_label, preferred_areas: s.preferred_areas, all_kuwait: s.all_kuwait, created_at: s.created_at };
  }));
});

router.get('/', requireAuth, (req, res) => {
  const rows = db.prepare(`${BASE_SELECT} WHERE COALESCE(cr.is_deleted, 0) = 0 ORDER BY cr.id DESC`).all();
  const visible = rows.filter((r) => canViewRequest(req.user, r));

  const items = visible.map((r) => {
    const matches = isOfficePartner(req.user) ? [] : findMatchesForClientRequest(r);
    const exact = matches.filter((m) => m.match_type === 'exact').length;
    return {
      ...sanitizeRequest(r, req.user),
      matches_count: matches.length,
      exact_matches_count: exact,
      near_matches_count: matches.length - exact,
      needs_followup: needsFollowup(r),
      days_since_update: staleDays(r),
      can_edit: canEditRequest(req.user, r),
    };
  });

  const finals = items.filter((r) => Number(r.is_draft) !== 1);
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

router.get('/:id', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود أو لا تملك صلاحية الاطلاع عليه' });

  const matches = (isOfficePartner(req.user) ? [] : findMatchesForClientRequest(r)).map((m) => {
    const masked = maskPropertyOwner(m, req.user);
    return {
      id: m.id, property_code: m.property_code, property_type: m.property_type, governorate: m.governorate, area: m.area,
      block: isOfficePartner(req.user) ? '' : masked.block, area_sqm: m.area_sqm, asking_price: m.asking_price, rent_period: m.rent_period,
      site_nature: m.site_nature, match_type: m.match_type, match_reasons: m.match_reasons, unconfirmed_fields: m.unconfirmed_fields,
    };
  });
  const presented = db.prepare(`
    SELECT crp.*, p.property_code, p.area, p.asking_price, u.full_name AS presented_by_name
    FROM client_request_presented crp
    LEFT JOIN properties p ON p.id = crp.property_id
    LEFT JOIN users u ON u.id = crp.presented_by
    WHERE crp.request_id = ? ORDER BY crp.presented_at DESC, crp.id DESC
  `).all(r.id);
  const followups = db.prepare(`
    SELECT f.*, os.full_name AS staff_name, u.full_name AS user_name
    FROM client_request_followups f
    LEFT JOIN our_staff os ON os.id = f.staff_id
    LEFT JOIN users u ON u.id = f.user_id
    WHERE f.request_id = ? ORDER BY f.created_at DESC, f.id DESC
  `).all(r.id);
  const history = db.prepare(`
    SELECT al.id, al.action, al.details, al.old_value, al.new_value, al.created_at, u.full_name AS user_name
    FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id
    WHERE al.entity_type = 'client_request' AND al.entity_id = ?
    ORDER BY al.id DESC
  `).all(r.id);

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
    needs_followup: needsFollowup(r),
    can_edit: canEditRequest(req.user, r),
    matches,
    presented,
    followups,
    history,
    card,
  });
});

router.post('/check-duplicate', requireAuth, (req, res) => {
  const b = normalizeBody(req.body, req.user);
  res.json({ duplicates: findDuplicateRequests(b, req.body?.exclude_id) });
});

router.post('/', requireAuth, (req, res) => {
  const b = normalizeBody(req.body, req.user);

  if (b.submit_token) {
    const already = db.prepare('SELECT id, request_code, is_draft FROM client_requests WHERE submit_token = ?').get(String(b.submit_token));
    if (already) {
      return res.json({ id: already.id, request_code: already.request_code, is_draft: already.is_draft, duplicate_submit: true, message: 'تم استلام هذا الطلب مسبقاً (منع تكرار الحفظ)' });
    }
  }

  const { errors, fieldErrors } = validateClientRequestV2(b, { isDraft: b.is_draft });
  validateSources(b, fieldErrors);
  const allErrors = [...new Set([...errors, ...Object.values(fieldErrors)])];
  if (allErrors.length > 0) return res.status(400).json({ error: allErrors[0], errors: allErrors, fieldErrors });

  if (!b.is_draft && !b.confirm_duplicate) {
    const duplicates = findDuplicateRequests(b);
    if (duplicates.length > 0) {
      return res.status(409).json({ error: 'تنبيه: يوجد طلب مشابه مسجل لنفس العميل', duplicates, requires_confirmation: true });
    }
  }

  let id;
  let code = null;
  try {
    db.exec('BEGIN IMMEDIATE');
    const clientId = resolveClient(b, req.user);
    if (!b.is_draft) code = generateNextRequestCode();
    const approvalStatus = b.source_type === 'cooperating_office' ? 'pending' : 'approved';
    const info = db.prepare(`
      INSERT INTO client_requests (
        request_code, is_draft, client_id, client_name_text, client_phone_text, client_notes,
        operation_type, property_type, preferred_governorates, preferred_areas, area_blocks, all_kuwait,
        budget_min, budget_max, budget_mode, budget_flex_pct, rent_period, min_area_sqm, max_area_sqm, specs_json,
        notes, internal_notes, status, approval_status, source_type, cooperating_office_id, coop_person_name, coop_person_phone,
        external_broker_id, assigned_staff_id, next_followup_date, last_confirmed_at, submit_token, created_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, datetime('now'))
    `).run(
      code, b.is_draft ? 1 : 0, clientId,
      String(b.client_name || '').trim(), String(b.client_phone || '').trim(), String(b.client_notes || ''),
      b.operation_type || 'buy', b.property_type || 'land',
      JSON.stringify(b.preferred_governorates), JSON.stringify(b.preferred_areas), JSON.stringify(b.area_blocks), b.all_kuwait ? 1 : 0,
      numOrNull(b.budget_min), numOrNull(b.budget_max), b.budget_mode, numOrNull(b.budget_flex_pct) || 0, b.rent_period,
      numOrNull(b.min_area_sqm), numOrNull(b.max_area_sqm), JSON.stringify(b.specs),
      String(b.notes || ''), String(b.internal_notes || ''), approvalStatus, b.source_type,
      b.cooperating_office_id ? Number(b.cooperating_office_id) : null, String(b.coop_person_name || ''), String(b.coop_person_phone || ''),
      b.external_broker_id ? Number(b.external_broker_id) : null, b.assigned_staff_id ? Number(b.assigned_staff_id) : null,
      b.next_followup_date || null, b.submit_token ? String(b.submit_token) : null, req.user.id
    );
    id = Number(info.lastInsertRowid);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(400).json({ error: String(err.message || 'تعذر حفظ الطلب').replace('DB_VALIDATION: ', '') });
  }

  logAudit(req.user.id, b.is_draft ? 'request_draft_created' : 'request_created', 'client_request', id,
    b.is_draft ? 'حفظ طلب عميل كمسودة' : `إنشاء طلب العميل ${code}${b.copied_from ? ` (منسوخ من طلب سابق)` : ''}`);
  const created = loadRequest(id);
  const matches = findMatchesForClientRequest(created);
  res.status(201).json({
    id,
    request_code: code,
    is_draft: b.is_draft,
    approval_status: created.approval_status,
    matches_count: matches.length,
    message: b.is_draft
      ? 'تم حفظ الطلب كمسودة (بدون رقم نهائي)'
      : created.approval_status === 'pending'
      ? `تم حفظ الطلب ${code} وهو بانتظار اعتماد المدير قبل دخوله المطابقة`
      : `تم حفظ الطلب ${code} والعثور على ${matches.length} عقار مطابق`,
  });
});

router.put('/:id', requireAuth, (req, res) => {
  const existing = loadRequest(req.params.id);
  if (!existing || !canViewRequest(req.user, existing)) return res.status(404).json({ error: 'الطلب غير موجود' });
  if (!canEditRequest(req.user, existing)) return res.status(403).json({ error: 'لا تملك صلاحية تعديل هذا الطلب' });

  const b = normalizeBody(req.body, req.user, existing);
  // A finalized request can never return to draft, and its number never changes
  if (Number(existing.is_draft) === 0) b.is_draft = false;
  if (!isManager(req.user) && existing.assigned_staff_id && Number(b.assigned_staff_id) !== Number(existing.assigned_staff_id)) {
    return res.status(403).json({ error: 'نقل مسؤولية الطلب يتم عبر إجراء «نقل المسؤولية» وبموافقة المدير' });
  }

  const { errors, fieldErrors } = validateClientRequestV2({ ...b, client_id: b.client_id || existing.client_id }, { isDraft: b.is_draft });
  validateSources(b, fieldErrors);
  const allErrors = [...new Set([...errors, ...Object.values(fieldErrors)])];
  if (allErrors.length > 0) return res.status(400).json({ error: allErrors[0], errors: allErrors, fieldErrors });

  const oldSnapshot = snapshotForHistory(existing);
  let code = existing.request_code;
  try {
    db.exec('BEGIN IMMEDIATE');
    const clientId = resolveClient({ ...b, client_id: b.client_id || existing.client_id }, req.user);
    if (!b.is_draft && !code) code = generateNextRequestCode();
    // Source change resets approval: cooperating office requests always need manager approval
    let approval = existing.approval_status;
    let approvedBy = existing.approved_by;
    if (b.source_type === 'cooperating_office' && (existing.source_type !== 'cooperating_office' || ['rejected', 'needs_info'].includes(approval))) {
      approval = 'pending';
      approvedBy = null;
    } else if (b.source_type !== 'cooperating_office' && existing.source_type === 'cooperating_office') {
      approval = 'approved';
    }
    db.prepare(`
      UPDATE client_requests SET
        request_code = ?, is_draft = ?, client_id = ?, client_name_text = ?, client_phone_text = ?, client_notes = ?,
        operation_type = ?, property_type = ?, preferred_governorates = ?, preferred_areas = ?, area_blocks = ?, all_kuwait = ?,
        budget_min = ?, budget_max = ?, budget_mode = ?, budget_flex_pct = ?, rent_period = ?, min_area_sqm = ?, max_area_sqm = ?, specs_json = ?,
        notes = ?, internal_notes = ?, approval_status = ?, approved_by = ?, source_type = ?, cooperating_office_id = ?, coop_person_name = ?,
        coop_person_phone = ?, external_broker_id = ?, assigned_staff_id = ?, next_followup_date = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      code, b.is_draft ? 1 : 0, clientId,
      String(b.client_name ?? existing.client_name_text ?? '').trim(), String(b.client_phone ?? existing.client_phone_text ?? '').trim(),
      String(b.client_notes ?? existing.client_notes ?? ''),
      b.operation_type || existing.operation_type, b.property_type || existing.property_type,
      JSON.stringify(b.preferred_governorates), JSON.stringify(b.preferred_areas), JSON.stringify(b.area_blocks), b.all_kuwait ? 1 : 0,
      numOrNull(b.budget_min), numOrNull(b.budget_max), b.budget_mode, numOrNull(b.budget_flex_pct) || 0, b.rent_period,
      numOrNull(b.min_area_sqm), numOrNull(b.max_area_sqm), JSON.stringify(b.specs),
      String(b.notes ?? existing.notes ?? ''), String(b.internal_notes ?? existing.internal_notes ?? ''),
      approval, approvedBy, b.source_type,
      b.cooperating_office_id ? Number(b.cooperating_office_id) : null, String(b.coop_person_name || ''), String(b.coop_person_phone || ''),
      b.external_broker_id ? Number(b.external_broker_id) : null, b.assigned_staff_id ? Number(b.assigned_staff_id) : null,
      b.next_followup_date || null, existing.id
    );
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(400).json({ error: String(err.message || 'تعذر تحديث الطلب').replace('DB_VALIDATION: ', '') });
  }

  const updated = loadRequest(existing.id);
  const newSnapshot = snapshotForHistory(updated);
  if (oldSnapshot !== newSnapshot || existing.request_code !== code) {
    logAudit(req.user.id, Number(existing.is_draft) === 1 && code ? 'request_finalized' : 'request_updated', 'client_request', existing.id,
      Number(existing.is_draft) === 1 && code ? `اعتماد المسودة وإصدار رقم الطلب ${code}` : 'تعديل رغبات العميل وإعادة المطابقة', oldSnapshot, newSnapshot);
  }
  const matches = findMatchesForClientRequest(updated);
  res.json({ id: existing.id, request_code: code, matches_count: matches.length, message: `تم تحديث الطلب وإعادة المطابقة (${matches.length} عقار مطابق)` });
});

router.post('/:id/approval', requireAuth, (req, res) => {
  if (!isManager(req.user)) return res.status(403).json({ error: 'اعتماد الطلبات متاح للمدير فقط' });
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
  const { decision, note = '' } = req.body || {};
  const map = { approve: 'approved', reject: 'rejected', needs_info: 'needs_info' };
  if (!map[decision]) return res.status(400).json({ error: 'قرار الاعتماد غير صالح' });
  if (decision !== 'approve' && !String(note).trim()) return res.status(400).json({ error: 'يرجى توضيح سبب الرفض أو البيانات المطلوب استكمالها' });
  db.prepare(`UPDATE client_requests SET approval_status = ?, approval_note = ?, approved_by = ?, approved_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
    .run(map[decision], String(note).trim(), decision === 'approve' ? req.user.id : null, r.id);
  logAudit(req.user.id, `request_${map[decision]}`, 'client_request', r.id, `قرار الاعتماد: ${map[decision]}${note ? ` — ${note}` : ''}`, r.approval_status, map[decision]);
  res.json({ message: decision === 'approve' ? 'تم اعتماد الطلب وإدخاله في المطابقة' : decision === 'reject' ? 'تم رفض الطلب' : 'تم طلب استكمال البيانات' });
});

router.patch('/:id/status', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
  if (!canEditRequest(req.user, r) && !isManager(req.user)) return res.status(403).json({ error: 'لا تملك صلاحية تغيير حالة هذا الطلب' });
  if (Number(r.is_draft) === 1) return res.status(400).json({ error: 'يجب حفظ المسودة كطلب نهائي قبل تغيير حالته' });
  const { status, note = '' } = req.body || {};
  if (!['active', 'negotiating', 'paused', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: status === 'fulfilled' ? 'تنفيذ الطلب يتم عبر إجراء «ربط الطلب بالصفقة المنفذة»' : 'حالة الطلب غير صالحة' });
  }
  db.prepare(`UPDATE client_requests SET status = ?, last_confirmed_at = CASE WHEN ? = 'active' THEN datetime('now') ELSE last_confirmed_at END, updated_at = datetime('now') WHERE id = ?`)
    .run(status, status, r.id);
  logAudit(req.user.id, r.status === 'paused' && status === 'active' ? 'request_reactivated' : 'request_status_changed', 'client_request', r.id,
    `تغيير حالة الطلب إلى «${requestStatusLabel(status)}»${note ? ` — ${note}` : ''}`, r.status, status);
  res.json({ message: `تم تحديث حالة الطلب إلى «${requestStatusLabel(status)}»` });
});

router.post('/:id/confirm', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
  db.prepare(`UPDATE client_requests SET last_confirmed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(r.id);
  logAudit(req.user.id, 'request_confirmed', 'client_request', r.id, 'تأكيد استمرار رغبة العميل في الطلب');
  res.json({ message: 'تم تأكيد استمرار الطلب' });
});

router.post('/:id/followups', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
  const { entry_type = 'followup', summary = '', result = '', delivery_confirmed = false, next_followup_date = null, staff_id = null } = req.body || {};
  if (!['call', 'whatsapp', 'meeting', 'followup', 'note'].includes(entry_type)) return res.status(400).json({ error: 'نوع التواصل غير صالح' });
  if (!String(summary).trim()) return res.status(400).json({ error: 'يرجى كتابة ملخص التواصل أو المتابعة' });
  db.prepare(`
    INSERT INTO client_request_followups (request_id, entry_type, summary, result, delivery_confirmed, next_followup_date, staff_id, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(r.id, entry_type, String(summary).trim(), String(result || ''), entry_type === 'whatsapp' && delivery_confirmed ? 1 : 0,
    next_followup_date || null, staff_id ? Number(staff_id) : r.assigned_staff_id, req.user.id);
  db.prepare(`UPDATE client_requests SET next_followup_date = COALESCE(?, next_followup_date), updated_at = datetime('now') WHERE id = ?`).run(next_followup_date || null, r.id);
  res.status(201).json({ message: 'تم تسجيل المتابعة' });
});

router.post('/:id/presented', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
  const { property_id, channel = 'whatsapp', delivery_confirmed = false, notes = '', confirm_repeat = false } = req.body || {};
  const prop = db.prepare('SELECT id, property_code FROM properties WHERE id = ? AND is_draft = 0 AND COALESCE(is_deleted, 0) = 0').get(Number(property_id));
  if (!prop) return res.status(404).json({ error: 'العقار غير موجود' });
  const previous = db.prepare('SELECT presented_at FROM client_request_presented WHERE request_id = ? AND property_id = ? ORDER BY id DESC LIMIT 1').get(r.id, prop.id);
  if (previous && !confirm_repeat) {
    return res.status(409).json({ error: `تنبيه: سبق عرض العقار ${prop.property_code} على العميل بتاريخ ${String(previous.presented_at).slice(0, 10)}`, requires_confirmation: true });
  }
  db.prepare(`
    INSERT INTO client_request_presented (request_id, property_id, channel, delivery_confirmed, notes, presented_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(r.id, prop.id, ['whatsapp', 'call', 'meeting', 'viewing', 'other'].includes(channel) ? channel : 'other', delivery_confirmed ? 1 : 0, String(notes || ''), req.user.id);
  db.prepare(`UPDATE client_requests SET updated_at = datetime('now') WHERE id = ?`).run(r.id);
  res.status(201).json({ message: delivery_confirmed ? 'تم تسجيل عرض العقار (إرسال مؤكد)' : 'تم تسجيل عرض العقار (بانتظار تأكيد الإرسال)' });
});

router.patch('/:id/presented/:logId', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
  const { feedback, feedback_reason = '', notes, delivery_confirmed } = req.body || {};
  if (feedback && !['liked', 'disliked', 'wants_viewing'].includes(feedback)) return res.status(400).json({ error: 'رأي العميل غير صالح' });
  const log = db.prepare('SELECT * FROM client_request_presented WHERE id = ? AND request_id = ?').get(Number(req.params.logId), r.id);
  if (!log) return res.status(404).json({ error: 'سجل العرض غير موجود' });
  db.prepare(`
    UPDATE client_request_presented SET
      feedback = COALESCE(?, feedback), feedback_reason = ?, notes = COALESCE(?, notes),
      delivery_confirmed = COALESCE(?, delivery_confirmed), feedback_at = CASE WHEN ? IS NOT NULL THEN datetime('now') ELSE feedback_at END
    WHERE id = ?
  `).run(feedback || null, String(feedback_reason || ''), notes ?? null, delivery_confirmed === undefined ? null : (delivery_confirmed ? 1 : 0), feedback || null, log.id);
  res.json({ message: 'تم تسجيل رأي العميل' });
});

router.post('/:id/transfer', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r) || isOfficePartner(req.user)) return res.status(404).json({ error: 'الطلب غير موجود' });
  const { to_staff_id, reason = '' } = req.body || {};
  const staff = db.prepare('SELECT id, full_name FROM our_staff WHERE id = ? AND is_active = 1').get(Number(to_staff_id));
  if (!staff) return res.status(400).json({ error: 'يرجى اختيار موظف فيلا المحوّل إليه' });
  if (Number(staff.id) === Number(r.assigned_staff_id)) return res.status(400).json({ error: 'الموظف المختار هو المسؤول الحالي عن الطلب' });
  if (isManager(req.user)) {
    db.prepare(`UPDATE client_requests SET assigned_staff_id = ?, transfer_to_staff_id = NULL, transfer_requested_by = NULL, transfer_reason = '', updated_at = datetime('now') WHERE id = ?`).run(staff.id, r.id);
    logAudit(req.user.id, 'request_transferred', 'client_request', r.id, `نقل مسؤولية الطلب إلى ${staff.full_name}${reason ? ` — ${reason}` : ''}`, r.assigned_staff_name || '', staff.full_name);
    return res.json({ message: `تم نقل مسؤولية الطلب إلى ${staff.full_name}` });
  }
  db.prepare(`UPDATE client_requests SET transfer_to_staff_id = ?, transfer_requested_by = ?, transfer_reason = ?, updated_at = datetime('now') WHERE id = ?`).run(staff.id, req.user.id, String(reason || ''), r.id);
  logAudit(req.user.id, 'request_transfer_requested', 'client_request', r.id, `طلب نقل المسؤولية إلى ${staff.full_name} (بانتظار موافقة المدير)`);
  res.json({ message: 'تم إرسال طلب نقل المسؤولية للمدير للموافقة' });
});

router.post('/:id/transfer/decision', requireAuth, (req, res) => {
  if (!isManager(req.user)) return res.status(403).json({ error: 'الموافقة على نقل المسؤولية متاحة للمدير فقط' });
  const r = loadRequest(req.params.id);
  if (!r || !r.transfer_to_staff_id) return res.status(404).json({ error: 'لا يوجد طلب نقل مسؤولية معلق' });
  const approve = Boolean(req.body?.approve);
  if (approve) {
    db.prepare(`UPDATE client_requests SET assigned_staff_id = transfer_to_staff_id, transfer_to_staff_id = NULL, transfer_requested_by = NULL, transfer_reason = '', updated_at = datetime('now') WHERE id = ?`).run(r.id);
  } else {
    db.prepare(`UPDATE client_requests SET transfer_to_staff_id = NULL, transfer_requested_by = NULL, transfer_reason = '' WHERE id = ?`).run(r.id);
  }
  logAudit(req.user.id, approve ? 'request_transferred' : 'request_transfer_rejected', 'client_request', r.id,
    approve ? `الموافقة على نقل المسؤولية إلى ${r.transfer_to_staff_name}` : 'رفض طلب نقل المسؤولية', r.assigned_staff_name || '', approve ? r.transfer_to_staff_name : r.assigned_staff_name || '');
  res.json({ message: approve ? 'تمت الموافقة على نقل المسؤولية' : 'تم رفض طلب نقل المسؤولية' });
});

router.post('/:id/fulfil', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r) || isOfficePartner(req.user)) return res.status(404).json({ error: 'الطلب غير موجود' });
  if (!canEditRequest(req.user, r) && !isManager(req.user)) return res.status(403).json({ error: 'لا تملك صلاحية تنفيذ هذا الطلب' });
  const { property_code = '', fulfilled_date, fulfilled_price = null, deal_id = null } = req.body || {};
  const prop = db.prepare('SELECT id, property_code FROM properties WHERE property_code = ? AND COALESCE(is_deleted, 0) = 0').get(String(property_code).trim());
  if (!prop) return res.status(400).json({ error: 'يرجى إدخال رمز عقار صحيح ومسجل لربطه بالطلب' });
  if (deal_id && !db.prepare('SELECT id FROM deals WHERE id = ?').get(Number(deal_id))) return res.status(400).json({ error: 'الصفقة المحددة غير موجودة' });
  const price = fulfilled_price === null || fulfilled_price === '' ? null : Number(String(fulfilled_price).replace(/,/g, ''));
  if (price !== null && (!Number.isFinite(price) || price <= 0)) return res.status(400).json({ error: 'السعر الفعلي غير صالح (اتركه فارغاً إن لم يكن معروفاً)' });
  db.prepare(`
    UPDATE client_requests SET status = 'fulfilled', fulfilled_property_id = ?, fulfilled_date = ?, fulfilled_price = ?, fulfilled_deal_id = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(prop.id, fulfilled_date || new Date().toISOString().slice(0, 10), price, deal_id ? Number(deal_id) : null, r.id);
  logAudit(req.user.id, 'request_fulfilled', 'client_request', r.id, `تنفيذ الطلب وربطه بالعقار ${prop.property_code}${price ? ` بسعر ${price.toLocaleString('en-US')} د.ك` : ' (السعر الفعلي غير معروف)'}`, r.status, 'fulfilled');
  res.json({ message: `تم تنفيذ الطلب وربطه بالعقار ${prop.property_code}` });
});

/** Sanitized text for WhatsApp / printing / real-estate circular — never includes client name, phone or notes. */
router.get('/:id/share', requireAuth, (req, res) => {
  const r = loadRequest(req.params.id);
  if (!r || !canViewRequest(req.user, r)) return res.status(404).json({ error: 'الطلب غير موجود' });
  const kind = req.query.kind === 'circular' ? 'circular' : 'whatsapp';
  if (kind === 'circular' && Number(r.is_draft) === 1) return res.status(400).json({ error: 'لا يمكن تعميم مسودة' });
  if (kind === 'circular' && r.approval_status !== 'approved') return res.status(400).json({ error: 'لا يمكن تعميم طلب غير معتمد' });
  const company = db.prepare(`SELECT value FROM system_settings WHERE key = 'company_name'`).get()?.value || 'فيلا لأعمال السمسرة';
  const phone = db.prepare(`SELECT value FROM system_settings WHERE key = 'company_phone'`).get()?.value || '';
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
    `📍 المناطق: ${Number(r.all_kuwait) === 1 ? 'جميع مناطق الكويت' : areas.map((a) => (blocks[a] ? `${a} (ق ${blocks[a]})` : a)).join('، ')}`,
    area ? `📐 المساحة: ${area}` : null,
    `💰 الميزانية${r.operation_type === 'rent' ? (r.rent_period === 'yearly' ? ' (سنوي)' : ' (شهري)') : ''}: ${budget}`,
    r.notes ? `📝 ملاحظات: ${r.notes}` : null,
    phone ? `📞 للتواصل: ${phone}` : null,
  ].filter(Boolean);
  if (kind === 'circular') logAudit(req.user.id, 'request_circular_generated', 'client_request', r.id, 'إنشاء نص تعميم للطلب (بدون بيانات العميل، دون إرسال تلقائي)');
  res.json({ text: lines.join('\n') });
});

export default router;
