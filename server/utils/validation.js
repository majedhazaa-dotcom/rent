import { db } from '../db/database.js';
import { FOLLOW_UP_STATUSES } from '../../shared/constants.js';
import {
  isWholeKwdAmount,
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

  return { errors, fieldErrors };
}

export function validatePropertyPayload(body, isDraft = false, options = {}) {
  return validatePropertyPayloadWithDetails(body, isDraft, options).errors;
}

/**
 * Detects duplicate properties matching (Governorate + Area + Block + Plot Number).
 */
export function findDuplicateProperties({ governorate, area, block, plot_number, excludeId = null }) {
  const cleanGov = String(governorate || '').trim();
  const cleanArea = String(area || '').trim();
  const cleanBlock = String(block || '').trim();
  const cleanPlot = String(plot_number || '').trim();

  if (!cleanGov || !cleanArea || !cleanBlock || !cleanPlot) {
    return [];
  }

  const sql = `
    SELECT id, property_code, is_draft, operation_type, property_type, governorate, area, block, plot_number, asking_price, followup_status
    FROM properties
    WHERE TRIM(governorate) = ?
      AND TRIM(area) = ?
      AND TRIM(block) = ?
      AND TRIM(plot_number) = ?
      ${excludeId ? 'AND id != ?' : ''}
  `;

  const params = excludeId
    ? [cleanGov, cleanArea, cleanBlock, cleanPlot, Number(excludeId)]
    : [cleanGov, cleanArea, cleanBlock, cleanPlot];

  return db.prepare(sql).all(...params);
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
