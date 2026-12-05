import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardList, PlusCircle, ShieldCheck, CalendarClock, FileText, Archive, Search, Eye, Edit3, MessageCircle,
  Printer, Copy, Filter, RotateCcw, Bell,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { GOVERNORATES, KUWAIT_LOCATIONS } from '../../shared/constants.js';
import { REQUEST_STATUSES, APPROVAL_STATUSES, REQUEST_SOURCE_TYPES, approvalStatusLabel } from '../../shared/requestRules.js';
import { usePropertyTypes } from '../utils/propertyTypes';
import { ClientRequestForm } from './requests/ClientRequestForm';
import { ClientRequestDetail, DetailTab } from './requests/ClientRequestDetail';
import {
  INPUT_CLS, LABEL_CLS, BTN_LIGHT, BTN_GOLD, STATUS_BADGE, APPROVAL_BADGE,
  fmtNum, fmtDate, budgetText, areaRangeText, areasText, typeLabel, printRequestText,
} from './requests/requestUi';

type TabKey = 'all' | 'new' | 'pending' | 'followup' | 'drafts' | 'closed';

const TABS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: 'all', label: 'جميع الطلبات', icon: <ClipboardList className="w-4 h-4" /> },
  { key: 'new', label: 'إدخال طلب جديد', icon: <PlusCircle className="w-4 h-4" /> },
  { key: 'pending', label: 'الطلبات بانتظار الاعتماد', icon: <ShieldCheck className="w-4 h-4" /> },
  { key: 'followup', label: 'الطلبات المطلوب متابعتها', icon: <CalendarClock className="w-4 h-4" /> },
  { key: 'drafts', label: 'المسودات', icon: <FileText className="w-4 h-4" /> },
  { key: 'closed', label: 'الطلبات المنفذة والملغاة', icon: <Archive className="w-4 h-4" /> },
];

const COUNTERS: { key: string; label: string }[] = [
  { key: 'total', label: 'إجمالي الطلبات' },
  { key: 'active', label: 'الطلبات النشطة' },
  { key: 'negotiating', label: 'قيد التفاوض' },
  { key: 'pending_approval', label: 'بانتظار الاعتماد' },
  { key: 'needs_followup', label: 'مطلوب متابعتها' },
  { key: 'with_matches', label: 'توجد لها مطابقات' },
  { key: 'without_matches', label: 'دون مطابقات' },
  { key: 'paused', label: 'المتوقفة' },
  { key: 'fulfilled', label: 'المنفذة' },
  { key: 'cancelled', label: 'الملغاة' },
];

const EMPTY_FILTERS = {
  q: '', operation: '', type: '', gov: '', area: '', areaMin: '', areaMax: '', budgetMin: '', budgetMax: '',
  source: '', staff: '', status: '', approval: '', createdFrom: '', createdTo: '', updatedFrom: '', updatedTo: '',
  matches: '', stale30: false,
};

const counterPredicate = (key: string) => (r: any) => {
  switch (key) {
    case 'total': return true;
    case 'active': return r.status === 'active';
    case 'negotiating': return ['negotiating', 'matched'].includes(r.status);
    case 'pending_approval': return ['pending', 'needs_info'].includes(r.approval_status);
    case 'needs_followup': return r.needs_followup;
    case 'with_matches': return r.matches_count > 0;
    case 'without_matches': return r.matches_count === 0 && ['active', 'negotiating'].includes(r.status) && r.approval_status === 'approved';
    case 'paused': return r.status === 'paused';
    case 'fulfilled': return ['fulfilled', 'closed'].includes(r.status);
    case 'cancelled': return r.status === 'cancelled';
    default: return true;
  }
};

