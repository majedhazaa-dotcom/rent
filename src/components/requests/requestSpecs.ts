// Per-type specification definitions for «طلبات عملاء المكتب» (all optional).
// Keys map to request.specs (JSON) — ranges are stored as `${key}_min` / `${key}_max`.

export type SpecField =
  | { kind: 'area'; label: string }
  | { kind: 'range'; key: string; label: string; unit?: string; buyOnly?: boolean; decimals?: boolean }
  | { kind: 'minOnly'; key: string; label: string; unit?: string }
  | { kind: 'exact'; key: string; label: string }
  | { kind: 'tri'; key: string; label: string }
  | { kind: 'multi'; key: string; label: string; options: { value: string; label: string }[] | 'site_natures' | 'villa_floors' }
  | { kind: 'select'; key: string; label: string; options: { value: string; label: string }[] }
  | { kind: 'text'; key: string; label: string };

export const VILLA_FLOORS = [
  'دور واحد', 'دور وربع', 'دور ونصف', 'دورين', 'دورين وربع', 'دورين ونصف',
  'ثلاثة أدوار', 'ثلاثة أدوار وربع', 'ثلاثة أدوار ونصف', 'أربعة أدوار',
];

const opts = (arr: string[]) => arr.map((v) => ({ value: v, label: v }));
const BUILDING_CONDITIONS = opts(['جديد', 'مجدد', 'بحالة جيدة', 'يحتاج ترميم', 'صالح للهدم']);
const APARTMENT_CONDITIONS = opts(['جديدة', 'مستعملة', 'مجددة']);
const OCCUPANCY = [
  { value: 'any', label: 'غير مهم' },
  { value: 'vacant', label: 'شاغرة' },
  { value: 'rented', label: 'مؤجرة' },
];

const INCOME_FIELDS = (buyOnly: boolean): SpecField[] => [
  { kind: 'range', key: 'income_actual', label: 'الدخل الشهري الفعلي', unit: 'د.ك', buyOnly },
  { kind: 'range', key: 'income_expected', label: 'الدخل الشهري المتوقع', unit: 'د.ك', buyOnly },
  { kind: 'range', key: 'roi_actual', label: 'نسبة العائد السنوي الفعلي', unit: '%', buyOnly, decimals: true },
  { kind: 'range', key: 'roi_expected', label: 'نسبة العائد السنوي المتوقع', unit: '%', buyOnly, decimals: true },
];

const VILLA_SPECS: SpecField[] = [
  { kind: 'area', label: 'مساحة الأرض (م²)' },
  { kind: 'multi', key: 'floors_options', label: 'عدد الأدوار', options: 'villa_floors' },
  { kind: 'multi', key: 'site_natures', label: 'طبيعة الموقع', options: 'site_natures' },
  { kind: 'select', key: 'condition', label: 'حالة البيت', options: BUILDING_CONDITIONS },
  { kind: 'tri', key: 'basement', label: 'وجود سرداب' },
  { kind: 'tri', key: 'elevator', label: 'وجود مصعد' },
  { kind: 'tri', key: 'separate_apartments', label: 'وجود شقق منفصلة' },
  { kind: 'minOnly', key: 'parking', label: 'مواقف السيارات (الحد الأدنى)' },
  { kind: 'range', key: 'building_age', label: 'عمر البناء', unit: 'سنة' },
];

