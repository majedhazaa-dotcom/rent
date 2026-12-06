import React, { useEffect, useMemo, useState } from 'react';
import { Printer, X, ArrowUp, ArrowDown, AlertTriangle } from 'lucide-react';
import { DEFAULT_PRINT_CONFIG } from '../../shared/generalSettingsDefaults';

interface ColumnDef {
  key: string;
  label: string;
  type: string;
}

interface PrintColState extends ColumnDef {
  visible: boolean;
  width: number; // mm
}

export const ReportPrintModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  columns: ColumnDef[];
  rows: any[];
  filterSummary: string;
  companySettings: Record<string, string>;
}> = ({ open, onClose, title, columns, rows, filterSummary, companySettings }) => {
  const basePrintCfg = useMemo(() => {
    try {
      if (companySettings.__default_print_config) {
        return { ...DEFAULT_PRINT_CONFIG, ...JSON.parse(companySettings.__default_print_config) };
      }
    } catch {}
    return { ...DEFAULT_PRINT_CONFIG };
  }, [companySettings.__default_print_config]);

  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(basePrintCfg.orientation || 'landscape');
  const [fontSize, setFontSize] = useState<number>(Number(basePrintCfg.font_size) || 11);
  const [printCols, setPrintCols] = useState<PrintColState[]>([]);

  useEffect(() => {
    if (!open) return;
    setOrientation(basePrintCfg.orientation || 'landscape');
    setFontSize(Number(basePrintCfg.font_size) || 11);
    setPrintCols(columns.map((c) => ({ ...c, visible: true, width: c.type === 'number' ? 20 : 28 })));
  }, [open, columns, basePrintCfg]);

  const visibleCols = useMemo(() => printCols.filter((c) => c.visible), [printCols]);
  const totalWidthMm = useMemo(() => visibleCols.reduce((s, c) => s + (Number(c.width) || 20), 0), [visibleCols]);
  const maxWidthMm = orientation === 'portrait' ? 186 : 273;
  const overflows = totalWidthMm > maxWidthMm;

  if (!open) return null;

  const moveCol = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= printCols.length) return;
    const next = [...printCols];
    [next[idx], next[target]] = [next[target], next[idx]];
    setPrintCols(next);
  };

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=1100,height=800');
    if (!win) return;
    const companyName = companySettings.company_name || 'فيلا لأعمال السمسرة';
    const companyLogo = companySettings.company_logo || '/villa-logo.png';
    const issueDate = new Date().toLocaleString('ar-KW');
    const marginMm = Number(basePrintCfg.margin_mm) || 10;
    const hdrColor = basePrintCfg.header_color || '#D4AD58';
    const thBg = basePrintCfg.table_header_bg || '#142840';
    const thTxt = basePrintCfg.table_header_text || '#F3D78D';
    const logoH = basePrintCfg.logo_size === 'lg' ? 52 : basePrintCfg.logo_size === 'sm' ? 28 : 40;

    const thHtml = visibleCols.map((c) => `<th style="width:${c.width}mm">${c.label}</th>`).join('');
    const rowsHtml = rows.map((r) => `<tr>${visibleCols.map((c) => {
      const v = r[c.key];
      const txt = v === null || v === undefined || v === '' ? '—' : (c.type === 'number' && typeof v === 'number' ? v.toLocaleString('en-US') : String(v));
      return `<td>${txt}</td>`;
    }).join('')}</tr>`).join('');

    win.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  @page { size: A4 ${orientation}; margin: ${marginMm}mm ${marginMm}mm ${marginMm + 4}mm ${marginMm}mm; }
  * { box-sizing: border-box; font-family: 'Cairo', Tahoma, Arial, sans-serif; }
  body { margin: 0; color: #142840; font-size: ${fontSize}px; }
  .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid ${hdrColor}; padding-bottom: 8px; margin-bottom: 10px; }
  .hdr-title { font-size: 16px; font-weight: 900; color: #142840; }
  .meta { font-size: 10px; color: #475569; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead { display: table-header-group; }
  th { background: ${thBg}; color: ${thTxt}; padding: 5px 4px; border: 1px solid ${thBg}; font-weight: 800; word-wrap: break-word; }
  td { padding: 4px; border: 1px solid #CBD5E1; word-wrap: break-word; text-align: right; }
  tr:nth-child(even) td { background: #F8FAFC; }
  .ftr { margin-top: 12px; padding-top: 6px; border-top: 1px solid #CBD5E1; font-size: 10px; color: #64748B; display: flex; justify-content: space-between; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
  <div class="hdr">
    <div style="display:flex;align-items:center;gap:10px">
      ${basePrintCfg.show_logo ? `<img src="${companyLogo}" style="height:${logoH}px;object-fit:contain" onerror="this.style.display='none'" />` : ''}
      <div>
        ${basePrintCfg.show_company_name ? `<div class="hdr-title">${companyName}</div>` : ''}
        ${basePrintCfg.show_report_title ? `<div style="font-size:12px;font-weight:800">${title}</div>` : ''}
        <div style="font-size:9px;color:#475569">
          ${basePrintCfg.show_address && companySettings.company_address ? `<span>${companySettings.company_address}</span> ` : ''}
          ${basePrintCfg.show_phones && (companySettings.company_phones || companySettings.company_phone) ? `<span>| هاتف: ${companySettings.company_phones || companySettings.company_phone}</span> ` : ''}
          ${basePrintCfg.show_whatsapp && companySettings.company_whatsapp ? `<span>| واتساب: ${companySettings.company_whatsapp}</span> ` : ''}
          ${basePrintCfg.show_email && companySettings.company_email ? `<span>| ${companySettings.company_email}</span> ` : ''}
          ${basePrintCfg.show_website && companySettings.company_website ? `<span>| ${companySettings.company_website}</span> ` : ''}
          ${basePrintCfg.show_license && companySettings.company_license_no ? `<span>| ترخيص: ${companySettings.company_license_no}</span>` : ''}
        </div>
      </div>
    </div>
    <div style="text-align:left;font-size:10px">
      ${basePrintCfg.show_print_date ? `<div>تاريخ الإصدار: ${issueDate}</div>` : ''}
      <div>عدد النتائج: ${rows.length}</div>
    </div>
  </div>
  ${filterSummary ? `<div class="meta"><strong>شروط التصفية:</strong> ${filterSummary}</div>` : ''}
  <table>
    <thead><tr>${thHtml}</tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  ${basePrintCfg.footer_text ? `<div class="ftr"><span>${basePrintCfg.footer_text}</span></div>` : ''}
  <script>window.onload = () => { setTimeout(() => { window.print(); }, 250); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3" dir="rtl">
      <div className="bg-white rounded-2xl border border-[#CDD5E0] shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden text-xs">
        <div className="bg-[#142840] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-[#D4AD58]" />
            <span className="font-black text-base">تخصيص ومعاينة الطباعة (A4)</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 grid grid-cols-1 lg:grid-cols-3 gap-4 overflow-y-auto flex-1">
          {/* Independent print settings */}
          <div className="space-y-3 border border-[#CDD5E0] rounded-xl p-3 bg-slate-50">
            <div className="font-black text-[#142840]">إعدادات الورقة والخط (مستقلة عن الشاشة)</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setOrientation('portrait')} className={`py-2 rounded-lg border font-bold cursor-pointer ${orientation === 'portrait' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`}>طولي (Portrait)</button>
              <button type="button" onClick={() => setOrientation('landscape')} className={`py-2 rounded-lg border font-bold cursor-pointer ${orientation === 'landscape' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`}>عرضي (Landscape)</button>
            </div>
            <div>
              <label className="font-bold block mb-1">حجم الخط: {fontSize}px</label>
              <input type="range" min={8} max={15} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-full" />
            </div>

            {overflows && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>تنبيه: مجموع عرض الأعمدة ({totalWidthMm} مم) يتجاوز عرض الورقة ({maxWidthMm} مم). قلّل الأعمدة أو حوّل للوضع العرضي.</span>
              </div>
            )}

            <div className="font-black text-[#142840] pt-1">الأعمدة للطباعة (إخفاء / ترتيب / عرض مم)</div>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {printCols.map((c, idx) => (
                <div key={c.key} className="flex items-center justify-between gap-1.5 bg-white p-1.5 rounded-lg border">
                  <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer flex-1 truncate">
                    <input type="checkbox" checked={c.visible} onChange={() => setPrintCols(printCols.map((x, i) => i === idx ? { ...x, visible: !x.visible } : x))} />
                    <span className="truncate">{c.label}</span>
                  </label>
                  <input type="number" min={10} max={80} value={c.width} onChange={(e) => setPrintCols(printCols.map((x, i) => i === idx ? { ...x, width: Number(e.target.value) || 15 } : x))} className="w-12 px-1 py-0.5 border rounded text-center" />
                  <button type="button" onClick={() => moveCol(idx, -1)} className="p-1 border rounded cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                  <button type="button" onClick={() => moveCol(idx, 1)} className="p-1 border rounded cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                </div>
              ))}
            </div>

            <button type="button" onClick={handlePrint} className="w-full py-2.5 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black cursor-pointer flex items-center justify-center gap-2">
              <Printer className="w-4 h-4" /> طباعة / حفظ بصيغة PDF
            </button>
          </div>

          {/* Live A4 Preview */}
          <div className="lg:col-span-2 bg-slate-200 p-4 rounded-xl overflow-auto flex justify-center">
            <div className="bg-white shadow-lg p-5 border border-slate-300" style={{ width: orientation === 'portrait' ? '195mm' : '280mm', minHeight: '180mm', fontSize: `${fontSize}px` }}>
              <div className="flex items-center justify-between border-b-2 border-[#D4AD58] pb-2 mb-2">
                <div className="flex items-center gap-2">
                  {companySettings.company_logo && <img src={companySettings.company_logo} alt="logo" className="h-9 object-contain" />}
                  <div>
                    <div className="font-black text-sm text-[#142840]">{companySettings.company_name || 'فيلا لأعمال السمسرة'}</div>
                    <div className="font-bold text-xs">{title}</div>
                  </div>
                </div>
                <div className="text-[10px] text-slate-500 text-left">
                  <div>{new Date().toLocaleDateString('ar-KW')}</div>
                  <div>النتائج: {rows.length}</div>
                </div>
              </div>
              {filterSummary && <div className="text-[10px] text-slate-600 mb-2"><strong>التصفية:</strong> {filterSummary}</div>}
              <table className="w-full border-collapse table-fixed">
                <thead>
                  <tr className="bg-[#142840] text-[#F3D78D]">
                    {visibleCols.map((c) => <th key={c.key} style={{ width: `${c.width}mm` }} className="border border-[#142840] p-1 text-right">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 20).map((r, i) => (
                    <tr key={i} className={i % 2 ? 'bg-slate-50' : ''}>
                      {visibleCols.map((c) => (
                        <td key={c.key} className="border border-slate-200 p-1 truncate">
                          {r[c.key] === null || r[c.key] === undefined || r[c.key] === '' ? '—' : (c.type === 'number' && typeof r[c.key] === 'number' ? r[c.key].toLocaleString('en-US') : String(r[c.key]))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > 20 && <div className="text-[10px] text-slate-500 mt-2 text-center">تظهر أول 20 صفاً في المعاينة السريعة، وستُطبع جميع الصفوف ({rows.length}) مع ترقيم وتكرار الرأس عند الطباعة.</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
