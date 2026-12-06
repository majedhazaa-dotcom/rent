import { db } from '../db/database.js';

export function findMatchesForRequest(request) {
  if (Number(request?.is_draft) === 1) return [];
  if (request?.approval_status && request.approval_status !== 'approved') return [];
  if (['paused', 'fulfilled', 'cancelled'].includes(request?.status)) return [];
  const prefGovs = Array.isArray(request.preferred_governorates)
    ? request.preferred_governorates
    : JSON.parse(request.preferred_governorates || '[]');
  const prefAreas = Array.isArray(request.preferred_areas)
    ? request.preferred_areas
    : JSON.parse(request.preferred_areas || '[]');

  // If client wants to 'buy', match properties listed for 'sale'
  const targetOp = request.operation_type === 'buy' ? 'sale' : request.operation_type;

  const candidates = db.prepare(`
    SELECT p.*, u.full_name AS created_by_name
    FROM properties p
    LEFT JOIN users u ON u.id = p.created_by
    WHERE p.is_draft = 0
      AND COALESCE(p.is_deleted, 0) = 0
      AND p.followup_status IN ('available', 'negotiating')
      AND p.operation_type = ?
      AND p.property_type = ?
  `).all(targetOp, request.property_type);

  const results = [];

  for (const prop of candidates) {
    let score = 40; // Base score for matching operation + property type
    const reasons = ['تطابق نوع العملية ونوع العقار'];

    if (prefGovs.length > 0) {
      if (prefGovs.includes(prop.governorate)) {
        score += 15;
        reasons.push(`ضمن المحافظة المطلوبة (${prop.governorate})`);
      } else {
        continue; // Outside preferred governorates if specified
      }
    } else {
      score += 10;
    }

    if (prefAreas.length > 0) {
      if (prefAreas.includes(prop.area)) {
        score += 20;
        reasons.push(`في المنطقة المفضلة (${prop.area})`);
      }
    } else {
      score += 10;
    }

    const price = Number(prop.asking_price) || 0;
    const minB = request.budget_min ? Number(request.budget_min) : null;
    const maxB = request.budget_max ? Number(request.budget_max) : null;

    if (price > 0 && (minB !== null || maxB !== null)) {
      const withinMin = minB === null || price >= minB * 0.9;
      const withinMax = maxB === null || price <= maxB * 1.1;
      if (withinMin && withinMax) {
        if ((minB === null || price >= minB) && (maxB === null || price <= maxB)) {
          score += 15;
          reasons.push('ضمن الميزانية المحددة');
        } else {
          score += 8;
          reasons.push('قريب من الميزانية (±10%)');
        }
      } else {
        continue; // Too far from budget
      }
    } else {
      score += 10;
    }

    if (request.min_area_sqm && prop.area_sqm) {
      if (Number(prop.area_sqm) >= Number(request.min_area_sqm)) {
        score += 10;
        reasons.push(`المساحة (${prop.area_sqm} م²) تلبي الحد الأدنى`);
      } else {
        continue;
      }
    } else {
      score += 5;
    }

    results.push({
      ...prop,
      match_score: Math.min(100, score),
      match_reasons: reasons,
    });
  }

  return results.sort((a, b) => b.match_score - a.match_score);
}

/**
 * Finds active client requests that match a property after a price drop.
 * Excludes drafts, unapproved, paused, fulfilled and cancelled requests; honours budget flexibility.
 */
export function findClientsMatchingPriceDrop(property, oldPrice, newPrice) {
  if (!property || !newPrice || Number(newPrice) >= Number(oldPrice)) return [];
  const targetReqOps = property.operation_type === 'sale' ? ['sale', 'buy'] : [property.operation_type];

  const requests = db.prepare(`
    SELECT cr.*, COALESCE(c.full_name, cr.client_name_text) AS client_name, COALESCE(c.phone, cr.client_phone_text) AS client_phone
    FROM client_requests cr
    LEFT JOIN clients c ON c.id = cr.client_id
    WHERE cr.status IN ('active', 'negotiating')
      AND COALESCE(cr.is_draft, 0) = 0
      AND COALESCE(cr.approval_status, 'approved') = 'approved'
      AND COALESCE(cr.is_deleted, 0) = 0
      AND COALESCE(c.is_deleted, 0) = 0
      AND cr.property_type = ?
      AND cr.operation_type IN (${targetReqOps.map(() => '?').join(',')})
  `).all(property.property_type, ...targetReqOps);

  const matched = [];
  for (const req of requests) {
    const prefAreas = JSON.parse(req.preferred_areas || '[]');
    if (!req.all_kuwait && prefAreas.length > 0 && !prefAreas.includes(property.area)) continue;
    if (req.min_area_sqm && property.area_sqm && Number(property.area_sqm) < Number(req.min_area_sqm)) continue;
    if (req.max_area_sqm && property.area_sqm && Number(property.area_sqm) > Number(req.max_area_sqm)) continue;

    const maxB = req.budget_max ? Number(req.budget_max) : null;
    if (maxB === null || req.budget_mode === 'open') continue;
    const allowedMax = req.budget_mode === 'flex' ? maxB * (1 + (Number(req.budget_flex_pct) || 0) / 100) : maxB;
    if (Number(newPrice) <= allowedMax) {
      matched.push({
        request_id: req.id,
        request_code: req.request_code,
        client_id: req.client_id,
        client_name: req.client_name,
        client_phone: req.client_phone,
        budget_max: maxB,
        newly_unlocked: Number(oldPrice) > allowedMax && Number(newPrice) <= allowedMax,
        match_type: Number(newPrice) <= maxB ? 'exact' : 'near',
      });
    }
  }
  return matched;
}

