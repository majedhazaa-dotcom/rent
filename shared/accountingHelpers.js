export const DEFAULT_EXPENSE_CATEGORIES = [
  'إيجار المكتب',
  'الرواتب',
  'الضيافة',
  'الكهرباء والماء',
  'الإنترنت والاتصالات',
  'الإعلانات والتسويق',
  'العمولات المدفوعة',
  'القرطاسية والمستلزمات المكتبية',
  'الصيانة',
  'الاشتراكات والبرامج',
  'الرسوم الحكومية',
  'مصروفات أخرى',
];

export const DEFAULT_REVENUE_CATEGORIES = [
  'عمولة بيع عقار مباشر',
  'عمولة بيع بالمشاركة مع مكتب آخر',
  'عمولة تأجير',
  'عمولة بدل عقاري',
  'عمولات وساطة أخرى',
  'إيرادات أخرى',
];

export const DEFAULT_PAYMENT_METHODS = [
  { name: 'نقدي', target: 'cash', needsRef: false, refLabel: '' },
  { name: 'تحويل بنكي', target: 'bank', needsRef: true, refLabel: 'رقم التحويل' },
  { name: 'شيك', target: 'bank', needsRef: true, refLabel: 'رقم الشيك' },
  { name: 'كي نت KNET', target: 'bank', needsRef: true, refLabel: 'رقم العملية' },
  { name: 'رابط دفع', target: 'bank', needsRef: true, refLabel: 'رقم العملية' },
];

export function getPaymentMethodMeta(methodName) {
  const m = String(methodName || '').trim();
  if (m === 'نقدي') return { name: 'نقدي', target: 'cash', needsRef: false, refLabel: '' };
  if (m === 'تحويل بنكي') return { name: 'تحويل بنكي', target: 'bank', needsRef: true, refLabel: 'رقم التحويل' };
  if (m === 'شيك') return { name: 'شيك', target: 'bank', needsRef: true, refLabel: 'رقم الشيك' };
  if (m === 'كي نت KNET' || m === 'كي نت') return { name: m, target: 'bank', needsRef: true, refLabel: 'رقم العملية' };
  if (m === 'رابط دفع') return { name: 'رابط دفع', target: 'bank', needsRef: true, refLabel: 'رقم العملية' };
  return { name: m, target: 'bank', needsRef: true, refLabel: 'رقم المرجع / العملية' };
}

export function formatKwd(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0.000';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
}

export function numberToArabicWords(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return 'صفر دينار كويتي';
  const whole = Math.floor(num);
  const fils = Math.round((num - whole) * 1000);
  const wholeText = whole.toLocaleString('en-US');
  if (fils > 0) {
    return `فقط ${wholeText} دينار كويتي و${fils} فلساً لا غير`;
  }
  return `فقط ${wholeText} دينار كويتي لا غير`;
}
