import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, requireAdmin, requireManagerOrAdmin } from '../middleware/auth.js';
import { getSetting } from '../utils/propertyHelpers.js';

const router = express.Router();

router.get('/dashboard', requireAuth, (req, res) => {
  const staleDays = parseInt(getSetting('stale_alert_days', '30'), 10) || 30;

  const summary = {
    active_properties: db.prepare(`SELECT COUNT(*) AS cnt FROM properties WHERE is_draft = 0`).get().cnt,
    draft_properties: db.prepare(`SELECT COUNT(*) AS cnt FROM properties WHERE is_draft = 1`).get().cnt,
    available_properties: db.prepare(`SELECT COUNT(*) AS cnt FROM properties WHERE is_draft = 0 AND followup_status = 'available'`).get().cnt,
    clients_count: db.prepare(`SELECT COUNT(*) AS cnt FROM clients`).get().cnt,
    active_requests: db.prepare(`SELECT COUNT(*) AS cnt FROM client_requests WHERE status = 'active'`).get().cnt,
    deals_count: db.prepare(`SELECT COUNT(*) AS cnt FROM deals`).get().cnt,
    total_commissions: db.prepare(`SELECT COALESCE(SUM(total_commission), 0) AS s FROM deals`).get().s,
    collected_commissions: db.prepare(`SELECT COALESCE(SUM(total_commission), 0) AS s FROM deals WHERE commission_status = 'collected'`).get().s,
    pending_commissions: db.prepare(`SELECT COALESCE(SUM(total_commission), 0) AS s FROM deals WHERE commission_status != 'collected'`).get().s,
  };

  const staleProperties = db.prepare(`
    SELECT p.id, p.property_code, p.property_type, p.governorate, p.area, p.last_followup_at, p.followup_status,
      u.full_name AS created_by_name,
      CAST(julianday('now') - julianday(p.last_followup_at) AS INTEGER) AS days_since_followup
    FROM properties p
    LEFT JOIN users u ON u.id = p.created_by
    WHERE p.is_draft = 0
      AND p.followup_status IN ('available', 'negotiating', 'reserved')
      AND julianday('now') - julianday(p.last_followup_at) >= ?
    ORDER BY days_since_followup DESC
  `).all(staleDays);

  const upcomingAppointments = db.prepare(`
    SELECT a.*, p.property_code, c.full_name AS client_name, u.full_name AS employee_name
    FROM appointments a
    LEFT JOIN properties p ON p.id = a.property_id
    LEFT JOIN clients c ON c.id = a.client_id
    LEFT JOIN users u ON u.id = a.employee_id
    WHERE a.status = 'pending'
    ORDER BY a.scheduled_at ASC
    LIMIT 15
  `).all();

  res.json({
    summary,
    stale_days_threshold: staleDays,
    stale_properties: staleProperties,
    upcoming_appointments: upcomingAppointments,
  });
});

router.get('/analytics', requireAuth, (req, res) => {
  const byStatus = db.prepare(`
    SELECT followup_status, COUNT(*) AS count
    FROM properties WHERE is_draft = 0
    GROUP BY followup_status
  `).all();

  const byGovernorate = db.prepare(`
    SELECT governorate,
      COUNT(*) AS total,
      SUM(CASE WHEN followup_status = 'available' THEN 1 ELSE 0 END) AS available,
      SUM(CASE WHEN followup_status = 'reserved' THEN 1 ELSE 0 END) AS reserved,
      SUM(CASE WHEN followup_status IN ('sold', 'rented') THEN 1 ELSE 0 END) AS closed
    FROM properties WHERE is_draft = 0
    GROUP BY governorate
    ORDER BY total DESC
  `).all();

  const byPropertyType = db.prepare(`
    SELECT property_type,
      COUNT(*) AS total,
      SUM(CASE WHEN followup_status = 'available' THEN 1 ELSE 0 END) AS available,
      SUM(CASE WHEN followup_status IN ('sold', 'rented') THEN 1 ELSE 0 END) AS closed
    FROM properties WHERE is_draft = 0
    GROUP BY property_type
    ORDER BY total DESC
  `).all();

  const commissionsSummary = db.prepare(`
    SELECT
      COALESCE(SUM(total_commission), 0) AS total_commission,
      COALESCE(SUM(CASE WHEN commission_status = 'collected' THEN total_commission ELSE 0 END), 0) AS collected,
      COALESCE(SUM(CASE WHEN commission_status != 'collected' THEN total_commission ELSE 0 END), 0) AS pending,
      COALESCE(SUM(office_share), 0) AS office_share,
      COALESCE(SUM(employee_share), 0) AS employee_share,
      COALESCE(SUM(cooperating_office_share), 0) AS cooperating_office_share
    FROM deals
  `).get();

  const employeePerformance = db.prepare(`
    SELECT u.id, u.full_name, u.role,
      (SELECT COUNT(*) FROM properties p WHERE p.created_by = u.id AND p.is_draft = 0) AS properties_added,
      (SELECT COUNT(*) FROM client_communications cc WHERE cc.user_id = u.id) AS followups_count,
      (SELECT COUNT(*) FROM deals d WHERE d.employee_id = u.id) AS deals_count,
      (SELECT COALESCE(SUM(d.employee_share), 0) FROM deals d WHERE d.employee_id = u.id) AS total_employee_commission
    FROM users u
    WHERE u.is_active = 1
    ORDER BY deals_count DESC, properties_added DESC
  `).all();

  res.json({
    by_status: byStatus,
    by_governorate: byGovernorate,
    by_property_type: byPropertyType,
    commissions: commissionsSummary,
    employee_performance: employeePerformance,
  });
});

