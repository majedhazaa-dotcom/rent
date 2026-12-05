import { isValidPhone, isValidFullName, KUWAIT_PHONE_ERROR_MSG } from './validationRules.js';
import { KUWAIT_LOCATIONS } from './constants.js';

// طلبات عملاء المكتب — shared rules (frontend + backend)

export const REQUEST_STATUSES = [
  { value: 'active', label: 'نشط' },
  { value: 'negotiating', label: 'قيد التفاوض' },
  { value: 'paused', label: 'متوقف مؤقتاً' },
  { value: 'fulfilled', label: 'تم تنفيذ الطلب' },
  { value: 'cancelled', label: 'ملغى' },
];

// Legacy values kept readable (no data replaced)
export const LEGACY_REQUEST_STATUS_LABELS = { matched: 'قيد التفاوض', closed: 'تم تنفيذ الطلب' };

export const APPROVAL_STATUSES = [
  { value: 'approved', label: 'معتمد' },
  { value: 'pending', label: 'بانتظار الاعتماد' },
  { value: 'rejected', label: 'مرفوض' },
  { value: 'needs_info', label: 'مطلوب استكمال البيانات' },
];

export const REQUEST_SOURCE_TYPES = [
  { value: 'direct_office', label: 'مباشر لمكتب فيلا' },
  { value: 'cooperating_office', label: 'مكتب متعاون' },
  { value: 'external_broker', label: 'مسوق خارجي' },
];

export const REQUEST_OPERATIONS = [
  { value: 'buy', label: 'شراء' },
  { value: 'rent', label: 'استئجار' },
];

export const BUDGET_MODES = [
  { value: 'strict', label: 'عدم تجاوز الميزانية' },
  { value: 'flex', label: 'السماح بالتجاوز بنسبة' },
  { value: 'open', label: 'ميزانية مفتوحة' },
];

export const INACTIVE_FOR_MATCHING = ['paused', 'fulfilled', 'cancelled', 'closed'];

export function requestStatusLabel(status) {
  return REQUEST_STATUSES.find((s) => s.value === status)?.label || LEGACY_REQUEST_STATUS_LABELS[status] || status || '';
}

export function approvalStatusLabel(status) {
  return APPROVAL_STATUSES.find((s) => s.value === status)?.label || status || '';
}

/** Numeric spec range pairs stored in specs_json as `${key}_min` / `${key}_max`. */
export const SPEC_RANGE_KEYS = [
  'building_age', 'floors_count', 'units', 'shops', 'offices', 'floor_number',
  'bedrooms', 'bathrooms', 'rooms', 'frontage', 'income_actual', 'income_expected',
  'roi_actual', 'roi_expected',
];

const RANGE_LABELS = {
  area: 'المساحة',
  budget: 'الميزانية',
  building_age: 'عمر البناء',
  floors_count: 'عدد الأدوار',
  units: 'عدد الوحدات',
  shops: 'عدد المحلات',
  offices: 'عدد المكاتب',
  floor_number: 'رقم الدور',
  bedrooms: 'عدد غرف النوم',
  bathrooms: 'عدد الحمامات',
  rooms: 'عدد الغرف',
  frontage: 'عرض الواجهة',
  income_actual: 'الدخل الشهري الفعلي',
  income_expected: 'الدخل الشهري المتوقع',
  roi_actual: 'العائد السنوي الفعلي',
  roi_expected: 'العائد السنوي المتوقع',
};

