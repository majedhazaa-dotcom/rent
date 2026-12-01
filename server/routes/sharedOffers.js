import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { requireAuth, normalizeJobRole, logAudit } from '../middleware/auth.js';
import { isValidFullName, isValidPhone, normalizePhone } from '../../shared/validationRules.js';
import { getSetting } from '../utils/propertyHelpers.js';

const router = express.Router();
export const publicOfferRouter = express.Router();

function resolveClientForShare({ client_id, client_name, client_phone }) {
  if (client_id && !(client_name && client_phone)) {
    const existing = db.prepare('SELECT id, full_name, phone FROM clients WHERE id = ?').get(Number(client_id));
    if (!existing) return { error: 'العميل المحدد غير موجود' };
    return { client: existing };
  }

  if (!isValidFullName(client_name)) {
    return { error: 'يرجى إدخال اسم العميل كاملاً (كلمتين على الأقل بدون أرقام أو رموز)' };
  }
  if (!isValidPhone(client_phone)) {
    return { error: 'يجب أن يتكون رقم هاتف العميل من 8 أرقام فقط' };
  }

  const cleanPhone = normalizePhone(client_phone);
  const cleanName = String(client_name).trim();
  const existingByPhone = db.prepare('SELECT id, full_name, phone FROM clients WHERE phone = ?').get(cleanPhone);

  if (existingByPhone) {
    db.prepare(`UPDATE clients SET full_name = ?, updated_at = datetime('now') WHERE id = ?`).run(cleanName, existingByPhone.id);
    return { client: { id: existingByPhone.id, full_name: cleanName, phone: cleanPhone } };
  }

  const info = db.prepare(`
    INSERT INTO clients (full_name, civil_id, phone, secondary_phone, address, client_type, notes, created_by)
    VALUES (?, '', ?, '', 'الكويت - مسجل عبر مشاركة العقارات', 'buyer', 'تم الحفظ تلقائياً من مشاركة العقارات', ?)
  `).run(cleanName, cleanPhone, 1);

  return { client: { id: Number(info.lastInsertRowid), full_name: cleanName, phone: cleanPhone } };
}

// List shared offers for employee (or all for Admin / Sales Manager)
router.get('/', requireAuth, (req, res) => {
  const jobRole = normalizeJobRole(req.user);
  const canSeeAll = jobRole === 'super_admin' || jobRole === 'sales_manager';

  const offers = db.prepare(`
    SELECT so.*, c.full_name AS client_name, c.phone AS client_phone, u.full_name AS employee_name
    FROM shared_offers so
    JOIN clients c ON c.id = so.client_id
    LEFT JOIN users u ON u.id = so.employee_id
    ${canSeeAll ? '' : 'WHERE so.employee_id = ?'}
    ORDER BY so.id DESC
  `).all(...(canSeeAll ? [] : [req.user.id]));

  const itemsStmt = db.prepare(`
    SELECT soi.*,
      p.property_code, p.operation_type, p.property_type,
      p.governorate, p.area, p.area_sqm, p.asking_price, p.site_nature
    FROM shared_offer_items soi
    JOIN properties p ON p.id = soi.property_id
    WHERE soi.offer_id = ?
    ORDER BY soi.id ASC
  `);

  const enriched = offers.map((o) => {
    const items = itemsStmt.all(o.id).map((it) => ({
      ...it,
      rejection_reasons: JSON.parse(it.rejection_reasons || '[]'),
    }));
    const interestedCount = items.filter((i) => i.response_status === 'interested').length;
    const notInterestedCount = items.filter((i) => i.response_status === 'not_interested').length;
    const pendingCount = items.filter((i) => i.response_status === 'pending').length;
    return {
      ...o,
      items,
      total_items: items.length,
      interested_count: interestedCount,
      not_interested_count: notInterestedCount,
      pending_count: pendingCount,
    };
  });

  res.json(enriched);
});

// Create a shared offer bundle & generate unique token
router.post('/', requireAuth, (req, res) => {
  const body = req.body || {};
  const propertyIds = Array.isArray(body.property_ids)
    ? [...new Set(body.property_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];

  if (propertyIds.length === 0) {
    return res.status(400).json({ error: 'يرجى تحديد عقار واحد على الأقل للإرسال' });
  }

  const resolved = resolveClientForShare(body);
  if (resolved.error) {
    return res.status(400).json({ error: resolved.error });
  }
  const client = resolved.client;

  // Verify properties exist
  const placeholders = propertyIds.map(() => '?').join(',');
  const foundProps = db.prepare(`SELECT id FROM properties WHERE id IN (${placeholders})`).all(...propertyIds);
  if (foundProps.length === 0) {
    return res.status(400).json({ error: 'العقارات المحددة غير موجودة' });
  }

  const token = crypto.randomBytes(6).toString('hex');
  let offerId;

  db.exec('BEGIN IMMEDIATE');
  try {
    const offerInfo = db.prepare(`
      INSERT INTO shared_offers (token, client_id, employee_id, title, status)
      VALUES (?, ?, ?, ?, 'pending')
    `).run(token, client.id, req.user.id, String(body.title || '').trim());
    offerId = Number(offerInfo.lastInsertRowid);

    const insItem = db.prepare(`
      INSERT INTO shared_offer_items (offer_id, property_id, response_status)
      VALUES (?, ?, 'pending')
    `);
    for (const pid of foundProps.map((p) => p.id)) {
      insItem.run(offerId, pid);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message || 'تعذر إنشاء رابط العرض' });
  }

  logAudit(req.user.id, 'share_offer_created', 'shared_offer', offerId, `مشاركة ${foundProps.length} عقار مع العميل ${client.full_name}`, '', token);

  res.status(201).json({
    id: offerId,
    token,
    client_id: client.id,
    client_name: client.full_name,
    client_phone: client.phone,
    items_count: foundProps.length,
    message: 'تم توليد رابط العرض التفاعلي للعميل بنجاح',
  });
});

