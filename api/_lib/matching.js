import { PROPERTY_TYPE_MAP } from '../../shared/constants.js';
import { requestStatusLabel } from '../../shared/requestRules.js';

export const MATCH_SETTING_DEFAULTS = {
  match_weight_area: { value: '70', label: 'وزن المنطقة (شرط أساسي) %' },
  match_weight_price: { value: '20', label: 'وزن السعر أو العائد %' },
  match_weight_specs: { value: '10', label: 'وزن المساحة والمواصفات والطلبات الخاصة %' },
  match_price_tolerance_pct: { value: '5', label: 'سماحية السعر فوق الميزانية %' },
  match_chalet_weight_area: { value: '70', label: 'الشاليهات: وزن المنطقة %' },
  match_chalet_weight_price: { value: '10', label: 'الشاليهات: وزن السعر %' },
  match_chalet_weight_phase: { value: '10', label: 'الشاليهات: وزن المرحلة %' },
  match_chalet_weight_row: { value: '10', label: 'الشاليهات: وزن الصف %' },
  match_grade_exact: { value: '100', label: 'حد المطابقة التامة %' },
  match_grade_near: { value: '90', label: 'حد المطابقة القريبة %' },
  match_grade_partial: { value: '70', label: 'حد المطابقة الجزئية (الحد الأدنى للعرض) %' },
};

const INCOME_TYPES = ['investment_building', 'commercial_complex', 'ownership_apartment', 'shop'];
const RETURN_KEYS = ['roi_actual', 'roi_expected', 'income_actual', 'income_expected'];
const COMPLEX_TYPE_MAP = { shops: 'مجمع محلات', offices: 'مجمع مكاتب', mixed: 'مجمع مختلط' };
const UNMAPPED_SPECS = {
  separate_apartments: 'شقق منفصلة', shops_present: 'محلات تجارية', maid_room: 'غرفة خادمة', balcony: 'بلكونة',
  independent_entrance: 'مدخل مستقل', parking: 'مواقف السيارات', private_bathroom: 'حمام خاص', storage: 'مخزن',
  pantry: 'مطبخ تحضيري', furnished: 'التأثيث',
};
const SIDE_LABEL = { villa: 'فيلا', office: 'مكتب متعاون', broker: 'مسوق خارجي' };
const PROP_SOURCE_LABEL = {
  direct_office: 'مباشر لمكتب فيلا',
  direct_owner: 'مباشر من المالك',
  cooperating_office: 'مكتب متعاون',
  external_broker: 'مسوق خارجي',
};

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};
const num = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const fmt = (n) => Number(n).toLocaleString('en-US');

function gradeOf(score, s) {
  if (score >= s.match_grade_exact) return 'exact';
  if (score >= s.match_grade_near) return 'near';
  if (score >= s.match_grade_partial) return 'partial';
  return null;
}

function rangeCrit(value, min, max) {
  const lo = num(min);
  const hi = num(max);
  if (lo === null && hi === null) return null;
  if (value === null || value === undefined) return 'unknown';
  if (lo !== null && value < lo) return 'fail';
  if (hi !== null && value > hi) return 'fail';
  return 'ok';
}

function triCrit(requested, propValue) {
  if (!requested || requested === 'any') return null;
  if (propValue === null || propValue === undefined) return 'unknown';
  return Boolean(propValue) === (requested === 'yes') ? 'ok' : 'fail';
}

function listCrit(requested, propValue) {
  if (!Array.isArray(requested) || requested.length === 0) return null;
  if (!propValue) return 'unknown';
  return requested.includes(propValue) ? 'ok' : 'fail';
}

