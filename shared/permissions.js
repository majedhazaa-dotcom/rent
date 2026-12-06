export const PERMISSION_DEFINITIONS = [
  { key: 'view_data', label: 'عرض البيانات' },
  { key: 'add_property', label: 'إضافة العقارات' },
  { key: 'add_request', label: 'إضافة طلبات العملاء' },
  { key: 'search_properties', label: 'البحث العقاري والبحث الخارجي' },
  { key: 'edit_own_data', label: 'تعديل البيانات الشخصية' },
  { key: 'edit_others_data', label: 'تعديل بيانات الموظفين الآخرين' },
  { key: 'delete_data', label: 'حذف البيانات' },
  { key: 'view_sources_phones', label: 'الاطلاع على بيانات المصادر وأرقام الهواتف' },
  { key: 'matching_access', label: 'المطابقات والفرص العقارية' },
  { key: 'dispatch_offers', label: 'إرسال العروض عبر الواتساب' },
  { key: 'review_external_entries', label: 'مراجعة واعتماد المدخلات الخارجية' },
  { key: 'reports_view', label: 'عرض التقارير والإحصائيات' },
  { key: 'reports_print', label: 'الطباعة على A4' },
  { key: 'reports_export', label: 'التصدير إلى Excel وPDF' },
  { key: 'manage_users_permissions', label: 'إدارة المستخدمين والصلاحيات' },
  { key: 'manage_settings', label: 'إدارة الإعدادات' },
  { key: 'backup_view', label: 'النسخ الاحتياطي واستعادة البيانات: عرض النسخ الاحتياطية' },
  { key: 'backup_create', label: 'النسخ الاحتياطي واستعادة البيانات: إنشاء نسخة احتياطية' },
  { key: 'backup_download', label: 'النسخ الاحتياطي واستعادة البيانات: تنزيل النسخ' },
  { key: 'backup_restore', label: 'النسخ الاحتياطي واستعادة البيانات: استعادة البيانات' },
  { key: 'backup_delete', label: 'النسخ الاحتياطي واستعادة البيانات: حذف النسخ القديمة' },
  { key: 'backup_auto_config', label: 'النسخ الاحتياطي واستعادة البيانات: إدارة النسخ التلقائي' },
  { key: 'backup_export_excel', label: 'النسخ الاحتياطي واستعادة البيانات: تصدير البيانات إلى Excel' },
  { key: 'pm_view', label: 'إدارة العقارات: عرض العقارات والطلبات' },
  { key: 'pm_search', label: 'إدارة العقارات: البحث السريع والذكي والمتقدم' },
  { key: 'pm_add', label: 'إدارة العقارات: إضافة عقار أو طلب' },
  { key: 'pm_edit', label: 'إدارة العقارات: تعديل البيانات' },
  { key: 'pm_copy', label: 'إدارة العقارات: إنشاء نسخة جديدة' },
  { key: 'pm_dispatch', label: 'إدارة العقارات: إرسال العروض والمجموعات' },
  { key: 'pm_update_status', label: 'إدارة العقارات: تحديث البيانات وتغيير الحالة والمسؤول' },
  { key: 'pm_print_export', label: 'إدارة العقارات: الطباعة والتصدير' },
  { key: 'pm_delete', label: 'إدارة العقارات: الحذف إلى سلة المحذوفات' },
  { key: 'pm_restore', label: 'إدارة العقارات: الاستعادة من سلة المحذوفات' },
  { key: 'pm_permanent_delete', label: 'إدارة العقارات: الحذف النهائي وإفراغ السلة' },
  { key: 'view_audit_logs', label: 'الاطلاع على سجل العمليات' },
  { key: 'audit_print', label: 'طباعة سجل العمليات' },
  { key: 'audit_export', label: 'تصدير سجل العمليات' },
  { key: 'audit_backup', label: 'نسخ احتياطي لسجل العمليات' },
  { key: 'audit_restore', label: 'استعادة سجل العمليات' },
  { key: 'audit_delete', label: 'حذف سجلات العمليات القديمة' },
  { key: 'appointments_view_own', label: 'المواعيد والتذكيرات: عرض الجدول الشخصي' },
  { key: 'appointments_view_team', label: 'المواعيد والتذكيرات: عرض جداول الموظفين' },
  { key: 'appointments_add', label: 'المواعيد والتذكيرات: إضافة المواعيد' },
  { key: 'appointments_edit', label: 'المواعيد والتذكيرات: تعديل المواعيد' },
  { key: 'appointments_delete', label: 'المواعيد والتذكيرات: حذف المواعيد' },
  { key: 'appointments_assign', label: 'المواعيد والتذكيرات: تعيين المواعيد للموظفين' },
  { key: 'appointments_leave_add', label: 'المواعيد والتذكيرات: تسجيل إجازات الموظفين' },
  { key: 'appointments_leave_manage', label: 'المواعيد والتذكيرات: تعديل وحذف الإجازات' },
  { key: 'gov_view_own', label: 'المعاملات الحكومية والتجديدات: عرض المعاملات المكلف بها' },
  { key: 'gov_view_all', label: 'المعاملات الحكومية والتجديدات: عرض جميع المعاملات' },
  { key: 'gov_add', label: 'المعاملات الحكومية والتجديدات: إضافة معاملة' },
  { key: 'gov_edit', label: 'المعاملات الحكومية والتجديدات: تعديل معاملة' },
  { key: 'gov_delete', label: 'المعاملات الحكومية والتجديدات: حذف معاملة' },
  { key: 'gov_renew', label: 'المعاملات الحكومية والتجديدات: تجديد معاملة' },
  { key: 'gov_assign', label: 'المعاملات الحكومية والتجديدات: تعيين الموظفين والمشرف' },
  { key: 'gov_reminders', label: 'المعاملات الحكومية والتجديدات: إدارة التذكيرات' },
  { key: 'gov_print_export', label: 'المعاملات الحكومية والتجديدات: الطباعة والتصدير' },
  { key: 'settings_company', label: 'الإعدادات العامة: بيانات الشركة والهوية' },
  { key: 'settings_lists', label: 'الإعدادات العامة: القوائم والمحافظات والمناطق' },
  { key: 'settings_fields', label: 'الإعدادات العامة: حقول العقارات والطلبات' },
  { key: 'settings_matching', label: 'الإعدادات العامة: إعدادات المطابقة والفرص' },
  { key: 'settings_alerts', label: 'الإعدادات العامة: التنبيهات والمتابعة' },
  { key: 'settings_templates', label: 'الإعدادات العامة: قوالب الرسائل والعروض' },
  { key: 'settings_print', label: 'الإعدادات العامة: إعدادات الطباعة وPDF' },
  { key: 'settings_operations', label: 'الإعدادات العامة: الإعدادات التشغيلية' },
  { key: 'acc_view', label: 'الحسابات: عرض الملخص والتقارير المالية' },
  { key: 'acc_revenues', label: 'الحسابات: إدارة الإيرادات' },
  { key: 'acc_expenses', label: 'الحسابات: إدارة المصروفات والمتكررة' },
  { key: 'acc_deals', label: 'الحسابات: تسجيل الصفقات وتوزيع العمولات' },
  { key: 'acc_vouchers', label: 'الحسابات: إصدار واعتماد سندات القبض والصرف' },
  { key: 'acc_accounts', label: 'الحسابات: إدارة الصناديق والحسابات البنكية والتحويلات' },
  { key: 'acc_receivables', label: 'الحسابات: إدارة المستحقات المالية' },
  { key: 'acc_payroll', label: 'الحسابات: إدارة الموظفين وكشوف الرواتب' },
  { key: 'acc_closing', label: 'الحسابات: الإقفال الشهري وإعادة الفتح' },
  { key: 'acc_print_export', label: 'الحسابات: الطباعة والتصدير' },
  { key: 'acc_view_pnl', label: 'الحسابات: عرض الأرباح والخسائر' },
  { key: 'acc_approve', label: 'الحسابات: اعتماد العمليات المالية' },
  { key: 'acc_edit', label: 'الحسابات: تعديل العمليات المالية' },
  { key: 'acc_cancel', label: 'الحسابات: إلغاء وعكس العمليات والسندات' },
];

