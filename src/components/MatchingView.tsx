import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutGrid, Sparkles, ClipboardList, Building2, Handshake, CalendarClock, Users, Ban, RefreshCw, X, Eye,
  BookmarkPlus, Send, Link2, RotateCcw, Settings2, ChevronDown, ChevronUp, Copy, MessageCircle,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { UnifiedDispatchModal } from './UnifiedDispatchModal';
import { SectionReportButton } from './UnifiedReportsView';

type TabKey = 'dashboard' | 'new' | 'requests' | 'properties' | 'partners' | 'following' | 'shared' | 'excluded' | 'results';

const TABS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: 'dashboard', label: 'لوحة المطابقة', icon: <LayoutGrid className="w-4 h-4" /> },
  { key: 'new', label: 'المطابقات الجديدة', icon: <Sparkles className="w-4 h-4" /> },
  { key: 'requests', label: 'مطابقة طلبات العملاء', icon: <ClipboardList className="w-4 h-4" /> },
  { key: 'properties', label: 'مطابقة العقارات', icon: <Building2 className="w-4 h-4" /> },
  { key: 'partners', label: 'مطابقة المكاتب المتعاونة والمسوقين', icon: <Users className="w-4 h-4" /> },
  { key: 'following', label: 'الفرص قيد المتابعة', icon: <CalendarClock className="w-4 h-4" /> },
  { key: 'shared', label: 'الصفقات المشتركة', icon: <Handshake className="w-4 h-4" /> },
  { key: 'excluded', label: 'المطابقات المستبعدة', icon: <Ban className="w-4 h-4" /> },
];