function toNum(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

const ALL_AREAS = new Set(Object.values(KUWAIT_LOCATIONS).flat());

/**
 * @returns {{ errors: string[], fieldErrors: Record<string, string> }}
 */
export function validateClientRequestV2(body = {}, options = {}) {
  const { isDraft = Boolean(body.is_draft) } = options;
  const fieldErrors = {};
  const source = body.source_type || 'direct_office';
  const clientName = String(body.client_name ?? '').trim();
  const clientPhone = String(body.client_phone ?? '').trim();
  const hasLinkedClient = Boolean(body.client_id);

  // Phone format always enforced when provided (Kuwaiti rules)
  if (clientPhone && !isValidPhone(clientPhone)) {
    fieldErrors.client_phone = KUWAIT_PHONE_ERROR_MSG;
  }
  if (body.coop_person_phone && !isValidPhone(String(body.coop_person_phone).trim())) {
    fieldErrors.coop_person_phone = KUWAIT_PHONE_ERROR_MSG;
  }

  if (!['direct_office', 'cooperating_office', 'external_broker'].includes(source)) {
    fieldErrors.source_type = 'يرجى تحديد مصدر الطلب';
  }
  if (body.operation_type && !['buy', 'rent'].includes(body.operation_type)) {
    fieldErrors.operation_type = 'نوع الطلب يجب أن يكون شراء أو استئجار';
  }

  if (!isDraft) {
    if (source === 'direct_office' && !hasLinkedClient) {
      if (!isValidFullName(clientName)) {
        fieldErrors.client_name = 'اسم العميل إجباري للطلب المباشر (الاسم ثنائي على الأقل)';
      }
      if (!clientPhone) {
        fieldErrors.client_phone = 'رقم هاتف العميل إجباري للطلب المباشر';
      }
    }
    if (!body.assigned_staff_id) {
      fieldErrors.assigned_staff_id = 'يرجى تحديد موظف فيلا المسؤول عن الطلب';
    }
    if (source === 'cooperating_office' && !body.cooperating_office_id) {
      fieldErrors.cooperating_office_id = 'يرجى اختيار المكتب المتعاون من القائمة المسجلة';
    }
    if (source === 'external_broker' && !body.external_broker_id) {
      fieldErrors.external_broker_id = 'يرجى اختيار المسوق الخارجي من القائمة المسجلة';
    }
    if (!body.operation_type) {
      fieldErrors.operation_type = 'يرجى تحديد نوع الطلب (شراء أو استئجار)';
    }
    if (!body.property_type) {
      fieldErrors.property_type = 'يرجى اختيار نوع العقار';
    }
    const areas = Array.isArray(body.preferred_areas) ? body.preferred_areas : [];
    if (!body.all_kuwait && areas.length === 0) {
      fieldErrors.preferred_areas = 'يرجى اختيار منطقة واحدة على الأقل أو جميع مناطق الكويت';
    }
  }

  const areas = Array.isArray(body.preferred_areas) ? body.preferred_areas : [];
  const customAreas = areas.filter((a) => !ALL_AREAS.has(a));
  if (customAreas.some((a) => !String(a).trim())) {
    fieldErrors.preferred_areas = 'اسم المنطقة غير صالح';
  }

  // Ranges: min must not exceed max
  const checkRange = (key, minV, maxV) => {
    const a = toNum(minV);
    const b = toNum(maxV);
    if (Number.isNaN(a) || Number.isNaN(b) || (a !== null && a < 0) || (b !== null && b < 0)) {
      fieldErrors[`${key}_range`] = `قيمة ${RANGE_LABELS[key] || key} غير صالحة`;
      return;
    }
    if (a !== null && b !== null && a > b) {
      fieldErrors[`${key}_range`] = `الحد الأدنى لـ ${RANGE_LABELS[key] || key} لا يمكن أن يتجاوز الحد الأعلى`;
    }
  };
  checkRange('area', body.min_area_sqm, body.max_area_sqm);
  if (body.budget_mode !== 'open') checkRange('budget', body.budget_min, body.budget_max);
  const specs = body.specs && typeof body.specs === 'object' ? body.specs : {};
  for (const key of SPEC_RANGE_KEYS) {
    checkRange(key, specs[`${key}_min`], specs[`${key}_max`]);
  }

  if (body.budget_mode === 'flex') {
    const pct = toNum(body.budget_flex_pct);
    if (pct === null || Number.isNaN(pct) || pct <= 0 || pct > 100) {
      fieldErrors.budget_flex_pct = 'يرجى تحديد نسبة مرونة الميزانية بين 1% و 100%';
    }
  }
  if (body.status && !['active', 'negotiating', 'paused', 'fulfilled', 'cancelled'].includes(body.status)) {
    fieldErrors.status = 'حالة الطلب غير صالحة';
  }

  return { errors: Object.values(fieldErrors), fieldErrors };
}
