// التسميات العربية الموحدة لسجل العمليات (الأقسام والإجراءات)

export const AUDIT_SECTION_LABELS = {
  property: 'إدارة العقارات',
  properties: 'إدارة العقارات',
  client_request: 'طلبات العملاء',
  client_requests: 'طلبات العملاء',
  client: 'العملاء',
  match_opportunity: 'المطابقة والفرص العقارية',
  user: 'المستخدمون والصلاحيات',
  users: 'المستخدمون والصلاحيات',
  internal_job_role: 'المستخدمون والصلاحيات',
  dispatch: 'الإرسال الموحد',
  report: 'التقارير والإحصائيات',
  audit_log: 'سجل العمليات',
  acc_account: 'الحسابات - الصندوق والبنوك',
  acc_category: 'الحسابات - التصنيفات والأسباب',
  acc_deal: 'الحسابات - الصفقات والعمولات',
  acc_receivable: 'الحسابات - المستحقات المالية',
  acc_voucher: 'الحسابات - السندات المالية',
  acc_vouchers: 'الحسابات - السندات المالية',
  acc_transaction: 'الحسابات - الإيرادات والمصروفات',
  acc_revenues: 'الحسابات - الإيرادات',
  acc_expenses: 'الحسابات - المصروفات',
  acc_employee: 'الحسابات - الموظفون',
  acc_employees: 'الحسابات - الموظفون',
  acc_payroll: 'الحسابات - الرواتب',
  acc_payroll_runs: 'الحسابات - الرواتب',
  acc_month_close: 'الحسابات - الإقفال الشهري',
  gov_transaction: 'المعاملات الحكومية والتجديدات',
  appointment: 'المواعيد والتذكيرات',
  managed_list: 'الإعدادات العامة والقوائم',
  managed_location: 'الإعدادات العامة والقوائم',
  system_setting: 'الإعدادات العامة والقوائم',
  backup: 'النسخ الاحتياطي والاستعادة',
};

export const AUDIT_ACTION_LABELS = {
  // إدارة العقارات وسلة المحذوفات
  pm_property_created: 'إضافة عقار جديد',
  pm_property_updated: 'تعديل بيانات عقار',
  pm_property_archived: 'أرشفة عقار',
  pm_property_unarchived: 'إلغاء أرشفة عقار',
  pm_property_deleted: 'نقل عقار إلى سلة المحذوفات',
  pm_property_restored: 'استعادة عقار من سلة المحذوفات',
  pm_property_permanent_deleted: 'حذف عقار نهائياً من قاعدة البيانات',
  pm_trash_bulk_restored: 'استعادة جماعية لعقارات من سلة المحذوفات',
  pm_trash_bulk_deleted: 'حذف نهائي جماعي لعقارات من سلة المحذوفات',
  pm_trash_emptied: 'إفراغ سلة المحذوفات بالكامل',
  pm_property_approved: 'اعتماد عقار',
  pm_property_rejected: 'رفض اعتماد عقار',
  pm_bulk_status_changed: 'تغيير حالة مجموعة عقارات',

  // الحسابات
  acc_account_created: 'إضافة صندوق أو حساب بنكي',
  acc_account_updated: 'تعديل صندوق أو حساب بنكي',
  acc_category_created: 'إضافة تصنيف أو سبب مالي',
  acc_category_updated: 'تعديل تصنيف أو سبب مالي',
  acc_deal_created: 'تسجيل صفقة عقارية',
  acc_deal_updated: 'تعديل صفقة عقارية',
  acc_deal_approved: 'اعتماد صفقة عقارية',
  acc_receivable_created: 'إضافة مستحق مالي',
  acc_receivable_updated: 'تعديل مستحق مالي',
  acc_voucher_created: 'إنشاء سند مالي',
  acc_voucher_updated: 'تعديل سند مالي',
  acc_voucher_approved: 'اعتماد سند مالي',
  acc_voucher_cancelled: 'إلغاء سند مالي',
  acc_transaction_created: 'تسجيل حركة مالية',
  acc_transaction_updated: 'تعديل حركة مالية',
  acc_transaction_deleted: 'حذف حركة مالية',
  acc_employee_created: 'إضافة موظف في الحسابات',
  acc_employee_updated: 'تعديل بيانات موظف',
  acc_payroll_generated: 'توليد مسير الرواتب الشهري',
  acc_payroll_updated: 'تحديث راتب موظف',
  acc_payroll_paid: 'صرف راتب موظف',
  acc_payroll_bulk_paid: 'صرف جماعي للرواتب',
  acc_month_closed: 'إقفال شهر مالي',
  acc_month_reopened: 'إعادة فتح شهر مالي',

  // المعاملات الحكومية والمواعيد والإعدادات والنسخ الاحتياطي
  gov_transaction_created: 'إضافة معاملة حكومية',
  gov_transaction_updated: 'تعديل معاملة حكومية',
  gov_transaction_deleted: 'حذف معاملة حكومية',
  appointments_created: 'إضافة موعد أو تذكير',
  appointments_updated: 'تعديل موعد أو تذكير',
  appointments_deleted: 'حذف موعد أو تذكير',
  settings_updated: 'تحديث الإعدادات العامة',
  settings_list_updated: 'تحديث قوائم الإعدادات',
  backup_created: 'إنشاء نسخة احتياطية',
  backup_restored: 'استعادة نسخة احتياطية',
  user_created: 'إضافة مستخدم جديد',
  user_updated: 'تعديل بيانات أو صلاحيات مستخدم',
  user_deleted: 'حذف مستخدم',
  login_success: 'تسجيل دخول ناجح',
  login_failed: 'محاولة تسجيل دخول فاشلة',
};

export function translateAuditSection(section, entityType) {
  if (section && AUDIT_SECTION_LABELS[section]) return AUDIT_SECTION_LABELS[section];
  if (section && /[\u0600-\u06FF]/.test(section)) return section;
  if (entityType && AUDIT_SECTION_LABELS[entityType]) return AUDIT_SECTION_LABELS[entityType];
  if (entityType && /[\u0600-\u06FF]/.test(entityType)) return entityType;
  return section || entityType || 'النظام';
}

export function translateAuditAction(action) {
  if (!action) return 'عملية غير محددة';
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  if (/[\u0600-\u06FF]/.test(action)) return action;

  const lower = String(action).toLowerCase();
  if (lower.startsWith('pm_')) return 'عملية في إدارة العقارات';
  if (lower.startsWith('acc_')) return 'عملية مالية في الحسابات';
  if (lower.startsWith('gov_')) return 'عملية في المعاملات الحكومية';
  if (lower.startsWith('settings_')) return 'تحديث في الإعدادات العامة';
  if (lower.startsWith('backup_')) return 'عملية في النسخ الاحتياطي';
  if (lower.startsWith('appointments_')) return 'عملية في المواعيد والتذكيرات';
  if (lower.startsWith('user_')) return 'عملية في المستخدمين والصلاحيات';
  return action;
}
