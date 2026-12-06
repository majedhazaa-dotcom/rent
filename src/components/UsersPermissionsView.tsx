import React, { useEffect, useState } from 'react';
import {
  Shield, Users, Building, Plus, KeyRound, Power, CheckSquare, Square, Copy, MessageCircle, Lock, X, CheckCircle2, AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '../api/client';

type UsersTab = 'internal' | 'external';

export const UsersPermissionsView: React.FC<{ user: any }> = ({ user }) => {
  const [tab, setTab] = useState<UsersTab>('internal');
  const [meta, setMeta] = useState<any>({ permission_definitions: [], roles: [], internal_users: [], external_users: [], sources: { staff: [], offices: [], brokers: [] } });
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [roleDraftPerms, setRoleDraftPerms] = useState<Record<string, boolean>>({});
  const [roleDraftScope, setRoleDraftScope] = useState<'own' | 'office'>('own');
  const [newRoleName, setNewRoleName] = useState('');

  // Create user modal
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState<any>({
    user_type: 'internal',
    source_kind: 'our_staff',
    source_id: '',
    source_person_name: '',
    full_name: '',
    phone: '',
    username: '',
    temp_password: '',
    internal_role_id: '',
    data_scope: 'inherit',
    external_permissions_json: { add_property: true, add_request: false },
  });
  const [createdCredentials, setCreatedCredentials] = useState<{ username: string; temp_password: string; phone: string } | null>(null);

  // Edit user modal (custom permissions override or external perms)
  const [editingUser, setEditingUser] = useState<any>(null);
  const [twoFaSecret, setTwoFaSecret] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    setError('');
    try {
      const res = await apiFetch('/api/users-permissions/meta');
      setMeta(res);
      if (!selectedRoleId && res.roles?.length) {
        const first = res.roles[0];
        setSelectedRoleId(first.id);
        setRoleDraftPerms({ ...(first.permissions_json || {}) });
        setRoleDraftScope(first.data_scope === 'office' ? 'office' : 'own');
      } else if (selectedRoleId) {
        const curr = (res.roles || []).find((r: any) => r.id === selectedRoleId);
        if (curr) {
          setRoleDraftPerms({ ...(curr.permissions_json || {}) });
          setRoleDraftScope(curr.data_scope === 'office' ? 'office' : 'own');
        }
      }
    } catch (e: any) {
      setError(e.message || 'تعذر تحميل بيانات المستخدمين والصلاحيات');
    }
  };

  useEffect(() => { load(); }, []);

  const selectRole = (r: any) => {
    setSelectedRoleId(r.id);
    setRoleDraftPerms({ ...(r.permissions_json || {}) });
    setRoleDraftScope(r.data_scope === 'office' ? 'office' : 'own');
  };

  const saveRolePermissions = async () => {
    if (!selectedRoleId) return;
    try {
      await apiFetch(`/api/users-permissions/roles/${selectedRoleId}`, {
        method: 'PUT',
        body: JSON.stringify({ permissions_json: roleDraftPerms, data_scope: roleDraftScope }),
      });
      setNotice('تم حفظ صلاحيات المسمى الوظيفي بنجاح');
      load();
    } catch (e: any) { setError(e.message); }
  };

  const addRole = async () => {
    if (!newRoleName.trim()) return;
    try {
      await apiFetch('/api/users-permissions/roles', { method: 'POST', body: JSON.stringify({ name: newRoleName.trim(), permissions_json: {}, data_scope: 'own' }) });
      setNewRoleName('');
      setNotice('تمت إضافة المسمى الوظيفي');
      load();
    } catch (e: any) { setError(e.message); }
  };

  const copyFromRole = (sourceRoleId: number) => {
    const src = (meta.roles || []).find((r: any) => r.id === sourceRoleId);
    if (!src) return;
    setRoleDraftPerms({ ...(src.permissions_json || {}) });
    setRoleDraftScope(src.data_scope === 'office' ? 'office' : 'own');
  };

  const toggleAllPerms = (val: boolean) => {
    const next: Record<string, boolean> = {};
    for (const d of meta.permission_definitions || []) next[d.key] = val;
    setRoleDraftPerms(next);
  };

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const roleObj = (meta.roles || []).find((r: any) => r.id === Number(createForm.internal_role_id));
      const res = await apiFetch('/api/users-permissions/users', {
        method: 'POST',
        body: JSON.stringify({
          ...createForm,
          user_type: tab,
          internal_role_name: roleObj?.name || '',
        }),
      });
      setCreatedCredentials({ username: res.user.username, temp_password: res.temp_password, phone: createForm.phone });
      setShowCreate(false);
      setNotice(res.message);
      load();
    } catch (e: any) { setError(e.message); }
  };

  const saveUserEdit = async () => {
    if (!editingUser) return;
    try {
      await apiFetch(`/api/users-permissions/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          internal_role_id: editingUser.internal_role_id,
          custom_permissions_json: editingUser.use_custom ? editingUser.custom_permissions_json : null,
          data_scope: editingUser.data_scope,
          external_permissions_json: editingUser.external_permissions_json,
        }),
      });
      setEditingUser(null);
      setNotice('تم تحديث صلاحيات المستخدم بنجاح');
      load();
    } catch (e: any) { setError(e.message); }
  };

  const toggleUserActive = async (u: any) => {
    try {
      await apiFetch(`/api/users-permissions/users/${u.id}`, { method: 'PUT', body: JSON.stringify({ is_active: !u.is_active }) });
      load();
    } catch (e: any) { setError(e.message); }
  };

  const resetPassword = async (u: any) => {
    try {
      const res = await apiFetch(`/api/users-permissions/users/${u.id}/reset-password`, { method: 'POST', body: JSON.stringify({}) });
      setCreatedCredentials({ username: u.username, temp_password: res.temp_password, phone: u.phone || '' });
      setNotice(res.message);
    } catch (e: any) { setError(e.message); }
  };

  const selectedRole = (meta.roles || []).find((r: any) => r.id === selectedRoleId);

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><Shield className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">المستخدمون والصلاحيات</h1>
            <p className="text-xs text-slate-500 font-bold">فصل كامل بين المستخدمين الداخليين والخارجيين · ربط بالمصادر العقارية · صلاحيات تفصيلية على مستوى الخادم</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(user?.role === 'admin' || user?.is_primary_admin) && (
            <button type="button" onClick={async () => {
              try {
                const res = await apiFetch('/api/auth/2fa/setup', { method: 'POST' });
                setTwoFaSecret(res.secret);
                setNotice(res.message);
              } catch (e: any) { setError(e.message); }
            }} className="px-3 py-2 rounded-xl border border-[#CDD5E0] bg-white font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Lock className="w-4 h-4 text-[#D4AD58]" /> تفعيل التحقق بخطوتين للمدير العام
            </button>
          )}
          <button type="button" onClick={() => {
            setCreateForm({
              user_type: tab,
              source_kind: tab === 'internal' ? 'our_staff' : 'cooperating_office',
              source_id: '', source_person_name: '', full_name: '', phone: '', username: '', temp_password: '',
              internal_role_id: meta.roles?.[4]?.id || '', data_scope: 'inherit',
              external_permissions_json: { add_property: true, add_request: false },
            });
            setShowCreate(true);
          }} className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black inline-flex items-center gap-1.5 cursor-pointer">
            <Plus className="w-4 h-4" /> إنشاء حساب دخول ({tab === 'internal' ? 'داخلي' : 'خارجي'})
          </button>
        </div>
      </div>

      {/* Tabs: Internal vs External */}
      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('internal')}
          className={`px-4 py-2.5 rounded-xl font-black inline-flex items-center gap-2 border cursor-pointer ${tab === 'internal' ? 'bg-[#142840] text-[#F3D78D] border-[#142840]' : 'bg-white text-[#142840] border-[#CDD5E0]'}`}>
          <Users className="w-4 h-4" /> المستخدمون الداخليون (موظفو الشركة: {meta.internal_users?.length || 0})
        </button>
        <button type="button" onClick={() => setTab('external')}
          className={`px-4 py-2.5 rounded-xl font-black inline-flex items-center gap-2 border cursor-pointer ${tab === 'external' ? 'bg-[#142840] text-[#F3D78D] border-[#142840]' : 'bg-white text-[#142840] border-[#CDD5E0]'}`}>
          <Building className="w-4 h-4" /> المستخدمون الخارجيون (المكاتب والوسطاء: {meta.external_users?.length || 0})
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{error}</span><button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</span><button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}

      {twoFaSecret && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 font-bold">
          مفتاح التحقق بخطوتين (TOTP) لحساب المدير العام: <span className="font-mono px-2 py-0.5 bg-white rounded border" dir="ltr">{twoFaSecret}</span>
        </div>
      )}

      {createdCredentials && (
        <div className="p-4 rounded-2xl bg-[#FFFDF7] border-2 border-[#D4AD58] space-y-2">
          <div className="font-black text-sm text-[#142840]">بيانات الدخول الصادرة (تُسلم كلمة المرور بطريقة آمنة ومنفصلة عن رابط الواتساب)</div>
          <div className="flex flex-wrap gap-4 font-bold">
            <span>اسم المستخدم: <code className="px-2 py-0.5 bg-slate-100 rounded" dir="ltr">{createdCredentials.username}</code></span>
            <span>كلمة المرور المؤقتة: <code className="px-2 py-0.5 bg-amber-100 rounded" dir="ltr">{createdCredentials.temp_password}</code></span>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/${createdCredentials.phone ? `965${createdCredentials.phone}` : ''}?text=${encodeURIComponent(`مرحباً، تم تفعيل حسابك في برنامج فيلا لأعمال السمسرة.\nرابط الدخول: ${window.location.origin}\nاسم المستخدم: ${createdCredentials.username}\n(سيتم تسليم كلمة المرور المؤقتة بشكل منفصل)`)}`}
              target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1">
              <MessageCircle className="w-3.5 h-3.5" /> إرسال رابط الدخول واسم المستخدم عبر واتساب
            </a>
            <button type="button" onClick={() => setCreatedCredentials(null)} className="px-3 py-1.5 rounded-lg border bg-white font-bold cursor-pointer">إغلاق</button>
          </div>
        </div>
      )}

      {/* TAB 1: INTERNAL USERS & ROLE PERMISSIONS MATRIX */}
      {tab === 'internal' && (
        <div className="space-y-4">
          {/* Job Roles + Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-3">
              <div className="font-black text-sm text-[#142840]">المسميات الوظيفية الداخلية</div>
              <div className="flex gap-1.5">
                <input value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="إضافة مسمى وظيفي جديد..." className="flex-1 px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]" />
                <button type="button" onClick={addRole} className="px-3 py-1.5 rounded-xl bg-[#142840] text-white font-bold cursor-pointer">إضافة</button>
              </div>
              <div className="space-y-1.5">
                {(meta.roles || []).map((r: any) => (
                  <div key={r.id} onClick={() => selectRole(r)}
                    className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer ${selectedRoleId === r.id ? 'bg-[#142840] text-[#F3D78D] border-[#142840]' : 'bg-slate-50 border-slate-200 hover:border-[#D4AD58]'}`}>
                    <span className="font-black">{r.name}</span>
                    <span className="text-[10px] opacity-80">{r.data_scope === 'office' ? 'جميع بيانات المكتب' : 'بياناته فقط'}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-black text-sm text-[#142840]">جدول الصلاحيات التفصيلية — {selectedRole?.name || ''}</div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => toggleAllPerms(true)} className="px-2.5 py-1 rounded-lg bg-slate-100 font-bold inline-flex items-center gap-1 cursor-pointer"><CheckSquare className="w-3.5 h-3.5" /> تحديد الكل</button>
                  <button type="button" onClick={() => toggleAllPerms(false)} className="px-2.5 py-1 rounded-lg bg-slate-100 font-bold inline-flex items-center gap-1 cursor-pointer"><Square className="w-3.5 h-3.5" /> إلغاء الكل</button>
                  <select onChange={(e) => { if (e.target.value) copyFromRole(Number(e.target.value)); e.target.value = ''; }} className="px-2 py-1 rounded-lg border bg-white font-bold">
                    <option value="">نسخ من مسمى...</option>
                    {(meta.roles || []).filter((r: any) => r.id !== selectedRoleId).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-3 bg-slate-50 p-2.5 rounded-xl border">
                <span className="font-bold">نطاق الاطلاع على البيانات:</span>
                <label className="inline-flex items-center gap-1 font-bold cursor-pointer"><input type="radio" checked={roleDraftScope === 'own'} onChange={() => setRoleDraftScope('own')} /> بياناته فقط</label>
                <label className="inline-flex items-center gap-1 font-bold cursor-pointer"><input type="radio" checked={roleDraftScope === 'office'} onChange={() => setRoleDraftScope('office')} /> جميع بيانات المكتب</label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {(meta.permission_definitions || []).map((d: any) => (
                  <label key={d.key} className="flex items-center gap-2 p-2 rounded-xl border border-slate-200 bg-slate-50 hover:border-[#D4AD58] font-bold cursor-pointer">
                    <input type="checkbox" checked={Boolean(roleDraftPerms[d.key])} onChange={(e) => setRoleDraftPerms({ ...roleDraftPerms, [d.key]: e.target.checked })} />
                    <span>{d.label}</span>
                  </label>
                ))}
              </div>

              <div className="flex justify-end">
                <button type="button" onClick={saveRolePermissions} className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black cursor-pointer">
                  حفظ صلاحيات المسمى الوظيفي
                </button>
              </div>
            </div>
          </div>

          {/* Internal Users List */}
          <div className="bg-white rounded-2xl border border-[#CDD5E0] overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#142840] text-[#F3D78D]">
                  <th className="p-3">الموظف</th>
                  <th className="p-3">اسم المستخدم</th>
                  <th className="p-3">المسمى الوظيفي</th>
                  <th className="p-3">نطاق البيانات</th>
                  <th className="p-3">آخر دخول</th>
                  <th className="p-3">الحالة</th>
                  <th className="p-3">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {(meta.internal_users || []).map((u: any) => (
                  <tr key={u.id} className="border-t border-slate-100">
                    <td className="p-3 font-black text-[#142840]">{u.full_name} {u.is_primary_admin && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px]">أساسي محمي</span>}</td>
                    <td className="p-3 font-mono" dir="ltr">{u.username}</td>
                    <td className="p-3 font-bold">{u.internal_role_name || '—'} {u.custom_permissions_json && <span className="text-[10px] text-sky-700">(صلاحيات مخصصة)</span>}</td>
                    <td className="p-3">{u.effective_data_scope === 'office' ? 'جميع بيانات المكتب' : 'بياناته فقط'}</td>
                    <td className="p-3 text-slate-500">{u.last_login_at ? String(u.last_login_at).slice(0, 16).replace('T', ' ') : 'لم يسجل بعد'}</td>
                    <td className="p-3"><span className={`px-2 py-0.5 rounded font-bold ${u.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{u.is_active ? 'نشط' : 'معطّل'}</span></td>
                    <td className="p-3 flex flex-wrap gap-1.5">
                      {!u.is_primary_admin && (
                        <>
                          <button type="button" onClick={() => setEditingUser({ ...u, use_custom: Boolean(u.custom_permissions_json), custom_permissions_json: u.custom_permissions_json || { ...u.effective_permissions } })} className="px-2.5 py-1 rounded-lg border font-bold cursor-pointer">تخصيص</button>
                          <button type="button" onClick={() => toggleUserActive(u)} className="px-2.5 py-1 rounded-lg border font-bold inline-flex items-center gap-1 cursor-pointer"><Power className="w-3 h-3" /> {u.is_active ? 'تعطيل' : 'تفعيل'}</button>
                        </>
                      )}
                      <button type="button" onClick={() => resetPassword(u)} className="px-2.5 py-1 rounded-lg border font-bold inline-flex items-center gap-1 cursor-pointer"><KeyRound className="w-3 h-3" /> إعادة كلمة المرور</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: EXTERNAL USERS (ISOLATED) */}
      {tab === 'external' && (
        <div className="bg-white rounded-2xl border border-[#CDD5E0] overflow-x-auto">
          <div className="p-3 bg-amber-50 border-b border-amber-200 text-amber-900 font-bold">
            حسابات المستخدمين الخارجيين معزولة تماماً: تقتصر على «إضافة عقار» و«إضافة طلب عقاري» فقط، وتدخل جميع مدخلاتها بحالة «بانتظار المراجعة والاعتماد».
          </div>
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-[#142840] text-[#F3D78D]">
                <th className="p-3">المصدر / الشخص</th>
                <th className="p-3">اسم المستخدم</th>
                <th className="p-3">إضافة عقار</th>
                <th className="p-3">إضافة طلب عقاري</th>
                <th className="p-3">آخر دخول</th>
                <th className="p-3">الحالة</th>
                <th className="p-3">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {(meta.external_users || []).length === 0 ? (
                <tr><td colSpan={7} className="p-6 text-center text-slate-500 font-bold">لا توجد حسابات خارجية مفعّلة حالياً.</td></tr>
              ) : (meta.external_users || []).map((u: any) => (
                <tr key={u.id} className="border-t border-slate-100">
                  <td className="p-3 font-black text-[#142840]">{u.full_name}</td>
                  <td className="p-3 font-mono" dir="ltr">{u.username}</td>
                  <td className="p-3">
                    <input type="checkbox" checked={Boolean(u.external_permissions_json?.add_property)} onChange={async (e) => {
                      await apiFetch(`/api/users-permissions/users/${u.id}`, { method: 'PUT', body: JSON.stringify({ external_permissions_json: { ...u.external_permissions_json, add_property: e.target.checked } }) });
                      load();
                    }} />
                  </td>
                  <td className="p-3">
                    <input type="checkbox" checked={Boolean(u.external_permissions_json?.add_request)} onChange={async (e) => {
                      await apiFetch(`/api/users-permissions/users/${u.id}`, { method: 'PUT', body: JSON.stringify({ external_permissions_json: { ...u.external_permissions_json, add_request: e.target.checked } }) });
                      load();
                    }} />
                  </td>
                  <td className="p-3 text-slate-500">{u.last_login_at ? String(u.last_login_at).slice(0, 16).replace('T', ' ') : 'لم يسجل بعد'}</td>
                  <td className="p-3"><span className={`px-2 py-0.5 rounded font-bold ${u.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{u.is_active ? 'نشط' : 'معطّل'}</span></td>
                  <td className="p-3 flex gap-1.5">
                    <button type="button" onClick={() => toggleUserActive(u)} className="px-2.5 py-1 rounded-lg border font-bold cursor-pointer">{u.is_active ? 'تعطيل' : 'تفعيل'}</button>
                    <button type="button" onClick={() => resetPassword(u)} className="px-2.5 py-1 rounded-lg border font-bold cursor-pointer">إعادة كلمة المرور</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create User Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form onSubmit={createUser} className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-lg p-5 space-y-3">
            <div className="flex justify-between items-center font-black text-base text-[#142840]">
              <span>إنشاء حساب دخول ({tab === 'internal' ? 'مستخدم داخلي' : 'مستخدم خارجي'})</span>
              <button type="button" onClick={() => setShowCreate(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            {tab === 'internal' ? (
              <div>
                <label className="font-bold block mb-1">اختيار الموظف من قائمة موظفينا *</label>
                <select required value={createForm.source_id} onChange={(e) => {
                  const s = (meta.sources?.staff || []).find((x: any) => x.id === Number(e.target.value));
                  setCreateForm({ ...createForm, source_kind: 'our_staff', source_id: e.target.value, full_name: s?.full_name || '', phone: s?.phone || '', source_person_name: s?.full_name || '' });
                }} className="w-full px-3 py-2 rounded-xl border border-[#CDD5E0]">
                  <option value="">اختر الموظف...</option>
                  {(meta.sources?.staff || []).map((s: any) => <option key={s.id} value={s.id}>{s.full_name} ({s.phone})</option>)}
                </select>
              </div>
            ) : (
              <div className="space-y-2">
                <label className="font-bold block">نوع المصدر الخارجي *</label>
                <select value={createForm.source_kind} onChange={(e) => setCreateForm({ ...createForm, source_kind: e.target.value, source_id: '', full_name: '', phone: '' })} className="w-full px-3 py-2 rounded-xl border border-[#CDD5E0]">
                  <option value="cooperating_office">مكتب عقاري متعاون</option>
                  <option value="external_broker">وسيط / مسوق خارجي</option>
                </select>
                {createForm.source_kind === 'cooperating_office' ? (
                  <select required value={createForm.source_id} onChange={(e) => {
                    const o = (meta.sources?.offices || []).find((x: any) => x.id === Number(e.target.value));
                    const p = o?.staff_members?.[0];
                    setCreateForm({ ...createForm, source_id: e.target.value, full_name: `${o?.office_name || ''}${p ? ` - ${p.name}` : ''}`, phone: p?.phone || '', source_person_name: p?.name || o?.office_name || '' });
                  }} className="w-full px-3 py-2 rounded-xl border border-[#CDD5E0]">
                    <option value="">اختر المكتب المتعاون...</option>
                    {(meta.sources?.offices || []).map((o: any) => <option key={o.id} value={o.id}>{o.office_name}</option>)}
                  </select>
                ) : (
                  <select required value={createForm.source_id} onChange={(e) => {
                    const b = (meta.sources?.brokers || []).find((x: any) => x.id === Number(e.target.value));
                    setCreateForm({ ...createForm, source_id: e.target.value, full_name: b?.full_name || '', phone: b?.phone || '', source_person_name: b?.full_name || '' });
                  }} className="w-full px-3 py-2 rounded-xl border border-[#CDD5E0]">
                    <option value="">اختر الوسيط الخارجي...</option>
                    {(meta.sources?.brokers || []).map((b: any) => <option key={b.id} value={b.id}>{b.full_name} ({b.phone})</option>)}
                  </select>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <input value={createForm.username} onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })} placeholder="اسم المستخدم (تلقائي إن تُرك فارغاً)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
              <input value={createForm.temp_password} onChange={(e) => setCreateForm({ ...createForm, temp_password: e.target.value })} placeholder="كلمة مرور مؤقتة (تلقائية إن تُركت فارغة)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
            </div>

            {tab === 'internal' ? (
              <div className="grid grid-cols-2 gap-2">
                <select value={createForm.internal_role_id} onChange={(e) => setCreateForm({ ...createForm, internal_role_id: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                  {(meta.roles || []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
                <select value={createForm.data_scope} onChange={(e) => setCreateForm({ ...createForm, data_scope: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                  <option value="inherit">نطاق البيانات: حسب المسمى الوظيفي</option>
                  <option value="own">بياناته فقط</option>
                  <option value="office">جميع بيانات المكتب</option>
                </select>
              </div>
            ) : (
              <div className="flex gap-4 p-2.5 rounded-xl bg-slate-50 border font-bold">
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={createForm.external_permissions_json.add_property} onChange={(e) => setCreateForm({ ...createForm, external_permissions_json: { ...createForm.external_permissions_json, add_property: e.target.checked } })} /> إضافة عقار</label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={createForm.external_permissions_json.add_request} onChange={(e) => setCreateForm({ ...createForm, external_permissions_json: { ...createForm.external_permissions_json, add_request: e.target.checked } })} /> إضافة طلب عقاري</label>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-2 rounded-xl border cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">إنشاء الحساب</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Internal User Custom Permissions */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-3xl max-h-[88vh] overflow-y-auto p-5 space-y-3">
            <div className="flex justify-between items-center font-black text-base text-[#142840]">
              <span>تخصيص صلاحيات: {editingUser.full_name}</span>
              <button type="button" onClick={() => setEditingUser(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={editingUser.internal_role_id || ''} onChange={(e) => setEditingUser({ ...editingUser, internal_role_id: e.target.value ? Number(e.target.value) : null })} className="px-3 py-2 rounded-xl border">
                {(meta.roles || []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <select value={editingUser.data_scope || 'inherit'} onChange={(e) => setEditingUser({ ...editingUser, data_scope: e.target.value })} className="px-3 py-2 rounded-xl border">
                <option value="inherit">نطاق البيانات: حسب المسمى</option>
                <option value="own">بياناته فقط</option>
                <option value="office">جميع بيانات المكتب</option>
              </select>
            </div>
            <label className="inline-flex items-center gap-2 font-black text-[#142840] cursor-pointer">
              <input type="checkbox" checked={editingUser.use_custom} onChange={(e) => setEditingUser({ ...editingUser, use_custom: e.target.checked })} />
              تخصيص صلاحيات مستقلة لهذا المستخدم عن مسماه الوظيفي
            </label>
            {editingUser.use_custom && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {(meta.permission_definitions || []).map((d: any) => (
                  <label key={d.key} className="flex items-center gap-2 p-2 rounded-xl border bg-slate-50 font-bold cursor-pointer">
                    <input type="checkbox" checked={Boolean(editingUser.custom_permissions_json?.[d.key])} onChange={(e) => setEditingUser({
                      ...editingUser,
                      custom_permissions_json: { ...(editingUser.custom_permissions_json || {}), [d.key]: e.target.checked },
                    })} />
                    <span>{d.label}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingUser(null)} className="px-3 py-2 rounded-xl border cursor-pointer">إلغاء</button>
              <button type="button" onClick={saveUserEdit} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
