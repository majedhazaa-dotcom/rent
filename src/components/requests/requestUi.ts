import { PROPERTY_TYPE_MAP } from '../../../shared/constants.js';

export const INPUT_CLS = 'w-full px-3 py-2 bg-white border border-[#CDD5E0] rounded-xl text-sm font-bold text-[#142840] focus:ring-2 focus:ring-[#D4AD58] focus:border-[#D4AD58] outline-none disabled:bg-[#F3F4F6] disabled:text-slate-500';
export const INPUT_ERR = 'border-[#DC2626] ring-1 ring-[#DC2626]/30';
export const LABEL_CLS = 'block text-xs font-extrabold text-[#142840] mb-1';
export const CARD_CLS = 'bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden';
export const CARD_HDR_NAVY = 'bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between border-b-2 border-[#D4AD58]';
export const BTN_NAVY = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-extrabold cursor-pointer disabled:opacity-50';
export const BTN_GOLD = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer disabled:opacity-50';
export const BTN_LIGHT = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-[#142840] text-xs font-bold cursor-pointer disabled:opacity-50';

export const fmtNum = (v: any) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('en-US'));
export const fmtDate = (v: any) => (v ? String(v).slice(0, 10) : '—');
export const typeLabel = (t: string, types?: { value: string; label: string }[]) =>
  types?.find((x) => x.value === t)?.label || (PROPERTY_TYPE_MAP as any)[t]?.label || t;

export function budgetText(r: any) {
  if (r.budget_mode === 'open') return 'مفتوحة';
  const min = Number(r.budget_min) || 0;
  const max = Number(r.budget_max) || 0;
  const suffix = r.operation_type === 'rent' ? (r.rent_period === 'yearly' ? ' / سنوي' : ' / شهري') : '';
  let base = '';
  if (min && max) base = `${fmtNum(min)} - ${fmtNum(max)} د.ك`;
  else if (max) base = `حتى ${fmtNum(max)} د.ك`;
  else if (min) base = `من ${fmtNum(min)} د.ك`;
  else return 'غير محددة';
  return `${base}${suffix}${r.budget_mode === 'flex' && r.budget_flex_pct ? ` (+${r.budget_flex_pct}%)` : ''}`;
}

export function areaRangeText(r: any) {
  const a = Number(r.min_area_sqm) || 0;
  const b = Number(r.max_area_sqm) || 0;
  if (a && b) return `${fmtNum(a)} - ${fmtNum(b)} م²`;
  if (a) return `من ${fmtNum(a)} م²`;
  if (b) return `حتى ${fmtNum(b)} م²`;
  return '—';
}

export function areasText(r: any) {
  if (Number(r.all_kuwait) === 1 || r.all_kuwait === true) return 'جميع مناطق الكويت';
  const areas: string[] = Array.isArray(r.preferred_areas) ? r.preferred_areas : [];
  const blocks = r.area_blocks || {};
  return areas.map((a) => (blocks[a] ? `${a} (ق ${blocks[a]})` : a)).join('، ') || '—';
}

/** Sanitized request summary — never includes client name, phone or private notes. */
export function buildRequestShareText(r: any, companyName: string, companyPhone: string, types?: { value: string; label: string }[]) {
  const area = areaRangeText(r);
  return [
    `🏢 *${companyName || 'فيلا لأعمال السمسرة'}*`,
    '📋 *طلب عميل*',
    r.request_code ? `🔖 رقم الطلب: ${r.request_code}` : null,
    `📌 مطلوب ${r.operation_type === 'rent' ? 'للإيجار' : 'للشراء'}: ${typeLabel(r.property_type, types)}`,
    `📍 المناطق: ${areasText(r)}`,
    area !== '—' ? `📐 المساحة: ${area}` : null,
    `💰 الميزانية: ${budgetText(r)}`,
    r.notes ? `📝 ملاحظات: ${r.notes}` : null,
    companyPhone ? `📞 للتواصل: ${companyPhone}` : null,
  ].filter(Boolean).join('\n');
}

export function printRequestText(title: string, text: string) {
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return false;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\*/g, '');
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <style>body{font-family:Tahoma,Arial,sans-serif;color:#142840;padding:32px}h1{font-size:20px;border-bottom:3px solid #D4AD58;padding-bottom:8px}
    pre{white-space:pre-wrap;font-family:inherit;font-size:15px;line-height:2}</style></head>
    <body><h1>${esc(title)}</h1><pre>${esc(text)}</pre><script>window.onload=function(){window.print();}</script></body></html>`);
  w.document.close();
  return true;
}

export const STATUS_BADGE: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  negotiating: 'bg-amber-50 text-amber-900 border-amber-300',
  matched: 'bg-amber-50 text-amber-900 border-amber-300',
  paused: 'bg-slate-100 text-slate-700 border-slate-300',
  fulfilled: 'bg-[#142840] text-[#F3D78D] border-[#142840]',
  closed: 'bg-[#142840] text-[#F3D78D] border-[#142840]',
  cancelled: 'bg-red-50 text-red-700 border-red-300',
};

export const APPROVAL_BADGE: Record<string, string> = {
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  pending: 'bg-amber-50 text-amber-900 border-amber-300',
  needs_info: 'bg-orange-50 text-orange-800 border-orange-300',
  rejected: 'bg-red-50 text-red-700 border-red-300',
};
