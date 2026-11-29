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