export const ClientRequestsView: React.FC<{ user: any; companySettings: Record<string, string>; onOpenProperty?: (id: number) => void }> = ({ user, companySettings, onOpenProperty }) => {
  const propertyTypes = usePropertyTypes();
  const [tab, setTab] = useState<TabKey>('all');
  const [meta, setMeta] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [counters, setCounters] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [counterKey, setCounterKey] = useState('');
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS });
  const [showFilters, setShowFilters] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [copyFromId, setCopyFromId] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [formDirty, setFormDirty] = useState(false);
  const [detail, setDetail] = useState<{ id: number; tab: DetailTab } | null>(null);

  const load = () => {
    setLoading(true);
    Promise.all([apiFetch('/api/client-requests'), meta ? Promise.resolve(meta) : apiFetch('/api/client-requests/meta')])
      .then(([list, m]) => { setItems(list.items || []); setCounters(list.counters || {}); setMeta(m); setError(''); })
      .catch((e) => setError(e.message || 'تعذر تحميل الطلبات'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const switchTab = (next: TabKey) => {
    if (tab === 'new' && formDirty && next !== 'new' && !window.confirm('توجد بيانات غير محفوظة في نموذج الطلب. هل تريد المغادرة دون حفظ؟')) return;
    if (next === 'new') { setEditId(null); setCopyFromId(null); setFormKey((k) => k + 1); }
    setFormDirty(false);
    setCounterKey('');
    setTab(next);
  };

  const openEdit = (id: number) => { setDetail(null); setCopyFromId(null); setEditId(id); setFormKey((k) => k + 1); setTab('new'); };
  const openCopy = (id: number) => { setDetail(null); setEditId(null); setCopyFromId(id); setFormKey((k) => k + 1); setTab('new'); };

  const quickShare = async (id: number, kind: 'whatsapp' | 'print') => {
    try {
      const res = await apiFetch(`/api/client-requests/${id}/share`);
      if (kind === 'print') printRequestText('طلب عميل', res.text);
      else window.open(`https://wa.me/?text=${encodeURIComponent(res.text)}`, '_blank', 'noopener,noreferrer');
    } catch (e: any) { setError(e.message); }
  };

  const f = filters;
  const setF = (patch: Partial<typeof EMPTY_FILTERS>) => setFilters((p) => ({ ...p, ...patch }));

  const visible = useMemo(() => {
    let list = items;
    if (tab === 'drafts') list = list.filter((r) => Number(r.is_draft) === 1);
    else {
      list = list.filter((r) => Number(r.is_draft) !== 1);
      if (tab === 'pending') list = list.filter((r) => ['pending', 'needs_info', 'rejected'].includes(r.approval_status));
      if (tab === 'followup') list = list.filter((r) => r.needs_followup);
      if (tab === 'closed') list = list.filter((r) => ['fulfilled', 'cancelled', 'closed'].includes(r.status));
    }
    if (counterKey) list = list.filter(counterPredicate(counterKey));
    const q = f.q.trim();
    const num = (v: string) => (v ? Number(v.replace(/,/g, '')) : null);
    return list.filter((r) => {
      if (q && !(String(r.request_code || '').toLowerCase().includes(q.toLowerCase()) || String(r.client_name || '').includes(q) || String(r.client_phone || '').includes(q))) return false;
      if (f.operation && r.operation_type !== f.operation) return false;
      if (f.type && r.property_type !== f.type) return false;
      if (f.gov && Number(r.all_kuwait) !== 1 && !(r.preferred_governorates || []).includes(f.gov) && !(r.preferred_areas || []).some((a: string) => ((KUWAIT_LOCATIONS as any)[f.gov] || []).includes(a))) return false;
      if (f.area && Number(r.all_kuwait) !== 1 && !(r.preferred_areas || []).includes(f.area)) return false;
      const aMin = num(f.areaMin); const aMax = num(f.areaMax);
      if (aMin !== null && r.max_area_sqm && Number(r.max_area_sqm) < aMin) return false;
      if (aMax !== null && r.min_area_sqm && Number(r.min_area_sqm) > aMax) return false;
      const bMin = num(f.budgetMin); const bMax = num(f.budgetMax);
      if (bMin !== null && r.budget_mode !== 'open' && r.budget_max && Number(r.budget_max) < bMin) return false;
      if (bMax !== null && r.budget_mode !== 'open' && r.budget_min && Number(r.budget_min) > bMax) return false;
      if (f.source && r.source_type !== f.source) return false;
      if (f.staff && String(r.assigned_staff_id) !== f.staff) return false;
      if (f.status && r.status !== f.status) return false;
      if (f.approval && r.approval_status !== f.approval) return false;
      const created = String(r.created_at || '').slice(0, 10);
      const updated = String(r.updated_at || '').slice(0, 10);
      if (f.createdFrom && created < f.createdFrom) return false;
      if (f.createdTo && created > f.createdTo) return false;
      if (f.updatedFrom && updated < f.updatedFrom) return false;
      if (f.updatedTo && updated > f.updatedTo) return false;
      if (f.matches === 'with' && !(r.matches_count > 0)) return false;
      if (f.matches === 'without' && r.matches_count > 0) return false;
      if (f.stale30 && !(r.days_since_update >= 30)) return false;
      return true;
    });
  }, [items, tab, counterKey, filters]);

  const myDue = items.filter((r) => r.needs_followup && Number(r.is_draft) !== 1);
  const tabCount = (k: TabKey) => {
    if (k === 'pending') return items.filter((r) => Number(r.is_draft) !== 1 && ['pending', 'needs_info', 'rejected'].includes(r.approval_status)).length;
    if (k === 'followup') return myDue.length;
    if (k === 'drafts') return counters.drafts || 0;
    if (k === 'closed') return (counters.fulfilled || 0) + (counters.cancelled || 0);
    if (k === 'all') return counters.total || 0;
    return null;
  };

  return (
    <div className="space-y-4" dir="rtl">
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><ClipboardList className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">طلبات عملاء المكتب</h1>
            <p className="text-xs text-slate-500 font-bold">إدارة طلبات الشراء والاستئجار وربطها بالمطابقة والمتابعة</p>
          </div>
        </div>
        {meta?.is_office_partner && <span className="px-3 py-1 rounded-xl bg-[#F3D78D]/40 border border-[#D4AD58] text-[#142840] text-xs font-bold">حساب مكتب متعاون — تظهر طلبات مكتبك فقط</span>}
      </div>

      {/* Internal tabs */}
      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const active = tab === t.key;
          const count = tabCount(t.key);
          return (
            <button key={t.key} type="button" onClick={() => switchTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold cursor-pointer border ${active ? 'bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] border-[#D4AD58] shadow' : 'bg-white text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'}`}>
              <span className={active ? 'text-[#142840]' : 'text-[#D4AD58]'}>{t.icon}</span>
              {t.key === 'new' && editId ? 'تعديل الطلب' : t.label}
              {count !== null && count > 0 && <span className={`px-1.5 rounded-full text-[10px] ${active ? 'bg-[#142840] text-[#F3D78D]' : 'bg-[#F3F4F6]'}`}>{count}</span>}
            </button>
          );
        })}
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">{notice}</div>}

      {tab === 'new' && meta && (
        <ClientRequestForm
          key={formKey}
          user={user}
          meta={meta}
          companySettings={companySettings}
          editId={editId}
          copyFromId={copyFromId}
          onDirtyChange={setFormDirty}
          onSaved={(id) => {
            setFormDirty(false);
            setNotice(editId ? 'تم تحديث الطلب وإعادة المطابقة' : 'تم حفظ الطلب بنجاح');
            setEditId(null);
            setCopyFromId(null);
            setTab('all');
            load();
            setDetail({ id, tab: 'card' });
          }}
          onCancel={() => { setFormDirty(false); setEditId(null); setCopyFromId(null); setTab('all'); }}
        />
      )}

      {tab !== 'new' && (
        <>
          {myDue.length > 0 && tab === 'all' && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex flex-wrap items-center gap-2">
              <Bell className="w-4 h-4" /> لديك {myDue.length} طلب مطلوب متابعته أو تأكيد استمراره.
              <button type="button" className={BTN_LIGHT} onClick={() => switchTab('followup')}>عرضها</button>
            </div>
          )}

          {tab !== 'drafts' && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {COUNTERS.map((c) => {
                const active = counterKey === c.key;
                return (
                  <button key={c.key} type="button" onClick={() => setCounterKey(active ? '' : c.key)}
                    className={`rounded-2xl border p-3 text-right cursor-pointer transition ${active ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58] shadow' : 'bg-white text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'}`}>
                    <div className="text-2xl font-black">{counters[c.key] ?? 0}</div>
                    <div className="text-[11px] font-bold">{c.label}</div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Search & filters */}
          <div className="bg-white rounded-2xl border border-[#CDD5E0] p-3 space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <div className="relative flex-1 min-w-[220px]">
                <input value={f.q} onChange={(e) => setF({ q: e.target.value })} placeholder="بحث برقم الطلب أو اسم العميل أو الهاتف (وفق الصلاحيات)" className={`${INPUT_CLS} pr-9`} />
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              </div>
              <button type="button" className={BTN_LIGHT} onClick={() => setShowFilters((s) => !s)}><Filter className="w-4 h-4" /> تصفية متقدمة</button>
              <button type="button" className={BTN_LIGHT} onClick={() => { setFilters({ ...EMPTY_FILTERS }); setCounterKey(''); }}><RotateCcw className="w-4 h-4" /> إعادة الضبط</button>
              <button type="button" className={BTN_GOLD} onClick={() => switchTab('new')}><PlusCircle className="w-4 h-4" /> إدخال طلب جديد</button>
            </div>
            {showFilters && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                <div><label className={LABEL_CLS}>نوع الطلب</label>
                  <select value={f.operation} onChange={(e) => setF({ operation: e.target.value })} className={INPUT_CLS}><option value="">الكل</option><option value="buy">شراء</option><option value="rent">استئجار</option></select></div>
                <div><label className={LABEL_CLS}>نوع العقار</label>
                  <select value={f.type} onChange={(e) => setF({ type: e.target.value })} className={INPUT_CLS}><option value="">الكل</option>{propertyTypes.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
                <div><label className={LABEL_CLS}>المحافظة</label>
                  <select value={f.gov} onChange={(e) => setF({ gov: e.target.value, area: '' })} className={INPUT_CLS}><option value="">الكل</option>{GOVERNORATES.map((g: string) => <option key={g} value={g}>{g}</option>)}</select></div>
                <div><label className={LABEL_CLS}>المنطقة</label>
                  <select value={f.area} onChange={(e) => setF({ area: e.target.value })} className={INPUT_CLS}><option value="">الكل</option>{(f.gov ? (KUWAIT_LOCATIONS as any)[f.gov] : Object.values(KUWAIT_LOCATIONS).flat()).map((a: string) => <option key={a} value={a}>{a}</option>)}</select></div>
                <div><label className={LABEL_CLS}>المساحة من</label><input dir="ltr" value={f.areaMin} onChange={(e) => setF({ areaMin: e.target.value.replace(/[^0-9]/g, '') })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>المساحة إلى</label><input dir="ltr" value={f.areaMax} onChange={(e) => setF({ areaMax: e.target.value.replace(/[^0-9]/g, '') })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>الميزانية من</label><input dir="ltr" value={f.budgetMin} onChange={(e) => setF({ budgetMin: e.target.value.replace(/[^0-9]/g, '') })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>الميزانية إلى</label><input dir="ltr" value={f.budgetMax} onChange={(e) => setF({ budgetMax: e.target.value.replace(/[^0-9]/g, '') })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>مصدر الطلب</label>
                  <select value={f.source} onChange={(e) => setF({ source: e.target.value })} className={INPUT_CLS}><option value="">الكل</option>{REQUEST_SOURCE_TYPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></div>
                <div><label className={LABEL_CLS}>الموظف المسؤول</label>
                  <select value={f.staff} onChange={(e) => setF({ staff: e.target.value })} className={INPUT_CLS}><option value="">الكل</option>{(meta?.staff || []).map((s: any) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
                <div><label className={LABEL_CLS}>حالة الطلب</label>
                  <select value={f.status} onChange={(e) => setF({ status: e.target.value })} className={INPUT_CLS}><option value="">الكل</option>{REQUEST_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></div>
                <div><label className={LABEL_CLS}>حالة الاعتماد</label>
                  <select value={f.approval} onChange={(e) => setF({ approval: e.target.value })} className={INPUT_CLS}><option value="">الكل</option>{APPROVAL_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></div>
                <div><label className={LABEL_CLS}>الإدخال من</label><input type="date" value={f.createdFrom} onChange={(e) => setF({ createdFrom: e.target.value })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>الإدخال إلى</label><input type="date" value={f.createdTo} onChange={(e) => setF({ createdTo: e.target.value })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>آخر تحديث من</label><input type="date" value={f.updatedFrom} onChange={(e) => setF({ updatedFrom: e.target.value })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>آخر تحديث إلى</label><input type="date" value={f.updatedTo} onChange={(e) => setF({ updatedTo: e.target.value })} className={INPUT_CLS} /></div>
                <div><label className={LABEL_CLS}>المطابقات</label>
                  <select value={f.matches} onChange={(e) => setF({ matches: e.target.value })} className={INPUT_CLS}><option value="">الكل</option><option value="with">توجد مطابقات</option><option value="without">دون مطابقات</option></select></div>
                <label className="flex items-end gap-2 text-xs font-extrabold text-[#142840] pb-2">
                  <input type="checkbox" checked={f.stale30} onChange={(e) => setF({ stale30: e.target.checked })} className="accent-[#D4AD58] w-4 h-4" />
                  لم تحدث منذ 30 يوماً
                </label>
              </div>
            )}
          </div>

          {/* Table */}
          <div className="bg-white rounded-2xl border border-[#CDD5E0] overflow-x-auto">
            {loading ? (
              <div className="p-10 text-center font-bold text-[#142840]">جاري التحميل...</div>
            ) : visible.length === 0 ? (
              <div className="p-10 text-center font-bold text-slate-500 text-sm">لا توجد طلبات مطابقة</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-[#142840] text-[#F3D78D]">
                  <tr>
                    {['رقم الطلب', 'تاريخ الإدخال', 'العميل', 'نوع الطلب', 'نوع العقار', 'المناطق', 'المساحة', 'الميزانية', 'المصدر', 'الموظف المسؤول', 'المطابقات', 'الحالة', 'الاعتماد', 'آخر تحديث', 'الإجراءات'].map((h) => (
                      <th key={h} className="px-2.5 py-2 text-right font-extrabold whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id} className="border-t border-[#CDD5E0] hover:bg-[#FBF9F5]">
                      <td className="px-2.5 py-2 font-black text-[#142840] whitespace-nowrap" dir="ltr">{r.request_code || 'مسودة'}</td>
                      <td className="px-2.5 py-2 whitespace-nowrap font-mono">{fmtDate(r.created_at)}</td>
                      <td className="px-2.5 py-2 font-bold">{r.client_name || '—'}{r.client_phone ? <div className="text-[10px] text-slate-500 font-mono" dir="ltr">{r.client_phone}</div> : null}</td>
                      <td className="px-2.5 py-2 font-bold">{r.operation_type === 'rent' ? 'استئجار' : 'شراء'}</td>
                      <td className="px-2.5 py-2 font-bold whitespace-nowrap">{typeLabel(r.property_type, propertyTypes)}</td>
                      <td className="px-2.5 py-2 font-bold max-w-[180px]">{areasText(r)}</td>
                      <td className="px-2.5 py-2 whitespace-nowrap">{areaRangeText(r)}</td>
                      <td className="px-2.5 py-2 whitespace-nowrap font-bold">{budgetText(r)}</td>
                      <td className="px-2.5 py-2 whitespace-nowrap">{r.source_type === 'cooperating_office' ? `مكتب: ${r.cooperating_office_name || ''}` : r.source_type === 'external_broker' ? `مسوق: ${r.external_broker_name || ''}` : 'مباشر'}</td>
                      <td className="px-2.5 py-2 whitespace-nowrap">{r.assigned_staff_name || '—'}</td>
                      <td className="px-2.5 py-2 text-center">
                        <button type="button" onClick={() => setDetail({ id: r.id, tab: 'matches' })} className={`px-2 py-0.5 rounded-full font-black cursor-pointer ${r.matches_count > 0 ? 'bg-emerald-50 text-emerald-800 border border-emerald-300' : 'bg-slate-100 text-slate-500 border border-slate-200'}`}>
                          {fmtNum(r.matches_count)}
                        </button>
                        {r.exact_matches_count > 0 && <div className="text-[9px] text-emerald-700 font-bold">{r.exact_matches_count} تامة</div>}
                      </td>
                      <td className="px-2.5 py-2"><span className={`px-2 py-0.5 rounded-full border font-bold whitespace-nowrap ${STATUS_BADGE[r.status] || ''}`}>{r.status_label}</span></td>
                      <td className="px-2.5 py-2"><span className={`px-2 py-0.5 rounded-full border font-bold whitespace-nowrap ${APPROVAL_BADGE[r.approval_status] || ''}`}>{approvalStatusLabel(r.approval_status)}</span></td>
                      <td className="px-2.5 py-2 whitespace-nowrap font-mono">{fmtDate(r.updated_at)}{r.needs_followup && <div className="text-[9px] text-amber-700 font-bold font-sans">يحتاج متابعة</div>}</td>
                      <td className="px-2.5 py-2">
                        <div className="flex gap-1">
                          <button type="button" title="عرض التفاصيل وبطاقة المتابعة" onClick={() => setDetail({ id: r.id, tab: 'card' })} className="p-1.5 rounded-lg bg-[#142840] text-[#F3D78D] cursor-pointer"><Eye className="w-3.5 h-3.5" /></button>
                          {r.can_edit && <button type="button" title="تعديل" onClick={() => openEdit(r.id)} className="p-1.5 rounded-lg bg-[#F3F4F6] border border-[#CDD5E0] cursor-pointer"><Edit3 className="w-3.5 h-3.5" /></button>}
                          <button type="button" title="مشاركة واتساب (بدون بيانات العميل)" onClick={() => quickShare(r.id, 'whatsapp')} className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 cursor-pointer"><MessageCircle className="w-3.5 h-3.5" /></button>
                          <button type="button" title="طباعة" onClick={() => quickShare(r.id, 'print')} className="p-1.5 rounded-lg bg-[#F3F4F6] border border-[#CDD5E0] cursor-pointer"><Printer className="w-3.5 h-3.5" /></button>
                          {!meta?.is_office_partner && <button type="button" title="نسخ كطلب جديد" onClick={() => openCopy(r.id)} className="p-1.5 rounded-lg bg-[#F3F4F6] border border-[#CDD5E0] cursor-pointer"><Copy className="w-3.5 h-3.5" /></button>}
                          <button type="button" title="تسجيل متابعة / سجل التعديلات / تغيير الحالة" onClick={() => setDetail({ id: r.id, tab: 'actions' })} className="px-2 py-1 rounded-lg bg-[#F3D78D]/50 border border-[#D4AD58] text-[10px] font-extrabold cursor-pointer">إجراءات</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {detail && meta && (
        <ClientRequestDetail
          requestId={detail.id}
          initialTab={detail.tab}
          meta={meta}
          propertyTypes={propertyTypes}
          onClose={() => setDetail(null)}
          onChanged={load}
          onEdit={openEdit}
          onCopy={openCopy}
          onOpenProperty={onOpenProperty}
        />
      )}
    </div>
  );
};
