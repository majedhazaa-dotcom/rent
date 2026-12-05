import React, { useEffect, useState } from 'react';
import { Send, X, Users, Building, UserCheck, Briefcase, PhoneCall, AlertTriangle, CheckCircle2, History, Search, ExternalLink } from 'lucide-react';
import { apiFetch } from '../api/client';
import { sanitizePhoneInput, isValidKuwaitMobile, isValidKuwaitLandline, KUWAIT_MOBILE_ERROR_MSG } from '../../shared/validationRules';

interface UnifiedDispatchModalProps {
  open: boolean;
  onClose: () => void;
  entityType?: 'property' | 'client_request';
  entityId?: number | null;
  entityCode?: string;
  initialSelection?: {
    officeIds?: number[];
    officePersonKeys?: string[];
    brokerIds?: number[];
    staffIds?: number[];
    groupIds?: number[];
  };
}

export const UnifiedDispatchModal: React.FC<UnifiedDispatchModalProps> = ({
  open,
  onClose,
  entityType: propEntityType,
  entityId: propEntityId,
  entityCode: propEntityCode,
  initialSelection,
}) => {
  const [meta, setMeta] = useState<any>({ groups: [], offices: [], brokers: [], staff: [] });
  const [entityType, setEntityType] = useState<'property' | 'client_request'>(propEntityType || 'property');
  const [entityId, setEntityId] = useState<number | null>(propEntityId || null);
  const [entityCode, setEntityCode] = useState<string>(propEntityCode || '');
  const [entitySearch, setEntitySearch] = useState('');
  const [entityResults, setEntityResults] = useState<any[]>([]);

  const [officeIds, setOfficeIds] = useState<number[]>([]);
  const [officePersonKeys, setOfficePersonKeys] = useState<string[]>([]);
  const [brokerIds, setBrokerIds] = useState<number[]>([]);
  const [staffIds, setStaffIds] = useState<number[]>([]);
  const [groupIds, setGroupIds] = useState<number[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [manualPhones, setManualPhones] = useState<string[]>([]);

  const [includeFields, setIncludeFields] = useState({ price: true, area: true, location: true, specs: true, notes: true });
  const [prepared, setPrepared] = useState<any>(null);
  const [messageText, setMessageText] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<string[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
    setPrepared(null);
    setEntityType(propEntityType || 'property');
    setEntityId(propEntityId || null);
    setEntityCode(propEntityCode || '');
    setOfficeIds(initialSelection?.officeIds || []);
    setOfficePersonKeys(initialSelection?.officePersonKeys || []);
    setBrokerIds(initialSelection?.brokerIds || []);
    setStaffIds(initialSelection?.staffIds || []);
    setGroupIds(initialSelection?.groupIds || []);
    apiFetch('/api/sources/meta').then(setMeta).catch((e: any) => setError(e.message));
  }, [open, propEntityType, propEntityId, propEntityCode]);

  useEffect(() => {
    if (!open || !entityId) { setLogs([]); return; }
    apiFetch(`/api/dispatch/logs/${entityType}/${entityId}`).then(setLogs).catch(() => setLogs([]));
  }, [open, entityType, entityId]);

  useEffect(() => {
    if (!open || propEntityId) return;
    const t = setTimeout(() => {
      apiFetch(`/api/sources/entities/search?kind=${entityType}&q=${encodeURIComponent(entitySearch)}`)
        .then(setEntityResults)
        .catch(() => setEntityResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [open, propEntityId, entityType, entitySearch]);

  if (!open) return null;

  const toggleNum = (list: number[], setList: (v: number[]) => void, id: number) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const toggleStr = (list: string[], setList: (v: string[]) => void, key: string) =>
    setList(list.includes(key) ? list.filter((x) => x !== key) : [...list, key]);

  const addManualPhone = () => {
    const clean = sanitizePhoneInput(manualInput);
    if (!isValidKuwaitMobile(clean)) {
      setError(isValidKuwaitLandline(clean) ? 'الأرقام الأرضية للاتصال فقط وتُستبعد من إرسال الواتساب' : KUWAIT_MOBILE_ERROR_MSG);
      return;
    }
    if (!manualPhones.includes(clean)) setManualPhones([...manualPhones, clean]);
    setManualInput('');
    setError('');
  };

  const handlePrepare = async () => {
    if (!entityId) { setError('يرجى اختيار العقار أو طلب العميل أولاً'); return; }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/dispatch/prepare', {
        method: 'POST',
        body: JSON.stringify({
          entity_type: entityType,
          entity_id: entityId,
          office_ids: officeIds,
          office_person_keys: officePersonKeys,
          broker_ids: brokerIds,
          staff_ids: staffIds,
          group_ids: groupIds,
          manual_phones: manualPhones,
          include_fields: includeFields,
        }),
      });
      setPrepared(res);
      setMessageText(res.message_text || '');
      setSelectedMedia((res.media || []).map((m: any) => m.file_path));
    } catch (e: any) {
      setError(e.message || 'تعذر تجهيز الإرسال');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (confirmed: boolean) => {
    if (!prepared || !prepared.recipients?.length) {
      setError('يرجى اختيار مستلم واحد على الأقل برقم موبايل كويتي صالح');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/dispatch/confirm', {
        method: 'POST',
        body: JSON.stringify({
          entity_type: entityType,
          entity_id: entityId,
          entity_code: prepared.entity_code || entityCode,
          recipients: prepared.recipients,
          selected_group_names: prepared.selected_group_names || [],
          message_text: messageText,
          media_urls: selectedMedia,
          confirmed,
        }),
      });
      setNotice(res.message);
      const refreshedLogs = await apiFetch(`/api/dispatch/logs/${entityType}/${entityId}`);
      setLogs(refreshedLogs);
    } catch (e: any) {
      setError(e.message || 'تعذر تسجيل الإرسال');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3" dir="rtl">
      <div className="bg-white rounded-2xl border border-[#CDD5E0] shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="bg-[#142840] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Send className="w-5 h-5 text-[#D4AD58]" />
            <div>
              <h2 className="font-black text-base">نافذة الإرسال الموحدة — واتساب فيلا</h2>
              <p className="text-[11px] text-[#F3D78D]">
                {entityId ? `${entityType === 'property' ? 'العقار' : 'الطلب'}: ${entityCode || `#${entityId}`}` : 'اختر المستلمين ثم ابحث عن العقار أو الطلب'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {entityId && (
              <button type="button" onClick={() => setShowLogs(!showLogs)} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                <History className="w-3.5 h-3.5 text-[#D4AD58]" /> سجل الإرسال ({logs.length})
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 flex-1 text-xs">
          {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</div>}
          {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" />{notice}</div>}

          {showLogs && (
            <div className="bg-slate-50 border border-[#CDD5E0] rounded-xl p-3 space-y-2">
              <div className="font-black text-[#142840]">سجل الإرسال السابق</div>
              {logs.length === 0 ? <div className="text-slate-500">لا يوجد سجل إرسال سابق لهذا السجل.</div> : logs.map((l) => (
                <div key={l.id} className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1">
                  <div className="flex flex-wrap justify-between gap-2 font-bold">
                    <span>{l.status === 'confirmed' ? '✅ تم تأكيد الإرسال' : '📝 تم التجهيز فقط'} · الموظف: {l.sent_by_name || '—'}</span>
                    <span className="text-slate-500">{String(l.created_at || '').slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  {l.groups?.length > 0 && <div>المجموعات: {l.groups.join('، ')}</div>}
                  <div className="text-slate-600">المستلمون ({l.recipients?.length || 0}): {(l.recipients || []).map((r: any) => `${r.name} (${r.phone})`).join(' · ')}</div>
                </div>
              ))}
            </div>
          )}

          {/* Step 0: Pick entity when launched from Real Estate Sources */}
          {!propEntityId && (
            <div className="bg-[#F8FAFC] border border-[#CDD5E0] rounded-xl p-3 space-y-2">
              <div className="font-black text-[#142840] flex items-center gap-2">
                <Search className="w-4 h-4 text-[#D4AD58]" /> اختيار العقار أو الطلب للإرسال
              </div>
              <div className="flex flex-wrap gap-2">
                <select value={entityType} onChange={(e) => { setEntityType(e.target.value as any); setEntityId(null); setPrepared(null); }} className="px-3 py-1.5 rounded-lg border border-[#CDD5E0] bg-white font-bold">
                  <option value="property">عقار معتمد</option>
                  <option value="client_request">طلب عميل معتمد</option>
                </select>
                <input value={entitySearch} onChange={(e) => setEntitySearch(e.target.value)} placeholder="ابحث بالرمز أو المنطقة..." className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-[#CDD5E0] bg-white" />
              </div>
              <div className="max-h-32 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-1.5">
                {entityResults.map((item) => {
                  const code = entityType === 'property' ? item.property_code : item.request_code;
                  const active = entityId === item.id;
                  return (
                    <button key={item.id} type="button" onClick={() => { setEntityId(item.id); setEntityCode(code || `#${item.id}`); setPrepared(null); }}
                      className={`text-right px-2.5 py-1.5 rounded-lg border cursor-pointer ${active ? 'bg-[#142840] text-white border-[#142840]' : 'bg-white border-slate-200 hover:border-[#D4AD58]'}`}>
                      <span className="font-black">{code || `#${item.id}`}</span> — {entityType === 'property' ? `${item.governorate} / ${item.area}` : (item.all_kuwait ? 'جميع مناطق الكويت' : (item.preferred_areas || []).join('، '))}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 1: Recipients & Groups */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="border border-[#CDD5E0] rounded-xl p-3 space-y-2">
              <div className="font-black text-[#142840] flex items-center gap-1.5"><Users className="w-4 h-4 text-[#D4AD58]" /> المجموعات</div>
              <div className="flex flex-wrap gap-1.5">
                {(meta.groups || []).filter((g: any) => g.is_active !== false).map((g: any) => (
                  <button key={g.id} type="button" onClick={() => toggleNum(groupIds, setGroupIds, g.id)}
                    className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${groupIds.includes(g.id) ? 'bg-[#D4AD58] text-[#142840] border-[#D4AD58]' : 'bg-white border-slate-200'}`}>
                    مجموعة {g.name} ({g.people_count || 0})
                  </button>
                ))}
              </div>

              <div className="font-black text-[#142840] pt-2 flex items-center gap-1.5"><PhoneCall className="w-4 h-4 text-[#D4AD58]" /> إضافة رقم موبايل كويتي يدوياً (8 أرقام)</div>
              <div className="flex gap-1.5">
                <input value={manualInput} onChange={(e) => setManualInput(sanitizePhoneInput(e.target.value))} placeholder="مثال: 99887766" maxLength={8} className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#CDD5E0]" dir="ltr" />
                <button type="button" onClick={addManualPhone} className="px-3 py-1.5 rounded-lg bg-[#142840] text-white font-bold cursor-pointer">إضافة</button>
              </div>
              {manualPhones.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {manualPhones.map((p) => (
                    <span key={p} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 font-bold" dir="ltr">
                      {p} <button type="button" onClick={() => setManualPhones(manualPhones.filter((x) => x !== p))} className="text-red-600 cursor-pointer">×</button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-[#CDD5E0] rounded-xl p-3 space-y-2 max-h-60 overflow-y-auto">
              <div className="font-black text-[#142840] flex items-center gap-1.5"><Building className="w-4 h-4 text-[#D4AD58]" /> المكاتب والأشخاص</div>
              {(meta.offices || []).filter((o: any) => o.is_active !== false).map((o: any) => (
                <div key={o.id} className="border-b border-slate-100 pb-1.5">
                  <label className="flex items-center gap-2 font-bold cursor-pointer">
                    <input type="checkbox" checked={officeIds.includes(o.id)} onChange={() => toggleNum(officeIds, setOfficeIds, o.id)} />
                    <span>{o.office_name}</span>
                    {o.landline_phone && <span className="text-[10px] text-slate-400">(أرضي: {o.landline_phone} — مستبعد من الواتساب)</span>}
                  </label>
                  <div className="pr-5 flex flex-wrap gap-2 mt-1">
                    {(o.staff_members || []).filter((m: any) => m?.is_active !== false).map((m: any) => {
                      const k = `${o.id}:${m.phone}`;
                      return (
                        <label key={k} className="inline-flex items-center gap-1 text-[11px] bg-slate-50 px-2 py-0.5 rounded cursor-pointer">
                          <input type="checkbox" checked={officePersonKeys.includes(k)} onChange={() => toggleStr(officePersonKeys, setOfficePersonKeys, k)} />
                          {m.name} ({m.phone})
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="font-black text-[#142840] pt-1 flex items-center gap-1.5"><UserCheck className="w-4 h-4 text-[#D4AD58]" /> الوسطاء الخارجيون</div>
              <div className="flex flex-wrap gap-2">
                {(meta.brokers || []).filter((b: any) => b.is_active !== false).map((b: any) => (
                  <label key={b.id} className="inline-flex items-center gap-1 bg-slate-50 px-2 py-0.5 rounded cursor-pointer">
                    <input type="checkbox" checked={brokerIds.includes(b.id)} onChange={() => toggleNum(brokerIds, setBrokerIds, b.id)} />
                    {b.full_name} ({b.phone})
                  </label>
                ))}
              </div>
              <div className="font-black text-[#142840] pt-1 flex items-center gap-1.5"><Briefcase className="w-4 h-4 text-[#D4AD58]" /> موظفو فيلا</div>
              <div className="flex flex-wrap gap-2">
                {(meta.staff || []).filter((s: any) => s.is_active !== false).map((s: any) => (
                  <label key={s.id} className="inline-flex items-center gap-1 bg-slate-50 px-2 py-0.5 rounded cursor-pointer">
                    <input type="checkbox" checked={staffIds.includes(s.id)} onChange={() => toggleNum(staffIds, setStaffIds, s.id)} />
                    {s.full_name} ({s.phone})
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Options & Prepare */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-[#CDD5E0] rounded-xl p-3">
            <div className="flex flex-wrap gap-3 font-bold">
              {([['location', 'الموقع'], ['area', 'المساحة'], ['price', 'السعر/الميزانية'], ['specs', 'المواصفات'], ['notes', 'الملاحظات']] as const).map(([k, lbl]) => (
                <label key={k} className="inline-flex items-center gap-1 cursor-pointer">
                  <input type="checkbox" checked={(includeFields as any)[k]} onChange={(e) => setIncludeFields({ ...includeFields, [k]: e.target.checked })} />
                  {lbl}
                </label>
              ))}
            </div>
            <button type="button" disabled={loading || !entityId} onClick={handlePrepare} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer disabled:opacity-50">
              تجهيز الرسالة والمستلمين
            </button>
          </div>

          {/* Prepared Preview */}
          {prepared && (
            <div className="border border-[#D4AD58] bg-[#FFFDF7] rounded-xl p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-black text-[#142840]">عدد المستلمين المؤهلين: {prepared.recipients.length} (بعد استبعاد الأرضي والمكرر)</div>
                {prepared.excluded_landlines?.length > 0 && (
                  <span className="text-amber-700 font-bold">تم استبعاد {prepared.excluded_landlines.length} رقم أرضي</span>
                )}
              </div>

              {prepared.duplicate_warnings?.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold">
                  تنبيه تكرار الإرسال: سبق إرسال هذا السجل إلى: {prepared.duplicate_warnings.map((w: any) => `${w.name} (${w.phone})`).join('، ')} — يمكنك المتابعة لإعادة الإرسال عند الحاجة.
                </div>
              )}

              <textarea value={messageText} onChange={(e) => setMessageText(e.target.value)} rows={6} className="w-full p-2.5 rounded-xl border border-[#CDD5E0] bg-white font-medium" />

              {prepared.media?.length > 0 && (
                <div className="space-y-1">
                  <div className="font-bold text-[#142840]">الصور المحددة للإرسال ({selectedMedia.length}/{prepared.media.length}):</div>
                  <div className="flex flex-wrap gap-2">
                    {prepared.media.map((m: any) => {
                      const on = selectedMedia.includes(m.file_path);
                      return (
                        <button key={m.id} type="button" onClick={() => toggleStr(selectedMedia, setSelectedMedia, m.file_path)}
                          className={`p-1 rounded-lg border cursor-pointer ${on ? 'border-[#D4AD58] ring-2 ring-[#D4AD58]' : 'border-slate-200 opacity-50'}`}>
                          <img src={m.file_path} alt={m.file_name} className="w-14 h-14 object-cover rounded" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="font-bold text-[#142840]">قائمة المستلمين (تُضاف +965 تلقائياً في رابط الواتساب فقط):</div>
                <div className="flex flex-wrap gap-1.5">
                  {prepared.recipients.map((r: any) => (
                    <a key={r.phone} href={`https://wa.me/${r.whatsapp_phone}?text=${encodeURIComponent(messageText)}`} target="_blank" rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                      <ExternalLink className="w-3.5 h-3.5" /> واتساب: {r.name} ({r.phone})
                    </a>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-amber-200">
                <button type="button" disabled={loading} onClick={() => handleConfirm(false)} className="px-3.5 py-2 rounded-xl border border-[#CDD5E0] bg-white font-bold cursor-pointer">
                  حفظ كمسودة إرسال (غير مرسل)
                </button>
                <button type="button" disabled={loading || prepared.recipients.length === 0} onClick={() => handleConfirm(true)} className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black cursor-pointer">
                  تأكيد الإرسال وتسجيل السجل
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