export const ALL_PERMISSIONS_TRUE = Object.fromEntries(PERMISSION_DEFINITIONS.map((p) => [p.key, true]));
export const ALL_PERMISSIONS_FALSE = Object.fromEntries(PERMISSION_DEFINITIONS.map((p) => [p.key, false]));

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

/**
 * Deny-by-default effective permissions resolver.
 * External users are strictly isolated to { add_property, add_request } only.
 */
export function resolveEffectivePermissions(user, roleRow = null) {
  if (!user) return { ...ALL_PERMISSIONS_FALSE };

  if (user.user_type === 'external' || user.cooperating_office_id) {
    const ext = parseJson(user.external_permissions_json, {});
    return {
      ...ALL_PERMISSIONS_FALSE,
      add_property: Boolean(ext.add_property),
      add_request: Boolean(ext.add_request),
    };
  }

  if (user.is_primary_admin || user.username === 'admin' || user.role === 'admin' || user.role === 'super_admin') {
    return { ...ALL_PERMISSIONS_TRUE };
  }

  const base = { ...ALL_PERMISSIONS_FALSE };
  const rolePerms = parseJson(roleRow?.permissions_json, {});
  const customPerms = parseJson(user.custom_permissions_json, null);

  const source = customPerms && typeof customPerms === 'object' ? customPerms : rolePerms;
  for (const def of PERMISSION_DEFINITIONS) {
    base[def.key] = source[def.key] === true;
  }
  return base;
}

