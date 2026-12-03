import React, { useState, useEffect } from 'react';
import { X, MessageCircle, FileText, Users, Building2, UserCheck, Send, Check, Copy } from 'lucide-react';
import { apiFetch } from '../api/client';
import { PROPERTY_TYPE_MAP, SALE_METHODS } from '../../shared/constants.js';

interface SharePropertyModalProps {
  property: any;
  companySettings?: Record<string, string>;
  onClose: () => void;
  onOpenPdf: (visibility: ShareVisibilityOptions) => void;
}

export interface ShareVisibilityOptions {
  showPrice: boolean;
  showExactLocation: boolean;
  showPhotos: boolean;
  showKrooki: boolean;
  showAgentPhone: boolean;
  showNotes: boolean;
}

export const SharePropertyModal: React.FC<SharePropertyModalProps> = ({
  property,
  companySettings = {},
  onClose,
  onOpenPdf,
}) => {
  const [visibility, setVisibility] = useState<ShareVisibilityOptions>({
    showPrice: true,
    showExactLocation: false,
    showPhotos: true,
    showKrooki: true,
    showAgentPhone: true,
    showNotes: true,
  });

  const [tab, setTab] = useState<'whatsapp' | 'marketers' | 'offices' | 'external' | 'client'>('whatsapp');
  const [agents, setAgents] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [externalBrokers, setExternalBrokers] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);

  const [selectedAgentIds, setSelectedAgentIds] = useState<number[]>([]);
  const [selectedOfficeIds, setSelectedOfficeIds] = useState<number[]>([]);
  const [selectedExternalIds, setSelectedExternalIds] = useState<number[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch('/api/reports/agents-list').then(setAgents).catch(() => {});
    apiFetch('/api/offices').then(setOffices).catch(() => {});
    apiFetch('/api/reports/external-brokers').then(setExternalBrokers).catch(() => {});
    apiFetch('/api/clients').then(setClients).catch(() => {});
  }, []);

  const typeLabel = PROPERTY_TYPE_MAP[property.property_type]?.label || property.property_type_name || property.property_type;
  const saleMethodLabel = SALE_METHODS.find((m) => m.value === property.sale_method)?.label || '';

  const buildSanitizedText = () => {
    const companyName = companySettings.company_name || 'شركة فيلا لأعمال السمسرة العقارية';
    const agentPhone = property.assigned_agent_phone || companySettings.company_phone || '';
    const krookiMedia = (Array.isArray(property.media) ? property.media : []).find(
      (m: any) => m.media_type === 'image' && m.media_category === 'floorplan'
    );
    const lines = [
      `🏢 *${companyName}*`,
      `📌 *${typeLabel}*${property.property_code ? ` (${property.property_code})` : ''}`,
      `📍 الموقع: ${property.governorate || ''} - ${property.area || ''}${
        visibility.showExactLocation && property.block ? ` - قطعة ${property.block}` : ''
      }${visibility.showExactLocation && property.plot_number ? ` - رقم ${property.plot_number}` : ''}`,
      property.area_sqm ? `📐 المساحة: ${Number(property.area_sqm).toLocaleString('en-US')} م²` : null,
      property.site_nature ? `🧭 طبيعة الموقع: ${property.site_nature}` : null,
      property.property_directions ? `🧭 واجهات العقار: ${Array.isArray(property.property_directions) ? property.property_directions.join('، ') : property.property_directions}` : null,
      property.property_type === 'chalet' && property.chalet_row ? `🏖️ صف الشالية: ${property.chalet_row}` : null,
      visibility.showPrice
        ? property.asking_price
          ? `💰 السعر (${saleMethodLabel || 'المطلوب'}): ${Number(property.asking_price).toLocaleString('en-US')} د.ك`
          : saleMethodLabel
          ? `💰 طريقة البيع: ${saleMethodLabel}`
          : null
        : null,
      property.annual_income > 0 ? `📈 الدخل السنوي: ${Number(property.annual_income).toLocaleString('en-US')} د.ك${property.roi_percent > 0 ? ` (العائد ${property.roi_percent}%)` : ''}` : null,
      visibility.showNotes && (property.public_description || property.notes)
        ? `📝 التفاصيل: ${property.public_description || property.notes}`
        : null,
      visibility.showKrooki && krookiMedia?.file_path
        ? `🗺️ كروكي العقار: ${krookiMedia.file_path.startsWith('http') || krookiMedia.file_path.startsWith('blob:') ? krookiMedia.file_path : `${window.location.origin}${krookiMedia.file_path}`}`
        : null,
      visibility.showAgentPhone && agentPhone ? `📞 للتواصل: ${agentPhone}` : null,
    ].filter(Boolean);
    return lines.join('\n');
  };

  const handleCopyWhatsapp = async () => {
    try {
      await navigator.clipboard.writeText(buildSanitizedText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setStatusMsg('تعذر النسخ التلقائي، يمكنك نسخ النص يدوياً.');
    }
  };

  const handleSendToOffices = async () => {
    if (selectedOfficeIds.length === 0) return;
    setSending(true);
    setStatusMsg('');
    try {
      for (const officeId of selectedOfficeIds) {
        const office = offices.find((o) => o.id === officeId);
        const phones = Array.isArray(office?.phones) ? office.phones : [];
        await apiFetch(`/api/offices/${officeId}/send-properties`, {
          method: 'POST',
          body: JSON.stringify({
            property_ids: [property.id],
            recipient_name: office?.contact_person || office?.office_name || '',
            recipient_phone: phones[0] || '',
          }),
        });
      }
      setStatusMsg(`تم إرسال العرض بنجاح إلى ${selectedOfficeIds.length} مكتب متعاون (مع إخفاء البيانات الداخلية والخاصة).`);
    } catch (err: any) {
      setStatusMsg(err.message || 'حدث خطأ أثناء الإرسال');
    } finally {
      setSending(false);
    }
  };

  const handleSendToClient = async () => {
    if (!selectedClientId || !property.id) return;
    setSending(true);
    setStatusMsg('');
    try {
      const share = await apiFetch('/api/shared-offers', {
        method: 'POST',
        body: JSON.stringify({
          client_id: Number(selectedClientId),
          property_ids: [property.id],
          show_price: visibility.showPrice,
          show_exact_location: visibility.showExactLocation,
          show_photos: visibility.showPhotos,
          show_notes: visibility.showNotes,
        }),
      });
      const url = `${window.location.origin}/share/${share.token}`;
      await navigator.clipboard.writeText(`${buildSanitizedText()}\n\n🔗 رابط العرض: ${url}`).catch(() => {});
      setStatusMsg(`تم إنشاء رابط مشاركة خاص بالعميل ونسخه للحافظة: ${url}`);
    } catch (err: any) {
      setStatusMsg(err.message || 'تعذر إنشاء رابط العميل');
    } finally {
      setSending(false);
    }
  };

  const toggleId = (list: number[], setList: React.Dispatch<React.SetStateAction<number[]>>, id: number) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">مشاركة العقار ({property.property_code || typeLabel})</h3>
            <p className="text-xs text-amber-300 mt-0.5">يتم إخفاء مصدر العقار والمالك والاتفاقات والمكاتب المشاركة تلقائياً</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Visibility toggles */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs font-bold text-slate-700 mb-2">التحكم بالحقول الظاهرة في المشاركة والمعاينة:</div>
            <div className="flex flex-wrap gap-3 text-xs">
              {[
                { key: 'showPrice', label: 'إظهار السعر' },
                { key: 'showExactLocation', label: 'إظهار القطعة والرقم الدقيق' },
                { key: 'showPhotos', label: 'إظهار الصور' },
                { key: 'showKrooki', label: 'إرفاق كروكي العقار' },
                { key: 'showAgentPhone', label: 'إظهار رقم المسوق' },
                { key: 'showNotes', label: 'إظهار الملاحظات' },
              ].map((opt) => (
                <label key={opt.key} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibility[opt.key as keyof ShareVisibilityOptions]}
                    onChange={(e) => setVisibility((v) => ({ ...v, [opt.key]: e.target.checked }))}
                    className="accent-slate-900"
                  />
                  <span className="font-medium text-slate-700">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Target tabs */}
          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'whatsapp', label: 'واتساب و PDF', icon: <MessageCircle className="w-4 h-4" /> },
              { id: 'marketers', label: 'المسوقون بالمكتب', icon: <Users className="w-4 h-4" /> },
              { id: 'offices', label: 'المكاتب المتعاونة', icon: <Building2 className="w-4 h-4" /> },
              { id: 'external', label: 'مسوق خارجي', icon: <UserCheck className="w-4 h-4" /> },
              { id: 'client', label: 'عميل محدد', icon: <Send className="w-4 h-4" /> },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => { setTab(t.id as any); setStatusMsg(''); }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                  tab === t.id ? 'bg-slate-900 text-amber-400' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              {statusMsg}
            </div>
          )}

          {tab === 'whatsapp' && (
            <div className="space-y-3">
              <textarea
                readOnly
                value={buildSanitizedText()}
                rows={8}
                className="w-full p-3.5 rounded-xl border border-slate-300 bg-slate-50 text-xs leading-relaxed text-slate-800 font-medium"
              />
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyWhatsapp}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'تم نسخ نص الواتساب' : 'نسخ نص الواتساب'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(buildSanitizedText())}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-green-600 text-white text-xs font-bold hover:bg-green-700"
                >
                  <MessageCircle className="w-4 h-4" />
                  فتح في واتساب
                </a>
                <button
                  type="button"
                  onClick={() => onOpenPdf(visibility)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-amber-400 text-xs font-bold hover:bg-slate-800"
                >
                  <FileText className="w-4 h-4" />
                  معاينة وتصدير PDF
                </button>
              </div>
            </div>
          )}

          {tab === 'marketers' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                {agents.map((a) => (
                  <label key={a.id} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedAgentIds.includes(a.id)}
                        onChange={() => toggleId(selectedAgentIds, setSelectedAgentIds, a.id)}
                      />
                      <span className="text-xs font-bold text-slate-800">{a.full_name}</span>
                    </div>
                    <span className="text-xs text-slate-500 font-mono">{a.phone || '—'}</span>
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={selectedAgentIds.length === 0}
                onClick={async () => {
                  await navigator.clipboard.writeText(buildSanitizedText()).catch(() => {});
                  setStatusMsg(`تم تجهيز العرض ونسخه لإرساله إلى ${selectedAgentIds.length} مسوق بالمكتب.`);
                }}
                className="px-4 py-2.5 rounded-xl bg-slate-900 text-amber-400 text-xs font-bold disabled:opacity-50"
              >
                نسخ ومشاركة مع المحددين ({selectedAgentIds.length})
              </button>
            </div>
          )}

          {tab === 'offices' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                {offices.map((o) => (
                  <label key={o.id} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedOfficeIds.includes(o.id)}
                        onChange={() => toggleId(selectedOfficeIds, setSelectedOfficeIds, o.id)}
                      />
                      <span className="text-xs font-bold text-slate-800">{o.office_name}</span>
                    </div>
                    <span className="text-xs text-slate-500">{(o.phones || [])[0] || '—'}</span>
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={selectedOfficeIds.length === 0 || sending}
                onClick={handleSendToOffices}
                className="px-4 py-2.5 rounded-xl bg-slate-900 text-amber-400 text-xs font-bold disabled:opacity-50"
              >
                {sending ? 'جاري الإرسال...' : `تسجيل إرسال للمكاتب المحددة (${selectedOfficeIds.length})`}
              </button>
            </div>
          )}

          {tab === 'external' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                {externalBrokers.map((b) => (
                  <label key={b.id} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedExternalIds.includes(b.id)}
                        onChange={() => toggleId(selectedExternalIds, setSelectedExternalIds, b.id)}
                      />
                      <span className="text-xs font-bold text-slate-800">{b.full_name}</span>
                    </div>
                    <span className="text-xs text-slate-500 font-mono">{b.phone || '—'}</span>
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={selectedExternalIds.length === 0}
                onClick={async () => {
                  await navigator.clipboard.writeText(buildSanitizedText()).catch(() => {});
                  setStatusMsg(`تم نسخ العرض المنقّح لمشاركته مع ${selectedExternalIds.length} مسوق خارجي.`);
                }}
                className="px-4 py-2.5 rounded-xl bg-slate-900 text-amber-400 text-xs font-bold disabled:opacity-50"
              >
                نسخ ومشاركة مع المحددين ({selectedExternalIds.length})
              </button>
            </div>
          )}

          {tab === 'client' && (
            <div className="space-y-3">
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              >
                <option value="">اختر العميل من القائمة...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedClientId || sending}
                onClick={handleSendToClient}
                className="px-4 py-2.5 rounded-xl bg-slate-900 text-amber-400 text-xs font-bold disabled:opacity-50"
              >
                {sending ? 'جاري التوليد...' : 'توليد رابط مشاركة خاص بالعميل ونسخه'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
