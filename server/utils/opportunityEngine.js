import { db } from '../db/database.js';

/**
 * المطابقة والفرص العقارية — scoring engine.
 * All weights, tolerance and grade thresholds live in system_settings (category 'matching') and can be changed later.
 *
 * General:  area (location) 70% [mandatory] · price 20% (tolerance 5%) · size + specs + special requests 10%.
 * Income types (investment_building, commercial_complex, ownership_apartment, shop):
 *           price OR return 20%; when both are requested → 10% each.
 * Chalet:   area 70% · price 10% · phase 10% · row 10%.
 */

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

export const INCOME_TYPES = ['investment_building', 'commercial_complex', 'ownership_apartment', 'shop'];
const RETURN_KEYS = ['roi_actual', 'roi_expected', 'income_actual', 'income_expected'];

export function ensureMatchSettings() {
  const ins = db.prepare(`INSERT OR IGNORE INTO system_settings (key, value, label, category) VALUES (?, ?, ?, 'matching')`);
  for (const [key, def] of Object.entries(MATCH_SETTING_DEFAULTS)) ins.run(key, def.value, def.label);
}

export function getMatchSettings() {
  const rows = db.prepare(`SELECT key, value FROM system_settings WHERE key LIKE 'match_%'`).all();
  const map = Object.fromEntries(Object.entries(MATCH_SETTING_DEFAULTS).map(([k, d]) => [k, Number(d.value)]));
  for (const r of rows) {
    const n = Number(r.value);
    if (r.key in map && Number.isFinite(n)) map[r.key] = n;
  }
  return map;
}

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

export function gradeOf(score, s) {
  if (score >= s.match_grade_exact) return 'exact';
  if (score >= s.match_grade_near) return 'near';
  if (score >= s.match_grade_partial) return 'partial';
  return null;
}

/** Compares one requested criterion. Returns 'ok' | 'fail' | 'unknown' | null (not requested). */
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

const COMPLEX_TYPE_MAP = { shops: 'مجمع محلات', offices: 'مجمع مكاتب', mixed: 'مجمع مختلط' };
const UNMAPPED_SPECS = {
  separate_apartments: 'شقق منفصلة', shops_present: 'محلات تجارية', maid_room: 'غرفة خادمة', balcony: 'بلكونة',
  independent_entrance: 'مدخل مستقل', parking: 'مواقف السيارات', private_bathroom: 'حمام خاص', storage: 'مخزن',
  pantry: 'مطبخ تحضيري', furnished: 'التأثيث',
};

/** Size, specs and special-request criteria (only fields that exist in the properties database). */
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
  add('مواقف خاصة', triCrit(specs.private_parking, Number(prop.has_private_parking) === 1 ? true : null));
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

/** Price component: full weight within budget, half within tolerance above max, zero beyond / unknown. */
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

