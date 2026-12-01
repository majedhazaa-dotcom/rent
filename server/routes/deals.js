import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, requireAdmin, requireManagerOrAdmin, normalizeJobRole, logAudit } from '../middleware/auth.js';
import { validateDealPayload } from '../utils/validation.js';
import { getSetting } from '../utils/propertyHelpers.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const jobRole = normalizeJobRole(req.user);
  if (jobRole === 'coordinator') {
    return res.status(403).json({ error: 'لا تملك صلاحية الاطلاع على الصفقات والعمولات' });
  }
  const canSeeAll = jobRole === 'super_admin' || jobRole === 'sales_manager';
  const rows = db.prepare(`
    SELECT d.*,
      p.property_code, p.governorate, p.area, p.property_type,
      c.full_name AS client_name,
      co.office_name AS cooperating_office_name,
      u.full_name AS employee_name
    FROM deals d
    JOIN properties p ON p.id = d.property_id
    JOIN clients c ON c.id = d.client_id
    LEFT JOIN cooperating_offices co ON co.id = d.cooperating_office_id
    JOIN users u ON u.id = d.employee_id
    ${canSeeAll ? '' : 'WHERE d.employee_id = ?'}
    ORDER BY d.deal_date DESC, d.id DESC
  `).all(...(canSeeAll ? [] : [req.user.id]));

  if (!canSeeAll) {
    return res.json(rows.map((r) => ({
      ...r,
      total_commission: null,
      office_share: null,
      cooperating_office_share: null,
    })));
  }

  res.json(rows);
});

