import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard, Building2, PlusCircle, Users, Handshake,
  BarChart3, Settings, LogOut, Menu, X, Bell, Building, ClipboardList, Sparkles, Search, Shield, History, CalendarClock, FileCheck, DatabaseBackup, Wallet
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
import { ReportsAndSettingsView } from './components/ReportsAndSettingsView';
import { PublicOfferView } from './components/PublicOfferView';
import { MorningBriefModal } from './components/MorningBriefModal';
import { ClientRequestsView } from './components/ClientRequestsView';
import { MatchingView, NewMatchesAlert } from './components/MatchingView';
import { RealEstateSourcesView } from './components/RealEstateSourcesView';
import { ExternalSearchView } from './components/ExternalSearchView';
import { UsersPermissionsView } from './components/UsersPermissionsView';
import { AuditLogsView } from './components/AuditLogsView';
import { AppointmentsView } from './components/AppointmentsView';
import { GovRenewalsView, GovRenewalsHomeAlert } from './components/GovRenewalsView';
import { GeneralSettingsView } from './components/GeneralSettingsView';
import { BackupRestoreView, BackupHomeAlert } from './components/BackupRestoreView';
import { PropertyManagementView, PublicBundleView } from './components/PropertyManagementView';
import { AccountingView } from './components/AccountingView';

type ViewKey = 'dashboard' | 'properties' | 'property_form' | 'clients' | 'client_requests' | 'matching' | 'sources' | 'property_management' | 'external_search' | 'users_permissions' | 'audit_logs' | 'appointments' | 'gov_renewals' | 'accounting' | 'general_settings' | 'backup_restore' | 'deals' | 'brokers' | 'reports' | 'settings';

