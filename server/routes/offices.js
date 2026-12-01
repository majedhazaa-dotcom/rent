import express from 'express';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { isValidPhone, isValidName, normalizePhone } from '../../shared/validationRules.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const { search = '', rating = '' } = req.query;
  const conditions = ['1=1'];
  const params = [];

  if (rating) {
    conditions.push('co.credibility_rating = ?');
    params.push(String(rating));
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push('(co.office_name LIKE ? OR co.contact_person LIKE ? OR co.phones LIKE ?)');
    params.push(q, q, q);
  }

  const rows = db.prepare(`
    SELECT co.*,
      (SELECT COUNT(*) FROM properties p WHERE p.cooperating_office_id = co.id AND COALESCE(p.is_deleted, 0) = 0) AS shared_properties_count,
      (SELECT COUNT(*) FROM deals d WHERE d.cooperating_office_id = co.id) AS deals_count
    FROM cooperating_offices co
    WHERE ${conditions.join(' AND ')}
    ORDER BY co.id DESC
  `).all(...params);

  res.json(rows.map((r) => ({
    ...r,
    phones: JSON.parse(r.phones || '[]'),
    covered_areas: JSON.parse(r.covered_areas || '[]'),
  })));
});

router.post('/', requireAuth, (req, res) => {
  const {
    office_name,
    contact_person,
    phones,
    covered_areas,
    default_commission_split = 50,
    broker_tier = 'مباشر مع المالك',
    credibility_rating = 'متعاون',
    notes = '',
  } = req.body || {};
  if (!isValidName(office_name) || !isValidName(contact_person)) {
    return res.status(400).json({ error: 'اسم المكتب واسم الوسيط مطلوبان (لا يقل كل منهما عن حرفين)' });
  }

  const phonesArr = Array.isArray(phones)
    ? phones.map((s) => String(s).trim()).filter(Boolean)
    : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (phonesArr.length === 0 || phonesArr.some((p) => !isValidPhone(p))) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام فقط' });
  }
  const normalizedPhones = phonesArr.map((p) => normalizePhone(p));

  // Prevent duplicate office by matching phone or name+phone
  const existingOffices = db.prepare('SELECT id, office_name, phones FROM cooperating_offices').all();
  const duplicate = existingOffices.find((o) => {
    const list = JSON.parse(o.phones || '[]');
    return normalizedPhones.some((p) => list.includes(p));
  });
  if (duplicate) {
    return res.status(409).json({
      error: `هذا المكتب/الوسيط مسجل مسبقاً برقم الهاتف (${duplicate.office_name})`,
    });
  }
  const areasArr = Array.isArray(covered_areas)
    ? covered_areas.filter(Boolean)
    : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);

  const info = db.prepare(`
    INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, default_commission_split, broker_tier, credibility_rating, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    office_name.trim(),
    contact_person.trim(),
    JSON.stringify(normalizedPhones),
    JSON.stringify(areasArr),
    Number(default_commission_split) || 50,
    broker_tier,
    credibility_rating,
    notes,
    req.user.id
  );

  res.status(201).json({ id: info.lastInsertRowid, message: 'تم إضافة المكتب المتعاون بنجاح' });
});

router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const {
    office_name,
    contact_person,
    phones,
    covered_areas,
    default_commission_split = 50,
    broker_tier = 'مباشر مع المالك',
    credibility_rating = 'متعاون',
    notes = '',
  } = req.body || {};
  if (!office_name || !contact_person) {
    return res.status(400).json({ error: 'اسم المكتب واسم الوسيط/جهة الاتصال مطلوبان' });
  }

  const phonesArr = Array.isArray(phones)
    ? phones.filter(Boolean)
    : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (phonesArr.length === 0 || phonesArr.some((p) => !isValidPhone(p))) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم الهاتف من 8 أرقام فقط' });
  }
  const normalizedPhones = phonesArr.map((p) => normalizePhone(p));
  const areasArr = Array.isArray(covered_areas)
    ? covered_areas.filter(Boolean)
    : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);

  db.prepare(`
    UPDATE cooperating_offices SET
      office_name = ?, contact_person = ?, phones = ?, covered_areas = ?, default_commission_split = ?, broker_tier = ?, credibility_rating = ?, notes = ?
    WHERE id = ?
  `).run(
    office_name.trim(),
    contact_person.trim(),
    JSON.stringify(normalizedPhones),
    JSON.stringify(areasArr),
    Number(default_commission_split) || 50,
    broker_tier,
    credibility_rating,
    notes,
    id
  );

  res.json({ message: 'تم تحديث بيانات المكتب المتعاون' });
});

router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM cooperating_offices WHERE id = ?').run(id);
  res.json({ message: 'تم حذف المكتب المتعاون بنجاح' });
});

export default router;
