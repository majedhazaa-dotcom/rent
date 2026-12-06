import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, ChevronRight, ChevronLeft, Plus, Bell, AlertTriangle, CheckCircle2, Trash2, X, Users,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { APPOINTMENT_KINDS, APPOINTMENT_STATUSES, KIND_LABEL_MAP } from '../../shared/appointmentsHelpers.js';
import { sanitizePhoneInput } from '../../shared/validationRules';

type CalView = 'day' | 'week' | 'month';
const HOURS = Array.from({ length: 14 }, (_, i) => i + 8); // 08:00 - 21:00
const DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const toYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const AppointmentsView: React.FC<{ user: any }> = ({ user }) => {
  const [calView, setCalView] = useState<CalView>('week');
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [meta, setMeta] = useState<any>({ staff: [], properties: [], requests: [], permissions: {}, my_staff_id: null });
  const [appointments, setAppointments] = useState<any[]>([]);
  const [reminders, setReminders] = useState<any[]>([]);
  const [availability, setAvailability] = useState<any[]>([]);
  const [filterStaffId, setFilterStaffId] = useState<string>('');
  const [filterKind, setFilterKind] = useState<string>('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<any>({
    title: '', appointment_kind: 'client_meeting', staff_ids: [] as number[],
    start_at: '', end_at: '', is_all_day: false, person_name: '', person_phone: '',
    location: '', property_id: '', request_id: '', reminder_minutes: 30, status: 'upcoming', notes: '',
  });
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    setError('');
    try {
      const [m, a] = await Promise.all([apiFetch('/api/appointments/meta'), apiFetch('/api/appointments')]);
      setMeta(m);
      setAppointments(a.appointments || []);
      setReminders(a.reminders || []);
      setAvailability(a.staff_availability || m.staff || []);
    } catch (e: any) {
      setError(e.message || 'تعذر تحميل المواعيد');
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!modalOpen || !form.start_at || !form.staff_ids?.length) { setConflicts([]); return; }
    const t = setTimeout(() => {
      apiFetch('/api/appointments/check-conflict', {
        method: 'POST',
        body: JSON.stringify({
          staff_ids: form.staff_ids,
          start_at: form.start_at,
          end_at: form.end_at || form.start_at,
          is_all_day: form.is_all_day,
          exclude_id: editingId,
        }),
      }).then((r) => setConflicts(r.conflicts || [])).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [modalOpen, form.staff_ids, form.start_at, form.end_at, form.is_all_day, editingId]);

  const staffMap = useMemo(() => new Map<number, any>((meta.staff || []).map((s: any) => [Number(s.id), s])), [meta.staff]);

  const filteredAppointments = useMemo(() => appointments.filter((a) => {
    if (filterStaffId && !(a.staff_ids || []).includes(Number(filterStaffId))) return false;
    if (filterKind && a.appointment_kind !== filterKind) return false;
    return true;
  }), [appointments, filterStaffId, filterKind]);

  const openNewAt = (dateStr: string, hour?: number) => {
    const h = hour !== undefined ? `${String(hour).padStart(2, '0')}:00` : '09:00';
    const hEnd = hour !== undefined ? `${String(Math.min(22, hour + 1)).padStart(2, '0')}:00` : '10:00';
    setEditingId(null);
    setForm({
      title: '', appointment_kind: 'client_meeting',
      staff_ids: meta.my_staff_id ? [meta.my_staff_id] : [],
      start_at: `${dateStr}T${h}`, end_at: `${dateStr}T${hEnd}`,
      is_all_day: hour === undefined, person_name: '', person_phone: '',
      location: '', property_id: '', request_id: '', reminder_minutes: 30, status: 'upcoming', notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (a: any) => {
    setEditingId(a.id);
    setForm({
      title: a.title || '',
      appointment_kind: a.appointment_kind || 'meeting',
      staff_ids: a.staff_ids || [],
      start_at: String(a.start_at || '').slice(0, 16),
      end_at: String(a.end_at || a.start_at || '').slice(0, 16),
      is_all_day: Boolean(a.is_all_day),
      person_name: a.person_name || '',
      person_phone: a.person_phone || '',
      location: a.location || '',
      property_id: a.property_id || '',
      request_id: a.request_id || '',
      reminder_minutes: a.reminder_minutes || 30,
      status: a.status || 'upcoming',
      notes: a.notes || '',
    });
    setModalOpen(true);
  };

  const saveAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (editingId) {
        await apiFetch(`/api/appointments/${editingId}`, { method: 'PUT', body: JSON.stringify(form) });
        setNotice('تم تحديث الموعد بنجاح');
      } else {
        await apiFetch('/api/appointments', { method: 'POST', body: JSON.stringify(form) });
        setNotice('تم إضافة الموعد بنجاح');
      }
      setModalOpen(false);
      load();
    } catch (err: any) { setError(err.message); }
  };

  const deleteAppointment = async () => {
    if (!editingId || !window.confirm('هل تريد حذف هذا الموعد؟')) return;
    try {
      await apiFetch(`/api/appointments/${editingId}`, { method: 'DELETE' });
      setModalOpen(false);
      setNotice('تم حذف الموعد');
      load();
    } catch (err: any) { setError(err.message); }
  };

  const stepDate = (dir: -1 | 1) => {
    const next = new Date(cursor);
    if (calView === 'day') next.setDate(next.getDate() + dir);
    else if (calView === 'week') next.setDate(next.getDate() + dir * 7);
    else next.setMonth(next.getMonth() + dir);
    setCursor(next);
  };

  // Compute grid dates
  const weekDays = useMemo(() => {
    const start = new Date(cursor);
    start.setDate(start.getDate() - start.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const monthCells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first);
    start.setDate(first.getDate() - first.getDay());
    return Array.from({ length: 35 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const colorOf = (a: any) => {
    if (a.appointment_kind === 'employee_leave') return '#DC2626';
    const sid = a.staff_ids?.[0];
    return staffMap.get(Number(sid))?.color || '#142840';
  };

  const dayAppts = (ymd: string) => filteredAppointments.filter((a) => String(a.start_at || '').slice(0, 10) <= ymd && String(a.end_at || a.start_at || '').slice(0, 10) >= ymd);

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#142840] text-[#D4AD58] flex items-center justify-center"><CalendarClock className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-black text-[#142840]">المواعيد والتذكيرات</h1>
            <p className="text-xs text-slate-500 font-bold">تقويم تفاعلي (يومي / أسبوعي / شهري) · متابعة تفرّغ الموظفين والإجازات وتعارض الأوقات</p>
          </div>
        </div>
        {(meta.permissions?.add || meta.permissions?.leave_add) && (
          <button type="button" onClick={() => openNewAt(toYmd(cursor), 9)} className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] font-black inline-flex items-center gap-1.5 cursor-pointer">
            <Plus className="w-4 h-4" /> إضافة موعد / إجازة
          </button>
        )}
      </div>

      {/* Upcoming Reminders */}
      {reminders.length > 0 && (
        <div className="p-3 rounded-2xl bg-[#142840] border-2 border-[#D4AD58] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-black">
            <Bell className="w-4 h-4 text-[#D4AD58]" />
            <span>تذكير بمواعيد قريبة ({reminders.length}): {reminders.map((r) => `${r.title} (${String(r.start_at).slice(11, 16)})`).join(' · ')}</span>
          </div>
        </div>
      )}

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{error}</span><button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button></div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center justify-between"><span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</span><button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button></div>}

      {/* Controls & Filters */}
      <div className="bg-white rounded-2xl border border-[#CDD5E0] p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => stepDate(-1)} className="p-1.5 rounded-lg border cursor-pointer"><ChevronRight className="w-4 h-4" /></button>
          <button type="button" onClick={() => setCursor(new Date())} className="px-3 py-1.5 rounded-lg border font-bold cursor-pointer">اليوم</button>
          <button type="button" onClick={() => stepDate(1)} className="p-1.5 rounded-lg border cursor-pointer"><ChevronLeft className="w-4 h-4" /></button>
          <span className="font-black text-sm text-[#142840] mr-2">{cursor.toLocaleDateString('ar-KW', { month: 'long', year: 'numeric' })}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {meta.permissions?.view_team && (
            <select value={filterStaffId} onChange={(e) => setFilterStaffId(e.target.value)} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
              <option value="">كل الموظفين</option>
              {(meta.staff || []).map((s: any) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
          )}
          <select value={filterKind} onChange={(e) => setFilterKind(e.target.value)} className="px-2.5 py-1.5 rounded-xl border border-[#CDD5E0]">
            <option value="">كل أنواع المواعيد</option>
            {APPOINTMENT_KINDS.map((k: any) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
          <div className="flex rounded-xl border border-[#CDD5E0] overflow-hidden">
            {([['day', 'يومي'], ['week', 'أسبوعي'], ['month', 'شهري']] as const).map(([v, lbl]) => (
              <button key={v} type="button" onClick={() => setCalView(v)} className={`px-3 py-1.5 font-bold cursor-pointer ${calView === v ? 'bg-[#142840] text-[#F3D78D]' : 'bg-white'}`}>{lbl}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Calendar Grid */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#CDD5E0] overflow-x-auto">
          {calView === 'month' && (
            <div className="grid grid-cols-7">
              {DAYS_AR.map((d) => <div key={d} className="p-2 text-center font-black bg-[#142840] text-[#F3D78D] border border-white/10">{d}</div>)}
              {monthCells.map((d) => {
                const ymd = toYmd(d);
                const list = dayAppts(ymd);
                const inMonth = d.getMonth() === cursor.getMonth();
                return (
                  <div key={ymd} onClick={() => openNewAt(ymd)} className={`min-h-[96px] p-1.5 border border-slate-100 cursor-pointer hover:bg-amber-50/40 ${inMonth ? 'bg-white' : 'bg-slate-50 text-slate-400'}`}>
                    <div className="font-black text-[11px] mb-1">{d.getDate()}</div>
                    <div className="space-y-1">
                      {list.slice(0, 3).map((a) => (
                        <div key={a.id} onClick={(e) => { e.stopPropagation(); openEdit(a); }} style={{ backgroundColor: colorOf(a) }} className="text-white px-1.5 py-0.5 rounded text-[10px] font-bold truncate cursor-pointer">
                          {a.is_all_day ? 'يوم كامل' : String(a.start_at).slice(11, 16)} · {a.title}
                        </div>
                      ))}
                      {list.length > 3 && <div className="text-[10px] text-slate-500 font-bold">+{list.length - 3} أخرى</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(calView === 'week' || calView === 'day') && (
            <div className="min-w-[680px]">
              <div className={`grid ${calView === 'week' ? 'grid-cols-8' : 'grid-cols-2'} bg-[#142840] text-[#F3D78D] font-black`}>
                <div className="p-2 text-center border-l border-white/10">الساعة</div>
                {(calView === 'week' ? weekDays : [cursor]).map((d) => (
                  <div key={toYmd(d)} className="p-2 text-center border-l border-white/10">{DAYS_AR[d.getDay()]} {d.getDate()}/{d.getMonth() + 1}</div>
                ))}
              </div>
              {HOURS.map((h) => {
                const hh = String(h).padStart(2, '0');
                return (
                  <div key={h} className={`grid ${calView === 'week' ? 'grid-cols-8' : 'grid-cols-2'} border-t border-slate-100`}>
                    <div className="p-2 text-center font-bold text-slate-500 bg-slate-50 border-l border-slate-100">{hh}:00</div>
                    {(calView === 'week' ? weekDays : [cursor]).map((d) => {
                      const ymd = toYmd(d);
                      const slotItems = dayAppts(ymd).filter((a) => a.is_all_day ? h === 8 : String(a.start_at).slice(11, 13) === hh);
                      return (
                        <div key={ymd} onClick={() => openNewAt(ymd, h)} className="min-h-[46px] p-1 border-l border-slate-100 hover:bg-amber-50/40 cursor-pointer space-y-1">
                          {slotItems.map((a) => (
                            <div key={a.id} onClick={(e) => { e.stopPropagation(); openEdit(a); }} style={{ backgroundColor: colorOf(a) }} className="text-white px-1.5 py-1 rounded text-[10px] font-bold truncate cursor-pointer">
                              {a.title}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Staff Availability & Colors */}
        <div className="bg-white rounded-2xl border border-[#CDD5E0] p-3.5 space-y-3">
          <div className="font-black text-sm text-[#142840] flex items-center gap-1.5"><Users className="w-4 h-4 text-[#D4AD58]" /> حالة الموظفين والألوان</div>
          <div className="space-y-2">
            {availability.map((s: any) => (
              <div key={s.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input type="color" value={s.color || '#142840'} onChange={async (e) => {
                    await apiFetch(`/api/appointments/staff-color/${s.id}`, { method: 'PUT', body: JSON.stringify({ color: e.target.value }) });
                    load();
                  }} className="w-6 h-6 rounded cursor-pointer border-0" title="تخصيص لون الموظف" />
                  <div>
                    <div className="font-black text-[#142840]">{s.full_name}</div>
                    <div className={`text-[10px] font-bold ${s.availability === 'on_leave' ? 'text-red-700' : s.availability === 'busy' ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {s.availability_label || 'متفرغ'}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form onSubmit={saveAppointment} className="bg-white rounded-2xl border border-[#CDD5E0] w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-3">
            <div className="flex justify-between items-center font-black text-base text-[#142840]">
              <span>{editingId ? 'تعديل موعد / إجازة' : 'إضافة موعد / إجازة جديدة'}</span>
              <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            {conflicts.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 font-bold space-y-1">
                <div className="flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> تنبيه تعارض مواعيد أو إجازات:</div>
                {conflicts.map((c, i) => (
                  <div key={i}>• {c.staff_names.join('، ')} — {c.kind_label}: «{c.title}» ({String(c.start_at).slice(0, 16).replace('T', ' ')})</div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="عنوان الموعد *" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
              <select value={form.appointment_kind} onChange={(e) => setForm({ ...form, appointment_kind: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                {APPOINTMENT_KINDS.map((k: any) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
              <div>
                <label className="font-bold block mb-1">البداية *</label>
                <input required type={form.is_all_day ? 'date' : 'datetime-local'} value={form.is_all_day ? String(form.start_at).slice(0, 10) : String(form.start_at).slice(0, 16)}
                  onChange={(e) => setForm({ ...form, start_at: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
              </div>
              <div>
                <label className="font-bold block mb-1">النهاية</label>
                <input type={form.is_all_day ? 'date' : 'datetime-local'} value={form.is_all_day ? String(form.end_at || form.start_at).slice(0, 10) : String(form.end_at || form.start_at).slice(0, 16)}
                  onChange={(e) => setForm({ ...form, end_at: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
              <input type="checkbox" checked={form.is_all_day} onChange={(e) => setForm({ ...form, is_all_day: e.target.checked })} />
              يوم كامل / عدة أيام
            </label>

            <div>
              <div className="font-bold mb-1">الموظفون المعنيون:</div>
              <div className="flex flex-wrap gap-2 bg-slate-50 p-2 rounded-xl border">
                {(meta.staff || []).map((s: any) => (
                  <label key={s.id} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border font-bold cursor-pointer">
                    <input type="checkbox" checked={form.staff_ids.includes(s.id)} onChange={() => setForm({
                      ...form,
                      staff_ids: form.staff_ids.includes(s.id) ? form.staff_ids.filter((x: number) => x !== s.id) : [...form.staff_ids, s.id],
                    })} />
                    {s.full_name}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input value={form.person_name} onChange={(e) => setForm({ ...form, person_name: e.target.value })} placeholder="اسم الشخص المرتبط (اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
              <input value={form.person_phone} onChange={(e) => setForm({ ...form, person_phone: sanitizePhoneInput(e.target.value) })} maxLength={8} placeholder="رقم الهاتف (8 أرقام - اختياري)" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" dir="ltr" />
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="الموقع" className="px-3 py-2 rounded-xl border border-[#CDD5E0]" />
              <select value={form.property_id || ''} onChange={(e) => setForm({ ...form, property_id: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                <option value="">ربط بعقار (اختياري)</option>
                {(meta.properties || []).map((p: any) => <option key={p.id} value={p.id}>{p.property_code} - {p.area}</option>)}
              </select>
              <select value={form.request_id || ''} onChange={(e) => setForm({ ...form, request_id: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                <option value="">ربط بطلب عميل (اختياري)</option>
                {(meta.requests || []).map((r: any) => <option key={r.id} value={r.id}>{r.request_code}</option>)}
              </select>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                {APPOINTMENT_STATUSES.map((s: any) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <select value={form.reminder_minutes} onChange={(e) => setForm({ ...form, reminder_minutes: Number(e.target.value) })} className="px-3 py-2 rounded-xl border border-[#CDD5E0]">
                <option value={15}>تذكير قبل 15 دقيقة</option>
                <option value={30}>تذكير قبل 30 دقيقة</option>
                <option value={60}>تذكير قبل ساعة</option>
                <option value={1440}>تذكير قبل يوم</option>
              </select>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="ملاحظات..." className="md:col-span-2 px-3 py-2 rounded-xl border border-[#CDD5E0]" />
            </div>

            <div className="flex justify-between pt-2">
              {editingId ? (
                <button type="button" onClick={deleteAppointment} className="px-3 py-2 rounded-xl bg-red-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"><Trash2 className="w-4 h-4" /> حذف</button>
              ) : <div />}
              <div className="flex gap-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-2 rounded-xl border cursor-pointer">إلغاء</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ الموعد</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
