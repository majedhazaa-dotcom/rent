import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, requireManagerOrAdmin, logAudit } from '../middleware/auth.js';
import { isValidPhone, isValidName, normalizePhone } from '../../shared/validationRules.js';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP } from '../../shared/constants.js';
import { getSetting } from '../utils/propertyHelpers.js';

const router = express.Router();

function sanitizeStaffAndBrokers(staffMembers = [], externalBrokers = []) {
  const cleanStaff = (Array.isArray(staffMembers) ? staffMembers : [])
    .slice(0, 4)
    .map((s) => ({
      name: String(s?.name || '').trim(),
      title: String(s?.title || 'مسوق').trim(),
      custom_title: String(s?.custom_title || '').trim(),
      phone: s?.phone ? normalizePhone(s.phone) : '',
    }))
    .filter((s) => s.name || s.phone);

  for (const s of cleanStaff) {
    if (s.phone && !isValidPhone(s.phone)) {
      return { error: `رقم هاتف الموظف (${s.name || 'غير مسمى'}) يجب أن يتكون من 8 أرقام فقط` };
    }
  }

  const cleanBrokers = (Array.isArray(externalBrokers) ? externalBrokers : [])
    .slice(0, 3)
    .map((b) => ({
      name: String(b?.name || '').trim(),
      phone: b?.phone ? normalizePhone(b.phone) : '',
    }))
    .filter((b) => b.name || b.phone);

  for (const b of cleanBrokers) {
    if (b.name && !isValidPhone(b.phone)) {
      return { error: `رقم تليفون الوسيط (${b.name}) يجب أن يتكون من 8 أرقام إنجليزية فقط` };
    }
    if (b.phone && !isValidPhone(b.phone)) {
      return { error: 'رقم تليفون الوسيط يجب أن يتكون من 8 أرقام إنجليزية فقط' };
    }
  }

  return { cleanStaff, cleanBrokers };
}

router.get('/', requireAuth, (req, res) => {
  const { search = '', rating = '' } = req.query;
  const conditions = ['COALESCE(co.is_active, 1) = 1'];
  const params = [];

  if (rating) {
    conditions.push('co.credibility_rating = ?');
    params.push(String(rating));
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push('(co.office_name LIKE ? OR co.contact_person LIKE ? OR co.phones LIKE ? OR co.office_address LIKE ? OR co.staff_members LIKE ? OR co.external_brokers LIKE ?)');
    params.push(q, q, q, q, q, q);
  }

  const rows = db.prepare(`
    SELECT co.*,
      (SELECT COUNT(*) FROM properties p WHERE p.cooperating_office_id = co.id AND COALESCE(p.is_deleted, 0) = 0) AS shared_properties_count,
      (SELECT COUNT(*) FROM deals d WHERE d.cooperating_office_id = co.id) AS deals_count
    FROM cooperating_offices co
    WHERE ${conditions.join(' AND ')}
    ORDER BY co.id DESC
  `).all(...params);

  const dispatchesStmt = db.prepare(`
    SELECT opd.*, u.full_name AS sent_by_name
    FROM office_property_dispatches opd
    LEFT JOIN users u ON u.id = opd.sent_by
    WHERE opd.office_id = ?
    ORDER BY opd.id DESC
    LIMIT 10
  `);

  res.json(rows.map((r) => ({
    ...r,
    phones: JSON.parse(r.phones || '[]'),
    covered_areas: JSON.parse(r.covered_areas || '[]'),
    staff_members: JSON.parse(r.staff_members || '[]'),
    external_brokers: JSON.parse(r.external_brokers || '[]'),
    dispatches: dispatchesStmt.all(r.id).map((d) => ({
      ...d,
      property_ids: JSON.parse(d.property_ids || '[]'),
      property_codes: JSON.parse(d.property_codes || '[]'),
    })),
  })));
});

