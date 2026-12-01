export const OPERATION_TYPES = [
  { value: 'sale', label: 'بيع' },
  { value: 'buy', label: 'شراء' },
  { value: 'rent', label: 'إيجار' },
  { value: 'exchange', label: 'بدل' },
];

export const PROPERTY_TYPES = [
  { value: 'land', label: 'أرض', code: 'L', category: 'standard' },
  { value: 'gov_house', label: 'بيت حكومي', code: 'H', category: 'standard' },
  { value: 'villa', label: 'قسيمة', code: 'V', category: 'standard' },
  { value: 'investment_building', label: 'عمارة استثمارية', code: 'B', category: 'income_building' },
  { value: 'commercial_building', label: 'برج تجاري', code: 'CB', category: 'income_building' },
  { value: 'commercial_complex', label: 'مجمع تجاري', code: 'CC', category: 'income_building' },
  { value: 'ownership_apartment', label: 'شقة تمليك', code: 'A', category: 'standard' },
  { value: 'industrial_plot', label: 'قسيمة صناعية', code: 'I', category: 'standard' },
  { value: 'commercial_property', label: 'عقار تجاري', code: 'CP', category: 'standard' },
  { value: 'shop', label: 'محل تجاري', code: 'S', category: 'standard' },
];

export const PROPERTY_TYPE_MAP = Object.fromEntries(
  PROPERTY_TYPES.map((t) => [t.value, t])
);

export const SITE_NATURES = [
  'شارع واحد',
  'زاوية شارعين',
  'شارع وسكة جانبية',
  'شارع وسكة خلفية',
  'زاوية محول',
  'شارع وساحة',
  'ثلاث واجهات',
  'ثلاث شوارع',
  'بطن وظهر',
];

export const FOLLOW_UP_STATUSES = [
  { value: 'available', label: 'متاح', color: 'emerald' },
  { value: 'negotiating', label: 'قيد التفاوض', color: 'amber' },
  { value: 'reserved', label: 'محجوز', color: 'blue' },
  { value: 'sold', label: 'مباع', color: 'slate' },
  { value: 'rented', label: 'مؤجر', color: 'teal' },
  { value: 'archived', label: 'مؤرشف', color: 'gray' },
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