function specCriteria(req, prop, specs, includeReturnKeys) {
  const gs = parseJson(prop.general_specs, {});
  const out = [];
  const add = (label, outcome, detail = '') => { if (outcome !== null) out.push({ label, outcome, detail }); };

  add('المساحة', rangeCrit(num(prop.area_sqm), req.min_area_sqm, req.max_area_sqm), prop.area_sqm ? `${fmt(prop.area_sqm)} م²` : 'غير محددة');
  add('طبيعة الموقع', listCrit(specs.site_natures, prop.site_nature), prop.site_nature || '');
  add('عرض الواجهة', rangeCrit(num(prop.frontage), specs.frontage_min, specs.frontage_max), prop.frontage || '');
  add('عدد الأدوار', listCrit(specs.floors_options, gs.floors), gs.floors || '');
  add('عدد الأدوار', rangeCrit(num(gs.floors), specs.floors_count_min, specs.floors_count_max), gs.floors || '');
  if (specs.condition) add('الحالة', gs.building_condition ? (gs.building_condition === specs.condition ? 'ok' : 'fail') : 'unknown', gs.building_condition || '');
  add('السرداب', triCrit(specs.basement, typeof gs.has_basement === 'boolean' ? gs.has_basement : null));
  add('المصعد', triCrit(specs.elevator, typeof gs.elevator === 'boolean' ? gs.elevator : null));
  add('عمر البناء', rangeCrit(num(gs.building_age), specs.building_age_min, specs.building_age_max), gs.building_age ? `${gs.building_age}` : '');
  if (Array.isArray(specs.complex_types) && specs.complex_types.length) {
    add('نوع المجمع', listCrit(specs.complex_types.map((t) => COMPLEX_TYPE_MAP[t] || t), prop.complex_type), prop.complex_type || '');
  }
  add('مواقف خاصة', triCrit(specs.private_parking, prop.has_private_parking ? true : null));
  add('عدد المواقف', rangeCrit(num(prop.private_parking_count) ?? num(gs.parking), specs.parking_min, null));
  add('رقم الدور', rangeCrit(num(prop.floor_number), specs.floor_number_min, specs.floor_number_max), prop.floor_number || '');
  add('غرف النوم', rangeCrit(num(gs.rooms), specs.bedrooms_min, specs.bedrooms_max));
  add('الحمامات', rangeCrit(num(gs.bathrooms), specs.bathrooms_min, specs.bathrooms_max));
  if (specs.occupancy && specs.occupancy !== 'any') {
    const st = prop.rental_status === 'مؤجر' ? 'rented' : prop.rental_status === 'غير مؤجر' ? 'vacant' : null;
    add('حالة الإشغال', st ? (st === specs.occupancy ? 'ok' : 'fail') : 'unknown', prop.rental_status || '');
  }
  if (includeReturnKeys && (req.operation_type === 'buy' || req.operation_type === 'sale')) {
    const pos = (v) => (num(v) && num(v) > 0 ? num(v) : null);
    add('الدخل الفعلي', rangeCrit(pos(prop.monthly_income), specs.income_actual_min, specs.income_actual_max));
    add('الدخل المتوقع', rangeCrit(pos(prop.expected_monthly_income), specs.income_expected_min, specs.income_expected_max));
    add('العائد الفعلي', rangeCrit(pos(prop.roi_percent), specs.roi_actual_min, specs.roi_actual_max));
    add('العائد المتوقع', rangeCrit(pos(prop.expected_roi_percent), specs.roi_expected_min, specs.roi_expected_max));
  }
  for (const [key, label] of Object.entries(UNMAPPED_SPECS)) {
    if (specs[key] && specs[key] !== 'any') add(label, 'unknown', 'غير متوفر في بيانات العقار');
  }
  for (const [key, label] of [['units', 'عدد الوحدات'], ['shops', 'عدد المحلات'], ['offices', 'عدد المكاتب'], ['rooms', 'عدد الغرف']]) {
    if (num(specs[`${key}_min`]) !== null || num(specs[`${key}_max`]) !== null) add(label, 'unknown', 'غير متوفر في بيانات العقار');
  }
  if (String(specs.activity || '').trim()) add('النشاط المطلوب', 'unknown', 'غير متوفر في بيانات العقار');
  return out;
}

