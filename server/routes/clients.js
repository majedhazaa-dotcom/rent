import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, maskPropertyOwner, maskClientForUser, logAudit } from '../middleware/auth.js';
import { validateClientPayloadWithDetails, validateClientRequestPayloadWithDetails, findOverCirculatedProperty } from '../utils/validation.js';
import { normalizePhone } from '../../shared/validationRules.js';
import { findMatchesForRequest } from '../utils/matchingEngine.js';
import { generateNextRequestCode } from '../utils/requestHelpers.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const { search = '', client_type = '' } = req.query;
  const conditions = ['COALESCE(c.is_deleted, 0) = 0'];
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

  res.json(rows.map((r) => maskClientForUser(r, req.user)));
});

// Lookup client or cooperating office by normalized 8-digit phone number
router.get('/lookup-by-phone', requireAuth, (req, res) => {
  const cleanPhone = normalizePhone(req.query.phone || '');
  if (!/^\d{8}$/.test(cleanPhone)) {
    return res.json({ found: false });
  }

  const client = db.prepare(`
    SELECT id, full_name, phone, secondary_phone, address, client_type
    FROM clients
    WHERE phone = ? OR secondary_phone = ?
    LIMIT 1
  `).get(cleanPhone, cleanPhone);

  const offices = db.prepare(`SELECT id, office_name, contact_person, phones, broker_tier, credibility_rating FROM cooperating_offices`).all();
  const matchedOffice = offices.find((o) => {
    try {
      const list = JSON.parse(o.phones || '[]');
      return Array.isArray(list) && list.some((p) => normalizePhone(p) === cleanPhone);
    } catch {
      return false;
    }
  });

  if (client || matchedOffice) {
    let enrichedOffice = matchedOffice || null;
    if (enrichedOffice) {
      const propCnt = db.prepare(`SELECT COUNT(*) AS cnt FROM properties WHERE cooperating_office_id = ? AND COALESCE(is_deleted, 0) = 0`).get(enrichedOffice.id)?.cnt || 0;
      enrichedOffice = { ...enrichedOffice, properties_count: propCnt };
    }
    return res.json({
      found: true,
      client: client || null,
      office: enrichedOffice,
    });
  }

  return res.json({ found: false });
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

  const maskedClient = maskClientForUser(client, req.user);
  res.json({ ...maskedClient, communications, offered_properties: offeredProperties, requests });
});