router.post('/', requireAuth, (req, res) => {
  const {
    office_name,
    office_address = '',
    contact_person = '',
    phones = [],
    covered_areas = [],
    default_commission_split = 50,
    broker_tier = 'مباشر مع المالك',
    credibility_rating = 'متعاون',
    staff_members = [],
    external_brokers = [],
    notes = '',
  } = req.body || {};

  if (!isValidName(office_name)) {
    return res.status(400).json({ error: 'اسم المكتب العقاري مطلوب (حرفين على الأقل)' });
  }

  const parsedSB = sanitizeStaffAndBrokers(staff_members, external_brokers);
  if (parsedSB.error) {
    return res.status(400).json({ error: parsedSB.error });
  }

  const rawPhonesArr = Array.isArray(phones)
    ? phones.map((s) => String(s).trim()).filter(Boolean)
    : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);

  if (rawPhonesArr.some((p) => !isValidPhone(p))) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام فقط' });
  }

  const brokerPhones = parsedSB.cleanBrokers.map((b) => b.phone).filter(Boolean);
  const staffPhones = parsedSB.cleanStaff.map((s) => s.phone).filter(Boolean);
  const normalizedPhones = [...new Set([...rawPhonesArr.map((p) => normalizePhone(p)), ...brokerPhones, ...staffPhones])];

  const resolvedContact = String(contact_person || '').trim() ||
    parsedSB.cleanBrokers[0]?.name ||
    parsedSB.cleanStaff[0]?.name ||
    office_name.trim();

  const existingOffices = db.prepare('SELECT id, office_name, phones FROM cooperating_offices WHERE COALESCE(is_active, 1) = 1').all();
  const duplicate = normalizedPhones.length > 0 ? existingOffices.find((o) => {
    const list = JSON.parse(o.phones || '[]');
    return normalizedPhones.some((p) => list.includes(p));
  }) : null;
  if (duplicate) {
    return res.status(409).json({
      error: `هذا المكتب/الوسيط مسجل مسبقاً برقم الهاتف (${duplicate.office_name})`,
    });
  }

  const areasArr = Array.isArray(covered_areas)
    ? covered_areas.filter(Boolean)
    : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);

  const info = db.prepare(`
    INSERT INTO cooperating_offices (
      office_name, office_address, contact_person, phones, covered_areas,
      default_commission_split, broker_tier, credibility_rating,
      staff_members, external_brokers, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    office_name.trim(),
    String(office_address || '').trim(),
    resolvedContact,
    JSON.stringify(normalizedPhones),
    JSON.stringify(areasArr),
    Number(default_commission_split) || 50,
    broker_tier,
    credibility_rating,
    JSON.stringify(parsedSB.cleanStaff),
    JSON.stringify(parsedSB.cleanBrokers),
    notes,
    req.user.id
  );

  res.status(201).json({ id: info.lastInsertRowid, message: 'تم إضافة المكتب والوسطاء بنجاح' });
});

router.put('/:id', requireAuth, requireManagerOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM cooperating_offices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المكتب غير موجود' });

  const {
    office_name,
    office_address = '',
    contact_person = '',
    phones = [],
    covered_areas = [],
    default_commission_split = 50,
    broker_tier = 'مباشر مع المالك',
    credibility_rating = 'متعاون',
    staff_members = [],
    external_brokers = [],
    notes = '',
  } = req.body || {};

  if (!isValidName(office_name)) {
    return res.status(400).json({ error: 'اسم المكتب العقاري مطلوب' });
  }

  const parsedSB = sanitizeStaffAndBrokers(staff_members, external_brokers);
  if (parsedSB.error) {
    return res.status(400).json({ error: parsedSB.error });
  }

  const rawPhonesArr = Array.isArray(phones)
    ? phones.map((s) => String(s).trim()).filter(Boolean)
    : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (rawPhonesArr.some((p) => !isValidPhone(p))) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام فقط' });
  }

  const brokerPhones = parsedSB.cleanBrokers.map((b) => b.phone).filter(Boolean);
  const staffPhones = parsedSB.cleanStaff.map((s) => s.phone).filter(Boolean);
  const normalizedPhones = [...new Set([...rawPhonesArr.map((p) => normalizePhone(p)), ...brokerPhones, ...staffPhones])];

  const resolvedContact = String(contact_person || '').trim() ||
    parsedSB.cleanBrokers[0]?.name ||
    parsedSB.cleanStaff[0]?.name ||
    office_name.trim();

  const areasArr = Array.isArray(covered_areas)
    ? covered_areas.filter(Boolean)
    : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);

  db.prepare(`
    UPDATE cooperating_offices SET
      office_name = ?, office_address = ?, contact_person = ?, phones = ?, covered_areas = ?,
      default_commission_split = ?, broker_tier = ?, credibility_rating = ?,
      staff_members = ?, external_brokers = ?, notes = ?
    WHERE id = ?
  `).run(
    office_name.trim(),
    String(office_address || '').trim(),
    resolvedContact,
    JSON.stringify(normalizedPhones),
    JSON.stringify(areasArr),
    Number(default_commission_split) || 50,
    broker_tier,
    credibility_rating,
    JSON.stringify(parsedSB.cleanStaff),
    JSON.stringify(parsedSB.cleanBrokers),
    notes,
    id
  );

  res.json({ message: 'تم تحديث بيانات المكتب والوسطاء بنجاح' });
});

router.delete('/:id', requireAuth, requireManagerOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, office_name FROM cooperating_offices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المكتب غير موجود' });
  db.prepare('UPDATE cooperating_offices SET is_active = 0 WHERE id = ?').run(id);
  logAudit(req.user.id, 'disable_office', 'cooperating_office', id, `تعطيل المكتب المتعاون (${existing.office_name}) مع الحفاظ على العقارات المرتبطة`);
  res.json({ message: 'تم إلغاء المكتب من الاختيارات الجديدة مع الحفاظ على السجلات السابقة' });
});

// Send selected office properties safely to a cooperating office / broker (sanitized, no owner details!)
router.post('/:id/send-properties', requireAuth, (req, res) => {
  const officeId = Number(req.params.id);
  const office = db.prepare('SELECT id, office_name FROM cooperating_offices WHERE id = ?').get(officeId);
  if (!office) return res.status(404).json({ error: 'المكتب غير موجود' });

  const { property_ids = [], recipient_name = '', recipient_phone = '' } = req.body || {};
  const cleanIds = [...new Set((Array.isArray(property_ids) ? property_ids : []).map(Number).filter((n) => n > 0))];
  if (cleanIds.length === 0) {
    return res.status(400).json({ error: 'يرجى تحديد عقار واحد على الأقل للإرسال' });
  }

  const placeholders = cleanIds.map(() => '?').join(',');
  const props = db.prepare(`
    SELECT id, property_code, operation_type, property_type, governorate, area,
      area_sqm, site_nature, land_shape, asking_price, public_description
    FROM properties
    WHERE id IN (${placeholders}) AND COALESCE(is_deleted, 0) = 0
  `).all(...cleanIds);

  if (props.length === 0) {
    return res.status(400).json({ error: 'العقارات المحددة غير متاحة' });
  }

  const companyName = getSetting('company_name') || 'فيلا للسمسرة العقارية';
  const companyPhone = req.user.phone || getSetting('company_phone') || '';

  const lines = [
    `🏢 *${companyName}*`,
    recipient_name ? `تحية طيبة للأخ/ ${recipient_name} (${office.office_name})،` : `تحية طيبة لمكتب ${office.office_name}،`,
    `يسرنا مشاركة العروض العقارية المتاحة لدينا للتعاون:`,
    '',
  ];

  props.forEach((p, idx) => {
    const opLabel = OPERATION_TYPES.find((o) => o.value === p.operation_type)?.label || p.operation_type;
    const typeLabel = PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type;
    lines.push(`*${idx + 1}. ${typeLabel} (${opLabel}) — ${p.property_code || `#${p.id}`}*`);
    lines.push(`📍 ${p.governorate} - ${p.area}${p.site_nature ? ` (${p.site_nature})` : ''}`);
    if (p.area_sqm) lines.push(`📐 المساحة: ${Number(p.area_sqm).toLocaleString('en-US')} م²`);
    if (p.asking_price) lines.push(`💰 السعر المطلوب: ${Number(p.asking_price).toLocaleString('en-US')} د.ك`);
    if (p.public_description) lines.push(`📝 ${p.public_description}`);
    lines.push('');
  });

  lines.push(`👤 المسؤول: ${req.user.full_name}${companyPhone ? ` | 📞 ${companyPhone}` : ''}`);

  const messageText = lines.join('\n');
  const codes = props.map((p) => p.property_code || `#${p.id}`);

  const info = db.prepare(`
    INSERT INTO office_property_dispatches (office_id, recipient_name, recipient_phone, property_ids, property_codes, sent_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    officeId,
    String(recipient_name || '').trim(),
    recipient_phone ? normalizePhone(recipient_phone) : '',
    JSON.stringify(props.map((p) => p.id)),
    JSON.stringify(codes),
    req.user.id
  );

  logAudit(
    req.user.id,
    'office_dispatch',
    'cooperating_office',
    officeId,
    `إرسال ${props.length} عقار (${codes.join(', ')}) إلى ${office.office_name}`,
    '',
    recipient_name || office.office_name
  );

  res.status(201).json({
    dispatch_id: info.lastInsertRowid,
    message_text: messageText,
    recipient_phone: recipient_phone ? normalizePhone(recipient_phone) : '',
    property_codes: codes,
    message: 'تم تجهيز العرض وتوثيقه في سجل المكتب بنجاح',
  });
});

router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM cooperating_offices WHERE id = ?').run(id);
  res.json({ message: 'تم حذف المكتب المتعاون بنجاح' });
});

export default router;
