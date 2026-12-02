import React, { useEffect, useState } from 'react';
import { Briefcase, Handshake, Plus, CheckCircle2, Edit3, Trash2, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { sanitizePhoneInput, sanitizeWholeAmountInput, formatAmountInput } from '../../shared/validationRules.js';

export const OfficesAndDealsView: React.FC<{ user?: any }> = ({ user }) => {
  const isAdmin = user?.role === 'admin';
  const [subTab, setSubTab] = useState<'deals' | 'offices'>('deals');
  const [deals, setDeals] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [properties, setProperties] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);

  // New / Edit Office Form
  const [showNewOffice, setShowNewOffice] = useState(false);
  const [editingOfficeId, setEditingOfficeId] = useState<number | null>(null);
  const [oName, setOName] = useState('');
  const [oContact, setOContact] = useState('');
  const [oPhones, setOPhones] = useState('');
  const [oAreas, setOAreas] = useState('');
  const [oSplit, setOSplit] = useState('50');
  const [oTier, setOTier] = useState('مباشر مع المالك');
  const [oRating, setORating] = useState('متعاون');
  const [officeSearch, setOfficeSearch] = useState('');
  const [officeRatingFilter, setOfficeRatingFilter] = useState('');

  // New / Edit Deal Form
  const [showNewDeal, setShowNewDeal] = useState(false);
  const [editingDealId, setEditingDealId] = useState<number | null>(null);
  const [dPropId, setDPropId] = useState('');
  const [dClientId, setDClientId] = useState('');
  const [dOfficeId, setDOfficeId] = useState('');
  const [dType, setDType] = useState('sale');
  const [dValue, setDValue] = useState('');
  const [dRate, setDRate] = useState('1.0');
  const [dCoopSplit, setDCoopSplit] = useState('50');
  const [dMarkClosed, setDMarkClosed] = useState(true);

  const loadAll = () => {
    apiFetch('/api/deals').then(setDeals);
    const qs = new URLSearchParams({
      ...(officeSearch.trim() ? { search: officeSearch.trim() } : {}),
      ...(officeRatingFilter ? { rating: officeRatingFilter } : {}),
    });
    apiFetch(`/api/offices?${qs.toString()}`).then(setOffices);
    apiFetch('/api/properties?is_draft=0').then(setProperties);
    apiFetch('/api/clients').then(setClients);
  };

  useEffect(() => {
    loadAll();
  }, [officeSearch, officeRatingFilter]);

  const openNewOfficeForm = () => {
    setEditingOfficeId(null);
    setOName(''); setOContact(''); setOPhones(''); setOAreas(''); setOSplit('50');
    setOTier('مباشر مع المالك'); setORating('متعاون');
    setShowNewOffice(true);
  };

  const openEditOfficeForm = (o: any) => {
    setEditingOfficeId(o.id);
    setOName(o.office_name || '');
    setOContact(o.contact_person || '');
    setOPhones(Array.isArray(o.phones) ? o.phones[0] || '' : '');
    setOAreas(Array.isArray(o.covered_areas) ? o.covered_areas.join('، ') : '');
    setOSplit(String(o.default_commission_split ?? 50));
    setOTier(o.broker_tier || 'مباشر مع المالك');
    setORating(o.credibility_rating || 'متعاون');
    setShowNewOffice(true);
  };

  const handleSaveOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      office_name: oName,
      contact_person: oContact,
      phones: oPhones,
      covered_areas: oAreas,
      default_commission_split: Number(oSplit),
      broker_tier: oTier,
      credibility_rating: oRating,
    };
    if (editingOfficeId) {
      await apiFetch(`/api/offices/${editingOfficeId}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await apiFetch('/api/offices', { method: 'POST', body: JSON.stringify(payload) });
    }
    setEditingOfficeId(null);
    setOName(''); setOContact(''); setOPhones(''); setOAreas('');
    setShowNewOffice(false);
    loadAll();
  };

  const handleDeleteOffice = async (id: number, name: string) => {
    if (!window.confirm(`هل أنت متأكد من حذف المكتب المتعاون (${name})؟`)) return;
    await apiFetch(`/api/offices/${id}`, { method: 'DELETE' });
    loadAll();
  };

  const openNewDealForm = () => {
    setEditingDealId(null);
    setDPropId(''); setDClientId(''); setDOfficeId(''); setDType('sale'); setDValue(''); setDRate('1.0'); setDCoopSplit('50');
    setShowNewDeal(true);
  };

  const openEditDealForm = (d: any) => {
    setEditingDealId(d.id);
    setDPropId(String(d.property_id));
    setDClientId(String(d.client_id));
    setDOfficeId(d.cooperating_office_id ? String(d.cooperating_office_id) : '');
    setDType(d.deal_type || 'sale');
    setDValue(String(Math.round(Number(d.deal_value || 0))));
    setDRate(String(d.commission_rate ?? '1.0'));
    setDCoopSplit('50');
    setShowNewDeal(true);
  };

  const handleSaveDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      property_id: Number(dPropId),
      client_id: Number(dClientId),
      cooperating_office_id: dOfficeId ? Number(dOfficeId) : null,
      deal_type: dType,
      deal_value: Number(dValue),
      commission_rate: Number(dRate),
      cooperating_office_split_percent: dOfficeId ? Number(dCoopSplit) : 0,
      mark_property_closed: dMarkClosed,
    };
    if (editingDealId) {
      await apiFetch(`/api/deals/${editingDealId}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await apiFetch('/api/deals', { method: 'POST', body: JSON.stringify(payload) });
    }
    setEditingDealId(null);
    setShowNewDeal(false);
    setDValue('');
    loadAll();
  };

  const handleDeleteDeal = async (id: number, num: string) => {
    if (!window.confirm(`هل أنت متأكد من حذف الصفقة (${num})؟`)) return;
    await apiFetch(`/api/deals/${id}`, { method: 'DELETE' });
    loadAll();
  };

  const handleToggleCommissionStatus = async (id: number, current: string) => {
    if (!isAdmin) return;
    const next = current === 'collected' ? 'pending' : 'collected';
    await apiFetch(`/api/deals/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ commission_status: next }),
    });
    loadAll();
  };

  const handleApproveDeal = async (id: number, approval_status: 'approved' | 'rejected') => {
    await apiFetch(`/api/deals/${id}/approve`, {
      method: 'PATCH',
      body: JSON.stringify({ approval_status }),
    });
    loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-emerald-950">الصفقات والعمولات والمكاتب المتعاونة</h1>
          <p className="text-xs text-slate-500">حساب العمولات تلقائياً وتوزيعها بين المكتب والموظف والمكتب المتعاون</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setSubTab('deals')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'deals' ? 'bg-emerald-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <Handshake className="w-4 h-4" />
            الصفقات والعمولات ({deals.length})
          </button>
          <button
            onClick={() => setSubTab('offices')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'offices' ? 'bg-emerald-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <Briefcase className="w-4 h-4" />
            المكاتب المتعاونة ({offices.length})
          </button>
        </div>
      </div>

      {subTab === 'deals' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => (showNewDeal && !editingDealId ? setShowNewDeal(false) : openNewDealForm())}
              className="bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              تسجيل صفقة جديدة
            </button>
          </div>

          {showNewDeal && (
            <form onSubmit={handleSaveDeal} className="bg-white border border-emerald-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-3 flex items-center justify-between border-b border-emerald-100 pb-2">
                <span className="font-extrabold text-xs text-emerald-950">
                  {editingDealId ? `تعديل الصفقة #${editingDealId}` : 'تسجيل صفقة جديدة'}
                </span>
                <button type="button" onClick={() => { setShowNewDeal(false); setEditingDealId(null); }} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <select required value={dPropId} onChange={(e) => setDPropId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="">-- اختر العقار * --</option>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.property_code} - {p.area}</option>)}
              </select>
              <select required value={dClientId} onChange={(e) => setDClientId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="">-- اختر العميل * --</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
              </select>
              <select value={dOfficeId} onChange={(e) => setDOfficeId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="">-- بدون مكتب متعاون (مباشر) --</option>
                {offices.map((o) => <option key={o.id} value={o.id}>{o.office_name}</option>)}
              </select>
              <input required type="text" inputMode="numeric" placeholder="قيمة الصفقة (د.ك بدون أفلاس) *" value={formatAmountInput(dValue)} onChange={(e) => setDValue(sanitizeWholeAmountInput(e.target.value))} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input required type="number" step="0.1" placeholder="نسبة العمولة (%)" value={dRate} onChange={(e) => setDRate(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              {dOfficeId ? (
                <input type="number" placeholder="حصة المكتب المتعاون (%)" value={dCoopSplit} onChange={(e) => setDCoopSplit(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              ) : (
                <select value={dType} onChange={(e) => setDType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                  <option value="sale">بيع</option>
                  <option value="rent">إيجار</option>
                </select>
              )}
              {!editingDealId && (
                <label className="sm:col-span-3 inline-flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input type="checkbox" checked={dMarkClosed} onChange={(e) => setDMarkClosed(e.target.checked)} />
                  تحديث حالة العقار تلقائياً إلى مباع / مؤجر
                </label>
              )}
              <div className="sm:col-span-3 flex gap-2">
                <button type="submit" className="flex-1 bg-emerald-700 text-white py-2 rounded-xl text-xs font-bold cursor-pointer">
                  {editingDealId ? 'حفظ تعديلات الصفقة' : 'اعتماد الصفقة وحساب العمولات'}
                </button>
                <button type="button" onClick={() => { setShowNewDeal(false); setEditingDealId(null); }} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer">
                  إلغاء
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {deals.map((d) => (
              <div key={d.id} className="bg-white border border-emerald-100 rounded-2xl p-4 shadow-sm">
                <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                  <div>
                    <span className="bg-emerald-800 text-white text-xs font-extrabold px-2.5 py-1 rounded-lg ml-2">
                      {d.deal_number}
                    </span>
                    <span className="font-bold text-sm text-emerald-950">
                      {d.property_code} ({d.area}) — العميل: {d.client_name}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                      d.approval_status === 'approved'
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-amber-50 text-amber-900 border border-amber-200'
                    }`}>
                      {d.approval_status === 'approved' ? 'معتمد من المدير' : 'بانتظار اعتماد المدير'}
                    </span>
                    {isAdmin && d.approval_status !== 'approved' && (
                      <button
                        onClick={() => handleApproveDeal(d.id, 'approved')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                      >
                        اعتماد الصفقة
                      </button>
                    )}
                    <button
                      onClick={() => handleToggleCommissionStatus(d.id, d.commission_status)}
                      disabled={!isAdmin}
                      className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 ${
                        isAdmin ? 'cursor-pointer' : 'opacity-75 cursor-not-allowed'
                      } ${
                        d.commission_status === 'collected'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {d.commission_status === 'collected' ? 'عمولة محصلة' : 'قيد التحصيل'}
                    </button>
                    <button
                      onClick={() => openEditDealForm(d)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      تعديل
                    </button>
                    <button
                      onClick={() => handleDeleteDeal(d.id, d.deal_number)}
                      className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-emerald-50/60 p-3 rounded-xl text-xs">
                  <div>
                    <span className="text-slate-500 block">قيمة الصفقة</span>
                    <span className="font-extrabold text-slate-800">{Number(d.deal_value).toLocaleString('en-US')} د.ك</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">إجمالي العمولة ({d.commission_rate}%)</span>
                    <span className="font-extrabold text-emerald-900">{Number(d.total_commission).toLocaleString('en-US')} د.ك</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">حصة مكتب فيلا</span>
                    <span className="font-bold text-emerald-800">
                      {d.office_share !== null && d.office_share !== undefined
                        ? `${Number(d.office_share).toLocaleString('en-US')} د.ك`
                        : 'محجوب'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">حصة الموظف ({d.employee_name})</span>
                    <span className="font-bold text-emerald-800">{Number(d.employee_share).toLocaleString('en-US')} د.ك</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">المكتب المتعاون</span>
                    <span className="font-bold text-amber-800">
                      {d.cooperating_office_name ? `${d.cooperating_office_name} (${Number(d.cooperating_office_share).toLocaleString('en-US')} د.ك)` : 'لا يوجد'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'offices' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <input
                placeholder="بحث باسم المكتب / الوسيط أو الهاتف..."
                value={officeSearch}
                onChange={(e) => setOfficeSearch(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white w-64"
              />
              <select
                value={officeRatingFilter}
                onChange={(e) => setOfficeRatingFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold"
              >
                <option value="">كل التقييمات</option>
                <option value="جاد وموثوق">جاد وموثوق</option>
                <option value="متعاون">متعاون</option>
                <option value="بطيء الاستجابة">بطيء الاستجابة</option>
                <option value="غير متجاوب">غير متجاوب</option>
              </select>
            </div>
            <button
              onClick={() => (showNewOffice && !editingOfficeId ? setShowNewOffice(false) : openNewOfficeForm())}
              className="bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              إضافة مكتب متعاون
            </button>
          </div>

          {showNewOffice && (
            <form onSubmit={handleSaveOffice} className="bg-white border border-emerald-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-3 flex items-center justify-between border-b border-emerald-100 pb-2">
                <span className="font-extrabold text-xs text-emerald-950">
                  {editingOfficeId ? `تعديل بيانات المكتب #${editingOfficeId}` : 'إضافة مكتب متعاون جديد'}
                </span>
                <button type="button" onClick={() => { setShowNewOffice(false); setEditingOfficeId(null); }} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input required minLength={2} placeholder="اسم المكتب العقاري (حرفين على الأقل) *" value={oName} onChange={(e) => setOName(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input required minLength={2} placeholder="اسم الوسيط (حرفين على الأقل) *" value={oContact} onChange={(e) => setOContact(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input required type="tel" inputMode="numeric" pattern="\d{8}" maxLength={8} title="رقم الهاتف يجب أن يكون 8 أرقام فقط" placeholder="رقم الهاتف (8 أرقام) *" value={oPhones} onChange={(e) => setOPhones(sanitizePhoneInput(e.target.value))} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input placeholder="المناطق التي يغطيها (مفصولة بفاصلة)" value={oAreas} onChange={(e) => setOAreas(e.target.value)} className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input type="number" placeholder="نسبة تقسيم العمولة الافتراضية (%)" value={oSplit} onChange={(e) => setOSplit(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <select value={oTier} onChange={(e) => setOTier(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold">
                <option value="مباشر مع المالك">مباشر مع المالك</option>
                <option value="طرف أول">طرف أول</option>
                <option value="طرف ثاني">طرف ثاني</option>
                <option value="طرف ثالث">طرف ثالث</option>
              </select>
              <select value={oRating} onChange={(e) => setORating(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold">
                <option value="جاد وموثوق">جاد وموثوق</option>
                <option value="متعاون">متعاون</option>
                <option value="بطيء الاستجابة">بطيء الاستجابة</option>
                <option value="غير متجاوب">غير متجاوب</option>
              </select>
              <div className="sm:col-span-3 flex gap-2">
                <button type="submit" className="flex-1 bg-emerald-700 text-white py-2 rounded-xl text-xs font-bold cursor-pointer">
                  {editingOfficeId ? 'حفظ تعديلات المكتب' : 'حفظ المكتب المتعاون'}
                </button>
                <button type="button" onClick={() => { setShowNewOffice(false); setEditingOfficeId(null); }} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer">
                  إلغاء
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {offices.map((o) => (
              <div key={o.id} className="bg-white border border-emerald-100 rounded-2xl p-4 shadow-sm">
                <div className="flex justify-between items-start mb-2 gap-2">
                  <div>
                    <div className="font-extrabold text-sm text-emerald-950">{o.office_name}</div>
                    <div className="text-xs text-slate-600">الوسيط: {o.contact_person}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => openEditOfficeForm(o)}
                      className="px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      تعديل
                    </button>
                    <button
                      onClick={() => handleDeleteOffice(o.id, o.office_name)}
                      className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      حذف
                    </button>
                  </div>
                </div>
                <div className="text-xs text-slate-500 space-y-1">
                  <div className="flex flex-wrap gap-1.5 mb-1">
                    <span className="bg-emerald-50 text-emerald-900 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                      {o.broker_tier || 'مباشر مع المالك'}
                    </span>
                    <span className="bg-[#8D91AC]/15 text-slate-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                      التقييم: {o.credibility_rating || 'متعاون'}
                    </span>
                    <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full text-[10px] font-bold">
                      العقارات: {o.shared_properties_count || 0}
                    </span>
                  </div>
                  <div>الهواتف: <span dir="ltr">{o.phones?.join(' ، ')}</span></div>
                  <div>المناطق المغطاة: {o.covered_areas?.join(' ، ')}</div>
                  <div className="text-emerald-800 font-bold">اتفاقية التقسيم الافتراضية: {o.default_commission_split}%</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
