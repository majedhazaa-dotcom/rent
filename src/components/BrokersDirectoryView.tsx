import React, { useEffect, useState } from 'react';
import {
  Building, Plus, Edit3, Trash2, X, Send, MessageCircle, Copy, Check, Phone, MapPin, Users, Clock
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { PROPERTY_TYPES, PROPERTY_TYPE_MAP } from '../../shared/constants.js';
import { sanitizePhoneInput, isValidPhone } from '../../shared/validationRules.js';

interface StaffSlot {
  name: string;
  title: string;
  custom_title: string;
  phone: string;
}

interface BrokerSlot {
  name: string;
  phone: string;
}

const EMPTY_STAFF = (): StaffSlot[] =>
  Array.from({ length: 4 }, () => ({ name: '', title: 'مسوق', custom_title: '', phone: '' }));

const EMPTY_BROKERS = (): BrokerSlot[] =>
  Array.from({ length: 3 }, () => ({ name: '', phone: '' }));

const JOB_TITLE_OPTIONS = ['مدير', 'مسوق', 'موظف', 'مندوب', 'أخرى'];

export const BrokersDirectoryView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'offices' | 'external'>('offices');
  const [offices, setOffices] = useState<any[]>([]);
  const [externalBrokers, setExternalBrokers] = useState<any[]>([]);
  const [extName, setExtName] = useState('');
  const [extPhone, setExtPhone] = useState('');
  const [extEditId, setExtEditId] = useState<number | null>(null);
  const [extError, setExtError] = useState('');
  const [properties, setProperties] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [ratingFilter, setRatingFilter] = useState('');

  // Add / Edit Form
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [officeName, setOfficeName] = useState('');
  const [officeAddress, setOfficeAddress] = useState('');
  const [brokerTier, setBrokerTier] = useState('مباشر مع المالك');
  const [credibilityRating, setCredibilityRating] = useState('متعاون');
  const [staffSlots, setStaffSlots] = useState<StaffSlot[]>(EMPTY_STAFF());
  const [brokerSlots, setBrokerSlots] = useState<BrokerSlot[]>(EMPTY_BROKERS());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Send Properties Modal
  const [sendOffice, setSendOffice] = useState<any | null>(null);
  const [selectedPropIds, setSelectedPropIds] = useState<number[]>([]);
  const [propAreaFilter, setPropAreaFilter] = useState('');
  const [propTypeFilter, setPropTypeFilter] = useState('');
  const [recipientKey, setRecipientKey] = useState('');
  const [generatedDispatch, setGeneratedDispatch] = useState<{ message_text: string; recipient_phone: string } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const loadAll = () => {
    const qs = new URLSearchParams({
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(ratingFilter ? { rating: ratingFilter } : {}),
    });
    apiFetch(`/api/offices?${qs.toString()}`).then(setOffices).catch(() => {});
    apiFetch('/api/reports/external-brokers').then(setExternalBrokers).catch(() => {});
    apiFetch('/api/properties?is_draft=0').then(setProperties).catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, [search, ratingFilter]);

  const openNewForm = () => {
    setEditingId(null);
    setOfficeName('');
    setOfficeAddress('');
    setBrokerTier('مباشر مع المالك');
    setCredibilityRating('متعاون');
    setStaffSlots(EMPTY_STAFF());
    setBrokerSlots(EMPTY_BROKERS());
    setFormError('');
    setShowForm(true);
  };

  const openEditForm = (o: any) => {
    setEditingId(o.id);
    setOfficeName(o.office_name || '');
    setOfficeAddress(o.office_address || '');
    setBrokerTier(o.broker_tier || 'مباشر مع المالك');
    setCredibilityRating(o.credibility_rating || 'متعاون');

    const loadedStaff = Array.isArray(o.staff_members) ? o.staff_members : [];
    setStaffSlots(
      Array.from({ length: 4 }, (_, i) => ({
        name: loadedStaff[i]?.name || '',
        title: loadedStaff[i]?.title || 'مسوق',
        custom_title: loadedStaff[i]?.custom_title || '',
        phone: loadedStaff[i]?.phone || '',
      }))
    );

    const loadedBrokers = Array.isArray(o.external_brokers) ? o.external_brokers : [];
    // Backward compatibility if office only had contact_person + phones
    const fallbackBrokers =
      loadedBrokers.length === 0 && o.phones?.length > 0
        ? [{ name: o.contact_person || o.office_name, phone: o.phones[0] || '' }]
        : loadedBrokers;

    setBrokerSlots(
      Array.from({ length: 3 }, (_, i) => ({
        name: fallbackBrokers[i]?.name || '',
        phone: fallbackBrokers[i]?.phone || '',
      }))
    );

    setFormError('');
    setShowForm(true);
  };

  const handleSaveOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!officeName.trim() || officeName.trim().length < 2) {
      setFormError('يرجى إدخال اسم المكتب العقاري');
      return;
    }

    for (let i = 0; i < staffSlots.length; i++) {
      const s = staffSlots[i];
      if (s.phone && !isValidPhone(s.phone)) {
        setFormError(`رقم هاتف الموظف #${i + 1} يجب أن يتكون من 8 أرقام إنجليزية فقط`);
        return;
      }
    }

    for (let i = 0; i < brokerSlots.length; i++) {
      const b = brokerSlots[i];
      if ((b.name.trim() || b.phone) && !isValidPhone(b.phone)) {
        setFormError(`رقم تليفون الوسيط #${i + 1} يجب أن يتكون من 8 أرقام إنجليزية فقط`);
        return;
      }
    }

    const hasAnyPhone = brokerSlots.some((b) => isValidPhone(b.phone)) || staffSlots.some((s) => isValidPhone(s.phone));
    if (!hasAnyPhone) {
      setFormError('يرجى إدخال رقم هاتف واحد على الأقل (8 أرقام) لأحد الوسطاء أو الموظفين');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        office_name: officeName.trim(),
        office_address: officeAddress.trim(),
        broker_tier: brokerTier,
        credibility_rating: credibilityRating,
        staff_members: staffSlots,
        external_brokers: brokerSlots,
      };
      if (editingId) {
        await apiFetch(`/api/offices/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/offices', { method: 'POST', body: JSON.stringify(payload) });
      }
      setShowForm(false);
      setEditingId(null);
      loadAll();
    } catch (err: any) {
      setFormError(err.message || 'تعذر حفظ بيانات المكتب');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOffice = async (id: number, name: string) => {
    if (!window.confirm(`هل أنت متأكد من حذف المكتب (${name})؟`)) return;
    await apiFetch(`/api/offices/${id}`, { method: 'DELETE' });
    loadAll();
  };

  const openSendModal = (office: any) => {
    setSendOffice(office);
    setSelectedPropIds([]);
    setPropAreaFilter('');
    setPropTypeFilter('');
    setGeneratedDispatch(null);
    setCopiedMsg(false);

    const recipients = getOfficeRecipients(office);
    setRecipientKey(recipients.length > 0 ? '0' : '');
  };

  const getOfficeRecipients = (office: any) => {
    const list: { label: string; name: string; phone: string }[] = [];
    (office?.external_brokers || []).forEach((b: any) => {
      if (b.name || b.phone) {
        list.push({ label: `وسيط: ${b.name || 'بدون اسم'} (${b.phone || '-'})`, name: b.name || office.office_name, phone: b.phone || '' });
      }
    });
    (office?.staff_members || []).forEach((s: any) => {
      if (s.name || s.phone) {
        const title = s.title === 'أخرى' ? (s.custom_title || 'أخرى') : s.title;
        list.push({ label: `${title}: ${s.name || 'بدون اسم'} (${s.phone || '-'})`, name: s.name || office.office_name, phone: s.phone || '' });
      }
    });
    if (list.length === 0 && office?.phones?.length > 0) {
      list.push({ label: `${office.contact_person || office.office_name} (${office.phones[0]})`, name: office.contact_person || office.office_name, phone: office.phones[0] });
    }
    return list;
  };

  const handleGenerateDispatch = async () => {
    if (!sendOffice || selectedPropIds.length === 0) return;
    const recipients = getOfficeRecipients(sendOffice);
    const chosen = recipientKey !== '' ? recipients[Number(recipientKey)] : null;
    const res = await apiFetch(`/api/offices/${sendOffice.id}/send-properties`, {
      method: 'POST',
      body: JSON.stringify({
        property_ids: selectedPropIds,
        recipient_name: chosen?.name || sendOffice.office_name,
        recipient_phone: chosen?.phone || '',
      }),
    });
    setGeneratedDispatch({
      message_text: res.message_text,
      recipient_phone: res.recipient_phone,
    });
    loadAll();
  };

  const filteredPropsForSend = properties.filter((p) => {
    if (p.followup_status !== 'available' && p.followup_status !== 'negotiating') return false;
    if (propTypeFilter && p.property_type !== propTypeFilter) return false;
    if (propAreaFilter && !String(p.area || '').includes(propAreaFilter.trim())) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-emerald-950 flex items-center gap-2">
            <Building className="w-5 h-5 text-emerald-700" />
            المكاتب المتعاونة والوسطاء
          </h1>
          <p className="text-xs text-slate-500">إدارة قائمة المكاتب المتعاونة وموظفيها، وقائمة الوسطاء الخارجيين</p>
        </div>
        {activeTab === 'offices' && (
        <button
          type="button"
          onClick={() => (showForm && !editingId ? setShowForm(false) : openNewForm())}
          className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
        >
          <Plus className="w-4 h-4" />
          إضافة مكتب متعاون
        </button>
        )}
      </div>

      {/* Two Lists Tabs: المكاتب المتعاونة / الوسطاء الخارجيون */}
      <div className="flex flex-wrap gap-2 border-b border-emerald-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('offices')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
            activeTab === 'offices' ? 'bg-emerald-900 text-amber-300 shadow-xs' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          المكاتب المتعاونة ({offices.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('external')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
            activeTab === 'external' ? 'bg-emerald-900 text-amber-300 shadow-xs' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          الوسطاء الخارجيون ({externalBrokers.length})
        </button>
      </div>

      {activeTab === 'external' ? (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!extName.trim() || extName.trim().length < 2) {
                setExtError('يرجى إدخال اسم الوسيط الخارجي');
                return;
              }
              const clean = sanitizePhoneInput(extPhone);
              if (clean.length !== 8) {
                setExtError('يجب أن يتكون رقم التلفون من 8 أرقام إنجليزية فقط (لا أكثر ولا أقل)');
                return;
              }
              setExtError('');
              try {
                if (extEditId) {
                  await apiFetch(`/api/reports/external-brokers/${extEditId}`, {
                    method: 'PUT',
                    body: JSON.stringify({ full_name: extName.trim(), phone: clean }),
                  });
                } else {
                  await apiFetch('/api/reports/external-brokers', {
                    method: 'POST',
                    body: JSON.stringify({ full_name: extName.trim(), phone: clean }),
                  });
                }
                setExtEditId(null);
                setExtName('');
                setExtPhone('');
                loadAll();
              } catch (err: any) {
                setExtError(err.message || 'تعذر حفظ الوسيط الخارجي');
              }
            }}
            className="bg-white border border-emerald-200 rounded-2xl p-4 space-y-3 shadow-xs"
          >
            <div className="text-sm font-extrabold text-emerald-950">
              {extEditId ? 'تعديل وسيط خارجي' : 'إضافة وسيط خارجي جديد'}
            </div>
            {extError && <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">{extError}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم الوسيط *</label>
                <input
                  type="text"
                  value={extName}
                  onChange={(e) => setExtName(e.target.value)}
                  placeholder="الاسم الكامل للوسيط"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رقم التلفون (8 أرقام) *</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={8}
                  pattern="\d{8}"
                  value={extPhone}
                  onChange={(e) => setExtPhone(sanitizePhoneInput(e.target.value))}
                  placeholder="99887766"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  dir="ltr"
                  required
                />
              </div>
              <div className="flex gap-2">
                <button type="submit" className="flex-1 bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer">
                  {extEditId ? 'حفظ التعديل' : 'إضافة وسيط'}
                </button>
                {extEditId && (
                  <button type="button" onClick={() => { setExtEditId(null); setExtName(''); setExtPhone(''); }} className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">
                    إلغاء
                  </button>
                )}
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 shadow-xs overflow-hidden">
            {externalBrokers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا يوجد وسطاء خارجيون مسجلون بعد.</div>
            ) : (
              externalBrokers.map((b) => (
                <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{b.full_name}</div>
                    <div className="text-xs text-slate-500 font-mono" dir="ltr">{b.phone || 'بدون رقم'}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => { setExtEditId(b.id); setExtName(b.full_name || ''); setExtPhone(b.phone || ''); }}
                      className="p-2 rounded-xl bg-slate-100 hover:bg-amber-100 text-slate-700"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm('هل تريد حذف هذا الوسيط الخارجي؟')) return;
                        await apiFetch(`/api/reports/external-brokers/${b.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <>

      {/* Search & Filter */}
      <div className="bg-white border border-emerald-100 rounded-2xl p-3 flex flex-wrap items-center gap-2.5 shadow-xs">
        <input
          placeholder="بحث باسم المكتب، العنوان، الموظف، الوسيط، أو رقم الهاتف..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-200 text-xs"
        />
        <select
          value={ratingFilter}
          onChange={(e) => setRatingFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold"
        >
          <option value="">كل التقييمات</option>
          <option value="جاد وموثوق">جاد وموثوق</option>
          <option value="متعاون">متعاون</option>
          <option value="بطيء الاستجابة">بطيء الاستجابة</option>
          <option value="غير متجاوب">غير متجاوب</option>
        </select>
      </div>

      {/* Add / Edit Office Form */}
      {showForm && (
        <form onSubmit={handleSaveOffice} noValidate className="bg-white border-2 border-emerald-300 rounded-2xl p-5 space-y-5 shadow-md">
          <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
            <span className="font-extrabold text-sm text-emerald-950">
              {editingId ? `تعديل بيانات المكتب #${editingId}` : 'إضافة مكتب / وسيط جديد'}
            </span>
            <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          {formError && (
            <div className="bg-rose-50 border border-rose-300 text-rose-800 px-3 py-2 rounded-xl text-xs font-bold">
              {formError}
            </div>
          )}

          {/* 1. Basic Office Info */}
          <div className="space-y-2.5">
            <div className="text-xs font-extrabold text-emerald-900">1. البيانات الأساسية للمكتب</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  اسم المكتب العقاري <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  placeholder="مثال: مكتب الديرة العقاري"
                  value={officeName}
                  onChange={(e) => setOfficeName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">عنوان المكتب</label>
                <input
                  placeholder="المنطقة / الشارع / المبنى"
                  value={officeAddress}
                  onChange={(e) => setOfficeAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">تصنيف القرب من المالك</label>
                <select value={brokerTier} onChange={(e) => setBrokerTier(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold">
                  <option value="مباشر مع المالك">مباشر مع المالك</option>
                  <option value="طرف أول">طرف أول</option>
                  <option value="طرف ثاني">طرف ثاني</option>
                  <option value="طرف ثالث">طرف ثالث</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">تقييم المصداقية</label>
                <select value={credibilityRating} onChange={(e) => setCredibilityRating(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold">
                  <option value="جاد وموثوق">جاد وموثوق</option>
                  <option value="متعاون">متعاون</option>
                  <option value="بطيء الاستجابة">بطيء الاستجابة</option>
                  <option value="غير متجاوب">غير متجاوب</option>
                </select>
              </div>
            </div>
          </div>

          {/* 2. Office Staff (4 Structured Rows) */}
          <div className="space-y-2.5 bg-emerald-50/50 border border-emerald-200 rounded-xl p-3.5">
            <div className="text-xs font-extrabold text-emerald-950">2. طاقم عمل المكتب (4 خانات منظمة)</div>
            <div className="space-y-2">
              {staffSlots.map((slot, idx) => {
                const phoneInvalid = slot.phone && !isValidPhone(slot.phone);
                return (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-white p-2.5 rounded-xl border border-slate-200">
                    <input
                      placeholder={`اسم الموظف #${idx + 1}`}
                      value={slot.name}
                      onChange={(e) => setStaffSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s)))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <select
                      value={slot.title}
                      onChange={(e) => setStaffSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white font-bold"
                    >
                      {JOB_TITLE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                    {slot.title === 'أخرى' ? (
                      <input
                        placeholder="اكتب المسمى المخصص..."
                        value={slot.custom_title}
                        onChange={(e) => setStaffSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, custom_title: e.target.value } : s)))}
                        className="px-2.5 py-1.5 rounded-lg border border-emerald-300 text-xs"
                      />
                    ) : (
                      <div className="hidden sm:flex items-center text-[11px] text-slate-400 px-2">المسمى: {slot.title}</div>
                    )}
                    <div>
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]{8}"
                        maxLength={8}
                        dir="ltr"
                        placeholder="هاتف (اختياري - 8 أرقام)"
                        value={slot.phone}
                        onChange={(e) => setStaffSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, phone: sanitizePhoneInput(e.target.value) } : s)))}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs text-right ${
                          phoneInvalid ? 'border-rose-500 bg-rose-50/40' : 'border-slate-200'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. External Brokers (3 Structured Rows) */}
          <div className="space-y-2.5 bg-[#FBF9F5] border border-[#D4B48E] rounded-xl p-3.5">
            <div className="text-xs font-extrabold text-slate-900">3. الوسطاء المرتبطون / المتعاونون (3 خانات منظمة — رقم التليفون 8 أرقام فقط)</div>
            <div className="space-y-2">
              {brokerSlots.map((slot, idx) => {
                const phoneInvalid = (slot.name.trim() || slot.phone) && !isValidPhone(slot.phone);
                return (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-white p-2.5 rounded-xl border border-slate-200">
                    <input
                      placeholder={`اسم الوسيط #${idx + 1}`}
                      value={slot.name}
                      onChange={(e) => setBrokerSlots((prev) => prev.map((b, i) => (i === idx ? { ...b, name: e.target.value } : b)))}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <div>
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]{8}"
                        maxLength={8}
                        dir="ltr"
                        placeholder="رقم التليفون (8 أرقام إنجليزية فقط)"
                        value={slot.phone}
                        onChange={(e) => setBrokerSlots((prev) => prev.map((b, i) => (i === idx ? { ...b, phone: sanitizePhoneInput(e.target.value) } : b)))}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs text-right ${
                          phoneInvalid ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                        }`}
                      />
                      {phoneInvalid && (
                        <p className="text-[10px] font-bold text-rose-600 mt-0.5">يجب أن يتكون رقم التليفون من 8 أرقام إنجليزية فقط</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editingId ? 'حفظ تعديلات المكتب والوسطاء' : 'حفظ المكتب والوسطاء'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer">
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Offices Directory Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {offices.map((o) => (
          <div key={o.id} className="bg-white border border-emerald-100 rounded-2xl p-4 shadow-sm space-y-3 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-base text-emerald-950">{o.office_name}</h3>
                  {o.office_address && (
                    <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                      {o.office_address}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditForm(o)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    تعديل
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteOffice(o.id, o.office_name)}
                    className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="bg-emerald-50 text-emerald-900 border border-emerald-200 px-2 py-0.5 rounded-full font-bold">
                  {o.broker_tier || 'مباشر مع المالك'}
                </span>
                <span className="bg-[#8D91AC]/15 text-slate-800 px-2 py-0.5 rounded-full font-bold">
                  التقييم: {o.credibility_rating || 'متعاون'}
                </span>
                <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full font-bold">
                  العقارات المشتركة: {o.shared_properties_count || 0}
                </span>
              </div>

              {/* Staff Members */}
              {Array.isArray(o.staff_members) && o.staff_members.length > 0 && (
                <div className="bg-emerald-50/50 border border-emerald-100 rounded-xl p-2.5 space-y-1">
                  <div className="text-[11px] font-extrabold text-emerald-900 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    طاقم عمل المكتب:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {o.staff_members.map((s: any, idx: number) => (
                      <span key={idx} className="bg-white border border-emerald-200 px-2 py-0.5 rounded-lg text-[11px] text-slate-800">
                        <b>{s.name}</b> ({s.title === 'أخرى' ? s.custom_title || 'أخرى' : s.title})
                        {s.phone && <span className="mr-1 font-mono text-emerald-800" dir="ltr">• {s.phone}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* External Brokers */}
              {Array.isArray(o.external_brokers) && o.external_brokers.length > 0 ? (
                <div className="bg-[#FBF9F5] border border-[#D4B48E]/60 rounded-xl p-2.5 space-y-1">
                  <div className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-[#8D91AC]" />
                    الوسطاء المرتبطون:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {o.external_brokers.map((b: any, idx: number) => (
                      <span key={idx} className="bg-white border border-[#D4B48E]/50 px-2 py-0.5 rounded-lg text-[11px] text-slate-800">
                        <b>{b.name}</b> <span className="font-mono text-emerald-800" dir="ltr">({b.phone})</span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                o.phones?.length > 0 && (
                  <div className="text-xs text-slate-500">
                    التواصل: {o.contact_person} (<span dir="ltr">{o.phones.join(' ، ')}</span>)
                  </div>
                )
              )}

              {/* Dispatch History (سجل المتابعة) */}
              {Array.isArray(o.dispatches) && o.dispatches.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1">
                  <div className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#8D91AC]" />
                    سجل المتابعة (آخر العقارات المرسلة إليهم):
                  </div>
                  <div className="space-y-1 max-h-24 overflow-y-auto text-[11px]">
                    {o.dispatches.slice(0, 3).map((d: any) => (
                      <div key={d.id} className="flex items-center justify-between gap-2 text-slate-600">
                        <span>
                          إرسال ({(d.property_codes || []).join('، ')}) ← <b>{d.recipient_name || o.office_name}</b>
                        </span>
                        <span className="text-[10px] text-slate-400" dir="ltr">{String(d.created_at || '').slice(0, 10)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => openSendModal(o)}
              className="w-full bg-[#8D91AC] hover:bg-[#767a96] text-white py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              <Send className="w-3.5 h-3.5" />
              إرسال عقارات للمكتب
            </button>
          </div>
        ))}
      </div>

      {/* Send Office Properties Modal */}
      {sendOffice && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border-2 border-[#D4B48E] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="bg-emerald-900 text-white px-5 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <Send className="w-4 h-4 text-lime-300" />
                <span>إرسال عقارات مكتبنا إلى: {sendOffice.office_name}</span>
              </div>
              <button type="button" onClick={() => setSendOffice(null)} className="text-emerald-200 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {generatedDispatch ? (
              <div className="p-5 space-y-4">
                <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-3 py-2 rounded-xl text-xs font-bold">
                  تم تجهيز العرض الآمن وتوثيق الإرسال في سجل المكتب (بدون كشف أرقام الملاك أو البيانات السرية).
                </div>
                <textarea
                  readOnly
                  rows={9}
                  value={generatedDispatch.message_text}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono"
                />
                <div className="flex flex-wrap gap-2">
                  {generatedDispatch.recipient_phone && (
                    <a
                      href={`https://wa.me/965${generatedDispatch.recipient_phone}?text=${encodeURIComponent(generatedDispatch.message_text)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2"
                    >
                      <MessageCircle className="w-4 h-4" />
                      إرسال عبر واتساب مباشرة ({generatedDispatch.recipient_phone})
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(generatedDispatch.message_text);
                      setCopiedMsg(true);
                      setTimeout(() => setCopiedMsg(false), 2000);
                    }}
                    className="flex-1 bg-[#8D91AC] hover:bg-[#767a96] text-white py-2.5 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedMsg ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copiedMsg ? 'تم نسخ العرض' : 'نسخ العرض'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendOffice(null)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">اختر المستلم من طاقم/وسطاء المكتب:</label>
                  <select
                    value={recipientKey}
                    onChange={(e) => setRecipientKey(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold"
                  >
                    {getOfficeRecipients(sendOffice).map((rec, idx) => (
                      <option key={idx} value={String(idx)}>{rec.label}</option>
                    ))}
                  </select>
                </div>

                {/* Quick Filters */}
                <div className="grid grid-cols-2 gap-2">
                  <input
                    placeholder="فلترة سريعة حسب المنطقة..."
                    value={propAreaFilter}
                    onChange={(e) => setPropAreaFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                  />
                  <select
                    value={propTypeFilter}
                    onChange={(e) => setPropTypeFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="">كل أنواع العقارات</option>
                    {PROPERTY_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>

                {/* Multi-select Properties */}
                <div className="max-h-64 overflow-y-auto space-y-1.5 border border-emerald-100 rounded-xl p-2.5 bg-emerald-50/40">
                  {filteredPropsForSend.length === 0 ? (
                    <div className="text-center text-xs text-slate-400 py-6">لا توجد عقارات متاحة مطابقة للفلتر</div>
                  ) : (
                    filteredPropsForSend.map((p) => {
                      const checked = selectedPropIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs cursor-pointer ${
                            checked ? 'bg-emerald-100 border-emerald-500 font-bold text-emerald-950' : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedPropIds((prev) => (prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]))
                              }
                              className="rounded text-emerald-700"
                            />
                            <span>
                              {p.property_code} — {PROPERTY_TYPE_MAP[p.property_type]?.label} ({p.governorate} / {p.area})
                            </span>
                          </div>
                          <span className="text-emerald-800 font-extrabold">
                            {p.asking_price ? `${Number(p.asking_price).toLocaleString('en-US')} د.ك` : 'على السوم'}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={selectedPropIds.length === 0}
                    onClick={handleGenerateDispatch}
                    className="flex-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
                  >
                    توليد رسالة العرض الآمن ({selectedPropIds.length} عقار)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendOffice(null)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
