import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { X, Upload, Download, CheckCircle2, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { apiFetch } from '../api/client';
import { downloadRtlPropertiesTemplate } from '../utils/excelExport';

interface ExcelImportModalProps {
  initialTarget?: 'active' | 'draft';
  onClose: () => void;
  onImported: () => void;
}

const SYSTEM_FIELDS = [
  { key: 'owner_name', label: 'اسم المالك *' },
  { key: 'owner_phone', label: 'رقم الهاتف (8 أرقام) *' },
  { key: 'property_type', label: 'نوع العقار *' },
  { key: 'operation_type', label: 'نوع العملية (بيع/إيجار)' },
  { key: 'governorate', label: 'المحافظة' },
  { key: 'area', label: 'المنطقة *' },
  { key: 'block', label: 'القطعة *' },
  { key: 'plot_number', label: 'رقم القسيمة *' },
  { key: 'paci_number', label: 'الرقم الآلي' },
  { key: 'site_nature', label: 'الموقع' },
  { key: 'area_sqm', label: 'المساحة (م²)' },
  { key: 'asking_price', label: 'السعر (د.ك)' },
];

const AUTO_HEADER_MAP: Record<string, string[]> = {
  owner_name: ['الاسم', 'اسم المالك', 'المالك', 'owner_name', 'name'],
  owner_phone: ['رقم الهاتف', 'الهاتف', 'الموبايل', 'النقال', 'phone', 'owner_phone'],
  property_type: ['نوع العقار', 'النوع', 'property_type', 'type'],
  operation_type: ['نوع العملية', 'العملية', 'operation_type'],
  governorate: ['المحافظة', 'governorate'],
  area: ['المنطقة', 'area'],
  block: ['القطعة', 'قطعة', 'block'],
  plot_number: ['رقم القسيمة', 'القسيمة', 'قسيمة', 'plot_number'],
  paci_number: ['الرقم الآلي', 'الرقم الالي', 'آلي', 'paci_number', 'paci'],
  site_nature: ['الموقع', 'طبيعة الموقع', 'site_nature'],
  area_sqm: ['المساحة', 'المساحة (م²)', 'area_sqm'],
  asking_price: ['السعر', 'السعر (د.ك)', 'asking_price', 'price'],
};

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  initialTarget = 'active',
  onClose,
  onImported,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [target, setTarget] = useState<'active' | 'draft'>(initialTarget);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [previewResult, setPreviewResult] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleDownloadTemplate = () => {
    downloadRtlPropertiesTemplate();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        const json = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[sheetName], { defval: '' });
        if (json.length === 0) {
          setError('الملف فارغ أو لا يحتوي على صفوف بيانات');
          return;
        }
        const cols = Object.keys(json[0]);
        setHeaders(cols);
        setRawRows(json);

        // Auto-map headers
        const nextMap: Record<string, string> = {};
        for (const field of SYSTEM_FIELDS) {
          const candidates = AUTO_HEADER_MAP[field.key] || [];
          const foundCol = cols.find((c) => candidates.some((cand) => c.trim().toLowerCase() === cand.toLowerCase()));
          if (foundCol) nextMap[field.key] = foundCol;
        }
        setMapping(nextMap);
      } catch {
        setError('تعذر قراءة الملف. يرجى التأكد من أنه بصيغة .xlsx أو .csv صالحة');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleRunValidation = async () => {
    setLoading(true);
    setError('');
    try {
      const mappedRows = rawRows.map((row) => {
        const obj: Record<string, any> = {};
        for (const f of SYSTEM_FIELDS) {
          const colName = mapping[f.key];
          if (colName) obj[f.key] = row[colName];
        }
        return obj;
      });
      const res = await apiFetch('/api/properties/import-preview', {
        method: 'POST',
        body: JSON.stringify({ rows: mappedRows, target }),
      });
      setPreviewResult(res);
      setStep(2);
    } catch (err: any) {
      setError(err.message || 'تعذر فحص البيانات');
    } finally {
      setLoading(false);
    }
  };

  const handleCommitImport = async () => {
    if (!previewResult?.valid_rows?.length) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/properties/import-commit', {
        method: 'POST',
        body: JSON.stringify({ rows: previewResult.valid_rows, target }),
      });
      window.alert(res.message);
      onImported();
      onClose();
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ البيانات المستوردة');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border-2 border-emerald-300 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden">
        <div className="bg-emerald-900 text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <FileSpreadsheet className="w-5 h-5 text-lime-300" />
            <span>الاستيراد الذكي للعقارات من Excel (.xlsx / .csv) — خطوة {step} من 2</span>
          </div>
          <button type="button" onClick={onClose} className="text-emerald-200 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {error && (
            <div className="bg-rose-50 border border-rose-300 text-rose-800 px-3 py-2 rounded-xl text-xs font-bold">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-700">وجهة الاستيراد:</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTarget('active')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      target === 'active' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    سجل العقارات الرسمي (شروط كاملة)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTarget('draft')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      target === 'draft' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    المسودات (للسجلات غير المكتملة)
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
                <label className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  اختيار ملف (.xlsx / .csv)
                  <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-900 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  تحميل قالب Excel فارغ (RTL)
                </button>
              </div>
              <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                ملاحظة: زر القالب يحمّل ملفاً فارغاً للتعبئة (صف عناوين + صف مثال واحد فقط). لتصدير العقارات المسجلة فعلياً استخدم زر «تصدير إلى Excel» في شاشة سجل العقارات أو المسودات.
              </div>

              {headers.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-extrabold text-slate-800">
                    تعيين الأعمدة ({rawRows.length} صف مكتشف):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {SYSTEM_FIELDS.map((f) => (
                      <div key={f.key} className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">{f.label}</label>
                        <select
                          value={mapping[f.key] || ''}
                          onChange={(e) => setMapping((p) => ({ ...p, [f.key]: e.target.value }))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                        >
                          <option value="">-- غير مربوط --</option>
                          {headers.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleRunValidation}
                      className="bg-emerald-700 hover:bg-emerald-800 text-white px-5 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
                    >
                      {loading ? 'جاري الفحص والتحقق...' : 'التالي: فحص الهواتف والتكرار قبل الحفظ'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && previewResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3">
                  <div className="text-xs text-emerald-800 font-bold">صالحة للاستيراد</div>
                  <div className="text-2xl font-extrabold text-emerald-700 mt-1">{previewResult.valid_rows.length}</div>
                </div>
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3">
                  <div className="text-xs text-amber-800 font-bold">مكررة (سيتم تخطيها)</div>
                  <div className="text-2xl font-extrabold text-amber-700 mt-1">{previewResult.duplicate_rows.length}</div>
                </div>
                <div className="bg-rose-50 border border-rose-300 rounded-xl p-3">
                  <div className="text-xs text-rose-800 font-bold">أخطاء تحتاج تصحيح</div>
                  <div className="text-2xl font-extrabold text-rose-700 mt-1">{previewResult.invalid_rows.length}</div>
                </div>
              </div>

              <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="p-2">#</th>
                      <th className="p-2">المالك</th>
                      <th className="p-2">الهاتف</th>
                      <th className="p-2">المنطقة / القسيمة</th>
                      <th className="p-2">النتيجة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewResult.report.map((r: any) => (
                      <tr
                        key={r.row_index}
                        className={`border-b border-slate-100 ${
                          r.status === 'invalid'
                            ? 'bg-rose-50 text-rose-900'
                            : r.status === 'duplicate'
                              ? 'bg-amber-50 text-amber-900'
                              : 'bg-white'
                        }`}
                      >
                        <td className="p-2 font-bold">{r.row_index}</td>
                        <td className="p-2">{r.row.owner_name || '-'}</td>
                        <td className="p-2 font-mono" dir="ltr">{r.row.owner_phone || '-'}</td>
                        <td className="p-2">{r.row.area || '-'} / قسيمة {r.row.plot_number || '-'}</td>
                        <td className="p-2 font-bold">
                          {r.status === 'valid' ? (
                            <span className="text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> صالح</span>
                          ) : (
                            <span className="inline-flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> {r.reason}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  عودة لتعيين الأعمدة
                </button>
                <button
                  type="button"
                  disabled={loading || previewResult.valid_rows.length === 0}
                  onClick={handleCommitImport}
                  className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
                >
                  {loading ? 'جاري الاستيراد...' : `اعتماد وحفظ (${previewResult.valid_rows.length}) عقار صالح`}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
