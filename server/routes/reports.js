import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, requireAdmin, requireManagerOrAdmin, normalizeJobRole } from '../middleware/auth.js';
import { getSetting } from '../utils/propertyHelpers.js';
import { findMatchesForRequest, computePropertyPulse } from '../utils/matchingEngine.js';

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

// Daily Morning Brief (Smart Task Reminders)
router.get('/morning-brief', requireAuth, (req, res) => {
  const jobRole = normalizeJobRole(req.user);
  const isManager = jobRole === 'super_admin' || jobRole === 'sales_manager';

  // 1. Clients who opened interactive link in last 48h without responding
  const pendingOpenedOffers = db.prepare(`
    SELECT so.id, so.token, so.opened_at, c.full_name AS client_name, c.phone AS client_phone,
      (SELECT COUNT(*) FROM shared_offer_items soi WHERE soi.offer_id = so.id AND soi.response_status = 'pending') AS pending_items
    FROM shared_offers so
    JOIN clients c ON c.id = so.client_id
    WHERE so.status = 'opened'
      AND COALESCE(c.is_deleted, 0) = 0
      AND (so.opened_at IS NULL OR julianday('now') - julianday(so.opened_at) <= 2)
      ${isManager ? '' : 'AND so.employee_id = ?'}
    ORDER BY so.opened_at DESC
    LIMIT 10
  `).all(...(isManager ? [] : [req.user.id])).filter((o) => o.pending_items > 0);

  // 2. Today's appointments
  const todayAppointments = db.prepare(`
    SELECT a.id, a.title, a.appointment_type, a.scheduled_at, a.status,
      p.id AS property_id, p.property_code, p.area, p.map_url,
      c.full_name AS client_name, u.full_name AS employee_name
    FROM appointments a
    LEFT JOIN properties p ON p.id = a.property_id
    LEFT JOIN clients c ON c.id = a.client_id
    LEFT JOIN users u ON u.id = a.employee_id
    WHERE a.status = 'pending'
      AND date(a.scheduled_at) = date('now')
      ${isManager ? '' : 'AND a.employee_id = ?'}
    ORDER BY a.scheduled_at ASC
  `).all(...(isManager ? [] : [req.user.id]));

  // 3. New matches today (properties added in last 48h matching active requests)
  const activeRequests = db.prepare(`
    SELECT cr.*, c.full_name AS client_name, c.phone AS client_phone
    FROM client_requests cr
    JOIN clients c ON c.id = cr.client_id
    WHERE cr.status = 'active' AND COALESCE(cr.is_deleted, 0) = 0 AND COALESCE(c.is_deleted, 0) = 0
      ${isManager ? '' : 'AND cr.created_by = ?'}
  `).all(...(isManager ? [] : [req.user.id]));

  const newMatchesToday = [];
  for (const reqRow of activeRequests) {
    const matches = findMatchesForRequest(reqRow).filter((m) => {
      const createdMs = m.created_at ? new Date(String(m.created_at).replace(' ', 'T') + 'Z').getTime() : 0;
      return (Date.now() - createdMs) / 86400000 <= 2;
    });
    if (matches.length > 0) {
      newMatchesToday.push({
        request_id: reqRow.id,
        client_name: reqRow.client_name,
        client_phone: reqRow.client_phone,
        matches: matches.slice(0, 3).map((m) => ({
          id: m.id,
          property_code: m.property_code,
          area: m.area,
          asking_price: m.asking_price,
        })),
      });
    }
  }

  // 4. Stagnant properties (Red Zone > 30 days)
  const candidateProps = db.prepare(`
    SELECT p.id, p.property_code, p.property_type, p.governorate, p.area, p.asking_price, p.created_at
    FROM properties p
    WHERE p.is_draft = 0 AND COALESCE(p.is_deleted, 0) = 0
      AND p.followup_status IN ('available', 'negotiating')
      ${isManager ? '' : 'AND p.created_by = ?'}
    ORDER BY p.created_at ASC
  `).all(...(isManager ? [] : [req.user.id]));

  const stagnantProperties = candidateProps
    .map((p) => ({ ...p, pulse: computePropertyPulse(p) }))
    .filter((p) => p.pulse.status === 'stagnant')
    .slice(0, 10);

  res.json({
    pending_opened_offers: pendingOpenedOffers,
    today_appointments: todayAppointments,
    new_matches_today: newMatchesToday,
    stagnant_properties: stagnantProperties,
    generated_at: new Date().toISOString(),
  });
});