// Appointments
router.get('/appointments', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT a.*, p.property_code, p.area, c.full_name AS client_name, u.full_name AS employee_name
    FROM appointments a
    LEFT JOIN properties p ON p.id = a.property_id
    LEFT JOIN clients c ON c.id = a.client_id
    LEFT JOIN users u ON u.id = a.employee_id
    ORDER BY a.scheduled_at ASC
  `).all();
  res.json(rows);
});

router.post('/appointments', requireAuth, (req, res) => {
  const { property_id, client_id, title, appointment_type = 'viewing', scheduled_at, notes = '' } = req.body || {};
  if (!title || !scheduled_at) {
    return res.status(400).json({ error: 'عنوان الموعد والتاريخ مطلوبان' });
  }
  const info = db.prepare(`
    INSERT INTO appointments (property_id, client_id, employee_id, title, appointment_type, scheduled_at, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(
    property_id ? Number(property_id) : null,
    client_id ? Number(client_id) : null,
    req.user.id,
    title.trim(),
    appointment_type,
    scheduled_at,
    notes
  );
  res.status(201).json({ id: info.lastInsertRowid, message: 'تم جدولة الموعد بنجاح' });
});

router.patch('/appointments/:id', requireAuth, (req, res) => {
  const { status } = req.body || {};
  if (!['pending', 'completed', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'حالة الموعد غير صالحة' });
  }
  db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  res.json({ message: 'تم تحديث حالة الموعد' });
});

router.patch('/appointments/:id/approve', requireAuth, requireManagerOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`
    UPDATE appointments SET approval_status = 'approved', approved_until = datetime('now', '+24 hours') WHERE id = ?
  `).run(id);
  res.json({ message: 'تمت الموافقة على المعاينة ومنح المسوق صلاحية الموقع الدقيق لمدة 24 ساعة' });
});

// System Settings (Admin editable, separated from hardcoded rules)
router.get('/settings', requireAuth, (req, res) => {
  const settings = db.prepare('SELECT * FROM system_settings ORDER BY category, key').all();
  const sequences = db.prepare('SELECT * FROM property_sequences ORDER BY prefix').all();
  res.json({ settings, sequences });
});

router.put('/settings', requireAuth, requireAdmin, (req, res) => {
  const { settings } = req.body || {};
  if (!Array.isArray(settings)) {
    return res.status(400).json({ error: 'صيغة الإعدادات غير صالحة' });
  }
  const update = db.prepare(`UPDATE system_settings SET value = ?, updated_at = datetime('now') WHERE key = ?`);
  for (const item of settings) {
    if (item.key && item.value !== undefined) {
      update.run(String(item.value), item.key);
    }
  }
  res.json({ message: 'تم حفظ إعدادات النظام بنجاح' });
});

router.get('/audit-logs', requireAuth, requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT al.*, u.full_name AS user_name
    FROM audit_logs al
    LEFT JOIN users u ON u.id = al.user_id
    ORDER BY al.id DESC
    LIMIT 50
  `).all();
  res.json(rows);
});

router.post('/audit-logs', requireAuth, (req, res) => {
  const { action, entity_type = 'property', entity_id = null, details = '' } = req.body || {};
  if (!action) return res.status(400).json({ error: 'نوع الحدث مطلوب' });
  db.prepare(`
    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.user.id, action, entity_type, entity_id ? Number(entity_id) : null, details);
  res.status(201).json({ ok: true });
});

// Admin-editable Locations & PropertyTypes
router.get('/locations', requireAuth, (_, res) => {
  res.json(db.prepare('SELECT * FROM locations WHERE is_active = 1 ORDER BY governorate, area').all());
});

router.post('/locations', requireAuth, requireAdmin, (req, res) => {
  const { governorate, area, area_code } = req.body || {};
  if (!governorate || !area || !area_code) return res.status(400).json({ error: 'المحافظة والمنطقة والرمز المختصر مطلوبة' });
  const info = db.prepare('INSERT INTO locations (governorate, area, area_code) VALUES (?, ?, ?)').run(governorate.trim(), area.trim(), area_code.trim().toUpperCase());
  res.status(201).json({ id: info.lastInsertRowid, message: 'تمت إضافة المنطقة بنجاح' });
});

router.delete('/locations/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM locations WHERE id = ?').run(Number(req.params.id));
  res.json({ message: 'تم حذف المنطقة' });
});

router.get('/property-types', requireAuth, (_, res) => {
  res.json(db.prepare('SELECT * FROM property_types WHERE is_active = 1 ORDER BY id').all());
});

router.post('/property-types', requireAuth, requireAdmin, (req, res) => {
  const { name, code, short_code } = req.body || {};
  if (!name || !code || !short_code) return res.status(400).json({ error: 'اسم النوع والرمز والرمز المختصر مطلوبة' });
  const info = db.prepare('INSERT INTO property_types (name, code, short_code) VALUES (?, ?, ?)').run(name.trim(), code.trim().toUpperCase(), short_code.trim().toUpperCase());
  res.status(201).json({ id: info.lastInsertRowid, message: 'تمت إضافة نوع العقار بنجاح' });
});

router.delete('/property-types/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM property_types WHERE id = ?').run(Number(req.params.id));
  res.json({ message: 'تم حذف نوع العقار' });
});

export default router;
