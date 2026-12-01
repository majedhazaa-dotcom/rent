import React, { useEffect, useState } from 'react';
import { X, Link2, Copy, Check, MessageCircle, Send, Sparkles } from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  sanitizePhoneInput,
  isValidPhone,
  isValidFullName,
  normalizePhone,
} from '../../shared/validationRules.js';

interface ShareBundleModalProps {
  propertyIds: number[];
  initialClientName?: string;
  initialClientPhone?: string;
  initialClientId?: number | null;
  onClose: () => void;
  onCreated?: () => void;
}

export const ShareBundleModal: React.FC<ShareBundleModalProps> = ({
  propertyIds,
  initialClientName = '',
  initialClientPhone = '',
  initialClientId = null,
  onClose,
  onCreated,
}) => {
  const [phone, setPhone] = useState(sanitizePhoneInput(initialClientPhone));
  const [name, setName] = useState(initialClientName);
  const [matchedClientId, setMatchedClientId] = useState<number | null>(initialClientId);
  const [recognizedHint, setRecognizedHint] = useState('');
  const [title, setTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdOffer, setCreatedOffer] = useState<{ token: string; client_name: string; client_phone: string; items_count: number } | null>(null);
  const [copied, setCopied] = useState(false);

  // Auto-recognize client when 8 valid digits are entered
  useEffect(() => {
    if (!isValidPhone(phone)) {
      setRecognizedHint('');
      if (!initialClientId) setMatchedClientId(null);
      return;
    }
    const clean = normalizePhone(phone);
    let cancelled = false;
    const timer = setTimeout(() => {
      apiFetch(`/api/clients/lookup-by-phone?phone=${encodeURIComponent(clean)}`)
        .then((res) => {
          if (cancelled) return;
          if (res.found && res.client) {
            setName(res.client.full_name);
            setMatchedClientId(res.client.id);
            setRecognizedHint(`تم التعرف على العميل مسجل مسبقاً: ${res.client.full_name}`);
          } else {
            setMatchedClientId(null);
            setRecognizedHint('');
          }
        })
        .catch(() => {});
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [phone, initialClientId]);

  const phoneError = phone && !isValidPhone(phone) ? 'يجب أن يتكون رقم الهاتف من 8 أرقام فقط' : '';
  const nameError = name && !isValidFullName(name) ? 'يرجى إدخال الاسم الثنائي للعميل (كلمتين على الأقل بدون أرقام أو رموز)' : '';
  const isValid = propertyIds.length > 0 && isValidPhone(phone) && isValidFullName(name);

  const shareUrl = createdOffer ? `${window.location.origin}/?offer=${createdOffer.token}` : '';

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isValid) {
      setError(phoneError || nameError || 'يرجى استكمال اسم العميل ورقم هاتفه (8 أرقام)');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/shared-offers', {
        method: 'POST',
        body: JSON.stringify({
          client_id: matchedClientId || undefined,
          client_name: name.trim(),
          client_phone: normalizePhone(phone),
          property_ids: propertyIds,
          title: title.trim(),
        }),
      });
      setCreatedOffer(res);
      if (onCreated) onCreated();
    } catch (err: any) {
      setError(err.message || 'تعذر إنشاء رابط العرض');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = () => {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleWhatsapp = () => {
    if (!shareUrl || !createdOffer) return;
    const msg = [
      `مرحباً ${createdOffer.client_name}،`,
      `يسعدنا مشاركة باقة العقارات المختارة لك (${createdOffer.items_count} عقار) من *فيلا للسمسرة العقارية*:`,
      shareUrl,
      `يمكنك استعراض الصور والمواصفات وإبداء رأيك مباشرة عبر الرابط.`,
    ].join('\n');
    const targetPhone = createdOffer.client_phone ? `965${createdOffer.client_phone}` : '';
    window.open(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-emerald-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="bg-emerald-900 text-white px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <Link2 className="w-4 h-4 text-lime-300" />
            <span>إرسال العقارات للعميل عبر رابط تفاعلي ({propertyIds.length} عقار)</span>
          </div>
          <button type="button" onClick={onClose} className="text-emerald-200 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {createdOffer ? (
          <div className="p-5 space-y-4">
            <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 text-center space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-emerald-800 font-extrabold text-sm">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                تم توليد الرابط التفاعلي للعميل ({createdOffer.client_name}) بنجاح
              </div>
              <p className="text-xs text-slate-600">
                سيظهر رد العميل (مهتم / غير مهتم وأسباب الرفض) تلقائياً في لوحة متابعة العروض.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center gap-2">
              <input
                readOnly
                dir="ltr"
                value={shareUrl}
                className="flex-1 bg-transparent text-xs font-mono text-slate-700 outline-none"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'تم النسخ' : 'نسخ الرابط'}
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleWhatsapp}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                إرسال الرابط عبر واتساب العميل
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleGenerate} noValidate className="p-5 space-y-3.5">
            {error && (
              <div className="bg-rose-50 border border-rose-300 text-rose-700 px-3 py-2 rounded-xl text-xs font-bold">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                رقم هاتف العميل <span className="text-rose-600">*</span>
              </label>
              <input
                required
                type="tel"
                inputMode="numeric"
                pattern="[0-9]{8}"
                maxLength={8}
                dir="ltr"
                placeholder="8 أرقام فقط (مثال: 99887766)"
                value={phone}
                onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
                className={`w-full px-3 py-2 rounded-xl border text-xs text-right ${
                  phoneError ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                }`}
              />
              {phoneError && <p className="text-[11px] font-bold text-rose-600 mt-1">{phoneError}</p>}
              {recognizedHint && <p className="text-[11px] font-bold text-emerald-700 mt-1">{recognizedHint}</p>}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                اسم العميل كاملاً <span className="text-rose-600">*</span>
              </label>
              <input
                required
                placeholder="الاسم الثنائي للعميل (مثال: خالد العتيبي)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  nameError ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                }`}
              />
              {nameError && <p className="text-[11px] font-bold text-rose-600 mt-1">{nameError}</p>}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">عنوان باقة العرض (اختياري)</label>
              <input
                placeholder="مثال: ترشيحات قسائم السرة وقرطبة"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={submitting || !isValid}
                className="flex-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'جاري التوليد...' : 'توليد الرابط وحفظ العميل'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
