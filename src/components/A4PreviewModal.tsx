import React, { useState } from 'react';
import { Printer, X, EyeOff, Eye, MessageCircle, Check, ExternalLink } from 'lucide-react';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP } from '../../shared/constants.js';
import { apiFetch } from '../api/client';

interface A4PreviewModalProps {
  property: any;
  user: any;
  companySettings?: Record<string, string>;
  onClose: () => void;
}

export const A4PreviewModal: React.FC<A4PreviewModalProps> = ({
  property,
  user,
  companySettings = {},
  onClose,
}) => {
  const jobRole = user?.job_role || (user?.role === 'admin' ? 'super_admin' : 'agent');
  const canInternalPrint = jobRole === 'super_admin' || jobRole === 'sales_manager';
  const [showExactLocation, setShowExactLocation] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);

  const revealExact = canInternalPrint && showExactLocation;
  const watermarkText = `[${user?.full_name || 'مستخدم'} - ${new Date().toLocaleDateString('ar-KW')} - ${new Date().toLocaleTimeString('ar-KW', { hour: '2-digit', minute: '2-digit' })}]`;

  const opLabel = OPERATION_TYPES.find((o) => o.value === property.operation_type)?.label || 'بيع';
  const opHeaderMap: Record<string, string> = {
    sale: 'عرض عقار للبيع',
    buy: 'طلب شراء عقار',
    rent: 'عرض عقار للإيجار',
    exchange: 'عرض عقار للبدل',
  };
  const sheetTitle = opHeaderMap[property.operation_type] || `عرض عقار لـ${opLabel}`;
  const typeInfo = PROPERTY_TYPE_MAP[property.property_type];

  const companyName = companySettings.company_name || 'فيلا للسمسرة العقارية';
  const companyLogo = !companySettings.company_logo || companySettings.company_logo === '/villa-logo.jpg'
    ? '/villa-logo.png'
    : companySettings.company_logo;
  const companyPhone = companySettings.company_phone || '22458899 / 99887766';
  const companyAddress = companySettings.company_address || 'الكويت - شرق';
  const companyEmail = companySettings.company_email || '';
  const companyTwitter = companySettings.company_twitter || '';
  const companyInstagram = companySettings.company_instagram || '';
  const companyTiktok = companySettings.company_tiktok || '';

  const allMedia = Array.isArray(property.media) ? property.media : [];
  const mainPhoto = allMedia.find((m: any) => m.media_type === 'image' && m.media_category !== 'floorplan');
  const floorplanPhoto = allMedia.find((m: any) => m.media_type === 'image' && m.media_category === 'floorplan');

  const features: string[] = [];
  if (property.site_nature) features.push(`الموقع: ${property.site_nature}${property.site_nature_details ? ` (${property.site_nature_details})` : ''}`);
  if (property.land_shape) features.push(`واجهة الأرض: ${property.land_shape}`);
  if (property.dimensions) features.push(`الأبعاد: ${property.dimensions}`);
  if (property.frontage) features.push(`الواجهة: ${property.frontage}`);
  if (property.setback) features.push(`الارتداد: ${property.setback}`);
  if (property.annual_income > 0) features.push(`الدخل السنوي: ${Number(property.annual_income).toLocaleString('en-US')} د.ك (العائد ${property.roi_percent}%)`);
  Object.entries({ ...(property.general_specs || {}), ...(property.technical_specs || {}) })
    .filter(([k, v]) => k !== 'rooms' && k !== 'bathrooms' && v !== '' && v !== null && v !== undefined && (k === 'has_basement' || v !== false))
    .forEach(([k, v]) => {
      features.push(`${translateSpecKey(k)}: ${v === true ? 'نعم' : v === false ? 'لا' : String(v)}`);
    });
  if (property.public_description) {
    features.push(property.public_description);
  } else if (property.notes && revealExact) {
    features.push(property.notes);
  }

  const buildWhatsappText = () => {
    const socialLine = [
      companyInstagram ? `IG: @${companyInstagram}` : null,
      companyTwitter ? `X: @${companyTwitter}` : null,
      companyTiktok ? `TikTok: @${companyTiktok}` : null,
    ].filter(Boolean).join(' | ');

    return [
      `🏢 *${companyName}*`,
      `📌 *${sheetTitle} — ${typeInfo?.label || ''}*`,
      property.property_code ? `🔖 الكود: *${property.property_code}*` : null,
      `📍 المنطقة: ${property.governorate} - ${property.area}`,
      property.area_sqm ? `📐 المساحة: ${Number(property.area_sqm).toLocaleString('en-US')} م²` : null,
      property.asking_price ? `💰 السعر المطلوب: ${Number(property.asking_price).toLocaleString('en-US')} د.ك` : null,
      property.public_description ? `📝 ${property.public_description}` : null,
      `📞 للتواصل: ${companyPhone}`,
      companyEmail ? `✉️ ${companyEmail}` : null,
      socialLine ? `🌐 ${socialLine}` : null,
    ].filter(Boolean).join('\n');
  };

  const handleCopyWhatsapp = () => {
    navigator.clipboard.writeText(buildWhatsappText());
    setCopiedWa(true);
    setTimeout(() => setCopiedWa(false), 2500);
  };

  const handleOpenWhatsapp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(buildWhatsappText())}`, '_blank', 'noopener,noreferrer');
  };

  const handlePrint = async () => {
    try {
      await apiFetch('/api/reports/audit-logs', {
        method: 'POST',
        body: JSON.stringify({
          action: revealExact ? 'print_a4_internal_exact' : 'print_a4_client',
          entity_type: 'property',
          entity_id: property.id || null,
          details: `طباعة عرض ${property.property_code || 'مسودة'}`,
        }),
      });
    } catch {
      // Non-blocking audit log
    }
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-sm overflow-y-auto p-4 md:p-8 flex justify-center items-start">
      <div className="w-full max-w-[210mm] space-y-5">
        {/* Toolbar */}
        <div className="no-print bg-[#FBF9F5] rounded-2xl shadow-lg p-3 flex flex-wrap items-center justify-between gap-2.5 border-2 border-[#D4B48E]">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handlePrint}
              className="flex items-center gap-2 bg-[#8D91AC] hover:bg-[#767a96] text-white px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer shadow-sm"
            >
              <Printer className="w-4 h-4" />
              طباعة / تصدير A4 PDF
            </button>
            <button
              onClick={handleCopyWhatsapp}
              className="flex items-center gap-1.5 bg-[#D4B48E]/25 hover:bg-[#D4B48E]/40 text-slate-800 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer border border-[#D4B48E]"
            >
              {copiedWa ? <Check className="w-4 h-4 text-emerald-700" /> : <MessageCircle className="w-4 h-4 text-emerald-700" />}
              {copiedWa ? 'تم النسخ' : 'نسخ لواتساب'}
            </button>
            <button
              onClick={handleOpenWhatsapp}
              className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              فتح واتساب مباشرة
            </button>
            {canInternalPrint && (
              <button
                onClick={() => setShowExactLocation(!showExactLocation)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  showExactLocation
                    ? 'bg-amber-100 border-amber-400 text-amber-950'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                {showExactLocation ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                {showExactLocation ? 'إظهار الموقع الدقيق (طباعة داخلية)' : 'إخفاء الموقع الدقيق (نسخة عميل)'}
              </button>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded-xl cursor-pointer"
            title="إغلاق المعاينة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* PAGE 1: Property Offer Sheet */}
        <div className="print-only-sheet bg-[#FBF9F5] w-full min-h-[297mm] mx-auto shadow-2xl overflow-hidden border border-[#D4B48E]/50 flex flex-col justify-between">
          {/* Flush Top Dual-Color Bar */}
          <div className="flex h-2 w-full">
            <div className="w-[65%] bg-[#8D91AC]" />
            <div className="w-[35%] bg-[#D4B48E]" />
          </div>

          <div className="px-9 py-6 flex-1 flex flex-col justify-between">
            <div>
              {/* Top Row: Code & Agent Pill + VILLA Logo */}
              <div className="flex items-center justify-between gap-4 mb-6">
                <div className="bg-white border border-[#D4B48E]/60 rounded-xl px-4 py-2 text-xs text-slate-700 flex items-center gap-4 shadow-xs">
                  <span>
                    الكود: <strong className="text-slate-900">{property.property_code || 'مسودة'}</strong>
                  </span>
                  <span className="text-[#D4B48E]">|</span>
                  <span>
                    الوسيط: <strong className="text-slate-900">{property.created_by_name || user?.full_name || 'فريق فيلا'}</strong>
                  </span>
                </div>
                <img src={companyLogo} alt={companyName} className="h-14 w-auto object-contain" />
              </div>

              {/* Rounded Cream Title Header */}
              <div className="max-w-md mx-auto bg-[#F4EFE6] border border-[#D4B48E] rounded-2xl py-3 px-8 text-center mb-7 shadow-xs">
                <h1 className="text-2xl font-extrabold text-slate-800">{sheetTitle}</h1>
              </div>

              {/* Property Data 3x3 Grid */}
              <div className="mb-6">
                <div className="inline-block border-b-2 border-[#D4B48E] pb-1 mb-3">
                  <h2 className="text-sm font-extrabold text-[#6b708f]">بيانات العقار</h2>
                </div>
                <div className="bg-white/60 border border-slate-200/70 rounded-2xl p-3 grid grid-cols-3 gap-2.5">
                  <GridCell label="المحافظة" value={property.governorate || '-'} />
                  <GridCell label="المنطقة" value={property.area || '-'} />
                  <GridCell label="القطعة" value={revealExact ? (property.block || '-') : '-'} />
                  <GridCell label="الشارع" value={revealExact ? (property.street || '-') : '-'} />
                  <GridCell label="القسيمة" value={revealExact ? (property.plot_number || '-') : '-'} />
                  <GridCell label="المنزل" value={revealExact ? (property.plot_number || '-') : '-'} />
                  <GridCell label="المساحة" value={property.area_sqm ? `${Number(property.area_sqm).toLocaleString('en-US')} م²` : '-'} />
                  <GridCell label="السعر" value={property.asking_price ? `${Number(property.asking_price).toLocaleString('en-US')} د.ك` : '-'} />
                  <GridCell label="الكود" value={property.property_code || 'مسودة'} />
                </div>
              </div>

              {/* Features Bullet List */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-5 mb-6 shadow-xs">
                <h2 className="text-sm font-extrabold text-[#6b708f] border-b border-[#D4B48E]/50 pb-2 mb-3">
                  مميزات العقار
                </h2>
                {features.length === 0 ? (
                  <p className="text-xs text-slate-400">عقار مميز بمواصفات عالية.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-slate-700">
                    {features.map((f, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D4B48E] mt-1.5 shrink-0" />
                        <span className="font-semibold">{f}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Prominent Asking Price Box */}
              <div className="bg-[#F4EFE6] border border-[#D4B48E] rounded-2xl py-4 px-6 text-center mb-6 shadow-xs">
                <div className="text-xs font-bold text-slate-500 mb-1">السعر المطلوب</div>
                <div className="text-3xl font-extrabold text-[#6b708f]">
                  {property.asking_price
                    ? `${Number(property.asking_price).toLocaleString('en-US')} د.ك`
                    : 'على السوم'}
                </div>
              </div>
            </div>

            {/* Contact Card & Centered Mini Footer */}
            <div className="space-y-3">
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 text-center space-y-1 shadow-xs">
                <div className="text-xs font-extrabold text-[#6b708f] text-right">للاستفسار والتواصل</div>
                <div className="text-sm font-extrabold text-slate-900" dir="ltr">{companyPhone}</div>
                <div className="text-[11px] text-slate-500">{companyAddress}</div>
                {(companyEmail || companyTwitter || companyInstagram || companyTiktok) && (
                  <div className="flex flex-wrap justify-center gap-3 text-[10px] text-[#6b708f] font-bold pt-1" dir="ltr">
                    {companyEmail && <span>✉ {companyEmail}</span>}
                    {companyTwitter && <span>X: @{companyTwitter}</span>}
                    {companyInstagram && <span>IG: @{companyInstagram}</span>}
                    {companyTiktok && <span>TikTok: @{companyTiktok}</span>}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 pt-2.5 flex flex-col items-center justify-center gap-1">
                <div className="text-xs font-extrabold text-[#6b708f] tracking-wider">VILLA</div>
                <div className="text-[10px] text-slate-400">Real Estate Co.</div>
                <div className="text-[9px] text-slate-300 font-mono">{watermarkText}</div>
              </div>
            </div>
          </div>
        </div>

        {/* PAGE 2: Visual Attachments (Main Photo + Floorplan) */}
        <div
          className="print-only-sheet bg-[#FBF9F5] w-full min-h-[297mm] mx-auto shadow-2xl overflow-hidden border border-[#D4B48E]/50 flex flex-col justify-between"
          style={{ pageBreakBefore: 'always' }}
        >
          {/* Flush Top Dual-Color Bar */}
          <div className="flex h-2 w-full">
            <div className="w-[65%] bg-[#8D91AC]" />
            <div className="w-[35%] bg-[#D4B48E]" />
          </div>

          <div className="px-9 py-6 flex-1 flex flex-col justify-between">
            <div className="space-y-4">
              {/* Top Logo */}
              <div className="flex items-center justify-between">
                <div className="text-xs font-extrabold text-[#6b708f]">
                  {property.property_code || 'عرض عقار'}
                </div>
                <img src={companyLogo} alt={companyName} className="h-14 w-auto object-contain" />
              </div>

              {/* Main Property Photo Frame */}
              <div>
                <div className="text-xs font-extrabold text-slate-800 mb-1.5">صورة العقار</div>
                <div className="h-[100mm] rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden">
                  {mainPhoto ? (
                    <img src={mainPhoto.file_path} alt="صورة العقار" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-xs text-slate-400">لا توجد صورة مرفقة</span>
                  )}
                </div>
              </div>

              {/* Floorplan Frame */}
              <div>
                <div className="text-xs font-extrabold text-slate-800 mb-1.5">مخطط العقار</div>
                <div className="h-[100mm] rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden">
                  {floorplanPhoto ? (
                    <img src={floorplanPhoto.file_path} alt="مخطط العقار" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-xs text-slate-400">لا يوجد مخطط مرفق</span>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Contact Pill & Centered Footer */}
            <div className="space-y-3 mt-4">
              <div className="bg-white border border-slate-200 rounded-xl py-2 px-4 text-center text-xs font-extrabold text-slate-800" dir="ltr">
                {companyPhone}
              </div>
              <div className="border-t border-slate-200 pt-2.5 flex flex-col items-center justify-center gap-1">
                <div className="text-xs font-extrabold text-[#6b708f] tracking-wider">VILLA</div>
                <div className="text-[10px] text-slate-400">Real Estate Co.</div>
                <div className="text-[9px] text-slate-300 font-mono">{watermarkText}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const GridCell: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-[#FBF9F5] border border-slate-200/80 border-r-2 border-r-[#8D91AC] rounded-xl px-3 py-2">
    <div className="text-[10px] font-bold text-[#8D91AC] mb-0.5">{label}</div>
    <div className="text-xs font-extrabold text-slate-900">{value}</div>
  </div>
);

function translateSpecKey(key: string): string {
  const map: Record<string, string> = {
    floors: 'عدد الأدوار',
    has_basement: 'يوجد سرداب',
    rooms: 'عدد الغرف',
    bathrooms: 'الحمامات',
    elevator: 'مصعد',
    central_ac: 'تكييف مركزي',
    parking: 'مواقف السيارات',
    maid_room: 'غرفة خادمة',
    driver_room: 'غرفة سائق',
    pool: 'مسبح',
    garden: 'حديقة',
    building_age: 'عمر البناء',
    finishing: 'التشطيب',
    rented_floor: 'الدور المؤجر',
    land_use: 'الاستخدام',
    soil_test: 'فحص التربة',
    build_status: 'حالة الأرض',
    building_floors: 'عدد الأدوار',
    total_apartments: 'إجمالي الشقق',
    occupancy_rate: 'نسبة الإشغال',
    license_type: 'نوع الترخيص',
    floor_number: 'رقم الدور',
    sea_view: 'إطلالة بحرية',
    power_capacity: 'القدرة الكهربائية',
    activity_type: 'النشاط المسموح',
    mezzanine: 'ميزانين',
  };
  return map[key] || key;
}
