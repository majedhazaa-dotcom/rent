import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  User, FolderOpen, Home, MapPin, ListChecks, Wallet, ClipboardList, Search, X, Check, Save, Eye, FileText,
  AlertTriangle, Printer, MessageCircle, Copy, History,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { KUWAIT_LOCATIONS, GOVERNORATES, SITE_NATURES as DEFAULT_SITE_NATURES } from '../../../shared/constants.js';
import { sanitizePhoneInput, isValidPhone, KUWAIT_PHONE_ERROR_MSG, sanitizeWholeAmountInput, formatAmountInput } from '../../../shared/validationRules.js';
import { validateClientRequestV2, REQUEST_STATUSES, REQUEST_SOURCE_TYPES, BUDGET_MODES } from '../../../shared/requestRules.js';
import { usePropertyTypes, TYPE_ICON_MAP } from '../../utils/propertyTypes';
import { specsForType, cleanSpecsForType, VILLA_FLOORS, SpecField } from './requestSpecs';
import {
  INPUT_CLS, INPUT_ERR, LABEL_CLS, CARD_CLS, CARD_HDR_NAVY, BTN_NAVY, BTN_GOLD, BTN_LIGHT,
  buildRequestShareText, printRequestText, fmtDate,
} from './requestUi';

interface Props {
  user: any;
  meta: any;
  companySettings: Record<string, string>;
  editId?: number | null;
  copyFromId?: number | null;
  onSaved: (id: number) => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const AREA_TO_GOV: Record<string, string> = Object.fromEntries(
  Object.entries(KUWAIT_LOCATIONS).flatMap(([g, list]) => (list as string[]).map((a) => [a, g]))
);

const newToken = () => (typeof crypto !== 'undefined' && (crypto as any).randomUUID ? (crypto as any).randomUUID() : `${Date.now()}-${Math.random()}`);

const SectionHeader: React.FC<{ icon: React.ReactNode; title: string; extra?: React.ReactNode }> = ({ icon, title, extra }) => (
  <div className={CARD_HDR_NAVY}>
    <span className="font-extrabold text-sm flex items-center gap-2">
      <span className="text-[#D4AD58]">{icon}</span>
      {title}
    </span>
    {extra}
  </div>
);

const FieldError: React.FC<{ msg?: string }> = ({ msg }) => (msg ? <p className="text-[11px] font-bold text-[#DC2626] mt-1">{msg}</p> : null);

export const ClientRequestForm: React.FC<Props> = ({ user, meta, companySettings, editId, copyFromId, onSaved, onCancel, onDirtyChange }) => {
  const propertyTypes = usePropertyTypes();
  const [siteNatures, setSiteNatures] = useState<string[]>(DEFAULT_SITE_NATURES as string[]);
  const isOfficePartner = Boolean(meta?.is_office_partner);

  const [loading, setLoading] = useState(Boolean(editId || copyFromId));
  const [existing, setExisting] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [duplicates, setDuplicates] = useState<any[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const submitToken = useRef(newToken());

  // Group 1 — client
  const [clientId, setClientId] = useState<number | null>(null);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientNotes, setClientNotes] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [clientResults, setClientResults] = useState<any[]>([]);
  const [clientHistory, setClientHistory] = useState<any[] | null>(null);

  // Group 2 — source
  const [sourceType, setSourceType] = useState<string>(isOfficePartner ? 'cooperating_office' : 'direct_office');
  const [staffId, setStaffId] = useState<string>('');
  const [staffSearch, setStaffSearch] = useState('');
  const [officeId, setOfficeId] = useState<string>(isOfficePartner && meta?.office_id ? String(meta.office_id) : '');
  const [officeSearch, setOfficeSearch] = useState('');
  const [coopPersonName, setCoopPersonName] = useState('');
  const [coopPersonPhone, setCoopPersonPhone] = useState('');
  const [brokerId, setBrokerId] = useState<string>('');
  const [brokerSearch, setBrokerSearch] = useState('');

  // Group 3 — type
  const [operationType, setOperationType] = useState<'buy' | 'rent'>('buy');
  const [propertyType, setPropertyType] = useState('land');

  // Group 4 — location
  const [allKuwait, setAllKuwait] = useState(false);
  const [areas, setAreas] = useState<string[]>([]);
  const [areaBlocks, setAreaBlocks] = useState<Record<string, string>>({});
  const [govFilter, setGovFilter] = useState('');
  const [areaSearch, setAreaSearch] = useState('');

  // Group 5 — specs
  const [minArea, setMinArea] = useState('');
  const [maxArea, setMaxArea] = useState('');
  const [specs, setSpecs] = useState<Record<string, any>>({});
  const [notes, setNotes] = useState('');

  // Group 6 — budget
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [budgetMode, setBudgetMode] = useState<'strict' | 'flex' | 'open'>('strict');
  const [flexPct, setFlexPct] = useState('5');
  const [rentPeriod, setRentPeriod] = useState<'monthly' | 'yearly'>('monthly');

  // Group 7 — status & follow-up
  const [status, setStatus] = useState('active');
  const [nextFollowup, setNextFollowup] = useState('');
  const [internalNotes, setInternalNotes] = useState('');

  const touch = () => { if (!dirty) setDirty(true); };
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty]);

  // Protect unsaved data on browser close/refresh
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    apiFetch('/api/reports/site-natures')
      .then((rows: any[]) => { if (Array.isArray(rows) && rows.length) setSiteNatures(rows.map((r) => r.name)); })
      .catch(() => {});
  }, []);

  // Default staff for external sources (settings)
  useEffect(() => {
    if (!editId && sourceType !== 'direct_office' && !staffId && meta?.default_external_staff_id) {
      setStaffId(String(meta.default_external_staff_id));
    }
  }, [sourceType, meta]);

  // Load for edit / copy
  useEffect(() => {
    const id = editId || copyFromId;
    if (!id) return;
    setLoading(true);
    apiFetch(`/api/client-requests/${id}`)
      .then((r: any) => {
        if (editId) setExisting(r);
        setClientId(copyFromId ? r.client_id || null : r.client_id || null);
        setClientName(r.client_data_masked ? '' : r.client_name || '');
        setClientPhone(r.client_data_masked ? '' : r.client_phone || '');
        setClientNotes(r.client_notes || '');
        setSourceType(r.source_type || 'direct_office');
        setStaffId(r.assigned_staff_id ? String(r.assigned_staff_id) : '');
        setOfficeId(r.cooperating_office_id ? String(r.cooperating_office_id) : '');
        setCoopPersonName(r.coop_person_name || '');
        setCoopPersonPhone(r.coop_person_phone || '');
        setBrokerId(r.external_broker_id ? String(r.external_broker_id) : '');
        setOperationType(r.operation_type === 'rent' ? 'rent' : 'buy');
        setPropertyType(r.property_type || 'land');
        setAllKuwait(Number(r.all_kuwait) === 1);
        setAreas(Array.isArray(r.preferred_areas) ? r.preferred_areas : []);
        setAreaBlocks(r.area_blocks || {});
        setMinArea(r.min_area_sqm ? String(Math.round(r.min_area_sqm)) : '');
        setMaxArea(r.max_area_sqm ? String(Math.round(r.max_area_sqm)) : '');
        setSpecs(r.specs || {});
        setNotes(r.notes || '');
        setBudgetMode(r.budget_mode || 'strict');
        setBudgetMin(r.budget_min ? String(Math.round(r.budget_min)) : '');
        setBudgetMax(r.budget_max ? String(Math.round(r.budget_max)) : '');
        setFlexPct(r.budget_flex_pct ? String(r.budget_flex_pct) : '5');
        setRentPeriod(r.rent_period === 'yearly' ? 'yearly' : 'monthly');
        setStatus(copyFromId ? 'active' : (['matched'].includes(r.status) ? 'negotiating' : r.status || 'active'));
        setNextFollowup(copyFromId ? '' : r.next_followup_date || '');
        setInternalNotes(copyFromId ? '' : r.internal_notes || '');
        if (copyFromId) setDirty(true);
      })
      .catch((err) => setErrorMsg(err.message || 'تعذر تحميل الطلب'))
      .finally(() => setLoading(false));
  }, [editId, copyFromId]);

  // Client search (name or phone) — not available to cooperating-office accounts
  useEffect(() => {
    if (isOfficePartner || clientSearch.trim().length < 2) { setClientResults([]); return; }
    const t = setTimeout(() => {
      apiFetch(`/api/client-requests/clients/search?q=${encodeURIComponent(clientSearch.trim())}`).then(setClientResults).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [clientSearch]);

  const staffList: any[] = meta?.staff || [];
  const offices: any[] = meta?.offices || [];
  const brokers: any[] = meta?.external_brokers || [];
  const selectedOffice = offices.find((o) => String(o.id) === officeId);
  const officePeople: any[] = Array.isArray(selectedOffice?.staff_members) ? selectedOffice.staff_members.filter((p: any) => p?.name) : [];

  const filteredStaff = staffList.filter((s) => !staffSearch.trim() || s.full_name.includes(staffSearch.trim()) || String(s.phone || '').includes(staffSearch.trim()));
  const filteredOffices = offices.filter((o) => {
    const q = officeSearch.trim();
    if (!q) return true;
    return o.office_name.includes(q) || (o.staff_members || []).some((p: any) => String(p.phone || '').includes(q) || String(p.name || '').includes(q));
  });
  const filteredBrokers = brokers.filter((b) => !brokerSearch.trim() || b.full_name.includes(brokerSearch.trim()) || String(b.phone || '').includes(brokerSearch.trim()));

  const specFields = useMemo(() => specsForType(propertyType), [propertyType]);
  const required = sourceType === 'direct_office' && !clientId;

  const setSpec = (key: string, value: any) => { setSpecs((p) => ({ ...p, [key]: value })); touch(); };

  const toggleArea = (a: string) => {
    setAreas((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
    setAllKuwait(false);
    touch();
  };

  const areaMatches = useMemo(() => {
    const q = areaSearch.trim();
    if (!q) return [];
    return Object.keys(AREA_TO_GOV).filter((a) => a.includes(q)).slice(0, 12);
  }, [areaSearch]);

  const govAreas: string[] = govFilter ? ((KUWAIT_LOCATIONS as any)[govFilter] || []) : [];

  const buildPayload = (isDraft: boolean, extra: Record<string, any> = {}) => {
    const preferredGovs = [...new Set(areas.map((a) => AREA_TO_GOV[a]).filter(Boolean))];
    return {
      is_draft: isDraft,
      client_id: clientId,
      client_name: clientName.trim(),
      client_phone: clientPhone.trim(),
      client_notes: clientNotes,
      source_type: sourceType,
      assigned_staff_id: staffId ? Number(staffId) : null,
      cooperating_office_id: sourceType === 'cooperating_office' && officeId ? Number(officeId) : null,
      coop_person_name: sourceType === 'cooperating_office' ? coopPersonName : '',
      coop_person_phone: sourceType === 'cooperating_office' ? coopPersonPhone : '',
      external_broker_id: sourceType === 'external_broker' && brokerId ? Number(brokerId) : null,
      operation_type: operationType,
      property_type: propertyType,
      all_kuwait: allKuwait,
      preferred_areas: allKuwait ? [] : areas,
      preferred_governorates: allKuwait ? [] : preferredGovs,
      area_blocks: allKuwait ? {} : areaBlocks,
      min_area_sqm: minArea || null,
      max_area_sqm: maxArea || null,
      specs: cleanSpecsForType(specs, propertyType, operationType),
      notes,
      budget_mode: budgetMode,
      budget_min: budgetMode === 'open' ? null : budgetMin || null,
      budget_max: budgetMode === 'open' ? null : budgetMax || null,
      budget_flex_pct: budgetMode === 'flex' ? Number(flexPct) || 0 : 0,
      rent_period: rentPeriod,
      next_followup_date: nextFollowup || null,
      internal_notes: internalNotes,
      copied_from: copyFromId || undefined,
      ...extra,
    };
  };

  const scrollToFirstError = () => {
    requestAnimationFrame(() => {
      const el = document.querySelector('[data-req-error="1"]') as HTMLElement | null;
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); (el as any).focus?.(); }
    });
  };

  const handleSave = async (isDraft: boolean, confirmDuplicate = false) => {
    if (saving) return; // double-submit guard
    setErrorMsg('');
    const payload = buildPayload(isDraft, editId ? {} : { submit_token: isDraft ? undefined : submitToken.current, confirm_duplicate: confirmDuplicate });
    const { errors, fieldErrors: fe } = validateClientRequestV2(payload, { isDraft });
    if (errors.length > 0) {
      setFieldErrors(fe);
      setErrorMsg(errors[0]);
      scrollToFirstError();
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const res = editId
        ? await apiFetch(`/api/client-requests/${editId}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiFetch('/api/client-requests', { method: 'POST', body: JSON.stringify(payload) });
      setDirty(false);
      onDirtyChange?.(false);
      submitToken.current = newToken();
      onSaved(res.id);
    } catch (err: any) {
      if (err.status === 409 && err.data?.duplicates) {
        setDuplicates(err.data.duplicates);
        setErrorMsg(err.data.error);
      } else {
        if (err.data?.fieldErrors) setFieldErrors(err.data.fieldErrors);
        setErrorMsg(err.message || 'تعذر حفظ الطلب — لم يتم فقدان البيانات المدخلة');
        scrollToFirstError();
      }
    } finally {
      setSaving(false);
    }
  };

  const errCls = (key: string) => (fieldErrors[key] ? INPUT_ERR : '');
  const errAttr = (key: string) => (fieldErrors[key] ? { 'data-req-error': '1' } : {});

  const renderRange = (label: string, minKey: string, maxKey: string, minVal: string, maxVal: string, onMin: (v: string) => void, onMax: (v: string) => void, errKey: string, unit?: string, decimals?: boolean) => {
    const clean = (v: string) => (decimals ? v.replace(/[^0-9.]/g, '') : sanitizeWholeAmountInput(v));
    const show = (v: string) => (decimals ? v : formatAmountInput(v));
    return (
      <div key={minKey}>
        <label className={LABEL_CLS}>{label}{unit ? ` (${unit})` : ''}</label>
        <div className="flex items-center gap-1.5">
          <input inputMode="decimal" dir="ltr" placeholder="من" value={show(minVal)} onChange={(e) => onMin(clean(e.target.value))} className={`${INPUT_CLS} font-mono ${errCls(errKey)}`} {...errAttr(errKey)} />
          <span className="text-xs text-slate-400">—</span>
          <input inputMode="decimal" dir="ltr" placeholder="إلى" value={show(maxVal)} onChange={(e) => onMax(clean(e.target.value))} className={`${INPUT_CLS} font-mono ${errCls(errKey)}`} />
        </div>
        <FieldError msg={fieldErrors[errKey]} />
      </div>
    );
  };

  const renderSpec = (f: SpecField) => {
    if (f.kind === 'area') {
      return renderRange(f.label, 'min_area', 'max_area', minArea, maxArea, (v) => { setMinArea(v); touch(); }, (v) => { setMaxArea(v); touch(); }, 'area_range');
    }
    if (f.kind === 'range') {
      if (f.buyOnly && operationType !== 'buy') return null;
      return renderRange(f.label, `${f.key}_min`, `${f.key}_max`, specs[`${f.key}_min`] || '', specs[`${f.key}_max`] || '',
        (v) => setSpec(`${f.key}_min`, v), (v) => setSpec(`${f.key}_max`, v), `${f.key}_range`, f.unit, f.decimals);
    }
    if (f.kind === 'minOnly') {
      return (
        <div key={f.key}>
          <label className={LABEL_CLS}>{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
          <input inputMode="numeric" dir="ltr" value={specs[`${f.key}_min`] || ''} onChange={(e) => setSpec(`${f.key}_min`, sanitizeWholeAmountInput(e.target.value))} className={`${INPUT_CLS} font-mono`} placeholder="اختياري" />
        </div>
      );
    }
    if (f.kind === 'exact') {
      return (
        <div key={f.key}>
          <label className={LABEL_CLS}>{f.label}</label>
          <input inputMode="numeric" dir="ltr" value={specs[`${f.key}_min`] || ''}
            onChange={(e) => { const v = sanitizeWholeAmountInput(e.target.value); setSpecs((p) => ({ ...p, [`${f.key}_min`]: v, [`${f.key}_max`]: v })); touch(); }}
            className={`${INPUT_CLS} font-mono`} placeholder="اختياري" />
        </div>
      );
    }
    if (f.kind === 'tri') {
      const val = specs[f.key] || 'any';
      return (
        <div key={f.key}>
          <label className={LABEL_CLS}>{f.label}</label>
          <div className="grid grid-cols-3 gap-1">
            {[{ v: 'yes', l: 'نعم' }, { v: 'no', l: 'لا' }, { v: 'any', l: 'غير مهم' }].map((o) => (
              <button key={o.v} type="button" onClick={() => setSpec(f.key, o.v)}
                className={`py-1.5 rounded-lg border text-[11px] font-extrabold cursor-pointer ${val === o.v ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-white text-[#142840] border-[#CDD5E0]'}`}>
                {o.l}
              </button>
            ))}
          </div>
        </div>
      );
    }
    if (f.kind === 'multi') {
      const options = f.options === 'site_natures' ? siteNatures.map((s) => ({ value: s, label: s }))
        : f.options === 'villa_floors' ? VILLA_FLOORS.map((s) => ({ value: s, label: s })) : f.options;
      const selected: string[] = Array.isArray(specs[f.key]) ? specs[f.key] : [];
      return (
        <div key={f.key} className="sm:col-span-2 lg:col-span-3">
          <label className={LABEL_CLS}>{f.label} <span className="text-slate-400 font-bold">(اختيار متعدد)</span></label>
          <div className="flex flex-wrap gap-1.5">
            {options.map((o) => {
              const on = selected.includes(o.value);
              return (
                <button key={o.value} type="button"
                  onClick={() => setSpec(f.key, on ? selected.filter((x) => x !== o.value) : [...selected, o.value])}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold cursor-pointer ${on ? 'bg-emerald-50 text-emerald-900 border-emerald-500' : 'bg-white text-[#142840] border-[#CDD5E0]'}`}>
                  {on && <Check className="w-3 h-3 text-emerald-600" />}
                  {o.label}
                </button>
              );
            })}
          </div>
        </div>
      );
    }
    if (f.kind === 'select') {
      return (
        <div key={f.key}>
          <label className={LABEL_CLS}>{f.label}</label>
          <select value={specs[f.key] || ''} onChange={(e) => setSpec(f.key, e.target.value)} className={INPUT_CLS}>
            <option value="">غير مهم</option>
            {f.options.filter((o) => o.value !== 'any').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      );
    }
    return (
      <div key={f.key}>
        <label className={LABEL_CLS}>{f.label}</label>
        <input value={specs[f.key] || ''} onChange={(e) => setSpec(f.key, e.target.value)} className={INPUT_CLS} placeholder="اختياري" />
      </div>
    );
  };

  if (loading) return <div className="p-10 text-center font-bold text-[#142840]">جاري تحميل بيانات الطلب...</div>;

  const previewObj = { ...buildPayload(false), request_code: existing?.request_code || null };
  const previewText = buildRequestShareText(previewObj, companySettings.company_name, companySettings.company_phone, propertyTypes);

  return (
    <div className="space-y-4 pb-24" dir="rtl">
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-black text-[#142840]">
            {editId ? `تعديل طلب العميل ${existing?.request_code || '(مسودة)'}` : copyFromId ? 'طلب جديد منسوخ من طلب سابق' : 'إدخال طلب عميل جديد'}
          </h2>
          <p className="text-[11px] text-slate-500 font-bold">جميع المواصفات اختيارية — المواصفات غير المحددة لا تعتبر شروطاً للمطابقة</p>
        </div>
        {existing?.request_code && <span className="px-3 py-1 rounded-full bg-[#F3D78D] text-[#142840] text-xs font-black" dir="ltr">{existing.request_code}</span>}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {duplicates.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold space-y-2">
          <div className="flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> يوجد طلب مشابه مسجل لنفس العميل:</div>
          <ul className="list-disc pr-5 space-y-0.5">
            {duplicates.map((d) => <li key={d.id}>{d.request_code} — {d.status_label} — {fmtDate(d.created_at)}</li>)}
          </ul>
          <div className="flex gap-2">
            <button type="button" className={BTN_NAVY} onClick={() => { setDuplicates([]); handleSave(false, true); }}>متابعة الحفظ رغم التشابه</button>
            <button type="button" className={BTN_LIGHT} onClick={() => setDuplicates([])}>مراجعة البيانات</button>
          </div>
        </div>
      )}

      {/* Group 1 — Client */}
      <div className={CARD_CLS}>
        <SectionHeader icon={<User className="w-4 h-4" />} title="المجموعة الأولى: بيانات العميل"
          extra={<span className="text-[10px] text-[#F3D78D] font-bold">{required ? 'الاسم والهاتف إجباريان للطلب المباشر' : 'الاسم والهاتف اختياريان لهذا المصدر'}</span>} />
        <div className="p-4 space-y-3">
          {!isOfficePartner && !clientId && (
            <div className="relative">
              <label className={LABEL_CLS}>البحث عن عميل مسجل (بالاسم أو الهاتف)</label>
              <div className="relative">
                <input value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} placeholder="اكتب حرفين على الأقل..." className={`${INPUT_CLS} pr-9`} />
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              </div>
              {clientResults.length > 0 && (
                <div className="absolute z-20 mt-1 w-full bg-white border border-[#CDD5E0] rounded-xl shadow-lg max-h-56 overflow-y-auto">
                  {clientResults.map((c) => (
                    <button key={c.id} type="button"
                      onClick={() => { setClientId(c.id); setClientName(c.full_name); setClientPhone(c.phone_masked ? '' : c.phone); setClientSearch(''); setClientResults([]); touch(); }}
                      className="w-full text-right px-3 py-2 hover:bg-[#F3F4F6] text-xs font-bold flex justify-between">
                      <span>{c.full_name}</span>
                      <span className="text-slate-500" dir="ltr">{c.phone} · {c.requests_count} طلب</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {clientId && (
            <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
              <Check className="w-4 h-4" /> عميل مسجل سابقاً: {clientName} — سيتم ربط الطلب به دون تكرار بياناته
              <button type="button" className={BTN_LIGHT} onClick={() => apiFetch(`/api/client-requests/clients/${clientId}/requests`).then(setClientHistory).catch(() => setClientHistory([]))}>
                <History className="w-3.5 h-3.5" /> طلباته السابقة
              </button>
              <button type="button" className="text-red-600 underline" onClick={() => { setClientId(null); setClientName(''); setClientPhone(''); setClientHistory(null); touch(); }}>إلغاء الربط</button>
            </div>
          )}
          {clientHistory && (
            <div className="p-2.5 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-xs space-y-1">
              {clientHistory.length === 0 ? <div className="text-slate-500 font-bold">لا توجد طلبات سابقة متاحة لك</div> : clientHistory.map((h) => (
                <div key={h.id} className="flex justify-between font-bold"><span>{h.request_code || 'مسودة'} — {propertyTypes.find((t) => t.value === h.property_type)?.label || h.property_type}</span><span>{h.status_label} · {fmtDate(h.created_at)}</span></div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={LABEL_CLS}>اسم العميل {required && <span className="text-[#DC2626]">*</span>}</label>
              <input value={clientName} disabled={Boolean(clientId)} onChange={(e) => { setClientName(e.target.value); touch(); }} className={`${INPUT_CLS} ${errCls('client_name')}`} {...errAttr('client_name')} />
              <FieldError msg={fieldErrors.client_name} />
            </div>
            <div>
              <label className={LABEL_CLS}>رقم الهاتف {required && <span className="text-[#DC2626]">*</span>}</label>
              <input type="tel" inputMode="numeric" maxLength={8} dir="ltr" value={clientPhone} disabled={Boolean(clientId)}
                onChange={(e) => {
                  const raw = e.target.value;
                  const clean = sanitizePhoneInput(raw);
                  setClientPhone(clean);
                  setFieldErrors((p) => ({ ...p, client_phone: /[^0-9]/.test(raw) || (clean && !isValidPhone(clean) && clean.length === 8) ? KUWAIT_PHONE_ERROR_MSG : '' }));
                  touch();
                }}
                className={`${INPUT_CLS} font-mono ${errCls('client_phone')}`} placeholder="8 أرقام" {...errAttr('client_phone')} />
              <FieldError msg={fieldErrors.client_phone} />
            </div>
            <div>
              <label className={LABEL_CLS}>ملاحظات خاصة بالعميل (داخلية)</label>
              <input value={clientNotes} onChange={(e) => { setClientNotes(e.target.value); touch(); }} className={INPUT_CLS} />
            </div>
          </div>
        </div>
      </div>

      {/* Group 2 — Source */}
      <div className={CARD_CLS}>
        <SectionHeader icon={<FolderOpen className="w-4 h-4" />} title="المجموعة الثانية: مصدر الطلب"
          extra={<span className="text-[10px] text-[#F3D78D] font-bold">مدخل الطلب: {existing?.created_by_name || user?.full_name}</span>} />
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {REQUEST_SOURCE_TYPES.map((s) => (
              <button key={s.value} type="button" disabled={isOfficePartner}
                onClick={() => { setSourceType(s.value); setFieldErrors({}); touch(); }}
                className={`py-2 rounded-xl border text-xs font-extrabold cursor-pointer disabled:cursor-not-allowed ${sourceType === s.value ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0]'}`}>
                {s.label}
              </button>
            ))}
          </div>
          {sourceType === 'cooperating_office' && (
            <div className="text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              طلبات المكاتب المتعاونة تخضع لاعتماد المدير قبل دخولها في المطابقة العقارية.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLS}>موظف فيلا المسؤول عن الطلب <span className="text-[#DC2626]">*</span></label>
              <input value={staffSearch} onChange={(e) => setStaffSearch(e.target.value)} placeholder="بحث بالاسم أو الهاتف..." className={`${INPUT_CLS} mb-1.5`} />
              <select value={staffId} disabled={Boolean(editId) && !meta?.is_manager && Boolean(existing?.assigned_staff_id)}
                onChange={(e) => { setStaffId(e.target.value); touch(); }} className={`${INPUT_CLS} ${errCls('assigned_staff_id')}`} {...errAttr('assigned_staff_id')}>
                <option value="">اختر الموظف...</option>
                {filteredStaff.map((s) => <option key={s.id} value={s.id}>{s.full_name}{s.phone ? ` — ${s.phone}` : ''}</option>)}
              </select>
              {Boolean(editId) && !meta?.is_manager && <p className="text-[10px] text-slate-500 font-bold mt-1">تغيير المسؤول يتم عبر «نقل المسؤولية» بموافقة المدير</p>}
              <FieldError msg={fieldErrors.assigned_staff_id} />
            </div>

            {sourceType === 'cooperating_office' && (
              <div className="space-y-1.5">
                <label className={LABEL_CLS}>المكتب المتعاون <span className="text-[#DC2626]">*</span></label>
                {!isOfficePartner && <input value={officeSearch} onChange={(e) => setOfficeSearch(e.target.value)} placeholder="بحث باسم المكتب أو هاتف الشخص..." className={INPUT_CLS} />}
                <select value={officeId} disabled={isOfficePartner} onChange={(e) => { setOfficeId(e.target.value); setCoopPersonName(''); setCoopPersonPhone(''); touch(); }}
                  className={`${INPUT_CLS} ${errCls('cooperating_office_id')}`} {...errAttr('cooperating_office_id')}>
                  <option value="">اختر المكتب...</option>
                  {filteredOffices.map((o) => <option key={o.id} value={o.id}>{o.office_name}</option>)}
                </select>
                <FieldError msg={fieldErrors.cooperating_office_id} />
                <div className="grid grid-cols-2 gap-2">
                  <select value={coopPersonName} disabled={!officeId}
                    onChange={(e) => { const p = officePeople.find((x) => x.name === e.target.value); setCoopPersonName(e.target.value); setCoopPersonPhone(p?.phone || ''); touch(); }}
                    className={INPUT_CLS}>
                    <option value="">الشخص (اختياري)</option>
                    {officePeople.map((p, i) => <option key={i} value={p.name}>{p.name}</option>)}
                  </select>
                  <input dir="ltr" inputMode="numeric" maxLength={8} value={coopPersonPhone} placeholder="هاتف الشخص"
                    onChange={(e) => {
                      const v = sanitizePhoneInput(e.target.value);
                      setCoopPersonPhone(v);
                      const p = officePeople.find((x) => String(x.phone || '') === v);
                      if (p) setCoopPersonName(p.name);
                      touch();
                    }}
                    className={`${INPUT_CLS} font-mono ${errCls('coop_person_phone')}`} />
                </div>
                <FieldError msg={fieldErrors.coop_person_phone} />
              </div>
            )}

            {sourceType === 'external_broker' && (
              <div className="space-y-1.5">
                <label className={LABEL_CLS}>المسوق الخارجي <span className="text-[#DC2626]">*</span></label>
                <input value={brokerSearch} onChange={(e) => setBrokerSearch(e.target.value)} placeholder="بحث بالاسم أو الهاتف..." className={INPUT_CLS} />
                <select value={brokerId} onChange={(e) => { setBrokerId(e.target.value); touch(); }} className={`${INPUT_CLS} ${errCls('external_broker_id')}`} {...errAttr('external_broker_id')}>
                  <option value="">اختر المسوق...</option>
                  {filteredBrokers.map((b) => <option key={b.id} value={b.id}>{b.full_name}{b.phone ? ` — ${b.phone}` : ''}</option>)}
                </select>
                <FieldError msg={fieldErrors.external_broker_id} />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Group 3 — Type */}
      <div className={CARD_CLS}>
        <SectionHeader icon={<Home className="w-4 h-4" />} title="المجموعة الثالثة: نوع الطلب ونوع العقار" />
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2 max-w-sm">
            {[{ v: 'buy', l: 'شراء' }, { v: 'rent', l: 'استئجار' }].map((o) => (
              <button key={o.v} type="button" onClick={() => { setOperationType(o.v as any); touch(); }}
                className={`py-2 rounded-xl border text-xs font-extrabold cursor-pointer ${operationType === o.v ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0]'}`}>
                {o.l}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2" {...errAttr('property_type')}>
            {propertyTypes.map((t) => {
              const active = propertyType === t.value;
              return (
                <button key={t.value} type="button" onClick={() => { setPropertyType(t.value); touch(); }}
                  className={`relative flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${active ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'}`}>
                  {active && <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-[#D4AD58] text-[#142840] inline-flex items-center justify-center"><Check className="w-3 h-3" /></span>}
                  <span className={active ? 'text-[#D4AD58]' : 'text-[#142840]'}>{TYPE_ICON_MAP[t.icon_name] || TYPE_ICON_MAP.Building2}</span>
                  <span className="text-center leading-tight">{t.label}</span>
                </button>
              );
            })}
          </div>
          <FieldError msg={fieldErrors.property_type || fieldErrors.operation_type} />
        </div>
      </div>

      {/* Group 4 — Location */}
      <div className={CARD_CLS}>
        <SectionHeader icon={<MapPin className="w-4 h-4" />} title="المجموعة الرابعة: الموقع المطلوب"
          extra={<span className="text-[10px] text-[#F3D78D] font-bold">{allKuwait ? 'جميع مناطق الكويت' : `${areas.length} منطقة مختارة`}</span>} />
        <div className="p-4 space-y-3" {...errAttr('preferred_areas')}>
          <label className="inline-flex items-center gap-2 text-xs font-extrabold text-[#142840] cursor-pointer">
            <input type="checkbox" checked={allKuwait} onChange={(e) => { setAllKuwait(e.target.checked); touch(); }} className="accent-[#D4AD58] w-4 h-4" />
            جميع مناطق الكويت
          </label>
          {!allKuwait && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <label className={LABEL_CLS}>البحث باسم المنطقة (تحديد المحافظة تلقائياً)</label>
                  <input value={areaSearch} onChange={(e) => setAreaSearch(e.target.value)} placeholder="مثال: السرة" className={INPUT_CLS} />
                  {areaMatches.length > 0 && (
                    <div className="absolute z-20 mt-1 w-full bg-white border border-[#CDD5E0] rounded-xl shadow-lg max-h-56 overflow-y-auto">
                      {areaMatches.map((a) => (
                        <button key={a} type="button" onClick={() => { if (!areas.includes(a)) toggleArea(a); setAreaSearch(''); }}
                          className="w-full text-right px-3 py-2 hover:bg-[#F3F4F6] text-xs font-bold flex justify-between">
                          <span>{a}</span><span className="text-slate-500">{AREA_TO_GOV[a]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className={LABEL_CLS}>أو اختر من المحافظة</label>
                  <select value={govFilter} onChange={(e) => setGovFilter(e.target.value)} className={INPUT_CLS}>
                    <option value="">اختر المحافظة...</option>
                    {GOVERNORATES.map((g: string) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
              </div>
              {govFilter && (
                <div className="p-2.5 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] space-y-2">
                  <div className="flex gap-2">
                    <button type="button" className={BTN_LIGHT} onClick={() => { setAreas((p) => [...new Set([...p, ...govAreas])]); touch(); }}>اختيار كل مناطق {govFilter}</button>
                    <button type="button" className={BTN_LIGHT} onClick={() => { setAreas((p) => p.filter((a) => !govAreas.includes(a))); touch(); }}>إلغاء مناطق {govFilter}</button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {govAreas.map((a) => {
                      const on = areas.includes(a);
                      return (
                        <button key={a} type="button" onClick={() => toggleArea(a)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold cursor-pointer ${on ? 'bg-emerald-50 text-emerald-900 border-emerald-500' : 'bg-white text-[#142840] border-[#CDD5E0]'}`}>
                          {on && <Check className="w-3 h-3 text-emerald-600" />}{a}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {areas.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {areas.map((a) => (
                    <div key={a} className="flex items-center gap-1.5 p-2 rounded-xl border border-[#CDD5E0] bg-white">
                      <span className="text-xs font-extrabold text-[#142840] min-w-0 flex-1 truncate">{a} <span className="text-slate-400">({AREA_TO_GOV[a] || '—'})</span></span>
                      <input value={areaBlocks[a] || ''} onChange={(e) => { setAreaBlocks((p) => ({ ...p, [a]: e.target.value.replace(/[^0-9]/g, '') })); touch(); }}
                        placeholder="القطعة" dir="ltr" className="w-16 px-2 py-1 border border-[#CDD5E0] rounded-lg text-xs font-mono" />
                      <button type="button" onClick={() => toggleArea(a)} className="p-1 text-[#DC2626]"><X className="w-3.5 h-3.5" /></button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <FieldError msg={fieldErrors.preferred_areas} />
        </div>
      </div>

      {/* Group 5 — Specs */}
      <div className={CARD_CLS}>
        <SectionHeader icon={<ListChecks className="w-4 h-4" />} title={`المجموعة الخامسة: مواصفات ${propertyTypes.find((t) => t.value === propertyType)?.label || ''} المطلوبة`}
          extra={<span className="text-[10px] text-[#F3D78D] font-bold">جميعها اختيارية</span>} />
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {specFields.map((f) => renderSpec(f))}
          </div>
          <div>
            <label className={LABEL_CLS}>ملاحظات ومواصفات إضافية (تظهر في المشاركة)</label>
            <textarea rows={2} value={notes} onChange={(e) => { setNotes(e.target.value); touch(); }} className={INPUT_CLS} />
          </div>
        </div>
      </div>

      {/* Group 6 — Budget */}
      <div className={CARD_CLS}>
        <SectionHeader icon={<Wallet className="w-4 h-4" />} title="المجموعة السادسة: الميزانية والسعر المطلوب (د.ك)" />
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {BUDGET_MODES.map((m) => (
              <button key={m.value} type="button" onClick={() => { setBudgetMode(m.value as any); touch(); }}
                className={`py-2 rounded-xl border text-xs font-extrabold cursor-pointer ${budgetMode === m.value ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0]'}`}>
                {m.label}
              </button>
            ))}
          </div>
          {budgetMode !== 'open' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {renderRange(operationType === 'rent' ? 'الإيجار المطلوب' : 'الميزانية', 'budget_min', 'budget_max', budgetMin, budgetMax,
                (v) => { setBudgetMin(v); touch(); }, (v) => { setBudgetMax(v); touch(); }, 'budget_range', 'د.ك')}
              {budgetMode === 'flex' && (
                <div>
                  <label className={LABEL_CLS}>نسبة المرونة فوق الحد الأعلى (%)</label>
                  <input inputMode="decimal" dir="ltr" value={flexPct} onChange={(e) => { setFlexPct(e.target.value.replace(/[^0-9.]/g, '')); touch(); }} className={`${INPUT_CLS} font-mono ${errCls('budget_flex_pct')}`} {...errAttr('budget_flex_pct')} />
                  <FieldError msg={fieldErrors.budget_flex_pct} />
                  {budgetMax && Number(flexPct) > 0 && (
                    <p className="text-[10px] font-bold text-slate-500 mt-1">
                      العقارات من {Number(budgetMax).toLocaleString('en-US')} إلى {Math.round(Number(budgetMax) * (1 + Number(flexPct) / 100)).toLocaleString('en-US')} د.ك = مطابقات قريبة
                    </p>
                  )}
                </div>
              )}
              {operationType === 'rent' && (
                <div>
                  <label className={LABEL_CLS}>وحدة الإيجار</label>
                  <select value={rentPeriod} onChange={(e) => { setRentPeriod(e.target.value as any); touch(); }} className={INPUT_CLS}>
                    <option value="monthly">شهري</option>
                    <option value="yearly">سنوي</option>
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Group 7 — Status & follow-up */}
      <div className={CARD_CLS}>
        <SectionHeader icon={<ClipboardList className="w-4 h-4" />} title="المجموعة السابعة: حالة الطلب والمتابعة" />
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className={LABEL_CLS}>حالة الطلب</label>
              <select value={status} disabled className={INPUT_CLS}>
                {REQUEST_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <p className="text-[10px] text-slate-500 font-bold mt-1">{editId ? 'تغيير الحالة من «تغيير حالة الطلب» في التفاصيل' : 'الطلب الجديد نشط افتراضياً'}</p>
            </div>
            <div>
              <label className={LABEL_CLS}>تاريخ المتابعة القادمة</label>
              <input type="date" value={nextFollowup} onChange={(e) => { setNextFollowup(e.target.value); touch(); }} className={INPUT_CLS} />
            </div>
            <div>
              <label className={LABEL_CLS}>تاريخ الإدخال</label>
              <input readOnly value={existing?.created_at ? fmtDate(existing.created_at) : new Date().toISOString().slice(0, 10)} className={`${INPUT_CLS} bg-[#F3F4F6] font-mono`} dir="ltr" />
            </div>
            <div>
              <label className={LABEL_CLS}>آخر تحديث</label>
              <input readOnly value={existing?.updated_at ? fmtDate(existing.updated_at) : 'عند الحفظ'} className={`${INPUT_CLS} bg-[#F3F4F6] font-mono`} dir="ltr" />
            </div>
          </div>
          <div>
            <label className={LABEL_CLS}>ملاحظات داخلية (لا تظهر في المشاركة)</label>
            <textarea rows={2} value={internalNotes} onChange={(e) => { setInternalNotes(e.target.value); touch(); }} className={INPUT_CLS} />
          </div>
        </div>
      </div>

      {/* Sticky actions */}
      <div className="sticky bottom-0 z-20 bg-white/95 backdrop-blur border border-[#CDD5E0] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-lg">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={saving} onClick={() => handleSave(false)} className={BTN_GOLD}>
            <Save className="w-4 h-4" /> {saving ? 'جاري الحفظ...' : 'حفظ الطلب'}
          </button>
          <button type="button" disabled={saving} onClick={() => setShowPreview(true)} className={BTN_NAVY}>
            <Eye className="w-4 h-4" /> معاينة
          </button>
          {(!existing || Number(existing.is_draft) === 1) && (
            <button type="button" disabled={saving} onClick={() => handleSave(true)} className={BTN_LIGHT}>
              <FileText className="w-4 h-4" /> حفظ كمسودة
            </button>
          )}
        </div>
        <button type="button" className={BTN_LIGHT} onClick={() => { if (!dirty || window.confirm('توجد بيانات غير محفوظة. هل تريد الخروج دون حفظ؟')) onCancel(); }}>
          <X className="w-4 h-4" /> إلغاء
        </button>
      </div>

      {showPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setShowPreview(false)}>
          <div className="bg-white rounded-2xl border-2 border-[#D4AD58] w-full max-w-lg overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className={CARD_HDR_NAVY}>
              <span className="font-extrabold text-sm">معاينة الطلب (بدون بيانات العميل الخاصة)</span>
              <button type="button" onClick={() => setShowPreview(false)} className="p-1"><X className="w-4 h-4" /></button>
            </div>
            <pre className="p-4 whitespace-pre-wrap text-sm font-bold text-[#142840] leading-8 font-sans">{previewText.replace(/\*/g, '')}</pre>
            <div className="p-3 border-t border-[#CDD5E0] flex flex-wrap gap-2">
              <button type="button" className={BTN_NAVY} onClick={() => printRequestText('طلب عميل', previewText)}><Printer className="w-4 h-4" /> طباعة</button>
              <button type="button" className={BTN_LIGHT} onClick={() => navigator.clipboard.writeText(previewText)}><Copy className="w-4 h-4" /> نسخ</button>
              <button type="button" className={BTN_LIGHT} onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(previewText)}`, '_blank', 'noopener,noreferrer')}>
                <MessageCircle className="w-4 h-4" /> واتساب
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
