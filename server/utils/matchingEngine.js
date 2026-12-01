import { db } from '../db/database.js';

export function findMatchesForRequest(request) {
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
 */
export function findClientsMatchingPriceDrop(property, oldPrice, newPrice) {
  if (!property || !newPrice || Number(newPrice) >= Number(oldPrice)) return [];
  const targetReqOps = property.operation_type === 'sale' ? ['sale', 'buy'] : [property.operation_type];

  const requests = db.prepare(`
    SELECT cr.*, c.full_name AS client_name, c.phone AS client_phone
    FROM client_requests cr
    JOIN clients c ON c.id = cr.client_id
    WHERE cr.status = 'active'
      AND COALESCE(cr.is_deleted, 0) = 0
      AND COALESCE(c.is_deleted, 0) = 0
      AND cr.property_type = ?
      AND cr.operation_type IN (${targetReqOps.map(() => '?').join(',')})
  `).all(property.property_type, ...targetReqOps);

  const matched = [];
  for (const req of requests) {
    const prefAreas = JSON.parse(req.preferred_areas || '[]');
    if (prefAreas.length > 0 && !prefAreas.includes(property.area)) continue;
    if (req.min_area_sqm && property.area_sqm && Number(property.area_sqm) < Number(req.min_area_sqm)) continue;

    const maxB = req.budget_max ? Number(req.budget_max) : null;
    if (maxB !== null && Number(newPrice) <= maxB * 1.05) {
      matched.push({
        request_id: req.id,
        client_id: req.client_id,
        client_name: req.client_name,
        client_phone: req.client_phone,
        budget_max: maxB,
        newly_unlocked: Number(oldPrice) > maxB && Number(newPrice) <= maxB,
      });
    }
  }
  return matched;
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