/** Return (income / ROI) component for income types — tolerance applied to the requested bounds. */
function returnComponent(req, prop, specs, weight, s) {
  const reasons = [];
  const diffs = [];
  const tol = s.match_price_tolerance_pct / 100;
  const pos = (v) => (num(v) && num(v) > 0 ? num(v) : null);
  const values = {
    roi_actual: pos(prop.roi_percent), roi_expected: pos(prop.expected_roi_percent),
    income_actual: pos(prop.monthly_income), income_expected: pos(prop.expected_monthly_income),
  };
  const labels = { roi_actual: 'العائد الفعلي', roi_expected: 'العائد المتوقع', income_actual: 'الدخل الفعلي', income_expected: 'الدخل المتوقع' };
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

/**
 * Scores one (request, property) pair. Returns null when not eligible (different type/operation, outside requested areas,
 * block mismatch) or below the partial threshold.
 */
export function scorePair(req, prop, s = getMatchSettings()) {
  const targetOp = req.operation_type === 'buy' ? 'sale' : req.operation_type;
  if (prop.operation_type !== targetOp || prop.property_type !== req.property_type) return null;

  const areas = parseJson(req.preferred_areas, []);
  const blocks = parseJson(req.area_blocks, {});
  const specs = parseJson(req.specs_json ?? req.specs, {});
  const propTs = parseJson(prop.technical_specs, {});
  const allKuwait = Number(req.all_kuwait) === 1;
  const reasons = [];
  const diffs = [];
  if (prop.operation_type === 'exchange' && (propTs.exchange_target_type || propTs.exchange_target_area)) {
    reasons.push(`تفاصيل البدل المطلوب: ${[propTs.exchange_target_type, propTs.exchange_target_area].filter(Boolean).join(' في ')}${propTs.exchange_price_diff ? ` (فرق السعر ${propTs.exchange_price_diff} د.ك)` : ''}`);
  }

  // Location — mandatory condition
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
    // «المرحلة» has no field in the property or request screens yet → counted as not requested (full points)
    const phase = s.match_chalet_weight_phase;
    let row = s.match_chalet_weight_row;
    const rowCrit = listCrit(specs.chalet_rows, prop.chalet_row);
    if (rowCrit === 'ok') reasons.push(`الصف مطابق (${prop.chalet_row})`);
    else if (rowCrit === 'fail') { row = 0; diffs.push(`الصف ${prop.chalet_row} غير مطلوب`); }
    else if (rowCrit === 'unknown') { row = 0; diffs.push('صف الشاليه غير محدد في العقار'); }
    reasons.push(...price.reasons);
    diffs.push(...price.diffs);
    breakdown.area = wArea; breakdown.price = price.points; breakdown.phase = phase; breakdown.row = row;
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
      pricePoints = p.points; returnPoints = r.points;
      reasons.push(...p.reasons, ...r.reasons); diffs.push(...p.diffs, ...r.diffs);
    } else if (returnRequested) {
      const r = returnComponent(req, prop, specs, wPrice, s);
      returnPoints = r.points;
      reasons.push(...r.reasons); diffs.push(...r.diffs);
    } else {
      const p = priceComponent(req, prop, wPrice, s);
      pricePoints = p.points;
      reasons.push(...p.reasons); diffs.push(...p.diffs);
    }

    const crits = specCriteria(req, prop, specs, !isIncome);
    const ok = crits.filter((c) => c.outcome === 'ok');
    const specPoints = crits.length ? (ok.length / crits.length) * wSpecs : wSpecs;
    for (const c of crits) {
      if (c.outcome === 'ok') reasons.push(`${c.label} مطابق${c.detail ? ` (${c.detail})` : ''}`);
      else if (c.outcome === 'fail') diffs.push(`${c.label} غير مطابق${c.detail ? ` (${c.detail})` : ''}`);
      else diffs.push(`${c.label}: ${c.detail || 'غير محدد في العقار'}`);
    }
    breakdown.area = wArea; breakdown.price = pricePoints; breakdown.return = returnPoints; breakdown.specs = specPoints;
    score = wArea + pricePoints + returnPoints + specPoints;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade = gradeOf(score, s);
  if (!grade) return null;
  return { score, grade, area_rank: areaRank, reasons, differences: diffs, breakdown };
}

// ---------- Persistence, de-duplication and automatic re-sync ----------
let lastSyncAt = 0;
const GRADE_RANK = { partial: 1, near: 2, exact: 3 };

const sideOfRequest = (r) => (r.source_type === 'cooperating_office' ? 'office' : r.source_type === 'external_broker' ? 'broker' : 'villa');
const sideOfProperty = (p) => (p.source_type === 'cooperating_office' ? 'office' : p.source_type === 'external_broker' ? 'broker' : 'villa');

/**
 * Recomputes all matches between eligible requests and available properties.
 * Covers: newly approved properties/requests, price/budget, area/spec changes, reactivation, availability changes.
 * Existing pairs are updated in place (UNIQUE request_id + property_id → no duplicates).
 */
