export const APPOINTMENT_KINDS = [
  { value: 'client_meeting', label: 'مقابلة عميل' },
  { value: 'property_viewing', label: 'معاينة عقار' },
  { value: 'meeting', label: 'اجتماع' },
  { value: 'call_followup', label: 'اتصال ومتابعة' },
  { value: 'work_task', label: 'مهمة عمل' },
  { value: 'employee_leave', label: 'إجازة موظف' },
  { value: 'other', label: 'موعد آخر' },
];

export const APPOINTMENT_STATUSES = [
  { value: 'upcoming', label: 'قادم' },
  { value: 'completed', label: 'مكتمل' },
  { value: 'postponed', label: 'مؤجل' },
  { value: 'cancelled', label: 'ملغى' },
];

export const KIND_LABEL_MAP = Object.fromEntries(APPOINTMENT_KINDS.map((k) => [k.value, k.label]));

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

function toMs(dtStr, isEnd = false, isAllDay = false) {
  const s = String(dtStr || '').trim();
  if (!s) return NaN;
  if (isAllDay && s.length === 10) {
    return new Date(`${s}T${isEnd ? '23:59:59' : '00:00:00'}`).getTime();
  }
  return new Date(s.includes('T') ? s : s.replace(' ', 'T')).getTime();
}

export function normalizeAppointmentRow(a) {
  const start = a.start_at || a.scheduled_at || '';
  const end = a.end_at || start;
  const staffIds = parseJson(a.staff_ids, []);
  return {
    ...a,
    staff_ids: Array.isArray(staffIds) ? staffIds.map(Number).filter(Boolean) : [],
    start_at: start,
    end_at: end,
    is_all_day: Boolean(a.is_all_day),
    appointment_kind: a.appointment_kind || 'meeting',
    status: a.status === 'pending' ? 'upcoming' : (a.status || 'upcoming'),
    reminder_minutes: Number(a.reminder_minutes) || 30,
  };
}

export function findAppointmentConflicts({ appointments = [], staffIds = [], startAt, endAt, isAllDay = false, excludeId = null, staffMap = new Map() }) {
  const sMs = toMs(startAt, false, isAllDay);
  const eMs = toMs(endAt || startAt, true, isAllDay);
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || !staffIds.length) return [];

  const targetSet = new Set(staffIds.map(Number));
  const conflicts = [];
  for (const raw of appointments) {
    const a = normalizeAppointmentRow(raw);
    if (excludeId && Number(a.id) === Number(excludeId)) continue;
    if (a.status === 'cancelled') continue;
    const aStart = toMs(a.start_at, false, a.is_all_day);
    const aEnd = toMs(a.end_at, true, a.is_all_day);
    if (!Number.isFinite(aStart) || !Number.isFinite(aEnd)) continue;

    // Overlap check: [sMs, eMs) intersects [aStart, aEnd)
    if (sMs < aEnd && eMs > aStart) {
      const overlapStaff = a.staff_ids.filter((id) => targetSet.has(id));
      if (overlapStaff.length > 0) {
        conflicts.push({
          appointment_id: a.id,
          title: a.title,
          kind_label: KIND_LABEL_MAP[a.appointment_kind] || a.appointment_kind,
          is_leave: a.appointment_kind === 'employee_leave',
          start_at: a.start_at,
          end_at: a.end_at,
          staff_names: overlapStaff.map((id) => staffMap.get(id)?.full_name || `#${id}`),
        });
      }
    }
  }
  return conflicts;
}

export function computeStaffAvailability(staffList = [], appointments = [], nowMs = Date.now()) {
  const normalized = appointments.map(normalizeAppointmentRow).filter((a) => a.status !== 'cancelled');
  return staffList.map((s) => {
    const active = normalized.filter((a) => {
      if (!a.staff_ids.includes(Number(s.id))) return false;
      const aS = toMs(a.start_at, false, a.is_all_day);
      const aE = toMs(a.end_at, true, a.is_all_day);
      return Number.isFinite(aS) && Number.isFinite(aE) && nowMs >= aS && nowMs <= aE;
    });
    const onLeave = active.some((a) => a.appointment_kind === 'employee_leave');
    const busy = !onLeave && active.length > 0;
    return {
      ...s,
      availability: onLeave ? 'on_leave' : busy ? 'busy' : 'free',
      availability_label: onLeave ? 'في إجازة' : busy ? 'مشغول حالياً' : 'متفرغ',
      active_titles: active.map((a) => a.title),
    };
  });
}

export function computeUpcomingReminders(appointments = [], userStaffId = null, userId = null, nowMs = Date.now()) {
  return appointments
    .map(normalizeAppointmentRow)
    .filter((a) => a.status === 'upcoming' && a.appointment_kind !== 'employee_leave')
    .filter((a) => (userStaffId && a.staff_ids.includes(Number(userStaffId))) || (userId && Number(a.employee_id) === Number(userId)))
    .filter((a) => {
      const sMs = toMs(a.start_at, false, a.is_all_day);
      if (!Number.isFinite(sMs)) return false;
      const diffMin = (sMs - nowMs) / 60000;
      return diffMin >= -5 && diffMin <= (Number(a.reminder_minutes) || 30);
    });
}