function parseJsonSafe(raw, fallback) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '');
  } catch {
    return fallback;
  }
}

function numOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Range check: returns 'ok' | 'fail' | 'unknown' | null (not requested). */
function rangeCheck(value, min, max) {
  const lo = numOrNull(min);
  const hi = numOrNull(max);
  if (lo === null && hi === null) return null;
  if (value === null || value === undefined) return 'unknown';
  if (lo !== null && value < lo) return 'fail';
  if (hi !== null && value > hi) return 'fail';
  return 'ok';
}

function triCheck(requested, propValue) {
  if (!requested || requested === 'any') return null;
  if (propValue === null || propValue === undefined) return 'unknown';
  const want = requested === 'yes';
  return Boolean(propValue) === want ? 'ok' : 'fail';
}

const COMPLEX_TYPE_MAP = { shops: 'مجمع محلات', offices: 'مجمع مكاتب', mixed: 'مجمع مختلط' };

/**
 * Matching for the «طلبات عملاء المكتب» module.
 * - Unspecified client specs are never treated as mandatory conditions.
 * - Unknown property data is never treated as a confirmed match (classified as "near" for review).
 * - Budget flexibility: properties above the max budget but within the flex % are "near", not "exact".
 * Returns [] for drafts, unapproved, paused, fulfilled and cancelled requests.
 */