router.post('/', requireAuth, (req, res) => {
  const body = req.body || {};
  const errors = validateDealPayload(body);
  if (errors.length > 0) return res.status(400).json({ error: errors[0], errors });

  const dealValue = Number(body.deal_value);
  const commissionRate = body.commission_rate !== undefined
    ? Number(body.commission_rate)
    : parseFloat(getSetting('default_commission_rate', '1.0'));

  const totalCommission = Number(((dealValue * commissionRate) / 100).toFixed(3));

  // Cooperating office split
  const coopSplitPercent = body.cooperating_office_id
    ? Number(body.cooperating_office_split_percent ?? 50)
    : 0;
  const coopShare = Number(((totalCommission * coopSplitPercent) / 100).toFixed(3));
  const netForVilla = Number((totalCommission - coopShare).toFixed(3));

  const defaultOfficeSharePct = parseFloat(getSetting('default_office_share_percent', '50'));
  const officeSharePct = body.office_share_percent !== undefined ? Number(body.office_share_percent) : defaultOfficeSharePct;
  const officeShare = Number(((netForVilla * officeSharePct) / 100).toFixed(3));
  const employeeShare = Number((netForVilla - officeShare).toFixed(3));

  const count = db.prepare('SELECT COUNT(*) AS cnt FROM deals').get().cnt + 1;
  const dealNumber = `DEAL-${new Date().getFullYear()}-${String(count).padStart(3, '0')}`;

  const info = db.prepare(`
    INSERT INTO deals (
      deal_number, property_id, client_id, cooperating_office_id, employee_id,
      deal_type, deal_value, commission_rate, total_commission,
      office_share, employee_share, cooperating_office_share,
      commission_status, deal_date, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    dealNumber,
    Number(body.property_id),
    Number(body.client_id),
    body.cooperating_office_id ? Number(body.cooperating_office_id) : null,
    body.employee_id ? Number(body.employee_id) : req.user.id,
    body.deal_type || 'sale',
    dealValue,
    commissionRate,
    totalCommission,
    officeShare,
    employeeShare,
    coopShare,
    body.commission_status || 'pending',
    body.deal_date || new Date().toISOString().slice(0, 10),
    body.notes || ''
  );

  // Record relational deal_splits
  const insertSplit = db.prepare(`
    INSERT INTO deal_splits (deal_id, recipient_type, recipient_name, share_percent, share_amount)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertSplit.run(info.lastInsertRowid, 'office', 'مكتب فيلا', officeSharePct, officeShare);
  insertSplit.run(info.lastInsertRowid, 'employee', req.user.full_name, 100 - officeSharePct, employeeShare);
  if (body.cooperating_office_id && coopShare > 0) {
    insertSplit.run(info.lastInsertRowid, 'co_broker', 'مكتب متعاون', coopSplitPercent, coopShare);
  }
  logAudit(req.user.id, 'create_deal', 'deal', info.lastInsertRowid, `تسجيل صفقة ${dealNumber}`);

  // Optionally update property status to sold or rented
  if (body.mark_property_closed) {
    const nextStatus = body.deal_type === 'rent' ? 'rented' : 'sold';
    db.prepare(`UPDATE properties SET followup_status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStatus, Number(body.property_id));
  }

  res.status(201).json({
    id: info.lastInsertRowid,
    deal_number: dealNumber,
    total_commission: totalCommission,
    office_share: officeShare,
    employee_share: employeeShare,
    cooperating_office_share: coopShare,
    message: `تم تسجيل الصفقة ${dealNumber} وحساب العمولات تلقائياً`,
  });
});

router.patch('/:id/status', requireAuth, requireAdmin, (req, res) => {
  const { commission_status } = req.body || {};
  if (!['pending', 'collected', 'partial'].includes(commission_status)) {
    return res.status(400).json({ error: 'حالة تحصيل العمولة غير صالحة' });
  }
  db.prepare('UPDATE deals SET commission_status = ? WHERE id = ?').run(commission_status, Number(req.params.id));
  logAudit(req.user.id, 'update_deal_commission_status', 'deal', Number(req.params.id), commission_status);
  res.json({ message: 'تم تحديث حالة العمولة' });
});

router.patch('/:id/approve', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { approval_status = 'approved' } = req.body || {};
  if (!['approved', 'rejected', 'pending_approval'].includes(approval_status)) {
    return res.status(400).json({ error: 'حالة الاعتماد غير صالحة' });
  }
  db.prepare(`
    UPDATE deals SET approval_status = ?, approved_by = ?, approved_at = datetime('now') WHERE id = ?
  `).run(approval_status, req.user.id, id);
  logAudit(req.user.id, 'approve_deal', 'deal', id, approval_status);
  res.json({ message: approval_status === 'approved' ? 'تم اعتماد الصفقة من المدير العام' : 'تم تحديث حالة اعتماد الصفقة' });
});

router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM deals WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الصفقة غير موجودة' });

  const body = req.body || {};
  const errors = validateDealPayload(body);
  if (errors.length > 0) return res.status(400).json({ error: errors[0], errors });

  const dealValue = Number(body.deal_value);
  const commissionRate = body.commission_rate !== undefined ? Number(body.commission_rate) : existing.commission_rate;
  const totalCommission = Number(((dealValue * commissionRate) / 100).toFixed(3));
  const coopSplitPercent = body.cooperating_office_id ? Number(body.cooperating_office_split_percent ?? 50) : 0;
  const coopShare = Number(((totalCommission * coopSplitPercent) / 100).toFixed(3));
  const netForVilla = Number((totalCommission - coopShare).toFixed(3));
  const defaultOfficeSharePct = parseFloat(getSetting('default_office_share_percent', '50'));
  const officeShare = Number(((netForVilla * defaultOfficeSharePct) / 100).toFixed(3));
  const employeeShare = Number((netForVilla - officeShare).toFixed(3));

  db.prepare(`
    UPDATE deals SET
      property_id = ?, client_id = ?, cooperating_office_id = ?, deal_type = ?,
      deal_value = ?, commission_rate = ?, total_commission = ?,
      office_share = ?, employee_share = ?, cooperating_office_share = ?,
      notes = ?
    WHERE id = ?
  `).run(
    Number(body.property_id),
    Number(body.client_id),
    body.cooperating_office_id ? Number(body.cooperating_office_id) : null,
    body.deal_type || existing.deal_type,
    dealValue,
    commissionRate,
    totalCommission,
    officeShare,
    employeeShare,
    coopShare,
    body.notes !== undefined ? body.notes : existing.notes,
    id
  );

  res.json({ message: 'تم تحديث بيانات الصفقة وحساب العمولات' });
});

router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM deals WHERE id = ?').run(id);
  res.json({ message: 'تم حذف الصفقة بنجاح' });
});

export default router;
