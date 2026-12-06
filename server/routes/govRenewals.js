import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import { enrichGovTransaction } from '../../shared/govRenewalsHelpers.js';

const router = express.Router();
const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

const isInternalOnly = (req, res, next) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'قسم المعاملات الحكومية والتجديدات متاح لموظفي شركة فيلا الداخليين فقط' });
  }
  next();
};

const hasPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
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

router.get('/meta', requireAuth, isInternalOnly, (req, res) => {
  const types = db.prepare('SELECT * FROM gov_transaction_types ORDER BY sort_order, id').all().map((t) => ({ ...t, is_active: t.is_active !== 0 }));
  const users = db.prepare(`SELECT id, full_name, role, user_type, is_active FROM users WHERE is_active = 1 AND COALESCE(user_type, 'internal') != 'external' ORDER BY full_name`).all();
  res.json({
    types,
    users,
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

router.post('/types', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'gov_add') && !hasPerm(req.user, 'gov_edit')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة أنواع المعاملات' });
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'يرجى إدخال اسم نوع المعاملة' });
  try {
    const info = db.prepare('INSERT INTO gov_transaction_types (name, is_active, sort_order) VALUES (?, 1, 99)').run(name);
    res.status(201).json(db.prepare('SELECT * FROM gov_transaction_types WHERE id = ?').get(info.lastInsertRowid));
  } catch {
    res.status(400).json({ error: 'هذا النوع موجود مسبقاً' });
  }
});

router.put('/types/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'gov_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل أنواع المعاملات' });
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM gov_transaction_types WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'النوع غير موجود' });
  db.prepare('UPDATE gov_transaction_types SET name = ?, is_active = ? WHERE id = ?').run(
    req.body?.name !== undefined ? String(req.body.name).trim() : existing.name,
    req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active,
    id
  );
  res.json({ message: 'تم تحديث نوع المعاملة' });
});

router.get('/', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'gov_view_own') && !hasPerm(req.user, 'gov_view_all')) {
    return res.status(403).json({ error: 'لا تملك صلاحية الاطلاع على المعاملات الحكومية' });
  }
  const txs = db.prepare('SELECT * FROM gov_transactions ORDER BY expiry_date ASC').all();
  const types = db.prepare('SELECT * FROM gov_transaction_types').all();
  const users = db.prepare('SELECT id, full_name FROM users').all();
  const typeMap = new Map(types.map((t) => [Number(t.id), t]));
  const userMap = new Map(users.map((u) => [Number(u.id), u]));
  const enriched = txs.map((t) => enrichGovTransaction(t, { typeMap, userMap }));
  const visible = filterByScope(enriched, req.user);
  res.json({
    items: visible,
    counters: {
      total: visible.length,
      valid: visible.filter((t) => t.status_color === 'green').length,
      expiring: visible.filter((t) => t.status_color === 'yellow' || t.status_color === 'red').length,
      expired: visible.filter((t) => t.status_color === 'dark_red').length,
    },
    reminders: visible.filter((t) => t.is_reminding),
  });
});

router.get('/:id/history', requireAuth, isInternalOnly, (req, res) => {
  const rows = db.prepare(`
    SELECT h.*, u.full_name AS renewed_by_name
    FROM gov_renewal_history h LEFT JOIN users u ON u.id = h.renewed_by
    WHERE h.transaction_id = ? ORDER BY h.id DESC
  `).all(Number(req.params.id)).map((h) => ({ ...h, attachments_json: parseJson(h.attachments_json, []) }));
  res.json(rows);
});

