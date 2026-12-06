export const DEFAULT_EXPENSE_CATEGORIES = [
  'إيجار المكتب',
  'رواتب الموظفين',
  'عمولات ومكافآت الموظفين',
  'الأثاث والأجهزة',
  'القرطاسية والمشتريات',
  'الشاي والقهوة والضيافة',
  'الكهرباء والمياه',
  'الإنترنت والاتصالات',
  'الرسوم الحكومية والتراخيص',
  'الإقامات وأذونات العمل',
  'الإعلانات والتسويق',
  'اشتراكات البرامج الإلكترونية',
  'الصيانة والنظافة',
  'مصروفات أخرى',
];

export const DEFAULT_REVENUE_CATEGORIES = [
  'عمولات بيع العقارات',
  'عمولات تأجير العقارات',
  'عمولات البدل العقاري',
  'عمولات الصفقات المشتركة',
  'عمولات الصفقات الخارجية',
  'إيرادات أخرى',
];

export const DEFAULT_RECEIPT_REASONS = [
  'عمولة عقارية',
  'إيرادات أخرى',
  'مصروفات مستردة',
  'تسوية مستحقات مالية',
  'أسباب أخرى',
];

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

export function calculateDealCommission({
  dealValue = 0,
  commissionMode = 'percent',
  commissionRate = 1,
  fixedCommission = 0,
  villaShareMode = 'percent',
  villaShareValue = 100,
  parties = [],
}) {
  const val = Math.max(0, Number(dealValue) || 0);
  const rate = Math.max(0, Number(commissionRate) || 0);
  const totalCommission = commissionMode === 'fixed'
    ? Math.max(0, Number(fixedCommission) || 0)
    : Math.round((val * rate) / 100 * 1000) / 1000;

  const villaAmount = villaShareMode === 'fixed'
    ? Math.max(0, Number(villaShareValue) || 0)
    : Math.round((totalCommission * (Number(villaShareValue) || 0)) / 100 * 1000) / 1000;

  const enrichedParties = (Array.isArray(parties) ? parties : []).map((p) => {
    const mode = p.share_mode === 'fixed' ? 'fixed' : 'percent';
    const sval = Math.max(0, Number(p.share_value) || 0);
    const amount = mode === 'fixed' ? sval : Math.round((totalCommission * sval) / 100 * 1000) / 1000;
    return {
      ...p,
      share_mode: mode,
      share_value: sval,
      amount,
      received_amount: Number(p.received_amount) || 0,
      paid_amount: Number(p.paid_amount) || 0,
    };
  });

  const partiesTotal = enrichedParties.reduce((s, p) => s + p.amount, 0);
  const allocatedTotal = Math.round((villaAmount + partiesTotal) * 1000) / 1000;
  const unallocated = Math.round((totalCommission - allocatedTotal) * 1000) / 1000;
  const exceeds = allocatedTotal > totalCommission + 0.001;
  const isBalanced = Math.abs(unallocated) <= 0.001 && totalCommission > 0;

  return {
    total_commission: totalCommission,
    villa_share_amount: villaAmount,
    parties: enrichedParties,
    allocated_total: allocatedTotal,
    unallocated_amount: unallocated,
    exceeds,
    is_balanced: isBalanced,
  };
}
