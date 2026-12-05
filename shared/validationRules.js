import {
  OPERATION_TYPES,
  PROPERTY_TYPE_MAP,
  KUWAIT_LOCATIONS,
  SITE_NATURES,
} from './constants.js';

// Shared Dual-Layer Validation Rules (Frontend + Backend)

const ARABIC_DIGITS_MAP = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

const FAKE_PHONE_PATTERNS = new Set([
  '00000000', '11111111', '22222222', '33333333', '44444444',
  '55555555', '66666666', '77777777', '88888888', '99999999',
  '12345678', '87654321', '23456789', '98765432', '01234567',
  '50000000', '60000000', '90000000', '20000000',
]);

export const KUWAIT_PHONE_REGEX = /^(?:[2569][0-9]{7}|41[0-9]{6})$/;
export const KUWAIT_MOBILE_REGEX = /^(?:[569][0-9]{7}|41[0-9]{6})$/;
export const KUWAIT_LANDLINE_REGEX = /^2[0-9]{7}$/;
export const KUWAIT_PHONE_ERROR_MSG = 'يرجى إدخال رقم هاتف كويتي صحيح مكون من 8 أرقام باللغة الإنجليزية فقط';
export const KUWAIT_MOBILE_ERROR_MSG = 'يرجى إدخال رقم موبايل كويتي صحيح (8 أرقام تبدأ بـ 5 أو 6 أو 9 أو 41)';
export const KUWAIT_LANDLINE_ERROR_MSG = 'يرجى إدخال رقم هاتف أرضي كويتي صحيح (8 أرقام تبدأ بـ 2)';

export function isValidKuwaitMobile(val) {
  const cleaned = String(val ?? '').trim();
  return cleaned.length === 8 && KUWAIT_MOBILE_REGEX.test(cleaned) && !FAKE_PHONE_PATTERNS.has(cleaned);
}

export function isValidKuwaitLandline(val) {
  const cleaned = String(val ?? '').trim();
  return cleaned.length === 8 && KUWAIT_LANDLINE_REGEX.test(cleaned) && !FAKE_PHONE_PATTERNS.has(cleaned);
}

export function toKuwaitWhatsappNumber(val) {
  const cleaned = String(val ?? '').trim();
  if (!isValidKuwaitMobile(cleaned)) return null;
  return `965${cleaned}`;
}

export function toWesternDigits(val = '') {
  return String(val).replace(/[٠-٩]/g, (d) => ARABIC_DIGITS_MAP[d] ?? d);
}

export function hasInvalidPhoneChars(val = '') {
  return /[^0-9]/.test(String(val ?? ''));
}

export function normalizeKuwaitPhone(val = '') {
  return String(val ?? '').trim();
}

export function normalizePhone(val = '') {
  return String(val ?? '').trim();
}

export function sanitizePhoneInput(val = '') {
  return String(val ?? '').replace(/[^0-9]/g, '').slice(0, 8);
}

export function sanitizeWholeAmountInput(val = '') {
  return toWesternDigits(val).replace(/\D/g, '');
}

