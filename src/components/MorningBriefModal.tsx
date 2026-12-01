import React, { useEffect, useState } from 'react';
import { X, Bell, Clock, Calendar, Sparkles, AlertTriangle, MessageCircle, ExternalLink } from 'lucide-react';
import { apiFetch } from '../api/client';
import { PROPERTY_TYPE_MAP } from '../../shared/constants.js';

interface MorningBriefModalProps {
  onClose: () => void;
  onOpenProperty: (id: number) => void;
}

export const MorningBriefModal: React.FC<MorningBriefModalProps> = ({ onClose, onOpenProperty }) => {
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/reports/morning-brief')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#FBF9F5] border-2 border-[#D4B48E] rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden">
        <div className="bg-gradient-to-l from-emerald-950 via-emerald-900 to-emerald-800 text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <Bell className="w-5 h-5 text-lime-300" />
            <span>أولويات اليوم — التذكير الذكي اليومي</span>
          </div>
          <button type="button" onClick={onClose} className="text-emerald-200 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto space-y-4">
          {loading ? (
            <div className="py-10 text-center text-emerald-700 font-bold text-xs">جاري تجهيز ملخص أولويات اليوم...</div>
          ) : !data ? (
            <div className="py-8 text-center text-slate-500 text-xs">تعذر تحميل الملخص</div>
          ) : (
            <>
              {/* 1. Clients awaiting follow-up (opened link in last 48h without response) */}
              <div className="bg-white border border-amber-200 rounded-2xl p-4 space-y-2">
                <div className="font-extrabold text-xs text-amber-950 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-600" />
                  عملاء فتحوا الرابط التفاعلي وبانتظار المتابعة ({data.pending_opened_offers?.length || 0})
                </div>
                {(data.pending_opened_offers || []).length === 0 ? (
                  <p className="text-[11px] text-slate-400">لا يوجد عملاء بانتظار المتابعة حالياً.</p>
                ) : (
                  <div className="space-y-2">
                    {data.pending_opened_offers.map((o: any) => (
                      <div key={o.id} className="bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-extrabold text-slate-900">{o.client_name}</span>
                          <span className="text-slate-500 mx-1.5" dir="ltr">({o.client_phone})</span>
                          <span className="text-[11px] text-amber-800">• {o.pending_items} عقار بانتظار الرد</span>
                        </div>
                        <a
                          href={`https://wa.me/965${o.client_phone}?text=${encodeURIComponent(`مرحباً ${o.client_name}، نتابع معك بخصوص العقارات المرسلة عبر الرابط: ${window.location.origin}/?offer=${o.token}`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="bg-emerald-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          متابعة واتساب
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. New matches today */}
              <div className="bg-white border border-emerald-200 rounded-2xl p-4 space-y-2">
                <div className="font-extrabold text-xs text-emerald-950 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  مطابقات جديدة اليوم ({data.new_matches_today?.length || 0})
                </div>
                {(data.new_matches_today || []).length === 0 ? (
                  <p className="text-[11px] text-slate-400">لا توجد مطابقات جديدة خلال آخر 48 ساعة.</p>
                ) : (
                  <div className="space-y-2">
                    {data.new_matches_today.map((item: any) => (
                      <div key={item.request_id} className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 text-xs space-y-1">
                        <div className="font-extrabold text-emerald-950">العميل: {item.client_name}</div>
                        <div className="flex flex-wrap gap-1.5">
                          {item.matches.map((m: any) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => { onOpenProperty(m.id); onClose(); }}
                              className="bg-white border border-emerald-300 px-2.5 py-1 rounded-lg text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                            >
                              {m.property_code} ({m.area})
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Today's appointments */}
              <div className="bg-white border border-[#8D91AC]/40 rounded-2xl p-4 space-y-2">
                <div className="font-extrabold text-xs text-slate-900 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#6b708f]" />
                  معاينات ومواعيد اليوم ({data.today_appointments?.length || 0})
                </div>
                {(data.today_appointments || []).length === 0 ? (
                  <p className="text-[11px] text-slate-400">لا توجد مواعيد مجدولة لليوم.</p>
                ) : (
                  <div className="space-y-2">
                    {data.today_appointments.map((a: any) => (
                      <div key={a.id} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-extrabold text-slate-900">{a.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {a.client_name ? `العميل: ${a.client_name} • ` : ''}
                            {a.property_code ? `${a.property_code} (${a.area}) • ` : ''}
                            <span dir="ltr">{a.scheduled_at}</span>
                          </div>
                        </div>
                        {a.map_url && (
                          <a href={a.map_url} target="_blank" rel="noreferrer" className="text-emerald-700 font-bold text-[11px] flex items-center gap-1">
                            <ExternalLink className="w-3.5 h-3.5" />
                            الموقع
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Stagnant Red-Zone properties */}
              <div className="bg-white border border-rose-200 rounded-2xl p-4 space-y-2">
                <div className="font-extrabold text-xs text-rose-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  عقارات راكدة تحتاج مراجعة السعر (+30 يوم) ({data.stagnant_properties?.length || 0})
                </div>
                {(data.stagnant_properties || []).length === 0 ? (
                  <p className="text-[11px] text-slate-400">ممتاز! لا توجد عقارات في النطاق الأحمر.</p>
                ) : (
                  <div className="space-y-1.5">
                    {data.stagnant_properties.map((p: any) => (
                      <div
                        key={p.id}
                        onClick={() => { onOpenProperty(p.id); onClose(); }}
                        className="bg-rose-50/70 border border-rose-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:border-rose-400"
                      >
                        <div>
                          <span className="font-extrabold text-rose-950">{p.property_code} — {PROPERTY_TYPE_MAP[p.property_type]?.label} ({p.area})</span>
                          {p.pulse?.rejection_reasons?.length > 0 && (
                            <div className="text-[10px] text-rose-700 mt-0.5">
                              أسباب الرفض: {p.pulse.rejection_reasons.join(' • ')}
                            </div>
                          )}
                        </div>
                        <span className="bg-rose-600 text-white px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0">
                          {p.pulse?.age_days} يوم
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
