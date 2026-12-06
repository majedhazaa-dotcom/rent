import React, { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  FileCheck, Plus, RefreshCw, Search, Printer, FileSpreadsheet, Trash2, Edit3, History, Bell, Paperclip, X, AlertTriangle, CheckCircle2,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { REMINDER_DAY_PRESETS } from '../../shared/govRenewalsHelpers.js';
import { ReportPrintModal } from './ReportPrintModal';

const COLOR_BADGE: Record<string, string> = {
  green: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  yellow: 'bg-amber-100 text-amber-900 border-amber-300',
  red: 'bg-red-100 text-red-800 border-red-300',
  dark_red: 'bg-red-900 text-white border-red-950',
};

const PRINT_COLS = [
  { key: 'title', label: 'اسم المعاملة', type: 'text' },
  { key: 'type_name', label: 'نوع المعاملة', type: 'text' },
  { key: 'reference_number', label: 'الرقم المرجعي', type: 'text' },
  { key: 'issue_date', label: 'تاريخ الإصدار', type: 'date' },
  { key: 'expiry_date', label: 'تاريخ الانتهاء', type: 'date' },
  { key: 'days_remaining', label: 'الأيام المتبقية', type: 'number' },
  { key: 'status_label', label: 'الحالة', type: 'text' },
  { key: 'assigned_names_str', label: 'المسؤولون', type: 'text' },
  { key: 'supervisor_name', label: 'المدير المشرف', type: 'text' },
];

export const GovRenewalsView: React.FC<{ companySettings: Record<string, string> }> = ({ companySettings }) => {
  const [meta, setMeta] = useState<any>({ types: [], users: [], permissions: {} });
  const [items, setItems] = useState<any[]>([]);
  const [counters, setCounters] = useState<any>({ total: 0, valid: 0, expiring: 0, expired: 0 });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'green' | 'expiring' | 'dark_red'>('all');
  const [typeFilter, setTypeFilter] = useState('');
  const [sortBy, setSortBy] = useState<'expiry_date' | 'type_name' | 'supervisor_name'>('expiry_date');

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<any>({
    title: '', type_id: '', reference_number: '', issue_date: '', expiry_date: '',
    assigned_user_ids: [] as number[], supervisor_user_id: '', reminder_days: [30, 14, 7, 3, 1],
    yellow_days: 30, red_days: 7, notes: '', attachments_json: [] as any[],
  });
  const [customReminderDay, setCustomReminderDay] = useState('');

  const [renewTarget, setRenewTarget] = useState<any>(null);
  const [renewForm, setRenewForm] = useState({ new_issue_date: '', new_expiry_date: '', notes: '', new_attachments: [] as any[] });
  const [historyModal, setHistoryModal] = useState<{ title: string; rows: any[] } | null>(null);
  const [showTypesModal, setShowTypesModal] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [showPrint, setShowPrint] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    setError('');
    try {
      const [m, d] = await Promise.all([apiFetch('/api/gov-renewals/meta'), apiFetch('/api/gov-renewals')]);
      setMeta(m);
      setItems((d.items || []).map((t: any) => ({ ...t, assigned_names_str: (t.assigned_names || []).join('، ') })));
      setCounters(d.counters || { total: 0, valid: 0, expiring: 0, expired: 0 });
    } catch (e: any) { setError(e.message || 'تعذر تحميل المعاملات الحكومية'); }
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    return items
      .filter((t) => {
        if (statusFilter === 'green' && t.status_color !== 'green') return false;
        if (statusFilter === 'expiring' && !['yellow', 'red'].includes(t.status_color)) return false;
        if (statusFilter === 'dark_red' && t.status_color !== 'dark_red') return false;
        if (typeFilter && String(t.type_id) !== typeFilter) return false;
        const q = search.trim().toLowerCase();
        if (q && !`${t.title} ${t.reference_number} ${t.type_name} ${t.assigned_names_str} ${t.supervisor_name}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => String(a[sortBy] || '').localeCompare(String(b[sortBy] || '')));
  }, [items, statusFilter, typeFilter, search, sortBy]);

  const handleFileAttach = async (files: FileList | null, target: 'form' | 'renew') => {
    if (!files?.length) return;
    const added: any[] = [];
    for (const f of Array.from(files)) {
      const dataUrl = await new Promise<string>((resolve) => {
        const rd = new FileReader();
        rd.onload = () => resolve(String(rd.result || ''));
        rd.readAsDataURL(f);
      });
      added.push({ name: f.name, mime: f.type, data_url: dataUrl, uploaded_at: new Date().toISOString().slice(0, 10) });
    }
    if (target === 'form') setForm({ ...form, attachments_json: [...(form.attachments_json || []), ...added] });
    else setRenewForm({ ...renewForm, new_attachments: [...(renewForm.new_attachments || []), ...added] });
  };

  const saveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (editingId) await apiFetch(`/api/gov-renewals/${editingId}`, { method: 'PUT', body: JSON.stringify(form) });
      else await apiFetch('/api/gov-renewals', { method: 'POST', body: JSON.stringify(form) });
      setShowForm(false);
      setEditingId(null);
      setNotice('تم حفظ المعاملة الحكومية بنجاح');
      load();
    } catch (err: any) { setError(err.message); }
  };

  const submitRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;
    try {
      const res = await apiFetch(`/api/gov-renewals/${renewTarget.id}/renew`, { method: 'POST', body: JSON.stringify(renewForm) });
      setRenewTarget(null);
      setNotice(res.message);
      load();
    } catch (err: any) { setError(err.message); }
  };

  const openHistory = async (t: any) => {
    try {
      const rows = await apiFetch(`/api/gov-renewals/${t.id}/history`);
      setHistoryModal({ title: t.title, rows });
    } catch (err: any) { setError(err.message); }
  };

  const exportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('المعاملات الحكومية', { views: [{ rightToLeft: true }] });
    ws.addRow(PRINT_COLS.map((c) => c.label));
    ws.getRow(1).font = { bold: true };
    for (const r of filtered) {
      ws.addRow(PRINT_COLS.map((c) => c.type === 'number' && typeof r[c.key] === 'number' ? Number(r[c.key]) : String(r[c.key] || '')));
    }
    PRINT_COLS.forEach((c, idx) => { ws.getColumn(idx + 1).width = Math.max(15, c.label.length + 6); });
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `villa-gov-renewals-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><FileCheck className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">المعاملات الحكومية والتجديدات</h1>
            <p className="text-xs text-slate-500 font-bold">تتبع التراخيص والإقامات · تذكيرات متعددة · حالات ملونة وتجديد مع أرشفة السجل السابق</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowTypesModal(true)} className="px-3 py-2 rounded-xl border border-[#CDD5E0] bg-white font-bold cursor-pointer">أنواع المعاملات</button>
          {meta.permissions?.print_export && (
            <>
              <button type="button" onClick={() => setShowPrint(true)} className="px-3 py-2 rounded-xl border border-[#CDD5E0] bg-white font-bold inline-flex items-center gap-1 cursor-pointer"><Printer className="w-4 h-4" /> طباعة A4</button>
              <button type="button" onClick={exportExcel} className="px-3 py-2 rounded-xl bg-emerald-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"><FileSpreadsheet className="w-4 h-4" /> Excel</button>
            </>
          )}
          {meta.permissions?.add && (
            <button type="button" onClick={() => {
              setEditingId(null);
              setForm({
                title: '', type_id: meta.types?.[0]?.id || '', reference_number: '', issue_date: '', expiry_date: '',
                assigned_user_ids: [], supervisor_user_id: '', reminder_days: [30, 14, 7, 3, 1],
                yellow_days: 30, red_days: 7, notes: '', attachments_json: [],
              });
              setShowForm(true);
            }} className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black inline-flex items-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> إضافة معاملة
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{error}</span><button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</span><button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}

      {/* Counters */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {([
          ['all', 'إجمالي المعاملات', counters.total, 'border-[#CDD5E0] bg-white'],
          ['green', 'سارية (أخضر)', counters.valid, 'border-emerald-300 bg-emerald-50'],
          ['expiring', 'قريبة من الانتهاء (أصفر/أحمر)', counters.expiring, 'border-amber-300 bg-amber-50'],
          ['dark_red', 'منتهية (أحمر داكن)', counters.expired, 'border-red-900 bg-red-900 text-white'],
        ] as const).map(([k, lbl, val, cls]) => (
          <button key={k} type="button" onClick={() => setStatusFilter(k)} className={`p-3.5 rounded-2xl border text-right cursor-pointer ${cls} ${statusFilter === k ? 'ring-2 ring-[#D4AD58]' : ''}`}>
            <div className="text-2xl font-black">{val}</div>
            <div className="font-bold mt-0.5">{lbl}</div>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-3 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم أو الرقم المرجعي أو الموظف..." className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-[#CDD5E0]" />
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-1.5 rounded-xl border border-[#CDD5E0]">
          <option value="">كل الأنواع</option>
          {(meta.types || []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="px-3 py-1.5 rounded-xl border border-[#CDD5E0]">
          <option value="expiry_date">ترتيب: تاريخ الانتهاء</option>
          <option value="type_name">ترتيب: نوع المعاملة</option>
          <option value="supervisor_name">ترتيب: المدير المشرف</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] overflow-x-auto">
        <table className="w-full text-right border-collapse">
          <thead>
            <tr className="bg-[#142840] text-[#F3D78D]">
              <th className="p-2.5">المعاملة / الترخيص</th>
              <th className="p-2.5">النوع</th>
              <th className="p-2.5">الرقم</th>
              <th className="p-2.5">الانتهاء</th>
              <th className="p-2.5">المتبقي</th>
              <th className="p-2.5">الحالة</th>
              <th className="p-2.5">المسؤولون والمشرف</th>
              <th className="p-2.5">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={8} className="p-6 text-center text-slate-500 font-bold">لا توجد معاملات حكومية مسجلة.</td></tr>
            ) : filtered.map((t) => (
              <tr key={t.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="p-2.5 font-black text-[#142840]">{t.title}</td>
                <td className="p-2.5">{t.type_name || '—'}</td>
                <td className="p-2.5 font-mono" dir="ltr">{t.reference_number || '—'}</td>
                <td className="p-2.5" dir="ltr">{t.expiry_date}</td>
                <td className="p-2.5 font-black">{t.days_remaining !== null ? (t.days_remaining < 0 ? `منتهية منذ ${Math.abs(t.days_remaining)} يوم` : `${t.days_remaining} يوم`) : '—'}</td>
                <td className="p-2.5"><span className={`px-2 py-0.5 rounded border font-bold ${COLOR_BADGE[t.status_color]}`}>{t.status_label}</span></td>
                <td className="p-2.5">{t.assigned_names_str || '—'} {t.supervisor_name ? `(مشرف: ${t.supervisor_name})` : ''}</td>
                <td className="p-2.5 flex flex-wrap gap-1">
                  {meta.permissions?.renew && (
                    <button type="button" onClick={() => { setRenewTarget(t); setRenewForm({ new_issue_date: new Date().toISOString().slice(0, 10), new_expiry_date: '', notes: '', new_attachments: [] }); }}
                      className="px-2.5 py-1 rounded-lg bg-[#D4AD58] text-[#142840] font-black inline-flex items-center gap-1 cursor-pointer">
                      <RefreshCw className="w-3 h-3" /> تم التجديد
                    </button>
                  )}
                  <button type="button" onClick={() => openHistory(t)} className="px-2 py-1 rounded-lg border font-bold inline-flex items-center gap-1 cursor-pointer" title="سجل التجديدات"><History className="w-3 h-3" /></button>
                  {meta.permissions?.edit && (
                    <button type="button" onClick={() => { setEditingId(t.id); setForm({ ...t }); setShowForm(true); }} className="px-2 py-1 rounded-lg border font-bold cursor-pointer"><Edit3 className="w-3 h-3" /></button>
                  )}
                  {meta.permissions?.delete && (
                    <button type="button" onClick={async () => { if (window.confirm('حذف هذه المعاملة؟')) { await apiFetch(`/api/gov-renewals/${t.id}`, { method: 'DELETE' }); load(); } }} className="px-2 py-1 rounded-lg border text-red-600 cursor-pointer"><Trash2 className="w-3 h-3" /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add/Edit Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form onSubmit={saveTx} className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-3">
            <div className="flex justify-between items-center font-black text-base text-[#142840]">
              <span>{editingId ? 'تعديل معاملة حكومية' : 'إضافة معاملة حكومية جديدة'}</span>
              <button type="button" onClick={() => setShowForm(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="اسم المعاملة أو الترخيص *" className="md:col-span-2 px-3 py-2 rounded-xl border" />
              <select value={form.type_id || ''} onChange={(e) => setForm({ ...form, type_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                <option value="">نوع المعاملة</option>
                {(meta.types || []).filter((t: any) => t.is_active !== false).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <input value={form.reference_number} onChange={(e) => setForm({ ...form, reference_number: e.target.value })} placeholder="رقم المعاملة / الترخيص (اختياري)" className="px-3 py-2 rounded-xl border" />
              <div>
                <label className="font-bold block mb-1">تاريخ الإصدار</label>
                <input type="date" value={form.issue_date} onChange={(e) => setForm({ ...form, issue_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" dir="ltr" />
              </div>
              <div>
                <label className="font-bold block mb-1">تاريخ الانتهاء *</label>
                <input required type="date" value={form.expiry_date} onChange={(e) => setForm({ ...form, expiry_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" dir="ltr" />
              </div>
              <div>
                <label className="font-bold block mb-1">بداية اللون الأصفر (قبل كم يوم)</label>
                <input type="number" min={1} value={form.yellow_days} onChange={(e) => setForm({ ...form, yellow_days: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border" />
              </div>
              <div>
                <label className="font-bold block mb-1">بداية اللون الأحمر العاجل (قبل كم يوم)</label>
                <input type="number" min={0} value={form.red_days} onChange={(e) => setForm({ ...form, red_days: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border" />
              </div>
              {meta.permissions?.assign && (
                <div>
                  <label className="font-bold block mb-1">المدير المشرف</label>
                  <select value={form.supervisor_user_id || ''} onChange={(e) => setForm({ ...form, supervisor_user_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border">
                    <option value="">اختر المدير المشرف...</option>
                    {(meta.users || []).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                  </select>
                </div>
              )}
            </div>

            {meta.permissions?.assign && (
              <div>
                <div className="font-bold mb-1">الموظفون المسؤولون عن المتابعة:</div>
                <div className="flex flex-wrap gap-2 bg-slate-50 p-2 rounded-xl border">
                  {(meta.users || []).map((u: any) => (
                    <label key={u.id} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border font-bold cursor-pointer">
                      <input type="checkbox" checked={(form.assigned_user_ids || []).includes(u.id)} onChange={() => setForm({
                        ...form,
                        assigned_user_ids: (form.assigned_user_ids || []).includes(u.id) ? form.assigned_user_ids.filter((x: number) => x !== u.id) : [...(form.assigned_user_ids || []), u.id],
                      })} />
                      {u.full_name}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {meta.permissions?.reminders && (
              <div className="space-y-1.5">
                <div className="font-bold">التذكيرات قبل الانتهاء (أيام):</div>
                <div className="flex flex-wrap gap-1.5 items-center">
                  {REMINDER_DAY_PRESETS.map((d: number) => (
                    <label key={d} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 font-bold cursor-pointer">
                      <input type="checkbox" checked={(form.reminder_days || []).includes(d)} onChange={() => setForm({
                        ...form,
                        reminder_days: (form.reminder_days || []).includes(d) ? form.reminder_days.filter((x: number) => x !== d) : [...(form.reminder_days || []), d],
                      })} />
                      {d} يوم
                    </label>
                  ))}
                  <input type="number" min={1} value={customReminderDay} onChange={(e) => setCustomReminderDay(e.target.value)} placeholder="مخصص..." className="w-20 px-2 py-1 rounded border" />
                  <button type="button" onClick={() => {
                    const n = Number(customReminderDay);
                    if (n > 0 && !(form.reminder_days || []).includes(n)) setForm({ ...form, reminder_days: [...(form.reminder_days || []), n] });
                    setCustomReminderDay('');
                  }} className="px-2.5 py-1 rounded bg-[#142840] text-white font-bold cursor-pointer">+</button>
                </div>
              </div>
            )}

            <div>
              <label className="font-bold block mb-1">المرفقات (PDF / صور)</label>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#CDD5E0] bg-slate-50 font-bold cursor-pointer">
                <Paperclip className="w-3.5 h-3.5" /> إرفاق ملفات
                <input type="file" multiple accept="image/*,.pdf" onChange={(e) => handleFileAttach(e.target.files, 'form')} className="hidden" />
              </label>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {(form.attachments_json || []).map((a: any, i: number) => (
                  <span key={i} className="px-2 py-0.5 rounded bg-slate-100 font-bold inline-flex items-center gap-1">
                    {a.name} <button type="button" onClick={() => setForm({ ...form, attachments_json: form.attachments_json.filter((_: any, idx: number) => idx !== i) })} className="text-red-600 cursor-pointer">×</button>
                  </span>
                ))}
              </div>
            </div>

            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="ملاحظات..." rows={2} className="w-full p-2.5 rounded-xl border" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="px-3 py-2 rounded-xl border cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      {/* Renew Modal */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form onSubmit={submitRenew} className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-md p-5 space-y-3">
            <div className="font-black text-base text-[#142840]">تجديد: {renewTarget.title}</div>
            <div><label className="font-bold block mb-1">تاريخ الإصدار الجديد</label><input type="date" value={renewForm.new_issue_date} onChange={(e) => setRenewForm({ ...renewForm, new_issue_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" dir="ltr" /></div>
            <div><label className="font-bold block mb-1">تاريخ الانتهاء الجديد *</label><input required type="date" value={renewForm.new_expiry_date} onChange={(e) => setRenewForm({ ...renewForm, new_expiry_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" dir="ltr" /></div>
            <input value={renewForm.notes} onChange={(e) => setRenewForm({ ...renewForm, notes: e.target.value })} placeholder="ملاحظات التجديد..." className="w-full px-3 py-2 rounded-xl border" />
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border bg-slate-50 font-bold cursor-pointer">
              <Paperclip className="w-3.5 h-3.5" /> إرفاق مستند التجديد
              <input type="file" multiple accept="image/*,.pdf" onChange={(e) => handleFileAttach(e.target.files, 'renew')} className="hidden" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRenewTarget(null)} className="px-3 py-2 rounded-xl border cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer">تأكيد التجديد</button>
            </div>
          </form>
        </div>
      )}

      {/* Renewal History Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-xl p-5 space-y-3 max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center font-black text-base text-[#142840]">
              <span>سجل التجديدات السابقة: {historyModal.title}</span>
              <button type="button" onClick={() => setHistoryModal(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            {historyModal.rows.length === 0 ? <div className="text-slate-500">لا توجد تجديدات سابقة مسجلة.</div> : historyModal.rows.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-slate-50 border space-y-1">
                <div className="font-bold">من {h.old_expiry_date} ← إلى {h.new_expiry_date}</div>
                <div className="text-slate-500">بواسطة: {h.renewed_by_name || '—'} · {String(h.renewed_at || '').slice(0, 16).replace('T', ' ')}</div>
                {h.notes && <div>{h.notes}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Types Manager Modal */}
      {showTypesModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-md p-5 space-y-3">
            <div className="flex justify-between items-center font-black text-base text-[#142840]">
              <span>أنواع المعاملات الحكومية</span>
              <button type="button" onClick={() => setShowTypesModal(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex gap-2">
              <input value={newTypeName} onChange={(e) => setNewTypeName(e.target.value)} placeholder="إضافة نوع معاملة جديد..." className="flex-1 px-3 py-1.5 rounded-xl border" />
              <button type="button" onClick={async () => { if (!newTypeName.trim()) return; await apiFetch('/api/gov-renewals/types', { method: 'POST', body: JSON.stringify({ name: newTypeName.trim() }) }); setNewTypeName(''); load(); }} className="px-3 py-1.5 rounded-xl bg-[#142840] text-white font-bold cursor-pointer">إضافة</button>
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {(meta.types || []).map((t: any) => (
                <div key={t.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border">
                  <span className="font-bold">{t.name}</span>
                  <button type="button" onClick={async () => { await apiFetch(`/api/gov-renewals/types/${t.id}`, { method: 'PUT', body: JSON.stringify({ is_active: t.is_active === false }) }); load(); }} className="text-xs font-bold px-2 py-0.5 rounded border bg-white cursor-pointer">{t.is_active === false ? 'تفعيل' : 'تعطيل'}</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ReportPrintModal
        open={showPrint}
        onClose={() => setShowPrint(false)}
        title="تقرير المعاملات الحكومية والتجديدات"
        columns={PRINT_COLS}
        rows={filtered}
        filterSummary={search}
        companySettings={companySettings}
      />
    </div>
  );
};

export const GovRenewalsHomeAlert: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const [reminders, setReminders] = useState<any[]>([]);
  useEffect(() => {
    apiFetch('/api/gov-renewals').then((r) => setReminders(r.reminders || [])).catch(() => {});
  }, []);
  if (!reminders.length) return null;
  return (
    <div className="mb-4 p-3 rounded-2xl bg-[#FFFDF7] border-2 border-[#D4AD58] flex flex-wrap items-center justify-between gap-2 text-xs" dir="rtl">
      <div className="flex items-center gap-2 font-black text-[#142840]">
        <Bell className="w-4 h-4 text-[#D4AD58]" />
        <span>تذكير معاملات حكومية ({reminders.length}): {reminders.slice(0, 3).map((r) => `${r.title} (${r.status_label})`).join(' · ')}</span>
      </div>
      <button type="button" onClick={onOpen} className="px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">عرض المعاملات</button>
    </div>
  );
};
