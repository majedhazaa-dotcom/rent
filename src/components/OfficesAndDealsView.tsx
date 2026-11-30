import React, { useEffect, useState } from 'react';
import { Briefcase, Handshake, Plus, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../api/client';
import { sanitizePhoneInput, sanitizeWholeAmountInput } from '../../shared/validationRules.js';

export const OfficesAndDealsView: React.FC = () => {
  const [subTab, setSubTab] = useState<'deals' | 'offices'>('deals');
  const [deals, setDeals] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [properties, setProperties] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);

  // New Office Form
  const [showNewOffice, setShowNewOffice] = useState(false);
  const [oName, setOName] = useState('');
  const [oContact, setOContact] = useState('');
  const [oPhones, setOPhones] = useState('');
  const [oAreas, setOAreas] = useState('');
  const [oSplit, setOSplit] = useState('50');

  // New Deal Form
  const [showNewDeal, setShowNewDeal] = useState(false);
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
    apiFetch('/api/offices').then(setOffices);
    apiFetch('/api/properties?is_draft=0').then(setProperties);
    apiFetch('/api/clients').then(setClients);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/offices', {
      method: 'POST',
      body: JSON.stringify({
        office_name: oName,
        contact_person: oContact,
        phones: oPhones,
        covered_areas: oAreas,
        default_commission_split: Number(oSplit),
      }),
    });
    setOName(''); setOContact(''); setOPhones(''); setOAreas('');
    setShowNewOffice(false);
    loadAll();
  };

  const handleCreateDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/deals', {
      method: 'POST',
      body: JSON.stringify({
        property_id: Number(dPropId),
        client_id: Number(dClientId),
        cooperating_office_id: dOfficeId ? Number(dOfficeId) : null,
        deal_type: dType,
        deal_value: Number(dValue),
        commission_rate: Number(dRate),
        cooperating_office_split_percent: dOfficeId ? Number(dCoopSplit) : 0,
        mark_property_closed: dMarkClosed,
      }),
    });
    setShowNewDeal(false);
    setDValue('');
    loadAll();
  };

  const handleToggleCommissionStatus = async (id: number, current: string) => {
    const next = current === 'collected' ? 'pending' : 'collected';
    await apiFetch(`/api/deals/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ commission_status: next }),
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
              onClick={() => setShowNewDeal(!showNewDeal)}
              className="bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              تسجيل صفقة جديدة
            </button>
          </div>

          {showNewDeal && (
            <form onSubmit={handleCreateDeal} className="bg-white border border-emerald-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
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
              <input required type="text" inputMode="numeric" placeholder="قيمة الصفقة (د.ك بدون أفلاس) *" value={dValue} onChange={(e) => setDValue(sanitizeWholeAmountInput(e.target.value))} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input required type="number" step="0.1" placeholder="نسبة العمولة (%)" value={dRate} onChange={(e) => setDRate(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              {dOfficeId ? (
                <input type="number" placeholder="حصة المكتب المتعاون (%)" value={dCoopSplit} onChange={(e) => setDCoopSplit(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              ) : (
                <select value={dType} onChange={(e) => setDType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                  <option value="sale">بيع</option>
                  <option value="rent">إيجار</option>
                </select>
              )}
              <label className="sm:col-span-3 inline-flex items-center gap-2 text-xs font-bold text-slate-700">
                <input type="checkbox" checked={dMarkClosed} onChange={(e) => setDMarkClosed(e.target.checked)} />
                تحديث حالة العقار تلقائياً إلى مباع / مؤجر
              </label>
              <button type="submit" className="sm:col-span-3 bg-emerald-700 text-white py-2 rounded-xl text-xs font-bold cursor-pointer">
                اعتماد الصفقة وحساب العمولات
              </button>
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
                  <button
                    onClick={() => handleToggleCommissionStatus(d.id, d.commission_status)}
                    className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1 ${
                      d.commission_status === 'collected'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {d.commission_status === 'collected' ? 'عمولة محصلة' : 'قيد التحصيل (اضغط للتحصيل)'}
                  </button>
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
                    <span className="font-bold text-emerald-800">{Number(d.office_share).toLocaleString('en-US')} د.ك</span>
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
          <div className="flex justify-end">
            <button
              onClick={() => setShowNewOffice(!showNewOffice)}
              className="bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              إضافة مكتب متعاون
            </button>
          </div>

          {showNewOffice && (
            <form onSubmit={handleCreateOffice} className="bg-white border border-emerald-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input required minLength={2} placeholder="اسم المكتب العقاري (حرفين على الأقل) *" value={oName} onChange={(e) => setOName(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input required minLength={2} placeholder="اسم الوسيط (حرفين على الأقل) *" value={oContact} onChange={(e) => setOContact(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input required type="tel" inputMode="numeric" pattern="\d{8}" maxLength={8} title="رقم الهاتف يجب أن يكون 8 أرقام فقط" placeholder="رقم الهاتف (8 أرقام) *" value={oPhones} onChange={(e) => setOPhones(sanitizePhoneInput(e.target.value))} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input placeholder="المناطق التي يغطيها (مفصولة بفاصلة)" value={oAreas} onChange={(e) => setOAreas(e.target.value)} className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input type="number" placeholder="نسبة تقسيم العمولة الافتراضية (%)" value={oSplit} onChange={(e) => setOSplit(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <button type="submit" className="sm:col-span-3 bg-emerald-700 text-white py-2 rounded-xl text-xs font-bold cursor-pointer">
                حفظ المكتب المتعاون
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {offices.map((o) => (
              <div key={o.id} className="bg-white border border-emerald-100 rounded-2xl p-4 shadow-sm">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <div className="font-extrabold text-sm text-emerald-950">{o.office_name}</div>
                    <div className="text-xs text-slate-600">الوسيط: {o.contact_person}</div>
                  </div>
                  <span className="bg-emerald-50 text-emerald-800 text-[11px] font-bold px-2.5 py-1 rounded-lg">
                    عروض مشتركة: {o.shared_properties_count}
                  </span>
                </div>
                <div className="text-xs text-slate-500 space-y-1">
                  <div>الهواتف: {o.phones?.join(' ، ')}</div>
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
