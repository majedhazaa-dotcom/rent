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

export function toWesternDigits(val = '') {
  return String(val).replace(/[٠-٩]/g, (d) => ARABIC_DIGITS_MAP[d] ?? d);
}

export function normalizePhone(val = '') {
  const western = toWesternDigits(val).trim();
  const hasPlus = western.startsWith('+');
  const digits = western.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

export function sanitizePhoneInput(val = '') {
  const western = toWesternDigits(val);
  const hasPlus = western.trimStart().startsWith('+');
  const digits = western.replace(/\D/g, '').slice(0, hasPlus ? 15 : 15);
  return hasPlus ? `+${digits}` : digits.slice(0, digits.startsWith('00') ? 16 : 8);
}

export function sanitizeWholeAmountInput(val = '') {
  return toWesternDigits(val).replace(/\D/g, '');
}

export function isValidPhone(val) {
  const cleaned = normalizePhone(val);
  if (!cleaned) return false;

  // Local Kuwaiti 8-digit number starting with 2, 5, 6, or 9
  if (/^\d{8}$/.test(cleaned)) {
    if (!/^[2569]\d{7}$/.test(cleaned)) return false;
    if (FAKE_PHONE_PATTERNS.has(cleaned)) return false;
    if (/^(\d)\1{7}$/.test(cleaned)) return false;
    return true;
  }

  // International format (+XXX... or 00XXX...)
  let intlDigits = '';
  if (cleaned.startsWith('+')) {
    intlDigits = cleaned.slice(1);
  } else if (cleaned.startsWith('00')) {
    intlDigits = cleaned.slice(2);
  } else {
    return false;
  }

  if (!/^[1-9]\d{7,14}$/.test(intlDigits)) return false;
  if (/^(\d)\1{6,}$/.test(intlDigits)) return false;

  // If Kuwait international code (+965 / 00965), enforce Kuwaiti 8-digit rule
  if (intlDigits.startsWith('965')) {
    const local = intlDigits.slice(3);
    if (!/^[2569]\d{7}$/.test(local)) return false;
    if (FAKE_PHONE_PATTERNS.has(local)) return false;
  }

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
  const { isDraft = false, skipOwnerValidation = false, linkedOwner = null } = options;
  const fieldErrors = {};

  if (!body.operation_type || !VALID_OP_SET.has(body.operation_type)) {
    fieldErrors.operation_type = 'يرجى اختيار نوع العملية الصحيح (بيع، شراء، إيجار، بدل)';
  }
  if (!body.property_type || !PROPERTY_TYPE_MAP[body.property_type]) {
    fieldErrors.property_type = 'يرجى اختيار نوع العقار';
  }
  if (!body.governorate || !KUWAIT_LOCATIONS[body.governorate]) {
    fieldErrors.governorate = 'يرجى اختيار المحافظة الكويتية';
  }
  if (!body.area || !String(body.area).trim()) {
    fieldErrors.area = 'يرجى اختيار المنطقة';
  }

  const blockVal = body.block ?? body.block_number ?? '';
  if (!String(blockVal).trim()) {
    fieldErrors.block = 'يرجى إدخال رقم القطعة';
  }

  const plotVal = body.plot_number ?? '';
  if (!String(plotVal).trim()) {
    fieldErrors.plot_number = 'يرجى إدخال رقم القسيمة';
  }

  const locationTypeVal = body.site_nature ?? body.location_type ?? '';
  if (!String(locationTypeVal).trim() || !VALID_SITE_NATURE_SET.has(String(locationTypeVal).trim())) {
    fieldErrors.site_nature = 'يرجى اختيار الموقع من القائمة المعتمدة';
  }

  if (!isDraft && body.area_sqm !== undefined && body.area_sqm !== null && body.area_sqm !== '' && Number(body.area_sqm) <= 0) {
    fieldErrors.area_sqm = 'المساحة بالمتر المربع يجب أن تكون أكبر من صفر';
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

  const sourceType = body.source_type || 'direct_owner';
  const ownerName = String(body.owner_name_override ?? body.owner_name ?? linkedOwner?.full_name ?? '').trim();
  const ownerPhone = String(body.owner_phone_override ?? body.owner_phone ?? linkedOwner?.phone ?? '').trim();

  if (!skipOwnerValidation) {
    if (sourceType === 'direct_owner') {
      if (!isValidFullName(ownerName)) {
        fieldErrors.owner_name = 'يرجى إدخال الاسم الثنائي للمالك بشكل صحيح (كلمتين على الأقل، 5 أحرف فأكثر بدون أرقام أو رموز)';
      }
      if (!isValidPhone(ownerPhone)) {
        fieldErrors.owner_phone = 'رقم هاتف المالك غير صالح (يجب أن يكون 8 أرقام كويتية تبدأ بـ 5 أو 6 أو 9 أو 2، أو صيغة دولية صحيحة دون أرقام وهمية)';
      }
    } else {
      // Cooperating office: validate owner override if provided, and require valid broker details if no office selected
      if (ownerName && !isValidFullName(ownerName)) {
        fieldErrors.owner_name = 'يرجى إدخال الاسم الثنائي للمالك بشكل صحيح بدون أرقام أو رموز';
      }
      if (ownerPhone && !isValidPhone(ownerPhone)) {
        fieldErrors.owner_phone = 'رقم هاتف المالك غير صالح';
      }
      if (!body.cooperating_office_id) {
        if (!isValidName(body.coop_broker_name)) {
          fieldErrors.coop_broker_name = 'يرجى إدخال اسم المكتب/الوسيط المتعاون (حرفين على الأقل)';
        }
        if (!isValidPhone(body.coop_broker_phone)) {
          fieldErrors.coop_broker_phone = 'رقم هاتف المكتب/الوسيط غير صالح (8 أرقام كويتية تبدأ بـ 5/6/9/2 أو دولي صحيح)';
        }
      } else {
        if (body.coop_broker_name && !isValidName(body.coop_broker_name)) {
          fieldErrors.coop_broker_name = 'اسم المكتب/الوسيط يجب ألا يقل عن حرفين';
        }
        if (body.coop_broker_phone && !isValidPhone(body.coop_broker_phone)) {
          fieldErrors.coop_broker_phone = 'رقم هاتف المكتب/الوسيط غير صالح';
        }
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
    fieldErrors.phone = 'رقم هاتف العميل غير صالح (يجب أن يكون 8 أرقام كويتية تبدأ بـ 5 أو 6 أو 9 أو 2، أو صيغة دولية صحيحة دون أرقام وهمية)';
  }
  if (body.secondary_phone && !isValidPhone(body.secondary_phone)) {
    fieldErrors.secondary_phone = 'رقم الهاتف الإضافي غير صالح';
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
      fieldErrors.client_phone = 'رقم هاتف العميل غير صالح (8 أرقام كويتية تبدأ بـ 5 أو 6 أو 9 أو 2، أو صيغة دولية صحيحة دون أرقام وهمية)';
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
