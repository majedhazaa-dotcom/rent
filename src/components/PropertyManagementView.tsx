import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2, Search, SlidersHorizontal, Table2, LayoutGrid, Plus, Trash2, RotateCcw,
  Send, Printer, Eye, Edit, CheckCircle2, AlertTriangle, X, ChevronLeft, ChevronRight,
  ArrowUp, ArrowDown, ArrowRight, Save
} from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  KUWAIT_LOCATIONS, GOVERNORATES, PROPERTY_TYPES, OPERATION_TYPES, getOperationLabel,
  FOLLOW_UP_STATUSES, SOURCE_TYPES, PROPERTY_TYPE_MAP, SITE_NATURES
} from '../../shared/constants';
import { UnifiedDispatchModal } from './UnifiedDispatchModal';
import { ReportPrintModal } from './ReportPrintModal';
import { A4PreviewModal } from './A4PreviewModal';

type TabKey = 'all' | 'sale' | 'exchange' | 'rent' | 'requests' | 'drafts' | 'archive' | 'trash';

const DEFAULT_COLUMNS = [
  { key: 'code', label: 'الرقم المرجعي', visible: true },
  { key: 'image', label: 'الصورة', visible: true },
  { key: 'operation', label: 'نوع العملية', visible: true },
  { key: 'property_type', label: 'نوع العقار', visible: true },
  { key: 'governorate', label: 'المحافظة', visible: true },
  { key: 'area', label: 'المنطقة', visible: true },
  { key: 'block', label: 'القطعة', visible: true },
  { key: 'site_nature', label: 'الموقع التفصيلي', visible: true },
  { key: 'area_sqm', label: 'المساحة', visible: true },
  { key: 'price', label: 'السعر', visible: true },
  { key: 'price_sqm', label: 'سعر المتر', visible: true },
  { key: 'source', label: 'مصدر العقار', visible: true },
  { key: 'agent', label: 'الموظف المسؤول', visible: true },
  { key: 'status', label: 'حالة العقار', visible: true },
  { key: 'updated_at', label: 'آخر تحديث', visible: true },
];

const toEnDigits = (s: any) =>
  String(s ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

const numOrNull = (v: any) => {
  const clean = toEnDigits(v).replace(/,/g, '').trim();
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
};

export const PublicBundleView: React.FC<{ token: string }> = ({ token }) => {
  const [bundle, setBundle] = useState<any>(null);
  const [likedIds, setLikedIds] = useState<number[]>([]);
  const [clientName, setClientName] = useState('');
  const [clientNote, setClientNote] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    fetch(`/api/property-management/public/bundle/${encodeURIComponent(token)}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) throw new Error(d.error || 'تعذر تحميل العروض');
        setBundle(d);
        setLikedIds(d.feedback?.liked_ids || []);
        setClientName(d.feedback?.client_name || '');
        setClientNote(d.feedback?.client_note || '');
      })
      .catch((e) => setErr(e.message));
  }, [token]);

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    const res = await fetch(`/api/property-management/public/bundle/${encodeURIComponent(token)}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ liked_ids: likedIds, client_name: clientName, client_note: clientNote }),
    });
    const d = await res.json();
    if (res.ok) setMsg(d.message);
  };

  if (err) return <div className="min-h-screen flex items-center justify-center bg-[#142840] text-white p-6" dir="rtl"><div className="bg-white text-red-700 p-6 rounded-2xl font-bold">{err}</div></div>;
  if (!bundle) return <div className="min-h-screen flex items-center justify-center bg-[#142840] text-[#F3D78D]" dir="rtl">جاري تحميل العروض...</div>;

  return (
    <div className="min-h-screen bg-[#F3F4F6] p-4 md:p-8" dir="rtl">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="bg-[#142840] text-white rounded-2xl p-6 border border-[#D4AD58]/40">
          <div className="text-xs text-[#F3D78D] font-bold">{bundle.company_name} — {bundle.company_phone}</div>
          <h1 className="text-xl font-black mt-1">{bundle.title}</h1>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(bundle.properties || []).map((p: any) => {
            const liked = likedIds.includes(p.id);
            return (
              <div key={p.id} className={`bg-white rounded-2xl border-2 p-4 space-y-2 text-xs ${liked ? 'border-[#D4AD58]' : 'border-slate-200'}`}>
                <div className="flex justify-between items-center">
                  <span className="font-mono font-black text-[#142840]">{p.property_code || `#${p.id}`}</span>
                  <button type="button" onClick={() => setLikedIds(liked ? likedIds.filter((x) => x !== p.id) : [...likedIds, p.id])} className={`px-3 py-1 rounded-xl font-black cursor-pointer ${liked ? 'bg-[#142840] text-[#F3D78D]' : 'bg-slate-100 text-slate-700'}`}>
                    {liked ? 'مختار ✓' : 'أعجبني'}
                  </button>
                </div>
                <div className="font-bold">{PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type} — {p.governorate} / {p.area}</div>
                <div className="text-slate-600">المساحة: {p.area_sqm || '—'} م² | السعر: {p.asking_price ? Number(p.asking_price).toLocaleString('en-US') + ' د.ك' : 'على السوم'}</div>
              </div>
            );
          })}
        </div>
        <form onSubmit={submitFeedback} className="bg-white rounded-2xl border p-5 space-y-3 text-xs">
          <input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="الاسم..." className="w-full px-3 py-2 rounded-xl border" />
          <textarea value={clientNote} onChange={(e) => setClientNote(e.target.value)} placeholder="ملاحظاتك..." rows={2} className="w-full px-3 py-2 rounded-xl border" />
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">إرسال الملاحظات</button>
          {msg && <div className="text-emerald-700 font-bold">{msg}</div>}
        </form>
      </div>
    </div>
  );
};

