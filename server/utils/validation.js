import { db } from '../db/database.js';
import { FOLLOW_UP_STATUSES } from '../../shared/constants.js';
import {
  isWholeKwdAmount,
  normalizePhone,
  normalizeKuwaitPhone,
  validatePropertyFields,
  validateClientFields,
  validateClientRequestFields,
} from '../../shared/validationRules.js';

const VALID_STATUSES = new Set(FOLLOW_UP_STATUSES.map((s) => s.value));

export function validatePropertyPayloadWithDetails(body = {}, isDraft = false, options = {}) {
  let linkedOwner = options.linkedOwner || null;
  if (!linkedOwner && body.owner_client_id) {
    linkedOwner = db.prepare('SELECT id, full_name, phone, address FROM clients WHERE id = ?').get(Number(body.owner_client_id)) || null;
  }

  const { errors, fieldErrors } = validatePropertyFields(body, {
    isDraft,
    skipOwnerValidation: Boolean(options.skipOwnerValidation),
    linkedOwner,
  });

  if (body.followup_status && !VALID_STATUSES.has(body.followup_status)) {
    fieldErrors.followup_status = 'حالة المتابعة غير صالحة';
    errors.push(fieldErrors.followup_status);
  }

  if (!isDraft) {
    // 1. Exclusive Villa Staff verification (our_staff)
    const cleanAgentPhone = normalizeKuwaitPhone(body.assigned_agent_phone || '');
    const activeStaff = db.prepare('SELECT id, full_name, phone FROM our_staff WHERE is_active = 1').all();
    const matchedStaffById = body.assigned_agent_id
      ? activeStaff.find((s) => Number(s.id) === Number(body.assigned_agent_id))
        || (options.existingAssignedAgentId && Number(options.existingAssignedAgentId) === Number(body.assigned_agent_id)
          ? db.prepare('SELECT id, full_name, phone FROM our_staff WHERE id = ?').get(Number(body.assigned_agent_id))
          : null)
      : null;

    if (!matchedStaffById) {
      if (!fieldErrors.assigned_agent_id) {
        fieldErrors.assigned_agent_id = 'يرجى اختيار الموظف المسؤول من قائمة موظفي شركة فيلا';
        errors.push(fieldErrors.assigned_agent_id);
      }
    } else if (cleanAgentPhone.length === 8) {
      const staffPhone = normalizeKuwaitPhone(matchedStaffById.phone || '');
      const phoneExistsInStaff = activeStaff.some((s) => normalizeKuwaitPhone(s.phone || '') === cleanAgentPhone)
        || (staffPhone && staffPhone === cleanAgentPhone);
      if (!phoneExistsInStaff || (staffPhone && staffPhone !== cleanAgentPhone)) {
        fieldErrors.assigned_agent_phone = 'رقم الهاتف غير مسجل ضمن موظفي شركة فيلا';
        errors.push(fieldErrors.assigned_agent_phone);
      }
    }

    // 2. Exclusive Cooperating Office verification
    const src = body.source_type || 'direct_office';
    if (src === 'cooperating_office') {
      const cleanCoopPhone = normalizeKuwaitPhone(body.coop_broker_phone || '');
      const office = body.cooperating_office_id
        ? db.prepare('SELECT id, staff_members FROM cooperating_offices WHERE id = ? AND COALESCE(is_active, 1) = 1').get(Number(body.cooperating_office_id))
        : null;
      const members = office ? (() => { try { return JSON.parse(office.staff_members || '[]'); } catch { return []; } })() : [];
      const cleanName = String(body.coop_broker_name || '').trim();
      const matchedMember = members.find((m) => String(m?.name || '').trim() === cleanName);
      if (!office || !matchedMember || normalizeKuwaitPhone(matchedMember.phone || '') !== cleanCoopPhone) {
        fieldErrors.coop_broker_phone = 'رقم الهاتف غير مسجل ضمن المكتب العقاري المتعاون المحدد';
        errors.push(fieldErrors.coop_broker_phone);
      }
    }

    // 3. Exclusive External Broker verification
    if (src === 'external_broker') {
      const cleanExtPhone = normalizeKuwaitPhone(body.external_broker_phone || '');
      const broker = body.external_broker_id
        ? db.prepare('SELECT id, full_name, phone FROM external_brokers WHERE id = ? AND is_active = 1').get(Number(body.external_broker_id))
        : null;
      if (!broker || normalizeKuwaitPhone(broker.phone || '') !== cleanExtPhone) {
        fieldErrors.external_broker_phone = 'رقم الهاتف غير مسجل ضمن قائمة المسوقين الخارجيين';
        errors.push(fieldErrors.external_broker_phone);
      }
    }
  }

  return { errors, fieldErrors };
}

export function validatePropertyPayload(body, isDraft = false, options = {}) {
  return validatePropertyPayloadWithDetails(body, isDraft, options).errors;
}

