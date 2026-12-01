import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, maskPropertyOwner } from '../middleware/auth.js';
import { validateClientPayloadWithDetails, validateClientRequestPayloadWithDetails } from '../utils/validation.js';
import { normalizePhone } from '../../shared/validationRules.js';
import { findMatchesForRequest } from '../utils/matchingEngine.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const { search = '', client_type = '' } = req.query;
  const conditions = ['1=1'];
  const params = [];

  if (client_type) {
    conditions.push('c.client_type = ?');
    params.push(client_type);
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push('(c.full_name LIKE ? OR c.phone LIKE ? OR c.civil_id LIKE ? OR c.address LIKE ?)');
    params.push(q, q, q, q);
  }

  const rows = db.prepare(`
    SELECT c.*,
      u.full_name AS created_by_name,
      (SELECT COUNT(*) FROM properties p WHERE p.owner_client_id = c.id AND p.is_draft = 0) AS properties_count,
      (SELECT COUNT(*) FROM client_requests cr WHERE cr.client_id = c.id) AS requests_count
    FROM clients c
    LEFT JOIN users u ON u.id = c.created_by
    WHERE ${conditions.join(' AND ')}
    ORDER BY c.updated_at DESC, c.id DESC
  `).all(...params);

  res.json(rows);
});

router.get('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  if (!client) return res.status(404).json({ error: 'العميل غير موجود' });

  const communications = db.prepare(`
    SELECT cc.*, u.full_name AS user_name
    FROM client_communications cc
    LEFT JOIN users u ON u.id = cc.user_id
    WHERE cc.client_id = ?
    ORDER BY cc.contact_date DESC, cc.id DESC
  `).all(id);

  const offeredProperties = db.prepare(`
    SELECT id, property_code, operation_type, property_type, governorate, area, asking_price, followup_status, hide_owner_from_staff
    FROM properties
    WHERE owner_client_id = ? AND is_draft = 0
    ORDER BY id DESC
  `).all(id).map((p) => maskPropertyOwner(p, req.user));

  const requests = db.prepare(`
    SELECT * FROM client_requests WHERE client_id = ? ORDER BY id DESC
  `).all(id).map((r) => ({
    ...r,
    preferred_governorates: JSON.parse(r.preferred_governorates || '[]'),
    preferred_areas: JSON.parse(r.preferred_areas || '[]'),
  }));

  res.json({ ...client, communications, offered_properties: offeredProperties, requests });
});

router.post('/', requireAuth, (req, res) => {
  const body = req.body || {};
  const { errors, fieldErrors } = validateClientPayloadWithDetails(body);
  if (errors.length > 0) return res.status(400).json({ error: errors[0], errors, fieldErrors });

  const info = db.prepare(`
    INSERT INTO clients (full_name, civil_id, phone, secondary_phone, address, client_type, budget_min, budget_max, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    body.full_name.trim(),
    body.civil_id || '',
    normalizePhone(body.phone),
    body.secondary_phone ? normalizePhone(body.secondary_phone) : '',
    body.address.trim(),
    body.client_type || 'both',
    body.budget_min ? Number(body.budget_min) : null,
    body.budget_max ? Number(body.budget_max) : null,
    body.notes || '',
    req.user.id
  );

  res.status(201).json({ id: info.lastInsertRowid, message: 'تم إضافة ملف العميل بنجاح' });
});

router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'العميل غير موجود' });

  const body = req.body || {};
  const { errors, fieldErrors } = validateClientPayloadWithDetails(body);
  if (errors.length > 0) return res.status(400).json({ error: errors[0], errors, fieldErrors });

  db.prepare(`
    UPDATE clients SET
      full_name = ?, civil_id = ?, phone = ?, secondary_phone = ?,
      address = ?, client_type = ?, budget_min = ?, budget_max = ?,
      notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    body.full_name.trim(),
    body.civil_id || '',
    normalizePhone(body.phone),
    body.secondary_phone ? normalizePhone(body.secondary_phone) : '',
    body.address.trim(),
    body.client_type || 'both',
    body.budget_min ? Number(body.budget_min) : null,
    body.budget_max ? Number(body.budget_max) : null,
    body.notes || '',
    id
  );

  res.json({ message: 'تم تحديث بيانات العميل' });
});

router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM clients WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'العميل غير موجود' });
  db.prepare('DELETE FROM clients WHERE id = ?').run(id);
  res.json({ message: 'تم حذف ملف العميل بنجاح' });
});

