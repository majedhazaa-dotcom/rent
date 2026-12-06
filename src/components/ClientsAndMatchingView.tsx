import React, { useEffect, useMemo, useState } from 'react';
import {
  Users, Target, Plus, Phone, Sparkles, MessageSquarePlus, MapPin, X, Edit3, Trash2,
  Link2, CheckCircle2, XCircle, Copy, Check, Clock, Image as ImageIcon, Download, Map, List
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { ShareBundleModal } from './ShareBundleModal';
import { BrochureGeneratorModal } from './BrochureGeneratorModal';
import { PropertiesMapView } from './PropertiesMapView';
import { exportClientsToExcel, exportRequestsToExcel } from '../utils/excelExport';
import { OPERATION_TYPES, getOperationLabel, PROPERTY_TYPES, PROPERTY_TYPE_MAP, GOVERNORATES, KUWAIT_LOCATIONS } from '../../shared/constants.js';
import {
  sanitizePhoneInput,
  sanitizeWholeAmountInput,
  formatAmountInput,
  validateClientFields,
  validateClientRequestFields,
  isValidPhone,
  normalizePhone,
} from '../../shared/validationRules.js';
import { parseWhatsappOfferText } from '../../shared/whatsappParser.js';

export const ClientsAndMatchingView: React.FC<{
  onOpenProperty: (id: number) => void;
}> = ({ onOpenProperty }) => {
  const [subTab, setSubTab] = useState<'clients' | 'requests' | 'shared_offers'>('clients');
  const [clients, setClients] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [sharedOffers, setSharedOffers] = useState<any[]>([]);
  const [selectedClient, setSelectedClient] = useState<any | null>(null);
  const [selectedMatches, setSelectedMatches] = useState<Record<number, number[]>>({});
  const [shareTarget, setShareTarget] = useState<{ propertyIds: number[]; clientId?: number; clientName?: string; clientPhone?: string } | null>(null);
  const [brochureMatchProp, setBrochureMatchProp] = useState<any | null>(null);
  const [matchMapReqId, setMatchMapReqId] = useState<Record<number, boolean>>({});
  const [copiedOfferToken, setCopiedOfferToken] = useState<string | null>(null);

  // New / Edit Client Form (without Civil ID)
  const [showNewClient, setShowNewClient] = useState(false);
  const [editingClientId, setEditingClientId] = useState<number | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cType, setCType] = useState('buyer');
  const [cBudgetMin, setCBudgetMin] = useState('');
  const [cBudgetMax, setCBudgetMax] = useState('');
  const [cTouched, setCTouched] = useState<Record<string, boolean>>({});
  const [cShowErrors, setCShowErrors] = useState(false);
  const [cSubmitError, setCSubmitError] = useState('');

  // New Comm Log
  const [commSummary, setCommSummary] = useState('');
  const [commChannel, setCommChannel] = useState('call');

  // New / Edit Request Form (up to 5 preferred areas + clear max budget)
  const [showNewReq, setShowNewReq] = useState(false);
  const [editingReqId, setEditingReqId] = useState<number | null>(null);
  const [rClientId, setRClientId] = useState('');
  const [rClientName, setRClientName] = useState('');
  const [rClientPhone, setRClientPhone] = useState('');
  const [rMatchedClient, setRMatchedClient] = useState<any | null>(null);
  const [rOpType, setROpType] = useState('sale');
  const [rPropType, setRPropType] = useState('villa');
  const [rGov, setRGov] = useState('العاصمة');
  const [rSelectedArea, setRSelectedArea] = useState('');
  const [rAreas, setRAreas] = useState<string[]>([]);
  const [rBudgetMin, setRBudgetMin] = useState('');
  const [rBudgetMax, setRBudgetMax] = useState('');
  const [rMinArea, setRMinArea] = useState('');
  const [rStatus, setRStatus] = useState('active');

  const loadAll = () => {
    apiFetch('/api/clients').then(setClients);
    apiFetch('/api/clients/requests/all').then(setRequests);
    apiFetch('/api/shared-offers').then(setSharedOffers).catch(() => {});
  };

  const toggleMatchSelect = (reqId: number, propId: number) => {
    setSelectedMatches((prev) => {
      const list = prev[reqId] || [];
      const next = list.includes(propId) ? list.filter((id) => id !== propId) : [...list, propId];
      return { ...prev, [reqId]: next };
    });
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openClientDetail = async (id: number) => {
    const detail = await apiFetch(`/api/clients/${id}`);
    setSelectedClient(detail);
  };

  const openNewClientForm = () => {
    setEditingClientId(null);
    setCName(''); setCPhone(''); setCAddress(''); setCType('buyer'); setCBudgetMin(''); setCBudgetMax('');
    setShowNewClient(true);
  };

  const openEditClientForm = (c: any, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingClientId(c.id);
    setCName(c.full_name || '');
    setCPhone(c.phone || '');
    setCAddress(c.address || '');
    setCType(c.client_type || 'buyer');
    setCBudgetMin(c.budget_min ? String(c.budget_min) : '');
    setCBudgetMax(c.budget_max ? String(c.budget_max) : '');
    setShowNewClient(true);
  };

  const clientValidation = useMemo(() => {
    return validateClientFields({
      full_name: cName,
      phone: cPhone,
      address: cAddress,
      budget_min: cBudgetMin,
      budget_max: cBudgetMax,
    });
  }, [cName, cPhone, cAddress, cBudgetMin, cBudgetMax]);
  const isClientFormValid = clientValidation.errors.length === 0;
  const getClientFieldError = (field: string) =>
    (cShowErrors || cTouched[field]) ? clientValidation.fieldErrors[field] : '';

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setCShowErrors(true);
    setCSubmitError('');
    if (!isClientFormValid) {
      setCSubmitError(clientValidation.errors[0]);
      return;
    }
    const payload = {
      full_name: cName,
      phone: cPhone,
      address: cAddress,
      client_type: cType,
      budget_min: cBudgetMin ? Number(cBudgetMin) : null,
      budget_max: cBudgetMax ? Number(cBudgetMax) : null,
    };
    try {
      if (editingClientId) {
        await apiFetch(`/api/clients/${editingClientId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/clients', { method: 'POST', body: JSON.stringify(payload) });
      }
      setEditingClientId(null);
      setCName(''); setCPhone(''); setCAddress(''); setCBudgetMin(''); setCBudgetMax('');
      setCTouched({});
      setCShowErrors(false);
      setShowNewClient(false);
      loadAll();
    } catch (err: any) {
      setCSubmitError(err.message || 'تعذر حفظ بيانات العميل');
    }
  };

  const handleDeleteClient = async (id: number, name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm(`هل أنت متأكد من حذف ملف العميل (${name})؟`)) return;
    await apiFetch(`/api/clients/${id}`, { method: 'DELETE' });
    if (selectedClient?.id === id) setSelectedClient(null);
    loadAll();
  };

  const handleDeleteRequest = async (id: number) => {
    if (!window.confirm(`هل أنت متأكد من حذف الطلب رقم #${id}؟`)) return;
    await apiFetch(`/api/clients/requests/${id}`, { method: 'DELETE' });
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

  const handleAddPreferredArea = (areaName: string) => {
    if (!areaName || rAreas.includes(areaName) || rAreas.length >= 10) return;
    setRAreas([...rAreas, areaName]);
    setRSelectedArea('');
  };

  const handleRemovePreferredArea = (areaName: string) => {
    setRAreas(rAreas.filter((a) => a !== areaName));
  };

  const openNewRequestForm = () => {
    setEditingReqId(null);
    setRClientId('');
    setRClientName('');
    setRClientPhone('');
    setRMatchedClient(null);
    setRTouched({});
    setRShowErrors(false);
    setRSubmitError('');
    setROpType('sale');
    setRPropType('villa');
    setRGov('العاصمة');
    setRSelectedArea('');
    setRAreas([]);
    setRBudgetMin('');
    setRBudgetMax('');
    setRMinArea('');
    setRStatus('active');
    setShowNewReq(true);
  };

  const openEditRequestForm = (req: any) => {
    setEditingReqId(req.id);
    setRClientId(String(req.client_id || ''));
    setRClientName(req.client_name || '');
    setRClientPhone(req.client_phone || '');
    setRMatchedClient(null);
    setRTouched({});
    setRShowErrors(false);
    setRSubmitError('');
    setROpType(req.operation_type);
    setRPropType(req.property_type);
    setRGov((req.preferred_governorates && req.preferred_governorates[0]) || 'العاصمة');
    setRSelectedArea('');
    setRAreas(Array.isArray(req.preferred_areas) ? req.preferred_areas.slice(0, 10) : []);
    setRBudgetMin(req.budget_min ? String(req.budget_min) : '');
    setRBudgetMax(req.budget_max ? String(req.budget_max) : '');
    setRMinArea(req.min_area_sqm ? String(req.min_area_sqm) : '');
    setRStatus(req.status || 'active');
    setShowNewReq(true);
  };

  const [rTouched, setRTouched] = useState<Record<string, boolean>>({});
  const [rShowErrors, setRShowErrors] = useState(false);
  const [rSubmitError, setRSubmitError] = useState('');
  const [rWaText, setRWaText] = useState('');
  const [rWaFilledCount, setRWaFilledCount] = useState(0);

  const handleParseRequestWhatsapp = (textToParse: string) => {
    const { parsed, filledFields } = parseWhatsappOfferText(textToParse);
    if (parsed.operation_type) setROpType(parsed.operation_type);
    if (parsed.property_type) setRPropType(parsed.property_type);
    if (parsed.governorate) setRGov(parsed.governorate);
    if (parsed.area && !rAreas.includes(parsed.area)) {
      setRAreas((prev) => [...prev, parsed.area].slice(0, 10));
    }
    if (parsed.area_sqm) setRMinArea(parsed.area_sqm);
    if (parsed.asking_price) setRBudgetMax(parsed.asking_price);
    if (parsed.phone) setRClientPhone(parsed.phone);
    setRWaFilledCount(filledFields.length);
  };

  // Auto-recognize client by phone number in Requests form
  useEffect(() => {
    if (!showNewReq || !isValidPhone(rClientPhone)) {
      setRMatchedClient(null);
      return;
    }
    const clean = normalizePhone(rClientPhone);
    const localMatch = clients.find((c) => normalizePhone(c.phone) === clean || normalizePhone(c.secondary_phone) === clean);
    if (localMatch) {
      setRMatchedClient(localMatch);
      setRClientName(localMatch.full_name);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      apiFetch(`/api/clients/lookup-by-phone?phone=${encodeURIComponent(clean)}`)
        .then((res) => {
          if (cancelled) return;
          if (res.found && res.client) {
            setRMatchedClient(res.client);
            setRClientName(res.client.full_name);
          } else {
            setRMatchedClient(null);
          }
        })
        .catch(() => {});
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [rClientPhone, showNewReq, clients]);

  const requestValidation = useMemo(() => {
    return validateClientRequestFields(
      {
        client_name: rClientName,
        client_phone: rClientPhone,
        operation_type: rOpType,
        property_type: rPropType,
        preferred_areas: rAreas,
        budget_min: rBudgetMin,
        budget_max: rBudgetMax,
      },
      null
    );
  }, [rClientName, rClientPhone, rOpType, rPropType, rAreas, rBudgetMin, rBudgetMax]);
  const isRequestFormValid = requestValidation.errors.length === 0;
  const getReqFieldError = (field: string) =>
    (rShowErrors || rTouched[field]) ? requestValidation.fieldErrors[field] : '';

  const handleSaveRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setRShowErrors(true);
    setRSubmitError('');
    if (!isRequestFormValid) {
      setRSubmitError(requestValidation.errors[0]);
      return;
    }
    const govsSet = new Set<string>();
    if (rAreas.length > 0) {
      for (const a of rAreas) {
        const gov = GOVERNORATES.find((g) => (KUWAIT_LOCATIONS[g] || []).includes(a));
        if (gov) govsSet.add(gov);
      }
    } else if (rGov) {
      govsSet.add(rGov);
    }

    const payload = {
      client_id: rMatchedClient?.id || (rClientId ? Number(rClientId) : undefined),
      client_name: rClientName.trim(),
      client_phone: normalizePhone(rClientPhone),
      operation_type: rOpType,
      property_type: rPropType,
      preferred_governorates: Array.from(govsSet),
      preferred_areas: rAreas,
      budget_min: rBudgetMin ? Number(rBudgetMin) : null,
      budget_max: rBudgetMax ? Number(rBudgetMax) : null,
      min_area_sqm: rMinArea ? Number(rMinArea) : null,
      status: rStatus,
    };

    try {
      if (editingReqId) {
        await apiFetch(`/api/clients/requests/${editingReqId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/clients/requests', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      setEditingReqId(null);
      setRAreas([]);
      setRBudgetMin('');
      setRBudgetMax('');
      setRMinArea('');
      setRTouched({});
      setRShowErrors(false);
      setShowNewReq(false);
      loadAll();
    } catch (err: any) {
      setRSubmitError(err.message || 'تعذر حفظ الطلب وتشغيل المطابقة');
    }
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
          <button
            onClick={() => setSubTab('shared_offers')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'shared_offers' ? 'bg-[#8D91AC] text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <Link2 className="w-4 h-4" />
            متابعة العروض المرسلة ({sharedOffers.length})
          </button>
        </div>
      </div>

      {subTab === 'clients' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-3">
            <div className="flex justify-between items-center gap-2">
              <span className="text-sm font-bold text-emerald-900">قائمة العملاء</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportClientsToExcel(clients)}
                  className="bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  تصدير Excel
                </button>
                <button
                  onClick={() => (showNewClient && !editingClientId ? setShowNewClient(false) : openNewClientForm())}
                  className="bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  عميل جديد
                </button>
              </div>
            </div>

            {showNewClient && (
              <form onSubmit={handleSaveClient} noValidate className="bg-white border border-emerald-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-3 flex items-center justify-between border-b border-emerald-100 pb-2">
                  <span className="font-extrabold text-xs text-emerald-950">
                    {editingClientId ? `تعديل بيانات العميل #${editingClientId}` : 'إضافة عميل جديد'}
                  </span>
                  <button type="button" onClick={() => { setShowNewClient(false); setEditingClientId(null); }} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {cSubmitError && (
                  <div className="sm:col-span-3 bg-rose-50 border border-rose-300 text-rose-700 px-3 py-2 rounded-xl text-xs font-bold">
                    {cSubmitError}
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">اسم العميل كاملاً <span className="text-rose-600">*</span></label>
                  <input
                    required
                    placeholder="الاسم الثنائي كاملاً (مثال: أحمد العلي)"
                    value={cName}
                    onChange={(e) => { setCTouched((p) => ({ ...p, full_name: true })); setCName(e.target.value); }}
                    onBlur={() => setCTouched((p) => ({ ...p, full_name: true }))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs ${
                      getClientFieldError('full_name') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getClientFieldError('full_name') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getClientFieldError('full_name')}</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">رقم الهاتف <span className="text-rose-600">*</span></label>
                  <input
                    required
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]{8}"
                    dir="ltr"
                    maxLength={8}
                    placeholder="8 أرقام فقط (مثال: 99887766)"
                    value={cPhone}
                    onChange={(e) => { setCTouched((p) => ({ ...p, phone: true })); setCPhone(sanitizePhoneInput(e.target.value)); }}
                    onBlur={() => setCTouched((p) => ({ ...p, phone: true }))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs text-right ${
                      getClientFieldError('phone') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getClientFieldError('phone') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getClientFieldError('phone')}</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">عنوان العميل كاملاً <span className="text-rose-600">*</span></label>
                  <input
                    required
                    placeholder="المحافظة / المنطقة والتفاصيل السكنية"
                    value={cAddress}
                    onChange={(e) => { setCTouched((p) => ({ ...p, address: true })); setCAddress(e.target.value); }}
                    onBlur={() => setCTouched((p) => ({ ...p, address: true }))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs ${
                      getClientFieldError('address') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getClientFieldError('address') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getClientFieldError('address')}</p>
                  )}
                </div>
                <select value={cType} onChange={(e) => setCType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                  <option value="buyer">مشتري</option>
                  <option value="owner">مالك</option>
                  <option value="investor">مستثمر</option>
                  <option value="tenant">مستأجر</option>
                  <option value="both">مالك ومشتري</option>
                </select>
                <div className="sm:col-span-2 flex gap-2">
                  <input type="text" inputMode="numeric" placeholder="أقل ميزانية (د.ك بدون أفلاس)" value={formatAmountInput(cBudgetMin)} onChange={(e) => setCBudgetMin(sanitizeWholeAmountInput(e.target.value))} className="w-1/2 px-2 py-2 rounded-xl border border-slate-200 text-xs" />
                  <input type="text" inputMode="numeric" placeholder="الحد الأعلى للميزانية (د.ك بدون أفلاس)" value={formatAmountInput(cBudgetMax)} onChange={(e) => setCBudgetMax(sanitizeWholeAmountInput(e.target.value))} className="w-1/2 px-2 py-2 rounded-xl border border-slate-200 text-xs" />
                </div>
                {getClientFieldError('budget_max') && (
                  <p className="sm:col-span-3 text-[11px] font-bold text-rose-600">{getClientFieldError('budget_max')}</p>
                )}
                <div className="sm:col-span-3 flex gap-2">
                  <button
                    type="submit"
                    disabled={!isClientFormValid}
                    className="flex-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {editingClientId ? 'حفظ تعديلات العميل' : 'حفظ ملف العميل'}
                  </button>
                  <button type="button" onClick={() => { setShowNewClient(false); setEditingClientId(null); }} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer">
                    إلغاء
                  </button>
                </div>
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
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="font-bold text-sm text-emerald-950">{c.full_name}</div>
                      <div className="text-xs text-slate-500 flex items-center gap-3 mt-1">
                        <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {c.phone}</span>
                        {c.address && <span>• {c.address}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                        عقارات: {c.properties_count} | طلبات: {c.requests_count}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => openEditClientForm(c, e)}
                        className="px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteClient(c.id, c.full_name, e)}
                        className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        حذف
                      </button>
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
                  <button
                    type="button"
                    onClick={() =>
                      setShareTarget({
                        propertyIds: [],
                        clientId: selectedClient.id,
                        clientName: selectedClient.full_name,
                        clientPhone: selectedClient.phone_masked ? '' : selectedClient.phone,
                      })
                    }
                    className="mt-3 w-full bg-[#8D91AC] hover:bg-[#767a96] text-white py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    إرسال مجموعة عقارات كرابط للعميل
                  </button>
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
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => exportRequestsToExcel(requests)}
              className="bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              تصدير الطلبات إلى Excel
            </button>
            <button
              onClick={() => (showNewReq && !editingReqId ? setShowNewReq(false) : openNewRequestForm())}
              className="bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              تسجيل طلب عميل جديد
            </button>
          </div>

          {showNewReq && (
            <form onSubmit={handleSaveRequest} noValidate className="bg-white border border-emerald-200 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-emerald-100 pb-2">
                <span className="font-extrabold text-sm text-emerald-950">
                  {editingReqId ? `تعديل الطلب رقم #${editingReqId}` : 'تسجيل طلب عميل جديد'}
                </span>
                <button type="button" onClick={() => { setShowNewReq(false); setEditingReqId(null); }} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              {rSubmitError && (
                <div className="bg-rose-50 border border-rose-300 text-rose-700 px-3 py-2 rounded-xl text-xs font-bold">
                  {rSubmitError}
                </div>
              )}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-emerald-950">لصق ذكي من الواتساب (تعبئة طلب العميل تلقائياً)</span>
                  {rWaFilledCount > 0 && (
                    <span className="bg-amber-100 text-amber-950 px-2 py-0.5 rounded-full text-[11px] font-bold">
                      تم استخراج {rWaFilledCount} حقل تلقائياً
                    </span>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={2}
                    placeholder="الصق رسالة طلب العميل من الواتساب (مثال: مطلوب بيت في قرطبة مساحة 400م ميزانية 600 ألف...)"
                    value={rWaText}
                    onChange={(e) => setRWaText(e.target.value)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text');
                      if (pasted) setTimeout(() => handleParseRequestWhatsapp(pasted), 50);
                    }}
                    className="flex-1 px-3 py-1.5 rounded-xl border border-emerald-200 bg-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleParseRequestWhatsapp(rWaText)}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                  >
                    تحليل وتعبئة الحقول تلقائياً
                  </button>
                </div>
              </div>
              {(requestValidation.fieldErrors.client_name || requestValidation.fieldErrors.client_phone || requestValidation.fieldErrors.client_address) && (
                <div className="bg-rose-50 border border-rose-300 text-rose-800 px-3 py-2 rounded-xl text-xs font-bold space-y-0.5">
                  {requestValidation.fieldErrors.client_name && <div>• {requestValidation.fieldErrors.client_name}</div>}
                  {requestValidation.fieldErrors.client_phone && <div>• {requestValidation.fieldErrors.client_phone}</div>}
                  {requestValidation.fieldErrors.client_address && <div>• {requestValidation.fieldErrors.client_address}</div>}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">رقم الهاتف <span className="text-rose-600">*</span></label>
                  <input
                    required
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]{8}"
                    dir="ltr"
                    maxLength={8}
                    placeholder="8 أرقام فقط (مثال: 99887766)"
                    value={rClientPhone}
                    onChange={(e) => { setRTouched((p) => ({ ...p, client_phone: true })); setRClientPhone(sanitizePhoneInput(e.target.value)); }}
                    onBlur={() => setRTouched((p) => ({ ...p, client_phone: true }))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs text-right bg-white ${
                      getReqFieldError('client_phone') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getReqFieldError('client_phone') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getReqFieldError('client_phone')}</p>
                  )}
                  {rMatchedClient && (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1">تم التعرف على العميل مسجل مسبقاً</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">اسم العميل <span className="text-rose-600">*</span></label>
                  <input
                    required
                    placeholder="الاسم الثنائي كاملاً (مثال: خالد العتيبي)"
                    value={rClientName}
                    onChange={(e) => { setRTouched((p) => ({ ...p, client_name: true })); setRClientName(e.target.value); }}
                    onBlur={() => setRTouched((p) => ({ ...p, client_name: true }))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs bg-white ${
                      getReqFieldError('client_name') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getReqFieldError('client_name') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getReqFieldError('client_name')}</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">نوع العملية</label>
                  <select value={rOpType} onChange={(e) => setROpType(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white">
                    {OPERATION_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    {(rOpType === 'buy' || rOpType === 'other') && (
                      <option value={rOpType}>{getOperationLabel(rOpType)} (سجل سابق)</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">نوع العقار المطلوب</label>
                  <select value={rPropType} onChange={(e) => setRPropType(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white">
                    {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">أقل مساحة مطلوبة (م²)</label>
                  <input type="number" placeholder="مثال: 400" value={rMinArea} onChange={(e) => setRMinArea(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                </div>
              </div>

              {/* Up to 10 Preferred Areas */}
              <div className={`bg-emerald-50/70 border rounded-xl p-3 space-y-2.5 ${
                getReqFieldError('preferred_areas') ? 'border-rose-500 ring-1 ring-rose-300' : 'border-emerald-200'
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-700" />
                    المناطق المرغوبة للبحث (بحد أقصى 10 مناطق) <span className="text-rose-600">*</span>
                  </span>
                  <span className="text-[11px] font-bold text-emerald-800 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                    {rAreas.length} / 10 مناطق
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={rGov}
                    onChange={(e) => { setRGov(e.target.value); setRSelectedArea(''); }}
                    className="px-3 py-2 rounded-xl border border-emerald-200 text-xs bg-white"
                  >
                    {GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                  <select
                    value={rSelectedArea}
                    disabled={rAreas.length >= 10}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRSelectedArea(val);
                      if (val) handleAddPreferredArea(val);
                    }}
                    className="px-3 py-2 rounded-xl border border-emerald-200 text-xs bg-white disabled:opacity-50"
                  >
                    <option value="">{rAreas.length >= 10 ? 'تم الوصول للحد الأقصى (10 مناطق)' : '-- اختر منطقة لإضافتها --'}</option>
                    {(KUWAIT_LOCATIONS[rGov] || []).map((a) => (
                      <option key={a} value={a} disabled={rAreas.includes(a)}>{a}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!rSelectedArea || rAreas.length >= 10}
                    onClick={() => handleAddPreferredArea(rSelectedArea)}
                    className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    + إضافة المنطقة
                  </button>
                </div>
                {rAreas.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {rAreas.map((areaName) => (
                      <span
                        key={areaName}
                        className="inline-flex items-center gap-1.5 bg-emerald-700 text-white text-xs font-bold px-2.5 py-1 rounded-lg"
                      >
                        {areaName}
                        <button
                          type="button"
                          onClick={() => handleRemovePreferredArea(areaName)}
                          className="hover:text-amber-200 cursor-pointer"
                          title="إزالة المنطقة"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Max Budget & Min Budget */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {rOpType === 'rent'
                      ? 'الحد الأدنى للإيجار الشهري (د.ك بدون أفلاس - اختياري)'
                      : rOpType === 'exchange'
                      ? 'الحد الأدنى لفرق البدل / القيمة (د.ك بدون أفلاس - اختياري)'
                      : 'الحد الأدنى للمبلغ (د.ك بدون أفلاس - اختياري)'}
                  </label>
                  <input type="text" inputMode="numeric" placeholder={rOpType === 'rent' ? 'مثال: 600' : 'مثال: 300,000'} value={formatAmountInput(rBudgetMin)} onChange={(e) => setRBudgetMin(sanitizeWholeAmountInput(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-emerald-900 mb-1">
                    {rOpType === 'rent'
                      ? 'الحد الأعلى للإيجار الشهري المطلوب (د.ك بدون أفلاس)'
                      : rOpType === 'exchange'
                      ? 'الحد الأعلى لقيمة البدل / الميزانية (د.ك بدون أفلاس)'
                      : 'الحد الأعلى لمبلغ العقار المطلوب (د.ك بدون أفلاس)'}{' '}
                    <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    inputMode="numeric"
                    placeholder="مثال: 550,000"
                    value={formatAmountInput(rBudgetMax)}
                    onChange={(e) => { setRTouched((p) => ({ ...p, budget_max: true })); setRBudgetMax(sanitizeWholeAmountInput(e.target.value)); }}
                    onBlur={() => setRTouched((p) => ({ ...p, budget_max: true }))}
                    className={`w-full px-3 py-2 rounded-xl border-2 text-xs font-extrabold text-emerald-950 ${
                      getReqFieldError('budget_max') ? 'border-rose-500 bg-rose-50/40' : 'border-emerald-400 bg-emerald-50/40'
                    }`}
                  />
                  {getReqFieldError('budget_max') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getReqFieldError('budget_max')}</p>
                  )}
                </div>
              </div>

              {!isRequestFormValid && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-xl text-[11px] font-bold">
                  لتفعيل «تشغيل المطابقة الذكية»: {requestValidation.errors[0]}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={!isRequestFormValid}
                  className="flex-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {editingReqId ? 'حفظ تعديلات الطلب وإعادة المطابقة' : 'حفظ الطلب وتشغيل المطابقة الذكية'}
                </button>
                {editingReqId && (
                  <button
                    type="button"
                    onClick={() => { setShowNewReq(false); setEditingReqId(null); }}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                  >
                    إلغاء التعديل
                  </button>
                )}
              </div>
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
                    <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-2">
                      <span>
                        المطلوب: {getOperationLabel(req.operation_type)}{' '}
                        {PROPERTY_TYPE_MAP[req.property_type]?.label}
                      </span>
                      {req.preferred_areas?.length > 0 ? (
                        <span className="bg-emerald-50 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                          المناطق ({req.preferred_areas.length}): {req.preferred_areas.join('، ')}
                        </span>
                      ) : (
                        <span>• {req.preferred_governorates?.join('، ')}</span>
                      )}
                      {req.budget_max && (
                        <span className="bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md font-extrabold">
                          الحد الأعلى للمبلغ: {Number(req.budget_max).toLocaleString('en-US')} د.ك
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setShareTarget({
                          propertyIds: (selectedMatches[req.id]?.length || 0) > 0
                            ? selectedMatches[req.id]
                            : (req.matches || []).map((m: any) => m.id),
                          clientId: req.client_id,
                          clientName: req.client_name,
                          clientPhone: req.phone_masked ? '' : req.client_phone,
                        })
                      }
                      className="bg-[#8D91AC] hover:bg-[#767a96] text-white px-3 py-1 rounded-full text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      إرسال مجموعة عقارات كرابط
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditRequestForm(req)}
                      className="bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      تعديل الطلب
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRequest(req.id)}
                      className="bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف
                    </button>
                    <span className="bg-emerald-100 text-emerald-900 px-3 py-1 rounded-full text-xs font-extrabold flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                      {req.matches_count} عقار مطابق
                    </span>
                    {req.matches?.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setMatchMapReqId((p) => ({ ...p, [req.id]: !p[req.id] }))}
                        className="bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        {matchMapReqId[req.id] ? <List className="w-3.5 h-3.5" /> : <Map className="w-3.5 h-3.5" />}
                        {matchMapReqId[req.id] ? 'عرض القائمة' : 'عرض الخريطة'}
                      </button>
                    )}
                  </div>
                </div>

                {req.matches?.length > 0 && matchMapReqId[req.id] && (
                  <PropertiesMapView
                    properties={req.matches}
                    selectedIds={selectedMatches[req.id] || []}
                    onToggleSelect={(pid) => toggleMatchSelect(req.id, pid)}
                    onOpenProperty={onOpenProperty}
                    onShareSelected={(ids) =>
                      setShareTarget({
                        propertyIds: ids,
                        clientId: req.client_id,
                        clientName: req.client_name,
                        clientPhone: req.client_phone,
                      })
                    }
                  />
                )}

                {req.matches?.length > 0 && !matchMapReqId[req.id] && (
                  <div className="space-y-2.5 pt-2 border-t border-emerald-50">
                    {(selectedMatches[req.id]?.length || 0) > 0 && (
                      <div className="flex items-center justify-between bg-[#F4EFE6] border border-[#D4B48E] rounded-xl px-3 py-2">
                        <span className="text-xs font-bold text-slate-800">
                          تم تحديد {selectedMatches[req.id].length} عقار للإرسال للعميل ({req.client_name})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setShareTarget({
                              propertyIds: selectedMatches[req.id],
                              clientId: req.client_id,
                              clientName: req.client_name,
                              clientPhone: req.client_phone,
                            })
                          }
                          className="bg-[#8D91AC] hover:bg-[#767a96] text-white px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          إرسال المختارة عبر رابط
                        </button>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {req.matches.map((m: any) => {
                        const isChecked = (selectedMatches[req.id] || []).includes(m.id);
                        return (
                          <div
                            key={m.id}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                              isChecked ? 'bg-[#FBF9F5] border-[#8D91AC] ring-1 ring-[#8D91AC]' : 'bg-emerald-50/60 border-emerald-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleMatchSelect(req.id, m.id)}
                              title="تحديد للإرسال عبر رابط"
                              className="w-4 h-4 rounded text-[#8D91AC] cursor-pointer shrink-0"
                            />
                            <div onClick={() => onOpenProperty(m.id)} className="cursor-pointer flex-1">
                              <div className="font-bold text-xs text-emerald-950">
                                {m.property_code} — {m.governorate} / {m.area}
                              </div>
                              <div className="text-[11px] text-slate-600">
                                {m.area_sqm ? `${m.area_sqm} م² • ` : ''}
                                {m.asking_price ? `${Number(m.asking_price).toLocaleString('en-US')} د.ك` : ''}
                              </div>
                              <div className="text-[10px] text-emerald-700 mt-0.5">{m.match_reasons?.join(' • ')}</div>
                              {m.over_circulated && (
                                <div className="text-[10px] font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded mt-1 inline-block">
                                  تنبيه سوقي: عقار متداول بكثرة (معروض لدى {m.over_circulated.brokers_count} وسطاء)
                                </div>
                              )}
                            </div>
                            <div className="flex flex-col items-end gap-1.5 shrink-0">
                              <span className="bg-emerald-700 text-white text-xs font-extrabold px-2.5 py-0.5 rounded-lg">
                                {m.match_score}%
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const full = await apiFetch(`/api/properties/${m.id}`);
                                  setBrochureMatchProp(full);
                                }}
                                className="bg-[#D4B48E]/30 hover:bg-[#D4B48E]/50 text-slate-900 text-[10px] font-bold px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                              >
                                <ImageIcon className="w-3 h-3" />
                                بروشور
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch('/api/reports/appointments', {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      property_id: m.id,
                                      client_id: req.client_id,
                                      title: `طلب تنسيق معاينة: ${m.property_code} للعميل ${req.client_name}`,
                                      appointment_type: 'viewing',
                                      scheduled_at: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
                                    }),
                                  });
                                  window.alert(`تم إرسال طلب تنسيق معاينة للعقار ${m.property_code}`);
                                }}
                                className="bg-[#8D91AC] hover:bg-[#767a96] text-white text-[10px] font-bold px-2 py-1 rounded-lg cursor-pointer"
                              >
                                طلب تنسيق معاينة
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'shared_offers' && (
        <div className="space-y-4">
          {sharedOffers.length === 0 ? (
            <div className="bg-white border border-emerald-100 rounded-2xl p-8 text-center text-sm text-slate-500">
              لم يتم إرسال أي روابط عروض للعملاء بعد. يمكنك تحديد عقار أو عدة عقارات من سجل العقارات أو نتائج المطابقة والضغط على «إرسال للعميل عبر رابط».
            </div>
          ) : (
            sharedOffers.map((offer) => {
              const interestedItems = (offer.items || []).filter((i: any) => i.response_status === 'interested');
              const rejectedItems = (offer.items || []).filter((i: any) => i.response_status === 'not_interested');
              const pendingItems = (offer.items || []).filter((i: any) => i.response_status === 'pending');
              const offerUrl = `${window.location.origin}/?offer=${offer.token}`;
              const statusBadge = offer.status === 'responded'
                ? { label: 'تم الرد', cls: 'bg-emerald-100 text-emerald-900' }
                : offer.status === 'opened'
                  ? { label: 'تم الفتح', cls: 'bg-amber-100 text-amber-900' }
                  : { label: 'قيد الانتظار', cls: 'bg-slate-100 text-slate-700' };

              return (
                <div key={offer.id} className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-emerald-950">{offer.client_name}</span>
                        <span className="text-xs font-bold text-slate-500" dir="ltr">({offer.client_phone})</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${statusBadge.cls}`}>
                          {statusBadge.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap gap-3">
                        {offer.title && <span>العنوان: {offer.title}</span>}
                        <span>الموظف: {offer.employee_name}</span>
                        <span>إجمالي العقارات: {offer.total_items}</span>
                        <span className="text-emerald-700 font-bold">مهتم: {offer.interested_count}</span>
                        <span className="text-rose-700 font-bold">مرفوض: {offer.not_interested_count}</span>
                        <span>بانتظار الرد: {offer.pending_count}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(offerUrl);
                          setCopiedOfferToken(offer.token);
                          setTimeout(() => setCopiedOfferToken(null), 2000);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        {copiedOfferToken === offer.token ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedOfferToken === offer.token ? 'تم النسخ' : 'نسخ الرابط'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm('هل تريد حذف سجل هذا العرض؟')) return;
                          await apiFetch(`/api/shared-offers/${offer.id}`, { method: 'DELETE' });
                          loadAll();
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Interested Properties (Green Highlight) */}
                  {interestedItems.length > 0 && (
                    <div className="bg-emerald-50/80 border border-emerald-300 rounded-xl p-3 space-y-2">
                      <div className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        عقارات أبدى العميل اهتمامه بها ({interestedItems.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {interestedItems.map((it: any) => (
                          <div
                            key={it.id}
                            onClick={() => onOpenProperty(it.property_id)}
                            className="bg-white border border-emerald-200 rounded-xl p-2.5 cursor-pointer hover:border-emerald-500 flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-extrabold text-xs text-emerald-950">
                                {it.property_code || `#${it.property_id}`} — {PROPERTY_TYPE_MAP[it.property_type]?.label}
                              </div>
                              <div className="text-[11px] text-slate-600">
                                {it.governorate} / {it.area} {it.area_sqm ? `• ${it.area_sqm} م²` : ''}
                              </div>
                            </div>
                            <span className="bg-emerald-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                              مهتم
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Rejected Properties with Reasons */}
                  {rejectedItems.length > 0 && (
                    <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3 space-y-2">
                      <div className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                        <XCircle className="w-4 h-4 text-rose-600" />
                        عقارات مرفوضة وأسباب الرفض ({rejectedItems.length})
                      </div>
                      <div className="space-y-2">
                        {rejectedItems.map((it: any) => (
                          <div key={it.id} className="bg-white border border-rose-200 rounded-xl p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span
                                onClick={() => onOpenProperty(it.property_id)}
                                className="font-extrabold text-xs text-slate-900 cursor-pointer hover:underline"
                              >
                                {it.property_code || `#${it.property_id}`} — {PROPERTY_TYPE_MAP[it.property_type]?.label} ({it.governorate} / {it.area})
                              </span>
                              <span className="bg-rose-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                                غير مهتم
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(it.rejection_reasons || []).map((r: string) => (
                                <span key={r} className="bg-rose-50 border border-rose-200 text-rose-800 px-2 py-0.5 rounded-lg text-[11px] font-bold">
                                  {r}
                                </span>
                              ))}
                            </div>
                            {it.client_note && (
                              <div className="text-[11px] text-slate-600">ملاحظة العميل: {it.client_note}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Pending Properties */}
                  {pendingItems.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 pt-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>بانتظار رد العميل على:</span>
                      {pendingItems.map((it: any) => (
                        <span key={it.id} className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-bold">
                          {it.property_code || `#${it.property_id}`} ({it.area})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {shareTarget && (
        <ShareBundleModal
          propertyIds={shareTarget.propertyIds}
          initialClientId={shareTarget.clientId}
          initialClientName={shareTarget.clientName}
          initialClientPhone={shareTarget.clientPhone}
          onClose={() => setShareTarget(null)}
          onCreated={() => {
            setSelectedMatches({});
            loadAll();
          }}
        />
      )}

      {brochureMatchProp && (
        <BrochureGeneratorModal
          property={brochureMatchProp}
          user={null}
          onClose={() => setBrochureMatchProp(null)}
        />
      )}
    </div>
  );
};
