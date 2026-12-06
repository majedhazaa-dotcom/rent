import React, { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  BarChart3, Printer, Download, SlidersHorizontal, BookmarkPlus, Trash2, Play, X, FileSpreadsheet,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { KUWAIT_LOCATIONS, OPERATION_TYPES, PROPERTY_TYPES, FOLLOW_UP_STATUSES } from '../../shared/constants.js';
import { ReportPrintModal } from './ReportPrintModal';

type ReportTypeKey = 'properties' | 'client_requests' | 'matching' | 'staff_performance' | 'offices_brokers' | 'property_followup' | 'dispatch' | 'custom';

const REPORT_TYPES: { key: ReportTypeKey; label: string }[] = [
  { key: 'properties', label: '1. تقرير العقارات' },
  { key: 'client_requests', label: '2. تقرير طلبات العملاء' },
  { key: 'matching', label: '3. المطابقات والفرص' },
  { key: 'staff_performance', label: '4. أداء الموظفين' },
  { key: 'offices_brokers', label: '5. المكاتب والوسطاء' },
  { key: 'property_followup', label: '6. متابعة العقارات' },
  { key: 'dispatch', label: '7. تقرير الإرسال' },
  { key: 'custom', label: '8. تقرير مخصص' },
];

export const UnifiedReportsView: React.FC<{
  companySettings: Record<string, string>;
  initialReportType?: ReportTypeKey;
  initialFilters?: Record<string, any>;
}> = ({ companySettings, initialReportType = 'properties', initialFilters = {} }) => {
  const [dash, setDash] = useState<any>(null);
  const [dashRange, setDashRange] = useState({ date_from: '', date_to: '' });
  const [reportType, setReportType] = useState<ReportTypeKey>(initialReportType);
  const [filters, setFilters] = useState<any>({ ...initialFilters });
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [result, setResult] = useState<{ columns: any[]; rows: any[]; stats: any; permissions?: any }>({ columns: [], rows: [], stats: {} });
  const [visibleColKeys, setVisibleColKeys] = useState<string[]>([]);
  const [showPrint, setShowPrint] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saveName, setSaveName] = useState('');

  const loadDashboard = async () => {
    try {
      const qs = new URLSearchParams();
      if (dashRange.date_from) qs.set('date_from', dashRange.date_from);
      if (dashRange.date_to) qs.set('date_to', dashRange.date_to);
      const d = await apiFetch(`/api/unified-reports/dashboard?${qs.toString()}`);
      setDash(d);
    } catch (e: any) { setError(e.message); }
  };

  const runQuery = async (nextType = reportType, nextFilters = filters, nextSortBy = sortBy, nextSortDir = sortDir) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/unified-reports/query', {
        method: 'POST',
        body: JSON.stringify({ report_type: nextType, filters: nextFilters, sort_by: nextSortBy, sort_dir: nextSortDir }),
      });
      setResult(res);
      setVisibleColKeys((res.columns || []).map((c: any) => c.key));
    } catch (e: any) {
      setError(e.message || 'تعذر تشغيل التقرير');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    runQuery(initialReportType, initialFilters);
  }, []);

  const openPreset = (type: ReportTypeKey, presetFilters: Record<string, any> = {}, sBy = 'created_at') => {
    setReportType(type);
    setFilters(presetFilters);
    setSortBy(sBy);
    runQuery(type, presetFilters, sBy, sortDir);
  };

  const activeColumns = useMemo(
    () => (result.columns || []).filter((c) => visibleColKeys.includes(c.key)),
    [result.columns, visibleColKeys]
  );

  const exportExcel = async (onlySelectedColumns: boolean) => {
    if (result.permissions?.export === false) { setError('لا تملك صلاحية التصدير إلى Excel'); return; }
    const cols = onlySelectedColumns ? activeColumns : (result.columns || []);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('تقرير فيلا', { views: [{ rightToLeft: true }] });
    ws.addRow(cols.map((c) => c.label));
    ws.getRow(1).font = { bold: true };
    for (const r of result.rows || []) {
      ws.addRow(cols.map((c) => {
        const v = r[c.key];
        if (v === null || v === undefined || v === '') return '';
        if (c.type === 'number' && !Number.isNaN(Number(v))) return Number(v);
        return String(v);
      }));
    }
    cols.forEach((c, idx) => { ws.getColumn(idx + 1).width = Math.max(14, c.label.length + 6); });
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `villa-report-${reportType}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const saveCustomReport = async () => {
    if (!saveName.trim()) return;
    try {
      await apiFetch('/api/unified-reports/saved', {
        method: 'POST',
        body: JSON.stringify({ name: saveName.trim(), report_type: reportType, filters, columns: visibleColKeys, sort_by: sortBy, sort_dir: sortDir }),
      });
      setSaveName('');
      setNotice('تم حفظ إعدادات التقرير بنجاح');
      loadDashboard();
    } catch (e: any) { setError(e.message); }
  };

  const counters = dash?.counters || {};
  const govAreas = filters.governorate ? (KUWAIT_LOCATIONS[filters.governorate] || []) : [];
  const reportTitle = REPORT_TYPES.find((t) => t.key === reportType)?.label || 'تقرير';
  const filterSummary = [
    filters.governorate ? `المحافظة: ${filters.governorate}` : '',
    filters.areas?.length ? `المناطق: ${filters.areas.join('، ')}` : '',
    filters.property_type ? `النوع: ${filters.property_type}` : '',
    filters.date_from || filters.date_to ? `الفترة: ${filters.date_from || '...'} إلى ${filters.date_to || '...'}` : '',
  ].filter(Boolean).join(' | ');

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><BarChart3 className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">التقارير والإحصائيات الموحدة</h1>
            <p className="text-xs text-slate-500 font-bold">عدادات تفاعلية · تقارير مخصصة · معاينة وطباعة A4 · تصدير Excel</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={dashRange.date_from} onChange={(e) => setDashRange({ ...dashRange, date_from: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <span>إلى</span>
          <input type="date" value={dashRange.date_to} onChange={(e) => setDashRange({ ...dashRange, date_to: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <button type="button" onClick={loadDashboard} className="px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-bold cursor-pointer">تحديث اللوحة</button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold flex justify-between">{error}<button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex justify-between">{notice}<button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}

      {/* Interactive Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
        {([
          ['إجمالي العقارات', counters.properties_total || 0, () => openPreset('properties', {})],
          ['عقارات غير محدثة 30+ يوم', counters.properties_stale_30 || 0, () => openPreset('property_followup', { stale_days: 30 }, 'days_since_update')],
          ['طلبات عملاء نشطة', counters.requests_active || 0, () => openPreset('client_requests', { request_bucket: 'active' })],
          ['طلبات بلا مطابقات', counters.requests_unmatched || 0, () => openPreset('client_requests', { request_bucket: 'unmatched' })],
          ['مطابقات تامة (100%)', counters.matches_exact || 0, () => openPreset('matching', { grade: 'exact' }, 'score')],
          ['إرسالات واتساب مؤكدة', counters.dispatches_confirmed || 0, () => openPreset('dispatch', { status: 'confirmed' })],
        ] as const).map(([lbl, val, fn]) => (
          <button key={lbl} type="button" onClick={fn} className="bg-white hover:border-[#D4AD58] rounded-2xl border border-[#CDD5E0] p-3 text-right cursor-pointer transition">
            <div className="text-xl font-black text-[#142840]">{val}</div>
            <div className="font-bold text-slate-600 mt-0.5">{lbl}</div>
          </button>
        ))}
      </div>

      {/* Mini Bar Charts */}
      {dash?.charts && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {([
            ['العقارات حسب النوع', dash.charts.by_property_type],
            ['العقارات حسب المحافظة', dash.charts.by_governorate],
            ['المطابقات حسب الدرجة', dash.charts.by_match_grade],
          ] as const).map(([title, list]) => {
            const max = Math.max(1, ...(list || []).map((x: any) => x.value));
            return (
              <div key={title} className="bg-white rounded-2xl border border-[#CDD5E0] p-3.5 space-y-2">
                <div className="font-black text-[#142840]">{title}</div>
                {(list || []).slice(0, 5).map((it: any) => (
                  <div key={it.label} className="space-y-0.5">
                    <div className="flex justify-between font-bold"><span>{it.label}</span><span>{it.value}</span></div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-[#D4AD58]" style={{ width: `${(it.value / max) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {/* Report Type Selector */}
      <div className="flex flex-wrap gap-1.5">
        {REPORT_TYPES.map((t) => (
          <button key={t.key} type="button" onClick={() => { setReportType(t.key); runQuery(t.key, filters); }}
            className={`px-3 py-2 rounded-xl font-extrabold border cursor-pointer ${reportType === t.key ? 'bg-[#142840] text-[#F3D78D] border-[#142840]' : 'bg-white text-[#142840] border-[#CDD5E0]'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters & Sorting */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-3">
        <div className="font-black text-[#142840] flex items-center gap-1.5"><SlidersHorizontal className="w-4 h-4 text-[#D4AD58]" /> معايير التصفية والترتيب ({reportTitle})</div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          <select value={filters.governorate || ''} onChange={(e) => setFilters({ ...filters, governorate: e.target.value, areas: [] })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="">كل المحافظات</option>
            {Object.keys(KUWAIT_LOCATIONS).map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          <select value={filters.property_type || ''} onChange={(e) => setFilters({ ...filters, property_type: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="">كل أنواع العقارات</option>
            {PROPERTY_TYPES.map((t: any) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <select value={filters.operation_type || ''} onChange={(e) => setFilters({ ...filters, operation_type: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="">كل العمليات</option>
            {OPERATION_TYPES.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select value={filters.status || ''} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="">كل الحالات</option>
            {FOLLOW_UP_STATUSES.map((s: any) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select value={filters.source_type || ''} onChange={(e) => setFilters({ ...filters, source_type: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="">كل المصادر</option>
            <option value="direct_owner">مباشر لمكتبنا</option>
            <option value="cooperating_office">مكتب متعاون</option>
            <option value="external_broker">وسيط خارجي</option>
          </select>

          <input type="number" value={filters.price_min || ''} onChange={(e) => setFilters({ ...filters, price_min: e.target.value })} placeholder="السعر من" className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <input type="number" value={filters.price_max || ''} onChange={(e) => setFilters({ ...filters, price_max: e.target.value })} placeholder="السعر إلى" className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <input type="number" value={filters.area_min || ''} onChange={(e) => setFilters({ ...filters, area_min: e.target.value })} placeholder="المساحة من م²" className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <input type="number" value={filters.area_max || ''} onChange={(e) => setFilters({ ...filters, area_max: e.target.value })} placeholder="المساحة إلى م²" className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <input type="number" value={filters.limit || ''} onChange={(e) => setFilters({ ...filters, limit: e.target.value })} placeholder="عدد النتائج (افتراضي 500)" className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />

          <input type="number" value={filters.price_per_sqm_min || ''} onChange={(e) => setFilters({ ...filters, price_per_sqm_min: e.target.value })} placeholder="سعر المتر من" className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <input type="number" value={filters.price_per_sqm_max || ''} onChange={(e) => setFilters({ ...filters, price_per_sqm_max: e.target.value })} placeholder="سعر المتر إلى" className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
          <select value={filters.staff_id || ''} onChange={(e) => setFilters({ ...filters, staff_id: e.target.value })} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="">كل الموظفين</option>
            {(dash?.meta?.staff || []).map((s: any) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="created_at">الترتيب: تاريخ الإدخال</option>
            <option value="updated_at">الترتيب: آخر تحديث</option>
            <option value="asking_price">الترتيب: السعر</option>
            <option value="area_sqm">الترتيب: المساحة</option>
            <option value="price_per_sqm">الترتيب: سعر المتر</option>
          </select>
          <select value={sortDir} onChange={(e) => setSortDir(e.target.value as any)} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="desc">تنازلي (الأعلى / الأحدث)</option>
            <option value="asc">تصاعدي (الأقل / الأقدم)</option>
          </select>
        </div>

        {govAreas.length > 0 && (
          <div className="flex flex-wrap gap-1.5 bg-slate-50 p-2 rounded-xl border">
            {govAreas.map((a) => (
              <label key={a} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border cursor-pointer">
                <input type="checkbox" checked={(filters.areas || []).includes(a)} onChange={() => setFilters({ ...filters, areas: (filters.areas || []).includes(a) ? filters.areas.filter((x: string) => x !== a) : [...(filters.areas || []), a] })} />
                {a}
              </label>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-2 items-center">
            <button type="button" disabled={loading} onClick={() => runQuery()} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black inline-flex items-center gap-1.5 cursor-pointer">
              <Play className="w-3.5 h-3.5" /> تشغيل التقرير
            </button>
            <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="اسم لحفظ التقرير المخصص..." className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
            <button type="button" onClick={saveCustomReport} className="px-3 py-1.5 rounded-xl border border-[#CDD5E0] bg-white font-bold inline-flex items-center gap-1 cursor-pointer"><BookmarkPlus className="w-3.5 h-3.5 text-[#D4AD58]" /> حفظ الإعدادات</button>
          </div>
          <div className="flex flex-wrap gap-2">
            {result.permissions?.print !== false && (
              <button type="button" onClick={() => setShowPrint(true)} className="px-3.5 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black inline-flex items-center gap-1.5 cursor-pointer">
                <Printer className="w-4 h-4" /> تخصيص ومعاينة الطباعة (A4)
              </button>
            )}
            {result.permissions?.export !== false && (
              <>
                <button type="button" onClick={() => exportExcel(false)} className="px-3 py-2 rounded-xl bg-emerald-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer">
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (الكل)
                </button>
                <button type="button" onClick={() => exportExcel(true)} className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 font-bold inline-flex items-center gap-1 cursor-pointer">
                  <Download className="w-3.5 h-3.5" /> Excel (المحددة فقط)
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Saved Reports */}
      {(dash?.saved_reports || []).length > 0 && (
        <div className="bg-white rounded-2xl border border-[#CDD5E0] p-3 flex flex-wrap gap-2 items-center">
          <span className="font-black text-[#142840]">التقارير المحفوظة:</span>
          {dash.saved_reports.map((sr: any) => (
            <div key={sr.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border">
              <button type="button" onClick={() => { setReportType(sr.report_type); setFilters(sr.filters_json || {}); setSortBy(sr.sort_by || 'created_at'); setSortDir(sr.sort_dir || 'desc'); runQuery(sr.report_type, sr.filters_json || {}, sr.sort_by || 'created_at', sr.sort_dir || 'desc'); }} className="font-bold text-[#142840] cursor-pointer">{sr.name}</button>
              <button type="button" onClick={async () => { await apiFetch(`/api/unified-reports/saved/${sr.id}`, { method: 'DELETE' }); loadDashboard(); }} className="text-red-600 cursor-pointer"><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
        </div>
      )}

      {/* Summary Stats & Column Toggle */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-3 space-y-2">
        <div className="flex flex-wrap gap-4 font-bold text-[#142840]">
          <span>إجمالي النتائج: <strong className="text-sm">{result.stats?.total_count ?? 0}</strong></span>
          {result.stats?.price && (
            <span>السعر — الأدنى: {result.stats.price.min.toLocaleString('en-US')} | الأعلى: {result.stats.price.max.toLocaleString('en-US')} | المتوسط: {result.stats.price.avg.toLocaleString('en-US')} د.ك</span>
          )}
          {result.stats?.price_per_sqm && (
            <span>سعر المتر — الأدنى: {result.stats.price_per_sqm.min.toLocaleString('en-US')} | الأعلى: {result.stats.price_per_sqm.max.toLocaleString('en-US')} | المتوسط: {result.stats.price_per_sqm.avg.toLocaleString('en-US')} د.ك</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100">
          <span className="font-bold text-slate-500">الأعمدة المعروضة:</span>
          {(result.columns || []).map((c: any) => (
            <label key={c.key} className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={visibleColKeys.includes(c.key)} onChange={() => setVisibleColKeys(visibleColKeys.includes(c.key) ? visibleColKeys.filter((x) => x !== c.key) : [...visibleColKeys, c.key])} />
              {c.label}
            </label>
          ))}
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] overflow-x-auto">
        <table className="w-full text-right border-collapse">
          <thead>
            <tr className="bg-[#142840] text-[#F3D78D]">
              {activeColumns.map((c: any) => <th key={c.key} className="p-2.5 font-black whitespace-nowrap">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {(result.rows || []).length === 0 ? (
              <tr><td colSpan={Math.max(1, activeColumns.length)} className="p-6 text-center text-slate-500 font-bold">لا توجد نتائج مطابقة لمعايير التقرير.</td></tr>
            ) : (result.rows || []).map((r: any, idx: number) => (
              <tr key={r.id || idx} className="border-t border-slate-100 hover:bg-slate-50">
                {activeColumns.map((c: any) => (
                  <td key={c.key} className="p-2.5 whitespace-nowrap">
                    {r[c.key] === null || r[c.key] === undefined || r[c.key] === '' ? '—' : (c.type === 'number' && typeof r[c.key] === 'number' ? r[c.key].toLocaleString('en-US') : String(r[c.key]))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ReportPrintModal
        open={showPrint}
        onClose={() => setShowPrint(false)}
        title={reportTitle}
        columns={result.columns || []}
        rows={result.rows || []}
        filterSummary={filterSummary}
        companySettings={companySettings}
      />
    </div>
  );
};

export const SectionReportButton: React.FC<{
  label?: string;
  reportType: ReportTypeKey;
  filters?: Record<string, any>;
}> = ({ label = 'تقرير القسم', reportType, filters = {} }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="px-3 py-2 rounded-xl border border-[#CDD5E0] bg-white hover:border-[#D4AD58] text-[#142840] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer">
        <BarChart3 className="w-4 h-4 text-[#D4AD58]" /> {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3" dir="rtl">
          <div className="bg-[#F3F4F6] rounded-2xl border border-[#CDD5E0] shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="bg-[#142840] text-white px-4 py-3 flex justify-between items-center">
              <span className="font-black text-sm">{label}</span>
              <button type="button" onClick={() => setOpen(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <UnifiedReportsView companySettings={{}} initialReportType={reportType} initialFilters={filters} />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
