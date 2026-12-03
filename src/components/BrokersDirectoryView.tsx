import React, { useEffect, useState } from 'react';
import {
  Building, Plus, Edit3, Trash2, X, Phone, MapPin, Users, UserCheck, Check, AlertTriangle
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { sanitizePhoneInput, hasInvalidPhoneChars, isValidPhone, KUWAIT_PHONE_ERROR_MSG } from '../../shared/validationRules.js';

interface BrokersDirectoryViewProps {
  user?: any;
}

interface OfficePerson {
  title: 'مدير' | 'مسؤول' | 'موظف';
  name: string;
  phone: string;
}

const JOB_TITLES: Array<'مدير' | 'مسؤول' | 'موظف'> = ['مدير', 'مسؤول', 'موظف'];
const MAX_OFFICE_PEOPLE = 4;

const INPUT_CLS = 'w-full px-3 py-2 bg-white border border-[#CDD5E0] rounded-xl text-sm font-bold text-[#142840] focus:ring-2 focus:ring-[#D4AD58] focus:border-[#D4AD58] outline-none';
const LABEL_CLS = 'block text-xs font-extrabold text-[#142840] mb-1';

export const BrokersDirectoryView: React.FC<BrokersDirectoryViewProps> = ({ user }) => {
  const jobRole = user?.job_role || (user?.role === 'admin' ? 'super_admin' : 'agent');
  const isManagerOrAdmin = user?.role === 'admin' || jobRole === 'super_admin' || jobRole === 'sales_manager';

  const [activeTab, setActiveTab] = useState<'offices' | 'brokers' | 'staff'>('offices');
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Tab 1: Cooperating Offices
  const [offices, setOffices] = useState<any[]>([]);
  const [showOfficeForm, setShowOfficeForm] = useState(false);
  const [editingOfficeId, setEditingOfficeId] = useState<number | null>(null);
  const [officeName, setOfficeName] = useState('');
  const [officeAddress, setOfficeAddress] = useState('');
  const [officePeople, setOfficePeople] = useState<OfficePerson[]>([{ title: 'مدير', name: '', phone: '' }]);
  const [savingOffice, setSavingOffice] = useState(false);

  // Tab 2: External Brokers
  const [brokers, setBrokers] = useState<any[]>([]);
  const [showBrokerForm, setShowBrokerForm] = useState(false);
  const [editingBrokerId, setEditingBrokerId] = useState<number | null>(null);
  const [brokerName, setBrokerName] = useState('');
  const [brokerPhone, setBrokerPhone] = useState('');
  const [savingBroker, setSavingBroker] = useState(false);

  // Tab 3: Villa Employees
  const [staffList, setStaffList] = useState<any[]>([]);
  const [showStaffForm, setShowStaffForm] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<number | null>(null);
  const [staffTitle, setStaffTitle] = useState<'مدير' | 'مسؤول' | 'موظف'>('موظف');
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  const loadAll = () => {
    const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    apiFetch(`/api/offices${qs}`).then(setOffices).catch(() => {});
    apiFetch('/api/reports/external-brokers').then(setBrokers).catch(() => {});
    apiFetch('/api/reports/our-staff').then(setStaffList).catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, [search]);

  // --- Office Handlers ---
  const openNewOffice = () => {
    setEditingOfficeId(null);
    setOfficeName('');
    setOfficeAddress('');
    setOfficePeople([{ title: 'مدير', name: '', phone: '' }]);
    setErrorMsg('');
    setSuccessMsg('');
    setShowOfficeForm(true);
  };

  const openEditOffice = (o: any) => {
    if (!isManagerOrAdmin) return;
    setEditingOfficeId(o.id);
    setOfficeName(o.office_name || '');
    setOfficeAddress(o.office_address || '');
    const existingPeople: OfficePerson[] = (Array.isArray(o.staff_members) ? o.staff_members : [])
      .slice(0, MAX_OFFICE_PEOPLE)
      .map((s: any) => ({
        title: JOB_TITLES.includes(s?.title) ? s.title : 'موظف',
        name: s?.name || '',
        phone: s?.phone || '',
      }));
    setOfficePeople(existingPeople.length > 0 ? existingPeople : [{ title: 'مدير', name: '', phone: '' }]);
    setErrorMsg('');
    setSuccessMsg('');
    setShowOfficeForm(true);
  };

  const handleSaveOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!officeName.trim() || officeName.trim().length < 2) {
      setErrorMsg('يرجى إدخال اسم الشركة أو المكتب العقاري');
      return;
    }
    const cleanPeople = officePeople
      .filter((p) => p.name.trim() || p.phone.trim())
      .slice(0, MAX_OFFICE_PEOPLE);

    for (let i = 0; i < cleanPeople.length; i++) {
      const p = cleanPeople[i];
      if (!p.name.trim()) {
        setErrorMsg(`يرجى إدخال اسم الشخص #${i + 1}`);
        return;
      }
      if (!isValidPhone(p.phone)) {
        setErrorMsg(`رقم هاتف الشخص (${p.name}) يجب أن يتكون من 8 أرقام إنجليزية صحيحة فقط`);
        return;
      }
    }

    setSavingOffice(true);
    try {
      const body = {
        office_name: officeName.trim(),
        office_address: officeAddress.trim(),
        staff_members: cleanPeople.map((p) => ({
          title: p.title,
          name: p.name.trim(),
          phone: sanitizePhoneInput(p.phone),
        })),
      };
      if (editingOfficeId) {
        await apiFetch(`/api/offices/${editingOfficeId}`, { method: 'PUT', body: JSON.stringify(body) });
        setSuccessMsg('تم تحديث بيانات المكتب والأشخاص بنجاح');
      } else {
        await apiFetch('/api/offices', { method: 'POST', body: JSON.stringify(body) });
        setSuccessMsg('تمت إضافة المكتب المتعاون بنجاح');
      }
      setShowOfficeForm(false);
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر حفظ بيانات المكتب');
    } finally {
      setSavingOffice(false);
    }
  };

  const handleDisableOffice = async (o: any) => {
    if (!isManagerOrAdmin) return;
    if (!window.confirm(`هل تريد إلغاء المكتب «${o.office_name}»؟ (سيتم تعطيله من الاختيارات الجديدة مع الحفاظ على العقارات المرتبطة به)`)) return;
    try {
      await apiFetch(`/api/offices/${o.id}`, { method: 'DELETE' });
      setSuccessMsg('تم إلغاء المكتب من الاختيارات الجديدة مع الحفاظ على السجلات السابقة');
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر إلغاء المكتب');
    }
  };

  // --- Broker Handlers ---
  const openNewBroker = () => {
    setEditingBrokerId(null);
    setBrokerName('');
    setBrokerPhone('');
    setErrorMsg('');
    setSuccessMsg('');
    setShowBrokerForm(true);
  };

  const handleSaveBroker = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!brokerName.trim() || brokerName.trim().length < 2) {
      setErrorMsg('يرجى إدخال اسم المسوق');
      return;
    }
    const cleanPhone = sanitizePhoneInput(brokerPhone);
    if (!isValidPhone(cleanPhone)) {
      setErrorMsg('رقم الهاتف يجب أن يتكون من 8 أرقام إنجليزية صحيحة فقط');
      return;
    }
    setSavingBroker(true);
    try {
      if (editingBrokerId) {
        await apiFetch(`/api/reports/external-brokers/${editingBrokerId}`, {
          method: 'PUT',
          body: JSON.stringify({ full_name: brokerName.trim(), phone: cleanPhone }),
        });
        setSuccessMsg('تم تعديل بيانات الوسيط بنجاح');
      } else {
        await apiFetch('/api/reports/external-brokers', {
          method: 'POST',
          body: JSON.stringify({ full_name: brokerName.trim(), phone: cleanPhone }),
        });
        setSuccessMsg('تمت إضافة الوسيط بنجاح');
      }
      setShowBrokerForm(false);
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر حفظ بيانات الوسيط');
    } finally {
      setSavingBroker(false);
    }
  };

  const handleDisableBroker = async (b: any) => {
    if (!isManagerOrAdmin) return;
    if (!window.confirm(`هل تريد إلغاء الوسيط «${b.full_name}»؟ (سيتم تعطيله من الاختيارات الجديدة مع الحفاظ على العقارات المرتبطة به)`)) return;
    try {
      await apiFetch(`/api/reports/external-brokers/${b.id}`, { method: 'DELETE' });
      setSuccessMsg('تم إلغاء الوسيط من الاختيارات الجديدة مع الحفاظ على السجلات السابقة');
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر إلغاء الوسيط');
    }
  };

  // --- Villa Staff Handlers ---
  const openNewStaff = () => {
    setEditingStaffId(null);
    setStaffTitle('موظف');
    setStaffName('');
    setStaffPhone('');
    setErrorMsg('');
    setSuccessMsg('');
    setShowStaffForm(true);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!staffName.trim() || staffName.trim().length < 2) {
      setErrorMsg('يرجى إدخال اسم الموظف');
      return;
    }
    const cleanPhone = sanitizePhoneInput(staffPhone);
    if (!isValidPhone(cleanPhone)) {
      setErrorMsg('رقم الهاتف يجب أن يتكون من 8 أرقام إنجليزية صحيحة فقط');
      return;
    }
    setSavingStaff(true);
    try {
      if (editingStaffId) {
        await apiFetch(`/api/reports/our-staff/${editingStaffId}`, {
          method: 'PUT',
          body: JSON.stringify({ full_name: staffName.trim(), job_title: staffTitle, phone: cleanPhone }),
        });
        setSuccessMsg('تم تعديل بيانات الموظف بنجاح');
      } else {
        await apiFetch('/api/reports/our-staff', {
          method: 'POST',
          body: JSON.stringify({ full_name: staffName.trim(), job_title: staffTitle, phone: cleanPhone }),
        });
        setSuccessMsg('تمت إضافة الموظف بنجاح');
      }
      setShowStaffForm(false);
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر حفظ بيانات الموظف');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleDisableStaff = async (emp: any) => {
    if (!isManagerOrAdmin) return;
    if (!window.confirm(`هل تريد إلغاء الموظف «${emp.full_name}»؟ (سيتم تعطيله من الاختيارات الجديدة مع الحفاظ على العقارات المرتبطة به)`)) return;
    try {
      await apiFetch(`/api/reports/our-staff/${emp.id}`, { method: 'DELETE' });
      setSuccessMsg('تم إلغاء الموظف من الاختيارات الجديدة مع الحفاظ على السجلات السابقة');
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر إلغاء الموظف');
    }
  };

  const filteredBrokers = brokers.filter((b) => {
    const q = search.trim();
    if (!q) return true;
    return String(b.full_name || '').includes(q) || String(b.phone || '').includes(q);
  });

  const filteredStaff = staffList.filter((s) => {
    const q = search.trim();
    if (!q) return true;
    return String(s.full_name || '').includes(q) || String(s.phone || '').includes(q) || String(s.job_title || '').includes(q);
  });

  return (
    <div className="space-y-4" dir="rtl">
      {/* Page Header */}
      <div className="bg-[#142840] text-white rounded-2xl px-5 py-4 border-b-2 border-[#D4AD58] shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#D4AD58] to-[#F3D78D] text-[#142840] flex items-center justify-center">
            <Building className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-lg font-black text-white">المكاتب المتعاونة والوسطاء والموظفين</h1>
            <p className="text-xs text-[#F3D78D]">إدارة جهات الاتصال المعتمدة ومصادر العقارات في شركة فيلا العقارية</p>
          </div>
        </div>

        {activeTab === 'offices' && (
          <button
            type="button"
            onClick={openNewOffice}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            إضافة مكتب متعاون
          </button>
        )}
        {activeTab === 'brokers' && (
          <button
            type="button"
            onClick={openNewBroker}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            إضافة وسيط
          </button>
        )}
        {activeTab === 'staff' && (
          <button
            type="button"
            onClick={openNewStaff}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            إضافة موظف
          </button>
        )}
      </div>

      {/* 3 Horizontal Tabs (RTL: 1. المكاتب المتعاونة | 2. الوسطاء | 3. موظفين فيلا) */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'offices', label: 'المكاتب المتعاونة', count: offices.length, icon: <Building className="w-4 h-4" /> },
            { id: 'brokers', label: 'الوسطاء', count: brokers.length, icon: <UserCheck className="w-4 h-4" /> },
            { id: 'staff', label: 'موظفين فيلا', count: staffList.length, icon: <Users className="w-4 h-4" /> },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => { setActiveTab(tab.id as any); setErrorMsg(''); setSuccessMsg(''); }}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                  active
                    ? 'bg-[#142840] text-[#F3D78D] border border-[#D4AD58] shadow-xs'
                    : 'bg-[#F3F4F6] text-[#142840] border border-[#CDD5E0] hover:border-[#D4AD58]'
                }`}
              >
                <span className={active ? 'text-[#D4AD58]' : 'text-[#142840]'}>{tab.icon}</span>
                <span>{tab.label}</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${active ? 'bg-[#D4AD58] text-[#142840]' : 'bg-white text-[#142840]'}`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث بالاسم أو الهاتف..."
          className="w-full sm:w-64 px-3 py-1.5 bg-[#F3F4F6] border border-[#CDD5E0] rounded-xl text-xs font-bold text-[#142840] outline-none focus:border-[#D4AD58]"
        />
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-[#DC2626] text-[#DC2626] text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-[#E0F1DF] border border-[#237B3B] text-[#237B3B] text-xs font-bold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* TAB 1: المكاتب المتعاونة */}
      {activeTab === 'offices' && (
        <div className="space-y-4">
          {showOfficeForm && (
            <form onSubmit={handleSaveOffice} className="bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden">
              <div className="bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between border-b-2 border-[#D4AD58]">
                <span className="text-sm font-extrabold">
                  {editingOfficeId ? 'تعديل بيانات المكتب المتعاون' : 'إضافة مكتب متعاون جديد'}
                </span>
                <button type="button" onClick={() => setShowOfficeForm(false)} className="text-slate-300 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={LABEL_CLS}>اسم الشركة أو المكتب العقاري *</label>
                    <input type="text" required value={officeName} onChange={(e) => setOfficeName(e.target.value)} className={INPUT_CLS} placeholder="اسم المكتب العقاري" />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>عنوان المكتب</label>
                    <input type="text" value={officeAddress} onChange={(e) => setOfficeAddress(e.target.value)} className={INPUT_CLS} placeholder="المنطقة / الشارع / المبنى" />
                  </div>
                </div>

                {/* Staff inside office (max 4) */}
                <div className="bg-[#F3F4F6] border border-[#CDD5E0] rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#142840]">
                      الأشخاص العاملون في المكتب (الحد الأقصى {MAX_OFFICE_PEOPLE} أشخاص)
                    </span>
                    {officePeople.length < MAX_OFFICE_PEOPLE && (
                      <button
                        type="button"
                        onClick={() => setOfficePeople((prev) => [...prev, { title: 'موظف', name: '', phone: '' }])}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#142840] text-[#F3D78D] text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#D4AD58]" />
                        إضافة شخص
                      </button>
                    )}
                  </div>

                  {officePeople.map((person, idx) => (
                    <div key={idx} className="bg-white border border-[#CDD5E0] rounded-xl p-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                      <div>
                        <label className={LABEL_CLS}>المسمى الوظيفي</label>
                        <select
                          value={person.title}
                          onChange={(e) => setOfficePeople((prev) => prev.map((p, i) => i === idx ? { ...p, title: e.target.value as any } : p))}
                          className={INPUT_CLS}
                        >
                          {JOB_TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className={LABEL_CLS}>اسم الشخص</label>
                        <input
                          type="text"
                          value={person.name}
                          onChange={(e) => setOfficePeople((prev) => prev.map((p, i) => i === idx ? { ...p, name: e.target.value } : p))}
                          placeholder="الاسم"
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>رقم الهاتف (8 أرقام)</label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={8}
                          value={person.phone}
                          onChange={(e) => setOfficePeople((prev) => prev.map((p, i) => i === idx ? { ...p, phone: sanitizePhoneInput(e.target.value) } : p))}
                          placeholder="8 أرقام"
                          className={`${INPUT_CLS} font-mono ${person.phone && !isValidPhone(person.phone) ? 'border-[#DC2626]' : ''}`}
                          dir="ltr"
                        />
                        {person.phone && !isValidPhone(person.phone) && (
                          <p className="text-[10px] font-bold text-[#DC2626] mt-1">{KUWAIT_PHONE_ERROR_MSG}</p>
                        )}
                      </div>
                      <div className="flex justify-end">
                        {(isManagerOrAdmin || !editingOfficeId) && officePeople.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setOfficePeople((prev) => prev.filter((_, i) => i !== idx))}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-50 text-[#DC2626] text-xs font-bold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            إلغاء الشخص
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setShowOfficeForm(false)}
                    className="px-4 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-[#142840] text-xs font-bold cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={savingOffice}
                    className="px-5 py-2 rounded-xl bg-[#237B3B] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                  >
                    {savingOffice ? 'جاري الحفظ...' : 'حفظ بيانات المكتب'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Offices List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {offices.length === 0 ? (
              <div className="md:col-span-2 bg-white rounded-2xl border border-[#CDD5E0] p-8 text-center text-xs text-slate-500">
                لا توجد مكاتب متعاونة مسجلة.
              </div>
            ) : (
              offices.map((o) => {
                const people: any[] = Array.isArray(o.staff_members) ? o.staff_members : [];
                return (
                  <div key={o.id} className="bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden">
                    <div className="bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between border-b-2 border-[#D4AD58]">
                      <div className="flex items-center gap-2">
                        <Building className="w-4 h-4 text-[#D4AD58]" />
                        <span className="text-sm font-extrabold">{o.office_name}</span>
                      </div>
                      {isManagerOrAdmin && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditOffice(o)}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-[#D4AD58] text-[#F3D78D] hover:text-[#142840] cursor-pointer"
                            title="تعديل المكتب"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDisableOffice(o)}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-[#DC2626] text-red-200 hover:text-white cursor-pointer"
                            title="إلغاء المكتب"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="p-3.5 space-y-2.5">
                      {o.office_address && (
                        <div className="text-xs text-slate-600 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#D4AD58] shrink-0" />
                          <span>{o.office_address}</span>
                        </div>
                      )}
                      {people.length > 0 ? (
                        <table className="w-full text-xs border border-[#CDD5E0] rounded-xl overflow-hidden">
                          <thead className="bg-[#F3F4F6] text-[#142840]">
                            <tr>
                              <th className="text-right px-2.5 py-1.5">المسمى</th>
                              <th className="text-right px-2.5 py-1.5">الاسم</th>
                              <th className="text-left px-2.5 py-1.5">الهاتف</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#CDD5E0]">
                            {people.map((p, idx) => (
                              <tr key={idx}>
                                <td className="px-2.5 py-1.5 font-bold text-[#142840]">{p.title || 'موظف'}</td>
                                <td className="px-2.5 py-1.5 font-bold">{p.name}</td>
                                <td className="px-2.5 py-1.5 text-left font-mono" dir="ltr">{p.phone}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <div className="text-xs text-slate-400">لا يوجد أشخاص مسجلون لهذا المكتب.</div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: الوسطاء */}
      {activeTab === 'brokers' && (
        <div className="space-y-4">
          {showBrokerForm && (
            <form onSubmit={handleSaveBroker} className="bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden">
              <div className="bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between border-b-2 border-[#D4AD58]">
                <span className="text-sm font-extrabold">{editingBrokerId ? 'تعديل بيانات الوسيط' : 'إضافة وسيط جديد'}</span>
                <button type="button" onClick={() => setShowBrokerForm(false)} className="text-slate-300 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className={LABEL_CLS}>المسمى الوظيفي (ثابت)</label>
                  <input type="text" readOnly value="مسوق خاص" className={`${INPUT_CLS} bg-[#F3F4F6] text-slate-600`} />
                </div>
                <div>
                  <label className={LABEL_CLS}>اسم المسوق *</label>
                  <input type="text" required value={brokerName} onChange={(e) => setBrokerName(e.target.value)} placeholder="الاسم الكامل" className={INPUT_CLS} />
                </div>
                <div>
                  <label className={LABEL_CLS}>رقم الهاتف * (8 أرقام)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={brokerPhone}
                    onChange={(e) => setBrokerPhone(sanitizePhoneInput(e.target.value))}
                    placeholder="8 أرقام"
                    className={`${INPUT_CLS} font-mono ${brokerPhone && !isValidPhone(brokerPhone) ? 'border-[#DC2626]' : ''}`}
                    dir="ltr"
                  />
                  {brokerPhone && !isValidPhone(brokerPhone) && (
                    <p className="text-[10px] font-bold text-[#DC2626] mt-1">{KUWAIT_PHONE_ERROR_MSG}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={savingBroker} className="flex-1 px-4 py-2 rounded-xl bg-[#237B3B] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60">
                    {savingBroker ? 'جاري الحفظ...' : 'حفظ'}
                  </button>
                  <button type="button" onClick={() => setShowBrokerForm(false)} className="px-3 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-xs font-bold cursor-pointer">
                    إلغاء
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#142840] text-white text-xs">
                <tr>
                  <th className="text-right px-4 py-2.5">المسمى الوظيفي</th>
                  <th className="text-right px-4 py-2.5">اسم المسوق</th>
                  <th className="text-right px-4 py-2.5">رقم الهاتف</th>
                  {isManagerOrAdmin && <th className="text-left px-4 py-2.5">إجراءات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#CDD5E0]">
                {filteredBrokers.length === 0 ? (
                  <tr>
                    <td colSpan={isManagerOrAdmin ? 4 : 3} className="px-4 py-8 text-center text-xs text-slate-400">
                      لا يوجد وسطاء مسجلون.
                    </td>
                  </tr>
                ) : (
                  filteredBrokers.map((b) => (
                    <tr key={b.id} className="hover:bg-[#F3F4F6]/60">
                      <td className="px-4 py-2.5">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#F3D78D]/40 text-[#142840] text-xs font-extrabold">مسوق خاص</span>
                      </td>
                      <td className="px-4 py-2.5 font-extrabold text-[#142840]">{b.full_name}</td>
                      <td className="px-4 py-2.5 font-mono text-xs" dir="ltr">{b.phone}</td>
                      {isManagerOrAdmin && (
                        <td className="px-4 py-2.5 text-left">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBrokerId(b.id);
                                setBrokerName(b.full_name || '');
                                setBrokerPhone(b.phone || '');
                                setShowBrokerForm(true);
                              }}
                              className="p-1.5 rounded-lg bg-[#F3F4F6] hover:bg-[#F3D78D] text-[#142840] cursor-pointer"
                              title="تعديل"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDisableBroker(b)}
                              className="p-1.5 rounded-lg bg-red-50 hover:bg-[#DC2626] text-[#DC2626] hover:text-white cursor-pointer"
                              title="إلغاء"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: موظفين فيلا */}
      {activeTab === 'staff' && (
        <div className="space-y-4">
          {showStaffForm && (
            <form onSubmit={handleSaveStaff} className="bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden">
              <div className="bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between border-b-2 border-[#D4AD58]">
                <span className="text-sm font-extrabold">{editingStaffId ? 'تعديل بيانات الموظف' : 'إضافة موظف في شركة فيلا'}</span>
                <button type="button" onClick={() => setShowStaffForm(false)} className="text-slate-300 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className={LABEL_CLS}>المسمى الوظيفي</label>
                  <select value={staffTitle} onChange={(e) => setStaffTitle(e.target.value as any)} className={INPUT_CLS}>
                    {JOB_TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>اسم الموظف *</label>
                  <input type="text" required value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder="الاسم الكامل" className={INPUT_CLS} />
                </div>
                <div>
                  <label className={LABEL_CLS}>رقم الهاتف * (8 أرقام)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={staffPhone}
                    onChange={(e) => setStaffPhone(sanitizePhoneInput(e.target.value))}
                    placeholder="8 أرقام"
                    className={`${INPUT_CLS} font-mono ${staffPhone && !isValidPhone(staffPhone) ? 'border-[#DC2626]' : ''}`}
                    dir="ltr"
                  />
                  {staffPhone && !isValidPhone(staffPhone) && (
                    <p className="text-[10px] font-bold text-[#DC2626] mt-1">{KUWAIT_PHONE_ERROR_MSG}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={savingStaff} className="flex-1 px-4 py-2 rounded-xl bg-[#237B3B] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60">
                    {savingStaff ? 'جاري الحفظ...' : 'حفظ'}
                  </button>
                  <button type="button" onClick={() => setShowStaffForm(false)} className="px-3 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-xs font-bold cursor-pointer">
                    إلغاء
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#142840] text-white text-xs">
                <tr>
                  <th className="text-right px-4 py-2.5">المسمى الوظيفي</th>
                  <th className="text-right px-4 py-2.5">اسم الموظف</th>
                  <th className="text-right px-4 py-2.5">رقم الهاتف</th>
                  {isManagerOrAdmin && <th className="text-left px-4 py-2.5">إجراءات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#CDD5E0]">
                {filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan={isManagerOrAdmin ? 4 : 3} className="px-4 py-8 text-center text-xs text-slate-400">
                      لا يوجد موظفون مسجلون.
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map((emp) => (
                    <tr key={emp.id} className="hover:bg-[#F3F4F6]/60">
                      <td className="px-4 py-2.5">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#E0F1DF] text-[#237B3B] text-xs font-extrabold">
                          {emp.job_title || 'موظف'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-extrabold text-[#142840]">{emp.full_name}</td>
                      <td className="px-4 py-2.5 font-mono text-xs" dir="ltr">{emp.phone || '—'}</td>
                      {isManagerOrAdmin && (
                        <td className="px-4 py-2.5 text-left">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStaffId(emp.id);
                                setStaffTitle(JOB_TITLES.includes(emp.job_title) ? emp.job_title : 'موظف');
                                setStaffName(emp.full_name || '');
                                setStaffPhone(emp.phone || '');
                                setShowStaffForm(true);
                              }}
                              className="p-1.5 rounded-lg bg-[#F3F4F6] hover:bg-[#F3D78D] text-[#142840] cursor-pointer"
                              title="تعديل"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDisableStaff(emp)}
                              className="p-1.5 rounded-lg bg-red-50 hover:bg-[#DC2626] text-[#DC2626] hover:text-white cursor-pointer"
                              title="إلغاء"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
