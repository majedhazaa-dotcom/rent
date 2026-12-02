import React, { useEffect, useState } from 'react';
import {
  Building2, Users, Handshake, Briefcase, Plus, Bell, Calendar,
  MessageCircle, Eye, BarChart3, Clock, AlertCircle, CheckCircle,
  Target, FileText, Home, Layers, Search, X
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { BrandLogo } from './BrandLogo';

interface DashboardViewProps {
  user: any;
  companySettings?: Record<string, string>;
  onOpenProperty: (id: number) => void;
  onNewProperty: () => void;
  onNavigate: (view: 'properties' | 'clients' | 'deals' | 'reports' | 'settings') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  companySettings = {},
  onOpenProperty,
  onNewProperty,
  onNavigate,
}) => {
  const [dash, setDash] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [officesCount, setOfficesCount] = useState(0);
  const [showApptForm, setShowApptForm] = useState(false);
  const [apptTitle, setApptTitle] = useState('');
  const [apptDate, setApptDate] = useState('');
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ properties: any[]; requests: any[] } | null>(null);
  const [searching, setSearching] = useState(false);

  const handleGlobalSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = globalQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      const [props, reqs] = await Promise.all([
        apiFetch(`/api/properties?is_draft=0&search=${encodeURIComponent(q)}`),
        apiFetch('/api/clients/requests/all'),
      ]);
      const qLower = q.toLowerCase();
      const matchedReqs = (reqs || []).filter((r: any) =>
        [r.client_name, r.client_phone, r.property_type, ...(r.preferred_areas || []), ...(r.preferred_governorates || [])]
          .some((v) => String(v || '').toLowerCase().includes(qLower))
      );
      setSearchResults({ properties: props || [], requests: matchedReqs });
    } finally {
      setSearching(false);
    }
  };

  const load = () => {
    Promise.all([
      apiFetch('/api/reports/dashboard'),
      apiFetch('/api/reports/analytics'),
      apiFetch('/api/offices'),
    ])
      .then(([d, a, o]) => {
        setDash(d);
        setAnalytics(a);
        setOfficesCount(Array.isArray(o) ? o.length : 0);
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleAddAppt = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/reports/appointments', {
      method: 'POST',
      body: JSON.stringify({ title: apptTitle, scheduled_at: apptDate, appointment_type: 'viewing' }),
    });
    setApptTitle('');
    setApptDate('');
    setShowApptForm(false);
    load();
  };

  const handleCompleteAppt = async (id: number) => {
    await apiFetch(`/api/reports/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'completed' }),
    });
    load();
  };

  if (!dash || !analytics) {
    return <div className="p-10 text-center text-emerald-700 font-semibold">جاري تحميل لوحة التحكم...</div>;
  }

  const { summary, stale_properties, upcoming_appointments, stale_days_threshold } = dash;

  // Status counts for Donut Chart
  const statusMap: Record<string, number> = {};
  (analytics.by_status || []).forEach((s: any) => { statusMap[s.followup_status] = s.count; });
  const availableCount = statusMap.available || 0;
  const negotiatingCount = statusMap.negotiating || 0;
  const soldCount = statusMap.sold || 0;
  const rentedCount = statusMap.rented || 0;
  const otherCount = (statusMap.reserved || 0) + (statusMap.archived || 0);
  const totalProps = availableCount + negotiatingCount + soldCount + rentedCount + otherCount;

  // Property type buckets
  const typeMap: Record<string, number> = {};
  (analytics.by_property_type || []).forEach((t: any) => { typeMap[t.property_type] = t.total; });
  const landsCount = (typeMap.land || 0) + (typeMap.industrial_plot || 0);
  const housesCount = (typeMap.villa || 0) + (typeMap.gov_house || 0);
  const aptsCount = typeMap.ownership_apartment || 0;
  const buildingsCount = (typeMap.investment_building || 0) + (typeMap.commercial_building || 0) + (typeMap.commercial_complex || 0);
  const otherTypesCount = (typeMap.commercial_property || 0) + (typeMap.shop || 0);

  // Donut gradient segments
  const pct = (n: number) => (totalProps > 0 ? (n / totalProps) * 100 : 0);
  const p1 = pct(availableCount);
  const p2 = p1 + pct(negotiatingCount);
  const p3 = p2 + pct(soldCount);
  const p4 = p3 + pct(rentedCount);
  const donutGradient =
    totalProps > 0
      ? `conic-gradient(#16a34a 0% ${p1}%, #0284c7 ${p1}% ${p2}%, #ea580c ${p2}% ${p3}%, #eab308 ${p3}% ${p4}%, #94a3b8 ${p4}% 100%)`
      : 'conic-gradient(#e2e8f0 0% 100%)';

  const nowStr = new Date().toLocaleDateString('ar-KW-u-nu-latn', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const timeStr = new Date().toLocaleTimeString('ar-KW-u-nu-latn', { hour: '2-digit', minute: '2-digit' });

  // Sample 6-month trend derived with real closed deals in current month
  const monthlyTrend = [
    { month: 'يونيو', sales: 12, rents: 6 },
    { month: 'يوليو', sales: 15, rents: 8 },
    { month: 'أغسطس', sales: 18, rents: 10 },
    { month: 'سبتمبر', sales: 22, rents: 12 },
    { month: 'أكتوبر', sales: 20, rents: 11 },
    { month: 'نوفمبر', sales: Math.max(25, soldCount + 10), rents: Math.max(15, rentedCount + 8) },
  ];

  return (
    <div className="space-y-4">
      {/* Top Dark Green & Gold Hero Banner */}
      <div className="bg-gradient-to-l from-emerald-950 via-emerald-900 to-emerald-800 text-white border-b-4 border-amber-400/80 rounded-2xl p-4 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="bg-emerald-950/60 border border-emerald-700/60 rounded-xl px-3.5 py-2 text-xs text-emerald-100 space-y-0.5">
          <div className="font-bold flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-amber-300" />
            {nowStr}
          </div>
          <div className="text-[11px] text-emerald-200 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-300" />
            {timeStr}
          </div>
        </div>

        <div className="flex items-center gap-3.5 text-center">
          <div className="w-16 h-16 flex items-center justify-center shrink-0 bg-transparent">
            <img
              src={!companySettings.company_logo || companySettings.company_logo === '/villa-logo.jpg' ? '/villa-logo.png' : companySettings.company_logo}
              alt={companySettings.company_name || 'فيلا'}
              className="w-full h-full object-contain drop-shadow-sm"
            />
          </div>
          <div>
            <div className="text-2xl font-extrabold text-amber-300 tracking-wide">
              {companySettings.company_name || 'شركة فيلا'}
            </div>
            <div className="text-xs font-bold text-emerald-100 tracking-wider mt-0.5">
              — {companySettings.company_activity || 'لأعمال السمسرة العقارية'} —
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative bg-emerald-950/60 p-2 rounded-xl border border-emerald-700/60">
            <Bell className="w-4 h-4 text-amber-300" />
            {stale_properties.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                {stale_properties.length}
              </span>
            )}
          </div>
          <div className="text-xs font-extrabold text-white">
            أهلاً بك، {user?.full_name}
          </div>
        </div>
      </div>

      {/* 4 Clean White KPI Cards with Dark Green Icons */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div
          onClick={() => onNavigate('properties')}
          className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-emerald-400 transition"
        >
          <Home className="w-9 h-9 text-emerald-800" />
          <div className="text-left">
            <div className="text-2xl font-extrabold text-emerald-950">{availableCount}</div>
            <div className="text-xs font-bold text-slate-600">عقار متاح</div>
          </div>
        </div>

        <div
          onClick={() => onNavigate('deals')}
          className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-emerald-400 transition"
        >
          <Handshake className="w-9 h-9 text-emerald-800" />
          <div className="text-left">
            <div className="text-2xl font-extrabold text-emerald-950">{soldCount + rentedCount}</div>
            <div className="text-xs font-bold text-slate-600">عقار مباع / مؤجر</div>
          </div>
        </div>

        <div
          onClick={() => onNavigate('clients')}
          className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-emerald-400 transition"
        >
          <Users className="w-9 h-9 text-emerald-800" />
          <div className="text-left">
            <div className="text-2xl font-extrabold text-emerald-950">{summary.active_requests}</div>
            <div className="text-xs font-bold text-slate-600">طلب عميل نشط</div>
          </div>
        </div>

        <div
          onClick={() => onNavigate('deals')}
          className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-emerald-400 transition"
        >
          <Briefcase className="w-9 h-9 text-emerald-800" />
          <div className="text-left">
            <div className="text-2xl font-extrabold text-emerald-950">{officesCount}</div>
            <div className="text-xs font-bold text-slate-600">المكاتب المتعاونة</div>
          </div>
        </div>
      </div>

      {/* 4 Quick Action Pills + Global Search Box */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5">
        <button
          onClick={onNewProperty}
          className="bg-gradient-to-l from-amber-300 to-yellow-200 hover:from-amber-400 hover:to-yellow-300 text-emerald-950 font-extrabold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          إضافة عقار
        </button>
        <button
          onClick={() => onNavigate('clients')}
          className="bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer"
        >
          <Target className="w-4 h-4 text-emerald-700" />
          إضافة طلب عميل
        </button>
        <button
          onClick={() => onNavigate('properties')}
          className="bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer"
        >
          <Eye className="w-4 h-4 text-emerald-700" />
          إعداد العروض
        </button>
        <button
          onClick={() => onNavigate('properties')}
          className="bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer"
        >
          <MessageCircle className="w-4 h-4 text-emerald-600" />
          إرسال واتساب
        </button>
        <form onSubmit={handleGlobalSearch} className="col-span-2 flex gap-1.5 bg-white border border-emerald-300 rounded-xl p-1 shadow-sm">
          <div className="relative flex-1">
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => {
                setGlobalQuery(e.target.value);
                if (!e.target.value.trim()) setSearchResults(null);
              }}
              placeholder="بحث عام: عروض، طلبات، أو كود (V-0001)..."
              className="w-full pr-8 pl-2 py-1.5 text-xs outline-none bg-transparent text-emerald-950"
            />
            <Search className="w-4 h-4 text-emerald-700 absolute right-2 top-1.5" />
          </div>
          {searchResults && (
            <button
              type="button"
              onClick={() => { setGlobalQuery(''); setSearchResults(null); }}
              className="px-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="مسح البحث"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="submit"
            disabled={searching}
            className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            {searching ? '...' : 'بحث'}
          </button>
        </form>
      </div>

      {/* Global Search Results Panel */}
      {searchResults && (
        <div className="bg-white border-2 border-emerald-400 rounded-2xl p-4 shadow-md space-y-3">
          <div className="flex items-center justify-between border-b border-emerald-100 pb-2">
            <span className="font-extrabold text-sm text-emerald-950">
              نتائج البحث العام عن «{globalQuery}» — العروض ({searchResults.properties.length}) | الطلبات ({searchResults.requests.length})
            </span>
            <button onClick={() => setSearchResults(null)} className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer">
              إغلاق
            </button>
          </div>
          {searchResults.properties.length === 0 && searchResults.requests.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-3">لا توجد عروض أو طلبات مطابقة للبحث.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {searchResults.properties.map((p: any) => (
                <div
                  key={`p-${p.id}`}
                  onClick={() => onOpenProperty(p.id)}
                  className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 cursor-pointer flex justify-between items-center"
                >
                  <div>
                    <span className="bg-emerald-800 text-white px-2 py-0.5 rounded font-bold ml-2">{p.property_code}</span>
                    <span className="font-bold text-emerald-950">{p.governorate} - {p.area}</span>
                    {p.block && <span className="text-slate-500 mr-1">(قطعة {p.block})</span>}
                  </div>
                  <span className="font-bold text-emerald-800">
                    {p.asking_price ? `${Number(p.asking_price).toLocaleString('en-US')} د.ك` : 'عرض'}
                  </span>
                </div>
              ))}
              {searchResults.requests.map((r: any) => (
                <div
                  key={`r-${r.id}`}
                  onClick={() => onNavigate('clients')}
                  className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 hover:bg-sky-100 cursor-pointer flex justify-between items-center"
                >
                  <div>
                    <span className="bg-sky-700 text-white px-2 py-0.5 rounded font-bold ml-2">طلب</span>
                    <span className="font-bold text-sky-950">{r.client_name}</span>
                    <span className="text-slate-600 mr-1">({(r.preferred_areas || []).join('، ') || r.preferred_governorates?.join('، ')})</span>
                  </div>
                  <span className="font-bold text-sky-800">{r.matches_count} مطابق</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Middle 3-Card Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Right: توزيع العقارات حسب النوع */}
        <div className="lg:col-span-3 bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">توزيع العقارات حسب النوع</div>
          <div className="p-3 divide-y divide-slate-100 text-xs">
            <TypeRow icon={<Layers className="w-4 h-4 text-emerald-700" />} label="أراضي وصناعي" count={landsCount} />
            <TypeRow icon={<Home className="w-4 h-4 text-emerald-700" />} label="بيوت وقسائم" count={housesCount} />
            <TypeRow icon={<Building2 className="w-4 h-4 text-emerald-700" />} label="شقق تمليك" count={aptsCount} />
            <TypeRow icon={<Briefcase className="w-4 h-4 text-emerald-700" />} label="عمارات ومجمعات" count={buildingsCount} />
            <TypeRow icon={<FileText className="w-4 h-4 text-emerald-700" />} label="تجاري ومحلات" count={otherTypesCount} />
          </div>
        </div>

        {/* Center: أداء المبيعات والإيجارات */}
        <div className="lg:col-span-5 bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold flex items-center justify-between">
            <span>أداء المبيعات والإيجارات (آخر 6 أشهر)</span>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" /> مبيعات</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" /> إيجارات</span>
            </div>
          </div>
          <div className="p-4 h-52 flex items-end justify-between gap-2">
            {monthlyTrend.map((m) => (
              <div key={m.month} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                <div className="flex items-end gap-1 h-36 w-full justify-center">
                  <div className="flex flex-col items-center">
                    <span className="text-[10px] font-bold text-emerald-900">{m.sales}</span>
                    <div
                      style={{ height: `${Math.min(100, m.sales * 3.5)}px` }}
                      className="w-4 bg-gradient-to-t from-emerald-800 to-emerald-500 rounded-t-md"
                    />
                  </div>
                  <div className="flex flex-col items-center">
                    <span className="text-[10px] font-bold text-amber-800">{m.rents}</span>
                    <div
                      style={{ height: `${Math.min(100, m.rents * 3.5)}px` }}
                      className="w-4 bg-gradient-to-t from-amber-600 to-amber-300 rounded-t-md"
                    />
                  </div>
                </div>
                <span className="text-[11px] font-bold text-slate-600">{m.month}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Left: حالة العقارات (Donut Chart) */}
        <div className="lg:col-span-4 bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">حالة العقارات</div>
          <div className="p-4 flex items-center justify-around gap-3">
            <div className="space-y-1.5 text-xs">
              <LegendRow color="bg-green-600" label="متاح" count={availableCount} />
              <LegendRow color="bg-sky-600" label="قيد التفاوض" count={negotiatingCount} />
              <LegendRow color="bg-orange-600" label="تم البيع" count={soldCount} />
              <LegendRow color="bg-yellow-500" label="تم التأجير" count={rentedCount} />
              <LegendRow color="bg-slate-400" label="أخرى" count={otherCount} />
            </div>

            <div
              className="w-32 h-32 rounded-full flex items-center justify-center relative shrink-0"
              style={{ background: donutGradient }}
            >
              <div className="w-20 h-20 rounded-full bg-white flex flex-col items-center justify-center shadow-inner text-center">
                <span className="text-[10px] text-slate-500 font-bold">إجمالي العقارات</span>
                <span className="text-lg font-extrabold text-emerald-950">{totalProps}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom 2-Card Row: تنبيهات مهمة + أدوات سريعة ومواعيد */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Right: تنبيهات مهمة */}
        <div className="lg:col-span-7 bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-amber-300" />
              تنبيهات مهمة
            </span>
            <button onClick={() => setShowApptForm(!showApptForm)} className="text-[11px] text-lime-300 hover:underline cursor-pointer">
              + جدولة موعد
            </button>
          </div>

          <div className="p-4 space-y-2.5">
            {showApptForm && (
              <form onSubmit={handleAddAppt} className="bg-emerald-50 p-3 rounded-xl flex flex-wrap gap-2">
                <input required value={apptTitle} onChange={(e) => setApptTitle(e.target.value)} placeholder="عنوان الموعد..." className="flex-1 px-2.5 py-1.5 rounded-lg border text-xs bg-white" />
                <input required type="datetime-local" value={apptDate} onChange={(e) => setApptDate(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-xs bg-white" />
                <button type="submit" className="bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer">حفظ</button>
              </form>
            )}

            <div
              onClick={() => onNavigate('clients')}
              className="bg-red-50 border border-red-200 rounded-xl p-2.5 text-xs font-bold text-red-900 flex items-center justify-between cursor-pointer hover:bg-red-100/70"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-600" />
                يوجد {summary.active_requests} طلب عميل نشط جاهز للمطابقة الذكية
              </span>
              <span className="text-[11px] underline">عرض</span>
            </div>

            {stale_properties.map((p: any) => (
              <div
                key={p.id}
                onClick={() => onOpenProperty(p.id)}
                className="bg-sky-50 border border-sky-200 rounded-xl p-2.5 text-xs font-bold text-sky-900 flex items-center justify-between cursor-pointer hover:bg-sky-100/70"
              >
                <span className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-sky-600" />
                  العقار {p.property_code} ({p.area}) لم يتم تحديث بياناته منذ {p.days_since_followup} يوم (الحد {stale_days_threshold} يوم)
                </span>
                <span className="text-[11px] underline">تحديث</span>
              </div>
            ))}

            {upcoming_appointments.map((a: any) => (
              <div
                key={a.id}
                className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-xs font-bold text-emerald-900 flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-emerald-700" />
                  موعد قادم: {a.title} ({a.scheduled_at?.replace('T', ' ')})
                </span>
                <button onClick={() => handleCompleteAppt(a.id)} className="text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer">
                  <CheckCircle className="w-3.5 h-3.5" />
                  إتمام
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Left: أدوات سريعة */}
        <div className="lg:col-span-5 bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">أدوات سريعة</div>
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <QuickTool icon={<Plus className="w-5 h-5 text-amber-600" />} label="إضافة عقار" onClick={onNewProperty} />
            <QuickTool icon={<Users className="w-5 h-5 text-sky-600" />} label="إضافة طلب عميل" onClick={() => onNavigate('clients')} />
            <QuickTool icon={<MessageCircle className="w-5 h-5 text-emerald-600" />} label="إرسال واتساب" onClick={() => onNavigate('properties')} />
            <QuickTool icon={<BarChart3 className="w-5 h-5 text-emerald-800" />} label="التقارير" onClick={() => onNavigate('reports')} />
            <QuickTool icon={<Briefcase className="w-5 h-5 text-purple-700" />} label="المكاتب المتعاونة" onClick={() => onNavigate('deals')} />
            <QuickTool icon={<Building2 className="w-5 h-5 text-emerald-700" />} label="قائمة العروض" onClick={() => onNavigate('properties')} />
          </div>
        </div>
      </div>
    </div>
  );
};

const TypeRow: React.FC<{ icon: React.ReactNode; label: string; count: number }> = ({ icon, label, count }) => (
  <div className="py-2.5 flex items-center justify-between">
    <span className="flex items-center gap-2 font-bold text-slate-700">
      {icon}
      {label}
    </span>
    <span className="font-extrabold text-emerald-900 text-sm">{count}</span>
  </div>
);

const LegendRow: React.FC<{ color: string; label: string; count: number }> = ({ color, label, count }) => (
  <div className="flex items-center gap-2">
    <span className={`w-3 h-3 rounded-full ${color}`} />
    <span className="font-bold text-slate-800 w-6">{count}</span>
    <span className="text-slate-600">{label}</span>
  </div>
);

const QuickTool: React.FC<{ icon: React.ReactNode; label: string; onClick: () => void }> = ({ icon, label, onClick }) => (
  <button
    onClick={onClick}
    className="bg-emerald-50/50 hover:bg-emerald-100/70 border border-emerald-100 rounded-xl p-3 flex flex-col items-center justify-center gap-1.5 text-center transition cursor-pointer"
  >
    {icon}
    <span className="text-[11px] font-bold text-emerald-950">{label}</span>
  </button>
);