router.post('/:id/communications', requireAuth, (req, res) => {
  const clientId = Number(req.params.id);
  const { contact_date, channel = 'call', summary, next_followup_date } = req.body || {};
  if (!summary || !String(summary).trim()) {
    return res.status(400).json({ error: 'يرجى إدخال ملخص التواصل' });
  }

  db.prepare(`
    INSERT INTO client_communications (client_id, user_id, contact_date, channel, summary, next_followup_date)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    clientId,
    req.user.id,
    contact_date || new Date().toISOString().slice(0, 10),
    channel,
    summary.trim(),
    next_followup_date || null
  );

  res.status(201).json({ message: 'تم تسجيل التواصل بنجاح' });
});

// Client Requests & Smart Matching
router.get('/requests/all', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT cr.*, c.full_name AS client_name, c.phone AS client_phone, u.full_name AS created_by_name
    FROM client_requests cr
    JOIN clients c ON c.id = cr.client_id
    LEFT JOIN users u ON u.id = cr.created_by
    ORDER BY cr.id DESC
  `).all();

  const enriched = rows.map((r) => {
    const matches = findMatchesForRequest(r).map((m) => maskPropertyOwner(m, req.user));
    return {
      ...r,
      preferred_governorates: JSON.parse(r.preferred_governorates || '[]'),
      preferred_areas: JSON.parse(r.preferred_areas || '[]'),
      matches_count: matches.length,
      matches,
    };
  });

  res.json(enriched);
});

router.post('/requests', requireAuth, (req, res) => {
  const body = req.body || {};
  const { errors, fieldErrors } = validateClientRequestPayloadWithDetails(body);
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors, fieldErrors });
  }

  const existingReq = db.prepare('SELECT id FROM client_requests WHERE client_id = ?').get(Number(body.client_id));
  if (existingReq) {
    return res.status(409).json({ error: 'هذا العميل لديه طلب مسجل مسبقاً. يرجى تعديل طلبه الحالي بدلاً من إضافة طلب جديد.' });
  }

  const preferredAreas = Array.isArray(body.preferred_areas) ? body.preferred_areas.slice(0, 10) : [];

  const info = db.prepare(`
    INSERT INTO client_requests (
      client_id, operation_type, property_type,
      preferred_governorates, preferred_areas,
      budget_min, budget_max, min_area_sqm, notes, status, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `).run(
    Number(body.client_id),
    body.operation_type,
    body.property_type,
    JSON.stringify(body.preferred_governorates || []),
    JSON.stringify(preferredAreas),
    body.budget_min ? Number(body.budget_min) : null,
    body.budget_max ? Number(body.budget_max) : null,
    body.min_area_sqm ? Number(body.min_area_sqm) : null,
    body.notes || '',
    req.user.id
  );

  const created = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(info.lastInsertRowid);
  const matches = findMatchesForRequest(created).map((m) => maskPropertyOwner(m, req.user));

  res.status(201).json({
    id: info.lastInsertRowid,
    matches,
    message: `تم حفظ الطلب والعثور على ${matches.length} عقار مطابق`,
  });
});

router.put('/requests/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الطلب غير موجود' });

  const body = req.body || {};
  const { errors, fieldErrors } = validateClientRequestPayloadWithDetails(body);
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors, fieldErrors });
  }

  const preferredAreas = Array.isArray(body.preferred_areas) ? body.preferred_areas.slice(0, 10) : [];
  const nextStatus = ['active', 'matched', 'closed'].includes(body.status) ? body.status : existing.status;

  db.prepare(`
    UPDATE client_requests SET
      client_id = ?,
      operation_type = ?,
      property_type = ?,
      preferred_governorates = ?,
      preferred_areas = ?,
      budget_min = ?,
      budget_max = ?,
      min_area_sqm = ?,
      notes = ?,
      status = ?
    WHERE id = ?
  `).run(
    Number(body.client_id),
    body.operation_type,
    body.property_type,
    JSON.stringify(body.preferred_governorates || []),
    JSON.stringify(preferredAreas),
    body.budget_min ? Number(body.budget_min) : null,
    body.budget_max ? Number(body.budget_max) : null,
    body.min_area_sqm ? Number(body.min_area_sqm) : null,
    body.notes !== undefined ? body.notes : existing.notes,
    nextStatus,
    id
  );

  const updated = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(id);
  const matches = findMatchesForRequest(updated).map((m) => maskPropertyOwner(m, req.user));

  res.json({
    id,
    matches,
    message: `تم تحديث الطلب والعثور على ${matches.length} عقار مطابق`,
  });
});

router.patch('/requests/:id/status', requireAuth, (req, res) => {
  const { status } = req.body || {};
  if (!['active', 'matched', 'closed'].includes(status)) {
    return res.status(400).json({ error: 'حالة الطلب غير صالحة' });
  }
  db.prepare('UPDATE client_requests SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  res.json({ message: 'تم تحديث حالة الطلب' });
});

router.delete('/requests/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM client_requests WHERE id = ?').run(id);
  res.json({ message: 'تم حذف الطلب بنجاح' });
});

export default router;
