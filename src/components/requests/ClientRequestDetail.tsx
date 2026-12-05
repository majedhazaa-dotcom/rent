import React, { useEffect, useState } from 'react';
import {
  X, CheckCircle2, XCircle, AlertTriangle, Phone, MessageCircle, Send, History, Printer, Megaphone,
  RefreshCw, UserCheck, Link2, ThumbsUp, ThumbsDown, Eye, CalendarClock, Building2,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { REQUEST_STATUSES, approvalStatusLabel } from '../../../shared/requestRules.js';
import {
  CARD_HDR_NAVY, INPUT_CLS, LABEL_CLS, BTN_NAVY, BTN_GOLD, BTN_LIGHT, STATUS_BADGE, APPROVAL_BADGE,
  fmtNum, fmtDate, budgetText, areaRangeText, areasText, typeLabel, printRequestText,
} from './requestUi';
import { UnifiedDispatchModal } from '../UnifiedDispatchModal';

interface Props {
  requestId: number;
  meta: any;
  propertyTypes: { value: string; label: string }[];
  initialTab?: DetailTab;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (id: number) => void;
  onCopy: (id: number) => void;
  onOpenProperty?: (id: number) => void;
}

export type DetailTab = 'card' | 'matches' | 'presented' | 'followups' | 'history' | 'actions';

const FEEDBACK_LABEL: Record<string, string> = { liked: 'أعجبني', disliked: 'لم يعجبني', wants_viewing: 'يرغب بالمعاينة' };
const ENTRY_LABEL: Record<string, string> = { call: 'مكالمة', whatsapp: 'واتساب', meeting: 'اجتماع', followup: 'متابعة', note: 'ملاحظة' };

export const ClientRequestDetail: React.FC<Props> = ({ requestId, meta, propertyTypes, initialTab = 'card', onClose, onChanged, onEdit, onCopy, onOpenProperty }) => {
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [r, setR] = useState<any>(null);
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [cardFilter, setCardFilter] = useState<string>('');

  // action form states
  const [statusNext, setStatusNext] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [approvalNote, setApprovalNote] = useState('');
  const [fu, setFu] = useState({ entry_type: 'call', summary: '', result: '', delivery_confirmed: false, next_followup_date: '' });
  const [transferTo, setTransferTo] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [fulfil, setFulfil] = useState({ property_code: '', fulfilled_date: new Date().toISOString().slice(0, 10), fulfilled_price: '', deal_id: '' });

  const load = () => apiFetch(`/api/client-requests/${requestId}`).then(setR).catch((e) => setMsg({ ok: false, text: e.message }));
  useEffect(() => { load(); }, [requestId]);

  const run = async (fn: () => Promise<any>, after?: () => void) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fn();
      setMsg({ ok: true, text: res?.message || 'تم' });
      after?.();
      await load();
      onChanged();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message || 'تعذر تنفيذ الإجراء' });
    } finally {
      setBusy(false);
    }
  };

  const share = async (kind: 'whatsapp' | 'circular' | 'print') => {
    try {
      const res = await apiFetch(`/api/client-requests/${requestId}/share?kind=${kind === 'circular' ? 'circular' : 'whatsapp'}`);
      if (kind === 'print') printRequestText(`طلب عميل ${r?.request_code || ''}`, res.text);
      else if (kind === 'circular') {
        await navigator.clipboard.writeText(res.text).catch(() => {});
        setMsg({ ok: true, text: 'تم إنشاء نص التعميم ونسخه (بدون بيانات العميل ودون إرسال تلقائي لأي جهة)' });
      } else window.open(`https://wa.me/?text=${encodeURIComponent(res.text)}`, '_blank', 'noopener,noreferrer');
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const presentProperty = async (propertyId: number, confirmRepeat = false) => {
    setMsg(null);
    try {
      const res = await apiFetch(`/api/client-requests/${requestId}/presented`, {
        method: 'POST',
        body: JSON.stringify({ property_id: propertyId, channel: 'whatsapp', delivery_confirmed: false, confirm_repeat: confirmRepeat }),
      });
      setMsg({ ok: true, text: res.message });
      await load();
      onChanged();
    } catch (e: any) {
      if (e.status === 409 && window.confirm(`${e.message}\nهل تريد تسجيل عرضه مرة أخرى؟`)) return presentProperty(propertyId, true);
      if (e.status !== 409) setMsg({ ok: false, text: e.message });
    }
  };

  if (!r) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center">
        <div className="bg-white rounded-2xl p-8 font-bold text-[#142840]">{msg?.text || 'جاري التحميل...'}</div>
      </div>
    );
  }

  const isManager = Boolean(meta?.is_manager);
  const isPartner = Boolean(meta?.is_office_partner);
  const closed = ['fulfilled', 'cancelled', 'closed'].includes(r.status);
  const presentedIds = new Set((r.presented || []).map((p: any) => p.property_id));
  const latestFeedback = new Map<number, string>();
  for (const p of r.presented || []) if (!latestFeedback.has(p.property_id)) latestFeedback.set(p.property_id, p.feedback || '');

  const cardItems: { key: string; label: string; value: any; tab: DetailTab }[] = [
    { key: 'matches', label: 'العقارات المطابقة', value: r.card.matches, tab: 'matches' },
    { key: 'presented', label: 'المعروضة على العميل', value: r.card.presented, tab: 'presented' },
    { key: 'not_presented', label: 'لم تعرض بعد', value: r.card.not_presented, tab: 'matches' },
    { key: 'liked', label: 'أعجبت العميل', value: r.card.liked, tab: 'presented' },
    { key: 'disliked', label: 'لم تعجبه', value: r.card.disliked, tab: 'presented' },
    { key: 'wants_viewing', label: 'بانتظار المعاينة', value: r.card.wants_viewing, tab: 'presented' },
    { key: 'communications', label: 'سجل التواصل', value: r.card.communications, tab: 'followups' },
    { key: 'followups', label: 'سجل المتابعة', value: r.card.followups, tab: 'followups' },
    { key: 'history', label: 'سجل التعديلات', value: r.card.history, tab: 'history' },
  ];

  const matchesShown = (r.matches || []).filter((m: any) => cardFilter !== 'not_presented' || !presentedIds.has(m.id));
  const presentedShown = (r.presented || []).filter((p: any) => !['liked', 'disliked', 'wants_viewing'].includes(cardFilter) || (latestFeedback.get(p.property_id) === cardFilter && p.feedback === cardFilter));

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-3 sm:p-6 overflow-y-auto" dir="rtl">
      <div className="bg-white rounded-2xl border-2 border-[#D4AD58] w-full max-w-5xl overflow-hidden">
        <div className={CARD_HDR_NAVY}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-black text-sm">بطاقة متابعة الطلب</span>
            <span className="px-2 py-0.5 rounded-full bg-[#F3D78D] text-[#142840] text-xs font-black" dir="ltr">{r.request_code || 'مسودة'}</span>
            <span className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${STATUS_BADGE[r.status] || ''}`}>{r.status_label}</span>
            <span className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${APPROVAL_BADGE[r.approval_status] || ''}`}>{approvalStatusLabel(r.approval_status)}</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-white/10"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 space-y-4">
          {msg && (
            <div className={`p-2.5 rounded-xl text-xs font-bold border ${msg.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>{msg.text}</div>
          )}
          {r.needs_followup && (
            <div className="p-2.5 rounded-xl text-xs font-bold border bg-amber-50 border-amber-300 text-amber-900 flex flex-wrap items-center gap-2">
              <CalendarClock className="w-4 h-4" /> هذا الطلب يحتاج متابعة (موعد متابعة مستحق أو لم يتم تأكيد استمراره منذ {meta?.confirm_days || 30} يوماً)
              <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/confirm`, { method: 'POST' }))}>تأكيد استمرار الطلب</button>
            </div>
          )}
          {['rejected', 'needs_info'].includes(r.approval_status) && r.approval_note && (
            <div className="p-2.5 rounded-xl text-xs font-bold border bg-orange-50 border-orange-200 text-orange-800">ملاحظة المدير: {r.approval_note}</div>
          )}

          {/* Request summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {[
              ['العميل', r.client_name || '—'],
              ['الهاتف', r.client_phone || '—'],
              ['النوع', `${r.operation_type === 'rent' ? 'استئجار' : 'شراء'} · ${typeLabel(r.property_type, propertyTypes)}`],
              ['المناطق', areasText(r)],
              ['المساحة', areaRangeText(r)],
              ['الميزانية', budgetText(r)],
              ['المصدر', r.source_type === 'cooperating_office' ? `مكتب متعاون: ${r.cooperating_office_name || ''}` : r.source_type === 'external_broker' ? `مسوق خارجي: ${r.external_broker_name || ''}` : 'مباشر لمكتب فيلا'],
              ['الموظف المسؤول', r.assigned_staff_name || '—'],
              ['مدخل الطلب', r.created_by_name || '—'],
              ['تاريخ الإدخال', fmtDate(r.created_at)],
              ['آخر تحديث', fmtDate(r.updated_at)],
              ['المتابعة القادمة', fmtDate(r.next_followup_date)],
            ].map(([k, v]) => (
              <div key={k as string} className="bg-[#F3F4F6] border border-[#CDD5E0] rounded-xl p-2">
                <div className="text-[10px] font-bold text-slate-500">{k}</div>
                <div className="font-extrabold text-[#142840] break-words">{v}</div>
              </div>
            ))}
          </div>
          {r.transfer_to_staff_id && (
            <div className="p-2.5 rounded-xl text-xs font-bold border bg-sky-50 border-sky-200 text-sky-900 flex flex-wrap items-center gap-2">
              طلب نقل المسؤولية إلى {r.transfer_to_staff_name} بانتظار موافقة المدير{r.transfer_reason ? ` — ${r.transfer_reason}` : ''}
              {isManager && (
                <>
                  <button type="button" className={BTN_NAVY} disabled={busy} onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/transfer/decision`, { method: 'POST', body: JSON.stringify({ approve: true }) }))}>موافقة</button>
                  <button type="button" className={BTN_LIGHT} disabled={busy} onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/transfer/decision`, { method: 'POST', body: JSON.stringify({ approve: false }) }))}>رفض</button>
                </>
              )}
            </div>
          )}
          {r.status === 'fulfilled' && (
            <div className="p-2.5 rounded-xl text-xs font-bold border bg-[#142840] text-[#F3D78D]">
              تم تنفيذ الطلب: العقار {r.fulfilled_property_code || '—'} · التاريخ {fmtDate(r.fulfilled_date)} · السعر الفعلي {r.fulfilled_price ? `${fmtNum(r.fulfilled_price)} د.ك` : 'غير معروف'}{r.fulfilled_deal_id ? ` · الصفقة #${r.fulfilled_deal_id}` : ''}
            </div>
          )}

          {/* Clickable counters */}
          <div className="grid grid-cols-3 sm:grid-cols-9 gap-2">
            {cardItems.map((c) => (
              <button key={c.key} type="button" onClick={() => { setCardFilter(c.key); setTab(c.tab); }}
                className={`rounded-xl border p-2 text-center cursor-pointer ${cardFilter === c.key ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-white border-[#CDD5E0] text-[#142840] hover:border-[#D4AD58]'}`}>
                <div className="text-lg font-black">{c.value}</div>
                <div className="text-[10px] font-bold leading-tight">{c.label}</div>
              </button>
            ))}
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-[#CDD5E0] pb-2">
            {[
              ['card', 'الملخص'], ['matches', `المطابقات (${r.card.matches})`], ['presented', `العقارات المعروضة (${r.card.presented})`],
              ['followups', `التواصل والمتابعة (${r.card.followups})`], ['history', `سجل التعديلات (${r.card.history})`], ['actions', 'الإجراءات'],
            ].map(([k, l]) => (
              <button key={k} type="button" onClick={() => { setTab(k as DetailTab); if (k === 'card' || k === 'actions') setCardFilter(''); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${tab === k ? 'bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840]' : 'bg-[#F3F4F6] text-[#142840] border border-[#CDD5E0]'}`}>
                {l}
              </button>
            ))}
          </div>

          {tab === 'card' && (
            <div className="space-y-2 text-xs">
              {r.notes && <div className="p-2.5 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] font-bold">ملاحظات المواصفات: {r.notes}</div>}
              {r.internal_notes && <div className="p-2.5 rounded-xl bg-[#FBF9F5] border border-[#CDD5E0] font-bold">ملاحظات داخلية: {r.internal_notes}</div>}
              {r.client_notes && <div className="p-2.5 rounded-xl bg-[#FBF9F5] border border-[#CDD5E0] font-bold">ملاحظات العميل: {r.client_notes}</div>}
              <div className="p-2.5 rounded-xl bg-white border border-[#CDD5E0]">
                <div className="font-extrabold text-[#142840] mb-1">المواصفات المطلوبة</div>
                {Object.keys(r.specs || {}).length === 0 ? <div className="text-slate-500 font-bold">لا توجد مواصفات إضافية محددة</div> : (
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(r.specs).map(([k, v]) => (
                      <span key={k} className="px-2 py-0.5 rounded-lg bg-[#F3F4F6] border border-[#CDD5E0] font-bold">{k}: {Array.isArray(v) ? (v as any[]).join('، ') : String(v)}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'matches' && (
            <div className="space-y-2">
              {isPartner && <div className="text-xs font-bold text-slate-500">نتائج المطابقة تخضع لتحكم مدير فيلا.</div>}
              {r.approval_status !== 'approved' && <div className="text-xs font-bold text-amber-800">الطلب غير معتمد — لا يدخل في المطابقة حتى اعتماده.</div>}
              {matchesShown.length === 0 && <div className="text-xs font-bold text-slate-500 p-4 text-center">لا توجد عقارات مطابقة حالياً</div>}
              {matchesShown.map((m: any) => (
                <div key={m.id} className="p-2.5 rounded-xl border border-[#CDD5E0] bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-extrabold text-[#142840] flex items-center gap-2">
                      <Building2 className="w-3.5 h-3.5 text-[#D4AD58]" />
                      {m.property_code} · {m.governorate} - {m.area} · {m.area_sqm ? `${fmtNum(m.area_sqm)} م²` : '—'} · {m.asking_price ? `${fmtNum(m.asking_price)} د.ك` : 'السعر غير محدد'}
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] ${m.match_type === 'exact' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
                        {m.match_type === 'exact' ? 'مطابقة تامة' : 'مطابقة قريبة'}
                      </span>
                      {presentedIds.has(m.id) && <span className="px-2 py-0.5 rounded-full border text-[10px] bg-sky-50 border-sky-200 text-sky-800">سبق عرضه</span>}
                    </div>
                    <div className="text-slate-500 font-bold">{(m.match_reasons || []).join(' · ')}</div>
                    {m.unconfirmed_fields?.length > 0 && <div className="text-amber-700 font-bold">بيانات غير مؤكدة في العقار: {m.unconfirmed_fields.join('، ')}</div>}
                  </div>
                  <div className="flex gap-1.5">
                    {onOpenProperty && <button type="button" className={BTN_LIGHT} onClick={() => onOpenProperty(m.id)}>فتح العقار</button>}
                    {!closed && <button type="button" className={BTN_NAVY} onClick={() => presentProperty(m.id)}><Send className="w-3.5 h-3.5" /> تسجيل عرضه على العميل</button>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'presented' && (
            <div className="space-y-2">
              {presentedShown.length === 0 && <div className="text-xs font-bold text-slate-500 p-4 text-center">لا توجد عقارات معروضة</div>}
              {presentedShown.map((p: any) => (
                <div key={p.id} className="p-2.5 rounded-xl border border-[#CDD5E0] bg-white space-y-2 text-xs">
                  <div className="flex flex-wrap justify-between gap-2 font-bold">
                    <span className="font-extrabold text-[#142840]">{p.property_code} · {p.area} · {p.asking_price ? `${fmtNum(p.asking_price)} د.ك` : '—'}</span>
                    <span className="text-slate-500">عُرض {fmtDate(p.presented_at)} بواسطة {p.presented_by_name || '—'} · {p.delivery_confirmed ? 'الإرسال مؤكد' : 'بانتظار تأكيد الإرسال'}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[['liked', 'أعجبني', <ThumbsUp className="w-3.5 h-3.5" />], ['disliked', 'لم يعجبني', <ThumbsDown className="w-3.5 h-3.5" />], ['wants_viewing', 'يرغب بالمعاينة', <Eye className="w-3.5 h-3.5" />]].map(([v, l, icon]) => (
                      <button key={v as string} type="button"
                        onClick={() => {
                          const reason = v === 'disliked' ? window.prompt('سبب عدم الإعجاب (اختياري):') ?? '' : '';
                          run(() => apiFetch(`/api/client-requests/${r.id}/presented/${p.id}`, { method: 'PATCH', body: JSON.stringify({ feedback: v, feedback_reason: reason }) }));
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-extrabold cursor-pointer ${p.feedback === v ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-white text-[#142840] border-[#CDD5E0]'}`}>
                        {icon as any}{l as string}
                      </button>
                    ))}
                    {!p.delivery_confirmed && (
                      <button type="button" className={BTN_LIGHT} onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/presented/${p.id}`, { method: 'PATCH', body: JSON.stringify({ delivery_confirmed: true }) }))}>
                        تأكيد وصول الإرسال
                      </button>
                    )}
                    {p.feedback && <span className="text-slate-500 font-bold">الرأي: {FEEDBACK_LABEL[p.feedback]}{p.feedback_reason ? ` — ${p.feedback_reason}` : ''}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'followups' && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
                <div>
                  <label className={LABEL_CLS}>النوع</label>
                  <select value={fu.entry_type} onChange={(e) => setFu({ ...fu, entry_type: e.target.value })} className={INPUT_CLS}>
                    {Object.entries(ENTRY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL_CLS}>الملخص *</label>
                  <input value={fu.summary} onChange={(e) => setFu({ ...fu, summary: e.target.value })} className={INPUT_CLS} />
                </div>
                <div>
                  <label className={LABEL_CLS}>النتيجة</label>
                  <input value={fu.result} onChange={(e) => setFu({ ...fu, result: e.target.value })} className={INPUT_CLS} />
                </div>
                <div>
                  <label className={LABEL_CLS}>المتابعة القادمة</label>
                  <input type="date" value={fu.next_followup_date} onChange={(e) => setFu({ ...fu, next_followup_date: e.target.value })} className={INPUT_CLS} />
                </div>
                <button type="button" disabled={busy || !fu.summary.trim()} className={BTN_NAVY}
                  onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/followups`, { method: 'POST', body: JSON.stringify({ ...fu, next_followup_date: fu.next_followup_date || null }) }),
                    () => setFu({ entry_type: 'call', summary: '', result: '', delivery_confirmed: false, next_followup_date: '' }))}>
                  تسجيل
                </button>
                {fu.entry_type === 'whatsapp' && (
                  <label className="sm:col-span-6 inline-flex items-center gap-2 text-xs font-bold text-[#142840]">
                    <input type="checkbox" checked={fu.delivery_confirmed} onChange={(e) => setFu({ ...fu, delivery_confirmed: e.target.checked })} className="accent-[#D4AD58]" />
                    تم التأكد من إرسال الرسالة فعلياً (لا تُسجّل كمرسلة دون تأكيد)
                  </label>
                )}
              </div>
              {(r.followups || []).length === 0 && <div className="text-xs font-bold text-slate-500 text-center p-4">لا يوجد سجل تواصل أو متابعة</div>}
              {(r.followups || []).map((f: any) => (
                <div key={f.id} className="p-2.5 rounded-xl border border-[#CDD5E0] bg-white text-xs flex flex-wrap justify-between gap-2">
                  <div className="font-bold">
                    <span className="inline-flex items-center gap-1 font-extrabold text-[#142840]">
                      {f.entry_type === 'call' ? <Phone className="w-3.5 h-3.5" /> : f.entry_type === 'whatsapp' ? <MessageCircle className="w-3.5 h-3.5" /> : <CalendarClock className="w-3.5 h-3.5" />}
                      {ENTRY_LABEL[f.entry_type]}
                    </span>{' '}— {f.summary}{f.result ? ` · النتيجة: ${f.result}` : ''}
                    {f.entry_type === 'whatsapp' && <span className="text-slate-500"> · {f.delivery_confirmed ? 'إرسال مؤكد' : 'غير مؤكد الإرسال'}</span>}
                  </div>
                  <div className="text-slate-500 font-bold">{fmtDate(f.created_at)} · {f.user_name || '—'}{f.staff_name ? ` · المسؤول: ${f.staff_name}` : ''}{f.next_followup_date ? ` · المتابعة: ${fmtDate(f.next_followup_date)}` : ''}</div>
                </div>
              ))}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2">
              {(r.history || []).length === 0 && <div className="text-xs font-bold text-slate-500 text-center p-4">لا يوجد سجل تعديلات</div>}
              {(r.history || []).map((h: any) => (
                <details key={h.id} className="p-2.5 rounded-xl border border-[#CDD5E0] bg-white text-xs">
                  <summary className="font-bold cursor-pointer flex flex-wrap justify-between gap-2">
                    <span className="inline-flex items-center gap-1"><History className="w-3.5 h-3.5 text-[#D4AD58]" /> {h.details}</span>
                    <span className="text-slate-500">{h.created_at} · {h.user_name || '—'}</span>
                  </summary>
                  {(h.old_value || h.new_value) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 font-mono text-[10px]" dir="ltr">
                      <pre className="whitespace-pre-wrap bg-red-50 p-2 rounded-lg">{h.old_value}</pre>
                      <pre className="whitespace-pre-wrap bg-emerald-50 p-2 rounded-lg">{h.new_value}</pre>
                    </div>
                  )}
                </details>
              ))}
            </div>
          )}

          {tab === 'actions' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {r.can_edit && <button type="button" className={BTN_GOLD} onClick={() => onEdit(r.id)}>تعديل الطلب</button>}
                {!isPartner && <button type="button" className={BTN_LIGHT} onClick={() => onCopy(r.id)}>نسخ كطلب جديد</button>}
                <button type="button" className={BTN_LIGHT} onClick={() => share('whatsapp')}><MessageCircle className="w-4 h-4" /> مشاركة واتساب</button>
                {Number(r.is_draft) !== 1 && (
                  <button type="button" className={BTN_NAVY} onClick={() => setDispatchOpen(true)}><Send className="w-4 h-4 text-[#D4AD58]" /> إرسال موحد للمصادر</button>
                )}
                <button type="button" className={BTN_LIGHT} onClick={() => share('print')}><Printer className="w-4 h-4" /> طباعة</button>
                {!isPartner && <button type="button" className={BTN_LIGHT} onClick={() => share('circular')}><Megaphone className="w-4 h-4" /> تحويل إلى تعميم عقاري</button>}
              </div>

              {isManager && ['pending', 'needs_info', 'rejected'].includes(r.approval_status) && Number(r.is_draft) !== 1 && (
                <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 space-y-2">
                  <div className="text-xs font-extrabold text-amber-900">اعتماد طلب المكتب المتعاون</div>
                  <input value={approvalNote} onChange={(e) => setApprovalNote(e.target.value)} placeholder="سبب الرفض أو البيانات المطلوب استكمالها" className={INPUT_CLS} />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy} className={BTN_NAVY} onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/approval`, { method: 'POST', body: JSON.stringify({ decision: 'approve', note: approvalNote }) }))}><CheckCircle2 className="w-4 h-4" /> اعتماد</button>
                    <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/approval`, { method: 'POST', body: JSON.stringify({ decision: 'needs_info', note: approvalNote }) }))}><AlertTriangle className="w-4 h-4" /> طلب استكمال البيانات</button>
                    <button type="button" disabled={busy} className={BTN_LIGHT} onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/approval`, { method: 'POST', body: JSON.stringify({ decision: 'reject', note: approvalNote }) }))}><XCircle className="w-4 h-4" /> رفض</button>
                  </div>
                </div>
              )}

              {Number(r.is_draft) !== 1 && (r.can_edit || isManager) && (
                <div className="p-3 rounded-xl border border-[#CDD5E0] bg-[#F3F4F6] grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                  <div>
                    <label className={LABEL_CLS}>تغيير حالة الطلب</label>
                    <select value={statusNext} onChange={(e) => setStatusNext(e.target.value)} className={INPUT_CLS}>
                      <option value="">اختر...</option>
                      {REQUEST_STATUSES.filter((s) => s.value !== 'fulfilled' && s.value !== r.status).map((s) => (
                        <option key={s.value} value={s.value}>{r.status === 'paused' && s.value === 'active' ? 'إعادة تنشيط الطلب' : s.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>ملاحظة</label>
                    <input value={statusNote} onChange={(e) => setStatusNote(e.target.value)} className={INPUT_CLS} />
                  </div>
                  <button type="button" disabled={busy || !statusNext} className={BTN_NAVY}
                    onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: statusNext, note: statusNote }) }), () => { setStatusNext(''); setStatusNote(''); })}>
                    <RefreshCw className="w-4 h-4" /> تحديث الحالة
                  </button>
                </div>
              )}

              {!isPartner && !closed && Number(r.is_draft) !== 1 && (
                <div className="p-3 rounded-xl border border-[#CDD5E0] bg-[#F3F4F6] grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                  <div>
                    <label className={LABEL_CLS}>نقل المسؤولية إلى</label>
                    <select value={transferTo} onChange={(e) => setTransferTo(e.target.value)} className={INPUT_CLS}>
                      <option value="">اختر الموظف...</option>
                      {(meta?.staff || []).filter((s: any) => s.id !== r.assigned_staff_id).map((s: any) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>سبب النقل</label>
                    <input value={transferReason} onChange={(e) => setTransferReason(e.target.value)} className={INPUT_CLS} />
                  </div>
                  <button type="button" disabled={busy || !transferTo} className={BTN_NAVY}
                    onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/transfer`, { method: 'POST', body: JSON.stringify({ to_staff_id: Number(transferTo), reason: transferReason }) }), () => { setTransferTo(''); setTransferReason(''); })}>
                    <UserCheck className="w-4 h-4" /> {isManager ? 'نقل المسؤولية' : 'طلب النقل (بموافقة المدير)'}
                  </button>
                </div>
              )}

              {!isPartner && !closed && Number(r.is_draft) !== 1 && (
                <div className="p-3 rounded-xl border border-[#D4AD58] bg-[#FBF9F5] grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
                  <div>
                    <label className={LABEL_CLS}>رمز العقار المنفذ *</label>
                    <input dir="ltr" value={fulfil.property_code} onChange={(e) => setFulfil({ ...fulfil, property_code: e.target.value.toUpperCase() })} placeholder="V-0001" className={`${INPUT_CLS} font-mono`} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>تاريخ التنفيذ</label>
                    <input type="date" value={fulfil.fulfilled_date} onChange={(e) => setFulfil({ ...fulfil, fulfilled_date: e.target.value })} className={INPUT_CLS} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>السعر الفعلي (إن كان معروفاً)</label>
                    <input dir="ltr" inputMode="numeric" value={fulfil.fulfilled_price} onChange={(e) => setFulfil({ ...fulfil, fulfilled_price: e.target.value.replace(/[^0-9]/g, '') })} className={`${INPUT_CLS} font-mono`} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>رقم الصفقة (اختياري)</label>
                    <input dir="ltr" inputMode="numeric" value={fulfil.deal_id} onChange={(e) => setFulfil({ ...fulfil, deal_id: e.target.value.replace(/[^0-9]/g, '') })} className={`${INPUT_CLS} font-mono`} />
                  </div>
                  <button type="button" disabled={busy || !fulfil.property_code.trim()} className={BTN_GOLD}
                    onClick={() => run(() => apiFetch(`/api/client-requests/${r.id}/fulfil`, { method: 'POST', body: JSON.stringify({ ...fulfil, fulfilled_price: fulfil.fulfilled_price || null, deal_id: fulfil.deal_id || null }) }))}>
                    <Link2 className="w-4 h-4" /> تنفيذ وربط بالصفقة
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <UnifiedDispatchModal
        open={dispatchOpen}
        onClose={() => setDispatchOpen(false)}
        entityType="client_request"
        entityId={r.id}
        entityCode={r.request_code || `#${r.id}`}
      />
    </div>
  );
};
