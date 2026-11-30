import React, { useState } from 'react';
import { Printer, X, EyeOff, Eye, MessageCircle, Check } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP, FOLLOW_UP_STATUSES } from '../../shared/constants.js';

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
  const canViewOwner = user?.role === 'admin' || (!property.hide_owner_from_staff && user?.can_view_owner_details);
  const [clientCopyMode, setClientCopyMode] = useState(true);
  const [copiedWa, setCopiedWa] = useState(false);

  const hideOwner = clientCopyMode || !canViewOwner || property.owner_details_hidden;
  const opLabel = OPERATION_TYPES.find((o) => o.value === property.operation_type)?.label || property.operation_type;
  const typeInfo = PROPERTY_TYPE_MAP[property.property_type];
  const statusLabel = FOLLOW_UP_STATUSES.find((s) => s.value === property.followup_status)?.label || 'متاح';

  const companyName = companySettings.company_name || 'فيلا لأعمال السمسرة';
  const companyActivity = companySettings.company_activity || 'إدارة العقارات والاستثمارات — الكويت';
  const companyLogo = !companySettings.company_logo || companySettings.company_logo === '/villa-logo.jpg' ? '/villa-logo.png' : companySettings.company_logo;
  const companyPhone = companySettings.company_phone || '22458899 / 99887766';
  const companyAddress = companySettings.company_address || 'الكويت - شرق';
  const companyEmail = companySettings.company_email || '';
  const companyTwitter = companySettings.company_twitter || '';
  const companyInstagram = companySettings.company_instagram || '';
  const companyTiktok = companySettings.company_tiktok || '';

  const isIncomeBuilding = ['investment_building', 'commercial_building', 'commercial_complex'].includes(property.property_type);
  const incomeUnits = property.income_units || [];

  const handleCopyWhatsapp = () => {
    const socialLine = [
      companyInstagram ? `IG: @${companyInstagram}` : null,
      companyTwitter ? `X: @${companyTwitter}` : null,
      companyTiktok ? `TikTok: @${companyTiktok}` : null,
    ].filter(Boolean).join(' | ');

    const lines = [
      `🏢 *${companyName}*`,
      `📌 *عرض عقاري: ${opLabel} ${typeInfo?.label || ''}*`,
      property.property_code ? `🔖 رمز العقار: *${property.property_code}*` : '🔖 (معاينة قبل الاعتماد)',
      `📍 الموقع: ${property.governorate} - ${property.area}${property.block ? ` - قطعة ${property.block}` : ''}`,
      property.area_sqm ? `📐 المساحة: ${Number(property.area_sqm).toLocaleString('en-US')} م²` : null,
      property.site_nature ? `🧭 طبيعة الموقع: ${property.site_nature}` : null,
      property.asking_price ? `💰 السعر المطلوب: ${Number(property.asking_price).toLocaleString('en-US')} د.ك` : null,
      property.annual_income > 0 ? `📈 الدخل السنوي: ${Number(property.annual_income).toLocaleString('en-US')} د.ك (${property.roi_percent}%)` : null,
      property.notes ? `📝 ملاحظات: ${property.notes}` : null,
      `📞 للتواصل: ${companyPhone}`,
      companyEmail ? `✉️ ${companyEmail}` : null,
      socialLine ? `🌐 ${socialLine}` : null,
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n'));
    setCopiedWa(true);
    setTimeout(() => setCopiedWa(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm overflow-y-auto p-4 md:p-8 flex justify-center items-start">
      <div className="w-full max-w-[215mm] space-y-4">
        {/* Toolbar (hidden on print) */}
        <div className="no-print bg-white rounded-xl shadow-lg p-3 flex flex-wrap items-center justify-between gap-3 border border-emerald-200">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => window.print()}
              className="flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              طباعة ورقة A4 / PDF
            </button>
            <button
              onClick={handleCopyWhatsapp}
              className="flex items-center gap-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
            >
              {copiedWa ? <Check className="w-4 h-4 text-emerald-700" /> : <MessageCircle className="w-4 h-4" />}
              {copiedWa ? 'تم نسخ رسالة الواتساب' : 'نسخ لواتساب (بدون بيانات سرية)'}
            </button>
            {canViewOwner && (
              <button
                onClick={() => setClientCopyMode(!clientCopyMode)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  clientCopyMode
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                }`}
              >
                {clientCopyMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {clientCopyMode ? 'نسخة عميل (بيانات المالك محجوبة)' : 'نسخة داخلية (تظهر بيانات المالك)'}
              </button>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer"
            title="إغلاق المعاينة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* A4 Printable Sheet */}
        <div className="print-only-sheet bg-white w-full min-h-[297mm] mx-auto shadow-2xl rounded-lg border border-emerald-100 p-8 text-slate-800 flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between border-b-2 border-emerald-700 pb-4 mb-6">
              <BrandLogo size="lg" companyName={companyName} companyActivity={companyActivity} companyLogo={companyLogo} />
              <div className="text-left">
                <div className="inline-block bg-emerald-800 text-white px-4 py-1.5 rounded-lg font-bold text-base mb-1">
                  {property.property_code || 'مسودة — بدون رمز'}
                </div>
                <div className="text-xs text-slate-500">
                  تاريخ الطباعة: {new Date().toLocaleDateString('ar-KW')}
                </div>
                <div className="text-xs font-semibold text-emerald-700">
                  الحالة: {statusLabel}
                </div>
              </div>
            </div>

            {/* Banner Summary */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 mb-6 grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-emerald-700">نوع العملية</div>
                <div className="font-bold text-emerald-950">{opLabel}</div>
              </div>
              <div>
                <div className="text-xs text-emerald-700">نوع العقار</div>
                <div className="font-bold text-emerald-950">
                  {typeInfo?.label} ({typeInfo?.code})
                </div>
              </div>
              <div>
                <div className="text-xs text-emerald-700">السعر المطلوب</div>
                <div className="font-bold text-emerald-950">
                  {property.asking_price ? `${Number(property.asking_price).toLocaleString('en-US')} د.ك` : 'غير محدد'}
                </div>
                {property.asking_price && property.area_sqm > 0 && (
                  <div className="text-[11px] text-emerald-700 font-semibold">
                    ({Math.round(Number(property.asking_price) / Number(property.area_sqm)).toLocaleString('en-US')} د.ك/م²)
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-emerald-700">السوم الحالي</div>
                <div className="font-bold text-emerald-950">
                  {property.current_offer_price ? `${Number(property.current_offer_price).toLocaleString('en-US')} د.ك` : 'لا يوجد'}
                </div>
              </div>
            </div>

            {/* Address & Land */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-6">
              <div className="border border-slate-200 rounded-xl p-4">
                <h3 className="font-bold text-emerald-900 border-b border-emerald-100 pb-2 mb-3 text-sm">
                  بيانات الموقع والعنوان
                </h3>
                <dl className="grid grid-cols-2 gap-y-2 text-sm">
                  <dt className="text-slate-500">المحافظة:</dt>
                  <dd className="font-semibold">{property.governorate || '-'}</dd>
                  <dt className="text-slate-500">المنطقة:</dt>
                  <dd className="font-semibold">{property.area || '-'}</dd>
                  <dt className="text-slate-500">القطعة:</dt>
                  <dd className="font-semibold">{property.block || '-'}</dd>
                  <dt className="text-slate-500">الشارع / الجادة:</dt>
                  <dd className="font-semibold">
                    {property.street || '-'} {property.avenue ? `/ جادة ${property.avenue}` : ''}
                  </dd>
                  <dt className="text-slate-500">القسيمة / المنزل:</dt>
                  <dd className="font-semibold">{property.plot_number || '-'}</dd>
                </dl>
              </div>

              <div className="border border-slate-200 rounded-xl p-4">
                <h3 className="font-bold text-emerald-900 border-b border-emerald-100 pb-2 mb-3 text-sm">
                  بيانات الأرض والموقع
                </h3>
                <dl className="grid grid-cols-2 gap-y-2 text-sm">
                  <dt className="text-slate-500">المساحة:</dt>
                  <dd className="font-semibold">{property.area_sqm ? `${property.area_sqm} م²` : '-'}</dd>
                  <dt className="text-slate-500">الأبعاد:</dt>
                  <dd className="font-semibold">{property.dimensions || '-'}</dd>
                  <dt className="text-slate-500">الواجهة / الارتداد:</dt>
                  <dd className="font-semibold">
                    {property.frontage || '-'} {property.setback ? `/ ارتداد ${property.setback}` : ''}
                  </dd>
                  <dt className="text-slate-500">طبيعة الموقع:</dt>
                  <dd className="font-semibold">{property.site_nature || '-'}</dd>
                </dl>
              </div>
            </div>

            {/* General & Technical Specs */}
            <div className="border border-slate-200 rounded-xl p-4 mb-6">
              <h3 className="font-bold text-emerald-900 border-b border-emerald-100 pb-2 mb-3 text-sm">
                المواصفات العامة والفنية
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                {Object.entries({ ...(property.general_specs || {}), ...(property.technical_specs || {}) })
                  .filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false)
                  .map(([k, v]) => (
                    <div key={k} className="bg-slate-50 px-3 py-1.5 rounded-lg">
                      <span className="text-slate-500 text-xs block">{translateSpecKey(k)}</span>
                      <span className="font-semibold text-slate-800">{v === true ? 'نعم' : String(v)}</span>
                    </div>
                  ))}
              </div>
            </div>

            {/* Income Units for B, CB, CC */}
            {isIncomeBuilding && incomeUnits.length > 0 && (
              <div className="border border-emerald-200 rounded-xl p-4 mb-6 bg-emerald-50/30">
                <h3 className="font-bold text-emerald-900 border-b border-emerald-200 pb-2 mb-3 text-sm">
                  تفاصيل الوحدات والدخل الاستثماري
                </h3>
                <table className="w-full text-sm text-right mb-3">
                  <thead>
                    <tr className="border-b border-emerald-200 text-emerald-800">
                      <th className="py-1.5">النموذج / الوحدة</th>
                      <th className="py-1.5">العدد</th>
                      <th className="py-1.5">الإيجار الشهري</th>
                      <th className="py-1.5">الإجمالي الشهري</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incomeUnits.map((u: any, i: number) => (
                      <tr key={i} className="border-b border-emerald-100">
                        <td className="py-1.5 font-medium">{u.model_name}</td>
                        <td className="py-1.5">{u.unit_count}</td>
                        <td className="py-1.5">{Number(u.monthly_rent).toLocaleString('en-US')} د.ك</td>
                        <td className="py-1.5 font-semibold">
                          {(Number(u.unit_count) * Number(u.monthly_rent)).toLocaleString('en-US')} د.ك
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="grid grid-cols-3 gap-3 bg-emerald-800 text-white p-3 rounded-lg text-center">
                  <div>
                    <div className="text-xs text-emerald-200">إجمالي الدخل الشهري</div>
                    <div className="font-bold">{Number(property.monthly_income || 0).toLocaleString('en-US')} د.ك</div>
                  </div>
                  <div>
                    <div className="text-xs text-emerald-200">إجمالي الدخل السنوي</div>
                    <div className="font-bold">{Number(property.annual_income || 0).toLocaleString('en-US')} د.ك</div>
                  </div>
                  <div>
                    <div className="text-xs text-emerald-200">نسبة العائد الاستثماري</div>
                    <div className="font-bold">{property.roi_percent || 0}%</div>
                  </div>
                </div>
              </div>
            )}

            {/* Notes */}
            {property.notes && (
              <div className="border border-slate-200 rounded-xl p-4 mb-6">
                <h3 className="font-bold text-emerald-900 mb-1.5 text-sm">ملاحظات</h3>
                <p className="text-sm text-slate-700 whitespace-pre-line">{property.notes}</p>
              </div>
            )}

            {/* Owner Section (Only shown in Internal Authorized Copy) */}
            {!hideOwner && (
              <div className="border border-amber-300 bg-amber-50/50 rounded-xl p-4 mb-4">
                <h3 className="font-bold text-amber-900 mb-1 text-xs">بيانات المالك / المصدر (نسخة داخلية سرية)</h3>
                <div className="text-sm flex flex-wrap gap-6">
                  <span>المصدر: {property.source_type === 'direct_owner' ? 'مباشر' : `غير مباشر (${property.cooperating_office_name || 'مكتب متعاون'})`}</span>
                  <span>الاسم: {property.owner_client_name || property.owner_name_override || '-'}</span>
                  <span>الهاتف: {property.owner_client_phone || property.owner_phone_override || '-'}</span>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="border-t-2 border-emerald-700 pt-3 mt-6 space-y-1.5 text-xs text-slate-600">
            <div className="flex flex-wrap justify-between items-center">
              <div className="font-bold text-emerald-900">{companyName}</div>
              <div>{companyAddress}</div>
              <div dir="ltr" className="font-semibold text-emerald-800">{companyPhone}</div>
            </div>
            {(companyEmail || companyTwitter || companyInstagram || companyTiktok) && (
              <div className="flex flex-wrap justify-center gap-4 text-[11px] text-emerald-800 font-semibold pt-1 border-t border-emerald-100" dir="ltr">
                {companyEmail && <span>✉ {companyEmail}</span>}
                {companyTwitter && <span>X: @{companyTwitter}</span>}
                {companyInstagram && <span>IG: @{companyInstagram}</span>}
                {companyTiktok && <span>TikTok: @{companyTiktok}</span>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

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