/**
 * Detects duplicate properties matching PACI Number OR (Area + Plot Number [+ Block]).
 */
export function findDuplicateProperties({ governorate, area, block, plot_number, paci_number, unit_number, property_type, excludeId = null }) {
  const cleanArea = String(area || '').trim();
  const cleanBlock = String(block || '').trim();
  const cleanPlot = String(plot_number || '').trim();
  const cleanUnit = String(unit_number || '').trim();
  const cleanPaci = normalizePhone(paci_number || '');

  const hasLocationKey = Boolean(cleanArea && cleanPlot);
  const hasPaciKey = /^\d{8}$/.test(cleanPaci);

  if (!hasLocationKey && !hasPaciKey) {
    return [];
  }

  const orConditions = [];
  const params = [];

  if (hasPaciKey) {
    orConditions.push(`(TRIM(p.paci_number) = ? AND TRIM(p.paci_number) != '')`);
    params.push(cleanPaci);
  }

  if (hasLocationKey) {
    const isUnitType = ['ownership_apartment', 'shop', 'office'].includes(property_type);
    if (isUnitType && cleanUnit) {
      orConditions.push(
        `(TRIM(p.area) = ? AND TRIM(p.plot_number) = ? AND (? = '' OR TRIM(p.block) = '' OR TRIM(p.block) = ?) AND TRIM(COALESCE(p.unit_number, '')) = ?)`
      );
      params.push(cleanArea, cleanPlot, cleanBlock, cleanBlock, cleanUnit);
    } else {
      orConditions.push(
        `(TRIM(p.area) = ? AND TRIM(p.plot_number) = ? AND (? = '' OR TRIM(p.block) = '' OR TRIM(p.block) = ?))`
      );
      params.push(cleanArea, cleanPlot, cleanBlock, cleanBlock);
    }
  }

  const sql = `
    SELECT p.id, p.property_code, p.is_draft, p.operation_type, p.property_type,
      p.governorate, p.area, p.block, p.plot_number, p.unit_number, p.paci_number,
      p.asking_price, p.followup_status, p.source_type,
      p.created_by, u.full_name AS created_by_name, p.created_at
    FROM properties p
    LEFT JOIN users u ON u.id = p.created_by
    WHERE (${orConditions.join(' OR ')})
      ${excludeId ? 'AND p.id != ?' : ''}
    ORDER BY p.is_draft ASC, p.id DESC
  `;

  if (excludeId) params.push(Number(excludeId));

  const rows = db.prepare(sql).all(...params);
  return rows.map((r) => {
    const matchReasons = [];
    if (hasPaciKey && String(r.paci_number || '').trim() === cleanPaci) {
      matchReasons.push('تطابق الرقم الآلي للقسيمة (PACI)');
    }
    if (hasLocationKey && String(r.area || '').trim() === cleanArea && String(r.plot_number || '').trim() === cleanPlot) {
      matchReasons.push('تطابق المنطقة ورقم القسيمة');
    }
    return {
      ...r,
      match_reasons: matchReasons,
    };
  });
}

/**
 * Advisory check: detects active properties sharing the same 8-digit owner/party phone
 * in the same area or property type.
 */
export function findPhoneMatchedProperties({ phone, area = '', property_type = '', excludeId = null }) {
  const cleanPhone = normalizePhone(phone || '');
  if (!/^\d{8}$/.test(cleanPhone)) return [];

  const cleanArea = String(area || '').trim();
  const cleanType = String(property_type || '').trim();

  const rows = db.prepare(`
    SELECT p.id, p.property_code, p.operation_type, p.property_type,
      p.governorate, p.area, p.followup_status, p.source_type,
      p.created_by, u.full_name AS created_by_name, p.created_at,
      c.phone AS owner_client_phone, p.owner_phone_override, co.phones AS coop_phones
    FROM properties p
    LEFT JOIN users u ON u.id = p.created_by
    LEFT JOIN clients c ON c.id = p.owner_client_id
    LEFT JOIN cooperating_offices co ON co.id = p.cooperating_office_id
    WHERE p.is_draft = 0
      ${excludeId ? 'AND p.id != ?' : ''}
    ORDER BY p.id DESC
  `).all(...(excludeId ? [Number(excludeId)] : []));

  return rows
    .filter((r) => {
      const directMatch = normalizePhone(r.owner_phone_override || '') === cleanPhone;
      const clientMatch = normalizePhone(r.owner_client_phone || '') === cleanPhone;
      let coopMatch = false;
      try {
        const list = JSON.parse(r.coop_phones || '[]');
        coopMatch = Array.isArray(list) && list.some((p) => normalizePhone(p) === cleanPhone);
      } catch {
        coopMatch = false;
      }
      if (!directMatch && !clientMatch && !coopMatch) return false;
      if (cleanArea && String(r.area || '').trim() === cleanArea) return true;
      if (cleanType && String(r.property_type || '').trim() === cleanType) return true;
      return !cleanArea && !cleanType;
    })
    .map((r) => ({
      id: r.id,
      property_code: r.property_code,
      operation_type: r.operation_type,
      property_type: r.property_type,
      governorate: r.governorate,
      area: r.area,
      followup_status: r.followup_status,
      source_type: r.source_type,
      created_by_name: r.created_by_name,
      created_at: r.created_at,
    }));
}

