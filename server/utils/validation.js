import { db } from '../db/database.js';
import {
  OPERATION_TYPES,
  PROPERTY_TYPE_MAP,
  FOLLOW_UP_STATUSES,
  KUWAIT_LOCATIONS,
} from '../../shared/constants.js';
import {
  isValidKuwaitPhone,
  isValidName,
  isWholeKwdAmount,
} from '../../shared/validationRules.js';

const VALID_OPS = new Set(OPERATION_TYPES.map((o) => o.value));
const VALID_STATUSES = new Set(FOLLOW_UP_STATUSES.map((s) => s.value));

export function validatePropertyPayload(body, isDraft = false) {
  const errors = [];

  if (!body.operation_type || !VALID_OPS.has(body.operation_type)) {
    errors.push('نوع العملية غير صالح (بيع، شراء، إيجار، بدل)');
  }
  if (!body.property_type || !PROPERTY_TYPE_MAP[body.property_type]) {
    errors.push('نوع العقار غير صالح');
  }
  if (!body.governorate || !KUWAIT_LOCATIONS[body.governorate]) {
    errors.push('يرجى اختيار المحافظة الكويتية');
  }
  if (!body.area || !String(body.area).trim()) {
    errors.push('يرجى اختيار أو إدخال المنطقة');
  }

  if (!isDraft) {
    if (!body.block || !String(body.block).trim()) {
      errors.push('يرجى إدخال رقم القطعة للاعتماد النهائي');
    }
    if (body.area_sqm !== undefined && body.area_sqm !== null && body.area_sqm !== '' && Number(body.area_sqm) <= 0) {
      errors.push('المساحة بالمتر المربع يجب أن تكون أكبر من صفر');
    }
  }
  if (body.asking_price !== undefined && body.asking_price !== null && body.asking_price !== '') {
    if (!isWholeKwdAmount(body.asking_price)) {
      errors.push('السعر المطلوب يجب أن يكون بالدينار الكويتي الصحيح بدون أفلاس');
    }
  }
  if (body.current_offer_price !== undefined && body.current_offer_price !== null && body.current_offer_price !== '') {
    if (!isWholeKwdAmount(body.current_offer_price)) {
      errors.push('السوم الحالي يجب أن يكون بالدينار الكويتي الصحيح بدون أفلاس');
    }
  }
  if (body.owner_name_override && !isValidName(body.owner_name_override)) {
    errors.push('اسم المالك يجب ألا يقل عن حرفين');
  }
  if (body.owner_phone_override && !isValidKuwaitPhone(body.owner_phone_override)) {
    errors.push('رقم هاتف المالك يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }
  if (body.paci_number && !isValidKuwaitPhone(body.paci_number)) {
    errors.push('الرقم الآلي يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }
  if (body.coop_broker_name && !isValidName(body.coop_broker_name)) {
    errors.push('اسم المكتب/الوسيط المتعاون يجب ألا يقل عن حرفين');
  }
  if (body.coop_broker_phone && !isValidKuwaitPhone(body.coop_broker_phone)) {
    errors.push('رقم هاتف المكتب/الوسيط المتعاون يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }

  if (body.followup_status && !VALID_STATUSES.has(body.followup_status)) {
    errors.push('حالة المتابعة غير صالحة');
  }

  return errors;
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

export function validateClientPayload(body) {
  const errors = [];
  if (!isValidName(body.full_name)) {
    errors.push('اسم العميل مطلوب ويجب ألا يقل عن حرفين');
  }
  if (!isValidKuwaitPhone(body.phone)) {
    errors.push('رقم هاتف العميل يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }
  if (body.secondary_phone && !isValidKuwaitPhone(body.secondary_phone)) {
    errors.push('رقم الهاتف الإضافي يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }
  if (!isWholeKwdAmount(body.budget_min) || !isWholeKwdAmount(body.budget_max)) {
    errors.push('الميزانية يجب أن تكون بالدينار الكويتي الصحيح بدون أفلاس');
  }
  if (body.budget_min && body.budget_max && Number(body.budget_min) > Number(body.budget_max)) {
    errors.push('الحد الأدنى للميزانية لا يمكن أن يتجاوز الحد الأقصى');
  }
  return errors;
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
