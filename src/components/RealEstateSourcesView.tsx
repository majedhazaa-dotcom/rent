import React, { useEffect, useMemo, useState } from 'react';
import { Building, UserCheck, Briefcase, Layers, Plus, Search, Send, Edit3, Power, FolderOpen, PhoneCall, X, Users, Trash2 } from 'lucide-react';
import { apiFetch } from '../api/client';
import { sanitizePhoneInput } from '../../shared/validationRules';
import { UnifiedDispatchModal } from './UnifiedDispatchModal';
import { SectionReportButton } from './UnifiedReportsView';

type SourceTab = 'offices' | 'brokers' | 'staff' | 'groups';

export const RealEstateSourcesView: React.FC = () => {
  const [tab, setTab] = useState<SourceTab>('offices');
  const [meta, setMeta] = useState<any>({ groups: [], job_titles: [], offices: [], brokers: [], staff: [] });
  const [search, setSearch] = useState('');
  const [showDisabled, setShowDisabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Dispatch modal
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchInit, setDispatchInit] = useState<any>({});
  const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);

  // Profile modal
  const [profile, setProfile] = useState<any>(null);

  // Office form
  const [editingOfficeId, setEditingOfficeId] = useState<number | null>(null);
  const [officeForm, setOfficeForm] = useState<any>({ office_name: '', address: '', landline_phone: '', group_id: '', staff_members: [] });
  const [showOfficeForm, setShowOfficeForm] = useState(false);

  // Broker form
  const [editingBrokerId, setEditingBrokerId] = useState<number | null>(null);
  const [brokerForm, setBrokerForm] = useState<any>({ full_name: '', phone: '', group_id: '', notes: '' });
  const [showBrokerForm, setShowBrokerForm] = useState(false);

  // Staff form
  const [editingStaffId, setEditingStaffId] = useState<number | null>(null);
  const [staffForm, setStaffForm] = useState<any>({ full_name: '', job_title: 'موظف', phone: '', group_id: '' });
  const [showStaffForm, setShowStaffForm] = useState(false);

  // Group / job title inputs
  const [newGroupName, setNewGroupName] = useState('');
  const [newJobTitle, setNewJobTitle] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/sources/meta');
      setMeta(res);
    } catch (e: any) {
      setError(e.message || 'تعذر تحميل بيانات المصادر العقارية');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const groupMap = useMemo(() => new Map((meta.groups || []).map((g: any) => [Number(g.id), g.name])), [meta.groups]);

  const filterList = (arr: any[], fields: string[]) => arr.filter((item) => {
    if (!showDisabled && item.is_active === false) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return fields.some((f) => String(item[f] || '').toLowerCase().includes(q))
      || JSON.stringify(item.staff_members || []).toLowerCase().includes(q);
  });

  const officesList = filterList(meta.offices || [], ['office_name', 'address', 'landline_phone']);
  const brokersList = filterList(meta.brokers || [], ['full_name', 'phone']);
  const staffList = filterList(meta.staff || [], ['full_name', 'phone', 'job_title']);

  const openProfile = async (type: 'office' | 'broker' | 'staff', title: string, id: number) => {
    try {
      const res = await apiFetch(`/api/sources/profile/${type}/${id}`);
      setProfile({ title, ...res });
    } catch (e: any) {
      setError(e.message);
    }
  };

  const saveOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = { ...officeForm, group_id: officeForm.group_id ? Number(officeForm.group_id) : null };
      if (editingOfficeId) await apiFetch(`/api/sources/offices/${editingOfficeId}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await apiFetch('/api/sources/offices', { method: 'POST', body: JSON.stringify(payload) });
      setShowOfficeForm(false);
      setEditingOfficeId(null);
      setNotice('تم حفظ بيانات المكتب العقاري بنجاح');
      load();
    } catch (err: any) { setError(err.message); }
  };

  const saveBroker = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = { ...brokerForm, group_id: brokerForm.group_id ? Number(brokerForm.group_id) : null };
      if (editingBrokerId) await apiFetch(`/api/sources/brokers/${editingBrokerId}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await apiFetch('/api/sources/brokers', { method: 'POST', body: JSON.stringify(payload) });
      setShowBrokerForm(false);
      setEditingBrokerId(null);
      setNotice('تم حفظ بيانات الوسيط الخارجي بنجاح');
      load();
    } catch (err: any) { setError(err.message); }
  };

  const saveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = { ...staffForm, group_id: staffForm.group_id ? Number(staffForm.group_id) : null };
      if (editingStaffId) await apiFetch(`/api/sources/staff/${editingStaffId}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await apiFetch('/api/sources/staff', { method: 'POST', body: JSON.stringify(payload) });
      setShowStaffForm(false);
      setEditingStaffId(null);
      setNotice('تم حفظ بيانات موظف فيلا بنجاح');
      load();
    } catch (err: any) { setError(err.message); }
  };

  const toggleActive = async (kind: 'offices' | 'brokers' | 'staff' | 'groups', item: any) => {
    try {
      await apiFetch(`/api/sources/${kind}/${item.id}`, { method: 'PUT', body: JSON.stringify({ is_active: item.is_active === false || item.is_active === 0 }) });
      load();
    } catch (err: any) { setError(err.message); }
  };

  const deleteSource = async (kind: 'offices' | 'brokers' | 'staff', item: any, label: string) => {
    if (!window.confirm(`هل أنت متأكد من حذف «${label}»؟ (إذا كان مرتبطاً بعقارات سابقة سيتم تعطيله بدلاً من حذفه نهائياً)`)) return;
    try {
      const res = await apiFetch(`/api/sources/${kind}/${item.id}`, { method: 'DELETE' });
      setNotice(res.message || 'تم تنفيذ الإجراء');
      load();
    } catch (err: any) { setError(err.message); }
  };

  const addGroup = async () => {
    if (!newGroupName.trim()) return;
    try {
      await apiFetch('/api/sources/groups', { method: 'POST', body: JSON.stringify({ name: newGroupName.trim() }) });
      setNewGroupName('');
      load();
    } catch (err: any) { setError(err.message); }
  };

  const renameGroup = async (g: any) => {
    const next = window.prompt('الاسم الجديد للمجموعة:', g.name);
    if (!next || !next.trim() || next.trim() === g.name) return;
    try {
      await apiFetch(`/api/sources/groups/${g.id}`, { method: 'PUT', body: JSON.stringify({ name: next.trim() }) });
      load();
    } catch (err: any) { setError(err.message); }
  };

  const addJobTitle = async () => {
    if (!newJobTitle.trim()) return;
    try {
      await apiFetch('/api/sources/job-titles', { method: 'POST', body: JSON.stringify({ name: newJobTitle.trim() }) });
      setNewJobTitle('');
      load();
    } catch (err: any) { setError(err.message); }
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><Building className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">المصادر العقارية</h1>
            <p className="text-xs text-slate-500 font-bold">المكاتب المعتمدة · الوسطاء الخارجيون · موظفو فيلا · إدارة المجموعات والإرسال الموحد</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <SectionReportButton label="تقرير المصادر والإرسال" reportType="offices_brokers" />
          <button type="button" onClick={() => { setDispatchInit({}); setDispatchOpen(true); }}
            className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow">
            <Send className="w-4 h-4" /> إرسال عقار / طلب عبر الواتساب
          </button>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {([
            ['offices', 'المكاتب المعتمدة', <Building className="w-4 h-4" />],
            ['brokers', 'الوسطاء الخارجيون', <UserCheck className="w-4 h-4" />],
            ['staff', 'موظفو فيلا', <Briefcase className="w-4 h-4" />],
            ['groups', 'إدارة المجموعات', <Layers className="w-4 h-4" />],
          ] as const).map(([k, lbl, icon]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold cursor-pointer border ${tab === k ? 'bg-[#142840] text-[#F3D78D] border-[#142840]' : 'bg-white text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'}`}>
              {icon}{lbl}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم أو الهاتف..." className="pr-8 pl-3 py-1.5 rounded-xl border border-[#CDD5E0] bg-white" />
          </div>
          <label className="inline-flex items-center gap-1 font-bold cursor-pointer">
            <input type="checkbox" checked={showDisabled} onChange={(e) => setShowDisabled(e.target.checked)} />
            عرض المعطّلين
          </label>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex justify-between">{error}<button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex justify-between">{notice}<button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}

      {/* Tab 1: Cooperating Offices */}
      {tab === 'offices' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => { setEditingOfficeId(null); setOfficeForm({ office_name: '', address: '', landline_phone: '', group_id: '', staff_members: [{ name: '', mobile: '', job_title: 'مدير', group_id: '' }] }); setShowOfficeForm(true); }}
              className="px-3.5 py-2 rounded-xl bg-[#142840] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4 text-[#D4AD58]" /> إضافة مكتب معتمد
            </button>
          </div>

          {showOfficeForm && (
            <form onSubmit={saveOffice} className="bg-white border border-[#D4AD58] rounded-2xl p-4 space-y-3 text-xs">
              <div className="font-black text-sm text-[#142840]">{editingOfficeId ? 'تعديل المكتب المعتمد' : 'إضافة مكتب معتمد جديد'}</div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                <input required value={officeForm.office_name} onChange={(e) => setOfficeForm({ ...officeForm, office_name: e.target.value })} placeholder="اسم المكتب العقاري *" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
                <input value={officeForm.address} onChange={(e) => setOfficeForm({ ...officeForm, address: e.target.value })} placeholder="عنوان المكتب" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
                <input value={officeForm.landline_phone} onChange={(e) => setOfficeForm({ ...officeForm, landline_phone: sanitizePhoneInput(e.target.value) })} maxLength={8} placeholder="أرضي المكتب (8 أرقام يبدأ بـ 2 - اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
                <select value={officeForm.group_id || ''} onChange={(e) => setOfficeForm({ ...officeForm, group_id: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                  <option value="">مجموعة المكتب (بدون)</option>
                  {(meta.groups || []).filter((g: any) => g.is_active !== false).map((g: any) => <option key={g.id} value={g.id}>مجموعة {g.name}</option>)}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-black text-[#142840]">الأشخاص التابعون للمكتب (حد أقصى 4 أشخاص)</span>
                  {(officeForm.staff_members || []).length < 4 && (
                    <button type="button" onClick={() => setOfficeForm({ ...officeForm, staff_members: [...(officeForm.staff_members || []), { name: '', mobile: '', job_title: 'موظف', group_id: '' }] })}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold cursor-pointer">+ إضافة شخص</button>
                  )}
                </div>
                {(officeForm.staff_members || []).map((m: any, idx: number) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-5 gap-2 bg-slate-50 p-2 rounded-xl">
                    <input value={m.name} onChange={(e) => { const next = [...officeForm.staff_members]; next[idx] = { ...m, name: e.target.value }; setOfficeForm({ ...officeForm, staff_members: next }); }} placeholder="الاسم *" className="px-2.5 py-1.5 rounded-lg border border-[#CDD5E0] bg-white" />
                    <input value={m.mobile || m.phone || ''} onChange={(e) => { const next = [...officeForm.staff_members]; next[idx] = { ...m, mobile: sanitizePhoneInput(e.target.value) }; setOfficeForm({ ...officeForm, staff_members: next }); }} maxLength={8} placeholder="رقم الموبايل (8 أرقام) *" className="px-2.5 py-1.5 rounded-lg border border-[#CDD5E0] bg-white" dir="ltr" />
                    <select value={m.job_title} onChange={(e) => { const next = [...officeForm.staff_members]; next[idx] = { ...m, job_title: e.target.value }; setOfficeForm({ ...officeForm, staff_members: next }); }} className="px-2.5 py-1.5 rounded-lg border border-[#CDD5E0] bg-white">
                      {(meta.job_titles || []).map((jt: any) => <option key={jt.id} value={jt.name}>{jt.name}</option>)}
                    </select>
                    <select value={m.group_id || ''} onChange={(e) => { const next = [...officeForm.staff_members]; next[idx] = { ...m, group_id: e.target.value ? Number(e.target.value) : '' }; setOfficeForm({ ...officeForm, staff_members: next }); }} className="px-2.5 py-1.5 rounded-lg border border-[#CDD5E0] bg-white">
                      <option value="">مجموعة مستقلة (يرث مجموعة المكتب)</option>
                      {(meta.groups || []).filter((g: any) => g.is_active !== false).map((g: any) => <option key={g.id} value={g.id}>مجموعة {g.name}</option>)}
                    </select>
                    <button type="button" onClick={() => setOfficeForm({ ...officeForm, staff_members: officeForm.staff_members.filter((_: any, i: number) => i !== idx) })} className="text-red-600 font-bold cursor-pointer">حذف</button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowOfficeForm(false)} className="px-3 py-1.5 rounded-xl border border-[#CDD5E0] cursor-pointer">إلغاء</button>
                <button type="submit" className="px-4 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ المكتب</button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {officesList.map((o: any) => (
              <div key={o.id} className={`bg-white rounded-2xl border p-4 space-y-2 text-xs ${o.is_active === false || o.is_active === 0 ? 'opacity-70 border-red-200 bg-red-50/20' : 'border-[#CDD5E0]'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-black text-sm text-[#142840] flex flex-wrap items-center gap-1.5">
                      <span>{o.office_name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${o.is_active === false || o.is_active === 0 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                        {o.is_active === false || o.is_active === 0 ? '🔴 غير نشط' : '🟢 نشط'}
                      </span>
                      {o.group_id && <span className="px-2 py-0.5 rounded-full bg-[#D4AD58]/20 text-[#142840] text-[10px]">مجموعة {String(groupMap.get(Number(o.group_id)) || '')}</span>}
                    </div>
                    {o.address && <div className="text-slate-500">{o.address}</div>}
                    {o.landline_phone && (
                      <a href={`tel:+965${o.landline_phone}`} className="inline-flex items-center gap-1 text-sky-700 font-bold mt-0.5" dir="ltr">
                        <PhoneCall className="w-3 h-3" /> {o.landline_phone} (اتصال فقط)
                      </a>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => openProfile('office', o.office_name, o.id)} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer" title="ملف المكتب"><FolderOpen className="w-3.5 h-3.5 text-[#142840]" /></button>
                    <button type="button" onClick={() => { setDispatchInit({ officeIds: [o.id] }); setDispatchOpen(true); }} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer" title="إرسال للمكتب"><Send className="w-3.5 h-3.5 text-[#D4AD58]" /></button>
                    <button type="button" onClick={() => { setEditingOfficeId(o.id); setOfficeForm({ office_name: o.office_name, address: o.address || '', landline_phone: o.landline_phone || '', group_id: o.group_id || '', staff_members: o.staff_members || [] }); setShowOfficeForm(true); }} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer" title="تعديل"><Edit3 className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => toggleActive('offices', o)} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer" title={o.is_active === false || o.is_active === 0 ? 'تفعيل' : 'تعطيل'}><Power className="w-3.5 h-3.5 text-slate-600" /></button>
                    <button type="button" onClick={() => deleteSource('offices', o, o.office_name)} className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer" title="حذف / تعطيل"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
                <div className="space-y-1 pt-1 border-t border-slate-100">
                  {(o.staff_members || []).map((m: any, i: number) => (
                    <div key={i} className="flex items-center justify-between bg-slate-50 px-2.5 py-1 rounded-lg">
                      <span className="font-bold">{m.name} <span className="text-slate-500">({m.job_title})</span></span>
                      <div className="flex items-center gap-2">
                        {(m.group_id || o.group_id) && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border">مجموعة {String(groupMap.get(Number(m.group_id || o.group_id)) || '')}</span>}
                        <span className="font-bold text-[#142840]" dir="ltr">{m.mobile || m.phone}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 2: External Brokers */}
      {tab === 'brokers' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => { setEditingBrokerId(null); setBrokerForm({ full_name: '', phone: '', group_id: '', notes: '' }); setShowBrokerForm(true); }}
              className="px-3.5 py-2 rounded-xl bg-[#142840] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4 text-[#D4AD58]" /> إضافة وسيط خارجي
            </button>
          </div>
          {showBrokerForm && (
            <form onSubmit={saveBroker} className="bg-white border border-[#D4AD58] rounded-2xl p-4 grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
              <input required value={brokerForm.full_name} onChange={(e) => setBrokerForm({ ...brokerForm, full_name: e.target.value })} placeholder="اسم الوسيط *" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
              <input required value={brokerForm.phone} onChange={(e) => setBrokerForm({ ...brokerForm, phone: sanitizePhoneInput(e.target.value) })} maxLength={8} placeholder="رقم الموبايل (8 أرقام) *" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
              <select value={brokerForm.group_id || ''} onChange={(e) => setBrokerForm({ ...brokerForm, group_id: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                <option value="">اختر المجموعة</option>
                {(meta.groups || []).filter((g: any) => g.is_active !== false).map((g: any) => <option key={g.id} value={g.id}>مجموعة {g.name}</option>)}
              </select>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setShowBrokerForm(false)} className="px-3 py-2 rounded-xl border border-[#CDD5E0] cursor-pointer">إلغاء</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ</button>
              </div>
            </form>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {brokersList.map((b: any) => (
              <div key={b.id} className={`bg-white rounded-2xl border p-3.5 flex items-center justify-between text-xs ${b.is_active === false || b.is_active === 0 ? 'opacity-70 border-red-200 bg-red-50/20' : 'border-[#CDD5E0]'}`}>
                <div>
                  <div className="font-black text-[#142840] flex items-center gap-1.5">
                    <span>{b.full_name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${b.is_active === false || b.is_active === 0 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      {b.is_active === false || b.is_active === 0 ? '🔴 غير نشط' : '🟢 نشط'}
                    </span>
                  </div>
                  <div className="text-slate-600 font-bold" dir="ltr">{b.phone}</div>
                  {b.group_id && <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#D4AD58]/20 text-[10px] font-bold">مجموعة {String(groupMap.get(Number(b.group_id)) || '')}</span>}
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => openProfile('broker', b.full_name, b.id)} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="ملف الوسيط"><FolderOpen className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => { setDispatchInit({ brokerIds: [b.id] }); setDispatchOpen(true); }} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="إرسال"><Send className="w-3.5 h-3.5 text-[#D4AD58]" /></button>
                  <button type="button" onClick={() => { setEditingBrokerId(b.id); setBrokerForm({ full_name: b.full_name, phone: b.phone, group_id: b.group_id || '', notes: b.notes || '' }); setShowBrokerForm(true); }} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="تعديل"><Edit3 className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => toggleActive('brokers', b)} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="تفعيل/تعطيل"><Power className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => deleteSource('brokers', b, b.full_name)} className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer" title="حذف / تعطيل"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Villa Staff */}
      {tab === 'staff' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => { setEditingStaffId(null); setStaffForm({ full_name: '', job_title: 'موظف', phone: '', group_id: '' }); setShowStaffForm(true); }}
              className="px-3.5 py-2 rounded-xl bg-[#142840] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4 text-[#D4AD58]" /> إضافة موظف فيلا
            </button>
          </div>
          {showStaffForm && (
            <form onSubmit={saveStaff} className="bg-white border border-[#D4AD58] rounded-2xl p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5 text-xs">
              <input required value={staffForm.full_name} onChange={(e) => setStaffForm({ ...staffForm, full_name: e.target.value })} placeholder="اسم الموظف *" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
              <select value={staffForm.job_title} onChange={(e) => setStaffForm({ ...staffForm, job_title: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                {(meta.job_titles || []).map((jt: any) => <option key={jt.id} value={jt.name}>{jt.name}</option>)}
              </select>
              <input required value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: sanitizePhoneInput(e.target.value) })} maxLength={8} placeholder="رقم الموبايل (8 أرقام) *" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
              <select value={staffForm.group_id || ''} onChange={(e) => setStaffForm({ ...staffForm, group_id: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                <option value="">اختر المجموعة</option>
                {(meta.groups || []).filter((g: any) => g.is_active !== false).map((g: any) => <option key={g.id} value={g.id}>مجموعة {g.name}</option>)}
              </select>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setShowStaffForm(false)} className="px-3 py-2 rounded-xl border border-[#CDD5E0] cursor-pointer">إلغاء</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ</button>
              </div>
            </form>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {staffList.map((s: any) => (
              <div key={s.id} className={`bg-white rounded-2xl border p-3.5 flex items-center justify-between text-xs ${s.is_active === false || s.is_active === 0 ? 'opacity-70 border-red-200 bg-red-50/20' : 'border-[#CDD5E0]'}`}>
                <div>
                  <div className="font-black text-[#142840] flex items-center gap-1.5">
                    <span>{s.full_name} <span className="text-slate-500 font-bold">({s.job_title})</span></span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${s.is_active === false || s.is_active === 0 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      {s.is_active === false || s.is_active === 0 ? '🔴 غير نشط' : '🟢 نشط'}
                    </span>
                  </div>
                  <div className="text-slate-600 font-bold" dir="ltr">{s.phone}</div>
                  {s.group_id && <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#D4AD58]/20 text-[10px] font-bold">مجموعة {String(groupMap.get(Number(s.group_id)) || '')}</span>}
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => openProfile('staff', s.full_name, s.id)} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="ملف الموظف"><FolderOpen className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => { setDispatchInit({ staffIds: [s.id] }); setDispatchOpen(true); }} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="إرسال"><Send className="w-3.5 h-3.5 text-[#D4AD58]" /></button>
                  <button type="button" onClick={() => { setEditingStaffId(s.id); setStaffForm({ full_name: s.full_name, job_title: s.job_title || 'موظف', phone: s.phone, group_id: s.group_id || '' }); setShowStaffForm(true); }} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="تعديل"><Edit3 className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => toggleActive('staff', s)} className="p-1.5 rounded-lg border border-slate-200 cursor-pointer" title="تفعيل/تعطيل"><Power className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => deleteSource('staff', s, s.full_name)} className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer" title="حذف / تعطيل"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 4: Groups & Job Titles */}
      {tab === 'groups' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black text-sm text-[#142840] flex items-center gap-1.5"><Users className="w-4 h-4 text-[#D4AD58]" /> المجموعات (A, B, C, D وأي مجموعات جديدة)</div>
              <div className="flex gap-2">
                <input value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder="اسم مجموعة جديدة..." className="px-3 py-1.5 rounded-xl border border-[#CDD5E0]" />
                <button type="button" onClick={addGroup} className="px-3.5 py-1.5 rounded-xl bg-[#142840] text-white font-bold cursor-pointer">إضافة مجموعة</button>
                {selectedGroupIds.length > 0 && (
                  <button type="button" onClick={() => { setDispatchInit({ groupIds: selectedGroupIds }); setDispatchOpen(true); }}
                    className="px-3.5 py-1.5 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer">
                    إرسال للمجموعات المختارة ({selectedGroupIds.length})
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
              {(meta.groups || []).map((g: any) => {
                const checked = selectedGroupIds.includes(g.id);
                return (
                  <div key={g.id} className={`rounded-xl border p-3 space-y-2 ${checked ? 'border-[#D4AD58] bg-[#FFFDF7]' : 'border-slate-200 bg-slate-50'} ${g.is_active === false ? 'opacity-50' : ''}`}>
                    <div className="flex items-center justify-between">
                      <label className="font-black text-sm text-[#142840] inline-flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={checked} onChange={() => setSelectedGroupIds(checked ? selectedGroupIds.filter((x) => x !== g.id) : [...selectedGroupIds, g.id])} />
                        مجموعة {g.name}
                      </label>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => renameGroup(g)} className="p-1 rounded border bg-white cursor-pointer" title="تعديل الاسم"><Edit3 className="w-3 h-3" /></button>
                        <button type="button" onClick={() => toggleActive('groups', g)} className="p-1 rounded border bg-white cursor-pointer" title="تفعيل/تعطيل"><Power className="w-3 h-3" /></button>
                      </div>
                    </div>
                    <div className="text-slate-600 font-bold">المكاتب: {g.offices_count || 0} · الأشخاص: {g.people_count || 0}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 space-y-2">
            <div className="font-black text-sm text-[#142840]">المسميات الوظيفية المعتمدة</div>
            <div className="flex flex-wrap gap-2 items-center">
              {(meta.job_titles || []).map((jt: any) => (
                <span key={jt.id} className="px-3 py-1 rounded-full bg-slate-100 font-bold text-[#142840]">{jt.name}</span>
              ))}
              <input value={newJobTitle} onChange={(e) => setNewJobTitle(e.target.value)} placeholder="إضافة مسمى وظيفي جديد..." className="px-3 py-1.5 rounded-xl border border-[#CDD5E0]" />
              <button type="button" onClick={addJobTitle} className="px-3 py-1.5 rounded-xl bg-[#142840] text-white font-bold cursor-pointer">إضافة</button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Modal */}
      {profile && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden text-xs">
            <div className="bg-[#142840] text-white px-4 py-3 flex justify-between items-center">
              <span className="font-black text-sm">ملف المصدر: {profile.title}</span>
              <button type="button" onClick={() => setProfile(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3">
              <div>
                <div className="font-black text-[#142840] mb-1">العقارات المرتبطة ({profile.properties?.length || 0})</div>
                {profile.properties?.length ? profile.properties.map((p: any) => (
                  <div key={p.id} className="p-2 rounded-lg bg-slate-50 border mb-1 flex justify-between">
                    <span className="font-bold">{p.property_code} — {p.governorate} / {p.area}</span>
                    <span>{p.asking_price ? `${Number(p.asking_price).toLocaleString('en-US')} د.ك` : '—'}</span>
                  </div>
                )) : <div className="text-slate-400">لا توجد عقارات مرتبطة.</div>}
              </div>
              <div>
                <div className="font-black text-[#142840] mb-1">طلبات العملاء المرتبطة ({profile.requests?.length || 0})</div>
                {profile.requests?.length ? profile.requests.map((r: any) => (
                  <div key={r.id} className="p-2 rounded-lg bg-slate-50 border mb-1 flex justify-between">
                    <span className="font-bold">{r.request_code} — {r.all_kuwait ? 'جميع مناطق الكويت' : (r.preferred_areas || []).join('، ')}</span>
                    <span>{r.status}</span>
                  </div>
                )) : <div className="text-slate-400">لا توجد طلبات مرتبطة.</div>}
              </div>
              <div>
                <div className="font-black text-[#142840] mb-1">الفرص العقارية النشطة ({profile.opportunities?.length || 0})</div>
                {profile.opportunities?.length ? profile.opportunities.map((o: any) => (
                  <div key={o.id} className="p-2 rounded-lg bg-slate-50 border mb-1 flex justify-between">
                    <span className="font-bold">فرصة #{o.id} — نسبة المطابقة {o.score}%</span>
                    <span>{o.status}</span>
                  </div>
                )) : <div className="text-slate-400">لا توجد فرص نشطة.</div>}
              </div>
            </div>
          </div>
        </div>
      )}

      {loading && <div className="text-center text-xs text-slate-500 py-4">جاري التحميل...</div>}

      <UnifiedDispatchModal
        open={dispatchOpen}
        onClose={() => setDispatchOpen(false)}
        initialSelection={dispatchInit}
      />
    </div>
  );
};