function priceComponent(req, prop, weight, s) {
  const reasons = [];
  const diffs = [];
  const mode = req.budget_mode || 'strict';
  const minB = num(req.budget_min);
  const maxB = num(req.budget_max);
  if (mode === 'open' || (minB === null && maxB === null)) {
    reasons.push('الميزانية مفتوحة / غير محددة');
    return { points: weight, reasons, diffs };
  }
  let price = num(prop.asking_price);
  if (price === null) {
    diffs.push('سعر العقار غير محدد (على السوم أو غير مدخل)');
    return { points: 0, reasons, diffs };
  }
  if (req.operation_type === 'rent') {
    const pp = prop.rent_period === 'yearly' ? 'yearly' : 'monthly';
    const rp = req.rent_period === 'yearly' ? 'yearly' : 'monthly';
    if (pp !== rp) price = rp === 'yearly' ? price * 12 : price / 12;
  }
  if (maxB !== null && price > maxB) {
    const tol = Math.max(s.match_price_tolerance_pct, mode === 'flex' ? Number(req.budget_flex_pct) || 0 : 0);
    const overPct = ((price - maxB) / maxB) * 100;
    if (overPct <= tol) {
      diffs.push(`السعر ${fmt(Math.round(price))} د.ك يتجاوز الميزانية بنسبة ${overPct.toFixed(1)}% (ضمن السماحية ${tol}%)`);
      return { points: weight / 2, reasons, diffs };
    }
    diffs.push(`السعر ${fmt(Math.round(price))} د.ك يتجاوز الميزانية بنسبة ${overPct.toFixed(1)}%`);
    return { points: 0, reasons, diffs };
  }
  if (minB !== null && price < minB) {
    diffs.push(`السعر ${fmt(Math.round(price))} د.ك أقل من الحد الأدنى للميزانية`);
    return { points: weight / 2, reasons, diffs };
  }
  reasons.push(`السعر ${fmt(Math.round(price))} د.ك ضمن الميزانية`);
  return { points: weight, reasons, diffs };
}

function returnComponent(req, prop, specs, weight, s) {
  const reasons = [];
  const diffs = [];
  const tol = s.match_price_tolerance_pct / 100;
  const pos = (v) => (num(v) && num(v) > 0 ? num(v) : null);
  const values = {
    roi_actual: pos(prop.roi_percent),
    roi_expected: pos(prop.expected_roi_percent),
    income_actual: pos(prop.monthly_income),
    income_expected: pos(prop.expected_monthly_income),
  };
  const labels = {
    roi_actual: 'العائد الفعلي',
    roi_expected: 'العائد المتوقع',
    income_actual: 'الدخل الفعلي',
    income_expected: 'الدخل المتوقع',
  };
  let requested = 0;
  let satisfied = 0;
  for (const key of RETURN_KEYS) {
    const lo = num(specs[`${key}_min`]);
    const hi = num(specs[`${key}_max`]);
    if (lo === null && hi === null) continue;
    requested += 1;
    const v = values[key];
    if (v === null) { diffs.push(`${labels[key]} غير محدد في العقار`); continue; }
    const okLo = lo === null || v >= lo * (1 - tol);
    const okHi = hi === null || v <= hi * (1 + tol);
    if (okLo && okHi) { satisfied += 1; reasons.push(`${labels[key]} ${fmt(v)} ضمن المطلوب`); }
    else diffs.push(`${labels[key]} ${fmt(v)} خارج النطاق المطلوب`);
  }
  return { points: requested ? (satisfied / requested) * weight : weight, reasons, diffs, requested };
}