router.post('/', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'gov_add')) return res.status(403).json({ error: 'لا تملك صلاحية إضافة المعاملات' });
  const b = req.body || {};
  if (!String(b.title || '').trim() || !b.expiry_date) return res.status(400).json({ error: 'اسم المعاملة وتاريخ الانتهاء مطلوبان' });
  const assignedIds = Array.isArray(b.assigned_user_ids) ? b.assigned_user_ids.map(Number).filter(Boolean) : [req.user.id];
  const assigningOthers = assignedIds.some((id) => id !== req.user.id) || (b.supervisor_user_id && Number(b.supervisor_user_id) !== req.user.id);
  if (assigningOthers && !hasPerm(req.user, 'gov_assign')) return res.status(403).json({ error: 'لا تملك صلاحية تعيين الموظفين أو المدير المشرف' });

  const info = db.prepare(`
    INSERT INTO gov_transactions (
      title, type_id, type_name, reference_number, issue_date, expiry_date, assigned_user_ids,
      supervisor_user_id, reminder_days, yellow_days, red_days, notes, attachments_json, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(b.title).trim(),
    b.type_id ? Number(b.type_id) : null,
    String(b.type_name || ''),
    String(b.reference_number || '').trim(),
    b.issue_date || '',
    b.expiry_date,
    JSON.stringify(assignedIds),
    b.supervisor_user_id ? Number(b.supervisor_user_id) : null,
    JSON.stringify(Array.isArray(b.reminder_days) ? b.reminder_days.map(Number) : [30, 14, 7, 3, 1]),
    Number(b.yellow_days) >= 0 ? Number(b.yellow_days) : 30,
    Number(b.red_days) >= 0 ? Number(b.red_days) : 7,
    String(b.notes || ''),
    JSON.stringify(Array.isArray(b.attachments_json) ? b.attachments_json : []),
    req.user.id
  );
  const created = db.prepare('SELECT * FROM gov_transactions WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req.user.id, 'gov_tx_created', 'gov_transaction', created.id, `إضافة معاملة حكومية: ${created.title}`);
  res.status(201).json(created);
});

router.put('/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'gov_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل المعاملات' });
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM gov_transactions WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المعاملة غير موجودة' });
  const b = req.body || {};
  db.prepare(`
    UPDATE gov_transactions SET
      title = ?, type_id = ?, type_name = ?, reference_number = ?, issue_date = ?, expiry_date = ?,
      assigned_user_ids = ?, supervisor_user_id = ?, reminder_days = ?, yellow_days = ?, red_days = ?,
      notes = ?, attachments_json = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.title !== undefined ? String(b.title).trim() : existing.title,
    b.type_id !== undefined ? (b.type_id ? Number(b.type_id) : null) : existing.type_id,
    b.type_name !== undefined ? String(b.type_name) : existing.type_name,
    b.reference_number !== undefined ? String(b.reference_number).trim() : existing.reference_number,
    b.issue_date !== undefined ? b.issue_date : existing.issue_date,
    b.expiry_date || existing.expiry_date,
    Array.isArray(b.assigned_user_ids) && hasPerm(req.user, 'gov_assign') ? JSON.stringify(b.assigned_user_ids.map(Number)) : existing.assigned_user_ids,
    b.supervisor_user_id !== undefined && hasPerm(req.user, 'gov_assign') ? (b.supervisor_user_id ? Number(b.supervisor_user_id) : null) : existing.supervisor_user_id,
    Array.isArray(b.reminder_days) && hasPerm(req.user, 'gov_reminders') ? JSON.stringify(b.reminder_days.map(Number)) : existing.reminder_days,
    b.yellow_days !== undefined ? Number(b.yellow_days) : existing.yellow_days,
    b.red_days !== undefined ? Number(b.red_days) : existing.red_days,
    b.notes !== undefined ? String(b.notes) : existing.notes,
    Array.isArray(b.attachments_json) ? JSON.stringify(b.attachments_json) : existing.attachments_json,
    id
  );
  logAudit(req.user.id, 'gov_tx_updated', 'gov_transaction', id, `تعديل معاملة: ${b.title || existing.title}`);
  res.json({ message: 'تم تحديث المعاملة بنجاح' });
});

router.post('/:id/renew', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'gov_renew')) return res.status(403).json({ error: 'لا تملك صلاحية تجديد المعاملات' });
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM gov_transactions WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المعاملة غير موجودة' });
  const { new_issue_date = '', new_expiry_date = '', notes = '', new_attachments = [] } = req.body || {};
  if (!new_expiry_date) return res.status(400).json({ error: 'يرجى تحديد تاريخ الانتهاء الجديد' });

  db.prepare(`
    INSERT INTO gov_renewal_history (transaction_id, old_issue_date, old_expiry_date, new_issue_date, new_expiry_date, attachments_json, notes, renewed_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, existing.issue_date || '', existing.expiry_date || '', new_issue_date, new_expiry_date, existing.attachments_json || '[]', String(notes || ''), req.user.id);

  const prevAttach = parseJson(existing.attachments_json, []);
  const merged = Array.isArray(new_attachments) && new_attachments.length ? [...prevAttach, ...new_attachments] : prevAttach;
  db.prepare(`UPDATE gov_transactions SET issue_date = ?, expiry_date = ?, attachments_json = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(new_issue_date || existing.issue_date, new_expiry_date, JSON.stringify(merged), id);

  logAudit(req.user.id, 'gov_tx_renewed', 'gov_transaction', id, `تم تجديد المعاملة «${existing.title}» حتى ${new_expiry_date}`);
  res.json({ message: 'تم تجديد المعاملة وإعادة احتساب التذكيرات وحفظ السجل السابق' });
});

router.delete('/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'gov_delete')) return res.status(403).json({ error: 'لا تملك صلاحية حذف المعاملات' });
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title FROM gov_transactions WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المعاملة غير موجودة' });
  db.prepare('DELETE FROM gov_transactions WHERE id = ?').run(id);
  logAudit(req.user.id, 'gov_tx_deleted', 'gov_transaction', id, `حذف معاملة: ${existing.title}`);
  res.json({ message: 'تم حذف المعاملة' });
});

export default router;
