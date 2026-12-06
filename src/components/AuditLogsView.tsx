import React, { useEffect, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  History, Search, Printer, FileSpreadsheet, Trash2, Download, Upload, AlertTriangle, CheckCircle2, X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { ReportPrintModal } from './ReportPrintModal';

const AUDIT_COLUMNS = [
  { key: 'user_name', label: 'اسم المستخدم', type: 'text' },
  { key: 'created_at', label: 'التاريخ والساعة', type: 'date' },
  { key: 'section', label: 'القسم', type: 'text' },
  { key: 'action', label: 'نوع العملية', type: 'text' },
  { key: 'record_ref', label: 'السجل المرتبط', type: 'text' },
  { key: 'old_value', label: 'قبل التعديل', type: 'text' },
  { key: 'new_value', label: 'بعد التعديل', type: 'text' },
  { key: 'details', label: 'التفاصيل', type: 'text' },
];

export const AuditLogsView: React.FC<{ companySettings: Record<string, string> }> = ({ companySettings }) => {
  const [logs, setLogs] = useState<any[]>([]);
  const [facets, setFacets] = useState<any>({ users: [], sections: [], actions: [] });
  const [perms, setPerms] = useState<any>({});
  const [filters, setFilters] = useState({ user_name: '', section: '', action: '', date_from: '', date_to: '', code: '' });
  const [showPrint, setShowPrint] = useState(false);

  // Purge state
  const [purgePreset, setPurgePreset] = useState('1m');
  const [purgeRange, setPurgeRange] = useState({ date_from: '', date_to: '' });
  const [purgeCount, setPurgeCount] = useState<number | null>(null);
  const [backupBeforeDelete, setBackupBeforeDelete] = useState(true);

  // Standalone backup state
  const [backupRange, setBackupRange] = useState({ date_from: '', date_to: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => { if (v) qs.set(k, v); });
      const res = await apiFetch(`/api/audit-logs?${qs.toString()}`);
      setLogs((res.logs || []).map((l: any) => ({
        ...l,
        created_at: String(l.created_at || '').slice(0, 19).replace('T', ' '),
        record_ref: [l.entity_code, l.entity_name, l.entity_id ? `#${l.entity_id}` : ''].filter(Boolean).join(' · ') || '—',
      })));
      setFacets(res.facets || { users: [], sections: [], actions: [] });
      setPerms(res.permissions || {});
    } catch (e: any) {
      setError(e.message || 'تعذر تحميل سجل العمليات');
    }
  };

  useEffect(() => { load(); }, []);

  const downloadJsonFile = (obj: any, filename: string) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = async (rowsToExport = logs) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('سجل العمليات', { views: [{ rightToLeft: true }] });
    ws.addRow(AUDIT_COLUMNS.map((c) => c.label));
    ws.getRow(1).font = { bold: true };
    for (const r of rowsToExport) ws.addRow(AUDIT_COLUMNS.map((c) => String(r[c.key] || '')));
    AUDIT_COLUMNS.forEach((c, idx) => { ws.getColumn(idx + 1).width = Math.max(16, c.label.length + 6); });
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `villa-audit-logs-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    apiFetch('/api/audit-logs/event', { method: 'POST', body: JSON.stringify({ action: 'audit_exported_excel', entity_type: 'audit_log', details: `تصدير ${rowsToExport.length} سجل إلى Excel` }) }).catch(() => {});
  };

  const previewPurge = async () => {
    try {
      const res = await apiFetch('/api/audit-logs/purge/preview', {
        method: 'POST',
        body: JSON.stringify({ preset: purgePreset, ...purgeRange }),
      });
      setPurgeCount(res.count);
    } catch (e: any) { setError(e.message); }
  };

  const executePurge = async () => {
    if (purgeCount === null) { await previewPurge(); return; }
    if (!window.confirm(`تأكيد حذف ${purgeCount} سجل عمليات قديم؟ لن تتأثر بيانات البرنامج الأصلية.`)) return;
    try {
      const res = await apiFetch('/api/audit-logs/purge', {
        method: 'POST',
        body: JSON.stringify({ preset: purgePreset, ...purgeRange, create_backup_first: backupBeforeDelete }),
      });
      if (res.backup) downloadJsonFile(res.backup, `villa-audit-backup-before-purge-${new Date().toISOString().slice(0, 10)}.json`);
      setPurgeCount(null);
      setNotice(res.message);
      load();
    } catch (e: any) { setError(e.message); }
  };

  const createBackup = async () => {
    try {
      const res = await apiFetch('/api/audit-logs/backup', { method: 'POST', body: JSON.stringify(backupRange) });
      downloadJsonFile(res, `villa-audit-backup-${new Date().toISOString().slice(0, 10)}.json`);
      setNotice(`تم إنشاء وتنزيل النسخة الاحتياطية (${res.count} سجل)`);
      load();
    } catch (e: any) { setError(e.message); }
  };

  const restoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiFetch('/api/audit-logs/restore', { method: 'POST', body: JSON.stringify({ rows: parsed.rows || [] }) });
      setNotice(res.message);
      load();
    } catch (err: any) {
      setError(err.message || 'تعذر قراءة ملف النسخة الاحتياطية');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><History className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">سجل العمليات</h1>
            <p className="text-xs text-slate-500 font-bold">توثيق غير قابل للتعديل لجميع العمليات · نسخ احتياطي واستعادة مستقلة · إدارة وحذف السجلات القديمة</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {perms.print && (
            <button type="button" onClick={() => {
              apiFetch('/api/audit-logs/event', { method: 'POST', body: JSON.stringify({ action: 'audit_printed', entity_type: 'audit_log', details: `معاينة طباعة ${logs.length} سجل` }) }).catch(() => {});
              setShowPrint(true);
            }} className="px-3.5 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black inline-flex items-center gap-1.5 cursor-pointer">
              <Printer className="w-4 h-4" /> طباعة A4 / PDF
            </button>
          )}
          {perms.export && (
            <button type="button" onClick={() => exportExcel()} className="px-3.5 py-2 rounded-xl bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <FileSpreadsheet className="w-4 h-4" /> تصدير Excel
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{error}</span><button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</span><button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 grid grid-cols-2 md:grid-cols-7 gap-2">
        <select value={filters.user_name} onChange={(e) => setFilters({ ...filters, user_name: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
          <option value="">كل المستخدمين</option>
          {(facets.users || []).map((u: string) => <option key={u} value={u}>{u}</option>)}
        </select>
        <select value={filters.section} onChange={(e) => setFilters({ ...filters, section: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
          <option value="">كل الأقسام</option>
          {(facets.sections || []).map((s: string) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
          <option value="">كل العمليات</option>
          {(facets.actions || []).map((a: string) => <option key={a} value={a}>{a}</option>)}
        </select>
        <input type="date" value={filters.date_from} onChange={(e) => setFilters({ ...filters, date_from: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
        <input type="date" value={filters.date_to} onChange={(e) => setFilters({ ...filters, date_to: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
        <input value={filters.code} onChange={(e) => setFilters({ ...filters, code: e.target.value })} placeholder="رقم العقار أو الطلب..." className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
        <button type="button" onClick={load} className="px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black inline-flex items-center justify-center gap-1 cursor-pointer"><Search className="w-3.5 h-3.5" /> بحث</button>
      </div>

      {/* Backup/Restore & Purge Panels */}
      {(perms.backup || perms.restore || perms.delete) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {(perms.backup || perms.restore) && (
            <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-2.5">
              <div className="font-black text-[#142840]">النسخ الاحتياطي والاستعادة المستقلة لسجل العمليات</div>
              <div className="flex flex-wrap items-center gap-2">
                <input type="date" value={backupRange.date_from} onChange={(e) => setBackupRange({ ...backupRange, date_from: e.target.value })} className="px-2.5 py-1.5 rounded-xl border" />
                <span>إلى</span>
                <input type="date" value={backupRange.date_to} onChange={(e) => setBackupRange({ ...backupRange, date_to: e.target.value })} className="px-2.5 py-1.5 rounded-xl border" />
                {perms.backup && (
                  <button type="button" onClick={createBackup} className="px-3 py-1.5 rounded-xl bg-[#142840] text-white font-bold inline-flex items-center gap-1 cursor-pointer"><Download className="w-3.5 h-3.5 text-[#D4AD58]" /> تنزيل نسخة قابلة للاستعادة</button>
                )}
                {perms.restore && (
                  <label className="px-3 py-1.5 rounded-xl border border-[#D4AD58] bg-[#FFFDF7] text-[#142840] font-black inline-flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> استعادة من ملف (دون تكرار)
                    <input type="file" accept=".json" onChange={restoreBackupFile} className="hidden" />
                  </label>
                )}
              </div>
            </div>
          )}

          {perms.delete && (
            <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-2.5">
              <div className="font-black text-[#142840]">حذف السجلات القديمة (دون التأثير على بيانات البرنامج)</div>
              <div className="flex flex-wrap items-center gap-2">
                <select value={purgePreset} onChange={(e) => { setPurgePreset(e.target.value); setPurgeCount(null); }} className="px-2.5 py-1.5 rounded-xl border">
                  <option value="1m">أقدم من شهر</option>
                  <option value="3m">أقدم من 3 أشهر</option>
                  <option value="6m">أقدم من 6 أشهر</option>
                  <option value="1y">أقدم من سنة</option>
                  <option value="custom">فترة زمنية مخصصة</option>
                </select>
                {purgePreset === 'custom' && (
                  <>
                    <input type="date" value={purgeRange.date_from} onChange={(e) => setPurgeRange({ ...purgeRange, date_from: e.target.value })} className="px-2 py-1.5 rounded-xl border" />
                    <input type="date" value={purgeRange.date_to} onChange={(e) => setPurgeRange({ ...purgeRange, date_to: e.target.value })} className="px-2 py-1.5 rounded-xl border" />
                  </>
                )}
                <button type="button" onClick={previewPurge} className="px-3 py-1.5 rounded-xl border font-bold cursor-pointer">معاينة العدد</button>
                <button type="button" onClick={executePurge} className="px-3 py-1.5 rounded-xl bg-red-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /> حذف</button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                  <input type="checkbox" checked={backupBeforeDelete} onChange={(e) => setBackupBeforeDelete(e.target.checked)} />
                  إنشاء نسخة احتياطية قبل الحذف
                </label>
                {purgeCount !== null && <span className="font-black text-red-700">عدد السجلات المطابقة للحذف: {purgeCount}</span>}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Logs Table */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] overflow-x-auto">
        <table className="w-full text-right border-collapse">
          <thead>
            <tr className="bg-[#142840] text-[#F3D78D]">
              {AUDIT_COLUMNS.map((c) => <th key={c.key} className="p-2.5 font-black whitespace-nowrap">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr><td colSpan={AUDIT_COLUMNS.length} className="p-6 text-center text-slate-500 font-bold">لا توجد سجلات مطابقة.</td></tr>
            ) : logs.map((l) => (
              <tr key={l.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="p-2.5 font-bold text-[#142840] whitespace-nowrap">{l.user_name}</td>
                <td className="p-2.5 whitespace-nowrap" dir="ltr">{l.created_at}</td>
                <td className="p-2.5 whitespace-nowrap">{l.section}</td>
                <td className="p-2.5 font-bold whitespace-nowrap">{l.action}</td>
                <td className="p-2.5 whitespace-nowrap">{l.record_ref}</td>
                <td className="p-2.5 max-w-[180px] truncate" title={l.old_value}>{l.old_value || '—'}</td>
                <td className="p-2.5 max-w-[180px] truncate" title={l.new_value}>{l.new_value || '—'}</td>
                <td className="p-2.5">{l.details || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ReportPrintModal
        open={showPrint}
        onClose={() => setShowPrint(false)}
        title="تقرير سجل العمليات"
        columns={AUDIT_COLUMNS}
        rows={logs}
        filterSummary={[filters.user_name, filters.section, filters.action, filters.code].filter(Boolean).join(' | ')}
        companySettings={companySettings}
      />
    </div>
  );
};