export function scorePair(req, prop, s) {
  const targetOp = req.operation_type === 'buy' ? 'sale' : req.operation_type;
  if (prop.operation_type !== targetOp || prop.property_type !== req.property_type) return null;

  const areas = parseJson(req.preferred_areas, []);
  const blocks = parseJson(req.area_blocks, {});
  const specs = parseJson(req.specs_json ?? req.specs, {});
  const propTs = parseJson(prop.technical_specs, {});
  const allKuwait = Boolean(req.all_kuwait);
  const reasons = [];
  const diffs = [];
  if (prop.operation_type === 'exchange' && (propTs.exchange_target_type || propTs.exchange_target_area)) {
    const tLabel = PROPERTY_TYPE_MAP[propTs.exchange_target_type]?.label || propTs.exchange_target_type || '';
    reasons.push(`تفاصيل البدل المطلوب: ${[tLabel, propTs.exchange_target_area].filter(Boolean).join(' في ')}${propTs.exchange_price_diff ? ` (فرق السعر ${propTs.exchange_price_diff} د.ك)` : ''}`);
  }

  let areaRank = 0;
  if (!allKuwait) {
    areaRank = areas.indexOf(prop.area);
    if (areaRank === -1) return null;
    const wantedBlock = String(blocks?.[prop.area] ?? '').trim();
    if (wantedBlock && String(prop.block || '').trim() && String(prop.block).trim() !== wantedBlock) return null;
    reasons.push(`ضمن المنطقة المطلوبة (${prop.area})${areas.length > 1 ? ` — أولوية ${areaRank + 1}` : ''}`);
    if (wantedBlock && !String(prop.block || '').trim()) diffs.push('قطعة العقار غير محددة');
  } else {
    reasons.push(`جميع مناطق الكويت (${prop.area})`);
  }

  let score;
  const breakdown = {};
  if (req.property_type === 'chalet') {
    const wArea = s.match_chalet_weight_area;
    const price = priceComponent(req, prop, s.match_chalet_weight_price, s);
    const phase = s.match_chalet_weight_phase;
    let row = s.match_chalet_weight_row;
    const rowCrit = listCrit(specs.chalet_rows, prop.chalet_row);
    if (rowCrit === 'ok') reasons.push(`الصف مطابق (${prop.chalet_row})`);
    else if (rowCrit === 'fail') { row = 0; diffs.push(`الصف ${prop.chalet_row} غير مطلوب`); }
    else if (rowCrit === 'unknown') { row = 0; diffs.push('صف الشاليه غير محدد في العقار'); }
    reasons.push(...price.reasons);
    diffs.push(...price.diffs);
    breakdown.area = wArea;
    breakdown.price = price.points;
    breakdown.phase = phase;
    breakdown.row = row;
    score = wArea + price.points + phase + row;
  } else {
    const wArea = s.match_weight_area;
    const wPrice = s.match_weight_price;
    const wSpecs = s.match_weight_specs;
    const isIncome = INCOME_TYPES.includes(req.property_type) && (req.operation_type === 'buy' || req.operation_type === 'sale');
    const returnRequested = isIncome && RETURN_KEYS.some((k) => num(specs[`${k}_min`]) !== null || num(specs[`${k}_max`]) !== null);
    const budgetRequested = req.budget_mode !== 'open' && (num(req.budget_min) !== null || num(req.budget_max) !== null);

    let pricePoints = 0;
    let returnPoints = 0;
    if (returnRequested && budgetRequested) {
      const p = priceComponent(req, prop, wPrice / 2, s);
      const r = returnComponent(req, prop, specs, wPrice / 2, s);
      pricePoints = p.points;
      returnPoints = r.points;
      reasons.push(...p.reasons, ...r.reasons);
      diffs.push(...p.diffs, ...r.diffs);
    } else if (returnRequested) {
      const r = returnComponent(req, prop, specs, wPrice, s);
      returnPoints = r.points;
      reasons.push(...r.reasons);
      diffs.push(...r.diffs);
    } else {
      const p = priceComponent(req, prop, wPrice, s);
      pricePoints = p.points;
      reasons.push(...p.reasons);
      diffs.push(...p.diffs);
    }

    const crits = specCriteria(req, prop, specs, !returnRequested);
    const ok = crits.filter((c) => c.outcome === 'ok');
    const bad = crits.filter((c) => c.outcome !== 'ok');
    const specPoints = crits.length ? (ok.length / crits.length) * wSpecs : wSpecs;
    for (const c of ok) reasons.push(`${c.label}: ${c.detail || 'مطابق'}`);
    for (const c of bad) diffs.push(`${c.label}: ${c.outcome === 'fail' ? `مختلف (${c.detail || 'غير مطابق'})` : (c.detail || 'غير محدد في العقار')}`);
    if (!crits.length) reasons.push('لا توجد اشتراطات إضافية مقيدة');

    breakdown.area = wArea;
    breakdown.price = Number(pricePoints.toFixed(1));
    breakdown.return = Number(returnPoints.toFixed(1));
    breakdown.specs = Number(specPoints.toFixed(1));
    score = wArea + pricePoints + returnPoints + specPoints;
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const grade = gradeOf(finalScore, s);
  if (!grade) return null;
  return { score: finalScore, grade, areaRank, reasons, differences: diffs, breakdown };
}

async function getMatchSettings(sb) {
  const { data } = await sb.from('system_settings').select('key, value').like('key', 'match_%');
  const map = Object.fromEntries(Object.entries(MATCH_SETTING_DEFAULTS).map(([k, d]) => [k, Number(d.value)]));
  for (const r of data || []) {
    const n = Number(r.value);
    if (r.key in map && Number.isFinite(n)) map[r.key] = n;
  }
  return map;
}

const sideOf = (sourceType) => (
  sourceType === 'cooperating_office' ? 'office' : sourceType === 'external_broker' ? 'broker' : 'villa'
);

export async function syncMatchesSupabase(sb) {
  try {
    const settings = await getMatchSettings(sb);
    const [{ data: requests }, { data: properties }, { data: existing }] = await Promise.all([
      sb.from('client_requests')
        .select('*')
        .eq('is_draft', false)
        .eq('approval_status', 'approved')
        .in('status', ['active', 'negotiating']),
      sb.from('properties')
        .select('*')
        .eq('is_draft', false)
        .in('followup_status', ['available', 'negotiating']),
      sb.from('match_opportunities').select('id, request_id, property_id, is_active'),
    ]);

    const activeReqs = (requests || []).filter((r) => !r.is_deleted);
    const activeProps = (properties || []).filter((p) => !p.is_deleted);
    const existingMap = new Map((existing || []).map((e) => [`${e.request_id}:${e.property_id}`, e]));
    const seen = new Set();
    const toUpsert = [];
    const nowIso = new Date().toISOString();

    for (const req of activeReqs) {
      for (const prop of activeProps) {
        const res = scorePair(req, prop, settings);
        if (!res) continue;
        const key = `${req.id}:${prop.id}`;
        seen.add(key);
        toUpsert.push({
          request_id: req.id,
          property_id: prop.id,
          score: res.score,
          grade: res.grade,
          area_rank: res.areaRank,
          reasons: res.reasons,
          differences: res.differences,
          breakdown: res.breakdown,
          request_side: sideOf(req.source_type),
          property_side: sideOf(prop.source_type),
          is_active: true,
          last_computed_at: nowIso,
        });
      }
    }

    if (toUpsert.length > 0) {
      await sb.from('match_opportunities').upsert(toUpsert, { onConflict: 'request_id,property_id' });
    }

    const toDeactivate = (existing || [])
      .filter((e) => e.is_active && !seen.has(`${e.request_id}:${e.property_id}`))
      .map((e) => e.id);
    if (toDeactivate.length > 0) {
      await sb.from('match_opportunities').update({ is_active: false }).in('id', toDeactivate);
    }
  } catch (err) {
    console.error('syncMatchesSupabase warning:', err.message);
  }
}

export function registerMatchingRoutes(app, { requireAuth, getSupabase, normalizeJobRole, generateWhatsappMessage, logAudit }) {
  const isManager = (u) => ['super_admin', 'sales_manager'].includes(normalizeJobRole(u)) && !u?.cooperating_office_id;
  const isOfficePartner = (u) => Boolean(u?.cooperating_office_id) || normalizeJobRole(u) === 'office_partner';

  function villaOnly(req, res, next) {
    if (isOfficePartner(req.user)) return res.status(403).json({ error: 'قسم المطابقة متاح لفريق شركة فيلا فقط' });
    next();
  }

  async function hydrateMatches(sb, rows) {
    if (!rows.length) return [];
    const reqIds = [...new Set(rows.map((r) => r.request_id))];
    const propIds = [...new Set(rows.map((r) => r.property_id))];
    const userIds = [...new Set(rows.map((r) => r.action_by).filter(Boolean))];

    const [{ data: reqs }, { data: props }, { data: users }, { data: offices }, { data: brokers }, { data: staff }] = await Promise.all([
      sb.from('client_requests').select('*, clients(full_name)').in('id', reqIds),
      sb.from('properties').select('*').in('id', propIds),
      userIds.length ? sb.from('users').select('id, full_name').in('id', userIds) : { data: [] },
      sb.from('cooperating_offices').select('id, office_name'),
      sb.from('external_brokers').select('id, full_name'),
      sb.from('our_staff').select('id, full_name'),
    ]);

    const reqMap = new Map((reqs || []).map((r) => [r.id, r]));
    const propMap = new Map((props || []).map((p) => [p.id, p]));
    const userMap = new Map((users || []).map((u) => [u.id, u.full_name]));
    const officeMap = new Map((offices || []).map((o) => [o.id, o.office_name]));
    const brokerMap = new Map((brokers || []).map((b) => [b.id, b.full_name]));
    const staffMap = new Map((staff || []).map((s) => [s.id, s.full_name]));

    return rows.map((m) => {
      const cr = reqMap.get(m.request_id) || {};
      const p = propMap.get(m.property_id) || {};
      return {
        ...m,
        request_code: cr.request_code,
        req_operation: cr.operation_type,
        req_property_type: cr.property_type,
        preferred_areas: cr.preferred_areas,
        all_kuwait: cr.all_kuwait,
        budget_min: cr.budget_min,
        budget_max: cr.budget_max,
        budget_mode: cr.budget_mode,
        min_area_sqm: cr.min_area_sqm,
        max_area_sqm: cr.max_area_sqm,
        request_status: cr.status,
        request_created_by: cr.created_by,
        request_source_type: cr.source_type,
        client_name_text: cr.client_name_text,
        joined_client_name: cr.clients?.full_name || '',
        request_office_name: officeMap.get(cr.cooperating_office_id) || '',
        request_broker_name: brokerMap.get(cr.external_broker_id) || '',
        request_staff_name: staffMap.get(cr.assigned_staff_id) || '',
        property_code: p.property_code,
        property_type: p.property_type,
        prop_operation: p.operation_type,
        governorate: p.governorate,
        area: p.area,
        block: p.block,
        area_sqm: p.area_sqm,
        asking_price: p.asking_price,
        rent_period: p.rent_period,
        followup_status: p.followup_status,
        property_source_type: p.source_type,
        property_created_by: p.created_by,
        property_office_name: officeMap.get(p.cooperating_office_id) || '',
        property_broker_name: brokerMap.get(p.external_broker_id) || '',
        action_by_name: userMap.get(m.action_by) || '',
      };
    });
  }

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
        areas: m.all_kuwait ? ['جميع مناطق الكويت'] : parseJson(m.preferred_areas, []),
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

  app.get('/api/matching/alerts', requireAuth, async (req, res) => {
    if (isOfficePartner(req.user)) return res.json({ new_count: 0, exact_new: 0 });
    const sb = getSupabase();
    await syncMatchesSupabase(sb);
    const { data } = await sb
      .from('match_opportunities')
      .select('grade')
      .eq('is_active', true)
      .eq('status', 'new');
    const rows = data || [];
    res.json({
      new_count: rows.length,
      exact_new: rows.filter((r) => r.grade === 'exact').length,
    });
  });

  app.get('/api/matching', requireAuth, villaOnly, async (req, res) => {
    const sb = getSupabase();
    await syncMatchesSupabase(sb);
    const { data: rows } = await sb
      .from('match_opportunities')
      .select('*')
      .or('is_active.eq.true,status.eq.excluded')
      .order('request_id', { ascending: false })
      .order('area_rank', { ascending: true })
      .order('score', { ascending: false });
    const hydrated = await hydrateMatches(sb, rows || []);
    const items = hydrated.map((m) => sanitize(m, req.user));
    const settings = await getMatchSettings(sb);
    res.json({ items, counters: counters(items), settings, is_manager: isManager(req.user) });
  });

  app.get('/api/matching/:id', requireAuth, villaOnly, async (req, res) => {
    const sb = getSupabase();
    const { data: row } = await sb.from('match_opportunities').select('*').eq('id', Number(req.params.id)).maybeSingle();
    if (!row) return res.status(404).json({ error: 'المطابقة غير موجودة' });
    if (row.status === 'new') {
      await sb.from('match_opportunities').update({ status: 'seen' }).eq('id', row.id);
      row.status = 'seen';
    }
    const [hydrated] = await hydrateMatches(sb, [row]);
    res.json(sanitize(hydrated, req.user));
  });

  async function setStatus(req, res, status, extra = {}, auditText = '') {
    const sb = getSupabase();
    const { data: row } = await sb.from('match_opportunities').select('*').eq('id', Number(req.params.id)).maybeSingle();
    if (!row) { res.status(404).json({ error: 'المطابقة غير موجودة' }); return null; }
    const [hydrated] = await hydrateMatches(sb, [row]);
    await sb.from('match_opportunities').update({
      status,
      ...extra,
      action_by: req.user.id,
      action_at: new Date().toISOString(),
    }).eq('id', row.id);
    await logAudit(sb, req.user.id, `match_${status}`, 'match_opportunity', row.id, `${auditText} — الطلب ${hydrated.request_code || row.request_id} ↔ العقار ${hydrated.property_code}`);
    return hydrated;
  }

  app.post('/api/matching/:id/follow', requireAuth, villaOnly, async (req, res) => {
    const m = await setStatus(req, res, 'following', { follow_note: String(req.body?.note || '').trim() }, 'إضافة المطابقة إلى المتابعة');
    if (m) res.json({ message: 'تمت إضافة المطابقة إلى الفرص قيد المتابعة' });
  });

  app.post('/api/matching/:id/prepare-offer', requireAuth, villaOnly, async (req, res) => {
    const sb = getSupabase();
    const { data: row } = await sb.from('match_opportunities').select('*').eq('id', Number(req.params.id)).maybeSingle();
    if (!row) return res.status(404).json({ error: 'المطابقة غير موجودة' });
    const { data: prop } = await sb.from('properties').select('*').eq('id', row.property_id).maybeSingle();
    const text = prop ? await generateWhatsappMessage(sb, prop) : '';
    await setStatus(req, res, 'offer_prepared', {}, 'تجهيز عرض للعميل');
    res.json({ text, message: 'تم تجهيز العرض (بدون بيانات المالك أو المصدر). لم يُسجّل كمرسل إلا بعد إرساله فعلياً.' });
  });

  app.post('/api/matching/:id/shared', requireAuth, villaOnly, async (req, res) => {
    if (!isManager(req.user)) return res.status(403).json({ error: 'تسجيل الفرص المشتركة بين المكاتب يتم بقرار من مدير فيلا' });
    const note = String(req.body?.note || '').trim();
    const m = await setStatus(req, res, 'shared', { shared_note: note }, 'تسجيل فرصة مشتركة');
    if (m) res.json({ message: 'تم تسجيل الفرصة المشتركة (دون إرسال أي إشعار تلقائي للمكاتب)' });
  });

  app.post('/api/matching/:id/exclude', requireAuth, villaOnly, async (req, res) => {
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: 'يرجى تسجيل سبب استبعاد المطابقة' });
    const m = await setStatus(req, res, 'excluded', { exclusion_reason: reason }, `استبعاد المطابقة: ${reason}`);
    if (m) res.json({ message: 'تم استبعاد المطابقة' });
  });

  app.post('/api/matching/:id/reactivate', requireAuth, villaOnly, async (req, res) => {
    const sb = getSupabase();
    const { data: current } = await sb.from('match_opportunities').select('*').eq('id', Number(req.params.id)).maybeSingle();
    if (!current) return res.status(404).json({ error: 'المطابقة غير موجودة' });
    if (current.status !== 'excluded') return res.status(400).json({ error: 'المطابقة غير مستبعدة' });
    await setStatus(req, res, 'seen', { exclusion_reason: '' }, 'إعادة تنشيط المطابقة المستبعدة');
    await syncMatchesSupabase(sb);
    res.json({ message: current.is_active ? 'تمت إعادة تنشيط المطابقة' : 'تمت إعادة التنشيط — ستظهر عند عودة العقار والطلب للتوفر' });
  });

  app.put('/api/matching/settings', requireAuth, villaOnly, async (req, res) => {
    if (!isManager(req.user)) return res.status(403).json({ error: 'تعديل أوزان المطابقة متاح للمدير فقط' });
    const sb = getSupabase();
    const body = req.body || {};
    const next = { ...(await getMatchSettings(sb)) };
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
    for (const [key, val] of Object.entries(next)) {
      await sb.from('system_settings').upsert({
        key,
        value: String(val),
        label: MATCH_SETTING_DEFAULTS[key].label,
        category: 'matching',
        updated_at: new Date().toISOString(),
      });
    }
    await syncMatchesSupabase(sb);
    res.json({ message: 'تم حفظ أوزان المطابقة وإعادة الاحتساب بنجاح', settings: next });
  });
}
