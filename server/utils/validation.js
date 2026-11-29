import { db } from '../db/database.js';
import {
  OPERATION_TYPES,
  PROPERTY_TYPE_MAP,
  FOLLOW_UP_STATUSES,
  KUWAIT_LOCATIONS,
} from '../../shared/constants.js';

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
    if (body.asking_price !== undefined && body.asking_price !== null && body.asking_price !== '' && Number(body.asking_price) < 0) {
      errors.push('السعر المطلوب لا يمكن أن يكون سالباً');
    }
  }

  if (body.followup_status && !VALID_STATUSES.has(body.followup_status)) {
    errors.push('حالة المتابعة غير صالحة');
  }

  if (body.source_type === 'cooperating_office' && !isDraft && !body.cooperating_office_id) {
    errors.push('يرجى اختيار المكتب المتعاون عند تحديد مصدر العرض عبر مكتب متعاون');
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
  if (!body.full_name || !String(body.full_name).trim()) {
    errors.push('اسم العميل مطلوب');
  }
  if (!body.phone || !String(body.phone).trim()) {
    errors.push('رقم هاتف العميل مطلوب');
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
  if (!body.deal_value || Number(body.deal_value) <= 0) errors.push('قيمة الصفقة يجب أن تكون أكبر من صفر');
  if (body.commission_rate === undefined || Number(body.commission_rate) < 0) errors.push('نسبة العمولة غير صالحة');
  return errors;
}