export function findMatchesForClientRequest(request) {
  if (!request) return [];
  if (Number(request.is_draft) === 1) return [];
  if ((request.approval_status || 'approved') !== 'approved') return [];
  if (['paused', 'fulfilled', 'cancelled', 'closed'].includes(request.status)) return [];

  const areas = parseJsonSafe(request.preferred_areas, []);
  const blocks = parseJsonSafe(request.area_blocks, {});
  const specs = parseJsonSafe(request.specs_json ?? request.specs, {});
  const allKuwait = Number(request.all_kuwait) === 1 || request.all_kuwait === true;
  const targetOp = request.operation_type === 'buy' ? 'sale' : request.operation_type;

  const candidates = db.prepare(`
    SELECT p.* FROM properties p
    WHERE p.is_draft = 0
      AND COALESCE(p.is_deleted, 0) = 0
      AND p.followup_status IN ('available', 'negotiating')
      AND p.operation_type = ?
      AND p.property_type = ?
  `).all(targetOp, request.property_type);

  const results = [];
  for (const prop of candidates) {
    const reasons = [];
    const unconfirmed = [];
    let near = false;
    let failed = false;
    const apply = (label, outcome) => {
      if (outcome === null) return;
      if (outcome === 'fail') failed = true;
      else if (outcome === 'unknown') unconfirmed.push(label);
      else reasons.push(label);
    };

    // Location
    if (!allKuwait) {
      if (!areas.includes(prop.area)) continue;
      reasons.push(`ضمن المنطقة المطلوبة (${prop.area})`);
      const wantedBlock = String(blocks?.[prop.area] ?? '').trim();
      if (wantedBlock) {
        if (!String(prop.block || '').trim()) unconfirmed.push('القطعة');
        else if (String(prop.block).trim() !== wantedBlock) continue;
        else reasons.push(`القطعة ${wantedBlock}`);
      }
    } else {
      reasons.push('جميع مناطق الكويت');
    }

    // Area range
    apply('المساحة', rangeCheck(numOrNull(prop.area_sqm), request.min_area_sqm, request.max_area_sqm));
    if (failed) continue;

    // Budget
    let price = numOrNull(prop.asking_price);
    if (price !== null && request.operation_type === 'rent') {
      const propPeriod = prop.rent_period === 'yearly' ? 'yearly' : 'monthly';
      const reqPeriod = request.rent_period === 'yearly' ? 'yearly' : 'monthly';
      if (propPeriod !== reqPeriod) price = reqPeriod === 'yearly' ? price * 12 : price / 12;
    }
    const minB = numOrNull(request.budget_min);
    const maxB = numOrNull(request.budget_max);
    const mode = request.budget_mode || 'strict';
    if (mode !== 'open' && (minB !== null || maxB !== null)) {
      if (price === null) {
        unconfirmed.push('السعر');
      } else {
        if (minB !== null && price < minB) continue;
        if (maxB !== null && price > maxB) {
          const allowed = mode === 'flex' ? maxB * (1 + (Number(request.budget_flex_pct) || 0) / 100) : maxB;
          if (price > allowed) continue;
          near = true;
          reasons.push(`يتجاوز الميزانية ضمن نسبة المرونة (${request.budget_flex_pct}%)`);
        } else {
          reasons.push('ضمن الميزانية');
        }
      }
    }

    // Specs mapped to fields that exist in the properties database
    const gs = parseJsonSafe(prop.general_specs, {});
    if (Array.isArray(specs.site_natures) && specs.site_natures.length > 0) {
      apply('طبيعة الموقع', prop.site_nature ? (specs.site_natures.includes(prop.site_nature) ? 'ok' : 'fail') : 'unknown');
    }
    apply('عرض الواجهة', rangeCheck(numOrNull(prop.frontage), specs.frontage_min, specs.frontage_max));
    if (Array.isArray(specs.floors_options) && specs.floors_options.length > 0) {
      apply('عدد الأدوار', gs.floors ? (specs.floors_options.includes(gs.floors) ? 'ok' : 'fail') : 'unknown');
    }
    apply('عدد الأدوار', rangeCheck(numOrNull(gs.floors), specs.floors_count_min, specs.floors_count_max));
    if (specs.condition) {
      apply('الحالة', gs.building_condition ? (gs.building_condition === specs.condition ? 'ok' : 'fail') : 'unknown');
    }
    apply('السرداب', triCheck(specs.basement, typeof gs.has_basement === 'boolean' ? gs.has_basement : null));
    apply('المصعد', triCheck(specs.elevator, typeof gs.elevator === 'boolean' ? gs.elevator : null));
    apply('عمر البناء', rangeCheck(numOrNull(gs.building_age), specs.building_age_min, specs.building_age_max));
    if (Array.isArray(specs.chalet_rows) && specs.chalet_rows.length > 0) {
      apply('صف الشالية', prop.chalet_row ? (specs.chalet_rows.includes(prop.chalet_row) ? 'ok' : 'fail') : 'unknown');
    }
    if (Array.isArray(specs.complex_types) && specs.complex_types.length > 0) {
      const wanted = specs.complex_types.map((t) => COMPLEX_TYPE_MAP[t] || t);
      apply('نوع المجمع', prop.complex_type ? (wanted.includes(prop.complex_type) ? 'ok' : 'fail') : 'unknown');
    }
    apply('مواقف خاصة', triCheck(specs.private_parking, Number(prop.has_private_parking) === 1 ? true : null));
    const parkingCount = numOrNull(prop.private_parking_count) ?? numOrNull(gs.parking);
    apply('عدد المواقف', rangeCheck(parkingCount, specs.parking_min, null));
    apply('رقم الدور', rangeCheck(numOrNull(prop.floor_number), specs.floor_number_min, specs.floor_number_max));
    apply('غرف النوم', rangeCheck(numOrNull(gs.rooms), specs.bedrooms_min, specs.bedrooms_max));
    apply('الحمامات', rangeCheck(numOrNull(gs.bathrooms), specs.bathrooms_min, specs.bathrooms_max));
    if (specs.occupancy && specs.occupancy !== 'any') {
      const st = prop.rental_status === 'مؤجر' ? 'rented' : prop.rental_status === 'غير مؤجر' ? 'vacant' : null;
      apply('حالة الإشغال', st ? (st === specs.occupancy ? 'ok' : 'fail') : 'unknown');
    }
    if (request.operation_type === 'buy' || request.operation_type === 'sale') {
      const positive = (v) => (numOrNull(v) && numOrNull(v) > 0 ? numOrNull(v) : null);
      apply('الدخل الفعلي', rangeCheck(positive(prop.monthly_income), specs.income_actual_min, specs.income_actual_max));
      apply('الدخل المتوقع', rangeCheck(positive(prop.expected_monthly_income), specs.income_expected_min, specs.income_expected_max));
      apply('العائد الفعلي', rangeCheck(positive(prop.roi_percent), specs.roi_actual_min, specs.roi_actual_max));
      apply('العائد المتوقع', rangeCheck(positive(prop.expected_roi_percent), specs.roi_expected_min, specs.roi_expected_max));
    }
    // Requested specs with no corresponding property field: never a confirmed match
    const unmapped = {
      separate_apartments: 'شقق منفصلة', shops_present: 'محلات تجارية', maid_room: 'غرفة خادمة', balcony: 'بلكونة',
      independent_entrance: 'مدخل مستقل', parking: 'مواقف السيارات', private_bathroom: 'حمام خاص', storage: 'مخزن',
      pantry: 'مطبخ تحضيري', furnished: 'التأثيث',
    };
    for (const [key, label] of Object.entries(unmapped)) {
      if (specs[key] && specs[key] !== 'any') unconfirmed.push(label);
    }
    for (const [key, label] of [['units', 'عدد الوحدات'], ['shops', 'عدد المحلات'], ['offices', 'عدد المكاتب'], ['rooms', 'عدد الغرف']]) {
      if (numOrNull(specs[`${key}_min`]) !== null || numOrNull(specs[`${key}_max`]) !== null) unconfirmed.push(label);
    }
    if (String(specs.activity || '').trim()) unconfirmed.push('النشاط المطلوب');
    if (failed) continue;

    const matchType = near || unconfirmed.length > 0 ? 'near' : 'exact';
    results.push({
      ...prop,
      match_type: matchType,
      match_reasons: reasons,
      unconfirmed_fields: [...new Set(unconfirmed)],
    });
  }

  return results.sort((a, b) => (a.match_type === b.match_type ? 0 : a.match_type === 'exact' ? -1 : 1));
}

