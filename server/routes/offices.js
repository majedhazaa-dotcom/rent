import express from 'express';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT co.*,
      (SELECT COUNT(*) FROM properties p WHERE p.cooperating_office_id = co.id AND p.is_draft = 0) AS shared_properties_count,
      (SELECT COUNT(*) FROM deals d WHERE d.cooperating_office_id = co.id) AS deals_count
    FROM cooperating_offices co
    ORDER BY co.id DESC
  `).all();

  res.json(rows.map((r) => ({
    ...r,
    phones: JSON.parse(r.phones || '[]'),
    covered_areas: JSON.parse(r.covered_areas || '[]'),
  })));
});

router.post('/', requireAuth, (req, res) => {
  const { office_name, contact_person, phones, covered_areas, default_commission_split = 50, notes = '' } = req.body || {};
  if (!office_name || !contact_person) {
    return res.status(400).json({ error: 'اسم المكتب واسم الوسيط/جهة الاتصال مطلوبان' });
  }

  const phonesArr = Array.isArray(phones)
    ? phones.filter(Boolean)
    : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);
  const areasArr = Array.isArray(covered_areas)
    ? covered_areas.filter(Boolean)
    : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);

  const info = db.prepare(`
    INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, default_commission_split, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    office_name.trim(),
    contact_person.trim(),
    JSON.stringify(phonesArr),
    JSON.stringify(areasArr),
    Number(default_commission_split) || 50,
    notes,
    req.user.id
  );

  res.status(201).json({ id: info.lastInsertRowid, message: 'تم إضافة المكتب المتعاون بنجاح' });
});

router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const { office_name, contact_person, phones, covered_areas, default_commission_split = 50, notes = '' } = req.body || {};
  if (!office_name || !contact_person) {
    return res.status(400).json({ error: 'اسم المكتب واسم الوسيط/جهة الاتصال مطلوبان' });
  }

  const phonesArr = Array.isArray(phones)
    ? phones.filter(Boolean)
    : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);
  const areasArr = Array.isArray(covered_areas)
    ? covered_areas.filter(Boolean)
    : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);

  db.prepare(`
    UPDATE cooperating_offices SET
      office_name = ?, contact_person = ?, phones = ?, covered_areas = ?, default_commission_split = ?, notes = ?
    WHERE id = ?
  `).run(
    office_name.trim(),
    contact_person.trim(),
    JSON.stringify(phonesArr),
    JSON.stringify(areasArr),
    Number(default_commission_split) || 50,
    notes,
    id
  );

  res.json({ message: 'تم تحديث بيانات المكتب المتعاون' });
});

export default router;
