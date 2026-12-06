import { enrichGovTransaction } from '../../shared/govRenewalsHelpers.js';

export function registerGovRenewalsRoutes(app, { requireAuth, getSupabase, logAudit }) {
  const isInternalOnly = (req, res, next) => {
    if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
      return res.status(403).json({ error: 'قسم المعاملات الحكومية والتجديدات متاح لموظفي شركة فيلا الداخليين فقط' });
    }
    next();
  };

  const hasPerm = (user, key) => {
    if (user?.is_primary_admin || user?.role === 'admin' || user?.role === 'super_admin') return true;
    return Boolean(user?.effective_permissions?.[key]);
  };

  function filterByScope(rows, user) {
    if (hasPerm(user, 'gov_view_all')) return rows;
    if (!hasPerm(user, 'gov_view_own')) return [];
    const uid = Number(user.id);
    return rows.filter((r) =>
      r.assigned_user_ids.includes(uid) || Number(r.supervisor_user_id) === uid || Number(r.created_by) === uid
    );
  }

  app.get('/api/gov-renewals/meta', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const [{ data: types }, { data: users }] = await Promise.all([
      sb.from('gov_transaction_types').select('*').order('sort_order').order('id'),
      sb.from('users').select('id, full_name, role, user_type, is_active').eq('is_active', true).order('full_name'),
    ]);
    const internalUsers = (users || []).filter((u) => u.user_type !== 'external');
    res.json({
      types: types || [],
      users: internalUsers,
      permissions: {
        view_own: hasPerm(req.user, 'gov_view_own'),
        view_all: hasPerm(req.user, 'gov_view_all'),
        add: hasPerm(req.user, 'gov_add'),
        edit: hasPerm(req.user, 'gov_edit'),
        delete: hasPerm(req.user, 'gov_delete'),
        renew: hasPerm(req.user, 'gov_renew'),
        assign: hasPerm(req.user, 'gov_assign'),
        reminders: hasPerm(req.user, 'gov_reminders'),
        print_export: hasPerm(req.user, 'gov_print_export'),
      },
    });
  });

  app.post('/api/gov-renewals/types', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'gov_add') && !hasPerm(req.user, 'gov_edit')) {
      return res.status(403).json({ error: 'لا تملك صلاحية إدارة أنواع المعاملات' });
    }
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'يرجى إدخال اسم نوع المعاملة' });
    const sb = getSupabase();
    const { data, error } = await sb.from('gov_transaction_types').insert({ name, is_active: true, sort_order: 99 }).select('*').single();
    if (error) return res.status(400).json({ error: error.message.includes('duplicate') ? 'هذا النوع موجود مسبقاً' : error.message });
    res.status(201).json(data);
  });

  app.put('/api/gov-renewals/types/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'gov_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل أنواع المعاملات' });
    const sb = getSupabase();
    const upd = {};
    if (req.body?.name !== undefined) upd.name = String(req.body.name).trim();
    if (req.body?.is_active !== undefined) upd.is_active = Boolean(req.body.is_active);
    const { error } = await sb.from('gov_transaction_types').update(upd).eq('id', Number(req.params.id));
    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'تم تحديث نوع المعاملة' });
  });

  app.get('/api/gov-renewals', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'gov_view_own') && !hasPerm(req.user, 'gov_view_all')) {
      return res.status(403).json({ error: 'لا تملك صلاحية الاطلاع على المعاملات الحكومية' });
    }
    const sb = getSupabase();
    const [{ data: txs }, { data: types }, { data: users }] = await Promise.all([
      sb.from('gov_transactions').select('*').order('expiry_date', { ascending: true }),
      sb.from('gov_transaction_types').select('*'),
      sb.from('users').select('id, full_name'),
    ]);
    const typeMap = new Map((types || []).map((t) => [Number(t.id), t]));
    const userMap = new Map((users || []).map((u) => [Number(u.id), u]));
    const enriched = (txs || []).map((t) => enrichGovTransaction(t, { typeMap, userMap }));
    const visible = filterByScope(enriched, req.user);

    const counters = {
      total: visible.length,
      valid: visible.filter((t) => t.status_color === 'green').length,
      expiring: visible.filter((t) => t.status_color === 'yellow' || t.status_color === 'red').length,
      expired: visible.filter((t) => t.status_color === 'dark_red').length,
    };
    const reminders = visible.filter((t) => t.is_reminding);
    res.json({ items: visible, counters, reminders });
  });

  app.get('/api/gov-renewals/:id/history', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const [{ data: hist }, { data: users }] = await Promise.all([
      sb.from('gov_renewal_history').select('*').eq('transaction_id', Number(req.params.id)).order('id', { ascending: false }),
      sb.from('users').select('id, full_name'),
    ]);
    const uMap = new Map((users || []).map((u) => [Number(u.id), u.full_name]));
    res.json((hist || []).map((h) => ({ ...h, renewed_by_name: uMap.get(Number(h.renewed_by)) || '' })));
  });

  app.post('/api/gov-renewals', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'gov_add')) return res.status(403).json({ error: 'لا تملك صلاحية إضافة المعاملات' });
    const b = req.body || {};
    if (!String(b.title || '').trim() || !b.expiry_date) {
      return res.status(400).json({ error: 'اسم المعاملة وتاريخ الانتهاء مطلوبان' });
    }
    const sb = getSupabase();
    const assignedIds = Array.isArray(b.assigned_user_ids) ? b.assigned_user_ids.map(Number).filter(Boolean) : [req.user.id];
    const assigningOthers = assignedIds.some((id) => id !== req.user.id) || (b.supervisor_user_id && Number(b.supervisor_user_id) !== req.user.id);
    if (assigningOthers && !hasPerm(req.user, 'gov_assign')) {
      return res.status(403).json({ error: 'لا تملك صلاحية تعيين الموظفين أو المدير المشرف' });
    }

    const { data: created, error } = await sb.from('gov_transactions').insert({
      title: String(b.title).trim(),
      type_id: b.type_id ? Number(b.type_id) : null,
      type_name: String(b.type_name || ''),
      reference_number: String(b.reference_number || '').trim(),
      issue_date: b.issue_date || '',
      expiry_date: b.expiry_date,
      assigned_user_ids: assignedIds,
      supervisor_user_id: b.supervisor_user_id ? Number(b.supervisor_user_id) : null,
      reminder_days: Array.isArray(b.reminder_days) ? b.reminder_days.map(Number) : [30, 14, 7, 3, 1],
      yellow_days: Number(b.yellow_days) >= 0 ? Number(b.yellow_days) : 30,
      red_days: Number(b.red_days) >= 0 ? Number(b.red_days) : 7,
      notes: String(b.notes || ''),
      attachments_json: Array.isArray(b.attachments_json) ? b.attachments_json : [],
      created_by: req.user.id,
    }).select('*').single();

    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, 'gov_tx_created', 'gov_transaction', created.id, `إضافة معاملة حكومية: ${created.title}`);
    res.status(201).json(created);
  });

  app.put('/api/gov-renewals/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'gov_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل المعاملات' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('gov_transactions').select('*').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'المعاملة غير موجودة' });

    const b = req.body || {};
    const upd = {
      title: b.title !== undefined ? String(b.title).trim() : existing.title,
      type_id: b.type_id !== undefined ? (b.type_id ? Number(b.type_id) : null) : existing.type_id,
      type_name: b.type_name !== undefined ? String(b.type_name) : existing.type_name,
      reference_number: b.reference_number !== undefined ? String(b.reference_number).trim() : existing.reference_number,
      issue_date: b.issue_date !== undefined ? b.issue_date : existing.issue_date,
      expiry_date: b.expiry_date || existing.expiry_date,
      assigned_user_ids: Array.isArray(b.assigned_user_ids) && hasPerm(req.user, 'gov_assign') ? b.assigned_user_ids.map(Number) : existing.assigned_user_ids,
      supervisor_user_id: b.supervisor_user_id !== undefined && hasPerm(req.user, 'gov_assign') ? (b.supervisor_user_id ? Number(b.supervisor_user_id) : null) : existing.supervisor_user_id,
      reminder_days: Array.isArray(b.reminder_days) && hasPerm(req.user, 'gov_reminders') ? b.reminder_days.map(Number) : existing.reminder_days,
      yellow_days: b.yellow_days !== undefined ? Number(b.yellow_days) : existing.yellow_days,
      red_days: b.red_days !== undefined ? Number(b.red_days) : existing.red_days,
      notes: b.notes !== undefined ? String(b.notes) : existing.notes,
      attachments_json: Array.isArray(b.attachments_json) ? b.attachments_json : existing.attachments_json,
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from('gov_transactions').update(upd).eq('id', id);
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, 'gov_tx_updated', 'gov_transaction', id, `تعديل معاملة: ${upd.title}`);
    res.json({ message: 'تم تحديث المعاملة بنجاح' });
  });

  app.post('/api/gov-renewals/:id/renew', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'gov_renew')) return res.status(403).json({ error: 'لا تملك صلاحية تجديد المعاملات' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('gov_transactions').select('*').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'المعاملة غير موجودة' });
    const { new_issue_date = '', new_expiry_date = '', notes = '', new_attachments = [] } = req.body || {};
    if (!new_expiry_date) return res.status(400).json({ error: 'يرجى تحديد تاريخ الانتهاء الجديد' });

    await sb.from('gov_renewal_history').insert({
      transaction_id: id,
      old_issue_date: existing.issue_date || '',
      old_expiry_date: existing.expiry_date || '',
      new_issue_date,
      new_expiry_date,
      attachments_json: existing.attachments_json || [],
      notes: String(notes || ''),
      renewed_by: req.user.id,
    });

    const mergedAttachments = Array.isArray(new_attachments) && new_attachments.length
      ? [...(existing.attachments_json || []), ...new_attachments]
      : existing.attachments_json;

    await sb.from('gov_transactions').update({
      issue_date: new_issue_date || existing.issue_date,
      expiry_date: new_expiry_date,
      attachments_json: mergedAttachments,
      updated_at: new Date().toISOString(),
    }).eq('id', id);

    await logAudit(sb, req.user.id, 'gov_tx_renewed', 'gov_transaction', id,
      `تم تجديد المعاملة «${existing.title}» حتى ${new_expiry_date}`);
    res.json({ message: 'تم تجديد المعاملة وإعادة احتساب التذكيرات وحفظ السجل السابق' });
  });

  app.delete('/api/gov-renewals/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'gov_delete')) return res.status(403).json({ error: 'لا تملك صلاحية حذف المعاملات' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('gov_transactions').select('id, title').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'المعاملة غير موجودة' });
    await sb.from('gov_transactions').delete().eq('id', id);
    await logAudit(sb, req.user.id, 'gov_tx_deleted', 'gov_transaction', id, `حذف معاملة: ${existing.title}`);
    res.json({ message: 'تم حذف المعاملة' });
  });
}
