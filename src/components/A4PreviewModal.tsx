import React, { useState } from 'react';
import { Printer, X, EyeOff, Eye, MessageCircle, Check, ExternalLink } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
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
  const isAdmin = user?.role === 'admin';
  const [showExactLocation, setShowExactLocation] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);

  const revealExact = isAdmin && showExactLocation;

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
  const companyActivity = companySettings.company_activity || 'VILLA Real Estate Co.';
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

  // Build property features bullet list
  const features: string[] = [];
  if (property.site_nature) features.push(`طبيعة الموقع: ${property.site_nature}${property.site_nature_details ? ` (${property.site_nature_details})` : ''}`);
  if (property.dimensions) features.push(`الأبعاد: ${property.dimensions}`);
  if (property.frontage) features.push(`الواجهة: ${property.frontage}`);
  if (property.setback) features.push(`الارتداد: ${property.setback}`);
  if (property.annual_income > 0) features.push(`الدخل السنوي: ${Number(property.annual_income).toLocaleString('en-US')} د.ك (العائد ${property.roi_percent}%)`);
  Object.entries({ ...(property.general_specs || {}), ...(property.technical_specs || {}) })
    .filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false)
    .forEach(([k, v]) => {
      features.push(`${translateSpecKey(k)}: ${v === true ? 'نعم' : String(v)}`);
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
    const url = `https://wa.me/?text=${encodeURIComponent(buildWhatsappText())}`;
    window.open(url, '_blank', 'noopener,noreferrer');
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
      <div className="w-full max-w-[215mm] space-y-4">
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
            {isAdmin && (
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
        <div className="print-only-sheet bg-[#FBF9F5] w-full min-h-[297mm] mx-auto shadow-2xl rounded-lg border-2 border-[#D4B48E] p-7 text-slate-800 flex flex-col justify-between">
          <div>
            {/* Double Top Frame (#D4B48E + #8D91AC) */}
            <div className="border-t-4 border-[#D4B48E] pt-1 mb-5">
              <div className="border-t-2 border-[#8D91AC] pt-4 flex flex-wrap items-center justify-between gap-4">
                <BrandLogo
                  size="lg"
                  companyName={companyName}
                  companyActivity={companyActivity}
                  companyLogo={companyLogo}
                />
                <div className="bg-white border-2 border-[#8D91AC]/50 rounded-xl px-4 py-2.5 text-left space-y-1 shadow-sm">
                  <div className="text-xs font-bold text-[#8D91AC]">
                    الكود: <span className="text-slate-900 font-extrabold">{property.property_code || 'مسودة'}</span>
                  </div>
                  <div className="text-xs font-bold text-[#8D91AC]">
                    الوسيط: <span className="text-slate-800">{property.created_by_name || user?.full_name || 'فريق فيلا'}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    التاريخ: {new Date().toLocaleDateString('ar-KW')}
                  </div>
                </div>
              </div>
            </div>

            {/* Cream Rounded Title Header */}
            <div className="bg-[#EFE9DC] border-2 border-[#D4B48E] rounded-2xl py-3 px-6 text-center mb-6 shadow-sm">
              <h1 className="text-2xl font-extrabold text-slate-900">
                {sheetTitle} ({typeInfo?.label || ''})
              </h1>
            </div>

            {/* Property Data 3x3 Grid */}
            <div className="mb-6">
              <h2 className="text-sm font-extrabold text-[#5d617a] mb-2.5 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#D4B48E]" />
                بيانات العقار
              </h2>
              <div className="grid grid-cols-3 gap-3">
                <GridCell label="المحافظة" value={property.governorate || '-'} />
                <GridCell label="المنطقة" value={property.area || '-'} />
                <GridCell label="القطعة" value={revealExact ? (property.block || '-') : '-'} />
                <GridCell label="الشارع" value={revealExact ? (property.street || '-') : '-'} />
                <GridCell label="القسيمة" value={revealExact ? (property.plot_number || '-') : '-'} />
                <GridCell label="المنزل" value={revealExact ? (property.plot_number || '-') : '-'} />
                <GridCell label="المساحة (م²)" value={property.area_sqm ? `${Number(property.area_sqm).toLocaleString('en-US')} م²` : '-'} />
                <GridCell label="السعر (د.ك)" value={property.asking_price ? `${Number(property.asking_price).toLocaleString('en-US')} د.ك` : '-'} />
                <GridCell label="الكود" value={property.property_code || 'مسودة'} highlight />
              </div>
            </div>

            {/* Features Bullet List */}
            <div className="bg-white border border-[#D4B48E]/70 rounded-2xl p-5 mb-6 shadow-sm">
              <h2 className="text-sm font-extrabold text-[#5d617a] border-b border-[#EFE9DC] pb-2 mb-3">
                مميزات العقار
              </h2>
              {features.length === 0 ? (
                <p className="text-xs text-slate-400">عقار مميز بمواصفات عالية.</p>
              ) : (
                <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-700">
                  {features.map((f, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#D4B48E] mt-1.5 shrink-0" />
                      <span className="font-semibold">{f}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Prominent Asking Price Box */}
            <div className="bg-gradient-to-l from-[#8D91AC] to-[#6e728e] text-white rounded-2xl p-5 text-center border-2 border-[#D4B48E] shadow-md mb-6">
              <div className="text-xs font-bold text-[#FBF9F5]/90 mb-1">السعر المطلوب</div>
              <div className="text-3xl font-extrabold tracking-wide text-[#FBF9F5]">
                {property.asking_price
                  ? `${Number(property.asking_price).toLocaleString('en-US')} د.ك`
                  : 'على السوم / يرجى التواصل'}
              </div>
            </div>
          </div>

          {/* Contact Card & Footer */}
          <div className="bg-white border-2 border-[#8D91AC]/40 rounded-2xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[#5d617a]">للاستفسار والتواصل</div>
                <div className="text-sm font-extrabold text-slate-900 mt-0.5" dir="ltr">{companyPhone}</div>
                <div className="text-[11px] text-slate-600">{companyAddress}</div>
              </div>
              <img src={companyLogo} alt={companyName} className="h-12 w-auto object-contain" />
            </div>
            {(companyEmail || companyTwitter || companyInstagram || companyTiktok) && (
              <div className="flex flex-wrap justify-center gap-4 text-[11px] text-[#5d617a] font-bold pt-2 border-t border-[#EFE9DC]" dir="ltr">
                {companyEmail && <span>✉ {companyEmail}</span>}
                {companyTwitter && <span>X: @{companyTwitter}</span>}
                {companyInstagram && <span>IG: @{companyInstagram}</span>}
                {companyTiktok && <span>TikTok: @{companyTiktok}</span>}
              </div>
            )}
          </div>
        </div>

        {/* PAGE 2: Visual Attachments (Main Photo + Floorplan) */}
        <div
          className="print-only-sheet bg-[#FBF9F5] w-full min-h-[297mm] mx-auto shadow-2xl rounded-lg border-2 border-[#D4B48E] p-7 text-slate-800 flex flex-col justify-between"
          style={{ pageBreakBefore: 'always' }}
        >
          <div className="space-y-5">
            {/* Page 2 Header */}
            <div className="border-b-2 border-[#D4B48E] pb-3 flex items-center justify-between">
              <BrandLogo
                size="md"
                companyName={companyName}
                companyActivity={companyActivity}
                companyLogo={companyLogo}
              />
              <div className="text-xs font-extrabold text-[#5d617a]">
                المرفقات البصرية — {property.property_code || 'عرض عقار'}
              </div>
            </div>

            {/* Main Property Photo Frame */}
            <div className="bg-white border-2 border-[#8D91AC]/40 rounded-2xl p-4 shadow-sm">
              <div className="text-xs font-extrabold text-[#5d617a] mb-2">صورة العقار الرئيسية</div>
              <div className="h-[105mm] rounded-xl bg-[#EFE9DC]/40 border border-[#D4B48E]/40 flex items-center justify-center overflow-hidden">
                {mainPhoto ? (
                  <img src={mainPhoto.file_path} alt="صورة العقار" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-400 font-semibold">لم يتم إرفاق صورة رئيسية للعقار</span>
                )}
              </div>
            </div>

            {/* Floorplan Frame */}
            <div className="bg-white border-2 border-[#8D91AC]/40 rounded-2xl p-4 shadow-sm">
              <div className="text-xs font-extrabold text-[#5d617a] mb-2">مخطط العقار (الكروكي)</div>
              <div className="h-[105mm] rounded-xl bg-[#EFE9DC]/40 border border-[#D4B48E]/40 flex items-center justify-center overflow-hidden">
                {floorplanPhoto ? (
                  <img src={floorplanPhoto.file_path} alt="مخطط العقار" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-400 font-semibold">لا يوجد مخطط (كروكي) مرفق</span>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Contact Strip */}
          <div className="border-t-2 border-[#8D91AC] pt-3 mt-4 flex flex-wrap justify-between items-center text-xs text-slate-700 font-bold">
            <span>{companyName}</span>
            <span>{companyAddress}</span>
            <span dir="ltr" className="text-[#5d617a]">{companyPhone}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

const GridCell: React.FC<{ label: string; value: string; highlight?: boolean }> = ({
  label,
  value,
  highlight = false,
}) => (
  <div className={`rounded-xl p-3 border ${highlight ? 'bg-[#8D91AC]/15 border-[#8D91AC]' : 'bg-white border-[#D4B48E]/50'}`}>
    <div className="text-[11px] font-bold text-[#8D91AC] mb-0.5">{label}</div>
    <div className="text-xs font-extrabold text-slate-900">{value}</div>
  </div>
);

function translateSpecKey(key: string): string {
  const map: Record<string, string> = {
    floors: 'الأدوار',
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
