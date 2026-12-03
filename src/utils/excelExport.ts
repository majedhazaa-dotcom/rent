import ExcelJS from 'exceljs';
import { apiFetch } from '../api/client';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP, FOLLOW_UP_STATUSES } from '../../shared/constants.js';

async function downloadRtlWorkbook({
  sheetName,
  fileName,
  headers,
  rows,
}: {
  sheetName: string;
  fileName: string;
  headers: string[];
  rows: (string | number)[][];
}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName, {
    views: [{ rightToLeft: true }],
  });

  // Header Row
  const headerRow = ws.addRow(headers);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
    cell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD4B48E' } },
      bottom: { style: 'medium', color: { argb: 'FFD4B48E' } },
      left: { style: 'thin', color: { argb: 'FF047857' } },
      right: { style: 'thin', color: { argb: 'FF047857' } },
    };
  });

  // Data Rows
  rows.forEach((r, idx) => {
    const row = ws.addRow(r);
    row.height = 22;
    const bgArgb = idx % 2 === 1 ? 'FFFBF9F5' : 'FFFFFFFF';
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: 'Cairo', size: 10, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
      cell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  // Auto-fit column widths
  headers.forEach((h, colIdx) => {
    let maxLen = String(h).length;
    for (const r of rows) {
      const val = r[colIdx] !== undefined && r[colIdx] !== null ? String(r[colIdx]) : '';
      if (val.length > maxLen) maxLen = val.length;
    }
    ws.getColumn(colIdx + 1).width = Math.min(48, Math.max(14, maxLen + 5));
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadRtlPropertiesTemplate() {
  const headers = [
    'الرقم الآلي للقسيمة',
    'اسم المالك',
    'رقم الهاتف',
    'نوع العملية',
    'نوع العقار',
    'المحافظة',
    'المنطقة',
    'القطعة',
    'رقم القسيمة',
    'الموقع',
    'المساحة (م²)',
    'السعر (د.ك)',
  ];
  const rows = [
    ['12345678', 'محمد العتيبي', '99887766', 'بيع', 'قسيمة', 'العاصمة', 'السرة', '3', '149', 'بطن وظهر', 500, 650000],
  ];
  await downloadRtlWorkbook({
    sheetName: 'قالب_العقارات',
    fileName: 'villa-properties-template-rtl.xlsx',
    headers,
    rows,
  });
}

export async function exportPropertiesToExcel(items: any[], user: any, isDraftTab = false) {
  const jobRole = user?.job_role || (user?.role === 'admin' ? 'super_admin' : 'agent');
  const isAdminOrManager = jobRole === 'super_admin' || jobRole === 'sales_manager';

  const headers = [
    'الرقم الآلي للقسيمة',
    'الكود',
    'العملية',
    'نوع العقار',
    'المحافظة',
    'المنطقة',
    'القطعة',
    'رقم القسيمة',
    'المساحة (م²)',
    'الموقع / الواجهة',
    'السعر (د.ك)',
    'الحالة',
    'هاتف المالك',
    'اسم الموظف المسؤول',
    'تاريخ الإضافة',
    'التفاصيل',
  ];

  const rows = items.map((p) => {
    const canSeePhone = isAdminOrManager || (p.created_by === user?.id && !p.owner_details_hidden);
    const rawOwnerPhone = p.owner_phone_override || p.owner_client_phone || '';
    const safeOwnerPhone = canSeePhone ? rawOwnerPhone : (rawOwnerPhone ? 'محجوب' : '');
    const siteAndShape = [
      p.site_nature,
      p.property_directions ? `واجهة ${p.property_directions}` : '',
      p.land_shape ? `واجهة ${p.land_shape}` : '',
    ].filter(Boolean).join(' • ');

    return [
      p.paci_number || '',
      p.property_code || 'مسودة',
      OPERATION_TYPES.find((o) => o.value === p.operation_type)?.label || p.operation_type || '',
      PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type || '',
      p.governorate || '',
      p.area || '',
      canSeePhone ? (p.block || '') : 'محجوب',
      canSeePhone ? (p.plot_number || '') : 'محجوب',
      p.area_sqm || '',
      siteAndShape,
      p.asking_price || '',
      FOLLOW_UP_STATUSES.find((s) => s.value === p.followup_status)?.label || p.followup_status || '',
      safeOwnerPhone,
      p.created_by_name || '',
      p.created_at ? String(p.created_at).slice(0, 10) : '',
      p.public_description || '',
    ];
  });

  await downloadRtlWorkbook({
    sheetName: isDraftTab ? 'المسودات' : 'سجل_العقارات',
    fileName: `${isDraftTab ? 'villa-drafts' : 'villa-properties'}-${new Date().toISOString().slice(0, 10)}.xlsx`,
    headers,
    rows,
  });

  apiFetch('/api/reports/audit-logs', {
    method: 'POST',
    body: JSON.stringify({
      action: 'export_data',
      entity_type: 'property',
      details: `تصدير ${rows.length} ${isDraftTab ? 'مسودة' : 'عقار'} إلى Excel (RTL)`,
    }),
  }).catch(() => {});
}

export async function exportClientsToExcel(clients: any[]) {
  const headers = ['الاسم الكامل', 'رقم الهاتف', 'العنوان', 'التصنيف', 'أقل ميزانية', 'الحد الأعلى للميزانية', 'المسؤول'];
  const rows = clients.map((c) => [
    c.full_name || '',
    c.phone || '',
    c.address || '',
    c.client_type || '',
    c.budget_min || '',
    c.budget_max || '',
    c.created_by_name || '',
  ]);

  await downloadRtlWorkbook({
    sheetName: 'العملاء',
    fileName: `villa-clients-${new Date().toISOString().slice(0, 10)}.xlsx`,
    headers,
    rows,
  });

  apiFetch('/api/reports/audit-logs', {
    method: 'POST',
    body: JSON.stringify({
      action: 'export_data',
      entity_type: 'client',
      details: `تصدير ${rows.length} عميل إلى Excel (RTL)`,
    }),
  }).catch(() => {});
}

export async function exportRequestsToExcel(requests: any[]) {
  const headers = ['اسم العميل', 'رقم الهاتف', 'نوع الطلب', 'نوع العقار', 'المناطق المرغوبة', 'أقل مساحة', 'أقصى ميزانية (د.ك)', 'عدد المطابقات'];
  const rows = requests.map((r) => [
    r.client_name || '',
    r.client_phone || '',
    OPERATION_TYPES.find((o) => o.value === r.operation_type)?.label || r.operation_type || '',
    PROPERTY_TYPE_MAP[r.property_type]?.label || r.property_type || '',
    Array.isArray(r.preferred_areas) ? r.preferred_areas.join('، ') : '',
    r.min_area_sqm || '',
    r.budget_max || '',
    r.matches_count || 0,
  ]);

  await downloadRtlWorkbook({
    sheetName: 'الطلبات',
    fileName: `villa-requests-${new Date().toISOString().slice(0, 10)}.xlsx`,
    headers,
    rows,
  });

  apiFetch('/api/reports/audit-logs', {
    method: 'POST',
    body: JSON.stringify({
      action: 'export_data',
      entity_type: 'client_request',
      details: `تصدير ${rows.length} طلب عميل إلى Excel (RTL)`,
    }),
  }).catch(() => {});
}