export const REQUEST_SPECS: Record<string, SpecField[]> = {
  land: [
    { kind: 'area', label: 'المساحة (م²)' },
    { kind: 'multi', key: 'site_natures', label: 'طبيعة الموقع', options: 'site_natures' },
    { kind: 'minOnly', key: 'frontage', label: 'الحد الأدنى لعرض الواجهة', unit: 'م' },
  ],
  villa: VILLA_SPECS,
  chalet: [
    ...VILLA_SPECS,
    { kind: 'multi', key: 'chalet_rows', label: 'صف الشالية', options: opts(['صف أول', 'صف ثاني']) },
    { kind: 'range', key: 'frontage', label: 'عرض الواجهة المطلوب', unit: 'م' },
  ],
  investment_building: [
    { kind: 'area', label: 'مساحة الأرض (م²)' },
    { kind: 'range', key: 'floors_count', label: 'عدد الأدوار' },
    { kind: 'range', key: 'units', label: 'عدد الوحدات' },
    { kind: 'range', key: 'building_age', label: 'عمر البناء', unit: 'سنة' },
    { kind: 'select', key: 'condition', label: 'حالة العمارة', options: BUILDING_CONDITIONS },
    { kind: 'multi', key: 'site_natures', label: 'طبيعة الموقع', options: 'site_natures' },
    { kind: 'tri', key: 'basement', label: 'وجود سرداب' },
    { kind: 'tri', key: 'elevator', label: 'وجود مصعد' },
    { kind: 'tri', key: 'private_parking', label: 'وجود مواقف خاصة' },
    { kind: 'tri', key: 'shops_present', label: 'وجود محلات تجارية' },
    ...INCOME_FIELDS(false),
  ],
  commercial_complex: [
    { kind: 'multi', key: 'complex_types', label: 'نوع المجمع', options: [{ value: 'shops', label: 'محلات' }, { value: 'offices', label: 'مكاتب' }, { value: 'mixed', label: 'مختلط' }] },
    { kind: 'area', label: 'المساحة (م²)' },
    { kind: 'range', key: 'floors_count', label: 'عدد الأدوار' },
    { kind: 'range', key: 'shops', label: 'عدد المحلات' },
    { kind: 'range', key: 'offices', label: 'عدد المكاتب' },
    { kind: 'range', key: 'building_age', label: 'عمر البناء', unit: 'سنة' },
    { kind: 'select', key: 'condition', label: 'حالة البناء', options: BUILDING_CONDITIONS },
    { kind: 'multi', key: 'site_natures', label: 'طبيعة الموقع', options: 'site_natures' },
    { kind: 'tri', key: 'basement', label: 'وجود سرداب' },
    { kind: 'tri', key: 'elevator', label: 'وجود مصاعد' },
    { kind: 'tri', key: 'private_parking', label: 'وجود مواقف سيارات خاصة' },
    { kind: 'minOnly', key: 'parking', label: 'الحد الأدنى لعدد المواقف' },
    ...INCOME_FIELDS(false),
  ],
  ownership_apartment: [
    { kind: 'area', label: 'مساحة الشقة (م²)' },
    { kind: 'range', key: 'floor_number', label: 'رقم الدور' },
    { kind: 'range', key: 'bedrooms', label: 'عدد غرف النوم' },
    { kind: 'range', key: 'bathrooms', label: 'عدد الحمامات' },
    { kind: 'range', key: 'building_age', label: 'عمر البناء', unit: 'سنة' },
    { kind: 'select', key: 'condition', label: 'حالة الشقة', options: APARTMENT_CONDITIONS },
    { kind: 'tri', key: 'elevator', label: 'وجود مصعد' },
    { kind: 'tri', key: 'private_parking', label: 'وجود موقف خاص' },
    { kind: 'tri', key: 'maid_room', label: 'وجود غرفة خادمة' },
    { kind: 'tri', key: 'balcony', label: 'وجود بلكونة' },
    { kind: 'select', key: 'occupancy', label: 'حالة الإشغال', options: OCCUPANCY },
    ...INCOME_FIELDS(true),
  ],
  shop: [
    { kind: 'area', label: 'مساحة المحل (م²)' },
    { kind: 'range', key: 'frontage', label: 'عرض الواجهة', unit: 'م' },
    { kind: 'multi', key: 'site_natures', label: 'طبيعة موقع المحل', options: 'site_natures' },
    { kind: 'exact', key: 'floor_number', label: 'رقم الدور' },
    { kind: 'tri', key: 'independent_entrance', label: 'وجود مدخل مستقل' },
    { kind: 'tri', key: 'parking', label: 'وجود مواقف سيارات' },
    { kind: 'tri', key: 'private_bathroom', label: 'وجود حمام خاص' },
    { kind: 'tri', key: 'storage', label: 'وجود مخزن' },
    { kind: 'text', key: 'activity', label: 'النشاط التجاري المطلوب' },
    { kind: 'select', key: 'occupancy', label: 'حالة الإشغال', options: OCCUPANCY },
    ...INCOME_FIELDS(true),
  ],
  office: [
    { kind: 'area', label: 'مساحة المكتب (م²)' },
    { kind: 'range', key: 'floor_number', label: 'رقم الدور' },
    { kind: 'range', key: 'rooms', label: 'عدد الغرف' },
    { kind: 'range', key: 'building_age', label: 'عمر البناء', unit: 'سنة' },
    { kind: 'select', key: 'condition', label: 'حالة المكتب', options: BUILDING_CONDITIONS },
    { kind: 'tri', key: 'elevator', label: 'وجود مصعد' },
    { kind: 'tri', key: 'private_parking', label: 'وجود مواقف خاصة' },
    { kind: 'minOnly', key: 'parking', label: 'الحد الأدنى لعدد المواقف' },
    { kind: 'tri', key: 'private_bathroom', label: 'وجود حمام خاص' },
    { kind: 'tri', key: 'pantry', label: 'وجود مطبخ تحضيري' },
    { kind: 'tri', key: 'independent_entrance', label: 'وجود مدخل مستقل' },
    { kind: 'select', key: 'furnished', label: 'التأثيث', options: [{ value: 'any', label: 'غير مهم' }, { value: 'furnished', label: 'مفروش' }, { value: 'unfurnished', label: 'غير مفروش' }] },
    { kind: 'text', key: 'activity', label: 'النشاط المطلوب' },
    { kind: 'select', key: 'occupancy', label: 'حالة الإشغال', options: OCCUPANCY },
    ...INCOME_FIELDS(true),
  ],
};

export function specsForType(propertyType: string): SpecField[] {
  return REQUEST_SPECS[propertyType] || [{ kind: 'area', label: 'المساحة (م²)' }];
}

/** Drop spec keys that don't belong to the selected type (avoids stale conditions after switching type). */
export function cleanSpecsForType(specs: Record<string, any>, propertyType: string, operationType: string) {
  const allowed = new Set<string>();
  for (const f of specsForType(propertyType)) {
    if (f.kind === 'area') continue;
    if (f.kind === 'range' && f.buyOnly && operationType !== 'buy') continue;
    if (f.kind === 'range' || f.kind === 'exact') { allowed.add(`${f.key}_min`); allowed.add(`${f.key}_max`); }
    else if (f.kind === 'minOnly') allowed.add(`${f.key}_min`);
    else allowed.add(f.key);
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(specs || {})) {
    if (!allowed.has(k)) continue;
    if (v === '' || v === null || v === undefined || v === 'any') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out;
}
