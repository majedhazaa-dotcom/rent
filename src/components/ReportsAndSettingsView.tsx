import React, { useEffect, useState } from 'react';
import { BarChart3, Settings, UserPlus, Shield, Save, Upload, RotateCcw } from 'lucide-react';
import { apiFetch } from '../api/client';
import { PROPERTY_TYPE_MAP } from '../../shared/constants.js';

export const ReportsAndSettingsView: React.FC<{
  user: any;
  mode: 'reports' | 'settings';
  companySettings?: Record<string, string>;
  onSettingsUpdated: () => void;
}> = ({ user, mode, companySettings = {}, onSettingsUpdated }) => {
  const [analytics, setAnalytics] = useState<any>(null);
  const [settings, setSettings] = useState<any[]>([]);
  const [sequences, setSequences] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [locationsList, setLocationsList] = useState<any[]>([]);
  const [propTypesList, setPropTypesList] = useState<any[]>([]);
  const [newLocGov, setNewLocGov] = useState('حولي');
  const [newLocArea, setNewLocArea] = useState('');
  const [newLocCode, setNewLocCode] = useState('');
  const [newPtName, setNewPtName] = useState('');
  const [newPtCode, setNewPtCode] = useState('');
  const [newPtShort, setNewPtShort] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  // New user form (Admin only)
  const [uName, setUName] = useState('');
  const [uPass, setUPass] = useState('');
  const [uFull, setUFull] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uCanViewOwner, setUCanViewOwner] = useState(false);

  const loadData = () => {
    if (mode === 'reports') {
      apiFetch('/api/reports/analytics').then(setAnalytics);
    } else {
      apiFetch('/api/reports/settings').then((res) => {
        setSettings(res.settings || []);
        setSequences(res.sequences || []);
      });
      apiFetch('/api/auth/users').then(setUsersList);
      if (user?.role === 'admin') {
        apiFetch('/api/reports/audit-logs').then(setAuditLogs).catch(() => {});
        apiFetch('/api/reports/locations').then(setLocationsList).catch(() => {});
        apiFetch('/api/reports/property-types').then(setPropTypesList).catch(() => {});
      }
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  const handleSaveSettings = async () => {
    if (user?.role !== 'admin') return;
    const confirmed = window.confirm(
      'برجاء التأكد من التغيير:\nسيتم تحديث بيانات الشركة (الاسم، النشاط، العنوان، التليفونات) وإعدادات النظام في كامل البرنامج والكتب والمطبوعات.\nهل أنت متأكد من حفظ التغييرات؟'
    );
    if (!confirmed) return;

    await apiFetch('/api/reports/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    });
    setSavedMsg('تم حفظ إعدادات الشركة والنظام وتحديث جميع المطبوعات والكتب بنجاح');
    onSettingsUpdated();
    setTimeout(() => setSavedMsg(''), 3500);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const exists = settings.some((s) => s.key === 'company_logo');
      if (exists) {
        setSettings(settings.map((s) => (s.key === 'company_logo' ? { ...s, value: dataUrl } : s)));
      } else {
        setSettings([...settings, { key: 'company_logo', value: dataUrl, label: 'شعار الشركة (اللوغو)', category: 'general' }]);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetLogo = () => {
    setSettings(settings.map((s) => (s.key === 'company_logo' ? { ...s, value: '/villa-logo.png' } : s)));
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/auth/users', {
      method: 'POST',
      body: JSON.stringify({
        username: uName,
        password: uPass,
        full_name: uFull,
        phone: uPhone,
        role: 'employee',
        can_view_owner_details: uCanViewOwner,
      }),
    });
    setUName(''); setUPass(''); setUFull(''); setUPhone(''); setUCanViewOwner(false);
    loadData();
  };

  const toggleUserOwnerPerm = async (u: any) => {
    await apiFetch(`/api/auth/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ can_view_owner_details: !u.can_view_owner_details }),
    });
    loadData();
  };

  if (mode === 'reports') {
    if (!analytics) return <div className="p-10 text-center text-emerald-700">جاري تحميل التقارير...</div>;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-emerald-200 rounded-2xl p-4 shadow-sm">
          <div>
            <h1 className="text-xl font-extrabold text-emerald-950 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-emerald-700" />
              التقارير والتحليلات التفصيلية
            </h1>
            <p className="text-xs text-slate-500">
              {companySettings.company_name || 'فيلا لأعمال السمسرة'} — {companySettings.company_activity || ''}
            </p>
          </div>
          <div className="text-left text-xs text-slate-600">
            <div>{companySettings.company_address || ''}</div>
            <div dir="ltr" className="font-bold text-emerald-800">{companySettings.company_phone || ''}</div>
          </div>
        </div>

        {/* Commissions Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <StatBox label="إجمالي العمولات" value={`${Number(analytics.commissions.total_commission).toLocaleString('en-US')} د.ك`} />
          <StatBox label="العمولات المحصلة" value={`${Number(analytics.commissions.collected).toLocaleString('en-US')} د.ك`} />
          <StatBox label="العمولات المستحقة" value={`${Number(analytics.commissions.pending).toLocaleString('en-US')} د.ك`} />
          <StatBox label="صافي حصة المكتب" value={`${Number(analytics.commissions.office_share).toLocaleString('en-US')} د.ك`} />
          <StatBox label="حصص المكاتب المتعاونة" value={`${Number(analytics.commissions.cooperating_office_share).toLocaleString('en-US')} د.ك`} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* By Governorate */}
          <div className="bg-white border border-emerald-100 rounded-2xl p-5 shadow-sm">
            <h2 className="font-extrabold text-sm text-emerald-950 mb-3">توزيع العقارات حسب المحافظة</h2>
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-emerald-100 text-emerald-800">
                  <th className="py-2">المحافظة</th>
                  <th className="py-2">الإجمالي</th>
                  <th className="py-2">متاح</th>
                  <th className="py-2">محجوز</th>
                  <th className="py-2">مباع / مؤجر</th>
                </tr>
              </thead>
              <tbody>
                {analytics.by_governorate.map((g: any) => (
                  <tr key={g.governorate} className="border-b border-slate-100">
                    <td className="py-2 font-bold">{g.governorate}</td>
                    <td className="py-2">{g.total}</td>
                    <td className="py-2 text-emerald-700 font-bold">{g.available}</td>
                    <td className="py-2 text-blue-700">{g.reserved}</td>
                    <td className="py-2 text-slate-600">{g.closed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* By Property Type */}
          <div className="bg-white border border-emerald-100 rounded-2xl p-5 shadow-sm">
            <h2 className="font-extrabold text-sm text-emerald-950 mb-3">توزيع العقارات حسب النوع</h2>
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-emerald-100 text-emerald-800">
                  <th className="py-2">نوع العقار</th>
                  <th className="py-2">الرمز</th>
                  <th className="py-2">الإجمالي</th>
                  <th className="py-2">متاح</th>
                  <th className="py-2">مغلق</th>
                </tr>
              </thead>
              <tbody>
                {analytics.by_property_type.map((pt: any) => (
                  <tr key={pt.property_type} className="border-b border-slate-100">
                    <td className="py-2 font-bold">{PROPERTY_TYPE_MAP[pt.property_type]?.label || pt.property_type}</td>
                    <td className="py-2 font-mono text-emerald-700">{PROPERTY_TYPE_MAP[pt.property_type]?.code}</td>
                    <td className="py-2">{pt.total}</td>
                    <td className="py-2 text-emerald-700 font-bold">{pt.available}</td>
                    <td className="py-2 text-slate-600">{pt.closed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Employee Performance */}
        <div className="bg-white border border-emerald-100 rounded-2xl p-5 shadow-sm">
          <h2 className="font-extrabold text-sm text-emerald-950 mb-3">تقرير أداء الموظفين</h2>
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-emerald-100 text-emerald-800">
                <th className="py-2">الموظف</th>
                <th className="py-2">العقارات المدخلة</th>
                <th className="py-2">المتابعات المسجلة</th>
                <th className="py-2">الصفقات المنجزة</th>
                <th className="py-2">إجمالي عمولات الموظف</th>
              </tr>
            </thead>
            <tbody>
              {analytics.employee_performance.map((emp: any) => (
                <tr key={emp.id} className="border-b border-slate-100">
                  <td className="py-2 font-bold">{emp.full_name}</td>
                  <td className="py-2">{emp.properties_added}</td>
                  <td className="py-2">{emp.followups_count}</td>
                  <td className="py-2 font-bold text-emerald-700">{emp.deals_count}</td>
                  <td className="py-2 font-bold">{Number(emp.total_employee_commission).toLocaleString('en-US')} د.ك</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Settings & Permissions (Admin only)
  if (user?.role !== 'admin') {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center text-amber-900 font-bold text-sm">
        إعدادات النظام وإدارة الصلاحيات متاحة للمدير العام فقط.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-xl font-extrabold text-emerald-950 flex items-center gap-2">
            <Settings className="w-5 h-5 text-emerald-700" />
            إعدادات النظام وصلاحيات الموظفين
          </h1>
          <p className="text-xs text-slate-500">إدارة القواعد القابلة للتعديل (النسب، التنبيهات، التسلسل، والصلاحيات)</p>
        </div>
        <button
          onClick={handleSaveSettings}
          className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          حفظ الإعدادات
        </button>
      </div>

      {savedMsg && <div className="bg-emerald-100 text-emerald-900 px-4 py-2.5 rounded-xl text-xs font-bold">{savedMsg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-emerald-100 rounded-2xl p-5 space-y-3">
          <h2 className="font-extrabold text-sm text-emerald-950">بيانات الشركة والتواصل الاجتماعي والقواعد التشغيلية</h2>

          {/* Logo Uploader */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 rounded-xl bg-emerald-900/10 border border-emerald-200 p-1 flex items-center justify-center shrink-0">
                <img
                  src={
                    !settings.find((s) => s.key === 'company_logo')?.value ||
                    settings.find((s) => s.key === 'company_logo')?.value === '/villa-logo.jpg'
                      ? '/villa-logo.png'
                      : settings.find((s) => s.key === 'company_logo')?.value
                  }
                  alt="شعار الشركة"
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <div className="text-xs font-extrabold text-emerald-950">شعار الشركة (اللوغو)</div>
                <div className="text-[11px] text-slate-500">يظهر في الواجهة، الكتب، والمطبوعات</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label className="bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                تغيير اللوغو
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
              <button
                type="button"
                onClick={handleResetLogo}
                className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                title="استعادة الشعار الافتراضي"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {settings
            .filter((s) => s.key !== 'company_logo')
            .map((s) => (
              <div key={s.key}>
                <label className="block text-xs font-bold text-slate-600 mb-1">{s.label}</label>
                <input
                  type="text"
                  dir={s.category === 'social' ? 'ltr' : 'rtl'}
                  value={s.value}
                  onChange={(e) =>
                    setSettings(settings.map((item) => (item.key === s.key ? { ...item, value: e.target.value } : item)))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            ))}
        </div>

        <div className="bg-white border border-emerald-100 rounded-2xl p-5">
          <h2 className="font-extrabold text-sm text-emerald-950 mb-3">التسلسل الرقمي المستقل للرموز</h2>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {sequences.map((sq) => (
              <div key={sq.property_type} className="bg-emerald-50/70 p-2.5 rounded-xl flex justify-between items-center">
                <span className="font-bold text-emerald-950">{PROPERTY_TYPE_MAP[sq.property_type]?.label} ({sq.prefix})</span>
                <span className="font-mono font-bold text-emerald-800">آخر رقم: {sq.last_number}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Users & Permissions */}
      <div className="bg-white border border-emerald-100 rounded-2xl p-5 space-y-4">
        <h2 className="font-extrabold text-sm text-emerald-950 flex items-center gap-2">
          <Shield className="w-4 h-4 text-emerald-700" />
          إدارة الموظفين وصلاحية كشف بيانات الملاك
        </h2>

        <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 bg-emerald-50/60 p-3 rounded-xl">
          <input required minLength={2} placeholder="الاسم الكامل (حرفين على الأقل) *" value={uFull} onChange={(e) => setUFull(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white" />
          <input required placeholder="اسم المستخدم *" value={uName} onChange={(e) => setUName(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white" />
          <input required type="password" placeholder="كلمة المرور *" value={uPass} onChange={(e) => setUPass(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white" />
          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
            <input type="checkbox" checked={uCanViewOwner} onChange={(e) => setUCanViewOwner(e.target.checked)} />
            كشف بيانات الملاك
          </label>
          <button type="submit" className="bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer py-2">
            <UserPlus className="w-3.5 h-3.5" />
            إضافة موظف
          </button>
        </form>

        <div className="divide-y divide-slate-100 text-xs">
          {usersList.map((u) => (
            <div key={u.id} className="py-2.5 flex flex-wrap justify-between items-center gap-2">
              <div>
                <span className="font-bold text-emerald-950">{u.full_name}</span>
                <span className="text-slate-400 mr-2">(@{u.username})</span>
                <span className={`mr-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${u.role === 'admin' ? 'bg-emerald-800 text-white' : 'bg-slate-100 text-slate-700'}`}>
                  {u.role === 'admin' ? 'مدير عام' : 'موظف'}
                </span>
              </div>
              {u.role !== 'admin' && (
                <button
                  onClick={() => toggleUserOwnerPerm(u)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    u.can_view_owner_details ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {u.can_view_owner_details ? 'مصرح له بكشف بيانات الملاك' : 'محجوب عنه بيانات الملاك السرية'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Admin-only Locations & PropertyTypes Management */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-emerald-100 rounded-2xl p-5 space-y-3">
          <h2 className="font-extrabold text-sm text-emerald-950">إدارة المناطق ورموزها (للمدير فقط)</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/reports/locations', {
                method: 'POST',
                body: JSON.stringify({ governorate: newLocGov, area: newLocArea, area_code: newLocCode }),
              });
              setNewLocArea(''); setNewLocCode('');
              loadData();
            }}
            className="grid grid-cols-4 gap-2"
          >
            <input required placeholder="المحافظة" value={newLocGov} onChange={(e) => setNewLocGov(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-xs" />
            <input required placeholder="المنطقة" value={newLocArea} onChange={(e) => setNewLocArea(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-xs" />
            <input required placeholder="الرمز (SLM)" value={newLocCode} onChange={(e) => setNewLocCode(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-xs uppercase" />
            <button type="submit" className="bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer">+ إضافة</button>
          </form>
          <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
            {locationsList.map((l) => (
              <div key={l.id} className="py-1.5 flex justify-between items-center">
                <span><b>{l.governorate}</b> — {l.area} <code className="bg-emerald-50 text-emerald-800 px-1.5 rounded">{l.area_code}</code></span>
                <button
                  type="button"
                  onClick={async () => { await apiFetch(`/api/reports/locations/${l.id}`, { method: 'DELETE' }); loadData(); }}
                  className="text-red-500 text-[11px] font-bold cursor-pointer"
                >حذف</button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-emerald-100 rounded-2xl p-5 space-y-3">
          <h2 className="font-extrabold text-sm text-emerald-950">إدارة أنواع العقارات ورموزها (للمدير فقط)</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/reports/property-types', {
                method: 'POST',
                body: JSON.stringify({ name: newPtName, code: newPtCode, short_code: newPtShort }),
              });
              setNewPtName(''); setNewPtCode(''); setNewPtShort('');
              loadData();
            }}
            className="grid grid-cols-4 gap-2"
          >
            <input required placeholder="النوع" value={newPtName} onChange={(e) => setNewPtName(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-xs" />
            <input required placeholder="الرمز (V)" value={newPtCode} onChange={(e) => setNewPtCode(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-xs uppercase" />
            <input required placeholder="المختصر (RES)" value={newPtShort} onChange={(e) => setNewPtShort(e.target.value)} className="px-2.5 py-1.5 rounded-lg border text-xs uppercase" />
            <button type="submit" className="bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer">+ إضافة</button>
          </form>
          <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
            {propTypesList.map((pt) => (
              <div key={pt.id} className="py-1.5 flex justify-between items-center">
                <span><b>{pt.name}</b> ({pt.code}) <code className="bg-emerald-50 text-emerald-800 px-1.5 rounded">{pt.short_code}</code></span>
                <button
                  type="button"
                  onClick={async () => { await apiFetch(`/api/reports/property-types/${pt.id}`, { method: 'DELETE' }); loadData(); }}
                  className="text-red-500 text-[11px] font-bold cursor-pointer"
                >حذف</button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Audit Logs (Admin Only) */}
      <div className="bg-white border border-emerald-100 rounded-2xl p-5 space-y-3">
        <h2 className="font-extrabold text-sm text-emerald-950">سجل المراقبة والعمليات (Audit Logs)</h2>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-400">لا توجد أحداث مسجلة بعد.</p>
        ) : (
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2 flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-bold text-emerald-900">{log.user_name || 'النظام'}</span>
                  <span className="mx-1.5 text-slate-400">•</span>
                  <span className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">{log.action}</span>
                  {log.details && <span className="mr-2 text-slate-600">{log.details}</span>}
                </div>
                <span className="text-[11px] text-slate-400" dir="ltr">{log.created_at}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const StatBox: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-white border border-emerald-100 rounded-2xl p-4 shadow-sm">
    <div className="text-xs text-slate-500">{label}</div>
    <div className="text-lg font-extrabold text-emerald-900 mt-1">{value}</div>
  </div>
);
