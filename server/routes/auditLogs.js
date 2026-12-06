import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';

const router = express.Router();

const SECTION_LABELS = {
  property: 'العقارات',
  client_request: 'طلبات العملاء',
  client: 'العملاء',
  match_opportunity: 'المطابقة والفرص العقارية',
  user: 'المستخدمون والصلاحيات',
  internal_job_role: 'المستخدمون والصلاحيات',
  dispatch: 'الإرسال الموحد',
  report: 'التقارير والإحصائيات',
  audit_log: 'سجل العمليات',
};

const requireAuditPerm = (permKey) => (req, res, next) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'غير مصرح للمستخدمين الخارجيين بالوصول إلى سجل العمليات' });
  }
  const isAdmin = req.user?.is_primary_admin || req.user?.role === 'admin' || req.user?.job_role === 'super_admin';
  if (isAdmin || req.user?.effective_permissions?.[permKey]) return next();
  return res.status(403).json({ error: 'لا تملك الصلاحية المطلوبة لهذه العملية في سجل العمليات' });
};

function computeCutoffSql(preset, customBefore = '') {
  if (preset === 'custom') return customBefore ? `${customBefore} 23:59:59` : null;
  const daysMap = { '1m': 30, '3m': 90, '6m': 180, '1y': 365 };
  const days = daysMap[preset];
  if (!days) return null;
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 19).replace('T', ' ');
}

router.get('/', requireAuth, requireAuditPerm('view_audit_logs'), (req, res) => {
  const { user_name = '', section = '', action = '', date_from = '', date_to = '', code = '' } = req.query;
  const rows = db.prepare(`
    SELECT al.*, u.full_name AS joined_user_name, u.user_type AS joined_user_type
    FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id
    ORDER BY al.id DESC LIMIT 500
  `).all().map((l) => ({
    ...l,
    user_name: l.user_name || l.joined_user_name || 'النظام',
    user_type: l.user_type || l.joined_user_type || 'internal',
    section: l.section || SECTION_LABELS[l.entity_type] || l.entity_type || '',
  }));

  const qCode = String(code || '').trim().toLowerCase();
  const filtered = rows.filter((l) => {
    if (user_name && l.user_name !== user_name) return false;
    if (section && l.section !== section) return false;
    if (action && l.action !== action) return false;
    const d = String(l.created_at || '').slice(0, 10);
    if (date_from && d < String(date_from)) return false;
    if (date_to && d > String(date_to)) return false;
    if (qCode) {
      const hay = `${l.entity_code || ''} ${l.entity_name || ''} ${l.details || ''} ${l.entity_id || ''}`.toLowerCase();
      if (!hay.includes(qCode)) return false;
    }
    return true;
  });

  const isAdmin = req.user?.is_primary_admin || req.user?.role === 'admin' || req.user?.job_role === 'super_admin';
  const perms = req.user?.effective_permissions || {};
  res.json({
    logs: filtered,
    facets: {
      users: [...new Set(rows.map((l) => l.user_name).filter(Boolean))],
      sections: [...new Set(rows.map((l) => l.section).filter(Boolean))],
      actions: [...new Set(rows.map((l) => l.action).filter(Boolean))],
    },
    permissions: {
      print: isAdmin || Boolean(perms.audit_print ?? perms.reports_print),
      export: isAdmin || Boolean(perms.audit_export ?? perms.reports_export),
      backup: isAdmin || Boolean(perms.audit_backup),
      restore: isAdmin || Boolean(perms.audit_restore),
      delete: isAdmin || Boolean(perms.audit_delete),
    },
  });
});

router.put('/:id', requireAuth, (_, res) => res.status(403).json({ error: 'لا يمكن تعديل محتويات سجل العمليات' }));
router.patch('/:id', requireAuth, (_, res) => res.status(403).json({ error: 'لا يمكن تعديل محتويات سجل العمليات' }));

router.post('/event', requireAuth, (req, res) => {
  const { action = 'report_exported', entity_type = 'report', entity_id = null, entity_code = '', details = '' } = req.body || {};
  logAudit(req.user.id, String(action), String(entity_type), entity_id, `${entity_code ? `[${entity_code}] ` : ''}${details}`);
  res.status(201).json({ ok: true });
});

