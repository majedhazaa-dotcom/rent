import React, { useState } from 'react';
import { X, Plus, Trash2, Building2, Home, MapPin, Store, Briefcase, Factory, Layers, Landmark } from 'lucide-react';
import { apiFetch } from '../api/client';

export interface CustomFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean';
  required: boolean;
  options?: string[];
}

interface PropertyTypeBuilderModalProps {
  onClose: () => void;
  onCreated: (createdType: any) => void;
}

const ICON_OPTIONS = [
  { value: 'Building2', label: 'مبنى', icon: <Building2 className="w-4 h-4" /> },
  { value: 'Home', label: 'منزل', icon: <Home className="w-4 h-4" /> },
  { value: 'MapPin', label: 'أرض', icon: <MapPin className="w-4 h-4" /> },
  { value: 'Store', label: 'محل', icon: <Store className="w-4 h-4" /> },
  { value: 'Briefcase', label: 'مكتب', icon: <Briefcase className="w-4 h-4" /> },
  { value: 'Factory', label: 'صناعي', icon: <Factory className="w-4 h-4" /> },
  { value: 'Layers', label: 'أدوار', icon: <Layers className="w-4 h-4" /> },
  { value: 'Landmark', label: 'منشأة', icon: <Landmark className="w-4 h-4" /> },
];

export const PropertyTypeBuilderModal: React.FC<PropertyTypeBuilderModalProps> = ({ onClose, onCreated }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [iconName, setIconName] = useState('Building2');
  const [showGroup3, setShowGroup3] = useState(true);
  const [showGroup4, setShowGroup4] = useState(true);
  const [enableRevenue, setEnableRevenue] = useState(false);
  const [fields, setFields] = useState<CustomFieldDef[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const addField = () => {
    setFields((prev) => [
      ...prev,
      { key: `field_${Date.now()}`, label: '', type: 'text', required: false, options: [] },
    ]);
  };

  const updateField = (idx: number, patch: Partial<CustomFieldDef>) => {
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  };

  const removeField = (idx: number) => {
    setFields((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('يرجى إدخال اسم نوع العقار');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const cleanedFields = fields
        .filter((f) => f.label.trim())
        .map((f, idx) => ({
          ...f,
          key: f.key || `custom_${idx + 1}`,
          label: f.label.trim(),
          options: f.type === 'select' ? (f.options || []).map((o) => o.trim()).filter(Boolean) : [],
        }));

      const created = await apiFetch('/api/reports/property-types', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim().toUpperCase() || undefined,
          short_code: code.trim().toUpperCase() || undefined,
          icon_name: iconName,
          show_group3: showGroup3 ? 1 : 0,
          show_group4: showGroup4 ? 1 : 0,
          enable_revenue: enableRevenue ? 1 : 0,
          custom_fields_config: cleanedFields,
        }),
      });
      onCreated(created);
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ نوع العقار الجديد');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">إضافة نوع عقار جديد</h3>
            <p className="text-xs text-slate-300 mt-0.5">تحديد خصائص النوع، المجموعات الظاهرة، والحقول الإضافية</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">{error}</div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">اسم نوع العقار *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: شاليه / قسيمة زراعية / مخزن"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">رمز الترقيم التلقائي (اختياري)</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4))}
                placeholder="مثال: CH أو WH"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm uppercase focus:ring-2 focus:ring-amber-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">أيقونة النوع</label>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setIconName(opt.value)}
                  className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-xs gap-1 transition ${
                    iconName === opt.value
                      ? 'bg-slate-900 text-amber-400 border-slate-900 font-bold'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2.5">
            <div className="text-sm font-bold text-slate-800 mb-1">المجموعات المفعّلة لهذا النوع</div>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={showGroup3} onChange={(e) => setShowGroup3(e.target.checked)} className="w-4 h-4 accent-slate-900" />
              <span>إظهار مجموعة المساحة و طبيعة الموقع (المساحة، الواجهة، العمق، طبيعة الموقع)</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={showGroup4} onChange={(e) => setShowGroup4(e.target.checked)} className="w-4 h-4 accent-slate-900" />
              <span>إظهار مجموعة مواصفات العقار</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={enableRevenue} onChange={(e) => setEnableRevenue(e.target.checked)} className="w-4 h-4 accent-slate-900" />
              <span>تفعيل حاسبة الإيرادات والعائد السنوي (ROI)</span>
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-bold text-slate-800">حقول المواصفات المخصصة (اختياري)</label>
              <button
                type="button"
                onClick={addField}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold hover:bg-amber-100"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة حقل
              </button>
            </div>
            {fields.length === 0 ? (
              <p className="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-4 text-center">
                لم تتم إضافة حقول مخصصة بعد. اضغط &quot;إضافة حقل&quot; لإضافة حقول نصية أو رقمية أو قوائم اختيار.
              </p>
            ) : (
              <div className="space-y-2.5">
                {fields.map((f, idx) => (
                  <div key={f.key} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={f.label}
                        onChange={(e) => updateField(idx, { label: e.target.value })}
                        placeholder="اسم الحقل (مثلاً: عدد الغرف)"
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                      <select
                        value={f.type}
                        onChange={(e) => updateField(idx, { type: e.target.value as any })}
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                      >
                        <option value="text">نص</option>
                        <option value="number">رقم</option>
                        <option value="select">قائمة اختيار</option>
                        <option value="boolean">نعم / لا</option>
                      </select>
                      <label className="flex items-center gap-1 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={f.required}
                          onChange={(e) => updateField(idx, { required: e.target.checked })}
                        />
                        إلزامي
                      </label>
                      <button
                        type="button"
                        onClick={() => removeField(idx)}
                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {f.type === 'select' && (
                      <input
                        type="text"
                        value={(f.options || []).join('، ')}
                        onChange={(e) => updateField(idx, { options: e.target.value.split(/[،,]/).map((s) => s.trim()) })}
                        placeholder="الخيارات مفصولة بفاصلة (مثال: بحري، داخلي، زاوية)"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50">
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-slate-900 text-amber-400 text-sm font-bold hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ نوع العقار'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
