import React, { useEffect, useRef, useState } from 'react';
import {
  Globe, Search, Users, SlidersHorizontal, Sparkles, Settings2, ExternalLink, BookmarkPlus, Ban,
  Download, CheckCircle2, AlertTriangle, StopCircle, RefreshCw, Plus, Edit3, Power, X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { KUWAIT_LOCATIONS, PROPERTY_TYPES, OPERATION_TYPES } from '../../shared/constants.js';

type ExtTab = 'offers' | 'buyers' | 'custom' | 'results' | 'sites';

const OP_LABEL: Record<string, string> = { sale: 'بيع', buy: 'شراء', rent: 'تأجير/إيجار', exchange: 'بدل' };
const TYPE_LABEL = Object.fromEntries(PROPERTY_TYPES.map((t: any) => [t.value, t.label]));

export const ExternalSearchView: React.FC<{ onOpenProperty?: (id: number) => void }> = ({ onOpenProperty }) => {
  const [tab, setTab] = useState<ExtTab>('offers');
  const [meta, setMeta] = useState<any>({ sites: [], active_requests: [], available_properties: [], last_run: null, runs: [] });
  const [results, setResults] = useState<any[]>([]);
  const [selectedSiteIds, setSelectedSiteIds] = useState<number[]>([]);
  const [selectedRequestIds, setSelectedRequestIds] = useState<number[]>([]);
  const [selectedPropertyIds, setSelectedPropertyIds] = useState<number[]>([]);

  const [custom, setCustom] = useState<any>({
    operation_type: 'sale',
    property_type: 'villa',
    governorate: '',
    areas: [] as string[],
    area_min: '',
    area_max: '',
    price_min: '',
    price_max: '',
    specs: '',
  });

  const [searching, setSearching] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [lastSummaries, setLastSummaries] = useState<any[]>([]);
  const [resultFilter, setResultFilter] = useState<'all' | 'saved' | 'following' | 'excluded' | 'imported'>('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  // Sites form
  const [newSite, setNewSite] = useState({ name: '', url: '' });
  const [editingSite, setEditingSite] = useState<any>(null);

  const loadAll = async () => {
    try {
      const [m, r] = await Promise.all([apiFetch('/api/external-search/meta'), apiFetch('/api/external-search/results')]);
      setMeta(m);
      setResults(r.results || []);
      if (m.last_run?.site_summaries_json) setLastSummaries(m.last_run.site_summaries_json);
      if (selectedSiteIds.length === 0) {
        setSelectedSiteIds((m.sites || []).filter((s: any) => s.is_active).map((s: any) => s.id));
      }
    } catch (e: any) {
      setError(e.message || 'تعذر تحميل بيانات البحث الخارجي');
    }
  };

  useEffect(() => { loadAll(); }, []);

  const toggleId = (list: number[], setList: (v: number[]) => void, id: number) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const runSearch = async (mode: 'offers' | 'buyers' | 'custom') => {
    const activeIds = selectedSiteIds.length > 0 ? selectedSiteIds : (meta.sites || []).filter((s: any) => s.is_active).map((s: any) => s.id);
    if (activeIds.length === 0) { setError('يرجى تفعيل واختيار موقع إلكتروني واحد على الأقل'); return; }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setSearching(true);
    setError('');
    setNotice('');
    setProgressText(`جاري البحث في ${activeIds.length} موقع إلكتروني...`);

    try {
      const res = await apiFetch('/api/external-search/run', {
        method: 'POST',
        signal: ac.signal,
        body: JSON.stringify({
          mode,
          site_ids: activeIds,
          request_ids: mode === 'offers' ? selectedRequestIds : [],
          property_ids: mode === 'buyers' ? selectedPropertyIds : [],
          custom: mode === 'custom' ? custom : {},
        }),
      });
      setLastSummaries(res.site_summaries || []);
      setNotice(`اكتمل البحث — تم العثور على ${res.total_results || 0} نتيجة مطابقة`);
      await loadAll();
      setTab('results');
    } catch (e: any) {
      if (e.name === 'AbortError') setNotice('تم إيقاف عملية البحث يدوياً');
      else setError(e.message || 'تعذر إتمام البحث الخارجي');
    } finally {
      setSearching(false);
      setProgressText('');
    }
  };

  const stopSearch = () => {
    abortRef.current?.abort();
    setSearching(false);
    setProgressText('');
  };

  const updateResultStatus = async (id: number, status: string, note = '') => {
    try {
      const res = await apiFetch(`/api/external-search/results/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, note }),
      });
      setNotice(res.message);
      loadAll();
    } catch (e: any) { setError(e.message); }
  };

  const importResult = async (item: any) => {
    const label = item.listing_kind === 'buyer_request' ? 'طلب عميل' : 'عقار';
    if (!window.confirm(`هل تريد استيراد هذا الـ${label} كمسودة للمراجعة والاعتماد اليدوي؟`)) return;
    try {
      const res = await apiFetch(`/api/external-search/results/${item.id}/import`, { method: 'POST' });
      setNotice(res.message);
      loadAll();
      if (res.entity_type === 'property' && onOpenProperty) onOpenProperty(res.id);
    } catch (e: any) { setError(e.message); }
  };

  const addSite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/external-search/sites', { method: 'POST', body: JSON.stringify(newSite) });
      setNewSite({ name: '', url: '' });
      setNotice('تمت إضافة الموقع وفحص إمكانية الوصول');
      loadAll();
    } catch (err: any) { setError(err.message); }
  };

  const saveEditSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSite) return;
    try {
      await apiFetch(`/api/external-search/sites/${editingSite.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: editingSite.name, url: editingSite.url }),
      });
      setEditingSite(null);
      setNotice('تم تحديث الموقع الإلكتروني');
      loadAll();
    } catch (err: any) { setError(err.message); }
  };

  const checkSite = async (id: number) => {
    try {
      const res = await apiFetch(`/api/external-search/sites/${id}/check`, { method: 'POST' });
      setNotice(`نتيجة فحص الموقع: ${res.note}`);
      loadAll();
    } catch (err: any) { setError(err.message); }
  };

  const toggleSiteActive = async (s: any) => {
    try {
      await apiFetch(`/api/external-search/sites/${s.id}`, { method: 'PUT', body: JSON.stringify({ is_active: !s.is_active }) });
      loadAll();
    } catch (err: any) { setError(err.message); }
  };

  const SiteSelector = () => (
    <div className="bg-slate-50 border border-[#CDD5E0] rounded-xl p-3 space-y-2 text-xs">
      <div className="font-black text-[#142840]">المواقع المشاركة في البحث</div>
      <div className="flex flex-wrap gap-2">
        {(meta.sites || []).filter((s: any) => s.is_active).map((s: any) => (
          <label key={s.id} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-bold cursor-pointer">
            <input type="checkbox" checked={selectedSiteIds.includes(s.id)} onChange={() => toggleId(selectedSiteIds, setSelectedSiteIds, s.id)} />
            <span>{s.name}</span>
            <span className={`text-[10px] px-1.5 rounded ${s.last_status === 'ready' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {s.last_status === 'ready' ? 'جاهز' : s.last_status}
            </span>
          </label>
        ))}
      </div>
    </div>
  );

  const filteredResults = results.filter((r) => resultFilter === 'all' ? r.status !== 'excluded' : r.status === resultFilter);
  const govAreas = custom.governorate ? (KUWAIT_LOCATIONS[custom.governorate] || []) : [];

  return (
    <div className="space-y-4" dir="rtl">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><Globe className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">البحث العقاري الخارجي</h1>
            <p className="text-xs text-slate-500 font-bold">بحث يدوي عند الطلب فقط في المواقع المسموحة · مقارنة بالطلبات والعقارات دون استيراد تلقائي</p>
          </div>
        </div>
        {meta.last_run && (
          <div className="text-xs font-bold text-slate-600">
            آخر بحث: {String(meta.last_run.created_at || '').slice(0, 16).replace('T', ' ')} ({meta.last_run.total_results} نتيجة)
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {([
          ['offers', 'البحث عن عروض عقارية', <Search className="w-4 h-4" />],
          ['buyers', 'البحث عن مشترين', <Users className="w-4 h-4" />],
          ['custom', 'البحث المخصص', <SlidersHorizontal className="w-4 h-4" />],
          ['results', `نتائج البحث والفرص الخارجية (${results.length})`, <Sparkles className="w-4 h-4" />],
          ['sites', 'إدارة المواقع الإلكترونية', <Settings2 className="w-4 h-4" />],
        ] as const).map(([k, lbl, icon]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold cursor-pointer border ${tab === k ? 'bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] border-[#D4AD58] shadow' : 'bg-white text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'}`}>
            {icon}{lbl}
          </button>
        ))}
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex justify-between">{error}<button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex justify-between">{notice}<button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}

      {searching && (
        <div className="p-3 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-bold flex items-center justify-between">
          <span className="inline-flex items-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" /> {progressText}</span>
          <button type="button" onClick={stopSearch} className="px-3 py-1 rounded-lg bg-red-600 text-white inline-flex items-center gap-1 cursor-pointer">
            <StopCircle className="w-3.5 h-3.5" /> إيقاف البحث
          </button>
        </div>
      )}

      {lastSummaries.length > 0 && (
        <div className="bg-white rounded-xl border border-[#CDD5E0] p-3 flex flex-wrap gap-2 text-xs">
          {lastSummaries.map((s: any, idx: number) => (
            <div key={idx} className={`px-3 py-1.5 rounded-lg border font-bold ${s.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
              {s.site_name}: {s.ok ? `${s.count} نتيجة مطابقة (من ${s.fetched_total || 0} إعلان)` : `تعذر البحث (${s.reason})`}
              {s.ok && s.reason && <span className="text-[11px] block text-slate-600">{s.reason}</span>}
            </div>
          ))}
        </div>
      )}

      {/* Tab 1: Search Offers (linked to client requests) */}
      {tab === 'offers' && (
        <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-3 text-xs">
          <div className="font-black text-sm text-[#142840]">البحث عن عروض عقارية مطابقة لطلبات العملاء النشطة</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setSelectedRequestIds([])} className={`px-3 py-1.5 rounded-lg border font-bold cursor-pointer ${selectedRequestIds.length === 0 ? 'bg-[#142840] text-white' : 'bg-white'}`}>
              جميع الطلبات النشطة ({meta.active_requests?.length || 0})
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
            {(meta.active_requests || []).map((r: any) => (
              <label key={r.id} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={selectedRequestIds.includes(r.id)} onChange={() => toggleId(selectedRequestIds, setSelectedRequestIds, r.id)} />
                <div>
                  <div className="font-black text-[#142840]">{r.request_code} — {OP_LABEL[r.operation_type] || r.operation_type} {TYPE_LABEL[r.property_type] || r.property_type}</div>
                  <div className="text-slate-600">{r.all_kuwait ? 'جميع مناطق الكويت' : (r.preferred_areas || []).join('، ')} {r.budget_max ? `· حتى ${Number(r.budget_max).toLocaleString('en-US')} د.ك` : ''}</div>
                </div>
              </label>
            ))}
          </div>
          <SiteSelector />
          <div className="flex justify-end">
            <button type="button" disabled={searching} onClick={() => runSearch('offers')} className="px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
              <Search className="w-4 h-4" /> ابحث الآن
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: Search Buyers (linked to available properties) */}
      {tab === 'buyers' && (
        <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-3 text-xs">
          <div className="font-black text-sm text-[#142840]">البحث عن مشترين / مستأجرين لعقارات فيلا المتاحة</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setSelectedPropertyIds([])} className={`px-3 py-1.5 rounded-lg border font-bold cursor-pointer ${selectedPropertyIds.length === 0 ? 'bg-[#142840] text-white' : 'bg-white'}`}>
              جميع العقارات المتاحة ({meta.available_properties?.length || 0})
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
            {(meta.available_properties || []).map((p: any) => (
              <label key={p.id} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={selectedPropertyIds.includes(p.id)} onChange={() => toggleId(selectedPropertyIds, setSelectedPropertyIds, p.id)} />
                <div>
                  <div className="font-black text-[#142840]">{p.property_code} — {OP_LABEL[p.operation_type] || p.operation_type} {TYPE_LABEL[p.property_type] || p.property_type}</div>
                  <div className="text-slate-600">{p.governorate} / {p.area} {p.asking_price ? `· ${Number(p.asking_price).toLocaleString('en-US')} د.ك` : ''}</div>
                </div>
              </label>
            ))}
          </div>
          <SiteSelector />
          <div className="flex justify-end">
            <button type="button" disabled={searching} onClick={() => runSearch('buyers')} className="px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
              <Search className="w-4 h-4" /> ابحث الآن
            </button>
          </div>
        </div>
      )}

      {/* Tab 3: Custom Search */}
      {tab === 'custom' && (
        <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-3 text-xs">
          <div className="font-black text-sm text-[#142840]">معايير البحث المخصص</div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <select value={custom.operation_type} onChange={(e) => setCustom({ ...custom, operation_type: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
              <option value="">كل العمليات</option>
              {OPERATION_TYPES.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select value={custom.property_type} onChange={(e) => setCustom({ ...custom, property_type: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
              <option value="">كل الأنواع</option>
              {PROPERTY_TYPES.map((t: any) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <select value={custom.governorate} onChange={(e) => setCustom({ ...custom, governorate: e.target.value, areas: [] })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
              <option value="">جميع المحافظات</option>
              {Object.keys(KUWAIT_LOCATIONS).map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <input value={custom.specs} onChange={(e) => setCustom({ ...custom, specs: e.target.value })} placeholder="مواصفات خاصة (اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
            <input type="number" value={custom.area_min} onChange={(e) => setCustom({ ...custom, area_min: e.target.value })} placeholder="المساحة من م² (اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
            <input type="number" value={custom.area_max} onChange={(e) => setCustom({ ...custom, area_max: e.target.value })} placeholder="المساحة إلى م² (اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
            <input type="number" value={custom.price_min} onChange={(e) => setCustom({ ...custom, price_min: e.target.value })} placeholder="السعر من د.ك (اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
            <input type="number" value={custom.price_max} onChange={(e) => setCustom({ ...custom, price_max: e.target.value })} placeholder="السعر إلى د.ك (اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
          </div>
          {govAreas.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-wrap gap-2 max-h-32 overflow-y-auto">
              {govAreas.map((a) => (
                <label key={a} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border cursor-pointer">
                  <input type="checkbox" checked={custom.areas.includes(a)} onChange={() => setCustom({ ...custom, areas: custom.areas.includes(a) ? custom.areas.filter((x: string) => x !== a) : [...custom.areas, a] })} />
                  {a}
                </label>
              ))}
            </div>
          )}
          <SiteSelector />
          <div className="flex justify-end">
            <button type="button" disabled={searching} onClick={() => runSearch('custom')} className="px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
              <Search className="w-4 h-4" /> ابحث الآن
            </button>
          </div>
        </div>
      )}

      {/* Tab 4: Results & External Opportunities */}
      {tab === 'results' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {([['all', 'النشطة'], ['saved', 'المحفوظة'], ['following', 'قيد المتابعة'], ['imported', 'المستوردة'], ['excluded', 'المستبعدة']] as const).map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => setResultFilter(k)} className={`px-3 py-1.5 rounded-lg border font-bold cursor-pointer ${resultFilter === k ? 'bg-[#142840] text-white' : 'bg-white'}`}>{lbl}</button>
            ))}
          </div>
          {filteredResults.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#CDD5E0] p-8 text-center text-slate-500 font-bold">لا توجد نتائج مطابقة في هذا التصنيف. اضغط «ابحث الآن» لتشغيل بحث خارجي.</div>
          ) : (
            <div className="space-y-2.5">
              {filteredResults.map((r: any) => (
                <div key={r.id} className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-black text-sm text-[#142840]">{r.title}</div>
                      <div className="text-slate-600 font-bold">
                        الموقع: {r.site_name} · المعلن: {r.advertiser_name || '—'} · رقم الإعلان: {r.external_ad_id || '—'} · التاريخ: {r.ad_date || '—'}
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#142840] text-[#F3D78D] font-black">نسبة المطابقة: {r.match_score ?? '—'}%</span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-slate-700 font-bold">
                    <span>العملية: {OP_LABEL[r.operation_type] || r.operation_type || 'غير محدد'}</span>
                    <span>النوع: {TYPE_LABEL[r.property_type] || r.property_type || 'غير محدد'}</span>
                    <span>الموقع: {r.governorate || '—'} / {r.area || 'غير محدد'}</span>
                    <span>المساحة: {r.area_sqm ? `${r.area_sqm} م²` : 'غير متوفرة'}</span>
                    <span>السعر: {r.price ? `${Number(r.price).toLocaleString('en-US')} د.ك` : 'غير متوفر'}</span>
                  </div>
                  {r.specs_text && <div className="text-slate-600">{r.specs_text}</div>}
                  <div className="flex flex-wrap gap-1.5">
                    {(r.match_reasons || []).map((x: string, i: number) => <span key={i} className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold">✓ {x}</span>)}
                    {(r.match_differences || []).map((x: string, i: number) => <span key={i} className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-bold">! {x}</span>)}
                    {(r.missing_fields || []).length > 0 && <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">بيانات غير مذكورة في الإعلان: {(r.missing_fields || []).join('، ')}</span>}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    <a href={r.external_url} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg border border-[#CDD5E0] bg-white font-bold inline-flex items-center gap-1"><ExternalLink className="w-3.5 h-3.5" /> فتح الإعلان الأصلي</a>
                    {r.status !== 'saved' && <button type="button" onClick={() => updateResultStatus(r.id, 'saved')} className="px-3 py-1.5 rounded-lg border border-[#CDD5E0] bg-white font-bold inline-flex items-center gap-1 cursor-pointer"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> حفظ كفرصة خارجية</button>}
                    {r.status !== 'following' && <button type="button" onClick={() => updateResultStatus(r.id, 'following', window.prompt('ملاحظة المتابعة:') || '')} className="px-3 py-1.5 rounded-lg bg-[#142840] text-white font-bold inline-flex items-center gap-1 cursor-pointer"><BookmarkPlus className="w-3.5 h-3.5 text-[#D4AD58]" /> إضافة إلى المتابعة</button>}
                    {r.status !== 'imported' ? (
                      <button type="button" onClick={() => importResult(r)} className="px-3 py-1.5 rounded-lg bg-[#D4AD58] text-[#142840] font-black inline-flex items-center gap-1 cursor-pointer"><Download className="w-3.5 h-3.5" /> استيراد يدوي للمراجعة</button>
                    ) : <span className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 font-black">تم الاستيراد (مسودة #{r.imported_entity_id})</span>}
                    {r.status !== 'excluded' && <button type="button" onClick={() => { const reason = window.prompt('سبب الاستبعاد (إلزامي):'); if (reason && reason.trim()) updateResultStatus(r.id, 'excluded', reason); }} className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 font-bold inline-flex items-center gap-1 cursor-pointer"><Ban className="w-3.5 h-3.5" /> استبعاد</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Manage External Sites */}
      {tab === 'sites' && (
        <div className="space-y-3 text-xs">
          <form onSubmit={addSite} className="bg-white rounded-2xl border border-[#CDD5E0] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <input required value={newSite.name} onChange={(e) => setNewSite({ ...newSite, name: e.target.value })} placeholder="اسم الموقع العقاري *" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
            <input required value={newSite.url} onChange={(e) => setNewSite({ ...newSite, url: e.target.value })} placeholder="الرابط الإلكتروني https://... *" className="md:col-span-2 px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"><Plus className="w-4 h-4" /> إضافة وفحص الموقع</button>
          </form>

          {editingSite && (
            <form onSubmit={saveEditSite} className="bg-[#FFFDF7] rounded-2xl border border-[#D4AD58] p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5">
              <input required value={editingSite.name} onChange={(e) => setEditingSite({ ...editingSite, name: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
              <input required value={editingSite.url} onChange={(e) => setEditingSite({ ...editingSite, url: e.target.value })} className="md:col-span-2 px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditingSite(null)} className="px-3 py-2 rounded-xl border border-[#CDD5E0] bg-white cursor-pointer">إلغاء</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#142840] text-white font-bold cursor-pointer">حفظ</button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            {(meta.sites || []).map((s: any) => (
              <div key={s.id} className={`bg-white rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-2 ${s.is_active ? 'border-[#CDD5E0]' : 'opacity-60 border-slate-300'}`}>
                <div>
                  <div className="font-black text-sm text-[#142840]">{s.name}</div>
                  <div className="text-slate-500 break-all" dir="ltr">{s.url}</div>
                  <div className="mt-1 inline-flex items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded font-bold ${s.last_status === 'ready' ? 'bg-emerald-100 text-emerald-800' : s.last_status === 'blocked' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
                      {s.last_status === 'ready' ? 'متاح للبحث' : s.last_status === 'blocked' ? 'مقيد/محمي' : s.last_status}
                    </span>
                    <span className="text-slate-600">{s.last_status_note}</span>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => checkSite(s.id)} className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer"><RefreshCw className="w-3.5 h-3.5" /> فحص الربط</button>
                  <button type="button" onClick={() => setEditingSite({ ...s })} className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer"><Edit3 className="w-3.5 h-3.5" /> تعديل</button>
                  <button type="button" onClick={() => toggleSiteActive(s)} className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer"><Power className="w-3.5 h-3.5" /> {s.is_active ? 'تعطيل' : 'تفعيل'}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