function resolvePeriodBounds(period = 'all', from = '', to = '') {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  if (period === 'today') {
    const t = fmt(now);
    return { start: `${t} 00:00:00`, end: `${t} 23:59:59`, startDate: t, endDate: t };
  }
  if (period === 'week') {
    const start = new Date(now);
    start.setDate(now.getDate() - 7);
    return { start: `${fmt(start)} 00:00:00`, end: `${fmt(now)} 23:59:59`, startDate: fmt(start), endDate: fmt(now) };
  }
  if (period === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: `${fmt(start)} 00:00:00`, end: `${fmt(now)} 23:59:59`, startDate: fmt(start), endDate: fmt(now) };
  }
  if (period === 'custom' && (from || to)) {
    const s = from || '2000-01-01';
    const e = to || fmt(now);
    return { start: `${s} 00:00:00`, end: `${e} 23:59:59`, startDate: s, endDate: e };
  }
  return { start: null, end: null, startDate: null, endDate: null };
}

router.get('/analytics', requireAuth, (req, res) => {
  const { period = 'all', from = '', to = '' } = req.query;
  const bounds = resolvePeriodBounds(String(period), String(from), String(to));
  const dateFilter = (col) => (bounds.start && bounds.end ? `AND ${col} BETWEEN ? AND ?` : '');
  const dateParams = bounds.start && bounds.end ? [bounds.start, bounds.end] : [];
  const dealDateFilter = bounds.startDate && bounds.endDate ? `AND deal_date BETWEEN ? AND ?` : '';
  const dealDateParams = bounds.startDate && bounds.endDate ? [bounds.startDate, bounds.endDate] : [];

  const byStatus = db.prepare(`
    SELECT followup_status, COUNT(*) AS count
    FROM properties WHERE is_draft = 0 AND COALESCE(is_deleted, 0) = 0 ${dateFilter('created_at')}
    GROUP BY followup_status
  `).all(...dateParams);

  const byGovernorate = db.prepare(`
    SELECT governorate,
      COUNT(*) AS total,
      SUM(CASE WHEN followup_status = 'available' THEN 1 ELSE 0 END) AS available,
      SUM(CASE WHEN followup_status = 'reserved' THEN 1 ELSE 0 END) AS reserved,
      SUM(CASE WHEN followup_status IN ('sold', 'rented') THEN 1 ELSE 0 END) AS closed
    FROM properties WHERE is_draft = 0 AND COALESCE(is_deleted, 0) = 0 ${dateFilter('created_at')}
    GROUP BY governorate
    ORDER BY total DESC
  `).all(...dateParams);

  const byPropertyType = db.prepare(`
    SELECT property_type,
      COUNT(*) AS total,
      SUM(CASE WHEN followup_status = 'available' THEN 1 ELSE 0 END) AS available,
      SUM(CASE WHEN followup_status IN ('sold', 'rented') THEN 1 ELSE 0 END) AS closed
    FROM properties WHERE is_draft = 0 AND COALESCE(is_deleted, 0) = 0 ${dateFilter('created_at')}
    GROUP BY property_type
    ORDER BY total DESC
  `).all(...dateParams);

  const commissionsSummary = db.prepare(`
    SELECT
      COALESCE(SUM(total_commission), 0) AS total_commission,
      COALESCE(SUM(CASE WHEN commission_status = 'collected' THEN total_commission ELSE 0 END), 0) AS collected,
      COALESCE(SUM(CASE WHEN commission_status != 'collected' THEN total_commission ELSE 0 END), 0) AS pending,
      COALESCE(SUM(office_share), 0) AS office_share,
      COALESCE(SUM(employee_share), 0) AS employee_share,
      COALESCE(SUM(cooperating_office_share), 0) AS cooperating_office_share
    FROM deals
    WHERE 1=1 ${dealDateFilter}
  `).get(...dealDateParams);

  const employeePerformance = db.prepare(`
    SELECT u.id, u.full_name, u.role, u.job_role,
      (SELECT COUNT(*) FROM properties p WHERE p.created_by = u.id AND p.is_draft = 0 AND COALESCE(p.is_deleted, 0) = 0 ${dateFilter('p.created_at')}) AS properties_added,
      (SELECT COUNT(*) FROM properties p WHERE p.created_by = u.id AND p.is_draft = 0 AND COALESCE(p.is_deleted, 0) = 0 AND p.source_type = 'direct_owner' ${dateFilter('p.created_at')}) AS direct_properties,
      (SELECT COUNT(*) FROM properties p WHERE p.created_by = u.id AND p.is_draft = 0 AND COALESCE(p.is_deleted, 0) = 0 AND p.source_type = 'cooperating_office' ${dateFilter('p.created_at')}) AS indirect_properties,
      (SELECT COUNT(*) FROM client_requests cr WHERE cr.created_by = u.id AND COALESCE(cr.is_deleted, 0) = 0 ${dateFilter('cr.created_at')}) AS requests_count,
      (SELECT COUNT(*) FROM shared_offers so WHERE so.employee_id = u.id ${dateFilter('so.created_at')}) AS shared_offers_count,
      (SELECT COUNT(*) FROM client_communications cc WHERE cc.user_id = u.id ${dateFilter('cc.created_at')}) AS followups_count,
      (SELECT COUNT(*) FROM deals d WHERE d.employee_id = u.id ${dealDateFilter}) AS deals_count,
      (SELECT COALESCE(SUM(d.employee_share), 0) FROM deals d WHERE d.employee_id = u.id ${dealDateFilter}) AS total_employee_commission
    FROM users u
    WHERE u.is_active = 1
    ORDER BY deals_count DESC, properties_added DESC
  `).all(
    ...dateParams,
    ...dateParams,
    ...dateParams,
    ...dateParams,
    ...dateParams,
    ...dateParams,
    ...dealDateParams,
    ...dealDateParams
  );

  // Market Demand: Top Demanded Areas & Types from client_requests
  const requestsRows = db.prepare(`
    SELECT property_type, preferred_areas FROM client_requests
    WHERE COALESCE(is_deleted, 0) = 0 ${dateFilter('created_at')}
  `).all(...dateParams);

  const areaCounts = {};
  const typeCounts = {};
  for (const r of requestsRows) {
    typeCounts[r.property_type] = (typeCounts[r.property_type] || 0) + 1;
    try {
      const areas = JSON.parse(r.preferred_areas || '[]');
      for (const a of areas) {
        if (a) areaCounts[a] = (areaCounts[a] || 0) + 1;
      }
    } catch {
      // ignore invalid JSON
    }
  }
  const top_demanded_areas = Object.entries(areaCounts)
    .map(([area, count]) => ({ area, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const top_demanded_types = Object.entries(typeCounts)
    .map(([property_type, count]) => ({ property_type, count }))
    .sort((a, b) => b.count - a.count);

  // Rejection Insights & Conversion Funnel
  const offerItemsRows = db.prepare(`
    SELECT soi.response_status, soi.rejection_reasons
    FROM shared_offer_items soi
    JOIN shared_offers so ON so.id = soi.offer_id
    WHERE 1=1 ${dateFilter('so.created_at')}
  `).all(...dateParams);

  const rejectionCounts = {};
  let totalSharedItems = offerItemsRows.length;
  let interestedItems = 0;
  let rejectedItems = 0;
  for (const item of offerItemsRows) {
    if (item.response_status === 'interested') interestedItems++;
    if (item.response_status === 'not_interested') {
      rejectedItems++;
      try {
        const reasons = JSON.parse(item.rejection_reasons || '[]');
        for (const r of reasons) {
          if (r) rejectionCounts[r] = (rejectionCounts[r] || 0) + 1;
        }
      } catch {
        // ignore
      }
    }
  }
  const top_rejection_reasons = Object.entries(rejectionCounts)
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);

  const totalDealsPeriod = db.prepare(`SELECT COUNT(*) AS cnt FROM deals WHERE 1=1 ${dealDateFilter}`).get(...dealDateParams).cnt;
  const conversion_funnel = {
    total_shared_items: totalSharedItems,
    interested_items: interestedItems,
    rejected_items: rejectedItems,
    interested_rate: totalSharedItems > 0 ? Number(((interestedItems / totalSharedItems) * 100).toFixed(1)) : 0,
    closed_deals: totalDealsPeriod,
    deal_conversion_rate: totalSharedItems > 0 ? Number(((totalDealsPeriod / totalSharedItems) * 100).toFixed(1)) : 0,
  };

  res.json({
    period,
    by_status: byStatus,
    by_governorate: byGovernorate,
    by_property_type: byPropertyType,
    commissions: commissionsSummary,
    employee_performance: employeePerformance,
    top_demanded_areas,
    top_demanded_types,
    top_rejection_reasons,
    conversion_funnel,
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

router.get('/audit-logs', requireAuth, requireManagerOrAdmin, (req, res) => {
  const { user_id = '', action = '', from = '', to = '', search = '' } = req.query;
  const conditions = ['1=1'];
  const params = [];

  if (user_id) {
    conditions.push('al.user_id = ?');
    params.push(Number(user_id));
  }
  if (action) {
    conditions.push('al.action = ?');
    params.push(String(action));
  }
  if (from) {
    conditions.push('al.created_at >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    conditions.push('al.created_at <= ?');
    params.push(`${to} 23:59:59`);
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push('(al.details LIKE ? OR al.old_value LIKE ? OR al.new_value LIKE ? OR u.full_name LIKE ?)');
    params.push(q, q, q, q);
  }

  const rows = db.prepare(`
    SELECT al.*, u.full_name AS user_name
    FROM audit_logs al
    LEFT JOIN users u ON u.id = al.user_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY al.id DESC
    LIMIT 150
  `).all(...params);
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

router.get('/property-types', requireAuth, (req, res) => {
  const includeInactive = req.query.include_inactive === '1';
  const rows = db.prepare(`
    SELECT * FROM property_types
    ${includeInactive ? '' : 'WHERE is_active = 1'}
    ORDER BY sort_order ASC, id ASC
  `).all();
  res.json(rows.map((r) => ({
    ...r,
    custom_fields_config: (() => { try { return JSON.parse(r.custom_fields_config || '[]'); } catch { return []; } })(),
  })));
});

router.post('/property-types', requireAuth, requireAdmin, (req, res) => {
  const {
    name, code, short_code, value_key, icon_name = 'Building2',
    sort_order = 50, show_group3 = 1, show_group4 = 1, enable_revenue = 0,
    custom_fields_config = [],
  } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'اسم نوع العقار مطلوب' });
  }
  const cleanCode = String(code || `C${Date.now().toString().slice(-4)}`).trim().toUpperCase().slice(0, 6);
  const cleanShort = String(short_code || cleanCode).trim().toUpperCase().slice(0, 6);
  const cleanKey = String(value_key || `custom_${cleanCode.toLowerCase()}_${Date.now().toString().slice(-4)}`).trim();
  const existing = db.prepare('SELECT id FROM property_types WHERE code = ? OR name = ?').get(cleanCode, String(name).trim());
  if (existing) {
    return res.status(400).json({ error: 'اسم أو رمز نوع العقار مستخدم مسبقاً' });
  }
  const info = db.prepare(`
    INSERT INTO property_types (
      name, code, short_code, value_key, icon_name, sort_order,
      is_active, is_system, show_group3, show_group4, enable_revenue, custom_fields_config
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)
  `).run(
    String(name).trim(),
    cleanCode,
    cleanShort,
    cleanKey,
    String(icon_name || 'Building2'),
    Number(sort_order) || 50,
    show_group3 ? 1 : 0,
    show_group4 ? 1 : 0,
    enable_revenue ? 1 : 0,
    JSON.stringify(Array.isArray(custom_fields_config) ? custom_fields_config : [])
  );
  const created = db.prepare('SELECT * FROM property_types WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({
    ...created,
    custom_fields_config: (() => { try { return JSON.parse(created.custom_fields_config || '[]'); } catch { return []; } })(),
    message: 'تمت إضافة نوع العقار بنجاح',
  });
});

router.put('/property-types/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM property_types WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'نوع العقار غير موجود' });
  const {
    name, icon_name, sort_order, is_active, show_group3, show_group4, enable_revenue, custom_fields_config,
  } = req.body || {};
  db.prepare(`
    UPDATE property_types
    SET name = COALESCE(?, name),
        icon_name = COALESCE(?, icon_name),
        sort_order = COALESCE(?, sort_order),
        is_active = COALESCE(?, is_active),
        show_group3 = COALESCE(?, show_group3),
        show_group4 = COALESCE(?, show_group4),
        enable_revenue = COALESCE(?, enable_revenue),
        custom_fields_config = COALESCE(?, custom_fields_config)
    WHERE id = ?
  `).run(
    name !== undefined ? String(name).trim() : null,
    icon_name !== undefined ? String(icon_name) : null,
    sort_order !== undefined ? Number(sort_order) : null,
    is_active !== undefined ? (is_active ? 1 : 0) : null,
    show_group3 !== undefined ? (show_group3 ? 1 : 0) : null,
    show_group4 !== undefined ? (show_group4 ? 1 : 0) : null,
    enable_revenue !== undefined ? (enable_revenue ? 1 : 0) : null,
    custom_fields_config !== undefined ? JSON.stringify(custom_fields_config) : null,
    id
  );
  res.json({ message: 'تم تحديث نوع العقار بنجاح' });
});

router.delete('/property-types/:id', requireAuth, requireAdmin, (req, res) => {
  // Soft-disable to preserve historical property records
  db.prepare('UPDATE property_types SET is_active = 0 WHERE id = ?').run(Number(req.params.id));
  res.json({ message: 'تم تعطيل نوع العقار مع الحفاظ على السجلات السابقة' });
});

// Configurable Site Natures (طبيعة الموقع)
router.get('/site-natures', requireAuth, (req, res) => {
  const includeInactive = req.query.include_inactive === '1';
  const rows = db.prepare(`
    SELECT * FROM site_natures
    ${includeInactive ? '' : 'WHERE is_active = 1'}
    ORDER BY sort_order ASC, id ASC
  `).all();
  res.json(rows);
});

router.post('/site-natures', requireAuth, requireAdmin, (req, res) => {
  const { name, sort_order = 50 } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'اسم طبيعة الموقع مطلوب' });
  const info = db.prepare('INSERT INTO site_natures (name, sort_order, is_active) VALUES (?, ?, 1)').run(String(name).trim(), Number(sort_order) || 50);
  res.status(201).json({ id: info.lastInsertRowid, name: String(name).trim(), sort_order: Number(sort_order) || 50, is_active: 1 });
});

router.put('/site-natures/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { name, sort_order, is_active } = req.body || {};
  db.prepare(`
    UPDATE site_natures
    SET name = COALESCE(?, name),
        sort_order = COALESCE(?, sort_order),
        is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(
    name !== undefined ? String(name).trim() : null,
    sort_order !== undefined ? Number(sort_order) : null,
    is_active !== undefined ? (is_active ? 1 : 0) : null,
    id
  );
  res.json({ message: 'تم التحديث بنجاح' });
});

router.delete('/site-natures/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('UPDATE site_natures SET is_active = 0 WHERE id = ?').run(Number(req.params.id));
  res.json({ message: 'تم تعطيل طبيعة الموقع' });
});

// Our Staff (موظفين فيلا)
router.get('/our-staff', requireAuth, (_, res) => {
  const rows = db.prepare('SELECT id, full_name, job_title, phone, is_active, created_at FROM our_staff WHERE is_active = 1 ORDER BY id ASC').all();
  res.json(rows);
});

router.post('/our-staff', requireAuth, (req, res) => {
  const { full_name, job_title = 'موظف', phone = '' } = req.body || {};
  if (!full_name || String(full_name).trim().length < 2) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الموظف' });
  }
  const cleanPhone = String(phone || '').replace(/\D/g, '').slice(0, 8);
  if (cleanPhone.length !== 8) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام إنجليزية فقط' });
  }
  const cleanTitle = ['مدير', 'مسؤول', 'موظف'].includes(String(job_title).trim()) ? String(job_title).trim() : 'موظف';
  const info = db.prepare(`
    INSERT INTO our_staff (full_name, job_title, phone, is_active, created_by)
    VALUES (?, ?, ?, 1, ?)
  `).run(String(full_name).trim(), cleanTitle, cleanPhone, req.user.id);
  const row = db.prepare('SELECT * FROM our_staff WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(row);
});

router.put('/our-staff/:id', requireAuth, requireManagerOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { full_name, job_title = 'موظف', phone = '' } = req.body || {};
  if (!full_name || String(full_name).trim().length < 2) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الموظف' });
  }
  const cleanPhone = String(phone || '').replace(/\D/g, '').slice(0, 8);
  if (cleanPhone.length !== 8) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام إنجليزية فقط' });
  }
  const cleanTitle = ['مدير', 'مسؤول', 'موظف'].includes(String(job_title).trim()) ? String(job_title).trim() : 'موظف';
  db.prepare('UPDATE our_staff SET full_name = ?, job_title = ?, phone = ? WHERE id = ?').run(String(full_name).trim(), cleanTitle, cleanPhone, id);
  res.json(db.prepare('SELECT * FROM our_staff WHERE id = ?').get(id));
});

router.delete('/our-staff/:id', requireAuth, requireManagerOrAdmin, (req, res) => {
  db.prepare('UPDATE our_staff SET is_active = 0 WHERE id = ?').run(Number(req.params.id));
  res.json({ message: 'تم إلغاء الموظف من الاختيارات الجديدة مع الحفاظ على السجلات السابقة' });
});

// Marketers / Office Agents list for property source selection
router.get('/agents-list', requireAuth, (_, res) => {
  const rows = db.prepare('SELECT id, full_name, job_title, phone FROM our_staff WHERE is_active = 1 ORDER BY full_name ASC, id ASC').all();
  res.json(rows);
});

// External Brokers (الوسطاء الخارجيون)
router.get('/external-brokers', requireAuth, (_, res) => {
  const rows = db.prepare('SELECT * FROM external_brokers WHERE is_active = 1 ORDER BY full_name ASC, id DESC').all();
  res.json(rows);
});

router.post('/external-brokers', requireAuth, (req, res) => {
  const { full_name, phone = '', notes = '' } = req.body || {};
  if (!full_name || String(full_name).trim().length < 2) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المسوق الخارجي' });
  }
  const cleanPhone = String(phone || '').replace(/\D/g, '').slice(0, 8);
  if (cleanPhone && cleanPhone.length !== 8) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام فقط' });
  }
  const info = db.prepare(`
    INSERT INTO external_brokers (full_name, phone, notes, is_active, created_by)
    VALUES (?, ?, ?, 1, ?)
  `).run(String(full_name).trim(), cleanPhone, String(notes || '').trim(), req.user.id);
  const row = db.prepare('SELECT * FROM external_brokers WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(row);
});

router.put('/external-brokers/:id', requireAuth, requireManagerOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { full_name, phone = '', notes = '' } = req.body || {};
  if (!full_name || String(full_name).trim().length < 2) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المسوق' });
  }
  const cleanPhone = String(phone || '').replace(/\D/g, '').slice(0, 8);
  if (cleanPhone.length !== 8) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام إنجليزية فقط' });
  }
  db.prepare('UPDATE external_brokers SET full_name = ?, phone = ?, notes = ? WHERE id = ?').run(
    String(full_name).trim(),
    cleanPhone,
    String(notes || '').trim(),
    id
  );
  res.json(db.prepare('SELECT * FROM external_brokers WHERE id = ?').get(id));
});

router.delete('/external-brokers/:id', requireAuth, requireManagerOrAdmin, (req, res) => {
  db.prepare('UPDATE external_brokers SET is_active = 0 WHERE id = ?').run(Number(req.params.id));
  res.json({ message: 'تم إلغاء الوسيط من الاختيارات الجديدة مع الحفاظ على السجلات السابقة' });
});

export default router;
