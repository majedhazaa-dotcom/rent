export const OPERATION_TYPES = [
  { value: 'sale', label: 'بيع' },
  { value: 'exchange', label: 'بدل' },
  { value: 'rent', label: 'إيجار' },
];

export const LEGACY_OPERATION_LABELS = {
  buy: 'شراء',
  other: 'أخرى',
};

export function getOperationLabel(val) {
  return OPERATION_TYPES.find((o) => o.value === val)?.label || LEGACY_OPERATION_LABELS[val] || val || '';
}

export const PROPERTY_TYPES = [
  { value: 'land', label: 'أرض', code: 'L', category: 'land' },
  { value: 'villa', label: 'بيت', code: 'V', category: 'villa' },
  { value: 'chalet', label: 'شالية', code: 'CH', category: 'villa' },
  { value: 'investment_building', label: 'عمارة استثمارية', code: 'B', category: 'income_building' },
  { value: 'commercial_complex', label: 'مجمع تجاري', code: 'CC', category: 'income_building' },
  { value: 'ownership_apartment', label: 'شقة تمليك', code: 'A', category: 'unit' },
  { value: 'shop', label: 'محل تجاري', code: 'S', category: 'unit' },
  { value: 'office', label: 'مكتب تجاري', code: 'O', category: 'unit' },
];

export const LEGACY_PROPERTY_TYPE_LABELS = {
  gov_house: { value: 'gov_house', label: 'بيت حكومي', code: 'H', category: 'villa' },
  commercial_building: { value: 'commercial_building', label: 'برج تجاري', code: 'CB', category: 'income_building' },
  industrial_plot: { value: 'industrial_plot', label: 'قسيمة صناعية', code: 'I', category: 'standard' },
  commercial_property: { value: 'commercial_property', label: 'عقار تجاري', code: 'CP', category: 'standard' },
};

export const PROPERTY_TYPE_MAP = {
  ...LEGACY_PROPERTY_TYPE_LABELS,
  ...Object.fromEntries(PROPERTY_TYPES.map((t) => [t.value, t])),
};

export const PROPERTY_DIRECTIONS = [
  'شرق',
  'غرب',
  'شمال',
  'جنوب',
];

export const SITE_NATURES = [
  'شارع واحد',
  'شارع وسكة جانبية',
  'شارع وسكة خلفية',
  'بطن وظهر',
  'زاوية شارعين',
  'زاوية',
  'ثلاث واجهات',
  'ثلاث شوارع',
  'أخرى',
];

export const SOURCE_TYPES = [
  { value: 'direct_office', label: 'مباشر لمكتبنا' },
  { value: 'cooperating_office', label: 'مكتب عقاري متعاون' },
  { value: 'external_broker', label: 'مسوق عقاري خارجي' },
];

export const SALE_METHODS = [
  { value: 'limit', label: 'حد' },
  { value: 'on_offer', label: 'على السوم' },
  { value: 'final', label: 'نهائي' },
  { value: 'review', label: 'مراجعة' },
];

export const FOLLOW_UP_STATUSES = [
  { value: 'available', label: 'متاح', color: 'emerald' },
  { value: 'negotiating', label: 'قيد التفاوض', color: 'amber' },
  { value: 'sold', label: 'تم البيع', color: 'slate' },
  { value: 'rented', label: 'تم التأجير', color: 'teal' },
  { value: 'withdrawn', label: 'مسحوب', color: 'gray' },
  { value: 'stopped', label: 'متوقف', color: 'gray' },
];

export const KUWAIT_LOCATIONS = {
  'العاصمة': [
    'شرق', 'المرقاب', 'دسمان', 'بنيد القار', 'الدسمة', 'الدعية', 'المنصورية',
    'ضاحية عبد الله السالم', 'النزهة', 'الفيحاء', 'الشامية', 'الروضة', 'العديلية',
    'الخالدية', 'كيفان', 'القادسية', 'قرطبة', 'السرة', 'اليرموك', 'الشويخ',
    'غرناطة', 'الصليبيخات', 'الدوحة', 'النهضة', 'جابر الأحمد', 'شمال غرب الصليبيخات',
  ],
  'حولي': [
    'حولي', 'السالمية', 'الجابرية', 'الرميثية', 'سلوى', 'بيان', 'مشرف',
    'مبارك العبد الله', 'الشعب', 'البدع', 'النقرة', 'ميدان حولي', 'حطين',
    'الزهراء', 'الصديق', 'السلام', 'الشهداء',
  ],
  'الفروانية': [
    'الفروانية', 'خيطان', 'العارضية', 'الفردوس', 'صباح الناصر', 'الرابية',
    'الرحاب', 'الأندلس', 'جليب الشيوخ', 'إشبيلية', 'العمرية', 'الضجيج',
    'عبد الله المبارك', 'غرب عبد الله المبارك', 'جنوب عبد الله المبارك', 'الرقعي',
  ],
  'الأحمدي': [
    'الفنطاس', 'العقيلة', 'المهبولة', 'المنقف', 'الفحيحيل', 'أبو حليفة',
    'الصباحية', 'الرقة', 'هدية', 'جابر العلي', 'صباح الأحمد', 'الوفرة',
    'الخيران', 'بنيدر', 'الزور', 'الضباعية', 'الجليعة', 'علي صباح السالم',
    'فهد الأحمد', 'الأحمدي', 'مدينة صباح الأحمد البحرية',
  ],
  'الجهراء': [
    'الجهراء', 'الواحة', 'العيون', 'القصر', 'النسيم', 'النعيم', 'تيماء',
    'سعد العبد الله', 'الصليبية', 'أمغرة', 'كبد', 'المطلاع', 'العبدلي', 'السالمي',
  ],
  'مبارك الكبير': [
    'صباح السالم', 'العدان', 'القصور', 'القرين', 'مبارك الكبير', 'المسيلة',
    'الفنيطيس', 'أبو فطيرة', 'أبو الحصانية', 'المسايل', 'صبحان',
  ],
};

export const GOVERNORATES = Object.keys(KUWAIT_LOCATIONS);

export const REJECTION_REASONS = [
  'السعر غير مناسب / أعلى من الميزانية',
  'الموقع أو المنطقة غير مناسبة',
  'المساحة غير مناسبة',
  'مواصفات أو تصميم العقار غير مناسب',
  'تم الشراء / التعاقد على عقار آخر',
  'سبب آخر',
];