const GRADE: Record<string, { emoji: string; label: string; cls: string }> = {
  exact: { emoji: '🟢', label: 'مطابقة تامة', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  near: { emoji: '🟡', label: 'مطابقة قريبة', cls: 'bg-amber-50 text-amber-900 border-amber-300' },
  partial: { emoji: '🟠', label: 'مطابقة جزئية', cls: 'bg-orange-50 text-orange-800 border-orange-300' },
};
const STATUS_LABEL: Record<string, string> = {
  new: 'جديدة', seen: 'تمت مراجعتها', following: 'قيد المتابعة', offer_prepared: 'تم تجهيز عرض', shared: 'فرصة مشتركة', excluded: 'مستبعدة',
};

const CARD = 'bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden';
const HDR = 'bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between border-b-2 border-[#D4AD58]';
const BTN_NAVY = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-extrabold cursor-pointer disabled:opacity-50';
const BTN_LIGHT = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-[#142840] text-xs font-bold cursor-pointer disabled:opacity-50';
const BTN_GOLD = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer disabled:opacity-50';
const INPUT = 'w-full px-3 py-2 bg-white border border-[#CDD5E0] rounded-xl text-sm font-bold text-[#142840] focus:ring-2 focus:ring-[#D4AD58] outline-none';

const fmt = (v: any) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-US'));
const budget = (r: any) => {
  if (r.budget_mode === 'open') return 'مفتوحة';
  if (r.budget_min && r.budget_max) return `${fmt(r.budget_min)} - ${fmt(r.budget_max)} د.ك`;
  if (r.budget_max) return `حتى ${fmt(r.budget_max)} د.ك`;
  if (r.budget_min) return `من ${fmt(r.budget_min)} د.ك`;
  return 'غير محددة';
};

const SETTING_FIELDS: { key: string; label: string; group: string }[] = [
  { key: 'match_weight_area', label: 'المنطقة (شرط أساسي)', group: 'الأوزان العامة (المجموع 100%)' },
  { key: 'match_weight_price', label: 'السعر أو العائد', group: 'الأوزان العامة (المجموع 100%)' },
  { key: 'match_weight_specs', label: 'المساحة والمواصفات والطلبات الخاصة', group: 'الأوزان العامة (المجموع 100%)' },
  { key: 'match_chalet_weight_area', label: 'المنطقة', group: 'أوزان الشاليهات (المجموع 100%)' },
  { key: 'match_chalet_weight_price', label: 'السعر', group: 'أوزان الشاليهات (المجموع 100%)' },
  { key: 'match_chalet_weight_phase', label: 'المرحلة', group: 'أوزان الشاليهات (المجموع 100%)' },
  { key: 'match_chalet_weight_row', label: 'الصف', group: 'أوزان الشاليهات (المجموع 100%)' },
  { key: 'match_price_tolerance_pct', label: 'سماحية السعر', group: 'السماحية وحدود التصنيف' },
  { key: 'match_grade_exact', label: 'حد المطابقة التامة', group: 'السماحية وحدود التصنيف' },
  { key: 'match_grade_near', label: 'حد المطابقة القريبة', group: 'السماحية وحدود التصنيف' },
  { key: 'match_grade_partial', label: 'حد المطابقة الجزئية', group: 'السماحية وحدود التصنيف' },
];

export const MatchingView: React.FC<{ onOpenProperty?: (id: number) => void }> = ({ onOpenProperty }) => {
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [items, setItems] = useState<any[]>([]);
  const [counters, setCounters] = useState<Record<string, number>>({});
  const [settings, setSettings] = useState<Record<string, number>>({});
  const [isManager, setIsManager] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resultFilter, setResultFilter] = useState<{ label: string; fn: (m: any) => boolean } | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [offerText, setOfferText] = useState('');
  const [dispatchTarget, setDispatchTarget] = useState<{ type: 'property' | 'client_request'; id: number; code: string } | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<Record<string, string>>({});
  const [showSettings, setShowSettings] = useState(false);

  const load = (refresh = false) => {
    setLoading(true);
    apiFetch(`/api/matching${refresh ? '?refresh=1' : ''}`)
      .then((res) => {
        setItems(res.items || []);
        setCounters(res.counters || {});
        setSettings(res.settings || {});
        setIsManager(Boolean(res.is_manager));
        setSettingsDraft(Object.fromEntries(Object.entries(res.settings || {}).map(([k, v]) => [k, String(v)])));
        setError('');
      })
      .catch((e) => setError(e.message || 'تعذر تحميل المطابقات'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const active = useMemo(() => items.filter((m) => m.is_active && m.status !== 'excluded'), [items]);

  const openCounter = (key: string) => {
    const map: Record<string, { label: string; fn: (m: any) => boolean } | TabKey> = {
      new: 'new',
      exact: { label: 'المطابقات التامة 🟢', fn: (m) => m.grade === 'exact' },
      near: { label: 'المطابقات القريبة 🟡', fn: (m) => m.grade === 'near' },
      partial: { label: 'المطابقات الجزئية 🟠', fn: (m) => m.grade === 'partial' },
      partner: 'partners',
      following: 'following',
      shared: 'shared',
      excluded: 'excluded',
      total: { label: 'جميع المطابقات النشطة', fn: () => true },
    };
    const target = map[key];
    if (typeof target === 'string') { setResultFilter(null); setTab(target); }
    else { setResultFilter(target); setTab('results'); }
  };

  const openDetail = async (id: number) => {
    setOfferText('');
    try {
      const d = await apiFetch(`/api/matching/${id}`);
      setDetail(d);
      setItems((prev) => prev.map((m) => (m.id === id ? { ...m, status: d.status } : m)));
    } catch (e: any) { setError(e.message); }
  };

  const act = async (id: number, path: string, body: any = {}, after?: (res: any) => void) => {
    setBusy(true);
    setNotice('');
    try {
      const res = await apiFetch(`/api/matching/${id}/${path}`, { method: 'POST', body: JSON.stringify(body) });
      setNotice(res.message || 'تم');
      after?.(res);
      load();
      if (detail?.id === id) {
        const d = await apiFetch(`/api/matching/${id}`).catch(() => null);
        if (d) setDetail(d);
      }
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const saveSettings = async () => {
    setBusy(true);
    try {
      const body = Object.fromEntries(Object.entries(settingsDraft).map(([k, v]) => [k, Number(v)]));
      const res = await apiFetch('/api/matching/settings', { method: 'PUT', body: JSON.stringify(body) });
      setNotice(res.message);
      load();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const MatchRow: React.FC<{ m: any; showRequest?: boolean; showProperty?: boolean }> = ({ m, showRequest = true, showProperty = true }) => {
    const g = GRADE[m.grade];
    return (
      <div className="p-3 border-b border-[#CDD5E0] last:border-b-0 flex flex-wrap items-start justify-between gap-2 text-xs hover:bg-[#FBF9F5]">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-[#142840]">
            <span className={`px-2 py-0.5 rounded-full border ${g.cls}`}>{g.emoji} {m.score}% · {g.label}</span>
            {showRequest && <span>الطلب {m.request.code} ({m.request.type_label}{m.request.client_name ? ` · ${m.request.client_name}` : ''})</span>}
            {showRequest && showProperty && <span className="text-[#D4AD58]">↔</span>}
            {showProperty && <span>العقار {m.property.code} · {m.property.area} · {m.property.area_sqm ? `${fmt(m.property.area_sqm)} م²` : '—'} · {m.property.asking_price ? `${fmt(m.property.asking_price)} د.ك` : 'السعر غير محدد'}</span>}
            {m.status === 'new' && <span className="px-2 py-0.5 rounded-full bg-[#D4AD58] text-[#142840] text-[10px]">جديدة</span>}
            {m.status !== 'new' && m.status !== 'seen' && <span className="px-2 py-0.5 rounded-full bg-[#F3F4F6] border border-[#CDD5E0] text-[10px]">{STATUS_LABEL[m.status]}</span>}
          </div>
          <div className="text-slate-500 font-bold">{m.combo_label}{m.area_rank > 0 ? ` · أولوية المنطقة ${m.area_rank + 1}` : ''}</div>
          {m.differences?.length > 0 && <div className="text-orange-700 font-bold truncate">الاختلاف: {m.differences.slice(0, 3).join(' · ')}{m.differences.length > 3 ? ' …' : ''}</div>}
          {m.status === 'excluded' && m.exclusion_reason && <div className="text-red-700 font-bold">سبب الاستبعاد: {m.exclusion_reason}</div>}
        </div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={BTN_NAVY} onClick={() => openDetail(m.id)}><Eye className="w-3.5 h-3.5" /> التفاصيل</button>
          {m.status === 'excluded'
            ? <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => act(m.id, 'reactivate')}><RotateCcw className="w-3.5 h-3.5" /> إعادة تنشيط</button>
            : m.status !== 'following' && m.status !== 'shared' && <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => act(m.id, 'follow')}><BookmarkPlus className="w-3.5 h-3.5" /> متابعة</button>}
        </div>
      </div>
    );
  };

  const List: React.FC<{ list: any[]; empty: string }> = ({ list, empty }) => (
    <div className={CARD}>
      {list.length === 0 ? <div className="p-8 text-center text-xs font-bold text-slate-500">{empty}</div> : list.map((m) => <MatchRow key={m.id} m={m} />)}
    </div>
  );

  // Grouping helpers (requests: area priority, then score within each area)
  const groupBy = (list: any[], keyFn: (m: any) => string) => {
    const map = new Map<string, any[]>();
    for (const m of list) {
      const k = keyFn(m);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(m);
    }
    return [...map.entries()];
  };
  const sortForRequest = (a: any, b: any) => (a.area_rank - b.area_rank) || (b.score - a.score);

  const COUNTER_DEFS = [
    ['new', 'المطابقات الجديدة', '✨'], ['exact', 'مطابقة تامة', '🟢'], ['near', 'مطابقة قريبة', '🟡'], ['partial', 'مطابقة جزئية', '🟠'],
    ['partner', 'فرص المكاتب والمسوقين', '🤝'], ['following', 'قيد المتابعة', '📌'], ['shared', 'الصفقات المشتركة', '🔗'], ['excluded', 'المستبعدة', '⛔'],
  ];

  return (
    <div className="space-y-4" dir="rtl">
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><Sparkles className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">المطابقة والفرص العقارية</h1>
            <p className="text-xs text-slate-500 font-bold">
              المنطقة {settings.match_weight_area}% (شرط أساسي) · السعر {settings.match_weight_price}% بسماحية {settings.match_price_tolerance_pct}% · المساحة والمواصفات {settings.match_weight_specs}% · تُعرض المطابقات من {settings.match_grade_partial}% إلى 100%
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <SectionReportButton label="تقرير المطابقات" reportType="matching" />
          <button type="button" className={BTN_LIGHT} disabled={loading} onClick={() => load(true)}><RefreshCw className="w-4 h-4" /> إعادة احتساب المطابقات</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <button key={t.key} type="button" onClick={() => { setResultFilter(null); setTab(t.key); }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold cursor-pointer border ${on ? 'bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] border-[#D4AD58] shadow' : 'bg-white text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'}`}>
              <span className={on ? 'text-[#142840]' : 'text-[#D4AD58]'}>{t.icon}</span>{t.label}
              {t.key === 'new' && counters.new > 0 && <span className="px-1.5 rounded-full bg-[#142840] text-[#F3D78D] text-[10px]">{counters.new}</span>}
            </button>
          );
        })}
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex justify-between">{error}<button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex justify-between">{notice}<button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}
      {loading && <div className="p-6 text-center font-bold text-[#142840]">جاري تحميل المطابقات...</div>}

      {!loading && tab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {COUNTER_DEFS.map(([k, l, e]) => (
              <button key={k} type="button" onClick={() => openCounter(k)}
                className="rounded-2xl border border-[#CDD5E0] bg-white p-3 text-right cursor-pointer hover:border-[#D4AD58] hover:shadow transition">
                <div className="flex items-center justify-between"><span className="text-2xl font-black text-[#142840]">{counters[k] ?? 0}</span><span className="text-lg">{e}</span></div>
                <div className="text-[11px] font-bold text-[#142840]">{l}</div>
              </button>
            ))}
          </div>

          <div className={CARD}>
            <div className={HDR}><span className="font-extrabold text-sm">أحدث المطابقات الجديدة</span><span className="text-[11px] text-[#F3D78D]">{counters.new || 0} جديدة</span></div>
            {active.filter((m) => m.status === 'new').length === 0
              ? <div className="p-6 text-center text-xs font-bold text-slate-500">لا توجد مطابقات جديدة حالياً</div>
              : active.filter((m) => m.status === 'new').sort((a, b) => b.score - a.score).slice(0, 8).map((m) => <MatchRow key={m.id} m={m} />)}
          </div>

          {isManager && (
            <div className={CARD}>
              <button type="button" onClick={() => setShowSettings((s) => !s)} className={`${HDR} w-full cursor-pointer`}>
                <span className="font-extrabold text-sm flex items-center gap-2"><Settings2 className="w-4 h-4 text-[#D4AD58]" /> إعدادات أوزان المطابقة (للمدير)</span>
                {showSettings ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {showSettings && (
                <div className="p-4 space-y-3">
                  {[...new Set(SETTING_FIELDS.map((f) => f.group))].map((group) => (
                    <div key={group}>
                      <div className="text-xs font-extrabold text-[#142840] mb-1.5">{group}</div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {SETTING_FIELDS.filter((f) => f.group === group).map((f) => (
                          <label key={f.key} className="text-[11px] font-bold text-[#142840]">
                            {f.label} (%)
                            <input dir="ltr" inputMode="decimal" value={settingsDraft[f.key] ?? ''} onChange={(e) => setSettingsDraft((p) => ({ ...p, [f.key]: e.target.value.replace(/[^0-9.]/g, '') }))} className={`${INPUT} mt-1 font-mono`} />
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <p className="text-[11px] font-bold text-slate-500">«المرحلة» للشاليهات غير موجودة كخانة في شاشتي العقار والطلب حالياً، لذلك تُحتسب كمواصفة غير مطلوبة إلى أن تُعتمد الخانة.</p>
                  <button type="button" disabled={busy} className={BTN_GOLD} onClick={saveSettings}>حفظ الإعدادات وإعادة الاحتساب</button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!loading && tab === 'new' && <List list={active.filter((m) => m.status === 'new').sort((a, b) => b.score - a.score)} empty="لا توجد مطابقات جديدة" />}
      {!loading && tab === 'results' && resultFilter && (
        <div className="space-y-2">
          <div className="text-sm font-black text-[#142840]">{resultFilter.label}</div>
          <List list={active.filter(resultFilter.fn).sort((a, b) => b.score - a.score)} empty="لا توجد نتائج" />
        </div>
      )}
      {!loading && tab === 'partners' && <List list={active.filter((m) => m.is_partner_opportunity).sort((a, b) => b.score - a.score)} empty="لا توجد فرص مع المكاتب المتعاونة أو المسوقين" />}
      {!loading && tab === 'following' && <List list={active.filter((m) => ['following', 'offer_prepared'].includes(m.status))} empty="لا توجد فرص قيد المتابعة" />}
      {!loading && tab === 'shared' && <List list={active.filter((m) => m.status === 'shared')} empty="لا توجد صفقات مشتركة مسجلة" />}
      {!loading && tab === 'excluded' && <List list={items.filter((m) => m.status === 'excluded')} empty="لا توجد مطابقات مستبعدة" />}

      {!loading && tab === 'requests' && (
        <div className="space-y-2">
          {groupBy(active, (m) => String(m.request_id)).length === 0 && <div className={`${CARD} p-8 text-center text-xs font-bold text-slate-500`}>لا توجد مطابقات لطلبات العملاء</div>}
          {groupBy(active, (m) => String(m.request_id)).map(([key, list]) => {
            const r = list[0].request;
            const open = expanded[`r${key}`];
            const sorted = [...list].sort(sortForRequest);
            return (
              <div key={key} className={CARD}>
                <button type="button" onClick={() => setExpanded((p) => ({ ...p, [`r${key}`]: !open }))} className="w-full p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-right cursor-pointer hover:bg-[#FBF9F5]">
                  <div className="font-extrabold text-[#142840] space-y-0.5">
                    <div>الطلب {r.code} · {r.operation_type === 'rent' ? 'استئجار' : 'شراء'} {r.type_label}{r.client_name ? ` · ${r.client_name}` : ''}</div>
                    <div className="text-slate-500 font-bold">المناطق بالأولوية: {r.areas.join('، ')} · الميزانية: {budget(r)} · {r.source_label}</div>
                  </div>
                  <div className="flex items-center gap-1.5 font-black">
                    {(['exact', 'near', 'partial'] as const).map((g) => <span key={g} className={`px-2 py-0.5 rounded-full border ${GRADE[g].cls}`}>{GRADE[g].emoji} {list.filter((m) => m.grade === g).length}</span>)}
                    {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                </button>
                {open && <div className="border-t border-[#CDD5E0]">{sorted.map((m) => <MatchRow key={m.id} m={m} showRequest={false} />)}</div>}
              </div>
            );
          })}
        </div>
      )}

      {!loading && tab === 'properties' && (
        <div className="space-y-2">
          {groupBy(active, (m) => String(m.property_id)).length === 0 && <div className={`${CARD} p-8 text-center text-xs font-bold text-slate-500`}>لا توجد مطابقات للعقارات</div>}
          {groupBy(active, (m) => String(m.property_id)).map(([key, list]) => {
            const p = list[0].property;
            const open = expanded[`p${key}`];
            return (
              <div key={key} className={CARD}>
                <button type="button" onClick={() => setExpanded((x) => ({ ...x, [`p${key}`]: !open }))} className="w-full p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-right cursor-pointer hover:bg-[#FBF9F5]">
                  <div className="font-extrabold text-[#142840] space-y-0.5">
                    <div>العقار {p.code} · {p.type_label} · {p.governorate} - {p.area}</div>
                    <div className="text-slate-500 font-bold">{p.area_sqm ? `${fmt(p.area_sqm)} م²` : '—'} · {p.asking_price ? `${fmt(p.asking_price)} د.ك` : 'السعر غير محدد'} · {p.source_label}</div>
                  </div>
                  <div className="flex items-center gap-1.5 font-black">
                    <span className="px-2 py-0.5 rounded-full bg-[#142840] text-[#F3D78D]">{list.length} طلب مطابق</span>
                    {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                </button>
                {open && <div className="border-t border-[#CDD5E0]">{[...list].sort((a, b) => b.score - a.score).map((m) => <MatchRow key={m.id} m={m} showProperty={false} />)}</div>}
              </div>
            );
          })}
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-3 sm:p-6 overflow-y-auto" onClick={() => setDetail(null)}>
          <div className="bg-white rounded-2xl border-2 border-[#D4AD58] w-full max-w-3xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className={HDR}>
              <span className="font-black text-sm flex items-center gap-2">
                تفاصيل المطابقة
                <span className={`px-2 py-0.5 rounded-full border text-xs ${GRADE[detail.grade].cls}`}>{GRADE[detail.grade].emoji} {detail.score}% · {GRADE[detail.grade].label}</span>
              </span>
              <button type="button" onClick={() => setDetail(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-3 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] space-y-1 font-bold">
                  <div className="font-black text-[#142840]">الطلب {detail.request.code}</div>
                  <div>{detail.request.operation_type === 'rent' ? 'استئجار' : 'شراء'} {detail.request.type_label} · {detail.request.status_label}</div>
                  <div>المناطق: {detail.request.areas.join('، ')}</div>
                  <div>الميزانية: {budget(detail.request)}</div>
                  {detail.request.client_name && <div>العميل: {detail.request.client_name}</div>}
                  <div>المصدر: {detail.request.source_label}{detail.request.staff_name ? ` · المسؤول: ${detail.request.staff_name}` : ''}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] space-y-1 font-bold">
                  <div className="font-black text-[#142840]">العقار {detail.property.code}</div>
                  <div>{detail.property.type_label} · {detail.property.governorate} - {detail.property.area}{detail.property.block ? ` (ق ${detail.property.block})` : ''}</div>
                  <div>المساحة: {detail.property.area_sqm ? `${fmt(detail.property.area_sqm)} م²` : '—'} · السعر: {detail.property.asking_price ? `${fmt(detail.property.asking_price)} د.ك` : 'غير محدد'}</div>
                  <div>المصدر: {detail.property.source_label}</div>
                  <div className="text-slate-500">{detail.combo_label}</div>
                  {onOpenProperty && <button type="button" className={BTN_LIGHT} onClick={() => onOpenProperty(detail.property_id)}>فتح ملف العقار</button>}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {Object.entries(detail.breakdown || {}).filter(([k, v]) => !(k === 'return' && !v)).map(([k, v]) => (
                  <div key={k} className="p-2 rounded-xl border border-[#CDD5E0] text-center">
                    <div className="text-base font-black text-[#142840]">{Math.round(Number(v) * 10) / 10}%</div>
                    <div className="text-[10px] font-bold text-slate-500">{({ area: 'المنطقة', price: 'السعر', return: 'العائد', specs: 'المساحة والمواصفات', phase: 'المرحلة', row: 'الصف' } as any)[k] || k}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50">
                  <div className="font-black text-emerald-900 mb-1">أسباب المطابقة</div>
                  <ul className="list-disc pr-4 space-y-0.5 font-bold text-emerald-900">{detail.reasons.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>
                </div>
                <div className="p-3 rounded-xl border border-orange-200 bg-orange-50">
                  <div className="font-black text-orange-900 mb-1">أوجه الاختلاف</div>
                  {detail.differences.length === 0 ? <div className="font-bold text-orange-900">لا توجد اختلافات</div>
                    : <ul className="list-disc pr-4 space-y-0.5 font-bold text-orange-900">{detail.differences.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>}
                </div>
              </div>

              <div className="text-slate-500 font-bold">الحالة: {STATUS_LABEL[detail.status]}{detail.action_by_name ? ` · آخر إجراء: ${detail.action_by_name} ${detail.action_at || ''}` : ''} · أول مطابقة: {detail.first_matched_at}</div>
              {detail.follow_note && <div className="font-bold">ملاحظة المتابعة: {detail.follow_note}</div>}
              {detail.shared_note && <div className="font-bold">بيانات الفرصة المشتركة: {detail.shared_note}</div>}
              {detail.exclusion_reason && <div className="font-bold text-red-700">سبب الاستبعاد: {detail.exclusion_reason}</div>}

              {offerText && (
                <div className="p-3 rounded-xl border border-[#D4AD58] bg-[#FBF9F5] space-y-2">
                  <pre className="whitespace-pre-wrap font-sans font-bold text-[#142840] leading-7">{offerText.replace(/\*/g, '')}</pre>
                  <div className="flex gap-2">
                    <button type="button" className={BTN_LIGHT} onClick={() => navigator.clipboard.writeText(offerText)}><Copy className="w-3.5 h-3.5" /> نسخ</button>
                    <button type="button" className={BTN_LIGHT} onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(offerText)}`, '_blank', 'noopener,noreferrer')}><MessageCircle className="w-3.5 h-3.5" /> واتساب</button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2 border-t border-[#CDD5E0]">
                {detail.status === 'excluded' ? (
                  <button type="button" disabled={busy} className={BTN_GOLD} onClick={() => act(detail.id, 'reactivate')}><RotateCcw className="w-4 h-4" /> إعادة تنشيط المطابقة</button>
                ) : (
                  <>
                    <button type="button" disabled={busy} className={BTN_NAVY} onClick={() => act(detail.id, 'follow', { note: window.prompt('ملاحظة المتابعة (اختياري):') || '' })}><BookmarkPlus className="w-4 h-4" /> إضافة إلى المتابعة</button>
                    <button type="button" disabled={busy} className={BTN_GOLD} onClick={() => act(detail.id, 'prepare-offer', {}, (res) => setOfferText(res.text))}><Send className="w-4 h-4" /> تجهيز عرض للعميل</button>
                    <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => setDispatchTarget({ type: 'property', id: detail.property_id, code: detail.property?.code || `#${detail.property_id}` })}><Send className="w-4 h-4 text-[#D4AD58]" /> إرسال موحد للمصادر</button>
                    {isManager && (
                      <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => { const note = window.prompt('بيانات الفرصة المشتركة (الأطراف، النسب، ملاحظات):'); if (note !== null) act(detail.id, 'shared', { note }); }}>
                        <Link2 className="w-4 h-4" /> تسجيل فرصة مشتركة
                      </button>
                    )}
                    <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => { const reason = window.prompt('سبب استبعاد المطابقة (إلزامي):'); if (reason && reason.trim()) act(detail.id, 'exclude', { reason }); }}>
                      <Ban className="w-4 h-4" /> استبعاد مع تسجيل السبب
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <UnifiedDispatchModal
        open={Boolean(dispatchTarget)}
        onClose={() => setDispatchTarget(null)}
        entityType={dispatchTarget?.type || 'property'}
        entityId={dispatchTarget?.id || null}
        entityCode={dispatchTarget?.code || ''}
      />
    </div>
  );
};

/** Small alert shown on the home page when new matches exist (Villa team only). */
export const NewMatchesAlert: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const [data, setData] = useState<{ new_count: number; exact_new: number } | null>(null);
  useEffect(() => { apiFetch('/api/matching/alerts').then(setData).catch(() => {}); }, []);
  if (!data || !data.new_count) return null;
  return (
    <div className="mb-4 p-3 rounded-2xl bg-[#142840] border-2 border-[#D4AD58] text-white flex flex-wrap items-center justify-between gap-2" dir="rtl">
      <span className="text-sm font-extrabold flex items-center gap-2">
        <Sparkles className="w-5 h-5 text-[#D4AD58]" />
        لديك {data.new_count} مطابقة جديدة{data.exact_new ? `، منها ${data.exact_new} مطابقة تامة 🟢` : ''}
      </span>
      <button type="button" onClick={onOpen} className="px-3 py-1.5 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer">عرض المطابقات</button>
    </div>
  );
};