export function App() {
  const offerToken = new URLSearchParams(window.location.search).get('offer');
  if (offerToken) {
    return <PublicOfferView token={offerToken} />;
  }
  const bundleToken = new URLSearchParams(window.location.search).get('bundle');
  if (bundleToken) {
    return <PublicBundleView token={bundleToken} />;
  }

  const [user, setUser] = useState<any>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [view, setView] = useState<ViewKey>('dashboard');
  const [editingPropertyId, setEditingPropertyId] = useState<number | null>(null);
  const [companySettings, setCompanySettings] = useState<Record<string, string>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [accountingDealProperty, setAccountingDealProperty] = useState<any | null>(null);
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
    apiFetch('/api/general-settings/public')
      .then((res) => {
        const map: Record<string, string> = { ...(res.settings || {}) };
        if (res.default_print_config) {
          map.__default_print_config = JSON.stringify(res.default_print_config);
        }
        setCompanySettings(map);
        if (map.company_name) {
          document.title = `${map.company_name} | نظام إدارة العقارات`;
        }
      })
      .catch(() => {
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
      });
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

  if (user.must_change_password) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#142840] p-4" dir="rtl">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const pwd = String(fd.get('new_password') || '');
            if (pwd.length < 6) { window.alert('كلمة المرور يجب ألا تقل عن 6 خانات'); return; }
            await apiFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ new_password: pwd }) });
            setUser({ ...user, must_change_password: false });
          }}
          className="bg-white rounded-2xl border-2 border-[#D4AD58] p-6 w-full max-w-md space-y-4 text-xs"
        >
          <h2 className="text-lg font-black text-[#142840]">تغيير كلمة المرور المؤقتة إلزامي</h2>
          <p className="text-slate-600 font-bold">يرجى إدخال كلمة مرور شخصية جديدة للمتابعة (6 خانات على الأقل).</p>
          <input name="new_password" type="password" required minLength={6} placeholder="كلمة المرور الجديدة" className="w-full px-3 py-2 rounded-xl border border-[#CDD5E0]" />
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ كلمة المرور والدخول</button>
        </form>
      </div>
    );
  }

  const navItems: { key: ViewKey; label: string; icon: React.ReactNode }[] = [
    { key: 'dashboard', label: 'الرئيسية', icon: <LayoutDashboard className="w-4 h-4" /> },
    { key: 'property_form', label: 'إدخال عقار جديد', icon: <PlusCircle className="w-4 h-4" /> },
    { key: 'client_requests', label: 'طلبات العملاء', icon: <ClipboardList className="w-4 h-4" /> },
    { key: 'matching', label: 'المطابقة والفرص العقارية', icon: <Sparkles className="w-4 h-4" /> },
    { key: 'sources', label: 'المصادر العقارية', icon: <Building2 className="w-4 h-4" /> },
    { key: 'property_management', label: 'إدارة العقارات', icon: <Building className="w-4 h-4" /> },
    { key: 'external_search', label: 'البحث العقاري الخارجي', icon: <Search className="w-4 h-4" /> },
    { key: 'reports', label: 'التقارير والإحصائيات', icon: <BarChart3 className="w-4 h-4" /> },
    { key: 'users_permissions', label: 'المستخدمون والصلاحيات', icon: <Shield className="w-4 h-4" /> },
    { key: 'audit_logs', label: 'سجل العمليات', icon: <History className="w-4 h-4" /> },
    { key: 'appointments', label: 'المواعيد والتذكيرات', icon: <CalendarClock className="w-4 h-4" /> },
    { key: 'gov_renewals', label: 'المعاملات الحكومية والتجديدات', icon: <FileCheck className="w-4 h-4" /> },
    { key: 'accounting', label: 'الحسابات', icon: <Wallet className="w-4 h-4" /> },
    { key: 'general_settings', label: 'الإعدادات العامة وإدارة القوائم', icon: <Settings className="w-4 h-4" /> },
    { key: 'backup_restore', label: 'النسخ الاحتياطي واستعادة البيانات', icon: <DatabaseBackup className="w-4 h-4" /> },
  ];

  const canSeeNavItem = (key: ViewKey) => {
    const isAdmin = user.role === 'admin' || user.is_primary_admin || user.job_role === 'super_admin';
    const isExternal = user.user_type === 'external' || Boolean(user.cooperating_office_id);
    const p = user.effective_permissions || {};
    if (key === 'dashboard') return true;
    if (key === 'property_form') return isAdmin || Boolean(p.add_property);
    if (key === 'client_requests') return isAdmin || Boolean(p.add_request || p.view_data);
    if (isExternal) return false;
    if (isAdmin) return true;
    switch (key) {
      case 'matching': return Boolean(p.matching_access);
      case 'sources': return Boolean(p.view_sources_phones || p.view_data);
      case 'property_management': return Boolean(p.pm_view || p.view_data);
      case 'external_search': return Boolean(p.search_properties);
      case 'reports': return Boolean(p.reports_view);
      case 'users_permissions': return Boolean(p.manage_users_permissions);
      case 'audit_logs': return Boolean(p.view_audit_logs);
      case 'appointments': return Boolean(p.appointments_view_own || p.appointments_view_team);
      case 'gov_renewals': return Boolean(p.gov_view_own || p.gov_view_all);
      case 'accounting':
        return Boolean(
          p.acc_view || p.acc_deals || p.acc_revenues || p.acc_expenses ||
          p.acc_vouchers || p.acc_accounts || p.acc_receivables || p.acc_payroll || p.acc_closing
        );
      case 'general_settings':
        return Boolean(
          p.manage_settings || p.settings_company || p.settings_lists || p.settings_fields ||
          p.settings_matching || p.settings_alerts || p.settings_templates || p.settings_print || p.settings_operations
        );
      case 'backup_restore':
        return Boolean(p.backup_view || p.backup_create || p.backup_restore || p.backup_export_excel || p.backup_auto_config);
      default: return true;
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F3F4F6] text-[#142840]">
      {/* Sidebar (Desktop) */}
      {!sidebarCollapsed && (
      <aside className="no-print hidden lg:flex w-64 bg-[#142840] text-white flex-col justify-between p-4 shrink-0 border-l border-[#D4AD58]/20">
        <div className="space-y-6">
          <div className="pb-4 border-b border-white/10">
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
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold bg-[#D4AD58]/20 hover:bg-[#D4AD58]/30 text-[#F3D78D] border border-[#D4AD58]/40 transition cursor-pointer mb-2"
            >
              <Bell className="w-4 h-4 text-[#D4AD58]" />
              أولويات اليوم
            </button>
            {navItems
              .filter((item) => canSeeNavItem(item.key))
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
                        ? 'bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] shadow-md'
                        : 'text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className={active ? 'text-[#142840]' : 'text-[#D4AD58]'}>{item.icon}</span>
                    {item.label}
                  </button>
                );
              })}
          </nav>
        </div>

        <div className="pt-4 border-t border-white/10 space-y-3">
          {(companySettings.company_email || companySettings.company_instagram || companySettings.company_twitter || companySettings.company_tiktok) && (
            <div className="bg-white/5 rounded-xl p-2.5 text-[10px] text-slate-200 space-y-0.5" dir="ltr">
              {companySettings.company_email && <div>✉ {companySettings.company_email}</div>}
              {companySettings.company_instagram && <div>IG: @{companySettings.company_instagram}</div>}
              {companySettings.company_twitter && <div>X: @{companySettings.company_twitter}</div>}
              {companySettings.company_tiktok && <div>TikTok: @{companySettings.company_tiktok}</div>}
            </div>
          )}
          <div className="bg-white/10 rounded-xl p-3 space-y-2">
            <div>
              <div className="text-xs font-extrabold text-white">{user.full_name}</div>
              <div className="text-[11px] text-[#F3D78D] mt-0.5">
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
                      ? 'bg-[#F3D78D] text-[#142840] border-[#F3D78D]'
                      : 'bg-[#142840] hover:bg-white/15 text-slate-200 border-white/20'
                  }`}
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-white/10 hover:bg-[#DC2626] text-white text-xs font-bold transition cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-[#D4AD58]" />
            تسجيل الخروج
          </button>
        </div>
      </aside>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="no-print lg:hidden bg-[#142840] text-white p-3.5 flex items-center justify-between">
          <BrandLogo
            size="sm"
            light
            companyName={companySettings.company_name}
            companyActivity={companySettings.company_activity}
            companyLogo={companySettings.company_logo}
          />
          <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="p-2 rounded-lg bg-white/10 text-[#D4AD58]">
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="no-print lg:hidden bg-[#142840] text-white p-3 space-y-1.5 border-t border-white/10">
            {navItems
              .filter((item) => canSeeNavItem(item.key))
              .map((item) => (
                <button
                  key={item.key}
                  onClick={() => {
                    if (item.key === 'property_form') openNewProperty();
                    else { setView(item.key); setMobileMenuOpen(false); }
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold hover:bg-white/10"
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
          {view === 'dashboard' && !user.cooperating_office_id && user?.user_type !== 'external' && (
            <>
              <NewMatchesAlert onOpen={() => setView('matching')} />
              <GovRenewalsHomeAlert onOpen={() => setView('gov_renewals')} />
              <BackupHomeAlert onOpen={() => setView('backup_restore')} />
            </>
          )}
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
              key={editingPropertyId || 'new'}
              propertyId={editingPropertyId}
              user={user}
              companySettings={companySettings}
              onSaved={() => setView('properties')}
              onViewProperty={openEditProperty}
              onNewProperty={openNewProperty}
              onCancel={() => setView('properties')}
            />
          )}
          {view === 'clients' && (
            <ClientsAndMatchingView onOpenProperty={openEditProperty} />
          )}
          {view === 'client_requests' && (
            <ClientRequestsView user={user} companySettings={companySettings} onOpenProperty={openEditProperty} />
          )}
          {view === 'matching' && <MatchingView onOpenProperty={openEditProperty} />}
          {view === 'deals' && <OfficesAndDealsView user={user} />}
          {view === 'brokers' && <BrokersDirectoryView user={user} />}
          {view === 'sources' && <RealEstateSourcesView />}
          {view === 'property_management' && (
            <PropertyManagementView
              user={user}
              companySettings={companySettings}
              onEditProperty={openEditProperty}
              onNewProperty={openNewProperty}
              onOpenRequestSection={() => setView('client_requests')}
              onOpenMatching={() => setView('matching')}
              sidebarCollapsed={sidebarCollapsed}
              onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
              onRegisterDeal={(prop) => { setAccountingDealProperty(prop); setView('accounting'); }}
            />
          )}
          {view === 'external_search' && <ExternalSearchView onOpenProperty={openEditProperty} />}
          {view === 'users_permissions' && <UsersPermissionsView user={user} />}
          {view === 'audit_logs' && <AuditLogsView companySettings={companySettings} />}
          {view === 'appointments' && <AppointmentsView user={user} />}
          {view === 'gov_renewals' && <GovRenewalsView companySettings={companySettings} />}
          {view === 'accounting' && (
            <AccountingView
              user={user}
              companySettings={companySettings}
              initialDealProperty={accountingDealProperty}
              onClearInitialDeal={() => setAccountingDealProperty(null)}
            />
          )}
          {view === 'general_settings' && <GeneralSettingsView user={user} onSettingsUpdated={loadSettings} />}
          {view === 'backup_restore' && <BackupRestoreView user={user} />}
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