/**
 * Computes Property Engagement Pulse:
 * - 'hot' (green): recent (<=14d) OR interested/viewing in last 14d
 * - 'medium' (yellow): limited activity or sent without final response in 15-30d
 * - 'stagnant' (red): >30d without interested or viewings (includes rejection reasons)
 */
export function computePropertyPulse(property) {
  const createdMs = property.created_at ? new Date(String(property.created_at).replace(' ', 'T') + 'Z').getTime() : Date.now();
  const ageDays = Math.max(0, Math.floor((Date.now() - createdMs) / 86400000));

  const offerItems = db.prepare(`
    SELECT soi.response_status, soi.rejection_reasons, soi.responded_at, so.created_at AS sent_at
    FROM shared_offer_items soi
    JOIN shared_offers so ON so.id = soi.offer_id
    WHERE soi.property_id = ?
  `).all(property.id);

  const recentAppt = db.prepare(`
    SELECT COUNT(*) AS cnt FROM appointments
    WHERE property_id = ? AND julianday('now') - julianday(created_at) <= 14
  `).get(property.id)?.cnt || 0;

  const recentInterested = offerItems.filter((it) => {
    if (it.response_status !== 'interested') return false;
    const d = it.responded_at ? new Date(String(it.responded_at).replace(' ', 'T') + 'Z').getTime() : 0;
    return (Date.now() - d) / 86400000 <= 14;
  }).length;

  const totalInterested = offerItems.filter((it) => it.response_status === 'interested').length;
  const rejectionReasonsSet = new Set();
  for (const it of offerItems) {
    if (it.response_status === 'not_interested') {
      try {
        JSON.parse(it.rejection_reasons || '[]').forEach((r) => { if (r) rejectionReasonsSet.add(r); });
      } catch {
        // ignore
      }
    }
  }

  if (recentInterested > 0 || recentAppt > 0 || ageDays <= 14) {
    return {
      status: 'hot',
      label: 'نشط / ساخن',
      age_days: ageDays,
      interested_count: totalInterested,
      sent_count: offerItems.length,
      rejection_reasons: Array.from(rejectionReasonsSet),
    };
  }

  if (ageDays <= 30 || (offerItems.length > 0 && ageDays <= 30)) {
    return {
      status: 'medium',
      label: 'متوسط التفاعل',
      age_days: ageDays,
      interested_count: totalInterested,
      sent_count: offerItems.length,
      rejection_reasons: Array.from(rejectionReasonsSet),
    };
  }

  return {
    status: 'stagnant',
    label: 'راكد - يحتاج مراجعة السعر',
    age_days: ageDays,
    interested_count: totalInterested,
    sent_count: offerItems.length,
    rejection_reasons: Array.from(rejectionReasonsSet),
  };
}
