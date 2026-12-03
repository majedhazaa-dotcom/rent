import React, { useEffect, useState } from 'react';
import {
  MapPin, Maximize2, CheckCircle2, XCircle, Phone, Building2, Sparkles, MessageSquare
} from 'lucide-react';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP, REJECTION_REASONS } from '../../shared/constants.js';

interface PublicOfferViewProps {
  token: string;
}

export const PublicOfferView: React.FC<PublicOfferViewProps> = ({ token }) => {
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Per-property interactive state
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [selectedReasons, setSelectedReasons] = useState<Record<number, string[]>>({});
  const [notesMap, setNotesMap] = useState<Record<number, string>>({});
  const [savingPropId, setSavingPropId] = useState<number | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<Record<number, string>>({});

  const loadOffer = () => {
    setLoading(true);
    fetch(`/api/public/offers/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'تعذر تحميل العرض');
        return json;
      })
      .then((json) => {
        setData(json);
        const reasonsInit: Record<number, string[]> = {};
        const notesInit: Record<number, string> = {};
        (json.items || []).forEach((it: any) => {
          reasonsInit[it.property_id] = Array.isArray(it.rejection_reasons) ? it.rejection_reasons : [];
          notesInit[it.property_id] = it.client_note || '';
        });
        setSelectedReasons(reasonsInit);
        setNotesMap(notesInit);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOffer();
  }, [token]);

  const submitResponse = async (
    propertyId: number,
    status: 'interested' | 'not_interested',
    reasons: string[] = [],
    note = ''
  ) => {
    setSavingPropId(propertyId);
    setFeedbackMsg((p) => ({ ...p, [propertyId]: '' }));
    try {
      const res = await fetch(`/api/public/offers/${encodeURIComponent(token)}/items/${propertyId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          response_status: status,
          rejection_reasons: reasons,
          client_note: note,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'تعذر حفظ الرد');

      setData((prev: any) => ({
        ...prev,
        items: (prev?.items || []).map((it: any) =>
          it.property_id === propertyId
            ? {
                ...it,
                response_status: status,
                rejection_reasons: json.rejection_reasons || [],
                client_note: json.client_note || '',
              }
            : it
        ),
      }));
      if (status === 'interested') setRejectingId(null);
      else setRejectingId(null);
      setFeedbackMsg((p) => ({ ...p, [propertyId]: json.message }));
    } catch (err: any) {
      setFeedbackMsg((p) => ({ ...p, [propertyId]: err.message }));
    } finally {
      setSavingPropId(null);
    }
  };

  const toggleReason = (propertyId: number, reason: string) => {
    setSelectedReasons((prev) => {
      const current = prev[propertyId] || [];
      const next = current.includes(reason)
        ? current.filter((r) => r !== reason)
        : [...current, reason];
      return { ...prev, [propertyId]: next };
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FBF9F5] flex items-center justify-center p-6 text-slate-700 font-bold text-sm">
        جاري تحميل العقارات المختارة لك...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#FBF9F5] flex items-center justify-center p-6">
        <div className="bg-white border border-[#D4B48E] rounded-2xl p-6 max-w-md text-center space-y-2 shadow-sm">
          <Building2 className="w-10 h-10 text-[#8D91AC] mx-auto" />
          <h1 className="text-base font-extrabold text-slate-800">رابط العرض غير متاح</h1>
          <p className="text-xs text-slate-500">{error || 'الرابط غير صالح أو تم حذفه.'}</p>
        </div>
      </div>
    );
  }

  const companyLogo = !data.company_logo || data.company_logo === '/villa-logo.jpg' ? '/villa-logo.png' : data.company_logo;

  return (
    <div className="min-h-screen bg-[#FBF9F5] text-slate-800 pb-12" dir="rtl">
      {/* Top Dual Bar */}
      <div className="flex h-2 w-full">
        <div className="w-[65%] bg-[#8D91AC]" />
        <div className="w-[35%] bg-[#D4B48E]" />
      </div>

      {/* Header */}
      <header className="bg-white border-b border-[#D4B48E]/40 px-4 py-4 shadow-xs">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-[#8D91AC]">{data.company_name}</div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5">
              مرحباً {data.client_name}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {data.title ? data.title : 'تم اختيار هذه العقارات خصيصاً لك — يمكنك إبداء رأيك لكل عقار مباشرة'}
            </p>
          </div>
          <img src={companyLogo} alt={data.company_name} className="h-14 sm:h-16 w-auto object-contain shrink-0" />
        </div>
      </header>

      {/* Properties List */}
      <main className="max-w-3xl mx-auto px-4 pt-5 space-y-5">
        {(data.items || []).map((item: any, idx: number) => {
          const typeLabel = PROPERTY_TYPE_MAP[item.property_type]?.label || item.property_type;
          const opLabel = OPERATION_TYPES.find((o) => o.value === item.operation_type)?.label || '';
          const photos = (item.media || []).filter((m: any) => m.media_category !== 'floorplan');
          const coverPhoto = photos[0] || (item.media || [])[0];
          const isInterested = item.response_status === 'interested';
          const isRejected = item.response_status === 'not_interested';
          const isRejectOpen = rejectingId === item.property_id;
          const currentReasons = selectedReasons[item.property_id] || [];
          const currentNote = notesMap[item.property_id] || '';

          return (
            <div
              key={item.property_id}
              className={`bg-white rounded-2xl overflow-hidden shadow-sm border-2 transition ${
                isInterested
                  ? 'border-emerald-500 ring-2 ring-emerald-200'
                  : isRejected
                    ? 'border-rose-300'
                    : 'border-[#D4B48E]/50'
              }`}
            >
              {/* Status Ribbon */}
              <div className="px-4 py-2.5 bg-[#F4EFE6] border-b border-[#D4B48E]/40 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="bg-[#8D91AC] text-white text-[11px] font-extrabold px-2.5 py-0.5 rounded-full">
                    عقار #{idx + 1}
                  </span>
                  <span className="text-sm font-extrabold text-slate-900">
                    {typeLabel} ({opLabel})
                  </span>
                </div>
                {isInterested && (
                  <span className="inline-flex items-center gap-1 bg-emerald-600 text-white text-xs font-extrabold px-3 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    مهتم بهذا العقار
                  </span>
                )}
                {isRejected && (
                  <span className="inline-flex items-center gap-1 bg-rose-600 text-white text-xs font-extrabold px-3 py-1 rounded-full">
                    <XCircle className="w-3.5 h-3.5" />
                    غير مهتم
                  </span>
                )}
              </div>

              {/* Main Image */}
              {coverPhoto && (
                <div className="relative bg-slate-100 h-56 sm:h-72 overflow-hidden flex items-center justify-center">
                  <img src={coverPhoto.file_path} alt={typeLabel} className="w-full h-full object-cover" />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <span className="text-white/25 font-black text-3xl tracking-widest -rotate-12 select-none drop-shadow">
                      VILLA REAL ESTATE
                    </span>
                  </div>
                </div>
              )}

              {/* Extra Thumbnails */}
              {photos.length > 1 && (
                <div className="px-4 pt-3 flex gap-2 overflow-x-auto">
                  {photos.slice(1, 5).map((ph: any) => (
                    <img
                      key={ph.id}
                      src={ph.file_path}
                      alt=""
                      className="w-20 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ))}
                </div>
              )}

              {/* Details */}
              <div className="p-4 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-[#FBF9F5] border border-slate-200 rounded-xl p-2.5">
                    <div className="text-[10px] font-bold text-[#8D91AC] flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> الموقع
                    </div>
                    <div className="font-extrabold text-slate-900 mt-0.5">
                      {item.governorate} - {item.area}
                    </div>
                  </div>
                  <div className="bg-[#FBF9F5] border border-slate-200 rounded-xl p-2.5">
                    <div className="text-[10px] font-bold text-[#8D91AC] flex items-center gap-1">
                      <Maximize2 className="w-3 h-3" /> المساحة
                    </div>
                    <div className="font-extrabold text-slate-900 mt-0.5">
                      {item.area_sqm ? `${Number(item.area_sqm).toLocaleString('en-US')} م²` : '-'}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1 bg-[#F4EFE6] border border-[#D4B48E] rounded-xl p-2.5">
                    <div className="text-[10px] font-bold text-slate-600">السعر المطلوب</div>
                    <div className="font-extrabold text-[#6b708f] mt-0.5">
                      {item.asking_price ? `${Number(item.asking_price).toLocaleString('en-US')} د.ك` : 'على السوم'}
                    </div>
                  </div>
                </div>

                {(item.site_nature || item.property_directions || item.chalet_row || item.land_shape || item.site_nature_details) && (
                  <div className="text-xs text-slate-700 bg-slate-50 rounded-xl px-3 py-2 border border-slate-200">
                    <span className="font-bold text-slate-900">مواصفات الموقع: </span>
                    {[
                      item.site_nature,
                      item.property_directions ? `واجهات: ${Array.isArray(item.property_directions) ? item.property_directions.join('، ') : item.property_directions}` : '',
                      item.property_type === 'chalet' && item.chalet_row ? `صف الشالية: ${item.chalet_row}` : '',
                      item.land_shape ? `واجهة ${item.land_shape}` : '',
                      item.site_nature_details,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </div>
                )}

                {item.public_description && (
                  <p className="text-xs text-slate-600 leading-relaxed bg-[#FBF9F5] p-3 rounded-xl border border-slate-200/80">
                    {item.public_description}
                  </p>
                )}

                {/* Saved rejection reasons preview */}
                {isRejected && !isRejectOpen && item.rejection_reasons?.length > 0 && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs space-y-1">
                    <div className="font-bold text-rose-800">الأسباب المحددة:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.rejection_reasons.map((r: string) => (
                        <span key={r} className="bg-white border border-rose-200 text-rose-700 px-2 py-0.5 rounded-lg text-[11px] font-bold">
                          {r}
                        </span>
                      ))}
                    </div>
                    {item.client_note && <div className="text-[11px] text-slate-600 pt-1">ملاحظتك: {item.client_note}</div>}
                  </div>
                )}

                {feedbackMsg[item.property_id] && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-xl text-xs font-bold">
                    {feedbackMsg[item.property_id]}
                  </div>
                )}

                {/* Interactive Action Buttons */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={savingPropId === item.property_id}
                    onClick={() => submitResponse(item.property_id, 'interested')}
                    className={`py-3 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition ${
                      isInterested
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border border-emerald-300'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    مهتم
                  </button>
                  <button
                    type="button"
                    disabled={savingPropId === item.property_id}
                    onClick={() => setRejectingId(isRejectOpen ? null : item.property_id)}
                    className={`py-3 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition ${
                      isRejected || isRejectOpen
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'bg-rose-50 hover:bg-rose-600 text-rose-800 hover:text-white border border-rose-300'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    غير مهتم
                  </button>
                </div>

                {/* Rejection Reasons Multi-select Checkboxes */}
                {isRejectOpen && (
                  <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 space-y-3 mt-2">
                    <div className="text-xs font-extrabold text-rose-900">
                      يرجى تحديد سبب أو أكثر لعدم ملاءمة العقار (لنساعدك في ترشيح خيارات أدق):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {REJECTION_REASONS.map((reason) => {
                        const checked = currentReasons.includes(reason);
                        return (
                          <label
                            key={reason}
                            className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                              checked
                                ? 'bg-rose-100 border-rose-500 text-rose-950'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-rose-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleReason(item.property_id, reason)}
                              className="rounded text-rose-600"
                            />
                            <span>{reason}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                        <MessageSquare className="w-3.5 h-3.5" />
                        ملاحظة إضافية (اختياري)
                      </label>
                      <textarea
                        rows={2}
                        placeholder="أضف أي تفاصيل تساعدنا في تلبية طلبك..."
                        value={currentNote}
                        onChange={(e) => setNotesMap((p) => ({ ...p, [item.property_id]: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={savingPropId === item.property_id || (currentReasons.length === 0 && !currentNote.trim())}
                        onClick={() => submitResponse(item.property_id, 'not_interested', currentReasons, currentNote)}
                        className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
                      >
                        {savingPropId === item.property_id ? 'جاري الحفظ...' : 'تأكيد وحفظ الرد'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectingId(null)}
                        className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Footer Contact */}
        <footer className="bg-white border border-[#D4B48E]/50 rounded-2xl p-4 text-center space-y-1.5 shadow-xs">
          <div className="text-xs font-bold text-[#8D91AC] flex items-center justify-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#D4B48E]" />
            للاستفسار أو حجز معاينة تواصل مع مستشارك: {data.employee_name}
          </div>
          <div className="text-sm font-extrabold text-slate-900 flex items-center justify-center gap-1.5" dir="ltr">
            <Phone className="w-3.5 h-3.5 text-emerald-700" />
            {data.employee_phone || data.company_phone}
          </div>
        </footer>
      </main>
    </div>
  );
};