export function formatAmountInput(val = '') {
  const digits = sanitizeWholeAmountInput(val);
  if (!digits) return '';
  return Number(digits).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function formatWholeKwd(val) {
  if (val === undefined || val === null || val === '') return '';
  const num = Math.round(Number(toWesternDigits(String(val)).replace(/,/g, '')));
  if (!Number.isFinite(num)) return '';
  return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function isValidPhone(val) {
  const cleaned = String(val ?? '').trim();
  if (cleaned.length !== 8 || !KUWAIT_PHONE_REGEX.test(cleaned)) return false;
  if (FAKE_PHONE_PATTERNS.has(cleaned)) return false;
  if (/^(\d)\1{7}$/.test(cleaned)) return false;
  return true;
}

// Backward-compatible alias
export function isValidKuwaitPhone(val) {
  return isValidPhone(val);
}

/**
 * Full name: at least 2 words, minimum 5 valid letters (Arabic or English), no digits or symbols.
 */
export function isValidFullName(val) {
  const str = String(val || '').trim().replace(/\s+/g, ' ');
  if (!str) return false;
  // Reject digits (Western or Arabic-Indic) or symbols
  if (!/^[\u0621-\u064A\u0671-\u06D3a-zA-Z\s]+$/.test(str)) return false;
  const words = str.split(' ').filter((w) => w.length > 0);
  if (words.length < 2) return false;
  const letterCount = str.replace(/\s+/g, '').length;
  return letterCount >= 5;
}

export function isValidName(val) {
  return String(val || '').trim().length >= 2;
}

/**
 * Address: clear and complete (>= 6 meaningful chars, contains letters/digits, not pure symbols/repeats).
 */
export function isValidAddress(val) {
  const str = String(val || '').trim().replace(/\s+/g, ' ');
  if (str.length < 6) return false;
  const meaningful = str.replace(/[^a-zA-Z\u0621-\u064A\u0671-\u06D30-9٠-٩]/g, '');
  if (meaningful.length < 4) return false;
  if (/^(.)\1+$/.test(meaningful)) return false;
  return true;
}

export function isWholeKwdAmount(val) {
  if (val === undefined || val === null || val === '') return true;
  const str = toWesternDigits(val).trim();
  return /^\d+$/.test(str) && Number(str) >= 0;
}

export function isValidPaciNumber(val) {
  const cleaned = toWesternDigits(val).replace(/\D/g, '');
  return /^\d{8}$/.test(cleaned);
}

const VALID_OP_SET = new Set(OPERATION_TYPES.map((o) => o.value));
const VALID_SITE_NATURE_SET = new Set(SITE_NATURES);

/**
 * Unified Property Validation (Frontend + Backend)
 * @returns {{ errors: string[], fieldErrors: Record<string, string> }}
 */
export function validatePropertyFields(body = {}, options = {}) {
  const { isDraft = false, allowCustomType = true } = options;
  const fieldErrors = {};

  if (body.operation_type && !VALID_OP_SET.has(body.operation_type)) {
    fieldErrors.operation_type = 'يرجى اختيار نوع العملية الصحيح (بيع، شراء، إيجار، بدل)';
  }
  if (!isDraft) {
    if (!body.property_type || (!allowCustomType && !PROPERTY_TYPE_MAP[body.property_type])) {
      fieldErrors.property_type = 'يرجى اختيار نوع العقار';
    }
    if (!body.governorate || !KUWAIT_LOCATIONS[body.governorate]) {
      fieldErrors.governorate = 'يرجى اختيار المحافظة الكويتية';
    }
    if (!body.area || !String(body.area).trim()) {
      fieldErrors.area = 'يرجى اختيار المنطقة';
    }
    if (!String(body.block ?? body.block_number ?? '').trim()) {
      fieldErrors.block = 'يرجى إدخال القطعة';
    }
    if (!String(body.street ?? '').trim()) {
      fieldErrors.street = 'يرجى إدخال الشارع';
    }
    if (!String(body.plot_number ?? '').trim()) {
      fieldErrors.plot_number = 'يرجى إدخال رقم العقار';
    }
    if (body.area_sqm === undefined || body.area_sqm === null || body.area_sqm === '' || Number(body.area_sqm) <= 0) {
      fieldErrors.area_sqm = 'مساحة العقار بالمتر المربع إلزامية ويجب أن تكون أكبر من صفر';
    }

    const src = body.source_type || 'direct_office';
    if (!['direct_office', 'cooperating_office', 'external_broker', 'direct_owner'].includes(src)) {
      fieldErrors.source_type = 'يرجى تحديد مصدر العقار';
    }

    // الموظف المسؤول عن العقار من شركة فيلا إلزامي لجميع العقارات دون استثناء
    const respName = String(body.assigned_agent_name || '').trim();
    const respPhone = String(body.assigned_agent_phone ?? '').trim();
    if (!respName && !body.assigned_agent_id) {
      fieldErrors.assigned_agent_id = 'يرجى اختيار الموظف المسؤول عن العقار من شركة فيلا';
    }
    if (!isValidPhone(respPhone)) {
      fieldErrors.assigned_agent_phone = KUWAIT_PHONE_ERROR_MSG;
    }

    if (src === 'cooperating_office') {
      if (!body.cooperating_office_id && !String(body.coop_broker_name || '').trim()) {
        fieldErrors.cooperating_office_id = 'يرجى اختيار المكتب العقاري المتعاون';
      }
      if (!String(body.coop_broker_name || '').trim()) {
        fieldErrors.coop_broker_name = 'يرجى اختيار الشخص التابع للمكتب العقاري';
      }
      if (!isValidPhone(body.coop_broker_phone)) {
        fieldErrors.coop_broker_phone = KUWAIT_PHONE_ERROR_MSG;
      }
    } else if (src === 'external_broker') {
      if (!body.external_broker_id && !String(body.external_broker_name || '').trim()) {
        fieldErrors.external_broker_id = 'يرجى اختيار المسوق العقاري الخارجي';
      }
      if (!isValidPhone(body.external_broker_phone)) {
        fieldErrors.external_broker_phone = KUWAIT_PHONE_ERROR_MSG;
      }
    }
  } else {
    if (body.governorate && !KUWAIT_LOCATIONS[body.governorate]) {
      fieldErrors.governorate = 'يرجى اختيار المحافظة الكويتية';
    }
  }

  if (body.asking_price !== undefined && body.asking_price !== null && body.asking_price !== '' && !isWholeKwdAmount(body.asking_price)) {
    fieldErrors.asking_price = 'السعر المطلوب يجب أن يكون بالدينار الكويتي الصحيح بدون أفلاس';
  }
  if (body.current_offer_price !== undefined && body.current_offer_price !== null && body.current_offer_price !== '' && !isWholeKwdAmount(body.current_offer_price)) {
    fieldErrors.current_offer_price = 'السوم الحالي يجب أن يكون بالدينار الكويتي الصحيح بدون أفلاس';
  }
  if (body.paci_number && !isValidPaciNumber(body.paci_number)) {
    fieldErrors.paci_number = 'الرقم الآلي يجب أن يتكون من 8 أرقام صحيحة';
  }

  const ownerPhone = String(body.owner_phone_override ?? body.owner_phone ?? '').trim();
  if (ownerPhone && !isValidPhone(ownerPhone)) {
    fieldErrors.owner_phone = KUWAIT_PHONE_ERROR_MSG;
  }
  if (body.coop_broker_phone && !isValidPhone(body.coop_broker_phone)) {
    fieldErrors.coop_broker_phone = KUWAIT_PHONE_ERROR_MSG;
  }
  if (body.external_broker_phone && !isValidPhone(body.external_broker_phone)) {
    fieldErrors.external_broker_phone = KUWAIT_PHONE_ERROR_MSG;
  }
  if (body.commission_split_preset === 'نسبة مخصصة') {
    const ourPct = Number(body.our_split_pct);
    const brokerPct = Number(body.broker_split_pct);
    if (!Number.isFinite(ourPct) || !Number.isFinite(brokerPct) || ourPct <= 0 || brokerPct <= 0 || ourPct + brokerPct !== 100) {
      fieldErrors.commission_split = 'النسبة المخصصة لتقسيم العمولة يجب أن يكون مجموعها 100% (مثال: 70% و 30%)';
    }
  }

  if (body.revenue_mode === 'detailed' && Array.isArray(body.income_units)) {
    for (const u of body.income_units) {
      const total = Number(u.unit_count);
      const rented = Number(u.rented_count ?? 0);
      const vacant = Number(u.vacant_count ?? 0);
      const mRent = Number(u.monthly_rent ?? 0);
      const eRent = Number(u.expected_rent ?? 0);
      if (!Number.isFinite(total) || total < 1 || rented < 0 || vacant < 0 || mRent < 0 || eRent < 0 || rented + vacant > total) {
        fieldErrors.income_units = 'يرجى التحقق من أعداد الوحدات والإيجارات (لا يُسمح بالقيم السالبة أو بتجاوز مجموع المؤجرة والشاغرة للعدد الإجمالي)';
        break;
      }
    }
  }

  return {
    errors: Object.values(fieldErrors),
    fieldErrors,
  };
}

/**
 * Unified Client Validation (Frontend + Backend)
 * @returns {{ errors: string[], fieldErrors: Record<string, string> }}
 */
export function validateClientFields(body = {}) {
  const fieldErrors = {};
  const fullName = body.full_name ?? body.client_name ?? '';
  const phone = body.phone ?? body.client_phone ?? '';
  const address = body.address ?? body.client_address ?? '';

  if (!isValidFullName(fullName)) {
    fieldErrors.full_name = 'يرجى إدخال اسم العميل كاملاً (كلمتين على الأقل، 5 أحرف فأكثر بدون أرقام أو رموز)';
  }
  if (!isValidPhone(phone)) {
    fieldErrors.phone = KUWAIT_PHONE_ERROR_MSG;
  }
  if (body.secondary_phone && !isValidPhone(body.secondary_phone)) {
    fieldErrors.secondary_phone = KUWAIT_PHONE_ERROR_MSG;
  }
  if (!isValidAddress(address)) {
    fieldErrors.address = 'يرجى إدخال عنوان العميل كاملاً بوضوح (المحافظة/المنطقة والتفاصيل بحد أدنى 6 أحرف مفهومة)';
  }
  if (!isWholeKwdAmount(body.budget_min)) {
    fieldErrors.budget_min = 'الحد الأدنى للميزانية يجب أن يكون بالدينار الكويتي الصحيح بدون أفلاس';
  }
  if (!isWholeKwdAmount(body.budget_max)) {
    fieldErrors.budget_max = 'الحد الأقصى للميزانية يجب أن يكون بالدينار الكويتي الصحيح بدون أفلاس';
  }
  if (body.budget_min && body.budget_max && Number(body.budget_min) > Number(body.budget_max)) {
    fieldErrors.budget_max = 'الحد الأدنى للميزانية لا يمكن أن يتجاوز الحد الأقصى';
  }

  return {
    errors: Object.values(fieldErrors),
    fieldErrors,
  };
}

/**
 * Unified Client Request & Smart Matching Validation (Frontend + Backend)
 * @returns {{ errors: string[], fieldErrors: Record<string, string> }}
 */
export function validateClientRequestFields(body = {}, client = null) {
  const fieldErrors = {};

  const hasManualClient = body.client_name !== undefined || body.client_phone !== undefined;

  if (hasManualClient && !body.client_id) {
    if (!isValidFullName(body.client_name)) {
      fieldErrors.client_name = 'يرجى إدخال اسم العميل كاملاً (كلمتين على الأقل، 5 أحرف فأكثر بدون أرقام أو رموز)';
    }
    if (!isValidPhone(body.client_phone)) {
      fieldErrors.client_phone = KUWAIT_PHONE_ERROR_MSG;
    }
    if (body.client_address && !isValidAddress(body.client_address)) {
      fieldErrors.client_address = 'يرجى إدخال عنوان واضح بحد أدنى 6 أحرف مفهومة';
    }
  } else if (!body.client_id) {
    fieldErrors.client_name = 'يرجى إدخال اسم العميل ورقم هاتفه';
  } else if (client) {
    const clientValidation = validateClientFields(client);
    if (clientValidation.fieldErrors.full_name) {
      fieldErrors.client_name = 'بيانات العميل المختار غير مكتملة: الاسم يجب أن يكون ثنائياً بدون أرقام أو رموز';
    }
    if (clientValidation.fieldErrors.phone) {
      fieldErrors.client_phone = 'بيانات العميل المختار غير مكتملة: رقم الهاتف غير صالح';
    }
    if (clientValidation.fieldErrors.address) {
      fieldErrors.client_address = 'بيانات العميل المختار غير مكتملة: يرجى إكمال عنوان العميل أولاً';
    }
  }

  if (!body.operation_type || !VALID_OP_SET.has(body.operation_type)) {
    fieldErrors.operation_type = 'يرجى تحديد نوع الطلب (شراء/بيع/إيجار/بدل)';
  }
  if (!body.property_type || !PROPERTY_TYPE_MAP[body.property_type]) {
    fieldErrors.property_type = 'يرجى تحديد نوع العقار المطلوب';
  }

  const areas = Array.isArray(body.preferred_areas) ? body.preferred_areas.filter((a) => String(a).trim()) : [];
  if (areas.length === 0) {
    fieldErrors.preferred_areas = 'يرجى تحديد منطقة واحدة على الأقل ضمن المناطق المطلوبة للمطابقة';
  }

  if (body.budget_max === undefined || body.budget_max === null || body.budget_max === '' || Number(body.budget_max) <= 0 || !isWholeKwdAmount(body.budget_max)) {
    fieldErrors.budget_max = 'يرجى إدخال الميزانية القصوى بالدينار الكويتي الصحيح لتفعيل المطابقة الذكية';
  }
  if (body.budget_min !== undefined && body.budget_min !== null && body.budget_min !== '' && !isWholeKwdAmount(body.budget_min)) {
    fieldErrors.budget_min = 'الحد الأدنى للميزانية يجب أن يكون بالدينار الكويتي الصحيح بدون أفلاس';
  }
  if (body.budget_min && body.budget_max && Number(body.budget_min) > Number(body.budget_max)) {
    fieldErrors.budget_max = 'الحد الأدنى للميزانية لا يمكن أن يتجاوز الحد الأقصى';
  }

  return {
    errors: Object.values(fieldErrors),
    fieldErrors,
  };
}

/**
 * Non-blocking illogical value detector (Section 9)
 */
export function detectIllogicalPropertyValues(body = {}) {
  const warnings = [];
  const area = Number(body.area_sqm) || 0;
  const price = Number(body.asking_price) || 0;
  if (area > 0 && price > 0) {
    const perSqm = price / area;
    if (perSqm > 25000) {
      warnings.push(`تنبيه: السعر المدخل (${price.toLocaleString('en-US')} د.ك) مرتفع جداً مقارنة بالمساحة (${area.toLocaleString('en-US')} م² — حوالي ${Math.round(perSqm).toLocaleString('en-US')} د.ك/م²). يرجى التأكد من صحة المبلغ.`);
    } else if (perSqm < 50) {
      warnings.push(`تنبيه: السعر المدخل (${price.toLocaleString('en-US')} د.ك) منخفض جداً مقارنة بالمساحة (${area.toLocaleString('en-US')} م²). يرجى التأكد من صحة المبلغ.`);
    }
  }
  return warnings;
}
