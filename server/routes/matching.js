import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, normalizeJobRole, logAudit } from '../middleware/auth.js';
import { syncMatches, getMatchSettings, MATCH_SETTING_DEFAULTS } from '../utils/opportunityEngine.js';
import { generateWhatsappMessage } from '../utils/propertyHelpers.js';
import { PROPERTY_TYPE_MAP } from '../../shared/constants.js';
import { requestStatusLabel } from '../../shared/requestRules.js';

const router = express.Router();

const isManager = (u) => ['super_admin', 'sales_manager'].includes(normalizeJobRole(u)) && !u?.cooperating_office_id;
const isOfficePartner = (u) => Boolean(u?.cooperating_office_id) || normalizeJobRole(u) === 'office_partner';

// Matching results across offices are controlled by Villa management: cooperating-office accounts have no access.
function villaOnly(req, res, next) {
  if (isOfficePartner(req.user)) return res.status(403).json({ error: 'قسم المطابقة متاح لفريق شركة فيلا فقط' });
  next();
}

const parseJson = (raw, fallback) => { try { return JSON.parse(raw || ''); } catch { return fallback; } };
const SIDE_LABEL = { villa: 'فيلا', office: 'مكتب متعاون', broker: 'مسوق خارجي' };
const PROP_SOURCE_LABEL = { direct_office: 'مباشر لمكتب فيلا', direct_owner: 'مباشر من المالك', cooperating_office: 'مكتب متعاون', external_broker: 'مسوق خارجي' };

const SELECT = `
  SELECT m.*,
    cr.request_code, cr.operation_type AS req_operation, cr.property_type AS req_property_type, cr.preferred_areas, cr.all_kuwait,
    cr.budget_min, cr.budget_max, cr.budget_mode, cr.min_area_sqm, cr.max_area_sqm, cr.status AS request_status, cr.created_by AS request_created_by,
    cr.source_type AS request_source_type, cr.client_name_text, c.full_name AS joined_client_name,
    rco.office_name AS request_office_name, reb.full_name AS request_broker_name, ros.full_name AS request_staff_name,
    p.property_code, p.property_type, p.operation_type AS prop_operation, p.governorate, p.area, p.block, p.area_sqm, p.asking_price,
    p.rent_period, p.followup_status, p.source_type AS property_source_type, p.created_by AS property_created_by,
    pco.office_name AS property_office_name, peb.full_name AS property_broker_name,
    au.full_name AS action_by_name
  FROM match_opportunities m
  JOIN client_requests cr ON cr.id = m.request_id
  JOIN properties p ON p.id = m.property_id
  LEFT JOIN clients c ON c.id = cr.client_id
  LEFT JOIN cooperating_offices rco ON rco.id = cr.cooperating_office_id
  LEFT JOIN external_brokers reb ON reb.id = cr.external_broker_id
  LEFT JOIN our_staff ros ON ros.id = cr.assigned_staff_id
  LEFT JOIN cooperating_offices pco ON pco.id = p.cooperating_office_id
  LEFT JOIN external_brokers peb ON peb.id = p.external_broker_id
  LEFT JOIN users au ON au.id = m.action_by
`;

