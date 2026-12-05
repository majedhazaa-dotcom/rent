import React, { useEffect, useState } from 'react';
import {
  Search, Plus, Eye, Edit3, MessageCircle, Check, FileText, Building2, AlertTriangle, Trash2, Download, Link2, Image as ImageIcon, Map, List, Upload, Send
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { UnifiedDispatchModal } from './UnifiedDispatchModal';
import {
  OPERATION_TYPES,
  PROPERTY_TYPES,
  PROPERTY_TYPE_MAP,
  PROPERTY_DIRECTIONS,
  SITE_NATURES,
  GOVERNORATES,
  FOLLOW_UP_STATUSES,
} from '../../shared/constants.js';
import { A4PreviewModal } from './A4PreviewModal';
import { ShareBundleModal } from './ShareBundleModal';
import { BrochureGeneratorModal } from './BrochureGeneratorModal';
import { PropertiesMapView } from './PropertiesMapView';
import { ExcelImportModal } from './ExcelImportModal';
import { exportPropertiesToExcel } from '../utils/excelExport';

export const PropertiesListView: React.FC<{
  user: any;
  companySettings: Record<string, string>;
  onNewProperty: () => void;
  onEditProperty: (id: number) => void;
}> = ({ user, companySettings, onNewProperty, onEditProperty }) => {
  const [tab, setTab] = useState<'active' | 'drafts'>('active');
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [showImportModal, setShowImportModal] = useState(false);
  const [dispatchProp, setDispatchProp] = useState<{ id: number; code: string } | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [opFilter, setOpFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [govFilter, setGovFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [chaletRowFilter, setChaletRowFilter] = useState('');
  const [siteNatureFilter, setSiteNatureFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState('');
  const [previewItem, setPreviewItem] = useState<any | null>(null);
  const [brochureItem, setBrochureItem] = useState<any | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [showShareModal, setShowShareModal] = useState(false);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams({
      is_draft: tab === 'drafts' ? '1' : '0',
      ...(search ? { search } : {}),
      ...(opFilter ? { operation_type: opFilter } : {}),
      ...(typeFilter ? { property_type: typeFilter } : {}),
      ...(govFilter ? { governorate: govFilter } : {}),
      ...(statusFilter ? { followup_status: statusFilter } : {}),
      ...(chaletRowFilter ? { chalet_row: chaletRowFilter } : {}),
      ...(siteNatureFilter ? { site_nature: siteNatureFilter } : {}),
      ...(directionFilter ? { property_direction: directionFilter } : {}),
    });
    apiFetch(`/api/properties?${qs.toString()}`)
      .then(setItems)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [tab, opFilter, typeFilter, govFilter, statusFilter, chaletRowFilter, siteNatureFilter, directionFilter]);

  const handleOpenPreview = async (id: number) => {
    const full = await apiFetch(`/api/properties/${id}`);
    setPreviewItem(full);
  };

  const handleCopyWhatsapp = async (id: number) => {
    const full = await apiFetch(`/api/properties/${id}`);
    navigator.clipboard.writeText(full.whatsapp_message || '');
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDeleteProperty = async (id: number, label: string) => {
    if (!window.confirm(`هل أنت متأكد من حذف العقار (${label})؟`)) return;
    await apiFetch(`/api/properties/${id}`, { method: 'DELETE' });
    load();
  };

  const jobRole = user?.job_role || (user?.role === 'admin' ? 'super_admin' : 'agent');
  const isSuperAdmin = jobRole === 'super_admin';
  const isManagerOrAdmin = jobRole === 'super_admin' || jobRole === 'sales_manager';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-emerald-950">سجل العقارات والمسودات</h1>
          <p className="text-xs text-slate-500">المسودات محفوظة بشكل منفصل ولا تصدر رمزاً أو تظهر في البحث والمطابقة</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-white border border-emerald-200 rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                viewMode === 'list' ? 'bg-emerald-700 text-white' : 'text-slate-600'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              عرض القائمة
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                viewMode === 'map' ? 'bg-emerald-700 text-white' : 'text-slate-600'
              }`}
            >
              <Map className="w-3.5 h-3.5" />
              عرض الخريطة
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="bg-[#8D91AC] hover:bg-[#767a96] text-white px-4 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Link2 className="w-4 h-4" />
            إرسال مجموعة عقارات للعميل كرابط {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              const targetItems = selectedIds.length > 0
                ? items.filter((p) => selectedIds.includes(p.id))
                : items;
              exportPropertiesToExcel(targetItems, user, tab === 'drafts');
            }}
            className="bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {selectedIds.length > 0
              ? `تصدير المحدد إلى Excel (${selectedIds.length} عقارات)`
              : `تصدير إلى Excel (${items.length})`}
          </button>
          {isManagerOrAdmin && (
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              استيراد Excel
            </button>
          )}
          <button
            onClick={onNewProperty}
            className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            إدخال عقار جديد
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-emerald-200 pb-2">
        <button
          onClick={() => setTab('active')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
            tab === 'active' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 border border-slate-200'
          }`}
        >
          <Building2 className="w-4 h-4" />
          العقارات المعتمدة
        </button>
        <button
          onClick={() => setTab('drafts')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
            tab === 'drafts' ? 'bg-amber-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
          }`}
        >
          <FileText className="w-4 h-4" />
          المسودات (بدون رمز)
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-emerald-100 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="sm:col-span-2 relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="بحث بالرمز، المنطقة، القطعة، صف الشالية..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs"
          />
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
        </div>
        <select value={opFilter} onChange={(e) => setOpFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">كل العمليات</option>
          {OPERATION_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">كل أنواع العقارات</option>
          {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label} ({t.code})</option>)}
        </select>
        <select value={chaletRowFilter} onChange={(e) => setChaletRowFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">صف الشالية (الكل)</option>
          <option value="صف أول">صف أول</option>
          <option value="صف ثاني">صف ثاني</option>
        </select>
        <select value={govFilter} onChange={(e) => setGovFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">كل المحافظات</option>
          {GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">كل الحالات</option>
          {FOLLOW_UP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select value={siteNatureFilter} onChange={(e) => setSiteNatureFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">كل مواقع العقار</option>
          {SITE_NATURES.map((sn) => <option key={sn} value={sn}>{sn}</option>)}
        </select>
        <select value={directionFilter} onChange={(e) => setDirectionFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">كل الواجهات</option>
          {PROPERTY_DIRECTIONS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>

      {/* Table/Cards */}
      {loading ? (
        <div className="p-10 text-center text-emerald-700 text-sm font-semibold">جاري التحميل...</div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center text-slate-500 text-sm border border-emerald-100">
          لا توجد عقارات مطابقة للبحث.
        </div>
      ) : viewMode === 'map' ? (
        <PropertiesMapView
          properties={items}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onOpenProperty={onEditProperty}
          onShareSelected={(ids) => {
            setSelectedIds(ids);
            setShowShareModal(true);
          }}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((p) => {
            const typeInfo = PROPERTY_TYPE_MAP[p.property_type];
            const opLabel = OPERATION_TYPES.find((o) => o.value === p.operation_type)?.label;
            const statusLabel = FOLLOW_UP_STATUSES.find((s) => s.value === p.followup_status)?.label;
            const isSelected = selectedIds.includes(p.id);
            return (
              <div
                key={p.id}
                className={`bg-white border rounded-2xl p-4 shadow-sm transition flex flex-col justify-between ${
                  isSelected ? 'border-[#8D91AC] ring-2 ring-[#8D91AC]/30 bg-[#FBF9F5]' : 'border-emerald-100 hover:border-emerald-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(p.id)}
                        title="تحديد للتصدير أو الإرسال عبر رابط"
                        className="w-4 h-4 rounded text-[#8D91AC] cursor-pointer"
                      />
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                        p.is_draft ? 'bg-amber-100 text-amber-900' : 'bg-emerald-800 text-white'
                      }`}>
                        {p.property_code || 'مسودة'}
                      </span>
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-1 rounded-lg">
                        {opLabel} • {typeInfo?.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {p.pulse && !p.is_draft && (
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                            p.pulse.status === 'hot'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : p.pulse.status === 'medium'
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-rose-100 text-rose-800 border border-rose-300'
                          }`}
                        >
                          {p.pulse.label}
                        </span>
                      )}
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {statusLabel}
                      </span>
                    </div>
                  </div>

                  <div className="font-bold text-sm text-slate-800 mb-1">
                    {p.governorate} — {p.area} {p.block ? `(قطعة ${p.block})` : ''} {p.plot_number ? `قسيمة ${p.plot_number}` : ''}
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs text-slate-500 mb-3">
                    {p.area_sqm && <span>المساحة: {p.area_sqm} م²</span>}
                    {p.site_nature && <span>الموقع: {p.site_nature}</span>}
                    {p.property_directions && <span>الواجهات: {p.property_directions}</span>}
                    {p.property_type === 'chalet' && p.chalet_row && <span className="font-bold text-sky-700">صف الشالية: {p.chalet_row}</span>}
                    {p.asking_price && (
                      <span className="font-bold text-emerald-900">
                        المطلوب: {Number(p.asking_price).toLocaleString('en-US')} د.ك
                      </span>
                    )}
                    {p.roi_percent > 0 && (
                      <span className="font-bold text-emerald-700">العائد: {p.roi_percent}%</span>
                    )}
                  </div>

                  {p.source_type === 'cooperating_office' && (p.commission_split_preset || p.office_commission_agreement) && (
                    <div className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg mb-2 font-bold">
                      اتفاق العمولة: {p.commission_split_preset || ''} {p.office_commission_agreement ? `— ${p.office_commission_agreement}` : ''}
                    </div>
                  )}

                  {p.over_circulated && (
                    <div className="text-[11px] text-amber-950 bg-amber-50 border border-amber-300 px-2.5 py-1.5 rounded-lg mb-2 space-y-1">
                      <div className="font-extrabold flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        تنبيه سوقي: عقار متداول بكثرة (معروض لدى {p.over_circulated.brokers_count} وسطاء)
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(p.over_circulated.brokers || []).map((b: any, i: number) => (
                          <span key={i} className="bg-white border border-amber-200 px-1.5 py-0.5 rounded text-[10px] font-bold">
                            {b.name} {b.asking_price ? `(${Number(b.asking_price).toLocaleString('en-US')} د.ك)` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {p.pulse?.status === 'stagnant' && p.pulse.rejection_reasons?.length > 0 && (
                    <div className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg mb-2">
                      <span className="font-bold">أسباب رفض متكررة: </span>
                      {p.pulse.rejection_reasons.join(' • ')}
                    </div>
                  )}

                  {p.days_since_followup >= 30 && !p.is_draft && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg mb-2 inline-flex items-center gap-1 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      لم يُحدّث منذ {p.days_since_followup} يوماً
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div className="text-[11px] text-slate-400">بواسطة: {p.created_by_name}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.created_by !== user?.id && !p.is_draft && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiFetch(`/api/properties/${p.id}/request-cooperation`, {
                            method: 'POST',
                            body: JSON.stringify({
                              message: `طلب تعاون داخلي على العقار ${p.property_code || `#${p.id}`} (${p.area})`,
                            }),
                          });
                          window.alert(res.message);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#8D91AC] hover:bg-[#767a96] text-white text-xs font-bold cursor-pointer"
                      >
                        طلب تعاون داخلي
                      </button>
                    )}
                    <button
                      onClick={() => handleCopyWhatsapp(p.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === p.id ? <Check className="w-3.5 h-3.5" /> : <MessageCircle className="w-3.5 h-3.5" />}
                      {copiedId === p.id ? 'نُسخت' : 'واتساب'}
                    </button>
                    {!p.is_draft && (
                      <button
                        onClick={() => setDispatchProp({ id: p.id, code: p.property_code || `#${p.id}` })}
                        className="px-2.5 py-1.5 rounded-lg bg-[#142840] hover:bg-[#1e3a5c] text-[#F3D78D] text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title="إرسال عبر النافذة الموحدة"
                      >
                        <Send className="w-3.5 h-3.5" />
                        إرسال
                      </button>
                    )}
                    <button
                      onClick={() => handleOpenPreview(p.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      A4
                    </button>
                    <button
                      onClick={async () => {
                        const full = await apiFetch(`/api/properties/${p.id}`);
                        setBrochureItem(full);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#D4B48E]/25 hover:bg-[#D4B48E]/40 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      title="توليد بروشور مصوّر (PNG/JPG)"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      بروشور
                    </button>
                    <button
                      onClick={() => onEditProperty(p.id)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      تعديل
                    </button>
                    {isSuperAdmin && (
                      <button
                        onClick={() => handleDeleteProperty(p.id, p.property_code || 'مسودة')}
                        className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title="حذف العقار"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewItem && (
        <A4PreviewModal
          property={previewItem}
          user={user}
          companySettings={companySettings}
          onClose={() => setPreviewItem(null)}
        />
      )}

      {brochureItem && (
        <BrochureGeneratorModal
          property={brochureItem}
          user={user}
          companySettings={companySettings}
          onClose={() => setBrochureItem(null)}
        />
      )}

      {showShareModal && (
        <ShareBundleModal
          propertyIds={selectedIds}
          onClose={() => setShowShareModal(false)}
          onCreated={() => setSelectedIds([])}
        />
      )}

      {showImportModal && (
        <ExcelImportModal
          initialTarget={tab === 'drafts' ? 'draft' : 'active'}
          onClose={() => setShowImportModal(false)}
          onImported={() => load()}
        />
      )}

      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 lg:right-72 z-40 bg-emerald-950 text-white border-2 border-[#D4B48E] rounded-2xl px-4 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-extrabold flex items-center gap-2">
            <Link2 className="w-4 h-4 text-lime-300" />
            <span>تم تحديد {selectedIds.length} عقار لإرسالها للعميل</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const targetItems = items.filter((p) => selectedIds.includes(p.id));
                exportPropertiesToExcel(targetItems, user, tab === 'drafts');
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              تصدير المحدد إلى Excel ({selectedIds.length} عقارات)
            </button>
            <button
              type="button"
              onClick={() => setShowShareModal(true)}
              className="bg-[#D4B48E] hover:bg-[#c5a176] text-slate-950 px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              إرسال مجموعة عقارات للعميل كرابط
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="bg-emerald-900 hover:bg-emerald-800 text-emerald-100 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              إلغاء التحديد
            </button>
          </div>
        </div>
      )}
      <UnifiedDispatchModal
        open={Boolean(dispatchProp)}
        onClose={() => setDispatchProp(null)}
        entityType="property"
        entityId={dispatchProp?.id || null}
        entityCode={dispatchProp?.code || ''}
      />
    </div>
  );
};