router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, employee_id FROM shared_offers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'العرض غير موجود' });

  const jobRole = normalizeJobRole(req.user);
  if (existing.employee_id !== req.user.id && jobRole !== 'super_admin' && jobRole !== 'sales_manager') {
    return res.status(403).json({ error: 'غير مصرح لك بحذف هذا العرض' });
  }

  db.prepare('DELETE FROM shared_offers WHERE id = ?').run(id);
  res.json({ message: 'تم حذف سجل العرض بنجاح' });
});

// ================= PUBLIC CLIENT INTERACTIVE ROUTES =================

publicOfferRouter.get('/:token', (req, res) => {
  const token = String(req.params.token || '').trim();
  const offer = db.prepare(`
    SELECT so.*, c.full_name AS client_name, u.full_name AS employee_name, u.phone AS employee_phone
    FROM shared_offers so
    JOIN clients c ON c.id = so.client_id
    LEFT JOIN users u ON u.id = so.employee_id
    WHERE so.token = ?
  `).get(token);

  if (!offer) {
    return res.status(404).json({ error: 'عذراً، رابط العرض غير موجود أو منتهي الصلاحية' });
  }

  if (offer.status === 'pending') {
    db.prepare(`UPDATE shared_offers SET status = 'opened', opened_at = datetime('now') WHERE id = ?`).run(offer.id);
    offer.status = 'opened';
  }

  const rawItems = db.prepare(`
    SELECT soi.id AS item_id, soi.property_id, soi.response_status, soi.rejection_reasons, soi.client_note, soi.responded_at,
      p.property_code, p.operation_type, p.property_type, p.governorate, p.area,
      p.area_sqm, p.dimensions, p.frontage, p.setback, p.site_nature, p.site_nature_details, p.land_shape,
      p.asking_price, p.public_description, p.general_specs, p.technical_specs, p.paci_number
    FROM shared_offer_items soi
    JOIN properties p ON p.id = soi.property_id
    WHERE soi.offer_id = ?
    ORDER BY soi.id ASC
  `).all(offer.id);

  const mediaStmt = db.prepare(`
    SELECT id, media_type, file_path, media_category FROM property_media
    WHERE property_id = ? AND media_type = 'image'
    ORDER BY is_cover DESC, sort_order ASC, id ASC
  `);

  const items = rawItems.map((it) => ({
    ...it,
    general_specs: JSON.parse(it.general_specs || '{}'),
    technical_specs: JSON.parse(it.technical_specs || '{}'),
    rejection_reasons: JSON.parse(it.rejection_reasons || '[]'),
    media: mediaStmt.all(it.property_id),
  }));

  res.json({
    token: offer.token,
    title: offer.title,
    status: offer.status,
    client_name: offer.client_name,
    employee_name: offer.employee_name || 'فريق فيلا العقاري',
    employee_phone: offer.employee_phone || '',
    company_name: getSetting('company_name') || 'فيلا للسمسرة العقارية',
    company_phone: getSetting('company_phone') || '22458899 / 99887766',
    company_logo: getSetting('company_logo') || '/villa-logo.png',
    items,
  });
});

publicOfferRouter.post('/:token/items/:propertyId/respond', (req, res) => {
  const token = String(req.params.token || '').trim();
  const propertyId = Number(req.params.propertyId);
  const { response_status, rejection_reasons = [], client_note = '' } = req.body || {};

  if (!['interested', 'not_interested'].includes(response_status)) {
    return res.status(400).json({ error: 'حالة الرد غير صالحة' });
  }

  const offer = db.prepare('SELECT id FROM shared_offers WHERE token = ?').get(token);
  if (!offer) {
    return res.status(404).json({ error: 'رابط العرض غير موجود' });
  }

  const item = db.prepare('SELECT id FROM shared_offer_items WHERE offer_id = ? AND property_id = ?').get(offer.id, propertyId);
  if (!item) {
    return res.status(404).json({ error: 'العقار غير موجود ضمن هذا العرض' });
  }

  const cleanReasons = response_status === 'not_interested' && Array.isArray(rejection_reasons)
    ? rejection_reasons.map((r) => String(r).trim()).filter(Boolean)
    : [];

  if (response_status === 'not_interested' && cleanReasons.length === 0 && !String(client_note || '').trim()) {
    return res.status(400).json({ error: 'يرجى اختيار سبب واحد على الأقل أو كتابة ملاحظة' });
  }

  db.prepare(`
    UPDATE shared_offer_items
    SET response_status = ?, rejection_reasons = ?, client_note = ?, responded_at = datetime('now')
    WHERE id = ?
  `).run(response_status, JSON.stringify(cleanReasons), String(client_note || '').trim(), item.id);

  db.prepare(`
    UPDATE shared_offers
    SET status = 'responded', responded_at = datetime('now')
    WHERE id = ?
  `).run(offer.id);

  res.json({
    message: response_status === 'interested' ? 'تم تسجيل اهتمامك بالعقار بنجاح' : 'تم حفظ ردك وملاحظاتك بنجاح',
    response_status,
    rejection_reasons: cleanReasons,
    client_note: String(client_note || '').trim(),
  });
});

export default router;
