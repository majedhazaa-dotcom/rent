import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2, PlusCircle, ClipboardList, Sparkles, Search, CalendarClock,
  BarChart3, Bell, AlertTriangle, FileCheck, Clock, ArrowLeft, Repeat, Home, KeyRound
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { BrandLogo } from './BrandLogo';

interface DashboardViewProps {
  user: any;
  companySettings?: Record<string, string>;
  onOpenProperty: (id: number) => void;
  onNewProperty: () => void;
  onNavigate: (view: any, filter?: any) => void;
}

const parseJson = <T,>(raw: any, fallback: T): T => {
  if (raw && typeof raw === 'object') return raw as T;
  try { return JSON.parse(String(raw || '')) as T; } catch { return fallback; }
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  companySettings = {},
  onOpenProperty,
  onNewProperty,
  onNavigate,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const isExternal = user?.user_type === 'external' || Boolean(user?.cooperating_office_id);
  const isAdmin = user?.role === 'admin' || user?.is_primary_admin || user?.job_role === 'super_admin';
  const perms = user?.effective_permissions || {};
  const can = (k: string) => isAdmin || Boolean(perms[k]);

  useEffect(() => {
    setLoading(true);
    apiFetch('/api/dashboard/home')
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  const homeAlertsCfg = useMemo(
    () => parseJson(companySettings.home_alerts_config, { matches: true, gov_renewals: true, appointments: true, stale_properties: true, pending_requests: true }),
    [companySettings.home_alerts_config]
  );

  const countersCfg = useMemo(
    () => parseJson<any[]>(companySettings.home_counters_config, []),
    [companySettings.home_counters_config]
  );

  // Strict isolation for external users
  if (isExternal || data?.external_only) {
    return (
      <div className="space-y-5" dir="rtl">
        <div className="bg-gradient-to-l from-[#142840] to-[#1D3557] text-white rounded-2xl p-6 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-4">
          <BrandLogo
            size="md"
            light
            companyName={companySettings.company_name}
            companyActivity="بوابة الشركاء والوسطاء الخارجيين"
            companyLogo={companySettings.company_logo}
          />
          <div className="text-xs text-slate-200 font-bold">مرحباً {user?.full_name}</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-black text-[#142840]">الإجراءات المتاحة لحسابك</h2>
          <div className="flex flex-wrap gap-3">
            {can('add_property') && (
              <button onClick={onNewProperty} className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-black cursor-pointer">
                <PlusCircle className="w-4 h-4" /> إدخال عقار جديد
              </button>
            )}
            {can('add_request') && (
              <button onClick={() => onNavigate('client_requests')} className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border-2 border-[#D4AD58] text-[#142840] text-xs font-black cursor-pointer">
                <ClipboardList className="w-4 h-4" /> إدخال طلب عميل
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="p-8 text-center text-sm font-bold text-[#142840]">جاري تحميل لوحة التحكم الرئيسية...</div>;
  }

  const c = data?.counters || {};
  const alerts = data?.alerts || {};
  const appts = data?.appointments || {};
  const gov = data?.gov_renewals || {};

  const isCounterVisible = (key: string) => {
    const found = countersCfg.find((x) => x.key === key);
    return found ? found.visible !== false : true;
  };
  const getCounterOrder = (key: string, fallback: number) => {
    const found = countersCfg.find((x) => x.key === key);
    return found && Number.isFinite(Number(found.order)) ? Number(found.order) : fallback;
  };

  const counterCards = [
    { key: 'properties', visible: can('view_data') && isCounterVisible('properties'), order: getCounterOrder('properties', 1), label: 'إجمالي العقارات المتاحة', value: c.total_available ?? 0, icon: <Building2 className="w-5 h-5" />, onClick: () => onNavigate('properties', { status: 'available' }) },
    { key: 'sale', visible: can('view_data') && isCounterVisible('properties'), order: getCounterOrder('sale', 2), label: 'عقارات البيع', value: c.sale_count ?? 0, icon: <Home className="w-5 h-5" />, onClick: () => onNavigate('properties', { operation: 'sale' }) },
    { key: 'rent', visible: can('view_data') && isCounterVisible('properties'), order: getCounterOrder('rent', 3), label: 'عقارات التأجير', value: c.rent_count ?? 0, icon: <KeyRound className="w-5 h-5" />, onClick: () => onNavigate('properties', { operation: 'rent' }) },
    { key: 'exchange', visible: can('view_data') && isCounterVisible('properties'), order: getCounterOrder('exchange', 4), label: 'عقارات البدل', value: c.exchange_count ?? 0, icon: <Repeat className="w-5 h-5" />, onClick: () => onNavigate('properties', { operation: 'exchange' }) },
    { key: 'requests', visible: can('view_data') && isCounterVisible('requests'), order: getCounterOrder('requests', 5), label: 'طلبات العملاء النشطة', value: c.active_requests ?? 0, icon: <ClipboardList className="w-5 h-5" />, onClick: () => onNavigate('client_requests') },
    { key: 'matches', visible: can('matching_access') && isCounterVisible('matches'), order: getCounterOrder('matches', 6), label: 'المطابقات الجديدة', value: c.new_matches ?? 0, icon: <Sparkles className="w-5 h-5" />, onClick: () => onNavigate('matching') },
    { key: 'followup_opps', visible: can('matching_access') && isCounterVisible('matches'), order: getCounterOrder('followup_opps', 7), label: 'الفرص قيد المتابعة', value: c.followup_opps ?? 0, icon: <Clock className="w-5 h-5" />, onClick: () => onNavigate('matching') },
    { key: 'pending_approval', visible: can('review_external_entries'), order: getCounterOrder('pending_approval', 8), label: 'بانتظار الاعتماد', value: c.pending_approval ?? 0, icon: <AlertTriangle className="w-5 h-5" />, onClick: () => onNavigate('properties') },
  ]
    .filter((card) => card.visible)
    .sort((a, b) => a.order - b.order);

  const quickActions = [
    { visible: can('add_property'), label: 'إضافة عقار جديد', icon: <PlusCircle className="w-4 h-4" />, onClick: onNewProperty },
    { visible: can('add_request'), label: 'إضافة طلب عميل', icon: <ClipboardList className="w-4 h-4" />, onClick: () => onNavigate('client_requests') },
    { visible: can('view_data'), label: 'البحث عن عقار', icon: <Search className="w-4 h-4" />, onClick: () => onNavigate('properties') },
    { visible: can('matching_access'), label: 'المطابقة والفرص العقارية', icon: <Sparkles className="w-4 h-4" />, onClick: () => onNavigate('matching') },
    { visible: can('view_sources_phones') || can('view_data'), label: 'المصادر العقارية', icon: <Building2 className="w-4 h-4" />, onClick: () => onNavigate('sources') },
    { visible: can('search_properties'), label: 'البحث العقاري الخارجي', icon: <Search className="w-4 h-4" />, onClick: () => onNavigate('external_search') },
    { visible: can('appointments_add') || can('appointments_view_own') || can('appointments_view_team'), label: 'إضافة موعد', icon: <CalendarClock className="w-4 h-4" />, onClick: () => onNavigate('appointments') },
    { visible: can('reports_view'), label: 'التقارير والإحصائيات', icon: <BarChart3 className="w-4 h-4" />, onClick: () => onNavigate('reports') },
  ].filter((q) => q.visible);

  const govBadgeClass = (color: string) => {
    if (color === 'dark_red') return 'bg-red-900 text-white';
    if (color === 'red') return 'bg-red-100 text-red-800 border border-red-200';
    if (color === 'yellow') return 'bg-amber-100 text-amber-900 border border-amber-200';
    return 'bg-emerald-100 text-emerald-800';
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="bg-gradient-to-l from-[#142840] to-[#1D3557] text-white rounded-2xl p-5 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-4">
        <BrandLogo
          size="md"
          light
          companyName={companySettings.company_name}
          companyActivity={companySettings.company_activity || 'لوحة التحكم الرئيسية'}
          companyLogo={companySettings.company_logo}
        />
        <div className="text-left text-xs">
          <div className="font-black text-[#F3D78D]">مرحباً، {user?.full_name}</div>
          <div className="text-slate-300 mt-0.5">{new Date().toLocaleDateString('ar-KW', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
        </div>
      </div>

      {/* Primary Interactive Counters */}
      {counterCards.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          {counterCards.map((card) => (
            <button
              key={card.key}
              onClick={card.onClick}
              className="bg-white rounded-2xl border border-slate-200 hover:border-[#D4AD58] p-4 text-right transition shadow-sm hover:shadow cursor-pointer group"
            >
              <div className="flex items-center justify-between text-[#142840]">
                <span className="p-2 rounded-xl bg-[#142840]/5 text-[#D4AD58] group-hover:bg-[#142840] group-hover:text-[#F3D78D] transition">
                  {card.icon}
                </span>
                <ArrowLeft className="w-4 h-4 text-slate-300 group-hover:text-[#D4AD58]" />
              </div>
              <div className="text-2xl font-black text-[#142840] mt-3">{card.value}</div>
              <div className="text-xs font-bold text-slate-600 mt-0.5">{card.label}</div>
            </button>
          ))}
        </div>
      )}

      {/* Quick Access */}
      {quickActions.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-black text-[#142840] mb-3">الوصول السريع</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {quickActions.map((qa) => (
              <button
                key={qa.label}
                onClick={qa.onClick}
                className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#142840]/5 hover:bg-[#142840] text-[#142840] hover:text-[#F3D78D] text-xs font-black transition cursor-pointer border border-transparent hover:border-[#D4AD58]"
              >
                <span className="text-[#D4AD58]">{qa.icon}</span>
                {qa.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3-Column Operational Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Alerts & Follow-ups */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <span className="font-black text-[#142840] flex items-center gap-2"><Bell className="w-4 h-4 text-[#D4AD58]" /> التنبيهات والمتابعات</span>
          </div>

          {homeAlertsCfg.matches !== false && can('matching_access') && (
            <button onClick={() => onNavigate('matching')} className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-50 hover:bg-[#D4AD58]/10 font-bold cursor-pointer">
              <span>المطابقات الجديدة</span>
              <span className="px-2 py-0.5 rounded-full bg-[#142840] text-[#F3D78D]">{alerts.new_matches ?? 0}</span>
            </button>
          )}

          {can('review_external_entries') && (
            <button onClick={() => onNavigate('properties')} className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-50 hover:bg-[#D4AD58]/10 font-bold cursor-pointer">
              <span>بانتظار الاعتماد</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">{alerts.pending_approval ?? 0}</span>
            </button>
          )}

          {homeAlertsCfg.stale_properties !== false && can('view_data') && (
            <div className="space-y-1.5">
              <div className="font-bold text-slate-500">عقارات تحتاج تحديث ({(alerts.stale_properties || []).length})</div>
              {(alerts.stale_properties || []).slice(0, 3).map((p: any) => (
                <button key={p.id} onClick={() => onOpenProperty(p.id)} className="w-full text-right p-2 rounded-lg border border-slate-100 hover:border-[#D4AD58] flex justify-between cursor-pointer">
                  <span className="font-bold text-[#142840]">{p.property_code || `#${p.id}`} — {p.area}</span>
                  <span className="text-slate-400">{String(p.updated_at || p.created_at || '').slice(0, 10)}</span>
                </button>
              ))}
            </div>
          )}

          {homeAlertsCfg.pending_requests !== false && can('view_data') && (
            <div className="space-y-1.5">
              <div className="font-bold text-slate-500">طلبات عملاء للمتابعة ({(alerts.followup_requests || []).length})</div>
              {(alerts.followup_requests || []).slice(0, 3).map((r: any) => (
                <button key={r.id} onClick={() => onNavigate('client_requests')} className="w-full text-right p-2 rounded-lg border border-slate-100 hover:border-[#D4AD58] flex justify-between cursor-pointer">
                  <span className="font-bold text-[#142840]">{r.request_code || `#${r.id}`} — {r.client_name}</span>
                  <span className="text-amber-700">متابعة</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Appointments & Reminders */}
        {homeAlertsCfg.appointments !== false && appts.allowed && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <span className="font-black text-[#142840] flex items-center gap-2"><CalendarClock className="w-4 h-4 text-[#D4AD58]" /> المواعيد والتذكيرات</span>
              <button onClick={() => onNavigate('appointments')} className="text-[#142840] hover:text-[#D4AD58] font-black cursor-pointer">فتح التقويم</button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-lg font-black text-[#142840]">{(appts.today || []).length}</div>
                <div className="text-slate-600 font-bold">مواعيد اليوم</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-lg font-black text-[#142840]">{appts.viewings_meetings_count ?? 0}</div>
                <div className="text-slate-600 font-bold">معاينات ومقابلات</div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-bold text-slate-500">المواعيد القادمة</div>
              {(appts.upcoming || []).length === 0 && (appts.today || []).length === 0 ? (
                <div className="text-slate-400 font-bold py-2">لا توجد مواعيد قادمة</div>
              ) : (
                [...(appts.today || []), ...(appts.upcoming || [])].slice(0, 4).map((a: any) => (
                  <div key={a.id} className="p-2 rounded-lg border border-slate-100 flex justify-between items-center">
                    <span className="font-bold text-[#142840] truncate">{a.title}</span>
                    <span className="text-slate-500 shrink-0">{String(a.start_at || '').slice(0, 16).replace('T', ' ')}</span>
                  </div>
                ))
              )}
            </div>

            {(appts.leaves || []).length > 0 && (
              <div className="pt-1 border-t border-slate-100">
                <div className="font-bold text-slate-500 mb-1">إجازات الموظفين</div>
                {appts.leaves.slice(0, 2).map((l: any) => (
                  <div key={l.id} className="text-[11px] font-bold text-amber-800">• {l.title} ({String(l.start_at).slice(0, 10)})</div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Gov Renewals */}
        {homeAlertsCfg.gov_renewals !== false && gov.allowed && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <span className="font-black text-[#142840] flex items-center gap-2"><FileCheck className="w-4 h-4 text-[#D4AD58]" /> المعاملات الحكومية والتجديدات</span>
              <button onClick={() => onNavigate('gov_renewals')} className="text-[#142840] hover:text-[#D4AD58] font-black cursor-pointer">عرض الكل</button>
            </div>

            {(gov.items || []).length === 0 ? (
              <div className="text-slate-400 font-bold py-4 text-center">لا توجد معاملات قريبة من الانتهاء</div>
            ) : (
              <div className="space-y-2">
                {gov.items.map((g: any) => (
                  <button
                    key={g.id}
                    onClick={() => onNavigate('gov_renewals')}
                    className="w-full text-right p-2.5 rounded-xl border border-slate-100 hover:border-[#D4AD58] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#142840] truncate">{g.title}</div>
                      <div className="text-[10px] text-slate-500">{g.type_name || 'معاملة حكومية'}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-black shrink-0 ${govBadgeClass(g.status_color)}`}>
                      {g.days_remaining < 0 ? `منتهية (${Math.abs(g.days_remaining)} يوم)` : `متبقي ${g.days_remaining} يوم`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
