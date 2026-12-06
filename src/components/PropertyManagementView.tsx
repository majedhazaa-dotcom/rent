import React, { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  Building2, Search, Sparkles, SlidersHorizontal, Table2, LayoutGrid, Map as MapIcon,
  Maximize2, Minimize2, Plus, Star, Pin, Copy, Trash2, RotateCcw, Send, Printer,
  FileSpreadsheet, History, Scale, Link2, Eye, Edit, CheckCircle2, AlertTriangle, X,
  Bookmark, ChevronLeft, ChevronRight, ArrowUp, ArrowDown
} from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  KUWAIT_LOCATIONS, PROPERTY_TYPES, OPERATION_TYPES, FOLLOW_UP_STATUSES,
  SOURCE_TYPES, PROPERTY_TYPE_MAP
} from '../../shared/constants';
import { PropertiesMapView } from './PropertiesMapView';
import { UnifiedDispatchModal } from './UnifiedDispatchModal';
import { ReportPrintModal } from './ReportPrintModal';

type TabKey = 'all' | 'sale' | 'rent' | 'exchange' | 'requests' | 'drafts' | 'archive' | 'trash';

const DEFAULT_COLUMNS = [
  { key: 'code', label: 'الرمز', visible: true },
  { key: 'type', label: 'النوع والعملية', visible: true },
  { key: 'location', label: 'المحافظة والمنطقة', visible: true },
  { key: 'area_sqm', label: 'المساحة (م²)', visible: true },
  { key: 'price', label: 'السعر (د.ك)', visible: true },
  { key: 'price_sqm', label: 'سعر المتر', visible: true },
  { key: 'status', label: 'الحالة', visible: true },
  { key: 'agent', label: 'المسؤول', visible: true },
  { key: 'matches', label: 'المطابقات', visible: true },
  { key: 'updated_at', label: 'آخر تحديث', visible: true },
];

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
          <p className="text-xs text-slate-300 mt-1">يمكنك اختيار العقارات التي تناسبك وإرسال ملاحظاتك مباشرة للمستشار العقاري.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(bundle.properties || []).map((p: any) => {
            const liked = likedIds.includes(p.id);
            const ptLabel = PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type;
            return (
              <div key={p.id} className={`bg-white rounded-2xl border-2 p-4 space-y-2 text-xs ${liked ? 'border-[#D4AD58]' : 'border-slate-200'}`}>
                <div className="flex justify-between items-center">
                  <span className="font-mono font-black text-[#142840]">{p.property_code || `#${p.id}`}</span>
                  <button
                    type="button"
                    onClick={() => setLikedIds(liked ? likedIds.filter((x) => x !== p.id) : [...likedIds, p.id])}
                    className={`px-3 py-1 rounded-xl font-black cursor-pointer ${liked ? 'bg-[#142840] text-[#F3D78D]' : 'bg-slate-100 text-slate-700'}`}
                  >
                    {liked ? '✓ أعجبني' : 'تحديد كخيار مناسب'}
                  </button>
                </div>
                <div className="font-black text-sm text-[#142840]">{ptLabel} — {p.governorate} / {p.area}</div>
                <div className="text-slate-600 font-bold">المساحة: {p.area_sqm || '—'} م² | السعر: {p.asking_price ? Number(p.asking_price).toLocaleString('en-US') + ' د.ك' : '—'}</div>
                {p.public_description && <p className="text-slate-500">{p.public_description}</p>}
              </div>
            );
          })}
        </div>

        <form onSubmit={submitFeedback} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
          <div className="font-black text-[#142840]">إرسال اختيارك وملاحظاتك</div>
          <input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="الاسم (اختياري)" className="w-full px-3 py-2 rounded-xl border border-slate-200" />
          <textarea rows={3} value={clientNote} onChange={(e) => setClientNote(e.target.value)} placeholder="ملاحظاتك أو مواعيد المعاينة المناسبة..." className="w-full px-3 py-2 rounded-xl border border-slate-200" />
          {msg && <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 font-bold">{msg}</div>}
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">إرسال الاختيارات</button>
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
  user,
  companySettings = {},
  onEditProperty,
  onNewProperty,
  onOpenRequestSection,
  onOpenMatching,
  sidebarCollapsed = false,
  onToggleSidebar,
  onRegisterDeal,
}) => {
  const [loading, setLoading] = useState(true);
  const [properties, setProperties] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [counters, setCounters] = useState<any>({});
  const [staff, setStaff] = useState<any[]>([]);
  const [savedSearches, setSavedSearches] = useState<any[]>([]);
  const [recentViewed, setRecentViewed] = useState<number[]>([]);
  const [columns, setColumns] = useState(DEFAULT_COLUMNS);

  const [tab, setTab] = useState<TabKey>('all');
  const [viewMode, setViewMode] = useState<'table' | 'cards' | 'map'>('table');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showColModal, setShowColModal] = useState(false);

  // Filters
  const [quickQuery, setQuickQuery] = useState('');
  const [smartQuery, setSmartQuery] = useState('');
  const [filterGov, setFilterGov] = useState('');
  const [filterAreas, setFilterAreas] = useState<string[]>([]);
  const [filterType, setFilterType] = useState('');
  const [filterOp, setFilterOp] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterSource, setFilterSource] = useState('');
  const [filterAgent, setFilterAgent] = useState('');
  const [filterBlock, setFilterBlock] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minSqm, setMinSqm] = useState('');
  const [maxSqm, setMaxSqm] = useState('');
  const [onlyStale, setOnlyStale] = useState(false);
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyPendingApproval, setOnlyPendingApproval] = useState(false);
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'price_asc' | 'price_desc' | 'sqm_asc' | 'sqm_desc' | 'psqm_asc' | 'psqm_desc'>('date_desc');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [detailItem, setDetailItem] = useState<any | null>(null);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; item: any } | null>(null);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [copyTarget, setCopyTarget] = useState<any | null>(null);
  const [copyForm, setCopyForm] = useState({ keep_owner_source: true, asking_price: '', area_sqm: '', notes: '' });
  const [historyTarget, setHistoryTarget] = useState<{ item: any; data: any } | null>(null);
  const [dispatchTarget, setDispatchTarget] = useState<{ type: 'property' | 'client_request'; id: number; code: string } | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [bulkStatus, setBulkStatus] = useState('available');
  const [bulkAgentId, setBulkAgentId] = useState('');
  const [presetName, setPresetName] = useState('');
  const [bundleUrl, setBundleUrl] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isAdmin = user?.role === 'admin' || user?.is_primary_admin || user?.job_role === 'super_admin';
  const pMap = user?.effective_permissions || {};
  const can = (k: string) => isAdmin || Boolean(pMap[k]) || (k === 'pm_view' && Boolean(pMap.view_data));

  const notify = (type: 'ok' | 'err', text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 5000);
  };

  const loadBootstrap = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/property-management/bootstrap');
      setProperties(res.properties || []);
      setRequests(res.requests || []);
      setCounters(res.counters || {});
      setStaff(res.staff || []);
      setSavedSearches(res.preferences?.saved_searches || []);
      setRecentViewed(res.preferences?.recent_viewed || []);
      const vp = res.preferences?.view_prefs || {};
      if (vp.viewMode) setViewMode(vp.viewMode);
      if (vp.sortBy) setSortBy(vp.sortBy);
      if (Array.isArray(vp.columns) && vp.columns.length) setColumns(vp.columns);
    } catch (e: any) {
      notify('err', e.message || 'تعذر تحميل إدارة العقارات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadBootstrap(); }, []);

  const persistPrefs = (patch: any) => {
    apiFetch('/api/property-management/preferences', { method: 'POST', body: JSON.stringify(patch) }).catch(() => {});
  };

  const resetFilters = () => {
    setQuickQuery(''); setSmartQuery(''); setFilterGov(''); setFilterAreas([]);
    setFilterType(''); setFilterOp(''); setFilterStatus(''); setFilterSource('');
    setFilterAgent(''); setFilterBlock(''); setMinPrice(''); setMaxPrice('');
    setMinSqm(''); setMaxSqm(''); setOnlyStale(false); setOnlyDuplicates(false);
    setOnlyFavorites(false); setOnlyPendingApproval(false); setPage(1);
  };

  const handleCounterClick = (key: string) => {
    resetFilters();
    if (key === 'total') setTab('all');
    else if (key === 'sale') setTab('sale');
    else if (key === 'rent') setTab('rent');
    else if (key === 'exchange') setTab('exchange');
    else if (key === 'requests') setTab('requests');
    else if (key === 'available') { setTab('all'); setFilterStatus('available'); }
    else if (key === 'negotiating') { setTab('all'); setFilterStatus('negotiating'); }
    else if (key === 'stale') { setTab('all'); setOnlyStale(true); }
    else if (key === 'pending') { setTab('all'); setOnlyPendingApproval(true); }
    else if (key === 'sold_rented') { setTab('all'); setFilterStatus('sold_rented'); }
    else if (key === 'drafts') setTab('drafts');
  };

  const filteredItems = useMemo(() => {
    const isReqTab = tab === 'requests';
    let list: any[] = [];

    if (isReqTab) {
      list = requests.filter((r) => !r.is_deleted && !r.is_archived && !r.is_draft);
    } else if (tab === 'trash') {
      list = [
        ...properties.filter((p) => p.is_deleted).map((p) => ({ ...p, __entity: 'property' })),
        ...requests.filter((r) => r.is_deleted).map((r) => ({ ...r, __entity: 'request' })),
      ];
    } else if (tab === 'archive') {
      list = properties.filter((p) => !p.is_deleted && p.is_archived);
    } else if (tab === 'drafts') {
      list = properties.filter((p) => !p.is_deleted && p.is_draft);
    } else {
      list = properties.filter((p) => !p.is_deleted && !p.is_archived && !p.is_draft);
      if (tab === 'sale') list = list.filter((p) => p.operation_type === 'sale');
      if (tab === 'rent') list = list.filter((p) => p.operation_type === 'rent');
      if (tab === 'exchange') list = list.filter((p) => p.operation_type === 'exchange');
    }

    const q = quickQuery.trim().toLowerCase();
    const sqTokens = smartQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);

    list = list.filter((item) => {
      if (onlyStale && !item.is_stale) return false;
      if (onlyDuplicates && !item.is_duplicate) return false;
      if (onlyFavorites && !item.is_favorite) return false;
      if (onlyPendingApproval && item.approval_status !== 'pending') return false;
      if (filterGov && item.governorate !== filterGov && !(item.preferred_governorates || []).includes(filterGov)) return false;
      if (filterAreas.length > 0) {
        const itemAreas = item.area ? [item.area] : (item.preferred_areas || []);
        if (!filterAreas.some((a) => itemAreas.includes(a))) return false;
      }
      if (filterType && item.property_type !== filterType) return false;
      if (filterOp && item.operation_type !== filterOp) return false;
      if (filterStatus) {
        if (filterStatus === 'sold_rented') {
          if (!['sold', 'rented'].includes(item.followup_status)) return false;
        } else if ((item.followup_status || item.status) !== filterStatus) return false;
      }
      if (filterSource && item.source_type !== filterSource) return false;
      if (filterAgent && String(item.assigned_agent_id || '') !== filterAgent) return false;
      if (filterBlock && !String(item.block || '').includes(filterBlock)) return false;

      const price = Number(item.asking_price ?? item.budget_max ?? 0);
      if (minPrice && price < Number(minPrice)) return false;
      if (maxPrice && price > Number(maxPrice)) return false;
      const sqm = Number(item.area_sqm ?? 0);
      if (minSqm && sqm < Number(minSqm)) return false;
      if (maxSqm && sqm > Number(maxSqm)) return false;

      const haystack = [
        item.property_code, item.request_code, item.governorate, item.area,
        item.block, item.notes, item.public_description, item.assigned_agent_name,
        item.owner_name_override, item.owner_phone_override, item.client_name, item.client_phone,
        PROPERTY_TYPE_MAP[item.property_type]?.label,
        JSON.stringify(item.general_specs || {}), JSON.stringify(item.technical_specs || {}),
      ].join(' ').toLowerCase();

      if (q && !haystack.includes(q)) return false;
      if (sqTokens.length && !sqTokens.every((t) => haystack.includes(t))) return false;
      return true;
    });

    list.sort((a, b) => {
      if (Boolean(b.is_pinned) !== Boolean(a.is_pinned)) return b.is_pinned ? 1 : -1;
      const pa = Number(a.asking_price ?? a.budget_max ?? 0);
      const pb = Number(b.asking_price ?? b.budget_max ?? 0);
      const sa = Number(a.area_sqm ?? 0);
      const sb = Number(b.area_sqm ?? 0);
      const psa = Number(a.price_per_sqm ?? 0);
      const psb = Number(b.price_per_sqm ?? 0);
      if (sortBy === 'price_asc') return pa - pb;
      if (sortBy === 'price_desc') return pb - pa;
      if (sortBy === 'sqm_asc') return sa - sb;
      if (sortBy === 'sqm_desc') return sb - sa;
      if (sortBy === 'psqm_asc') return psa - psb;
      if (sortBy === 'psqm_desc') return psb - psa;
      if (sortBy === 'date_asc') return String(a.created_at || '').localeCompare(String(b.created_at || ''));
      return Number(b.id) - Number(a.id);
    });

    return list;
  }, [
    tab, properties, requests, quickQuery, smartQuery, filterGov, filterAreas, filterType,
    filterOp, filterStatus, filterSource, filterAgent, filterBlock, minPrice, maxPrice,
    minSqm, maxSqm, onlyStale, onlyDuplicates, onlyFavorites, onlyPendingApproval, sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const pagedItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);

  const openDetails = (item: any) => {
    setDetailItem(item);
    if (tab !== 'requests' && item.id) {
      const next = [item.id, ...recentViewed.filter((x) => x !== item.id)].slice(0, 6);
      setRecentViewed(next);
      persistPrefs({ recent_viewed: next });
    }
  };

  const handleToggleFlag = async (id: number, flag: 'is_favorite' | 'is_pinned' | 'is_archived') => {
    try {
      await apiFetch(`/api/property-management/property/${id}/toggle-flag`, { method: 'POST', body: JSON.stringify({ flag }) });
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleSoftDelete = async (item: any) => {
    if (!window.confirm('هل أنت متأكد من نقل هذا السجل إلى سلة المحذوفات؟')) return;
    const isReq = tab === 'requests' || item.__entity === 'request';
    try {
      const res = await apiFetch(`/api/property-management/${isReq ? 'request' : 'property'}/${item.id}/soft-delete`, { method: 'POST' });
      notify('ok', res.message);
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
    if (!window.confirm(`تحذير: هل أنت متأكد من الحذف النهائي للعقار (${code}) من قاعدة البيانات؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    try {
      const res = await apiFetch(`/api/property-management/property/${item.id}/permanent`, { method: 'DELETE' });
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleBulkPermanentDelete = async () => {
    if (!selectedIds.length) return;
    if (!window.confirm(`تحذير: هل أنت متأكد من الحذف النهائي لعدد ${selectedIds.length} سجل من قاعدة البيانات؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    try {
      const res = await apiFetch('/api/property-management/trash/bulk-permanent-delete', {
        method: 'POST',
        body: JSON.stringify({ entity: 'property', ids: selectedIds }),
      });
      setSelectedIds([]);
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleEmptyTrash = async () => {
    if (!window.confirm('تحذير: هل أنت متأكد من إفراغ سلة المحذوفات بالكامل؟ سيتم حذف جميع العقارات غير المرتبطة بصفقات أو سجلات مالية نهائياً من قاعدة البيانات.')) return;
    try {
      const res = await apiFetch('/api/property-management/trash/empty', {
        method: 'POST',
        body: JSON.stringify({ entity: 'property' }),
      });
      setSelectedIds([]);
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleCopySubmit = async () => {
    if (!copyTarget) return;
    try {
      const res = await apiFetch(`/api/property-management/property/${copyTarget.id}/copy`, {
        method: 'POST',
        body: JSON.stringify(copyForm),
      });
      setCopyTarget(null);
      notify('ok', res.message);
      await loadBootstrap();
      onEditProperty(res.id);
    } catch (e: any) { notify('err', e.message); }
  };

  const handleOpenHistory = async (item: any) => {
    try {
      const data = await apiFetch(`/api/property-management/property/${item.id}/full-history`);
      setHistoryTarget({ item, data });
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

  const handleCreateBundle = async () => {
    if (!selectedIds.length) return;
    try {
      const res = await apiFetch('/api/property-management/bundles', {
        method: 'POST',
        body: JSON.stringify({ title: 'مجموعة عروض مختارة من شركة فيلا', property_ids: selectedIds }),
      });
      const fullUrl = `${window.location.origin}${res.url}`;
      setBundleUrl(fullUrl);
      notify('ok', res.message);
    } catch (e: any) { notify('err', e.message); }
  };

  const handleSavePreset = () => {
    if (!presetName.trim()) return;
    const next = [
      ...savedSearches,
      { id: Date.now(), name: presetName.trim(), filterGov, filterAreas, filterType, filterOp, filterStatus, minPrice, maxPrice, minSqm, maxSqm, smartQuery },
    ];
    setSavedSearches(next);
    setPresetName('');
    persistPrefs({ saved_searches: next });
    notify('ok', 'تم حفظ شروط البحث');
  };

  const handleExportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('إدارة العقارات', { views: [{ rightToLeft: true }] });
    ws.addRow(['الرمز', 'العملية', 'النوع', 'المحافظة', 'المنطقة', 'المساحة', 'السعر', 'سعر المتر', 'الحالة', 'المسؤول']);
    for (const item of filteredItems) {
      ws.addRow([
        item.property_code || item.request_code || `#${item.id}`,
        OPERATION_TYPES.find((o) => o.value === item.operation_type)?.label || item.operation_type,
        PROPERTY_TYPE_MAP[item.property_type]?.label || item.property_type,
        item.governorate || '',
        item.area || (item.preferred_areas || []).join('، '),
        item.area_sqm || '',
        item.asking_price || item.budget_max || '',
        item.price_per_sqm || '',
        FOLLOW_UP_STATUSES.find((s) => s.value === item.followup_status)?.label || item.status || '',
        item.assigned_agent_name || '',
      ]);
    }
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `villa-properties-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
  };

  const visibleCols = columns.filter((c) => c.visible);

  if (loading) {
    return <div className="p-8 text-center text-sm font-bold text-[#142840]">جاري تحميل قسم إدارة العقارات...</div>;
  }

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* Header */}
      <div className="bg-gradient-to-l from-[#142840] to-[#1D3557] text-white rounded-2xl p-5 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#F3D78D] flex items-center gap-2"><Building2 className="w-5 h-5" /> إدارة العقارات والطلبات</h1>
          <p className="text-slate-300 mt-1">مركز العمليات الشامل للعقارات والطلبات، البحث الذكي، المقارنة، النسخ، الإرسال، وسلة المحذوفات</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onToggleSidebar && (
            <button onClick={onToggleSidebar} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#F3D78D] font-bold cursor-pointer">
              {sidebarCollapsed ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              {sidebarCollapsed ? 'إظهار القائمة الجانبية' : 'توسيع العرض'}
            </button>
          )}
          {can('pm_add') && (
            <>
              <button onClick={onNewProperty} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer">
                <Plus className="w-4 h-4" /> عقار جديد
              </button>
              <button onClick={onOpenRequestSection} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 text-white font-black cursor-pointer">
                <Plus className="w-4 h-4" /> طلب عميل
              </button>
            </>
          )}
        </div>
      </div>

      {msg && (
        <div className={`p-3 rounded-xl border font-bold flex items-center gap-2 ${msg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {msg.text}
        </div>
      )}

      {bundleUrl && (
        <div className="p-3 rounded-xl bg-amber-50 border border-[#D4AD58] flex flex-wrap items-center justify-between gap-2">
          <span className="font-black text-[#142840]">رابط العروض التفاعلي للعميل: <a href={bundleUrl} target="_blank" rel="noreferrer" className="underline text-blue-700">{bundleUrl}</a></span>
          <button onClick={() => { navigator.clipboard?.writeText(bundleUrl); notify('ok', 'تم نسخ الرابط'); }} className="px-3 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer">نسخ الرابط</button>
        </div>
      )}

      {/* 11 Interactive Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
        {[
          { k: 'total', lbl: 'إجمالي العقارات', val: counters.total_properties ?? 0 },
          { k: 'sale', lbl: 'عقارات البيع', val: counters.sale_properties ?? 0 },
          { k: 'rent', lbl: 'عقارات التأجير', val: counters.rent_properties ?? 0 },
          { k: 'exchange', lbl: 'عقارات البدل', val: counters.exchange_properties ?? 0 },
          { k: 'requests', lbl: 'طلبات العملاء', val: counters.client_requests ?? 0 },
          { k: 'available', lbl: 'العقارات المتاحة', val: counters.available_properties ?? 0 },
          { k: 'negotiating', lbl: 'قيد التفاوض', val: counters.negotiating_properties ?? 0 },
          { k: 'stale', lbl: 'تحتاج إلى تحديث', val: counters.stale_properties ?? 0 },
          { k: 'pending', lbl: 'بانتظار الاعتماد', val: counters.pending_approval ?? 0 },
          { k: 'sold_rented', lbl: 'المباعة والمؤجرة', val: counters.sold_rented_properties ?? 0 },
          { k: 'drafts', lbl: 'المسودات', val: counters.drafts ?? 0 },
        ].map((c) => (
          <button
            key={c.k}
            onClick={() => handleCounterClick(c.k)}
            className="bg-white rounded-xl border border-slate-200 hover:border-[#D4AD58] p-2.5 text-right transition cursor-pointer"
          >
            <div className="text-lg font-black text-[#142840]">{c.val}</div>
            <div className="text-[11px] font-bold text-slate-600">{c.lbl}</div>
          </button>
        ))}
      </div>

      {/* Quick & Smart Search */}
      {can('pm_search') && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
            <input
              value={quickQuery}
              onChange={(e) => { setQuickQuery(e.target.value); setPage(1); }}
              placeholder="بحث سريع برقم العقار أو الطلب أو المنطقة أو الهاتف..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 focus:border-[#D4AD58] outline-none"
            />
          </div>
          <div className="relative">
            <Sparkles className="w-4 h-4 text-[#D4AD58] absolute right-3 top-2.5" />
            <input
              value={smartQuery}
              onChange={(e) => { setSmartQuery(e.target.value); setPage(1); }}
              placeholder="بحث ذكي باللغة الطبيعية (مثال: بيت السالمية زاوية 500)..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 focus:border-[#D4AD58] outline-none"
            />
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'all', label: 'جميع العقارات' },
            { key: 'sale', label: 'عقارات البيع' },
            { key: 'rent', label: 'عقارات التأجير' },
            { key: 'exchange', label: 'عقارات البدل' },
            { key: 'requests', label: 'طلبات العملاء' },
            { key: 'drafts', label: 'المسودات' },
            { key: 'archive', label: 'الأرشيف' },
            ...((can('pm_delete') || can('pm_restore') || can('pm_permanent_delete')) ? [{ key: 'trash', label: 'سلة المحذوفات' }] : []),
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => { setTab(t.key as TabKey); setSelectedIds([]); setPage(1); }}
              className={`px-3 py-1.5 rounded-xl font-black border cursor-pointer ${tab === t.key ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-white text-[#142840] border-slate-200'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={() => setShowAdvanced(!showAdvanced)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer">
            <SlidersHorizontal className="w-3.5 h-3.5" /> بحث متقدم
          </button>
          <button onClick={() => { setViewMode('table'); persistPrefs({ view_prefs: { viewMode: 'table', sortBy, columns } }); }} className={`p-2 rounded-xl border cursor-pointer ${viewMode === 'table' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`} title="جدول"><Table2 className="w-4 h-4" /></button>
          <button onClick={() => { setViewMode('cards'); persistPrefs({ view_prefs: { viewMode: 'cards', sortBy, columns } }); }} className={`p-2 rounded-xl border cursor-pointer ${viewMode === 'cards' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`} title="بطاقات"><LayoutGrid className="w-4 h-4" /></button>
          <button onClick={() => { setViewMode('map'); persistPrefs({ view_prefs: { viewMode: 'map', sortBy, columns } }); }} className={`p-2 rounded-xl border cursor-pointer ${viewMode === 'map' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`} title="خريطة"><MapIcon className="w-4 h-4" /></button>
          <button onClick={() => setShowColModal(true)} className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer">الأعمدة</button>
          {tab === 'trash' && can('pm_permanent_delete') && filteredItems.length > 0 && (
            <button onClick={handleEmptyTrash} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-red-700 text-white font-bold cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" /> إفراغ السلة بالكامل
            </button>
          )}
          {can('pm_print_export') && (
            <>
              <button onClick={() => setShowPrint(true)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer"><Printer className="w-3.5 h-3.5" /> A4</button>
              <button onClick={handleExportExcel} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-700 text-white font-bold cursor-pointer"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
            </>
          )}
        </div>
      </div>

      {/* Advanced Filters */}
      {showAdvanced && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="px-2.5 py-2 rounded-xl border border-slate-200">
              <option value="">كل أنواع العقارات</option>
              {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <select value={filterOp} onChange={(e) => setFilterOp(e.target.value)} className="px-2.5 py-2 rounded-xl border border-slate-200">
              <option value="">كل العمليات</option>
              {OPERATION_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select value={filterGov} onChange={(e) => { setFilterGov(e.target.value); setFilterAreas([]); }} className="px-2.5 py-2 rounded-xl border border-slate-200">
              <option value="">كل المحافظات</option>
              {Object.keys(KUWAIT_LOCATIONS).map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="px-2.5 py-2 rounded-xl border border-slate-200">
              <option value="">كل الحالات</option>
              {FOLLOW_UP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select value={filterSource} onChange={(e) => setFilterSource(e.target.value)} className="px-2.5 py-2 rounded-xl border border-slate-200">
              <option value="">كل المصادر</option>
              {SOURCE_TYPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select value={filterAgent} onChange={(e) => setFilterAgent(e.target.value)} className="px-2.5 py-2 rounded-xl border border-slate-200">
              <option value="">كل الموظفين</option>
              {staff.map((st) => <option key={st.id} value={String(st.id)}>{st.full_name}</option>)}
            </select>
            <input value={filterBlock} onChange={(e) => setFilterBlock(e.target.value)} placeholder="القطعة..." className="px-2.5 py-2 rounded-xl border border-slate-200" />
            <input type="number" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} placeholder="أقل سعر..." className="px-2.5 py-2 rounded-xl border border-slate-200" />
            <input type="number" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder="أعلى سعر..." className="px-2.5 py-2 rounded-xl border border-slate-200" />
            <select value={sortBy} onChange={(e) => { const v = e.target.value as any; setSortBy(v); persistPrefs({ view_prefs: { viewMode, sortBy: v, columns } }); }} className="px-2.5 py-2 rounded-xl border border-slate-200 font-bold">
              <option value="date_desc">الأحدث أولاً</option>
              <option value="date_asc">الأقدم أولاً</option>
              <option value="price_asc">السعر: تصاعدي</option>
              <option value="price_desc">السعر: تنازلي</option>
              <option value="sqm_desc">المساحة: تنازلي</option>
              <option value="psqm_asc">سعر المتر: تصاعدي</option>
              <option value="psqm_desc">سعر المتر: تنازلي</option>
            </select>
          </div>

          {filterGov && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {(KUWAIT_LOCATIONS[filterGov as keyof typeof KUWAIT_LOCATIONS] || []).map((a) => {
                const active = filterAreas.includes(a);
                return (
                  <button key={a} type="button" onClick={() => setFilterAreas(active ? filterAreas.filter((x) => x !== a) : [...filterAreas, a])} className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${active ? 'bg-[#142840] text-[#F3D78D]' : 'bg-slate-50'}`}>
                    {a}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap gap-3">
              <label className="inline-flex items-center gap-1 font-bold"><input type="checkbox" checked={onlyFavorites} onChange={(e) => setOnlyFavorites(e.target.checked)} /> المفضلة فقط</label>
              <label className="inline-flex items-center gap-1 font-bold"><input type="checkbox" checked={onlyStale} onChange={(e) => setOnlyStale(e.target.checked)} /> تحتاج تحديث</label>
              <label className="inline-flex items-center gap-1 font-bold"><input type="checkbox" checked={onlyDuplicates} onChange={(e) => setOnlyDuplicates(e.target.checked)} /> العقارات المكررة</label>
              <button onClick={resetFilters} className="text-red-700 font-bold underline cursor-pointer">مسح الفلاتر</button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="اسم البحث المحفوظ..." className="px-2.5 py-1 rounded-lg border border-slate-200" />
              <button onClick={handleSavePreset} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"><Bookmark className="w-3.5 h-3.5" /> حفظ</button>
              {savedSearches.map((s: any) => (
                <button key={s.id} onClick={() => { setFilterGov(s.filterGov || ''); setFilterAreas(s.filterAreas || []); setFilterType(s.filterType || ''); setFilterOp(s.filterOp || ''); setSmartQuery(s.smartQuery || ''); }} className="px-2.5 py-1 rounded-lg bg-[#D4AD58]/20 text-[#142840] font-bold cursor-pointer">
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Recent Viewed Strip */}
      {recentViewed.length > 0 && tab !== 'requests' && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] bg-white px-3 py-2 rounded-xl border border-slate-200">
          <span className="font-black text-[#142840]">آخر المشاهدات:</span>
          {recentViewed.map((rid) => {
            const p = properties.find((x) => x.id === rid);
            if (!p) return null;
            return (
              <button key={rid} onClick={() => openDetails(p)} className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-[#D4AD58]/20 font-bold cursor-pointer">
                {p.property_code || `#${p.id}`} ({p.area})
              </button>
            );
          })}
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#142840] text-white rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="font-black text-[#F3D78D]">تم تحديد {selectedIds.length} سجل</div>
          <div className="flex flex-wrap gap-2 items-center">
            {selectedIds.length >= 2 && selectedIds.length <= 4 && tab !== 'requests' && (
              <button onClick={() => { setCompareIds(selectedIds); setShowCompareModal(true); }} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer"><Scale className="w-3.5 h-3.5" /> مقارنة</button>
            )}
            {can('pm_dispatch') && tab !== 'requests' && (
              <button onClick={handleCreateBundle} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer"><Link2 className="w-3.5 h-3.5" /> رابط عروض تفاعلي</button>
            )}
            {can('pm_update_status') && (
              <>
                <button onClick={() => handleBulkAction('touch_update')} className="px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer">تحديث الآن</button>
                <select value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)} className="px-2 py-1.5 rounded-xl text-[#142840] font-bold">
                  {FOLLOW_UP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
                <button onClick={() => handleBulkAction('update_status', bulkStatus)} className="px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer">تغيير الحالة</button>
                <select value={bulkAgentId} onChange={(e) => setBulkAgentId(e.target.value)} className="px-2 py-1.5 rounded-xl text-[#142840] font-bold">
                  <option value="">تعيين موظف...</option>
                  {staff.map((st) => <option key={st.id} value={st.id}>{st.full_name}</option>)}
                </select>
                {bulkAgentId && <button onClick={() => handleBulkAction('assign_staff', bulkAgentId)} className="px-3 py-1.5 rounded-xl bg-white/15 font-bold cursor-pointer">تطبيق</button>}
              </>
            )}
            {can('pm_delete') && tab !== 'trash' && (
              <button onClick={() => handleBulkAction('soft_delete')} className="px-3 py-1.5 rounded-xl bg-red-600 text-white font-bold cursor-pointer">حذف للسلة</button>
            )}
            {can('pm_restore') && tab === 'trash' && (
              <button onClick={() => handleBulkAction('restore')} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">استعادة المحدد</button>
            )}
            {can('pm_permanent_delete') && tab === 'trash' && (
              <button onClick={handleBulkPermanentDelete} className="px-3 py-1.5 rounded-xl bg-red-700 text-white font-bold cursor-pointer">حذف نهائي للمحدد</button>
            )}
            <button onClick={() => setSelectedIds([])} className="px-2 py-1 text-slate-300 cursor-pointer">إلغاء</button>
          </div>
        </div>
      )}

      {/* Results Count */}
      <div className="flex items-center justify-between text-slate-600 font-bold">
        <span>إجمالي النتائج: {filteredItems.length}</span>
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
                  <input
                    type="checkbox"
                    checked={pagedItems.length > 0 && pagedItems.every((i) => selectedIds.includes(i.id))}
                    onChange={(e) => setSelectedIds(e.target.checked ? pagedItems.map((i) => i.id) : [])}
                  />
                </th>
                {visibleCols.map((c) => <th key={c.key} className="p-2.5 whitespace-nowrap">{c.label}</th>)}
                <th className="p-2.5">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {pagedItems.length === 0 ? (
                <tr><td colSpan={visibleCols.length + 2} className="p-8 text-center text-slate-400 font-bold">لا توجد سجلات مطابقة</td></tr>
              ) : pagedItems.map((item) => {
                const isReq = tab === 'requests' || item.__entity === 'request';
                const checked = selectedIds.includes(item.id);
                return (
                  <tr
                    key={`${isReq ? 'r' : 'p'}-${item.id}`}
                    onContextMenu={(e) => {
                      if (tab === 'trash' || can('pm_restore') || can('pm_permanent_delete')) {
                        e.preventDefault();
                        setContextMenu({ x: e.clientX, y: e.clientY, item });
                      }
                    }}
                    className={`border-b border-slate-100 hover:bg-slate-50 ${item.is_stale ? 'bg-amber-50/40' : ''}`}
                  >
                    <td className="p-2.5">
                      <input type="checkbox" checked={checked} onChange={(e) => setSelectedIds(e.target.checked ? [...selectedIds, item.id] : selectedIds.filter((x) => x !== item.id))} />
                    </td>
                    {visibleCols.map((c) => {
                      if (c.key === 'code') return (
                        <td key={c.key} className="p-2.5 font-mono font-black text-[#142840] whitespace-nowrap">
                          {item.property_code || item.request_code || `#${item.id}`}
                          {item.is_pinned ? <Pin className="inline w-3 h-3 text-[#D4AD58] mr-1" /> : null}
                          {item.is_favorite ? <Star className="inline w-3 h-3 text-amber-500 mr-1" /> : null}
                          {item.is_duplicate ? <span className="mr-1 px-1 py-0.5 rounded bg-red-100 text-red-700 text-[10px]">مكرر</span> : null}
                          {item.is_stale ? <span className="mr-1 px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">قديم</span> : null}
                        </td>
                      );
                      if (c.key === 'type') return <td key={c.key} className="p-2.5">{PROPERTY_TYPE_MAP[item.property_type]?.label || item.property_type} — {OPERATION_TYPES.find((o) => o.value === item.operation_type)?.label || item.operation_type}</td>;
                      if (c.key === 'location') return <td key={c.key} className="p-2.5">{item.governorate || (item.preferred_governorates || []).join('، ')} / {item.area || (item.preferred_areas || []).join('، ')}</td>;
                      if (c.key === 'area_sqm') return <td key={c.key} className="p-2.5">{item.area_sqm ? `${item.area_sqm} م²` : '—'}</td>;
                      if (c.key === 'price') return <td key={c.key} className="p-2.5 font-black">{item.asking_price || item.budget_max ? Number(item.asking_price || item.budget_max).toLocaleString('en-US') : '—'}</td>;
                      if (c.key === 'price_sqm') return <td key={c.key} className="p-2.5">{item.price_per_sqm ? Number(item.price_per_sqm).toLocaleString('en-US') : '—'}</td>;
                      if (c.key === 'status') return <td key={c.key} className="p-2.5">{FOLLOW_UP_STATUSES.find((s) => s.value === item.followup_status)?.label || item.status || 'متاح'}</td>;
                      if (c.key === 'agent') return <td key={c.key} className="p-2.5">{item.assigned_agent_name || item.client_name || '—'}</td>;
                      if (c.key === 'matches') return <td key={c.key} className="p-2.5"><button onClick={onOpenMatching} className="px-2 py-0.5 rounded-full bg-[#142840]/10 text-[#142840] font-black cursor-pointer">{item.match_count || 0}</button></td>;
                      return <td key={c.key} className="p-2.5 text-slate-500">{String(item.updated_at || item.created_at || '').slice(0, 10)}</td>;
                    })}
                    <td className="p-2.5">
                      <div className="flex flex-wrap gap-1">
                        <button onClick={() => openDetails(item)} className="p-1.5 rounded-lg border border-slate-200 hover:border-[#D4AD58] cursor-pointer" title="تفاصيل"><Eye className="w-3.5 h-3.5" /></button>
                        {!isReq && can('pm_edit') && (
                          <button onClick={() => onEditProperty(item.id)} className="p-1.5 rounded-lg border border-slate-200 hover:border-[#D4AD58] cursor-pointer" title="تعديل"><Edit className="w-3.5 h-3.5" /></button>
                        )}
                        {!isReq && can('pm_copy') && tab !== 'trash' && (
                          <button onClick={() => { setCopyTarget(item); setCopyForm({ keep_owner_source: true, asking_price: String(item.asking_price || ''), area_sqm: String(item.area_sqm || ''), notes: item.notes || '' }); }} className="p-1.5 rounded-lg border border-slate-200 hover:border-[#D4AD58] cursor-pointer" title="نسخ"><Copy className="w-3.5 h-3.5" /></button>
                        )}
                        {!isReq && (
                          <>
                            <button onClick={() => handleToggleFlag(item.id, 'is_favorite')} className={`p-1.5 rounded-lg border cursor-pointer ${item.is_favorite ? 'bg-amber-50 border-amber-300 text-amber-600' : 'border-slate-200'}`} title="مفضلة"><Star className="w-3.5 h-3.5" /></button>
                            <button onClick={() => handleToggleFlag(item.id, 'is_pinned')} className={`p-1.5 rounded-lg border cursor-pointer ${item.is_pinned ? 'bg-[#142840] text-[#F3D78D]' : 'border-slate-200'}`} title="تثبيت"><Pin className="w-3.5 h-3.5" /></button>
                            <button onClick={() => handleOpenHistory(item)} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="السجل الكامل"><History className="w-3.5 h-3.5" /></button>
                          </>
                        )}
                        {can('pm_dispatch') && tab !== 'trash' && (
                          <button onClick={() => setDispatchTarget({ type: isReq ? 'client_request' : 'property', id: item.id, code: item.property_code || item.request_code || `#${item.id}` })} className="p-1.5 rounded-lg bg-[#142840] text-[#F3D78D] cursor-pointer" title="إرسال"><Send className="w-3.5 h-3.5" /></button>
                        )}
                        {!isReq && onRegisterDeal && ['sold', 'rented', 'available', 'negotiating'].includes(item.followup_status || 'available') && tab !== 'trash' && (
                          <button onClick={() => onRegisterDeal(item)} className="px-2 py-1 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer" title="تسجيل الصفقة والعمولة في الحسابات">صفقة</button>
                        )}
                        {tab === 'trash' && can('pm_restore') && (
                          <button onClick={() => handleRestore(item)} className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer" title="استعادة"><RotateCcw className="w-3.5 h-3.5" /></button>
                        )}
                        {tab === 'trash' && !isReq && can('pm_permanent_delete') && (
                          <button onClick={() => handlePermanentDelete(item)} className="p-1.5 rounded-lg bg-red-700 text-white cursor-pointer" title="حذف نهائي"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                        {tab !== 'trash' && can('pm_delete') && (
                          <button onClick={() => handleSoftDelete(item)} className="p-1.5 rounded-lg text-red-600 border border-red-200 cursor-pointer" title="حذف"><Trash2 className="w-3.5 h-3.5" /></button>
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
          {pagedItems.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              {item.cover_image && <img src={item.cover_image} alt="" className="w-full h-36 object-cover" />}
              <div className="p-4 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-mono font-black text-[#142840]">{item.property_code || item.request_code || `#${item.id}`}</span>
                  <span className="px-2 py-0.5 rounded-full bg-[#142840]/10 text-[#142840] font-bold">مطابقات: {item.match_count || 0}</span>
                </div>
                <div className="font-black text-sm">{PROPERTY_TYPE_MAP[item.property_type]?.label || item.property_type} — {item.governorate} / {item.area}</div>
                <div className="text-slate-600 font-bold">المساحة: {item.area_sqm || '—'} م² | السعر: {item.asking_price ? Number(item.asking_price).toLocaleString('en-US') + ' د.ك' : '—'}</div>
                <div className="flex gap-2 pt-2">
                  <button onClick={() => openDetails(item)} className="flex-1 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">التفاصيل</button>
                  {can('pm_edit') && tab !== 'requests' && <button onClick={() => onEditProperty(item.id)} className="px-3 py-1.5 rounded-xl border font-bold cursor-pointer">تعديل</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* View Mode: Map */}
      {viewMode === 'map' && (
        <PropertiesMapView
          properties={filteredItems}
          selectedIds={selectedIds}
          onToggleSelect={(id) => setSelectedIds(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id])}
          onOpenProperty={onEditProperty}
          onShareSelected={(ids) => { setSelectedIds(ids); handleCreateBundle(); }}
        />
      )}

      {/* Details Modal */}
      {detailItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl border border-[#D4AD58] p-5 w-full max-w-2xl max-h-[85vh] overflow-y-auto space-y-3">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-black text-base text-[#142840]">تفاصيل السجل: {detailItem.property_code || detailItem.request_code || `#${detailItem.id}`}</h3>
              <button onClick={() => setDetailItem(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div><strong>النوع:</strong> {PROPERTY_TYPE_MAP[detailItem.property_type]?.label || detailItem.property_type}</div>
              <div><strong>الموقع:</strong> {detailItem.governorate} / {detailItem.area}</div>
              <div><strong>المساحة:</strong> {detailItem.area_sqm || '—'} م²</div>
              <div><strong>السعر:</strong> {detailItem.asking_price ? Number(detailItem.asking_price).toLocaleString('en-US') + ' د.ك' : '—'}</div>
              <div><strong>المسؤول:</strong> {detailItem.assigned_agent_name || '—'}</div>
              <div><strong>السومات:</strong> {detailItem.offer_summary?.offer_count || 0} (أعلى سومة: {detailItem.offer_summary?.max_offer || '—'})</div>
            </div>
            {detailItem.notes && <div className="p-3 rounded-xl bg-slate-50 border"><strong>الملاحظات:</strong> {detailItem.notes}</div>}
          </div>
        </div>
      )}

      {/* Copy Modal */}
      {copyTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl border border-[#D4AD58] p-5 w-full max-w-md space-y-3">
            <div className="font-black text-base text-[#142840]">إنشاء نسخة مسودة جديدة من {copyTarget.property_code || `#${copyTarget.id}`}</div>
            <p className="text-slate-600">سيتم تفريغ العنوان التفصيلي وفتح النسخة الجديدة كمسودة دون المساس بالسجل الأصلي.</p>
            <label className="flex items-center gap-2 font-bold">
              <input type="checkbox" checked={copyForm.keep_owner_source} onChange={(e) => setCopyForm({ ...copyForm, keep_owner_source: e.target.checked })} />
              الاحتفاظ ببيانات المالك والمصدر
            </label>
            <input type="number" value={copyForm.asking_price} onChange={(e) => setCopyForm({ ...copyForm, asking_price: e.target.value })} placeholder="السعر..." className="w-full px-3 py-2 rounded-xl border" />
            <input type="number" value={copyForm.area_sqm} onChange={(e) => setCopyForm({ ...copyForm, area_sqm: e.target.value })} placeholder="المساحة..." className="w-full px-3 py-2 rounded-xl border" />
            <textarea rows={2} value={copyForm.notes} onChange={(e) => setCopyForm({ ...copyForm, notes: e.target.value })} placeholder="ملاحظات..." className="w-full px-3 py-2 rounded-xl border" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setCopyTarget(null)} className="px-4 py-2 rounded-xl border font-bold cursor-pointer">إلغاء</button>
              <button onClick={handleCopySubmit} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">إنشاء المسودة</button>
            </div>
          </div>
        </div>
      )}

      {/* Compare Modal */}
      {showCompareModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl border border-[#D4AD58] p-5 w-full max-w-4xl max-h-[85vh] overflow-auto space-y-3">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-black text-base text-[#142840]">مقارنة العقارات المحددة</h3>
              <button onClick={() => setShowCompareModal(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#142840] text-[#F3D78D]">
                  <th className="p-2">البند</th>
                  {compareIds.map((cid) => {
                    const p = properties.find((x) => x.id === cid);
                    return <th key={cid} className="p-2">{p?.property_code || `#${cid}`}</th>;
                  })}
                </tr>
              </thead>
              <tbody>
                {[
                  ['الموقع', (p: any) => `${p?.governorate || ''} / ${p?.area || ''}`],
                  ['النوع', (p: any) => PROPERTY_TYPE_MAP[p?.property_type]?.label || p?.property_type],
                  ['المساحة', (p: any) => `${p?.area_sqm || '—'} م²`],
                  ['السعر', (p: any) => p?.asking_price ? Number(p.asking_price).toLocaleString('en-US') + ' د.ك' : '—'],
                  ['سعر المتر', (p: any) => p?.price_per_sqm ? Number(p.price_per_sqm).toLocaleString('en-US') + ' د.ك' : '—'],
                  ['الحالة', (p: any) => FOLLOW_UP_STATUSES.find((s) => s.value === p?.followup_status)?.label || '—'],
                ].map(([lbl, fn]: any) => (
                  <tr key={lbl} className="border-b">
                    <td className="p-2 font-black">{lbl}</td>
                    {compareIds.map((cid) => <td key={cid} className="p-2">{fn(properties.find((x) => x.id === cid))}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full History Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl border border-[#D4AD58] p-5 w-full max-w-2xl max-h-[85vh] overflow-y-auto space-y-3">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-black text-base text-[#142840]">السجل الكامل للعقار {historyTarget.item.property_code || `#${historyTarget.item.id}`}</h3>
              <button onClick={() => setHistoryTarget(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div><strong>سجل الأسعار ({historyTarget.data.price_history?.length || 0}):</strong> {(historyTarget.data.price_history || []).map((h: any) => `${h.old_price} -> ${h.new_price}`).join(' | ') || 'لا يوجد'}</div>
              <div><strong>السومات ({historyTarget.data.offers?.length || 0}):</strong> {(historyTarget.data.offers || []).map((o: any) => `${o.offer_amount} د.ك`).join(' | ') || 'لا يوجد'}</div>
              <div><strong>المتابعات ({historyTarget.data.followups?.length || 0}):</strong> {(historyTarget.data.followups || []).map((f: any) => f.notes).slice(0, 3).join(' | ') || 'لا يوجد'}</div>
              <div><strong>عمليات الإرسال ({historyTarget.data.dispatch_logs?.length || 0}):</strong> {(historyTarget.data.dispatch_logs || []).map((d: any) => d.recipient_name).slice(0, 5).join('، ') || 'لا يوجد'}</div>
            </div>
          </div>
        </div>
      )}

      {/* Column Preferences Modal */}
      {showColModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl border border-[#D4AD58] p-5 w-full max-w-md space-y-3">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-black text-base text-[#142840]">تخصيص الأعمدة والترتيب</h3>
              <button onClick={() => setShowColModal(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-2">
              {columns.map((c, idx) => (
                <div key={c.key} className="flex items-center justify-between p-2 rounded-xl border">
                  <label className="flex items-center gap-2 font-bold">
                    <input type="checkbox" checked={c.visible} onChange={(e) => setColumns(columns.map((x, i) => (i === idx ? { ...x, visible: e.target.checked } : x)))} />
                    {c.label}
                  </label>
                  <div className="flex gap-1">
                    <button disabled={idx === 0} onClick={() => { const n = [...columns]; [n[idx - 1], n[idx]] = [n[idx], n[idx - 1]]; setColumns(n); }} className="p-1 border rounded cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                    <button disabled={idx === columns.length - 1} onClick={() => { const n = [...columns]; [n[idx + 1], n[idx]] = [n[idx], n[idx + 1]]; setColumns(n); }} className="p-1 border rounded cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                  </div>
                </div>
              ))}
            </div>
            <button onClick={() => { persistPrefs({ view_prefs: { viewMode, sortBy, columns } }); setShowColModal(false); }} className="w-full py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ التفضيلات</button>
          </div>
        </div>
      )}

      {/* Dispatch Modal */}
      {dispatchTarget && (
        <UnifiedDispatchModal
          open={Boolean(dispatchTarget)}
          onClose={() => setDispatchTarget(null)}
          entityType={dispatchTarget.type}
          entityId={dispatchTarget.id}
          entityCode={dispatchTarget.code}
        />
      )}

      {/* A4 Print Modal */}
      <ReportPrintModal
        open={showPrint}
        onClose={() => setShowPrint(false)}
        title="تقرير إدارة العقارات"
        columns={[
          { key: 'code', label: 'الرمز', type: 'text' },
          { key: 'location', label: 'الموقع', type: 'text' },
          { key: 'area_sqm', label: 'المساحة', type: 'number' },
          { key: 'price', label: 'السعر', type: 'number' },
          { key: 'agent', label: 'المسؤول', type: 'text' },
        ]}
        rows={filteredItems.map((i) => ({
          code: i.property_code || i.request_code || `#${i.id}`,
          location: `${i.governorate || ''} / ${i.area || ''}`,
          area_sqm: i.area_sqm || 0,
          price: i.asking_price || i.budget_max || 0,
          agent: i.assigned_agent_name || i.client_name || '',
        }))}
        filterSummary={`التبويب: ${tab} | العدد: ${filteredItems.length}`}
        companySettings={companySettings}
      />

      {contextMenu && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setContextMenu(null)}
          onContextMenu={(e) => { e.preventDefault(); setContextMenu(null); }}
        >
          <div
            className="fixed bg-white rounded-xl shadow-2xl border border-slate-200 py-1.5 min-w-[190px] text-xs font-bold text-[#142840]"
            style={{ top: Math.min(contextMenu.y, window.innerHeight - 160), left: Math.min(contextMenu.x, window.innerWidth - 210) }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => { openDetails(contextMenu.item); setContextMenu(null); }}
              className="w-full text-right px-3 py-2 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" /> عرض التفاصيل
            </button>
            {tab === 'trash' ? (
              <>
                {can('pm_restore') && (
                  <button
                    onClick={() => { handleRestore(contextMenu.item); setContextMenu(null); }}
                    className="w-full text-right px-3 py-2 hover:bg-emerald-50 text-emerald-700 flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> استعادة إلى السجل
                  </button>
                )}
                {can('pm_permanent_delete') && !(contextMenu.item.__entity === 'request' || Boolean(contextMenu.item.request_code)) && (
                  <button
                    onClick={() => { handlePermanentDelete(contextMenu.item); setContextMenu(null); }}
                    className="w-full text-right px-3 py-2 hover:bg-red-50 text-red-700 flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> حذف نهائي من القاعدة
                  </button>
                )}
              </>
            ) : (
              can('pm_delete') && (
                <button
                  onClick={() => { handleSoftDelete(contextMenu.item); setContextMenu(null); }}
                  className="w-full text-right px-3 py-2 hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> نقل إلى سلة المحذوفات
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};