/**
 * Detects "burned / over-circulated" properties offered by 3+ distinct external brokers
 * or with conflicting asking prices across external brokers.
 */
export function findOverCirculatedProperty({ area = '', block = '', plot_number = '', paci_number = '', excludeId = null }) {
  const cleanArea = String(area || '').trim();
  const cleanBlock = String(block || '').trim();
  const cleanPlot = String(plot_number || '').trim();
  const cleanPaci = normalizePhone(paci_number || '');

  const hasLocationKey = Boolean(cleanArea && cleanPlot);
  const hasPaciKey = /^\d{8}$/.test(cleanPaci);
  if (!hasLocationKey && !hasPaciKey) return null;

  const orConditions = [];
  const params = [];
  if (hasPaciKey) {
    orConditions.push(`(TRIM(p.paci_number) = ? AND TRIM(p.paci_number) != '')`);
    params.push(cleanPaci);
  }
  if (hasLocationKey) {
    orConditions.push(
      `(TRIM(p.area) = ? AND TRIM(p.plot_number) = ? AND (? = '' OR TRIM(p.block) = '' OR TRIM(p.block) = ?))`
    );
    params.push(cleanArea, cleanPlot, cleanBlock, cleanBlock);
  }

  const rows = db.prepare(`
    SELECT p.id, p.property_code, p.asking_price, p.source_type, p.cooperating_office_id,
      co.office_name, co.phones
    FROM properties p
    LEFT JOIN cooperating_offices co ON co.id = p.cooperating_office_id
    WHERE COALESCE(p.is_deleted, 0) = 0
      AND p.source_type = 'cooperating_office'
      AND (${orConditions.join(' OR ')})
      ${excludeId ? 'AND p.id != ?' : ''}
  `).all(...params, ...(excludeId ? [Number(excludeId)] : []));

  if (rows.length === 0) return null;

  const brokerKeys = new Set();
  const brokers = [];
  const prices = [];

  for (const r of rows) {
    const bKey = r.cooperating_office_id ? `office_${r.cooperating_office_id}` : `prop_${r.id}`;
    if (!brokerKeys.has(bKey)) {
      brokerKeys.add(bKey);
      brokers.push({
        id: r.cooperating_office_id,
        name: r.office_name || 'وسيط خارجي',
        asking_price: r.asking_price,
        property_code: r.property_code,
      });
    }
    if (r.asking_price && Number(r.asking_price) > 0) {
      prices.push(Number(r.asking_price));
    }
  }

  const minPrice = prices.length ? Math.min(...prices) : null;
  const maxPrice = prices.length ? Math.max(...prices) : null;
  const hasPriceConflict = Boolean(minPrice && maxPrice && minPrice !== maxPrice);

  if (brokerKeys.size >= 3 || (brokerKeys.size >= 2 && hasPriceConflict)) {
    return {
      is_over_circulated: true,
      brokers_count: brokerKeys.size,
      min_price: minPrice,
      max_price: maxPrice,
      has_price_conflict: hasPriceConflict,
      brokers,
    };
  }
  return null;
}

export function validateClientPayloadWithDetails(body = {}) {
  return validateClientFields(body);
}

export function validateClientPayload(body) {
  return validateClientPayloadWithDetails(body).errors;
}

export function validateClientRequestPayloadWithDetails(body = {}) {
  let client = null;
  if (body.client_id && !(body.client_name !== undefined || body.client_phone !== undefined)) {
    client = db.prepare('SELECT id, full_name, phone, address FROM clients WHERE id = ?').get(Number(body.client_id)) || null;
    if (!client) {
      return {
        errors: ['العميل المحدد غير موجود في قاعدة البيانات'],
        fieldErrors: { client_id: 'العميل المحدد غير موجود في قاعدة البيانات' },
      };
    }
  }
  return validateClientRequestFields(body, client);
}

export function validateClientRequestPayload(body) {
  return validateClientRequestPayloadWithDetails(body).errors;
}

export function validateDealPayload(body) {
  const errors = [];
  if (!body.property_id) errors.push('يرجى اختيار العقار');
  if (!body.client_id) errors.push('يرجى اختيار العميل');
  if (!body.deal_value || Number(body.deal_value) <= 0 || !isWholeKwdAmount(body.deal_value)) {
    errors.push('قيمة الصفقة يجب أن تكون رقماً صحيحاً بالدينار الكويتي أكبر من صفر بدون أفلاس');
  }
  if (body.commission_rate === undefined || Number(body.commission_rate) < 0) errors.push('نسبة العمولة غير صالحة');
  return errors;
}