router.post('/purge/preview', requireAuth, requireAuditPerm('audit_delete'), (req, res) => {
  const { preset = '1m', date_from = '', date_to = '' } = req.body || {};
  let count = 0;
  if (preset === 'custom') {
    const conds = [];
    const args = [];
    if (date_from) { conds.push(`substr(created_at, 1, 10) >= ?`); args.push(date_from); }
    if (date_to) { conds.push(`substr(created_at, 1, 10) <= ?`); args.push(date_to); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    count = db.prepare(`SELECT COUNT(*) AS c FROM audit_logs ${where}`).get(...args).c;
  } else {
    const cutoff = computeCutoffSql(preset);
    if (!cutoff) return res.status(400).json({ error: 'الفترة الزمنية غير صالحة' });
    count = db.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE replace(substr(created_at, 1, 19), 'T', ' ') <= ?`).get(cutoff).c;
  }
  res.json({ count });
});

router.post('/purge', requireAuth, requireAuditPerm('audit_delete'), (req, res) => {
  const { preset = '1m', date_from = '', date_to = '', create_backup_first = true } = req.body || {};
  let rows = [];
  if (preset === 'custom') {
    if (!date_from && !date_to) return res.status(400).json({ error: 'يرجى تحديد الفترة الزمنية المخصصة' });
    const conds = [];
    const args = [];
    if (date_from) { conds.push(`substr(created_at, 1, 10) >= ?`); args.push(date_from); }
    if (date_to) { conds.push(`substr(created_at, 1, 10) <= ?`); args.push(date_to); }
    const where = `WHERE ${conds.join(' AND ')}`;
    rows = db.prepare(`SELECT * FROM audit_logs ${where} ORDER BY id ASC`).all(...args);
    db.prepare(`DELETE FROM audit_logs ${where}`).run(...args);
  } else {
    const cutoff = computeCutoffSql(preset);
    if (!cutoff) return res.status(400).json({ error: 'الفترة الزمنية غير صالحة' });
    rows = db.prepare(`SELECT * FROM audit_logs WHERE replace(substr(created_at, 1, 19), 'T', ' ') <= ? ORDER BY id ASC`).all(cutoff);
    db.prepare(`DELETE FROM audit_logs WHERE replace(substr(created_at, 1, 19), 'T', ' ') <= ?`).run(cutoff);
  }
  const backup = create_backup_first ? { type: 'villa_audit_logs_backup', exported_at: new Date().toISOString(), rows } : null;
  logAudit(req.user.id, 'audit_logs_purged', 'audit_log', null, `حذف ${rows.length} سجل عمليات قديم (${preset}) بواسطة ${req.user.full_name}`);
  res.json({ deleted_count: rows.length, backup, message: `تم حذف ${rows.length} سجل وتوثيق العملية بنجاح` });
});

router.post('/backup', requireAuth, requireAuditPerm('audit_backup'), (req, res) => {
  const { date_from = '', date_to = '' } = req.body || {};
  const conds = [];
  const args = [];
  if (date_from) { conds.push(`substr(created_at, 1, 10) >= ?`); args.push(date_from); }
  if (date_to) { conds.push(`substr(created_at, 1, 10) <= ?`); args.push(date_to); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM audit_logs ${where} ORDER BY id ASC`).all(...args);
  logAudit(req.user.id, 'audit_backup_created', 'audit_log', null, `إنشاء نسخة احتياطية مستقلة لسجل العمليات (${rows.length} سجل) بواسطة ${req.user.full_name}`);
  res.json({ type: 'villa_audit_logs_backup', exported_at: new Date().toISOString(), range: { date_from, date_to }, count: rows.length, rows });
});

router.post('/restore', requireAuth, requireAuditPerm('audit_restore'), (req, res) => {
  const { rows = [] } = req.body || {};
  if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ error: 'ملف النسخة الاحتياطية لا يحتوي على سجلات صالحة' });
  const ins = db.prepare(`
    INSERT OR IGNORE INTO audit_logs (user_id, user_name, user_type, section, action, entity_type, entity_id, entity_code, entity_name, old_value, new_value, details, created_at, log_uid)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let restored = 0;
  for (const r of rows) {
    const uid = r.log_uid || `restored_${crypto.createHash('sha1').update(`${r.created_at}|${r.action}|${r.entity_id}|${r.details}`).digest('hex')}`;
    const info = ins.run(
      r.user_id || null, r.user_name || '', r.user_type || 'internal', r.section || '',
      r.action || 'restored_event', r.entity_type || 'audit_log', r.entity_id || null,
      r.entity_code || '', r.entity_name || '', r.old_value || '', r.new_value || '',
      r.details || '', r.created_at || new Date().toISOString(), uid
    );
    restored += info.changes;
  }
  logAudit(req.user.id, 'audit_backup_restored', 'audit_log', null, `استعادة ${restored} سجل عمليات (تخطي ${rows.length - restored} مكرر) بواسطة ${req.user.full_name}`);
  res.json({ restored_count: restored, skipped_duplicates: rows.length - restored, message: `تمت استعادة ${restored} سجل دون تكرار` });
});

export default router;