export function resolveDataScope(user, roleRow = null) {
  if (!user) return 'own';
  if (user.user_type === 'external' || user.cooperating_office_id) return 'own';
  if (user.is_primary_admin || user.username === 'admin' || user.role === 'admin') return 'office';
  if (user.data_scope === 'own' || user.data_scope === 'office') return user.data_scope;
  return roleRow?.data_scope === 'office' ? 'office' : 'own';
}

export function isGeneralManager(user) {
  return Boolean(
    user?.is_primary_admin ||
    user?.username === 'admin' ||
    user?.role === 'admin' ||
    user?.job_role === 'super_admin'
  );
}

/**
 * Prevents a non-General-Manager from editing a General Manager's account/role
 * or granting permissions/data_scope higher than their own.
 */
export function checkPrivilegeEscalation(actor, { targetPerms = null, targetDataScope = null, targetRoleName = '', targetUser = null } = {}) {
  if (isGeneralManager(actor)) return null;
  if (targetUser && isGeneralManager(targetUser)) {
    return 'لا يُسمح بتعديل صلاحيات أو حساب المدير العام';
  }
  if (String(targetRoleName || '').trim() === 'مدير عام') {
    return 'لا يُسمح بتعديل أو تعيين مسمى المدير العام';
  }
  const actorPerms = actor?.effective_permissions || {};
  if (targetPerms && typeof targetPerms === 'object') {
    for (const [k, v] of Object.entries(targetPerms)) {
      if (v === true && !actorPerms[k]) {
        return 'لا يمكنك منح صلاحيات أعلى من صلاحياتك الحالية';
      }
    }
  }
  if (targetDataScope === 'office' && actor?.effective_data_scope !== 'office') {
    return 'لا يمكنك منح نطاق بيانات المكتب بالكامل وأنت مقيد ببياناتك فقط';
  }
  return null;
}
