import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import {
  normalizeAppointmentRow,
  findAppointmentConflicts,
  computeStaffAvailability,
  computeUpcomingReminders,
  KIND_LABEL_MAP,
} from '../../shared/appointmentsHelpers.js';
import { isValidPhone, KUWAIT_PHONE_ERROR_MSG } from '../../shared/validationRules.js';

const router = express.Router();

const isInternalOnly = (req, res, next) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'قسم المواعيد والتذكيرات متاح لموظفي شركة فيلا الداخليين فقط' });
  }
  next();
};

const hasPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
  return Boolean(user?.effective_permissions?.[key]);
};

function resolveUserStaff(user) {
  const staff = db.prepare('SELECT * FROM our_staff WHERE is_active = 1 ORDER BY full_name').all();
  const matched = staff.find((s) => s.full_name === user.full_name || (user.phone && s.phone === user.phone));
  return { staff, myStaffId: matched?.id || null };
}

function filterByScope(appts, user, myStaffId) {
  if (hasPerm(user, 'appointments_view_team')) return appts;
  if (!hasPerm(user, 'appointments_view_own')) return [];
  return appts.filter((a) => {
    const n = normalizeAppointmentRow(a);
    return Number(n.employee_id) === Number(user.id) || (myStaffId && n.staff_ids.includes(Number(myStaffId)));
  });
}

router.get('/meta', requireAuth, isInternalOnly, (req, res) => {
  const { staff, myStaffId } = resolveUserStaff(req.user);
  const appts = db.prepare('SELECT * FROM appointments').all();
  const props = db.prepare('SELECT id, property_code, area FROM properties WHERE is_draft = 0 ORDER BY id DESC LIMIT 100').all();
  const reqs = db.prepare('SELECT id, request_code, preferred_areas FROM client_requests WHERE is_draft = 0 ORDER BY id DESC LIMIT 100').all();
  const canViewTeam = hasPerm(req.user, 'appointments_view_team');
  const staffWithStatus = computeStaffAvailability(staff, appts);
  res.json({
    staff: canViewTeam ? staffWithStatus : staffWithStatus.filter((s) => s.id === myStaffId),
    my_staff_id: myStaffId,
    properties: props,
    requests: reqs,
    permissions: {
      view_own: hasPerm(req.user, 'appointments_view_own'),
      view_team: canViewTeam,
      add: hasPerm(req.user, 'appointments_add'),
      edit: hasPerm(req.user, 'appointments_edit'),
      delete: hasPerm(req.user, 'appointments_delete'),
      assign: hasPerm(req.user, 'appointments_assign'),
      leave_add: hasPerm(req.user, 'appointments_leave_add'),
      leave_manage: hasPerm(req.user, 'appointments_leave_manage'),
    },
  });
});

router.get('/', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'appointments_view_own') && !hasPerm(req.user, 'appointments_view_team')) {
    return res.status(403).json({ error: 'لا تملك صلاحية الاطلاع على المواعيد' });
  }
  const { staff, myStaffId } = resolveUserStaff(req.user);
  const appts = db.prepare('SELECT * FROM appointments ORDER BY id DESC').all();
  const visible = filterByScope(appts, req.user, myStaffId).map(normalizeAppointmentRow);
  const reminders = computeUpcomingReminders(appts, myStaffId, req.user.id);
  res.json({
    appointments: visible,
    reminders,
    staff_availability: hasPerm(req.user, 'appointments_view_team') ? computeStaffAvailability(staff, appts) : [],
  });
});

router.post('/check-conflict', requireAuth, isInternalOnly, (req, res) => {
  const { staff_ids = [], start_at, end_at, is_all_day = false, exclude_id = null } = req.body || {};
  const staff = db.prepare('SELECT id, full_name FROM our_staff').all();
  const appts = db.prepare('SELECT * FROM appointments').all();
  const staffMap = new Map(staff.map((s) => [Number(s.id), s]));
  res.json({
    conflicts: findAppointmentConflicts({ appointments: appts, staffIds: staff_ids, startAt: start_at, endAt: end_at, isAllDay: is_all_day, excludeId: exclude_id, staffMap }),
  });
});