/** Source confidentiality: office/broker names and client names only for managers (or the request's creator). */
function sanitize(m, user) {
  const mgr = isManager(user);
  const ownRequest = m.request_created_by === user.id;
  const clientName = m.joined_client_name || m.client_name_text || '';
  const reqSource = m.request_source_type === 'cooperating_office'
    ? (mgr ? `مكتب متعاون: ${m.request_office_name || ''}` : 'مكتب متعاون')
    : m.request_source_type === 'external_broker'
    ? (mgr ? `مسوق خارجي: ${m.request_broker_name || ''}` : 'مسوق خارجي')
    : 'مباشر لمكتب فيلا';
  const propSource = m.property_source_type === 'cooperating_office'
    ? (mgr ? `مكتب متعاون: ${m.property_office_name || ''}` : 'مكتب متعاون')
    : m.property_source_type === 'external_broker'
    ? (mgr ? `مسوق خارجي: ${m.property_broker_name || ''}` : 'مسوق خارجي')
    : PROP_SOURCE_LABEL[m.property_source_type] || 'مكتب فيلا';
  return {
    id: m.id,
    request_id: m.request_id,
    property_id: m.property_id,
    score: m.score,
    grade: m.grade,
    area_rank: m.area_rank,
    reasons: parseJson(m.reasons, []),
    differences: parseJson(m.differences, []),
    breakdown: parseJson(m.breakdown, {}),
    status: m.status,
    is_active: m.is_active,
    follow_note: m.follow_note,
    shared_note: m.shared_note,
    exclusion_reason: m.exclusion_reason,
    action_by_name: m.action_by_name,
    action_at: m.action_at,
    first_matched_at: m.first_matched_at,
    last_computed_at: m.last_computed_at,
    request_side: m.request_side,
    property_side: m.property_side,
    combo_label: `طلب ${SIDE_LABEL[m.request_side]} ↔ عقار ${SIDE_LABEL[m.property_side]}`,
    is_partner_opportunity: m.request_side !== 'villa' || m.property_side !== 'villa',
    request: {
      code: m.request_code,
      operation_type: m.req_operation,
      property_type: m.req_property_type,
      type_label: PROPERTY_TYPE_MAP[m.req_property_type]?.label || m.req_property_type,
      areas: Number(m.all_kuwait) === 1 ? ['جميع مناطق الكويت'] : parseJson(m.preferred_areas, []),
      budget_min: m.budget_min,
      budget_max: m.budget_max,
      budget_mode: m.budget_mode,
      min_area_sqm: m.min_area_sqm,
      max_area_sqm: m.max_area_sqm,
      status_label: requestStatusLabel(m.request_status),
      client_name: mgr || ownRequest || m.request_source_type === 'direct_office' ? clientName : (clientName ? 'محجوب' : ''),
      source_label: reqSource,
      staff_name: m.request_staff_name,
    },
    property: {
      code: m.property_code,
      type_label: PROPERTY_TYPE_MAP[m.property_type]?.label || m.property_type,
      governorate: m.governorate,
      area: m.area,
      block: mgr || m.property_created_by === user.id ? m.block : '',
      area_sqm: m.area_sqm,
      asking_price: m.asking_price,
      rent_period: m.rent_period,
      followup_status: m.followup_status,
      source_label: propSource,
    },
  };
}

function loadMatch(id) {
  return db.prepare(`${SELECT} WHERE m.id = ?`).get(Number(id));
}

function counters(items) {
  const active = items.filter((m) => m.is_active && m.status !== 'excluded');
  return {
    new: active.filter((m) => m.status === 'new').length,
    exact: active.filter((m) => m.grade === 'exact').length,
    near: active.filter((m) => m.grade === 'near').length,
    partial: active.filter((m) => m.grade === 'partial').length,
    partner: active.filter((m) => m.is_partner_opportunity).length,
    following: active.filter((m) => ['following', 'offer_prepared'].includes(m.status)).length,
    shared: active.filter((m) => m.status === 'shared').length,
    excluded: items.filter((m) => m.status === 'excluded').length,
    total: active.length,
  };
}

router.get('/alerts', requireAuth, (req, res) => {
  if (isOfficePartner(req.user)) return res.json({ new_count: 0, exact_new: 0 });
  syncMatches();
  const row = db.prepare(`
    SELECT COUNT(*) AS c, SUM(CASE WHEN grade = 'exact' THEN 1 ELSE 0 END) AS e
    FROM match_opportunities WHERE is_active = 1 AND status = 'new'
  `).get();
  res.json({ new_count: row.c || 0, exact_new: row.e || 0 });
});

router.get('/', requireAuth, villaOnly, (req, res) => {
  syncMatches({ force: req.query.refresh === '1' });
  const rows = db.prepare(`${SELECT} WHERE m.is_active = 1 OR m.status = 'excluded' ORDER BY m.request_id DESC, m.area_rank ASC, m.score DESC`).all();
  const items = rows.map((m) => sanitize(m, req.user));
  res.json({ items, counters: counters(items), settings: getMatchSettings(), is_manager: isManager(req.user) });
});

router.get('/:id', requireAuth, villaOnly, (req, res) => {
  const m = loadMatch(req.params.id);
  if (!m) return res.status(404).json({ error: 'المطابقة غير موجودة' });
  if (m.status === 'new') {
    db.prepare(`UPDATE match_opportunities SET status = 'seen' WHERE id = ?`).run(m.id);
    m.status = 'seen';
  }
  res.json(sanitize(m, req.user));
});