export const PropertyManagementView: React.FC<{
  user: any;
  companySettings?: Record<string, string>;
  onEditProperty: (id: number) => void;
  onNewProperty: () => void;
  onOpenRequestSection: () => void;
  onOpenMatching: () => void;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onRegisterDeal?: (prop: any) => void;
}> = ({
  user, companySettings = {}, onNewProperty, onOpenRequestSection, onRegisterDeal,
}) => {
  const [loading, setLoading] = useState(true);
  const [properties, setProperties] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [counters, setCounters] = useState<any>({});
  const [staff, setStaff] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [brokers, setBrokers] = useState<any[]>([]);
  const [columns, setColumns] = useState(DEFAULT_COLUMNS);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Navigation & Counter Selection
  const [tab, setTab] = useState<TabKey>('all');
  const [activeCounter, setActiveCounter] = useState<string>('total_properties');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showColModal, setShowColModal] = useState(false);

  // Filters
  const [quickQuery, setQuickQuery] = useState('');
  const [filterOp, setFilterOp] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterGovs, setFilterGovs] = useState<string[]>([]);
  const [filterAreas, setFilterAreas] = useState<string[]>([]);
  const [filterBlock, setFilterBlock] = useState('');
  const [filterStreet, setFilterStreet] = useState('');
  const [filterPlot, setFilterPlot] = useState('');
  const [filterRefCode, setFilterRefCode] = useState('');
  const [filterSite, setFilterSite] = useState('');
  const [filterDirections, setFilterDirections] = useState('');
  const [areaMode, setAreaMode] = useState<'range' | 'exact' | 'lt' | 'gt'>('range');
  const [areaMin, setAreaMin] = useState('');
  const [areaMax, setAreaMax] = useState('');
  const [priceMode, setPriceMode] = useState<'range' | 'exact' | 'lt' | 'gt' | 'unpriced'>('range');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [psqmMin, setPsqmMin] = useState('');
  const [psqmMax, setPsqmMax] = useState('');
  const [filterSaleMethod, setFilterSaleMethod] = useState('');
  const [filterSource, setFilterSource] = useState('');
  const [filterOfficeName, setFilterOfficeName] = useState('');
  const [filterBrokerName, setFilterBrokerName] = useState('');
  const [filterAgent, setFilterAgent] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [updatedFrom, setUpdatedFrom] = useState('');
  const [updatedTo, setUpdatedTo] = useState('');
  const [onlyStale, setOnlyStale] = useState(false);
  const [specsQuery, setSpecsQuery] = useState('');

  // Sort & Pagination
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'price_asc' | 'price_desc' | 'sqm_asc' | 'sqm_desc'>('date_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; item: any } | null>(null);
  const [dispatchTarget, setDispatchTarget] = useState<{ type: 'property' | 'client_request'; id: number | null; ids?: number[]; code: string } | null>(null);
  const [showPrintList, setShowPrintList] = useState(false);
  const [printListMode, setPrintListMode] = useState<'internal' | 'external'>('internal');
  const [a4Property, setA4Property] = useState<any | null>(null);

  // Full In-View Details & Inline Edit State (preserves all search & filters!)
  const [detailView, setDetailView] = useState<{ kind: 'property' | 'request'; item: any; full?: any; history?: any } | null>(null);
  const [isEditingDetail, setIsEditingDetail] = useState(false);
  const [editDraft, setEditDraft] = useState<any>(null);
  const [editDirty, setEditDirty] = useState(false);

  const isAdmin = Boolean(user?.role === 'admin' || user?.is_primary_admin || user?.job_role === 'super_admin');
  const pMap = user?.effective_permissions || {};
  const can = (k: string) => {
    if (isAdmin) return true;
    if (k === 'pm_view' && pMap.view_data) return true;
    return Boolean(pMap[k]);
  };
  const canSeeOwnersAndPhones = can('view_sources_phones');

  const notify = (type: 'ok' | 'err', text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 4500);
  };

  const loadBootstrap = async () => {
    setLoading(true);
    try {
      const data = await apiFetch('/api/property-management/bootstrap');
      setProperties(data.properties || []);
      setRequests(data.requests || []);
      setCounters(data.counters || {});
      setStaff(data.staff || []);
      setOffices(data.offices || []);
      setBrokers(data.brokers || []);
      const vp = data.preferences?.view_prefs;
      if (vp?.viewMode === 'table' || vp?.viewMode === 'cards') setViewMode(vp.viewMode);
      if (Array.isArray(vp?.columns) && vp.columns.length) {
        const savedMap = new Map(vp.columns.map((c: any) => [c.key, c]));
        const merged = vp.columns.filter((c: any) => DEFAULT_COLUMNS.some((d) => d.key === c.key));
        for (const d of DEFAULT_COLUMNS) if (!savedMap.has(d.key)) merged.push(d);
        setColumns(merged);
      }
    } catch (e: any) {
      notify('err', e.message || 'تعذر تحميل بيانات إدارة العقارات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadBootstrap(); }, []);

  const persistPrefs = async (patch: any) => {
    try {
      await apiFetch('/api/property-management/preferences', { method: 'PUT', body: JSON.stringify(patch) });
    } catch {}
  };

  const resetAllFilters = () => {
    setQuickQuery(''); setFilterOp(''); setFilterType(''); setFilterGovs([]); setFilterAreas([]);
    setFilterBlock(''); setFilterStreet(''); setFilterPlot(''); setFilterRefCode('');
    setFilterSite(''); setFilterDirections(''); setAreaMode('range'); setAreaMin(''); setAreaMax('');
    setPriceMode('range'); setPriceMin(''); setPriceMax(''); setPsqmMin(''); setPsqmMax('');
    setFilterSaleMethod(''); setFilterSource(''); setFilterOfficeName(''); setFilterBrokerName('');
    setFilterAgent(''); setFilterStatus(''); setCreatedFrom(''); setCreatedTo('');
    setUpdatedFrom(''); setUpdatedTo(''); setOnlyStale(false); setSpecsQuery('');
    setPage(1);
  };

  const handleCounterClick = (key: string) => {
    setActiveCounter(key);
    setSelectedIds([]);
    setPage(1);
    setFilterStatus('');
    setFilterOp('');
    if (key === 'total_properties') { setTab('all'); }
    else if (key === 'sale_properties') { setTab('sale'); }
    else if (key === 'exchange_properties') { setTab('exchange'); }
    else if (key === 'rent_properties') { setTab('rent'); }
    else if (key === 'client_requests') { setTab('requests'); }
    else if (key === 'negotiating_properties') { setTab('all'); setFilterStatus('negotiating'); }
    else if (key === 'sold_properties') { setTab('all'); setFilterStatus('sold'); }
    else if (key === 'rented_properties') { setTab('all'); setFilterStatus('rented'); }
  };

  // Filtered Items matching exact counters & all advanced filters
  const filteredItems = useMemo(() => {
    const isRequestsTab = tab === 'requests';
    let list: any[] = [];

    if (tab === 'trash') {
      list = [
        ...properties.filter((p) => p.is_deleted).map((p) => ({ ...p, __entity: 'property' })),
        ...requests.filter((r) => r.is_deleted).map((r) => ({ ...r, __entity: 'request' })),
      ];
    } else if (tab === 'archive') {
      list = [
        ...properties.filter((p) => !p.is_deleted && p.is_archived).map((p) => ({ ...p, __entity: 'property' })),
        ...requests.filter((r) => !r.is_deleted && r.is_archived).map((r) => ({ ...r, __entity: 'request' })),
      ];
    } else if (tab === 'drafts') {
      list = [
        ...properties.filter((p) => !p.is_deleted && p.is_draft).map((p) => ({ ...p, __entity: 'property' })),
        ...requests.filter((r) => !r.is_deleted && r.is_draft).map((r) => ({ ...r, __entity: 'request' })),
      ];
    } else if (isRequestsTab) {
      list = requests.filter((r) => !r.is_deleted && !r.is_archived && !r.is_draft).map((r) => ({ ...r, __entity: 'request' }));
    } else {
      const notClosed = (p: any) => !['sold', 'rented'].includes(p.followup_status);
      list = properties.filter((p) => {
        if (p.is_deleted || p.is_archived || p.is_draft) return false;
        if (tab === 'sale') return p.operation_type === 'sale' && notClosed(p);
        if (tab === 'exchange') return p.operation_type === 'exchange' && notClosed(p);
        if (tab === 'rent') return p.operation_type === 'rent' && notClosed(p);
        return true;
      }).map((p) => ({ ...p, __entity: 'property' }));
    }

    const q = toEnDigits(quickQuery).trim().toLowerCase();
    const sq = toEnDigits(specsQuery).trim().toLowerCase();
    const aMin = numOrNull(areaMin);
    const aMax = numOrNull(areaMax);
    const pMin = numOrNull(priceMin);
    const pMax = numOrNull(priceMax);
    const pmMin = numOrNull(psqmMin);
    const pmMax = numOrNull(psqmMax);

    const out = list.filter((item) => {
      const isReq = item.__entity === 'request';
      if (q) {
        const hay = toEnDigits([
          item.property_code, item.request_code, item.governorate, item.area, item.block,
          item.street, item.plot_number, item.house_number, item.assigned_agent_name,
          item.client_name, item.owner_name, item.owner_phone_override, item.cooperating_office_name,
          item.external_broker_name, item.notes, (item.preferred_areas || []).join(' '),
        ].filter(Boolean).join(' ')).toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (filterOp) {
        if (filterOp === 'req_buy' && !(isReq && (item.operation_type === 'sale' || item.operation_type === 'buy'))) return false;
        else if (filterOp === 'req_rent' && !(isReq && item.operation_type === 'rent')) return false;
        else if (filterOp !== 'req_buy' && filterOp !== 'req_rent' && item.operation_type !== filterOp) return false;
      }
      if (filterType && item.property_type !== filterType) return false;

      if (filterGovs.length) {
        const itemGovs = isReq ? (item.preferred_governorates || []) : [item.governorate];
        if (!filterGovs.some((g) => itemGovs.includes(g))) return false;
      }
      if (filterAreas.length) {
        const itemAreas = isReq ? (item.preferred_areas || []) : [item.area];
        if (!filterAreas.some((a) => itemAreas.includes(a))) return false;
      }
      if (!isReq && filterBlock && !toEnDigits(item.block || '').includes(toEnDigits(filterBlock).trim())) return false;
      if (!isReq && filterStreet && !toEnDigits(item.street || '').includes(toEnDigits(filterStreet).trim())) return false;
      if (!isReq && filterPlot && !toEnDigits(`${item.plot_number || ''} ${item.house_number || ''}`).includes(toEnDigits(filterPlot).trim())) return false;
      if (filterRefCode && !toEnDigits(item.property_code || item.request_code || '').toLowerCase().includes(toEnDigits(filterRefCode).trim().toLowerCase())) return false;

      if (!isReq && filterSite && item.site_nature !== filterSite) return false;
      if (!isReq && filterDirections && !String(item.property_directions || '').includes(filterDirections.trim())) return false;

      // Area filter
      const sqm = Number(isReq ? item.min_area_sqm : item.area_sqm) || 0;
      if (areaMode === 'exact' && aMin !== null && sqm !== aMin) return false;
      if (areaMode === 'lt' && aMin !== null && !(sqm > 0 && sqm < aMin)) return false;
      if (areaMode === 'gt' && aMin !== null && !(sqm > aMin)) return false;
      if (areaMode === 'range') {
        if (aMin !== null && sqm < aMin) return false;
        if (aMax !== null && sqm > aMax) return false;
      }

      // Price filter (never treat unpriced property as price 0!)
      const rawPrice = isReq ? item.budget_max : item.asking_price;
      const hasPrice = rawPrice !== null && rawPrice !== undefined && Number(rawPrice) > 0;
      const priceVal = hasPrice ? Number(rawPrice) : null;
      if (priceMode === 'unpriced' && hasPrice) return false;
      if (priceMode === 'exact' && pMin !== null && priceVal !== pMin) return false;
      if (priceMode === 'lt' && pMin !== null && (priceVal === null || priceVal >= pMin)) return false;
      if (priceMode === 'gt' && pMin !== null && (priceVal === null || priceVal <= pMin)) return false;
      if (priceMode === 'range') {
        if (pMin !== null && (priceVal === null || priceVal < pMin)) return false;
        if (pMax !== null && (priceVal === null || priceVal > pMax)) return false;
      }
      if (!isReq && (pmMin !== null || pmMax !== null)) {
        const psqm = Number(item.price_per_sqm) || 0;
        if (pmMin !== null && psqm < pmMin) return false;
        if (pmMax !== null && psqm > pmMax) return false;
      }
      if (!isReq && filterSaleMethod && item.sale_method !== filterSaleMethod) return false;

      // Source & Agent
      if (!isReq && filterSource && item.source_type !== filterSource) return false;
      if (!isReq && filterOfficeName && item.cooperating_office_name !== filterOfficeName) return false;
      if (!isReq && filterBrokerName && item.external_broker_name !== filterBrokerName) return false;
      if (filterAgent && String(item.assigned_agent_id || '') !== filterAgent && item.assigned_agent_name !== filterAgent) return false;

      // Status
      if (filterStatus) {
        if (isReq) {
          if (item.status !== filterStatus) return false;
        } else {
          if ((item.followup_status || 'available') !== filterStatus) return false;
        }
      }

      // Dates & Stale & Specs
      const cDate = String(item.created_at || '').slice(0, 10);
      const uDate = String(item.updated_at || item.created_at || '').slice(0, 10);
      if (createdFrom && cDate < createdFrom) return false;
      if (createdTo && cDate > createdTo) return false;
      if (updatedFrom && uDate < updatedFrom) return false;
      if (updatedTo && uDate > updatedTo) return false;
      if (onlyStale && !item.is_stale) return false;
      if (sq && can('pm_search')) {
        const specHay = toEnDigits(`${JSON.stringify(item.general_specs || {})} ${JSON.stringify(item.technical_specs || {})} ${item.notes || ''}`).toLowerCase();
        if (!specHay.includes(sq)) return false;
      }

      return true;
    });

    out.sort((a, b) => {
      const pa = Number(a.asking_price || a.budget_max || 0);
      const pb = Number(b.asking_price || b.budget_max || 0);
      const sa = Number(a.area_sqm || a.min_area_sqm || 0);
      const sb = Number(b.area_sqm || b.min_area_sqm || 0);
      const da = String(a.updated_at || a.created_at || '');
      const db = String(b.updated_at || b.created_at || '');
      if (sortBy === 'price_asc') return pa - pb;
      if (sortBy === 'price_desc') return pb - pa;
      if (sortBy === 'sqm_asc') return sa - sb;
      if (sortBy === 'sqm_desc') return sb - sa;
      if (sortBy === 'date_asc') return da.localeCompare(db);
      return db.localeCompare(da);
    });

    return out;
  }, [
    properties, requests, tab, quickQuery, filterOp, filterType, filterGovs, filterAreas,
    filterBlock, filterStreet, filterPlot, filterRefCode, filterSite, filterDirections,
    areaMode, areaMin, areaMax, priceMode, priceMin, priceMax, psqmMin, psqmMax,
    filterSaleMethod, filterSource, filterOfficeName, filterBrokerName, filterAgent,
    filterStatus, createdFrom, createdTo, updatedFrom, updatedTo, onlyStale, specsQuery, sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const pagedItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);
  const visibleCols = columns.filter((c) => c.visible);

  // Active Filter Chips
  const activeFilterChips = useMemo(() => {
    const chips: { label: string; clear: () => void }[] = [];
    if (quickQuery) chips.push({ label: `بحث: ${quickQuery}`, clear: () => setQuickQuery('') });
    if (filterOp) chips.push({ label: `العملية: ${getOperationLabel(filterOp)}`, clear: () => setFilterOp('') });
    if (filterType) chips.push({ label: `العقار: ${PROPERTY_TYPE_MAP[filterType]?.label || filterType}`, clear: () => setFilterType('') });
    if (filterGovs.length) chips.push({ label: `المحافظات: ${filterGovs.join('، ')}`, clear: () => setFilterGovs([]) });
    if (filterAreas.length) chips.push({ label: `المناطق: ${filterAreas.join('، ')}`, clear: () => setFilterAreas([]) });
    if (filterSite) chips.push({ label: `الموقع: ${filterSite}`, clear: () => setFilterSite('') });
    if (filterStatus) chips.push({ label: `الحالة: ${FOLLOW_UP_STATUSES.find((s) => s.value === filterStatus)?.label || filterStatus}`, clear: () => setFilterStatus('') });
    if (areaMin || areaMax) chips.push({ label: `المساحة: ${areaMin || '0'} - ${areaMax || '∞'}`, clear: () => { setAreaMin(''); setAreaMax(''); } });
    if (priceMin || priceMax || priceMode === 'unpriced') chips.push({ label: priceMode === 'unpriced' ? 'بدون سعر محدد' : `السعر: ${priceMin || '0'} - ${priceMax || '∞'}`, clear: () => { setPriceMin(''); setPriceMax(''); setPriceMode('range'); } });
    if (filterSource) chips.push({ label: `المصدر: ${SOURCE_TYPES.find((s) => s.value === filterSource)?.label || filterSource}`, clear: () => setFilterSource('') });
    if (onlyStale) chips.push({ label: 'تحتاج تحديث', clear: () => setOnlyStale(false) });
    return chips;
  }, [quickQuery, filterOp, filterType, filterGovs, filterAreas, filterSite, filterStatus, areaMin, areaMax, priceMin, priceMax, priceMode, filterSource, onlyStale]);

  // Open Details View
  const openDetails = async (item: any) => {
    const isReq = item.__entity === 'request' || Boolean(item.request_code);
    setIsEditingDetail(false);
    setEditDirty(false);
    if (isReq) {
      setDetailView({ kind: 'request', item });
      setEditDraft({ ...item });
      return;
    }
    setDetailView({ kind: 'property', item });
    setEditDraft({ ...item });
    try {
      const [full, history] = await Promise.all([
        apiFetch(`/api/properties/${item.id}`),
        apiFetch(`/api/property-management/property/${item.id}/full-history`).catch(() => null),
      ]);
      setDetailView({ kind: 'property', item, full, history });
      setEditDraft({ ...item, ...full });
    } catch {}
  };

  const handleCloseDetails = () => {
    if (isEditingDetail && editDirty && !window.confirm('لديك تعديلات غير محفوظة، هل تريد المغادرة دون حفظ؟')) return;
    setIsEditingDetail(false);
    setEditDirty(false);
    setDetailView(null);
  };

  const handleSaveDetailEdit = async () => {
    if (!detailView) return;
    try {
      if (detailView.kind === 'property') {
        await apiFetch(`/api/properties/${detailView.item.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            operation_type: editDraft.operation_type,
            property_type: editDraft.property_type,
            governorate: editDraft.governorate,
            area: editDraft.area,
            block: editDraft.block,
            street: editDraft.street,
            plot_number: editDraft.plot_number,
            house_number: editDraft.house_number,
            site_nature: editDraft.site_nature,
            area_sqm: editDraft.area_sqm ? Number(editDraft.area_sqm) : null,
            asking_price: editDraft.asking_price ? Number(editDraft.asking_price) : null,
            sale_method: editDraft.sale_method,
            followup_status: editDraft.followup_status,
            notes: editDraft.notes,
          }),
        });
        notify('ok', 'تم حفظ تعديلات العقار بنجاح');
      } else {
        await apiFetch(`/api/clients/requests/${detailView.item.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            operation_type: editDraft.operation_type,
            property_type: editDraft.property_type,
            preferred_governorates: editDraft.preferred_governorates,
            preferred_areas: editDraft.preferred_areas,
            min_area_sqm: editDraft.min_area_sqm ? Number(editDraft.min_area_sqm) : null,
            budget_min: editDraft.budget_min ? Number(editDraft.budget_min) : null,
            budget_max: editDraft.budget_max ? Number(editDraft.budget_max) : null,
            status: editDraft.status,
            notes: editDraft.notes,
          }),
        });
        notify('ok', 'تم حفظ تعديلات الطلب بنجاح');
      }
      setIsEditingDetail(false);
      setEditDirty(false);
      await loadBootstrap();
      setDetailView((prev) => (prev ? { ...prev, item: { ...prev.item, ...editDraft } } : null));
    } catch (e: any) {
      notify('err', e.message || 'تعذر حفظ التعديلات');
    }
  };

  const handleSoftDelete = async (item: any) => {
    const isReq = item.__entity === 'request' || Boolean(item.request_code);
    if (!window.confirm(`هل أنت متأكد من نقل ${isReq ? 'الطلب' : 'العقار'} (${item.property_code || item.request_code || `#${item.id}`}) إلى سلة المحذوفات؟`)) return;
    try {
      const res = await apiFetch(`/api/property-management/${isReq ? 'request' : 'property'}/${item.id}/soft-delete`, { method: 'POST' });
      notify('ok', res.message);
      if (detailView?.item?.id === item.id) setDetailView(null);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleRestore = async (item: any) => {
    const isReq = item.__entity === 'request' || Boolean(item.request_code);
    try {
      const res = await apiFetch(`/api/property-management/${isReq ? 'request' : 'property'}/${item.id}/restore`, { method: 'POST' });
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handlePermanentDelete = async (item: any) => {
    const code = item.property_code || item.request_code || `#${item.id}`;
    if (!window.confirm(`تحذير: هل أنت متأكد من الحذف النهائي للعقار (${code}) من قاعدة البيانات؟`)) return;
    try {
      const res = await apiFetch(`/api/property-management/property/${item.id}/permanent`, { method: 'DELETE' });
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleBulkAction = async (action: string, value?: any) => {
    if (!selectedIds.length) return;
    if (action === 'soft_delete' && !window.confirm(`نقل ${selectedIds.length} سجل إلى سلة المحذوفات؟`)) return;
    try {
      const res = await apiFetch('/api/property-management/bulk-action', {
        method: 'POST',
        body: JSON.stringify({ entity: tab === 'requests' ? 'request' : 'property', ids: selectedIds, action, value }),
      });
      setSelectedIds([]);
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  // Details Sub-View (Preserves all filters when clicking Back!)
  if (detailView) {
    const isProp = detailView.kind === 'property';
    const d = detailView.full || detailView.item;
    const statusLabel = isProp
      ? (FOLLOW_UP_STATUSES.find((s) => s.value === (d.followup_status || 'available'))?.label || 'متاح')
      : (d.status || 'نشط');

    return (
      <div className="space-y-4 text-xs" dir="rtl">
        <div className="bg-[#142840] text-white rounded-2xl p-4 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button onClick={handleCloseDetails} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 font-black cursor-pointer">
              <ArrowRight className="w-4 h-4" /> الرجوع إلى قائمة النتائج
            </button>
            <div>
              <div className="font-mono font-black text-base text-[#F3D78D]">{d.property_code || d.request_code || `#${d.id}`}</div>
              <div className="text-slate-300">{isProp ? `${getOperationLabel(d.operation_type)} — ${PROPERTY_TYPE_MAP[d.property_type]?.label || d.property_type}` : `طلب عميل: ${d.client_name || ''}`}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {can('pm_edit') && !isEditingDetail && (
              <button onClick={() => setIsEditingDetail(true)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer">
                <Edit className="w-3.5 h-3.5" /> تعديل
              </button>
            )}
            {isEditingDetail && (
              <>
                <button onClick={handleSaveDetailEdit} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-black cursor-pointer"><Save className="w-3.5 h-3.5" /> حفظ التعديلات</button>
                <button onClick={() => { if (!editDirty || window.confirm('تجاهل التعديلات غير المحفوظة؟')) { setIsEditingDetail(false); setEditDirty(false); setEditDraft({ ...d }); } }} className="px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer">إلغاء التعديل</button>
              </>
            )}
            {isProp && can('pm_print_export') && (
              <button onClick={() => setA4Property(d)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer"><Printer className="w-3.5 h-3.5" /> طباعة / PDF</button>
            )}
            {can('pm_dispatch') && (
              <button onClick={() => setDispatchTarget({ type: isProp ? 'property' : 'client_request', id: d.id, code: d.property_code || d.request_code || `#${d.id}` })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer"><Send className="w-3.5 h-3.5" /> إرسال ومشاركة</button>
            )}
            {isProp && onRegisterDeal && (
              <button onClick={() => onRegisterDeal(d)} className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white font-bold cursor-pointer">تسجيل صفقة</button>
            )}
            {can('pm_delete') && (
              <button onClick={() => handleSoftDelete(detailView.item)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-600 text-white font-bold cursor-pointer"><Trash2 className="w-3.5 h-3.5" /> حذف</button>
            )}
          </div>
        </div>

        {msg && (
          <div className={`px-4 py-2 rounded-xl border font-bold ${msg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>{msg.text}</div>
        )}

        {isEditingDetail ? (
          <div className="bg-white rounded-2xl border border-[#D4AD58] p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold mb-1">نوع العملية</label>
              <select value={editDraft.operation_type || 'sale'} onChange={(e) => { setEditDraft({ ...editDraft, operation_type: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border">
                {OPERATION_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">نوع العقار</label>
              <select value={editDraft.property_type || 'villa'} onChange={(e) => { setEditDraft({ ...editDraft, property_type: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border">
                {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            {isProp ? (
              <>
                <div><label className="block font-bold mb-1">المحافظة</label><input value={editDraft.governorate || ''} onChange={(e) => { setEditDraft({ ...editDraft, governorate: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">المنطقة</label><input value={editDraft.area || ''} onChange={(e) => { setEditDraft({ ...editDraft, area: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">القطعة</label><input value={editDraft.block || ''} onChange={(e) => { setEditDraft({ ...editDraft, block: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">الموقع التفصيلي</label><input value={editDraft.site_nature || ''} onChange={(e) => { setEditDraft({ ...editDraft, site_nature: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">المساحة (م²)</label><input type="number" value={editDraft.area_sqm || ''} onChange={(e) => { setEditDraft({ ...editDraft, area_sqm: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">السعر (د.ك)</label><input type="number" value={editDraft.asking_price || ''} onChange={(e) => { setEditDraft({ ...editDraft, asking_price: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div>
                  <label className="block font-bold mb-1">حالة العقار</label>
                  <select value={editDraft.followup_status || 'available'} onChange={(e) => { setEditDraft({ ...editDraft, followup_status: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border">
                    {FOLLOW_UP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>
              </>
            ) : (
              <>
                <div><label className="block font-bold mb-1">أقل مساحة (م²)</label><input type="number" value={editDraft.min_area_sqm || ''} onChange={(e) => { setEditDraft({ ...editDraft, min_area_sqm: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">الحد الأدنى للميزانية</label><input type="number" value={editDraft.budget_min || ''} onChange={(e) => { setEditDraft({ ...editDraft, budget_min: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">الحد الأعلى للميزانية</label><input type="number" value={editDraft.budget_max || ''} onChange={(e) => { setEditDraft({ ...editDraft, budget_max: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
              </>
            )}
            <div className="md:col-span-3"><label className="block font-bold mb-1">الملاحظات</label><textarea rows={3} value={editDraft.notes || ''} onChange={(e) => { setEditDraft({ ...editDraft, notes: e.target.value }); setEditDirty(true); }} className="w-full px-3 py-2 rounded-xl border" /></div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 bg-white rounded-2xl border p-5 space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div><span className="text-slate-500">الرقم المرجعي:</span> <b className="font-mono">{d.property_code || d.request_code || `#${d.id}`}</b></div>
                <div><span className="text-slate-500">نوع العملية:</span> <b>{getOperationLabel(d.operation_type)}</b></div>
                <div><span className="text-slate-500">نوع العقار:</span> <b>{PROPERTY_TYPE_MAP[d.property_type]?.label || d.property_type}</b></div>
                {isProp ? (
                  <>
                    <div><span className="text-slate-500">المحافظة / المنطقة:</span> <b>{d.governorate} / {d.area}</b></div>
                    <div><span className="text-slate-500">القطعة / الشارع:</span> <b>{d.block || '—'} / {d.street || '—'}</b></div>
                    <div><span className="text-slate-500">الموقع التفصيلي:</span> <b>{d.site_nature || '—'}</b></div>
                    <div><span className="text-slate-500">المساحة:</span> <b>{d.area_sqm ? `${d.area_sqm} م²` : '—'}</b></div>
                    <div><span className="text-slate-500">السعر:</span> <b className="text-[#142840]">{d.asking_price ? `${Number(d.asking_price).toLocaleString('en-US')} د.ك` : 'على السوم'}</b></div>
                    <div><span className="text-slate-500">سعر المتر:</span> <b>{d.price_per_sqm ? `${Number(d.price_per_sqm).toLocaleString('en-US')} د.ك` : '—'}</b></div>
                    <div><span className="text-slate-500">الحالة:</span> <b>{statusLabel}</b></div>
                    <div><span className="text-slate-500">الموظف المسؤول:</span> <b>{d.assigned_agent_name || '—'}</b></div>
                    <div><span className="text-slate-500">المصدر:</span> <b>{SOURCE_TYPES.find((s) => s.value === d.source_type)?.label || d.source_type}</b></div>
                  </>
                ) : (
                  <>
                    <div><span className="text-slate-500">العميل:</span> <b>{d.client_name || '—'}</b></div>
                    <div><span className="text-slate-500">الهاتف:</span> <b className="font-mono">{canSeeOwnersAndPhones ? (d.client_phone || '—') : 'مخفي'}</b></div>
                    <div><span className="text-slate-500">المناطق المطلوبة:</span> <b>{(d.preferred_areas || []).join('، ') || '—'}</b></div>
                    <div><span className="text-slate-500">المساحة المطلوبة:</span> <b>{d.min_area_sqm ? `${d.min_area_sqm} م²` : '—'}</b></div>
                    <div><span className="text-slate-500">الميزانية:</span> <b>{d.budget_max ? `${Number(d.budget_max).toLocaleString('en-US')} د.ك` : '—'}</b></div>
                    <div><span className="text-slate-500">الحالة:</span> <b>{statusLabel}</b></div>
                  </>
                )}
              </div>
              {isProp && canSeeOwnersAndPhones && (
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                  <b>بيانات المالك / المصدر السرية:</b> {d.owner_name_override || d.owner_name || '—'} — <span className="font-mono">{d.owner_phone_override || d.coop_broker_phone || d.external_broker_phone || '—'}</span>
                </div>
              )}
              <div className="p-3 rounded-xl bg-slate-50 border"><b>الملاحظات:</b> {d.notes || 'لا توجد ملاحظات'}</div>
              {isProp && Array.isArray(d.media) && d.media.length > 0 && (
                <div className="grid grid-cols-3 md:grid-cols-4 gap-2 pt-2">
                  {d.media.map((m: any) => (
                    m.media_type === 'video'
                      ? <video key={m.id} src={m.file_path} controls className="w-full h-24 rounded-xl object-cover" />
                      : <img key={m.id} src={m.file_path} alt="" className="w-full h-24 rounded-xl object-cover border" />
                  ))}
                </div>
              )}
            </div>
            <div className="bg-white rounded-2xl border p-4 space-y-2.5">
              <div className="font-black text-[#142840] border-b pb-2">سجل التحديثات والمتابعات</div>
              {detailView.history ? (
                <div className="space-y-2 text-[11px]">
                  <div><b>تغييرات السعر:</b> {(detailView.history.price_history || []).map((h: any) => `${h.old_price} -> ${h.new_price}`).join(' | ') || 'لا يوجد'}</div>
                  <div><b>المتابعات:</b> {(detailView.history.followups || []).map((f: any) => f.notes).slice(0, 4).join(' | ') || 'لا يوجد'}</div>
                  <div><b>عمليات الإرسال:</b> {(detailView.history.dispatch_logs || []).map((l: any) => l.recipient_name).slice(0, 5).join('، ') || 'لا يوجد'}</div>
                </div>
              ) : <div className="text-slate-400">جاري التحميل...</div>}
            </div>
          </div>
        )}

        {a4Property && <A4PreviewModal property={a4Property} user={user} onClose={() => setA4Property(null)} companySettings={companySettings} />}
        {dispatchTarget && <UnifiedDispatchModal open={Boolean(dispatchTarget)} onClose={() => setDispatchTarget(null)} entityType={dispatchTarget.type} entityId={dispatchTarget.id} entityCode={dispatchTarget.code} />}
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* Header */}
      <div className="bg-[#142840] text-white rounded-2xl p-4 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#D4AD58]/20 text-[#F3D78D] flex items-center justify-center"><Building2 className="w-5 h-5" /></div>
          <div>
            <h2 className="text-lg font-black text-[#F3D78D]">إدارة العقارات وطلبات العملاء</h2>
            <p className="text-[11px] text-slate-300">المركز الرئيسي للبحث، الفلترة، التعديل، الطباعة، والإرسال الموحد</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('pm_add') && (
            <>
              <button onClick={onNewProperty} className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black cursor-pointer"><Plus className="w-4 h-4" /> عقار جديد</button>
              <button onClick={onOpenRequestSection} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 font-bold cursor-pointer"><Plus className="w-4 h-4" /> طلب عميل</button>
            </>
          )}
        </div>
      </div>

      {msg && (
        <div className={`px-4 py-2.5 rounded-xl border font-bold flex items-center gap-2 ${msg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* 8 Interactive Counters */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2">
        {[
          { k: 'total_properties', lbl: 'إجمالي العقارات', val: counters.total_properties ?? 0 },
          { k: 'sale_properties', lbl: 'معروضة للبيع', val: counters.sale_properties ?? 0 },
          { k: 'exchange_properties', lbl: 'معروضة للبدل', val: counters.exchange_properties ?? 0 },
          { k: 'rent_properties', lbl: 'معروضة للتأجير', val: counters.rent_properties ?? 0 },
          { k: 'client_requests', lbl: 'طلبات العملاء', val: counters.client_requests ?? 0 },
          { k: 'negotiating_properties', lbl: 'قيد التفاوض', val: counters.negotiating_properties ?? 0 },
          { k: 'sold_properties', lbl: 'العقارات المباعة', val: counters.sold_properties ?? 0 },
          { k: 'rented_properties', lbl: 'العقارات المؤجرة', val: counters.rented_properties ?? 0 },
        ].map((c) => (
          <button
            key={c.k}
            onClick={() => handleCounterClick(c.k)}
            className={`p-3 rounded-2xl border text-right transition cursor-pointer ${
              activeCounter === c.k ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58] shadow' : 'bg-white text-[#142840] border-slate-200 hover:border-[#D4AD58]'
            }`}
          >
            <div className="text-[11px] font-bold opacity-80">{c.lbl}</div>
            <div className="text-lg font-black mt-0.5">{loading ? '—' : c.val}</div>
          </button>
        ))}
      </div>

      {/* Always-visible Quick Search + Advanced Toggle */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2.5">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
            <input
              value={quickQuery}
              onChange={(e) => { setQuickQuery(e.target.value); setPage(1); }}
              placeholder="بحث سريع برقم العقار، المنطقة، القطعة، المكتب، الموظف، أو الملاحظات..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 focus:border-[#D4AD58] outline-none"
            />
          </div>
          <button onClick={() => setShowAdvanced(!showAdvanced)} className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border font-bold cursor-pointer ${showAdvanced ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 border-slate-200'}`}>
            <SlidersHorizontal className="w-4 h-4" /> البحث المتقدم
          </button>
          {activeFilterChips.length > 0 && (
            <button onClick={resetAllFilters} className="px-3 py-2 rounded-xl bg-red-50 text-red-700 border border-red-200 font-bold cursor-pointer">مسح جميع الفلاتر</button>
          )}
        </div>

        {/* Active Filter Chips */}
        {activeFilterChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {activeFilterChips.map((ch, idx) => (
              <span key={idx} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#142840]/10 text-[#142840] font-bold">
                {ch.label}
                <button onClick={ch.clear} className="hover:text-red-600 cursor-pointer"><X className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}

        {/* Collapsible Advanced Filters */}
        {showAdvanced && (
          <div className="pt-3 border-t border-slate-200 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <div>
              <label className="block font-bold mb-1">نوع العملية</label>
              <select value={filterOp} onChange={(e) => setFilterOp(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {OPERATION_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                <option value="req_buy">طلب شراء</option>
                <option value="req_rent">طلب استئجار</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">نوع العقار</label>
              <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">المحافظات (متعدد)</label>
              <select value="" onChange={(e) => { const v = e.target.value; if (v && !filterGovs.includes(v)) setFilterGovs([...filterGovs, v]); }} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">+ اختر محافظة...</option>
                {GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">المناطق (متعدد)</label>
              <select value="" onChange={(e) => { const v = e.target.value; if (v && !filterAreas.includes(v)) setFilterAreas([...filterAreas, v]); }} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">+ اختر منطقة...</option>
                {(filterGovs.length ? filterGovs.flatMap((g) => KUWAIT_LOCATIONS[g] || []) : Object.values(KUWAIT_LOCATIONS).flat()).map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div><label className="block font-bold mb-1">القطعة</label><input value={filterBlock} onChange={(e) => setFilterBlock(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border" /></div>
            <div><label className="block font-bold mb-1">الشارع</label><input value={filterStreet} onChange={(e) => setFilterStreet(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border" /></div>
            <div><label className="block font-bold mb-1">رقم العقار / القسيمة</label><input value={filterPlot} onChange={(e) => setFilterPlot(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border" /></div>
            <div><label className="block font-bold mb-1">الرقم المرجعي</label><input value={filterRefCode} onChange={(e) => setFilterRefCode(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border" /></div>
            <div>
              <label className="block font-bold mb-1">الموقع التفصيلي</label>
              <select value={filterSite} onChange={(e) => setFilterSite(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {SITE_NATURES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div><label className="block font-bold mb-1">اتجاه الواجهة</label><input value={filterDirections} onChange={(e) => setFilterDirections(e.target.value)} placeholder="شمالية / شرقية..." className="w-full px-2.5 py-1.5 rounded-xl border" /></div>
            <div>
              <label className="block font-bold mb-1">نمط المساحة</label>
              <select value={areaMode} onChange={(e) => setAreaMode(e.target.value as any)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="range">من - إلى</option>
                <option value="exact">مساحة محددة</option>
                <option value="gt">أكبر من</option>
                <option value="lt">أقل من</option>
              </select>
            </div>
            <div className="flex gap-1 items-end">
              <input value={areaMin} onChange={(e) => setAreaMin(e.target.value)} placeholder={areaMode === 'range' ? 'من م²' : 'المساحة م²'} className="w-full px-2 py-1.5 rounded-xl border" />
              {areaMode === 'range' && <input value={areaMax} onChange={(e) => setAreaMax(e.target.value)} placeholder="إلى م²" className="w-full px-2 py-1.5 rounded-xl border" />}
            </div>
            <div>
              <label className="block font-bold mb-1">نمط السعر</label>
              <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as any)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="range">من - إلى</option>
                <option value="exact">سعر محدد</option>
                <option value="gt">أكبر من</option>
                <option value="lt">أقل من</option>
                <option value="unpriced">على السوم بدون سعر</option>
              </select>
            </div>
            <div className="flex gap-1 items-end">
              <input value={priceMin} disabled={priceMode === 'unpriced'} onChange={(e) => setPriceMin(e.target.value)} placeholder={priceMode === 'range' ? 'من د.ك' : 'السعر'} className="w-full px-2 py-1.5 rounded-xl border" />
              {priceMode === 'range' && <input value={priceMax} onChange={(e) => setPriceMax(e.target.value)} placeholder="إلى د.ك" className="w-full px-2 py-1.5 rounded-xl border" />}
            </div>
            <div>
              <label className="block font-bold mb-1">طريقة العرض</label>
              <select value={filterSaleMethod} onChange={(e) => setFilterSaleMethod(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                <option value="limit">حد</option>
                <option value="offer">سوم</option>
                <option value="final">نهائي</option>
                <option value="negotiable">مراجعة</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">مصدر العقار</label>
              <select value={filterSource} onChange={(e) => setFilterSource(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {SOURCE_TYPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">المكتب العقاري</label>
              <select value={filterOfficeName} onChange={(e) => setFilterOfficeName(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {offices.map((o) => <option key={o.id} value={o.office_name}>{o.office_name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">المسوّق الخارجي</label>
              <select value={filterBrokerName} onChange={(e) => setFilterBrokerName(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {brokers.map((b) => <option key={b.id} value={b.full_name}>{b.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">الموظف المسؤول</label>
              <select value={filterAgent} onChange={(e) => setFilterAgent(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {staff.map((st) => <option key={st.id} value={st.id}>{st.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">حالة العقار</label>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border">
                <option value="">الكل</option>
                {FOLLOW_UP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div><label className="block font-bold mb-1">آخر تحديث من</label><input type="date" value={updatedFrom} onChange={(e) => setUpdatedFrom(e.target.value)} className="w-full px-2 py-1.5 rounded-xl border" /></div>
            <div><label className="block font-bold mb-1">آخر تحديث إلى</label><input type="date" value={updatedTo} onChange={(e) => setUpdatedTo(e.target.value)} className="w-full px-2 py-1.5 rounded-xl border" /></div>
            <div><label className="block font-bold mb-1">بحث بالمواصفات والملاحظات</label><input value={specsQuery} onChange={(e) => setSpecsQuery(e.target.value)} className="w-full px-2.5 py-1.5 rounded-xl border" /></div>
            <label className="flex items-end pb-2 gap-1.5 font-bold cursor-pointer"><input type="checkbox" checked={onlyStale} onChange={(e) => setOnlyStale(e.target.checked)} /> تحتاج تحديث</label>
          </div>
        )}
      </div>

      {/* Tabs & View Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'all', label: 'جميع العقارات' },
            { key: 'sale', label: 'للبيع' },
            { key: 'exchange', label: 'للبدل' },
            { key: 'rent', label: 'للتأجير' },
            { key: 'requests', label: 'طلبات العملاء' },
            { key: 'drafts', label: 'المسودات' },
            { key: 'archive', label: 'الأرشيف' },
            ...((can('pm_delete') || can('pm_restore') || can('pm_permanent_delete')) ? [{ key: 'trash', label: 'سلة المحذوفات' }] : []),
          ].map((t) => (
            <button key={t.key} onClick={() => { setTab(t.key as TabKey); setSelectedIds([]); setPage(1); }} className={`px-3 py-1.5 rounded-xl font-black border cursor-pointer ${tab === t.key ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-white text-[#142840] border-slate-200'}`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 font-bold">
            <option value="date_desc">الأحدث تحديثاً</option>
            <option value="date_asc">الأقدم تحديثاً</option>
            <option value="price_asc">السعر: الأقل</option>
            <option value="price_desc">السعر: الأعلى</option>
            <option value="sqm_asc">المساحة: الأصغر</option>
            <option value="sqm_desc">المساحة: الأكبر</option>
          </select>
          <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 font-bold">
            {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n} / صفحة</option>)}
          </select>
          <button onClick={() => { setViewMode('table'); persistPrefs({ view_prefs: { viewMode: 'table', columns } }); }} className={`p-2 rounded-xl border cursor-pointer ${viewMode === 'table' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`} title="جدول"><Table2 className="w-4 h-4" /></button>
          <button onClick={() => { setViewMode('cards'); persistPrefs({ view_prefs: { viewMode: 'cards', columns } }); }} className={`p-2 rounded-xl border cursor-pointer ${viewMode === 'cards' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`} title="بطاقات"><LayoutGrid className="w-4 h-4" /></button>
          {tab !== 'requests' && <button onClick={() => setShowColModal(true)} className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer">الأعمدة</button>}
          {can('pm_print_export') && (
            <button onClick={() => { setPrintListMode('internal'); setShowPrintList(true); }} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"><Printer className="w-3.5 h-3.5" /> طباعة / PDF</button>
          )}
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#142840] text-white rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-black text-[#F3D78D]">المحدد: {selectedIds.length}</span>
            {selectedIds.length < filteredItems.length && (
              <button onClick={() => setSelectedIds(filteredItems.map((i) => i.id))} className="px-2.5 py-1 rounded-lg bg-white/15 font-bold cursor-pointer">تحديد جميع النتائج ({filteredItems.length})</button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {can('pm_dispatch') && tab !== 'trash' && (
              <button onClick={() => setDispatchTarget({ type: tab === 'requests' ? 'client_request' : 'property', id: selectedIds[0], ids: selectedIds, code: `${selectedIds.length} سجل` })} className="px-3 py-1.5 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer">إرسال المحدد</button>
            )}
            {can('pm_print_export') && (
              <button onClick={() => { setPrintListMode('external'); setShowPrintList(true); }} className="px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer">طباعة المحدد / PDF</button>
            )}
            {tab === 'trash' && can('pm_restore') && (
              <button onClick={() => handleBulkAction('restore')} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">استعادة المحدد</button>
            )}
            {tab !== 'trash' && can('pm_delete') && (
              <button onClick={() => handleBulkAction('soft_delete')} className="px-3 py-1.5 rounded-xl bg-red-600 text-white font-bold cursor-pointer">حذف للسلة</button>
            )}
            <button onClick={() => setSelectedIds([])} className="px-2.5 py-1 text-slate-300 cursor-pointer">إلغاء التحديد</button>
          </div>
        </div>
      )}

      {/* Results Count & Pagination */}
      <div className="flex items-center justify-between font-bold text-slate-600">
        <span>إجمالي النتائج المطابقة: {filteredItems.length}</span>
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="p-1 rounded border bg-white disabled:opacity-40 cursor-pointer"><ChevronRight className="w-4 h-4" /></button>
            <span>صفحة {page} من {totalPages}</span>
            <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="p-1 rounded border bg-white disabled:opacity-40 cursor-pointer"><ChevronLeft className="w-4 h-4" /></button>
          </div>
        )}
      </div>

      {/* View Mode: Table */}
      {viewMode === 'table' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-auto max-h-[600px]">
          <table className="w-full text-right border-collapse">
            <thead className="sticky top-0 z-10 bg-[#142840] text-[#F3D78D]">
              <tr>
                <th className="p-2.5 w-8">
                  <input type="checkbox" checked={pagedItems.length > 0 && pagedItems.every((i) => selectedIds.includes(i.id))} onChange={(e) => setSelectedIds(e.target.checked ? pagedItems.map((i) => i.id) : [])} />
                </th>
                {tab === 'requests' ? (
                  <>
                    <th className="p-2.5">الرمز</th>
                    <th className="p-2.5">نوع الطلب</th>
                    <th className="p-2.5">العقار المطلوب</th>
                    <th className="p-2.5">المناطق المطلوبة</th>
                    <th className="p-2.5">المواصفات / المساحة</th>
                    <th className="p-2.5">الميزانية</th>
                    <th className="p-2.5">العميل</th>
                    <th className="p-2.5">الحالة</th>
                    <th className="p-2.5">آخر تحديث</th>
                  </>
                ) : (
                  visibleCols.map((c) => <th key={c.key} className="p-2.5 whitespace-nowrap">{c.label}</th>)
                )}
                <th className="p-2.5">الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              {pagedItems.length === 0 ? (
                <tr><td colSpan={18} className="p-8 text-center text-slate-400 font-bold">لا توجد نتائج مطابقة للفلاتر الحالية</td></tr>
              ) : pagedItems.map((item) => {
                const isReq = item.__entity === 'request' || Boolean(item.request_code);
                const checked = selectedIds.includes(item.id);
                return (
                  <tr
                    key={`${isReq ? 'r' : 'p'}-${item.id}`}
                    onClick={() => openDetails(item)}
                    onContextMenu={(e) => { if (tab === 'trash' || can('pm_delete')) { e.preventDefault(); setContextMenu({ x: e.clientX, y: e.clientY, item }); } }}
                    className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="p-2.5" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={checked} onChange={(e) => setSelectedIds(e.target.checked ? [...selectedIds, item.id] : selectedIds.filter((x) => x !== item.id))} />
                    </td>
                    {isReq ? (
                      <>
                        <td className="p-2.5 font-mono font-black text-[#142840]">{item.request_code || `#${item.id}`}</td>
                        <td className="p-2.5">{getOperationLabel(item.operation_type)}</td>
                        <td className="p-2.5">{PROPERTY_TYPE_MAP[item.property_type]?.label || item.property_type}</td>
                        <td className="p-2.5">{(item.preferred_areas || []).join('، ') || '—'}</td>
                        <td className="p-2.5">{item.min_area_sqm ? `${item.min_area_sqm} م² فأكثر` : '—'}</td>
                        <td className="p-2.5 font-black">{item.budget_max ? `${Number(item.budget_max).toLocaleString('en-US')} د.ك` : '—'}</td>
                        <td className="p-2.5">{item.client_name || '—'}</td>
                        <td className="p-2.5">{item.status || 'نشط'}</td>
                        <td className="p-2.5 text-slate-500">{String(item.updated_at || item.created_at || '').slice(0, 10)}</td>
                      </>
                    ) : (
                      visibleCols.map((c) => {
                        if (c.key === 'code') return <td key={c.key} className="p-2.5 font-mono font-black text-[#142840] whitespace-nowrap">{item.property_code || `#${item.id}`}</td>;
                        if (c.key === 'image') return <td key={c.key} className="p-2">{item.cover_image ? <img src={item.cover_image} alt="" className="w-10 h-8 object-cover rounded border" /> : '—'}</td>;
                        if (c.key === 'operation') return <td key={c.key} className="p-2.5">{getOperationLabel(item.operation_type)}</td>;
                        if (c.key === 'property_type') return <td key={c.key} className="p-2.5">{PROPERTY_TYPE_MAP[item.property_type]?.label || item.property_type}</td>;
                        if (c.key === 'governorate') return <td key={c.key} className="p-2.5">{item.governorate || '—'}</td>;
                        if (c.key === 'area') return <td key={c.key} className="p-2.5">{item.area || '—'}</td>;
                        if (c.key === 'block') return <td key={c.key} className="p-2.5">{item.block || '—'}</td>;
                        if (c.key === 'site_nature') return <td key={c.key} className="p-2.5">{item.site_nature || '—'}</td>;
                        if (c.key === 'area_sqm') return <td key={c.key} className="p-2.5">{item.area_sqm ? `${item.area_sqm} م²` : '—'}</td>;
                        if (c.key === 'price') return <td key={c.key} className="p-2.5 font-black">{item.asking_price ? Number(item.asking_price).toLocaleString('en-US') : 'على السوم'}</td>;
                        if (c.key === 'price_sqm') return <td key={c.key} className="p-2.5">{item.price_per_sqm ? Number(item.price_per_sqm).toLocaleString('en-US') : '—'}</td>;
                        if (c.key === 'source') return <td key={c.key} className="p-2.5">{SOURCE_TYPES.find((s) => s.value === item.source_type)?.label || item.source_type}</td>;
                        if (c.key === 'agent') return <td key={c.key} className="p-2.5">{item.assigned_agent_name || '—'}</td>;
                        if (c.key === 'status') return <td key={c.key} className="p-2.5">{FOLLOW_UP_STATUSES.find((s) => s.value === (item.followup_status || 'available'))?.label || 'متاح'}</td>;
                        return <td key={c.key} className="p-2.5 text-slate-500">{String(item.updated_at || item.created_at || '').slice(0, 10)}</td>;
                      })
                    )}
                    <td className="p-2.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex gap-1">
                        <button onClick={() => openDetails(item)} className="p-1.5 rounded-lg border border-slate-200 hover:border-[#D4AD58] cursor-pointer" title="التفاصيل"><Eye className="w-3.5 h-3.5" /></button>
                        {tab === 'trash' && can('pm_restore') && (
                          <button onClick={() => handleRestore(item)} className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer" title="استعادة"><RotateCcw className="w-3.5 h-3.5" /></button>
                        )}
                        {tab === 'trash' && !isReq && can('pm_permanent_delete') && (
                          <button onClick={() => handlePermanentDelete(item)} className="p-1.5 rounded-lg bg-red-700 text-white cursor-pointer" title="حذف نهائي"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                        {tab !== 'trash' && can('pm_delete') && (
                          <button onClick={() => handleSoftDelete(item)} className="p-1.5 rounded-lg text-red-600 border border-red-200 cursor-pointer" title="حذف للسلة"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* View Mode: Cards */}
      {viewMode === 'cards' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {pagedItems.map((item) => {
            const isReq = item.__entity === 'request' || Boolean(item.request_code);
            return (
              <div key={`${isReq ? 'r' : 'p'}-${item.id}`} onClick={() => openDetails(item)} className="bg-white rounded-2xl border border-slate-200 hover:border-[#D4AD58] overflow-hidden shadow-sm cursor-pointer">
                {item.cover_image && <img src={item.cover_image} alt="" className="w-full h-36 object-cover" />}
                <div className="p-4 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-mono font-black text-[#142840]">{item.property_code || item.request_code || `#${item.id}`}</span>
                    <input type="checkbox" checked={selectedIds.includes(item.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSelectedIds(e.target.checked ? [...selectedIds, item.id] : selectedIds.filter((x) => x !== item.id))} />
                  </div>
                  <div className="font-bold">{getOperationLabel(item.operation_type)} — {PROPERTY_TYPE_MAP[item.property_type]?.label || item.property_type}</div>
                  <div className="text-slate-600">{isReq ? (item.preferred_areas || []).join('، ') : `${item.governorate} / ${item.area}`}</div>
                  <div className="flex justify-between font-black text-[#142840] pt-1 border-t">
                    <span>{item.area_sqm || item.min_area_sqm ? `${item.area_sqm || item.min_area_sqm} م²` : '—'}</span>
                    <span>{item.asking_price || item.budget_max ? `${Number(item.asking_price || item.budget_max).toLocaleString('en-US')} د.ك` : 'على السوم'}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Column Preferences Modal */}
      {showColModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setShowColModal(false)}>
          <div className="bg-white rounded-2xl border border-[#D4AD58] p-5 w-full max-w-md space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-2"><h3 className="font-black text-base text-[#142840]">إظهار وإخفاء الأعمدة</h3><button onClick={() => setShowColModal(false)} className="cursor-pointer"><X className="w-5 h-5" /></button></div>
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {columns.map((c, idx) => (
                <div key={c.key} className="flex items-center justify-between p-2 rounded-xl border">
                  <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={c.visible} onChange={(e) => setColumns(columns.map((x, i) => (i === idx ? { ...x, visible: e.target.checked } : x)))} />{c.label}</label>
                  <div className="flex gap-1">
                    <button disabled={idx === 0} onClick={() => { const n = [...columns]; [n[idx - 1], n[idx]] = [n[idx], n[idx - 1]]; setColumns(n); }} className="p-1 border rounded cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                    <button disabled={idx === columns.length - 1} onClick={() => { const n = [...columns]; [n[idx + 1], n[idx]] = [n[idx], n[idx + 1]]; setColumns(n); }} className="p-1 border rounded cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                  </div>
                </div>
              ))}
            </div>
            <button onClick={() => { persistPrefs({ view_prefs: { viewMode, columns } }); setShowColModal(false); }} className="w-full py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ</button>
          </div>
        </div>
      )}

      {/* Print List / Selected Modal (Internal vs External Marketing) */}
      <ReportPrintModal
        open={showPrintList}
        onClose={() => setShowPrintList(false)}
        title={`تقرير إدارة العقارات (${printListMode === 'external' ? 'نسخة تسويقية خارجية' : 'نسخة داخلية'})`}
        columns={[
          { key: 'code', label: 'الرمز', type: 'text' },
          { key: 'operation', label: 'العملية', type: 'text' },
          { key: 'type', label: 'النوع', type: 'text' },
          { key: 'location', label: 'الموقع', type: 'text' },
          { key: 'area_sqm', label: 'المساحة', type: 'number' },
          { key: 'price', label: 'السعر', type: 'number' },
          ...(printListMode === 'internal' ? [{ key: 'agent', label: 'المسؤول', type: 'text' }] : []),
        ]}
        rows={(selectedIds.length ? filteredItems.filter((i) => selectedIds.includes(i.id)) : filteredItems).map((i) => ({
          code: i.property_code || i.request_code || `#${i.id}`,
          operation: getOperationLabel(i.operation_type),
          type: PROPERTY_TYPE_MAP[i.property_type]?.label || i.property_type,
          location: i.__entity === 'request' ? (i.preferred_areas || []).join('، ') : `${i.governorate || ''} / ${i.area || ''}`,
          area_sqm: i.area_sqm || i.min_area_sqm || 0,
          price: i.asking_price || i.budget_max || 0,
          agent: i.assigned_agent_name || i.client_name || '',
        }))}
        filterSummary={`النتائج: ${selectedIds.length || filteredItems.length}`}
        companySettings={companySettings}
      />

      {dispatchTarget && (
        <UnifiedDispatchModal open={Boolean(dispatchTarget)} onClose={() => setDispatchTarget(null)} entityType={dispatchTarget.type} entityId={dispatchTarget.id} entityCode={dispatchTarget.code} />
      )}

      {contextMenu && (
        <div className="fixed inset-0 z-50" onClick={() => setContextMenu(null)} onContextMenu={(e) => { e.preventDefault(); setContextMenu(null); }}>
          <div className="fixed bg-white rounded-xl shadow-2xl border border-slate-200 py-1.5 min-w-[180px] text-xs font-bold text-[#142840]" style={{ top: Math.min(contextMenu.y, window.innerHeight - 140), left: Math.min(contextMenu.x, window.innerWidth - 200) }} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => { openDetails(contextMenu.item); setContextMenu(null); }} className="w-full text-right px-3 py-2 hover:bg-slate-50 cursor-pointer">عرض التفاصيل</button>
            {tab === 'trash' && can('pm_restore') && <button onClick={() => { handleRestore(contextMenu.item); setContextMenu(null); }} className="w-full text-right px-3 py-2 hover:bg-emerald-50 text-emerald-700 cursor-pointer">استعادة</button>}
            {tab === 'trash' && can('pm_permanent_delete') && !(contextMenu.item.__entity === 'request' || Boolean(contextMenu.item.request_code)) && <button onClick={() => { handlePermanentDelete(contextMenu.item); setContextMenu(null); }} className="w-full text-right px-3 py-2 hover:bg-red-50 text-red-700 cursor-pointer">حذف نهائي</button>}
            {tab !== 'trash' && can('pm_delete') && <button onClick={() => { handleSoftDelete(contextMenu.item); setContextMenu(null); }} className="w-full text-right px-3 py-2 hover:bg-red-50 text-red-600 cursor-pointer">نقل إلى السلة</button>}
          </div>
        </div>
      )}
    </div>
  );
};
