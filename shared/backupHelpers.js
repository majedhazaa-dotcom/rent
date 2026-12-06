export const BACKUP_SECTIONS = [
  { key: 'properties', label: 'جميع العقارات وبياناتها', tables: ['properties', 'property_followups', 'property_media'] },
  { key: 'client_requests', label: 'طلبات العملاء', tables: ['client_requests', 'client_request_followups', 'clients'] },
  { key: 'sources', label: 'المصادر العقارية والمكاتب والوسطاء والموظفين', tables: ['cooperating_offices', 'office_contacts', 'external_brokers', 'our_staff', 'source_groups'] },
  { key: 'matching', label: 'المطابقات والفرص العقارية', tables: ['match_opportunities', 'deals'] },
  { key: 'users_permissions', label: 'المستخدمين والصلاحيات', tables: ['users', 'internal_job_roles'] },
  { key: 'appointments', label: 'المواعيد والتذكيرات', tables: ['appointments'] },
  { key: 'gov_renewals', label: 'المعاملات الحكومية والتجديدات', tables: ['gov_transaction_types', 'gov_transactions', 'gov_renewal_history'] },
  { key: 'audit_dispatch', label: 'سجل العمليات والإرسال', tables: ['audit_logs', 'dispatch_logs', 'shared_offers'] },
  { key: 'general_settings', label: 'الإعدادات العامة والقوائم', tables: ['system_settings', 'managed_lists', 'managed_locations', 'custom_field_definitions', 'message_templates', 'print_templates'] },
  { key: 'attachments', label: 'الصور والمستندات والمرفقات المرتبطة', tables: ['property_media'] },
];

export const EXCEL_EXPORT_SECTIONS = [
  { key: 'properties', label: 'العقارات', table: 'properties' },
  { key: 'client_requests', label: 'طلبات العملاء', table: 'client_requests' },
  { key: 'cooperating_offices', label: 'المكاتب المعتمدة', table: 'cooperating_offices' },
  { key: 'external_brokers', label: 'الوسطاء الخارجيين', table: 'external_brokers' },
  { key: 'our_staff', label: 'موظفي فيلا', table: 'our_staff' },
  { key: 'matching', label: 'المطابقات والفرص العقارية', table: 'match_opportunities' },
  { key: 'appointments', label: 'المواعيد والتذكيرات', table: 'appointments' },
  { key: 'gov_renewals', label: 'المعاملات الحكومية', table: 'gov_transactions' },
  { key: 'audit_dispatch', label: 'سجل العمليات', table: 'audit_logs' },
];

export const AUTO_BACKUP_SCHEDULES = [
  { key: 'daily', label: 'يومياً', days: 1 },
  { key: 'weekly', label: 'أسبوعياً', days: 7 },
  { key: 'biweekly', label: 'كل أسبوعين', days: 14 },
  { key: 'every_3_weeks', label: 'كل ثلاثة أسابيع', days: 21 },
  { key: 'monthly', label: 'شهرياً', days: 30 },
  { key: 'custom', label: 'مدة مخصصة يحددها المدير', days: 0 },
];

export const SENSITIVE_COLUMNS = new Set([
  'password_hash',
  'two_factor_secret',
  'token',
  'access_token',
  'refresh_token',
]);

export function sanitizeRowForExport(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (SENSITIVE_COLUMNS.has(k)) continue;
    out[k] = v;
  }
  return out;
}