function setStatus(req, res, status, extra = {}, auditText = '') {
  const m = loadMatch(req.params.id);
  if (!m) return res.status(404).json({ error: 'المطابقة غير موجودة' });
  const fields = Object.keys(extra);
  db.prepare(`
    UPDATE match_opportunities SET status = ?, ${fields.map((f) => `${f} = ?`).join(', ')}${fields.length ? ',' : ''} action_by = ?, action_at = datetime('now')
    WHERE id = ?
  `).run(status, ...fields.map((f) => extra[f]), req.user.id, m.id);
  logAudit(req.user.id, `match_${status}`, 'match_opportunity', m.id, `${auditText} — الطلب ${m.request_code || m.request_id} ↔ العقار ${m.property_code}`, m.status, status);
  return m;
}

router.post('/:id/follow', requireAuth, villaOnly, (req, res) => {
  const m = setStatus(req, res, 'following', { follow_note: String(req.body?.note || '').trim() }, 'إضافة المطابقة إلى المتابعة');
  if (m) res.json({ message: 'تمت إضافة المطابقة إلى الفرص قيد المتابعة' });
});

router.post('/:id/prepare-offer', requireAuth, villaOnly, (req, res) => {
  const m = loadMatch(req.params.id);
  if (!m) return res.status(404).json({ error: 'المطابقة غير موجودة' });
  const prop = db.prepare('SELECT * FROM properties WHERE id = ?').get(m.property_id);
  // Sanitized property offer (no owner, source or private data)
  const text = generateWhatsappMessage(prop);
  setStatus(req, res, 'offer_prepared', {}, 'تجهيز عرض للعميل');
  res.json({ text, message: 'تم تجهيز العرض (بدون بيانات المالك أو المصدر). لم يُسجّل كمرسل إلا بعد إرساله فعلياً.' });
});

router.post('/:id/shared', requireAuth, villaOnly, (req, res) => {
  if (!isManager(req.user)) return res.status(403).json({ error: 'تسجيل الفرص المشتركة بين المكاتب يتم بقرار من مدير فيلا' });
  const note = String(req.body?.note || '').trim();
  const m = setStatus(req, res, 'shared', { shared_note: note }, 'تسجيل فرصة مشتركة');
  if (m) res.json({ message: 'تم تسجيل الفرصة المشتركة (دون إرسال أي إشعار تلقائي للمكاتب)' });
});

router.post('/:id/exclude', requireAuth, villaOnly, (req, res) => {
  const reason = String(req.body?.reason || '').trim();
  if (!reason) return res.status(400).json({ error: 'يرجى تسجيل سبب استبعاد المطابقة' });
  const m = setStatus(req, res, 'excluded', { exclusion_reason: reason }, `استبعاد المطابقة: ${reason}`);
  if (m) res.json({ message: 'تم استبعاد المطابقة' });
});

router.post('/:id/reactivate', requireAuth, villaOnly, (req, res) => {
  const current = loadMatch(req.params.id);
  if (!current) return res.status(404).json({ error: 'المطابقة غير موجودة' });
  if (current.status !== 'excluded') return res.status(400).json({ error: 'المطابقة غير مستبعدة' });
  setStatus(req, res, 'seen', { exclusion_reason: '' }, 'إعادة تنشيط المطابقة المستبعدة');
  syncMatches({ force: true });
  res.json({ message: Number(current.is_active) === 1 ? 'تمت إعادة تنشيط المطابقة' : 'تمت إعادة التنشيط — ستظهر عند عودة العقار والطلب للتوفر' });
});

router.put('/settings', requireAuth, villaOnly, (req, res) => {
  if (!isManager(req.user)) return res.status(403).json({ error: 'تعديل أوزان المطابقة متاح للمدير فقط' });
  const body = req.body || {};
  const next = { ...getMatchSettings() };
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
  const upd = db.prepare('UPDATE system_settings SET value = ? WHERE key = ?');
  for (const key of Object.keys(MATCH_SETTING_DEFAULTS)) upd.run(String(next[key]), key);
  logAudit(req.user.id, 'match_settings_updated', 'system_settings', null, 'تعديل أوزان وحدود المطابقة', '', JSON.stringify(next));
  syncMatches({ force: true });
  res.json({ message: 'تم حفظ إعدادات المطابقة وإعادة احتساب النتائج', settings: next });
});

export default router;