export function syncMatches({ force = false } = {}) {
  if (!force && Date.now() - lastSyncAt < 15000) return { skipped: true };
  lastSyncAt = Date.now();
  const s = getMatchSettings();

  const requests = db.prepare(`
    SELECT * FROM client_requests
    WHERE COALESCE(is_deleted, 0) = 0 AND COALESCE(is_draft, 0) = 0
      AND COALESCE(approval_status, 'approved') = 'approved'
      AND status IN ('active', 'negotiating', 'matched')
  `).all();
  const properties = db.prepare(`
    SELECT * FROM properties
    WHERE is_draft = 0 AND COALESCE(is_deleted, 0) = 0 AND followup_status IN ('available', 'negotiating')
  `).all();
  const byKey = new Map();
  for (const p of properties) {
    const k = `${p.operation_type}|${p.property_type}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(p);
  }

  const existing = new Map(db.prepare('SELECT * FROM match_opportunities').all().map((m) => [`${m.request_id}:${m.property_id}`, m]));
  const seen = new Set();
  let created = 0;
  let renewed = 0;

  const insert = db.prepare(`
    INSERT INTO match_opportunities (request_id, property_id, score, grade, area_rank, reasons, differences, breakdown,
      request_side, property_side, status, is_active, first_matched_at, last_computed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 1, datetime('now'), datetime('now'))
  `);
  const update = db.prepare(`
    UPDATE match_opportunities SET score = ?, grade = ?, area_rank = ?, reasons = ?, differences = ?, breakdown = ?,
      request_side = ?, property_side = ?, status = ?, is_active = 1, last_computed_at = datetime('now')
    WHERE id = ?
  `);
  const deactivate = db.prepare(`UPDATE match_opportunities SET is_active = 0, last_computed_at = datetime('now') WHERE id = ?`);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const req of requests) {
      const targetOp = req.operation_type === 'buy' ? 'sale' : req.operation_type;
      for (const prop of byKey.get(`${targetOp}|${req.property_type}`) || []) {
        const res = scorePair(req, prop, s);
        if (!res) continue;
        const key = `${req.id}:${prop.id}`;
        seen.add(key);
        const payload = [res.score, res.grade, res.area_rank, JSON.stringify(res.reasons), JSON.stringify(res.differences),
          JSON.stringify(res.breakdown), sideOfRequest(req), sideOfProperty(prop)];
        const prev = existing.get(key);
        if (!prev) {
          insert.run(req.id, prop.id, ...payload);
          created += 1;
        } else {
          let status = prev.status;
          const reactivated = Number(prev.is_active) === 0;
          const improved = (GRADE_RANK[res.grade] || 0) > (GRADE_RANK[prev.grade] || 0);
          if (status === 'seen' && (reactivated || improved)) { status = 'new'; renewed += 1; }
          update.run(...payload, status, prev.id);
        }
      }
    }
    for (const [key, m] of existing) {
      if (!seen.has(key) && Number(m.is_active) === 1) deactivate.run(m.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
  return { created, renewed, active: seen.size };
}

export function ensureMatchTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS match_opportunities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      score INTEGER NOT NULL,
      grade TEXT NOT NULL CHECK(grade IN ('exact', 'near', 'partial')),
      area_rank INTEGER NOT NULL DEFAULT 0,
      reasons TEXT NOT NULL DEFAULT '[]',
      differences TEXT NOT NULL DEFAULT '[]',
      breakdown TEXT NOT NULL DEFAULT '{}',
      request_side TEXT NOT NULL DEFAULT 'villa',
      property_side TEXT NOT NULL DEFAULT 'villa',
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'seen', 'following', 'offer_prepared', 'shared', 'excluded')),
      is_active INTEGER NOT NULL DEFAULT 1,
      follow_note TEXT DEFAULT '',
      shared_note TEXT DEFAULT '',
      exclusion_reason TEXT DEFAULT '',
      action_by INTEGER REFERENCES users(id),
      action_at TEXT,
      first_matched_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_computed_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(request_id, property_id)
    );
    CREATE INDEX IF NOT EXISTS idx_match_opps_status ON match_opportunities(is_active, status, grade);
  `);
  ensureMatchSettings();
}
