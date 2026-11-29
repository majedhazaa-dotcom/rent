import React, { useEffect, useState } from 'react';
import { Users, Target, Plus, Phone, Sparkles, MessageSquarePlus } from 'lucide-react';
import { apiFetch } from '../api/client';
import { OPERATION_TYPES, PROPERTY_TYPES, PROPERTY_TYPE_MAP, GOVERNORATES, KUWAIT_LOCATIONS } from '../../shared/constants.js';

export const ClientsAndMatchingView: React.FC<{
  onOpenProperty: (id: number) => void;
}> = ({ onOpenProperty }) => {
  const [subTab, setSubTab] = useState<'clients' | 'requests'>('clients');
  const [clients, setClients] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [selectedClient, setSelectedClient] = useState<any | null>(null);

  // New Client Form
  const [showNewClient, setShowNewClient] = useState(false);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cCivilId, setCCivilId] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cType, setCType] = useState('buyer');
  const [cBudgetMin, setCBudgetMin] = useState('');
  const [cBudgetMax, setCBudgetMax] = useState('');

  // New Comm Log
  const [commSummary, setCommSummary] = useState('');
  const [commChannel, setCommChannel] = useState('call');

  // New Request Form
  const [showNewReq, setShowNewReq] = useState(false);
  const [rClientId, setRClientId] = useState('');
  const [rOpType, setROpType] = useState('buy');
  const [rPropType, setRPropType] = useState('villa');
  const [rGov, setRGov] = useState('العاصمة');
  const [rArea, setRArea] = useState('');
  const [rBudgetMin, setRBudgetMin] = useState('');
  const [rBudgetMax, setRBudgetMax] = useState('');
  const [rMinArea, setRMinArea] = useState('');

  const loadAll = () => {
    apiFetch('/api/clients').then(setClients);
    apiFetch('/api/clients/requests/all').then(setRequests);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openClientDetail = async (id: number) => {
    const detail = await apiFetch(`/api/clients/${id}`);
    setSelectedClient(detail);
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/clients', {
      method: 'POST',
      body: JSON.stringify({
        full_name: cName,
        phone: cPhone,
        civil_id: cCivilId,
        address: cAddress,
        client_type: cType,
        budget_min: cBudgetMin ? Number(cBudgetMin) : null,
        budget_max: cBudgetMax ? Number(cBudgetMax) : null,
      }),
    });
    setCName(''); setCPhone(''); setCCivilId(''); setCAddress('');
    setShowNewClient(false);
    loadAll();
  };

  const handleAddComm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient || !commSummary) return;
    await apiFetch(`/api/clients/${selectedClient.id}/communications`, {
      method: 'POST',
      body: JSON.stringify({ channel: commChannel, summary: commSummary }),
    });
    setCommSummary('');
    openClientDetail(selectedClient.id);
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/clients/requests', {
      method: 'POST',
      body: JSON.stringify({
        client_id: Number(rClientId),
        operation_type: rOpType,
        property_type: rPropType,
        preferred_governorates: rGov ? [rGov] : [],
        preferred_areas: rArea ? [rArea] : [],
        budget_min: rBudgetMin ? Number(rBudgetMin) : null,
        budget_max: rBudgetMax ? Number(rBudgetMax) : null,
        min_area_sqm: rMinArea ? Number(rMinArea) : null,
      }),
    });
    setShowNewReq(false);
    loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-emerald-950">العملاء والطلبات والمطابقة الذكية</h1>
          <p className="text-xs text-slate-500">إدارة ملفات العملاء، سجل التواصل، ومحرك المطابقة التلقائي مع العقارات المتاحة</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setSubTab('clients')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'clients' ? 'bg-emerald-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <Users className="w-4 h-4" />
            ملفات العملاء ({clients.length})
          </button>
          <button
            onClick={() => setSubTab('requests')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'requests' ? 'bg-emerald-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <Target className="w-4 h-4" />
            الطلبات والمطابقة ({requests.length})
          </button>
        </div>
      </div>

      {subTab === 'clients' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-sm font-bold text-emerald-900">قائمة العملاء</span>
              <button
                onClick={() => setShowNewClient(!showNewClient)}
                className="bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                عميل جديد
              </button>
            </div>

            {showNewClient && (
              <form onSubmit={handleCreateClient} className="bg-white border border-emerald-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="الاسم الكامل *" value={cName} onChange={(e) => setCName(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                <input required placeholder="رقم الهاتف *" value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                <input placeholder="الرقم المدني / الهوية" value={cCivilId} onChange={(e) => setCCivilId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                <input placeholder="العنوان" value={cAddress} onChange={(e) => setCAddress(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                <select value={cType} onChange={(e) => setCType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                  <option value="buyer">مشتري</option>
                  <option value="owner">مالك</option>
                  <option value="investor">مستثمر</option>
                  <option value="tenant">مستأجر</option>
                  <option value="both">مالك ومشتري</option>
                </select>
                <div className="flex gap-2">
                  <input type="number" placeholder="أقل ميزانية" value={cBudgetMin} onChange={(e) => setCBudgetMin(e.target.value)} className="w-1/2 px-2 py-2 rounded-xl border border-slate-200 text-xs" />
                  <input type="number" placeholder="أعلى ميزانية" value={cBudgetMax} onChange={(e) => setCBudgetMax(e.target.value)} className="w-1/2 px-2 py-2 rounded-xl border border-slate-200 text-xs" />
                </div>
                <button type="submit" className="sm:col-span-3 bg-emerald-700 text-white py-2 rounded-xl text-xs font-bold cursor-pointer">
                  حفظ ملف العميل
                </button>
              </form>
            )}

            <div className="space-y-2.5">
              {clients.map((c) => (
                <div
                  key={c.id}
                  onClick={() => openClientDetail(c.id)}
                  className={`bg-white border rounded-2xl p-4 cursor-pointer transition ${
                    selectedClient?.id === c.id ? 'border-emerald-600 ring-2 ring-emerald-100' : 'border-emerald-100 hover:border-emerald-300'
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="font-bold text-sm text-emerald-950">{c.full_name}</div>
                      <div className="text-xs text-slate-500 flex items-center gap-3 mt-1">
                        <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {c.phone}</span>
                        {c.civil_id && <span>المدني: {c.civil_id}</span>}
                      </div>
                    </div>
                    <div className="text-left text-[11px]">
                      <span className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                        عقارات: {c.properties_count} | طلبات: {c.requests_count}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Client Detail & Comm Log */}
          <div className="bg-white border border-emerald-100 rounded-2xl p-4 h-fit">
            {!selectedClient ? (
              <div className="text-center text-xs text-slate-400 py-12">اختر عميلاً لعرض ملفه وسجل التواصل</div>
            ) : (
              <div className="space-y-4">
                <div>
                  <h3 className="font-extrabold text-emerald-950 text-base">{selectedClient.full_name}</h3>
                  <div className="text-xs text-slate-500 mt-1 space-y-0.5">
                    <div>الهاتف: {selectedClient.phone}</div>
                    <div>العنوان: {selectedClient.address || '-'}</div>
                    {(selectedClient.budget_min || selectedClient.budget_max) && (
                      <div className="text-emerald-800 font-bold">
                        الميزانية: {Number(selectedClient.budget_min || 0).toLocaleString('en-US')} - {Number(selectedClient.budget_max || 0).toLocaleString('en-US')} د.ك
                      </div>
                    )}
                  </div>
                </div>

                <form onSubmit={handleAddComm} className="bg-emerald-50/70 p-3 rounded-xl space-y-2">
                  <div className="text-xs font-bold text-emerald-900 flex items-center gap-1">
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    تسجيل تواصل جديد
                  </div>
                  <select value={commChannel} onChange={(e) => setCommChannel(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-emerald-200 text-xs bg-white">
                    <option value="call">اتصال هاتفي</option>
                    <option value="whatsapp">واتساب</option>
                    <option value="meeting">اجتماع بالمكتب</option>
                    <option value="viewing">معاينة ميدانية</option>
                  </select>
                  <textarea
                    rows={2}
                    required
                    value={commSummary}
                    onChange={(e) => setCommSummary(e.target.value)}
                    placeholder="ملخص التواصل..."
                    className="w-full px-2 py-1.5 rounded-lg border border-emerald-200 text-xs bg-white"
                  />
                  <button type="submit" className="w-full bg-emerald-700 text-white py-1.5 rounded-lg text-xs font-bold cursor-pointer">
                    حفظ في السجل
                  </button>
                </form>

                <div>
                  <div className="text-xs font-bold text-slate-700 mb-2">سجل التواصل</div>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {selectedClient.communications?.map((cm: any) => (
                      <div key={cm.id} className="bg-slate-50 p-2.5 rounded-xl text-xs">
                        <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                          <span>{cm.user_name}</span>
                          <span>{cm.contact_date}</span>
                        </div>
                        <div className="text-slate-700">{cm.summary}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'requests' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowNewReq(!showNewReq)}
              className="bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              تسجيل طلب عميل جديد
            </button>
          </div>

          {showNewReq && (
            <form onSubmit={handleCreateRequest} className="bg-white border border-emerald-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select required value={rClientId} onChange={(e) => setRClientId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="">-- اختر العميل * --</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
              </select>
              <select value={rOpType} onChange={(e) => setROpType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                {OPERATION_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <select value={rPropType} onChange={(e) => setRPropType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <select value={rGov} onChange={(e) => { setRGov(e.target.value); setRArea(''); }} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                {GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              <select value={rArea} onChange={(e) => setRArea(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="">كل مناطق المحافظة</option>
                {(KUWAIT_LOCATIONS[rGov] || []).map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <input type="number" placeholder="أقل ميزانية (د.ك)" value={rBudgetMin} onChange={(e) => setRBudgetMin(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input type="number" placeholder="أعلى ميزانية (د.ك)" value={rBudgetMax} onChange={(e) => setRBudgetMax(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input type="number" placeholder="أقل مساحة (م²)" value={rMinArea} onChange={(e) => setRMinArea(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <button type="submit" className="sm:col-span-4 bg-emerald-700 text-white py-2 rounded-xl text-xs font-bold cursor-pointer">
                حفظ الطلب وتشغيل المطابقة الذكية
              </button>
            </form>
          )}

          <div className="space-y-4">
            {requests.map((req) => (
              <div key={req.id} className="bg-white border border-emerald-100 rounded-2xl p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <div className="font-extrabold text-sm text-emerald-950">
                      طلب العميل: {req.client_name} ({req.client_phone})
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      المطلوب: {OPERATION_TYPES.find((o) => o.value === req.operation_type)?.label}{' '}
                      {PROPERTY_TYPE_MAP[req.property_type]?.label} •{' '}
                      {req.preferred_governorates?.join('، ')} {req.preferred_areas?.length ? `(${req.preferred_areas.join('، ')})` : ''}
                      {req.budget_max ? ` • حتى ${Number(req.budget_max).toLocaleString('en-US')} د.ك` : ''}
                    </div>
                  </div>
                  <span className="bg-emerald-100 text-emerald-900 px-3 py-1 rounded-full text-xs font-extrabold flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                    {req.matches_count} عقار مطابق
                  </span>
                </div>

                {req.matches?.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-emerald-50">
                    {req.matches.map((m: any) => (
                      <div
                        key={m.id}
                        onClick={() => onOpenProperty(m.id)}
                        className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 hover:bg-emerald-50 cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <div className="font-bold text-xs text-emerald-950">
                            {m.property_code} — {m.governorate} / {m.area}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {m.area_sqm ? `${m.area_sqm} م² • ` : ''}
                            {m.asking_price ? `${Number(m.asking_price).toLocaleString('en-US')} د.ك` : ''}
                          </div>
                          <div className="text-[10px] text-emerald-700 mt-0.5">{m.match_reasons?.join(' • ')}</div>
                        </div>
                        <span className="bg-emerald-700 text-white text-xs font-extrabold px-2.5 py-1 rounded-lg">
                          {m.match_score}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
