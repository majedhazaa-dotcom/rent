import * as XLSX from 'xlsx';
import { apiFetch } from '../api/client';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP, FOLLOW_UP_STATUSES } from '../../shared/constants.js';
import { maskPhoneDigits } from '../../shared/validationRules.js';

export function exportPropertiesToExcel(items: any[], user: any) {
  const jobRole = user?.job_role || (user?.role === 'admin' ? 'super_admin' : 'agent');
  const isAdminOrManager = jobRole === 'super_admin' || jobRole === 'sales_manager';

  const rows = items.map((p) => {
    const canSeePhone = isAdminOrManager || (p.created_by === user?.id && !p.owner_details_hidden);
    const rawOwnerPhone = p.owner_phone_override || p.owner_client_phone || '';
    const safeOwnerPhone = canSeePhone ? rawOwnerPhone : (rawOwnerPhone ? 'محجوب' : '');

    return {
      'الكود': p.property_code || 'مسودة',
      'العملية': OPERATION_TYPES.find((o) => o.value === p.operation_type)?.label || p.operation_type,
      'نوع العقار': PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type,
      'المحافظة': p.governorate || '',
      'المنطقة': p.area || '',
      'القطعة': canSeePhone ? (p.block || '') : 'محجوب',
      'رقم القسيمة': canSeePhone ? (p.plot_number || '') : 'محجوب',
      'الرقم الآلي': p.paci_number || '',
      'المساحة (م²)': p.area_sqm || '',
      'الموقع': p.site_nature || '',
      'السعر (د.ك)': p.asking_price || '',
      'الحالة': FOLLOW_UP_STATUSES.find((s) => s.value === p.followup_status)?.label || p.followup_status,
      'هاتف المالك': safeOwnerPhone,
      'المسؤول': p.created_by_name || '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'العقارات');
  XLSX.writeFile(wb, `villa-properties-${new Date().toISOString().slice(0, 10)}.xlsx`);

  apiFetch('/api/reports/audit-logs', {
    method: 'POST',
    body: JSON.stringify({
      action: 'export_data',
      entity_type: 'property',
      details: `تصدير ${rows.length} عقار إلى Excel`,
    }),
  }).catch(() => {});
}

export function exportClientsToExcel(clients: any[]) {
  const rows = clients.map((c) => ({
    'الاسم الكامل': c.full_name || '',
    'رقم الهاتف': c.phone || '',
    'العنوان': c.address || '',
    'التصنيف': c.client_type || '',
    'أقل ميزانية': c.budget_min || '',
    'الحد الأعلى للميزانية': c.budget_max || '',
    'المسؤول': c.created_by_name || '',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'العملاء');
  XLSX.writeFile(wb, `villa-clients-${new Date().toISOString().slice(0, 10)}.xlsx`);

  apiFetch('/api/reports/audit-logs', {
    method: 'POST',
    body: JSON.stringify({
      action: 'export_data',
      entity_type: 'client',
      details: `تصدير ${rows.length} عميل إلى Excel`,
    }),
  }).catch(() => {});
}

export function exportRequestsToExcel(requests: any[]) {
  const rows = requests.map((r) => ({
    'اسم العميل': r.client_name || '',
    'رقم الهاتف': r.client_phone || '',
    'نوع الطلب': OPERATION_TYPES.find((o) => o.value === r.operation_type)?.label || r.operation_type,
    'نوع العقار': PROPERTY_TYPE_MAP[r.property_type]?.label || r.property_type,
    'المناطق المرغوبة': Array.isArray(r.preferred_areas) ? r.preferred_areas.join('، ') : '',
    'أقل مساحة': r.min_area_sqm || '',
    'أقصى ميزانية (د.ك)': r.budget_max || '',
    'عدد المطابقات': r.matches_count || 0,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'الطلبات');
  XLSX.writeFile(wb, `villa-requests-${new Date().toISOString().slice(0, 10)}.xlsx`);

  apiFetch('/api/reports/audit-logs', {
    method: 'POST',
    body: JSON.stringify({
      action: 'export_data',
      entity_type: 'client_request',
      details: `تصدير ${rows.length} طلب عميل إلى Excel`,
    }),
  }).catch(() => {});
}