router.post('/', requireAuth, (req, res) => {
  const body = req.body || {};
  const { errors, fieldErrors } = validateClientPayloadWithDetails(body);
  if (errors.length > 0) return res.status(400).json({ error: errors[0], errors, fieldErrors });

  const cleanPhone = normalizePhone(body.phone);
  const dupPhone = db.prepare('SELECT id, full_name FROM clients WHERE phone = ?').get(cleanPhone);
  if (dupPhone) {
    return res.status(409).json({ error: `رقم الهاتف مسجل مسبقاً للعميل: ${dupPhone.full_name}` });
  }

  const info = db.prepare(`
    INSERT INTO clients (full_name, civil_id, phone, secondary_phone, address, client_type, budget_min, budget_max, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    body.full_name.trim(),
    body.civil_id || '',
    cleanPhone,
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

  const cleanPhone = normalizePhone(body.phone);
  const dupPhone = db.prepare('SELECT id, full_name FROM clients WHERE phone = ? AND id != ?').get(cleanPhone, id);
  if (dupPhone) {
    return res.status(409).json({ error: `رقم الهاتف مسجل مسبقاً للعميل: ${dupPhone.full_name}` });
  }

  db.prepare(`
    UPDATE clients SET
      full_name = ?, civil_id = ?, phone = ?, secondary_phone = ?,
      address = ?, client_type = ?, budget_min = ?, budget_max = ?,
      notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    body.full_name.trim(),
    body.civil_id || '',
    cleanPhone,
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
  const existing = db.prepare('SELECT id, full_name FROM clients WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'العميل غير موجود' });
  db.prepare(`UPDATE clients SET is_deleted = 1, deleted_at = datetime('now'), deleted_by = ? WHERE id = ?`).run(req.user.id, id);
  logAudit(req.user.id, 'soft_delete', 'client', id, `حذف العميل: ${existing.full_name}`, existing.full_name, 'deleted');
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
    SELECT cr.*, c.full_name AS client_name, c.phone AS client_phone, c.created_by AS client_created_by, u.full_name AS created_by_name
    FROM client_requests cr
    JOIN clients c ON c.id = cr.client_id
    LEFT JOIN users u ON u.id = cr.created_by
    WHERE COALESCE(cr.is_deleted, 0) = 0 AND COALESCE(c.is_deleted, 0) = 0
    ORDER BY cr.id DESC
  `).all();

  const enriched = rows.map((r) => {
    const matches = findMatchesForRequest(r).map((m) => ({
      ...maskPropertyOwner(m, req.user),
      over_circulated: findOverCirculatedProperty({ area: m.area, block: m.block, plot_number: m.plot_number, paci_number: m.paci_number, excludeId: m.id }),
    }));
    const maskedClient = maskClientForUser({ phone: r.client_phone, created_by: r.client_created_by }, req.user);
    return {
      ...r,
      client_phone: maskedClient.phone,
      phone_masked: maskedClient.phone_masked,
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

  const preferredGovs = Array.isArray(body.preferred_governorates) ? body.preferred_governorates : [];
  const preferredAreas = Array.isArray(body.preferred_areas) ? body.preferred_areas.slice(0, 10) : [];

  let resolvedClientId = body.client_id ? Number(body.client_id) : null;
  let clientCreated = false;

  if (body.client_phone && body.client_name) {
    const cleanPhone = normalizePhone(body.client_phone);
    const cleanName = String(body.client_name).trim();
    const existingClient = db.prepare('SELECT id, full_name, address FROM clients WHERE phone = ?').get(cleanPhone);

    if (existingClient) {
      resolvedClientId = existingClient.id;
      db.prepare(`
        UPDATE clients SET full_name = ?, updated_at = datetime('now') WHERE id = ?
      `).run(cleanName, existingClient.id);
    } else {
      const autoAddress = body.client_address && String(body.client_address).trim().length >= 6
        ? String(body.client_address).trim()
        : (preferredGovs.length && preferredAreas.length
          ? `${preferredGovs[0]} - ${preferredAreas.slice(0, 2).join('، ')}`
          : preferredAreas.length
            ? `مناطق البحث: ${preferredAreas.slice(0, 2).join('، ')}`
            : 'الكويت - مسجل عبر الطلبات');

      const clientInfo = db.prepare(`
        INSERT INTO clients (full_name, civil_id, phone, secondary_phone, address, client_type, budget_min, budget_max, notes, created_by)
        VALUES (?, '', ?, '', ?, ?, ?, ?, 'تم الحفظ تلقائياً من نموذج الطلبات', ?)
      `).run(
        cleanName,
        cleanPhone,
        autoAddress,
        body.operation_type === 'rent' ? 'tenant' : 'buyer',
        body.budget_min ? Number(body.budget_min) : null,
        body.budget_max ? Number(body.budget_max) : null,
        req.user.id
      );
      resolvedClientId = Number(clientInfo.lastInsertRowid);
      clientCreated = true;
    }
  }

  const info = db.prepare(`
    INSERT INTO client_requests (
      request_code, client_id, operation_type, property_type,
      preferred_governorates, preferred_areas,
      budget_min, budget_max, min_area_sqm, notes, status, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `).run(
    generateNextRequestCode(),
    resolvedClientId,
    body.operation_type,
    body.property_type,
    JSON.stringify(preferredGovs),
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
    client_id: resolvedClientId,
    client_created: clientCreated,
    matches,
    message: `تم حفظ الطلب ${clientCreated ? 'وترحيل العميل تلقائياً ' : ''}والعثور على ${matches.length} عقار مطابق`,
  });
});

router.put('/requests/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الطلب غير موجود' });

  const body = req.body || {};
  const payloadToValidate = {
    ...body,
    client_id: body.client_id || existing.client_id,
  };
  const { errors, fieldErrors } = validateClientRequestPayloadWithDetails(payloadToValidate);
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors, fieldErrors });
  }

  let resolvedClientId = body.client_id ? Number(body.client_id) : existing.client_id;
  if (body.client_phone && body.client_name) {
    const cleanPhone = normalizePhone(body.client_phone);
    const cleanName = String(body.client_name).trim();
    const existingClient = db.prepare('SELECT id FROM clients WHERE phone = ?').get(cleanPhone);
    if (existingClient) {
      resolvedClientId = existingClient.id;
      db.prepare(`UPDATE clients SET full_name = ?, updated_at = datetime('now') WHERE id = ?`).run(cleanName, existingClient.id);
    }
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
    resolvedClientId,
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
  const existing = db.prepare('SELECT id, client_id FROM client_requests WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الطلب غير موجود' });
  db.prepare(`UPDATE client_requests SET is_deleted = 1, deleted_at = datetime('now'), deleted_by = ? WHERE id = ?`).run(req.user.id, id);
  logAudit(req.user.id, 'soft_delete', 'client_request', id, `حذف طلب العميل #${existing.client_id}`, 'active', 'deleted');
  res.json({ message: 'تم حذف الطلب بنجاح' });
});

export default router;
