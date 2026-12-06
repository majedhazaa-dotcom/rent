import {
  normalizeAppointmentRow,
  findAppointmentConflicts,
  computeStaffAvailability,
  computeUpcomingReminders,
  KIND_LABEL_MAP,
} from '../../shared/appointmentsHelpers.js';
import { isValidPhone, KUWAIT_PHONE_ERROR_MSG } from '../../shared/validationRules.js';

export function registerAppointmentsRoutes(app, { requireAuth, getSupabase, logAudit }) {
  const isInternalOnly = (req, res, next) => {
    if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
      return res.status(403).json({ error: 'قسم المواعيد والتذكيرات متاح لموظفي شركة فيلا الداخليين فقط' });
    }
    next();
  };

  const hasPerm = (user, key) => {
    if (user?.is_primary_admin || user?.role === 'admin' || user?.role === 'super_admin') return true;
    return Boolean(user?.effective_permissions?.[key]);
  };

  async function resolveUserStaffId(sb, user) {
    const { data: staff } = await sb.from('our_staff').select('*').eq('is_active', true).order('full_name');
    const matched = (staff || []).find((s) => s.full_name === user.full_name || (user.phone && s.phone === user.phone));
    return { staff: staff || [], myStaffId: matched?.id || null };
  }

  function filterByScope(appointments, user, myStaffId) {
    if (hasPerm(user, 'appointments_view_team')) return appointments;
    if (!hasPerm(user, 'appointments_view_own')) return [];
    return appointments.filter((a) => {
      const n = normalizeAppointmentRow(a);
      return Number(n.employee_id) === Number(user.id) || (myStaffId && n.staff_ids.includes(Number(myStaffId)));
    });
  }

  app.get('/api/appointments/meta', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const [{ staff, myStaffId }, { data: appts }, { data: props }, { data: reqs }] = await Promise.all([
      resolveUserStaffId(sb, req.user),
      sb.from('appointments').select('*'),
      sb.from('properties').select('id, property_code, area').eq('is_draft', false).order('id', { ascending: false }).limit(100),
      sb.from('client_requests').select('id, request_code, preferred_areas').eq('is_draft', false).order('id', { ascending: false }).limit(100),
    ]);

    const canViewTeam = hasPerm(req.user, 'appointments_view_team');
    const staffWithStatus = computeStaffAvailability(staff, appts || []);

    res.json({
      staff: canViewTeam ? staffWithStatus : staffWithStatus.filter((s) => s.id === myStaffId),
      my_staff_id: myStaffId,
      properties: props || [],
      requests: reqs || [],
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

  app.get('/api/appointments', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'appointments_view_own') && !hasPerm(req.user, 'appointments_view_team')) {
      return res.status(403).json({ error: 'لا تملك صلاحية الاطلاع على المواعيد' });
    }
    const sb = getSupabase();
    const [{ staff, myStaffId }, { data: appts }] = await Promise.all([
      resolveUserStaffId(sb, req.user),
      sb.from('appointments').select('*').order('id', { ascending: false }),
    ]);

    const visible = filterByScope(appts || [], req.user, myStaffId).map(normalizeAppointmentRow);
    const reminders = computeUpcomingReminders(appts || [], myStaffId, req.user.id);
    res.json({ appointments: visible, reminders, staff_availability: hasPerm(req.user, 'appointments_view_team') ? computeStaffAvailability(staff, appts || []) : [] });
  });

  app.post('/api/appointments/check-conflict', requireAuth, isInternalOnly, async (req, res) => {
    const { staff_ids = [], start_at, end_at, is_all_day = false, exclude_id = null } = req.body || {};
    const sb = getSupabase();
    const [{ data: staff }, { data: appts }] = await Promise.all([
      sb.from('our_staff').select('id, full_name'),
      sb.from('appointments').select('*'),
    ]);
    const staffMap = new Map((staff || []).map((s) => [Number(s.id), s]));
    const conflicts = findAppointmentConflicts({
      appointments: appts || [],
      staffIds: staff_ids,
      startAt: start_at,
      endAt: end_at,
      isAllDay: is_all_day,
      excludeId: exclude_id,
      staffMap,
    });
    res.json({ conflicts });
  });

  app.post('/api/appointments', requireAuth, isInternalOnly, async (req, res) => {
    const b = req.body || {};
    const isLeave = b.appointment_kind === 'employee_leave';
    if (isLeave && !hasPerm(req.user, 'appointments_leave_add')) {
      return res.status(403).json({ error: 'لا تملك صلاحية تسجيل إجازات الموظفين' });
    }
    if (!isLeave && !hasPerm(req.user, 'appointments_add')) {
      return res.status(403).json({ error: 'لا تملك صلاحية إضافة المواعيد' });
    }
    if (!String(b.title || '').trim() || !b.start_at) {
      return res.status(400).json({ error: 'عنوان الموعد ووقت البداية مطلوبان' });
    }
    if (b.person_phone && !isValidPhone(b.person_phone)) {
      return res.status(400).json({ error: KUWAIT_PHONE_ERROR_MSG });
    }

    const sb = getSupabase();
    const { myStaffId } = await resolveUserStaffId(sb, req.user);
    const staffIds = Array.isArray(b.staff_ids) && b.staff_ids.length ? b.staff_ids.map(Number) : (myStaffId ? [myStaffId] : []);
    const assigningOthers = staffIds.some((id) => id !== myStaffId);
    if (assigningOthers && !hasPerm(req.user, 'appointments_assign') && !isLeave) {
      return res.status(403).json({ error: 'لا تملك صلاحية تعيين المواعيد لموظفين آخرين' });
    }

    const { data: created, error } = await sb.from('appointments').insert({
      title: String(b.title).trim(),
      appointment_type: isLeave ? 'followup' : (b.appointment_kind === 'property_viewing' ? 'viewing' : 'followup'),
      appointment_kind: b.appointment_kind || 'meeting',
      staff_ids: staffIds,
      employee_id: req.user.id,
      scheduled_at: b.start_at,
      start_at: b.start_at,
      end_at: b.end_at || b.start_at,
      is_all_day: Boolean(b.is_all_day),
      person_name: String(b.person_name || '').trim(),
      person_phone: String(b.person_phone || '').trim(),
      location: String(b.location || '').trim(),
      property_id: b.property_id ? Number(b.property_id) : null,
      request_id: b.request_id ? Number(b.request_id) : null,
      reminder_minutes: Number(b.reminder_minutes) || 30,
      status: b.status || 'upcoming',
      notes: String(b.notes || ''),
    }).select('*').single();

    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, isLeave ? 'leave_created' : 'appointment_created', 'appointment', created.id,
      `${KIND_LABEL_MAP[created.appointment_kind] || ''}: ${created.title} (${created.start_at})`);
    res.status(201).json({ appointment: normalizeAppointmentRow(created), message: 'تم حفظ الموعد بنجاح' });
  });

  app.put('/api/appointments/:id', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('appointments').select('*').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'الموعد غير موجود' });

    const isLeave = existing.appointment_kind === 'employee_leave' || req.body?.appointment_kind === 'employee_leave';
    if (isLeave && !hasPerm(req.user, 'appointments_leave_manage')) {
      return res.status(403).json({ error: 'لا تملك صلاحية تعديل الإجازات' });
    }
    if (!isLeave && !hasPerm(req.user, 'appointments_edit')) {
      return res.status(403).json({ error: 'لا تملك صلاحية تعديل المواعيد' });
    }
    if (req.body?.person_phone && !isValidPhone(req.body.person_phone)) {
      return res.status(400).json({ error: KUWAIT_PHONE_ERROR_MSG });
    }

    const b = req.body || {};
    const upd = {
      title: b.title !== undefined ? String(b.title).trim() : existing.title,
      appointment_kind: b.appointment_kind || existing.appointment_kind,
      staff_ids: Array.isArray(b.staff_ids) ? b.staff_ids.map(Number) : existing.staff_ids,
      start_at: b.start_at || existing.start_at,
      end_at: b.end_at || b.start_at || existing.end_at,
      scheduled_at: b.start_at || existing.scheduled_at,
      is_all_day: b.is_all_day !== undefined ? Boolean(b.is_all_day) : existing.is_all_day,
      person_name: b.person_name !== undefined ? String(b.person_name).trim() : existing.person_name,
      person_phone: b.person_phone !== undefined ? String(b.person_phone).trim() : existing.person_phone,
      location: b.location !== undefined ? String(b.location).trim() : existing.location,
      property_id: b.property_id !== undefined ? (b.property_id ? Number(b.property_id) : null) : existing.property_id,
      request_id: b.request_id !== undefined ? (b.request_id ? Number(b.request_id) : null) : existing.request_id,
      reminder_minutes: b.reminder_minutes !== undefined ? Number(b.reminder_minutes) : existing.reminder_minutes,
      status: b.status || existing.status,
      notes: b.notes !== undefined ? String(b.notes) : existing.notes,
    };

    const { error } = await sb.from('appointments').update(upd).eq('id', id);
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, isLeave ? 'leave_updated' : 'appointment_updated', 'appointment', id, `تعديل: ${upd.title}`);
    res.json({ message: 'تم تحديث الموعد بنجاح' });
  });

  app.delete('/api/appointments/:id', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('appointments').select('*').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'الموعد غير موجود' });

    const isLeave = existing.appointment_kind === 'employee_leave';
    if (isLeave && !hasPerm(req.user, 'appointments_leave_manage')) {
      return res.status(403).json({ error: 'لا تملك صلاحية حذف الإجازات' });
    }
    if (!isLeave && !hasPerm(req.user, 'appointments_delete')) {
      return res.status(403).json({ error: 'لا تملك صلاحية حذف المواعيد' });
    }

    await sb.from('appointments').delete().eq('id', id);
    await logAudit(sb, req.user.id, isLeave ? 'leave_deleted' : 'appointment_deleted', 'appointment', id, `حذف: ${existing.title}`);
    res.json({ message: 'تم حذف الموعد بنجاح' });
  });

  app.put('/api/appointments/staff-color/:staffId', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const color = String(req.body?.color || '#142840').trim();
    await sb.from('our_staff').update({ color }).eq('id', Number(req.params.staffId));
    res.json({ message: 'تم تحديث لون الموظف' });
  });
}
