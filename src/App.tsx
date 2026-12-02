import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard, Building2, PlusCircle, Users, Handshake,
  BarChart3, Settings, LogOut, Menu, X, Bell, Building
} from 'lucide-react';
import { apiFetch, getToken, setToken } from './api/client';
import { BrandLogo } from './components/BrandLogo';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { PropertiesListView } from './components/PropertiesListView';
import { PropertyFormView } from './components/PropertyFormView';
import { ClientsAndMatchingView } from './components/ClientsAndMatchingView';
import { OfficesAndDealsView } from './components/OfficesAndDealsView';
import { BrokersDirectoryView } from './components/BrokersDirectoryView';
import { OurStaffView } from './components/OurStaffView';
import { ReportsAndSettingsView } from './components/ReportsAndSettingsView';
import { PublicOfferView } from './components/PublicOfferView';
import { MorningBriefModal } from './components/MorningBriefModal';

type ViewKey = 'dashboard' | 'properties' | 'property_form' | 'clients' | 'deals' | 'our_staff' | 'brokers' | 'reports' | 'settings';

export function App() {
  const offerToken = new URLSearchParams(window.location.search).get('offer');
  if (offerToken) {
    return <PublicOfferView token={offerToken} />;
  }

  const [user, setUser] = useState<any>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [view, setView] = useState<ViewKey>('dashboard');
  const [editingPropertyId, setEditingPropertyId] = useState<number | null>(null);
  const [companySettings, setCompanySettings] = useState<Record<string, string>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showMorningBrief, setShowMorningBrief] = useState(false);

  const maybeOpenDailyBrief = (u: any) => {
    if (!u?.id) return;
    const todayKey = `villa_brief_${u.id}_${new Date().toISOString().slice(0, 10)}`;
    if (!localStorage.getItem(todayKey)) {
      localStorage.setItem(todayKey, '1');
      setShowMorningBrief(true);
    }
  };

  const loadSettings = () => {
    apiFetch('/api/reports/settings')
      .then((res) => {
        const map: Record<string, string> = {};
        (res.settings || []).forEach((s: any) => { map[s.key] = s.value; });
        setCompanySettings(map);
        if (map.company_name) {
          document.title = `${map.company_name} | نظام إدارة العقارات`;
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiFetch('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        loadSettings();
        maybeOpenDailyBrief(res.user);
      })
      .catch(() => setToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleLoginSuccess = (u: any) => {
    setUser(u);
    loadSettings();
    maybeOpenDailyBrief(u);
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
  };

  const openNewProperty = () => {
    setEditingPropertyId(null);
    setView('property_form');
    setMobileMenuOpen(false);
  };

  const openEditProperty = (id: number) => {
    setEditingPropertyId(id);
    setView('property_form');
    setMobileMenuOpen(false);
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-emerald-950 text-white font-bold">
        جاري تحميل نظام فيلا لأعمال السمسرة...
      </div>
    );
  }

  if (!user) {
    return <LoginView onSuccess={handleLoginSuccess} />;
  }

  const navItems: { key: ViewKey; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { key: 'dashboard', label: 'الرئيسية', icon: <LayoutDashboard className="w-4 h-4" /> },
    { key: 'property_form', label: 'إدخال عقار جديد', icon: <PlusCircle className="w-4 h-4" /> },
    { key: 'properties', label: 'العقارات والمسودات', icon: <Building2 className="w-4 h-4" /> },
    { key: 'clients', label: 'العملاء والمطابقة', icon: <Users className="w-4 h-4" /> },
    { key: 'deals', label: 'الصفقات والمكاتب', icon: <Handshake className="w-4 h-4" /> },
    { key: 'our_staff', label: 'موظفينا', icon: <Users className="w-4 h-4" /> },
    { key: 'brokers', label: 'المكاتب المتعاونة والوسطاء', icon: <Building className="w-4 h-4" /> },
    { key: 'reports', label: 'التقارير والتحليلات', icon: <BarChart3 className="w-4 h-4" /> },
    { key: 'settings', label: 'الإعدادات والصلاحيات', icon: <Settings className="w-4 h-4" />, adminOnly: true },
  ];

  return (
    <div className="min-h-screen flex bg-emerald-50/40 text-slate-800">
      {/* Sidebar (Desktop) */}
      <aside className="no-print hidden lg:flex w-64 bg-emerald-950 text-white flex-col justify-between p-4 shrink-0">
        <div className="space-y-6">
          <div className="pb-4 border-b border-emerald-800/70">
            <BrandLogo
              size="sm"
              light
              companyName={companySettings.company_name}
              companyActivity={companySettings.company_activity}
              companyLogo={companySettings.company_logo}
            />
          </div>

          <nav className="space-y-1.5">
            <button
              type="button"
              onClick={() => setShowMorningBrief(true)}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/30 transition cursor-pointer mb-2"
            >
              <Bell className="w-4 h-4 text-amber-300" />
              أولويات اليوم
            </button>
            {navItems
              .filter((item) => !item.adminOnly || user.role === 'admin')
              .map((item) => {
                const active = view === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => {
                      if (item.key === 'property_form') openNewProperty();
                      else setView(item.key);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-emerald-100/80 hover:bg-emerald-900 hover:text-white'
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                );
              })}
          </nav>
        </div>

        <div className="pt-4 border-t border-emerald-800/70 space-y-3">
          {(companySettings.company_email || companySettings.company_instagram || companySettings.company_twitter || companySettings.company_tiktok) && (
            <div className="bg-emerald-900/40 rounded-xl p-2.5 text-[10px] text-emerald-100 space-y-0.5" dir="ltr">
              {companySettings.company_email && <div>✉ {companySettings.company_email}</div>}
              {companySettings.company_instagram && <div>IG: @{companySettings.company_instagram}</div>}
              {companySettings.company_twitter && <div>X: @{companySettings.company_twitter}</div>}
              {companySettings.company_tiktok && <div>TikTok: @{companySettings.company_tiktok}</div>}
            </div>
          )}
          <div className="bg-emerald-900/70 rounded-xl p-3 space-y-2">
            <div>
              <div className="text-xs font-extrabold text-white">{user.full_name}</div>
              <div className="text-[11px] text-emerald-300 mt-0.5">
                {user.job_role === 'super_admin' || user.role === 'admin'
                  ? 'الدور: المدير العام'
                  : user.job_role === 'sales_manager'
                  ? 'الدور: مدير المبيعات'
                  : user.job_role === 'coordinator'
                  ? 'الدور: سكرتارية / مدخل بيانات'
                  : 'الدور: مسوق عقاري'}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {[
                { label: 'مدير عام', username: 'admin', pass: 'admin123' },
                { label: 'مدير مبيعات', username: 'manager', pass: '123456' },
                { label: 'مسوق', username: 'khaled', pass: '123456' },
                { label: 'سكرتارية', username: 'coord', pass: '123456' },
              ].map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={async () => {
                    const res = await apiFetch('/api/auth/login', {
                      method: 'POST',
                      body: JSON.stringify({ username: acc.username, password: acc.pass }),
                    });
                    setToken(res.token);
                    setUser(res.user);
                    setView('dashboard');
                  }}
                  className={`py-1 px-1.5 rounded-lg text-[10px] font-bold cursor-pointer border ${
                    user.username === acc.username
                      ? 'bg-amber-300 text-emerald-950 border-amber-300'
                      : 'bg-emerald-950/60 hover:bg-emerald-800 text-emerald-100 border-emerald-700/60'
                  }`}
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-emerald-900 hover:bg-red-900/60 text-emerald-100 text-xs font-bold transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="no-print lg:hidden bg-emerald-950 text-white p-3.5 flex items-center justify-between">
          <BrandLogo
            size="sm"
            light
            companyName={companySettings.company_name}
            companyActivity={companySettings.company_activity}
            companyLogo={companySettings.company_logo}
          />
          <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="p-2 rounded-lg bg-emerald-900">
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="no-print lg:hidden bg-emerald-900 text-white p-3 space-y-1.5">
            {navItems
              .filter((item) => !item.adminOnly || user.role === 'admin')
              .map((item) => (
                <button
                  key={item.key}
                  onClick={() => {
                    if (item.key === 'property_form') openNewProperty();
                    else { setView(item.key); setMobileMenuOpen(false); }
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold hover:bg-emerald-800"
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            <button onClick={handleLogout} className="w-full text-right px-3 py-2 text-xs text-red-200 font-bold">
              تسجيل الخروج
            </button>
          </div>
        )}

        <main className="flex-1 p-4 md:p-7 overflow-y-auto">
          {view === 'dashboard' && (
            <DashboardView
              user={user}
              companySettings={companySettings}
              onOpenProperty={openEditProperty}
              onNewProperty={openNewProperty}
              onNavigate={(v) => setView(v)}
            />
          )}
          {view === 'properties' && (
            <PropertiesListView
              user={user}
              companySettings={companySettings}
              onNewProperty={openNewProperty}
              onEditProperty={openEditProperty}
            />
          )}
          {view === 'property_form' && (
            <PropertyFormView
              propertyId={editingPropertyId}
              user={user}
              companySettings={companySettings}
              onSaved={() => setView('properties')}
              onCancel={() => setView('properties')}
            />
          )}
          {view === 'clients' && (
            <ClientsAndMatchingView onOpenProperty={openEditProperty} />
          )}
          {view === 'deals' && <OfficesAndDealsView user={user} />}
          {view === 'our_staff' && <OurStaffView />}
          {view === 'brokers' && <BrokersDirectoryView />}
          {view === 'reports' && (
            <ReportsAndSettingsView
              user={user}
              mode="reports"
              companySettings={companySettings}
              onSettingsUpdated={loadSettings}
            />
          )}
          {view === 'settings' && (
            <ReportsAndSettingsView
              user={user}
              mode="settings"
              companySettings={companySettings}
              onSettingsUpdated={loadSettings}
            />
          )}
        </main>
      </div>

      {showMorningBrief && (
        <MorningBriefModal
          onClose={() => setShowMorningBrief(false)}
          onOpenProperty={openEditProperty}
        />
      )}
    </div>
  );
}

export default App;
