import React, { useEffect, useState } from 'react';
import { Users, Plus, Edit3, Trash2, Phone, Check, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { sanitizePhoneInput } from '../../shared/validationRules.js';

export const OurStaffView: React.FC = () => {
  const [staff, setStaff] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadStaff = () => {
    setLoading(true);
    apiFetch('/api/reports/our-staff')
      .then(setStaff)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadStaff();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setFullName('');
    setPhone('');
    setError('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || fullName.trim().length < 2) {
      setError('يرجى إدخال اسم الموظف');
      return;
    }
    const cleanPhone = sanitizePhoneInput(phone);
    if (cleanPhone.length !== 8) {
      setError('يجب أن يتكون رقم التلفون من 8 أرقام إنجليزية فقط (لا أكثر ولا أقل)');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await apiFetch(`/api/reports/our-staff/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ full_name: fullName.trim(), phone: cleanPhone }),
        });
      } else {
        await apiFetch('/api/reports/our-staff', {
          method: 'POST',
          body: JSON.stringify({ full_name: fullName.trim(), phone: cleanPhone }),
        });
      }
      resetForm();
      loadStaff();
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ بيانات الموظف');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('هل تريد حذف هذا الموظف من قائمة موظفينا؟')) return;
    try {
      await apiFetch(`/api/reports/our-staff/${id}`, { method: 'DELETE' });
      loadStaff();
    } catch (err: any) {
      setError(err.message || 'تعذر حذف الموظف');
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-950 text-amber-400 flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">موظفينا</h1>
            <p className="text-xs text-slate-500">إدارة قائمة موظفي المكتب وأرقام تلفوناتهم لربطها بنموذج العقارات</p>
          </div>
        </div>
        <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-bold">
          إجمالي الموظفين: {staff.length}
        </span>
      </div>

      {/* Add / Edit Employee Form */}
      <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Plus className="w-4 h-4 text-amber-600" />
          <span>{editingId ? 'تعديل بيانات موظف' : 'إضافة موظف جديد'}</span>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">{error}</div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">اسم الموظف *</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="الاسم الكامل للموظف"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-amber-500"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">رقم التلفون (8 أرقام) *</label>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={8}
              pattern="\d{8}"
              value={phone}
              onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
              placeholder="مثال: 99887766"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono outline-none focus:ring-2 focus:ring-amber-500"
              dir="ltr"
              required
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              {saving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديل' : 'إضافة موظف'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Employees Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جاري تحميل القائمة...</div>
        ) : staff.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">لا يوجد موظفون مسجلون حالياً.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {staff.map((emp) => (
              <div key={emp.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 font-extrabold text-sm flex items-center justify-center">
                    {emp.full_name?.charAt(0) || 'م'}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">{emp.full_name}</div>
                    <div className="text-xs text-slate-500 flex items-center gap-1 font-mono" dir="ltr">
                      <Phone className="w-3 h-3 text-emerald-700" />
                      <span>{emp.phone || 'بدون رقم'}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(emp.id);
                      setFullName(emp.full_name || '');
                      setPhone(emp.phone || '');
                    }}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-900"
                    title="تعديل"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(emp.id)}
                    className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600"
                    title="حذف"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