router.post('/', requireAuth, isInternalOnly, (req, res) => {
  const b = req.body || {};
  const isLeave = b.appointment_kind === 'employee_leave';
  if (isLeave && !hasPerm(req.user, 'appointments_leave_add')) return res.status(403).json({ error: 'لا تملك صلاحية تسجيل إجازات الموظفين' });
  if (!isLeave && !hasPerm(req.user, 'appointments_add')) return res.status(403).json({ error: 'لا تملك صلاحية إضافة المواعيد' });
  if (!String(b.title || '').trim() || !b.start_at) return res.status(400).json({ error: 'عنوان الموعد ووقت البداية مطلوبان' });
  if (b.person_phone && !isValidPhone(b.person_phone)) return res.status(400).json({ error: KUWAIT_PHONE_ERROR_MSG });

  const { myStaffId } = resolveUserStaff(req.user);
  const staffIds = Array.isArray(b.staff_ids) && b.staff_ids.length ? b.staff_ids.map(Number) : (myStaffId ? [myStaffId] : []);
  if (staffIds.some((id) => id !== myStaffId) && !hasPerm(req.user, 'appointments_assign') && !isLeave) {
    return res.status(403).json({ error: 'لا تملك صلاحية تعيين المواعيد لموظفين آخرين' });
  }

  const info = db.prepare(`
    INSERT INTO appointments (
      property_id, request_id, employee_id, title, appointment_type, appointment_kind, staff_ids,
      scheduled_at, start_at, end_at, is_all_day, person_name, person_phone, location, reminder_minutes, status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    b.property_id ? Number(b.property_id) : null,
    b.request_id ? Number(b.request_id) : null,
    req.user.id,
    String(b.title).trim(),
    b.appointment_kind === 'property_viewing' ? 'viewing' : 'followup',
    b.appointment_kind || 'meeting',
    JSON.stringify(staffIds),
    b.start_at,
    b.start_at,
    b.end_at || b.start_at,
    b.is_all_day ? 1 : 0,
    String(b.person_name || '').trim(),
    String(b.person_phone || '').trim(),
    String(b.location || '').trim(),
    Number(b.reminder_minutes) || 30,
    ['upcoming', 'completed', 'postponed', 'cancelled'].includes(b.status) ? b.status : 'upcoming',
    String(b.notes || '')
  );
  const created = db.prepare('SELECT * FROM appointments WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req.user.id, isLeave ? 'leave_created' : 'appointment_created', 'appointment', created.id,
    `${KIND_LABEL_MAP[created.appointment_kind] || ''}: ${created.title} (${created.start_at})`);
  res.status(201).json({ appointment: normalizeAppointmentRow(created), message: 'تم حفظ الموعد بنجاح' });
});

router.put('/:id', requireAuth, isInternalOnly, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الموعد غير موجود' });
  const isLeave = existing.appointment_kind === 'employee_leave' || req.body?.appointment_kind === 'employee_leave';
  if (isLeave && !hasPerm(req.user, 'appointments_leave_manage')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل الإجازات' });
  if (!isLeave && !hasPerm(req.user, 'appointments_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل المواعيد' });
  if (req.body?.person_phone && !isValidPhone(req.body.person_phone)) return res.status(400).json({ error: KUWAIT_PHONE_ERROR_MSG });

  const b = req.body || {};
  db.prepare(`
    UPDATE appointments SET
      title = ?, appointment_kind = ?, staff_ids = ?, start_at = ?, end_at = ?, scheduled_at = ?, is_all_day = ?,
      person_name = ?, person_phone = ?, location = ?, property_id = ?, request_id = ?, reminder_minutes = ?, status = ?, notes = ?
    WHERE id = ?
  `).run(
    b.title !== undefined ? String(b.title).trim() : existing.title,
    b.appointment_kind || existing.appointment_kind,
    Array.isArray(b.staff_ids) ? JSON.stringify(b.staff_ids.map(Number)) : existing.staff_ids,
    b.start_at || existing.start_at,
    b.end_at || b.start_at || existing.end_at,
    b.start_at || existing.scheduled_at,
    b.is_all_day !== undefined ? (b.is_all_day ? 1 : 0) : existing.is_all_day,
    b.person_name !== undefined ? String(b.person_name).trim() : existing.person_name,
    b.person_phone !== undefined ? String(b.person_phone).trim() : existing.person_phone,
    b.location !== undefined ? String(b.location).trim() : existing.location,
    b.property_id !== undefined ? (b.property_id ? Number(b.property_id) : null) : existing.property_id,
    b.request_id !== undefined ? (b.request_id ? Number(b.request_id) : null) : existing.request_id,
    b.reminder_minutes !== undefined ? Number(b.reminder_minutes) : existing.reminder_minutes,
    b.status || existing.status,
    b.notes !== undefined ? String(b.notes) : existing.notes,
    id
  );
  logAudit(req.user.id, isLeave ? 'leave_updated' : 'appointment_updated', 'appointment', id, `تعديل: ${b.title || existing.title}`);
  res.json({ message: 'تم تحديث الموعد بنجاح' });
});

router.delete('/:id', requireAuth, isInternalOnly, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الموعد غير موجود' });
  const isLeave = existing.appointment_kind === 'employee_leave';
  if (isLeave && !hasPerm(req.user, 'appointments_leave_manage')) return res.status(403).json({ error: 'لا تملك صلاحية حذف الإجازات' });
  if (!isLeave && !hasPerm(req.user, 'appointments_delete')) return res.status(403).json({ error: 'لا تملك صلاحية حذف المواعيد' });
  db.prepare('DELETE FROM appointments WHERE id = ?').run(id);
  logAudit(req.user.id, isLeave ? 'leave_deleted' : 'appointment_deleted', 'appointment', id, `حذف: ${existing.title}`);
  res.json({ message: 'تم حذف الموعد بنجاح' });
});

router.put('/staff-color/:staffId', requireAuth, isInternalOnly, (req, res) => {
  db.prepare('UPDATE our_staff SET color = ? WHERE id = ?').run(String(req.body?.color || '#142840').trim(), Number(req.params.staffId));
  res.json({ message: 'تم تحديث لون الموظف' });
});

export default router;
