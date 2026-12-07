import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import {
  isValidKuwaitMobile,
  isValidKuwaitLandline,
  isValidFullName,
  KUWAIT_MOBILE_ERROR_MSG,
  KUWAIT_LANDLINE_ERROR_MSG,
} from '../../shared/validationRules.js';
import { resolveDispatchRecipients, buildSanitizedDispatchMessage } from '../../shared/dispatchHelpers.js';

const router = express.Router();
const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

function sanitizeOfficeMembers(members = []) {
  if (!Array.isArray(members)) return { error: 'قائمة الأشخاص غير صالحة' };
  const out = [];
  const seenNames = new Set();
  const seenPhones = new Set();
  for (let i = 0; i < members.length; i += 1) {
    const m = members[i] || {};
    const name = String(m.name || '').trim();
    const mobile = String(m.mobile || m.phone || '').trim();
    const jobTitle = String(m.job_title || 'موظف').trim();
    if (!name && !mobile) continue;
    if (!isValidFullName(name)) return { error: `اسم الشخص رقم ${i + 1} يجب أن لا يقل عن حرفين` };
    if (!isValidKuwaitMobile(mobile)) return { error: `رقم موبايل «${name}»: ${KUWAIT_MOBILE_ERROR_MSG}` };
    if (seenNames.has(name.toLowerCase())) return { error: `الموظف «${name}» مكرر داخل المكتب` };
    if (seenPhones.has(mobile)) return { error: `رقم الهاتف (${mobile}) مكرر داخل المكتب` };
    seenNames.add(name.toLowerCase());
    seenPhones.add(mobile);
    out.push({
      id: m.id || `${Date.now()}_${i}`,
      name,
      phone: mobile,
      mobile,
      job_title: jobTitle || 'موظف',
      group_id: m.group_id ? Number(m.group_id) : null,
      is_active: m.is_active !== false,
    });
  }
  return { members: out };
}

function findDuplicatePhoneSqlite(phone, exclude = {}) {
  const p = String(phone || '').trim();
  if (!p) return null;
  const offices = db.prepare('SELECT id, office_name, staff_members, phones FROM cooperating_offices').all();
  for (const o of offices) {
    if (exclude.officeId && o.id === exclude.officeId) continue;
    const members = parseJson(o.staff_members, []);
    const phones = parseJson(o.phones, []);
    if (members.some((m) => (m.mobile || m.phone) === p) || phones.includes(p)) {
      return `رقم الهاتف (${p}) مسجل مسبقاً لدى مكتب «${o.office_name}»`;
    }
  }
  const broker = db.prepare('SELECT id, full_name FROM external_brokers WHERE phone = ?').get(p);
  if (broker && broker.id !== exclude.brokerId) {
    return `رقم الهاتف (${p}) مسجل مسبقاً للمسوق الخارجي «${broker.full_name}»`;
  }
  const staff = db.prepare('SELECT id, full_name FROM our_staff WHERE phone = ?').get(p);
  if (staff && staff.id !== exclude.staffId) {
    return `رقم الهاتف (${p}) مسجل مسبقاً لموظف فيلا «${staff.full_name}»`;
  }
  return null;
}

router.get('/meta', requireAuth, (req, res) => {
  const groups = db.prepare('SELECT * FROM source_groups ORDER BY sort_order, id').all();
  const jobTitles = db.prepare('SELECT * FROM source_job_titles WHERE is_active = 1 ORDER BY sort_order, id').all();
  const offices = db.prepare('SELECT * FROM cooperating_offices ORDER BY office_name').all().map((o) => ({
    ...o,
    staff_members: parseJson(o.staff_members, []),
    is_active: o.is_active !== 0,
  }));
  const brokers = db.prepare('SELECT * FROM external_brokers ORDER BY full_name').all().map((b) => ({ ...b, is_active: b.is_active !== 0 }));
  const staff = db.prepare('SELECT * FROM our_staff ORDER BY full_name').all().map((s) => ({ ...s, is_active: s.is_active !== 0 }));

  const stats = new Map(groups.map((g) => [g.id, { offices_count: 0, people_count: 0 }]));
  for (const o of offices) {
    if (!o.is_active) continue;
    if (o.group_id && stats.has(o.group_id)) stats.get(o.group_id).offices_count += 1;
    for (const m of o.staff_members) {
      if (m?.is_active === false) continue;
      const gid = m?.group_id || o.group_id;
      if (gid && stats.has(gid)) stats.get(gid).people_count += 1;
    }
  }
  for (const b of brokers) if (b.is_active && b.group_id && stats.has(b.group_id)) stats.get(b.group_id).people_count += 1;
  for (const s of staff) if (s.is_active && s.group_id && stats.has(s.group_id)) stats.get(s.group_id).people_count += 1;

  res.json({
    groups: groups.map((g) => ({ ...g, is_active: g.is_active !== 0, ...(stats.get(g.id) || { offices_count: 0, people_count: 0 }) })),
    job_titles: jobTitles,
    offices,
    brokers,
    staff,
  });
});

router.post('/groups', requireAuth, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'يرجى إدخال اسم المجموعة' });
  try {
    const info = db.prepare('INSERT INTO source_groups (name, sort_order, is_active) VALUES (?, 99, 1)').run(name);
    res.status(201).json(db.prepare('SELECT * FROM source_groups WHERE id = ?').get(info.lastInsertRowid));
  } catch {
    res.status(400).json({ error: 'اسم المجموعة موجود مسبقاً' });
  }
});

router.put('/groups/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (req.body?.name !== undefined) {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'اسم المجموعة مطلوب' });
    db.prepare('UPDATE source_groups SET name = ? WHERE id = ?').run(name, id);
  }
  if (req.body?.is_active !== undefined) {
    db.prepare('UPDATE source_groups SET is_active = ? WHERE id = ?').run(req.body.is_active ? 1 : 0, id);
  }
  res.json({ message: 'تم تحديث المجموعة' });
});

router.post('/job-titles', requireAuth, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'يرجى إدخال المسمى الوظيفي' });
  const info = db.prepare('INSERT OR IGNORE INTO source_job_titles (name, sort_order, is_active) VALUES (?, 99, 1)').run(name);
  res.status(201).json(db.prepare('SELECT * FROM source_job_titles WHERE name = ?').get(name) || { id: info.lastInsertRowid, name });
});

router.post('/offices', requireAuth, (req, res) => {
  const b = req.body || {};
  const officeName = String(b.office_name || '').trim();
  const landline = String(b.landline_phone || '').trim();
  if (!isValidFullName(officeName)) return res.status(400).json({ error: 'يرجى إدخال اسم المكتب العقاري' });
  if (landline && !isValidKuwaitLandline(landline)) return res.status(400).json({ error: KUWAIT_LANDLINE_ERROR_MSG });
  const dupName = db.prepare(`SELECT id FROM cooperating_offices WHERE LOWER(TRIM(office_name)) = LOWER(?)`).get(officeName);
  if (dupName) return res.status(409).json({ error: `المكتب العقاري «${officeName}» مسجل مسبقاً` });

  const parsed = sanitizeOfficeMembers(b.staff_members || []);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  for (const m of parsed.members) {
    const dupMsg = findDuplicatePhoneSqlite(m.phone);
    if (dupMsg) return res.status(409).json({ error: dupMsg });
  }

  const info = db.prepare(`
    INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, address, landline_phone, group_id, staff_members, is_active, notes, created_by)
    VALUES (?, ?, ?, '[]', ?, ?, ?, ?, 1, ?, ?)
  `).run(
    officeName,
    parsed.members[0]?.name || officeName,
    JSON.stringify(parsed.members.map((m) => m.phone)),
    String(b.address || '').trim(),
    landline,
    b.group_id ? Number(b.group_id) : null,
    JSON.stringify(parsed.members),
    String(b.notes || ''),
    req.user.id
  );
  const created = db.prepare('SELECT * FROM cooperating_offices WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...created, staff_members: parsed.members, phones: parsed.members.map((m) => m.phone) });
});

router.post('/offices/:id/members', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM cooperating_offices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المكتب غير موجود' });
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const phone = String(b.phone || b.mobile || '').trim();
  if (!isValidFullName(name)) return res.status(400).json({ error: 'يرجى إدخال اسم الموظف' });
  if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });

  const members = parseJson(existing.staff_members, []);
  if (members.some((m) => String(m.name || '').trim().toLowerCase() === name.toLowerCase())) {
    return res.status(409).json({ error: `الموظف «${name}» مسجل مسبقاً في هذا المكتب` });
  }
  const dupMsg = findDuplicatePhoneSqlite(phone);
  if (dupMsg) return res.status(409).json({ error: dupMsg });

  const newMember = {
    id: `${Date.now()}`,
    name,
    phone,
    mobile: phone,
    job_title: String(b.job_title || 'مسوق').trim(),
    group_id: existing.group_id || null,
    is_active: true,
  };
  const nextMembers = [...members, newMember];
  const nextPhones = nextMembers.map((m) => m.mobile || m.phone).filter(Boolean);
  db.prepare(`UPDATE cooperating_offices SET staff_members = ?, phones = ? WHERE id = ?`).run(JSON.stringify(nextMembers), JSON.stringify(nextPhones), id);
  res.status(201).json({ office_id: id, member: newMember, staff_members: nextMembers, message: `تمت إضافة الموظف «${name}» إلى مكتب «${existing.office_name}»` });
});

router.put('/offices/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM cooperating_offices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المكتب غير موجود' });
  const b = req.body || {};
  const officeName = b.office_name !== undefined ? String(b.office_name).trim() : existing.office_name;
  if (!isValidFullName(officeName)) return res.status(400).json({ error: 'اسم المكتب مطلوب' });
  const dupName = db.prepare(`SELECT id FROM cooperating_offices WHERE LOWER(TRIM(office_name)) = LOWER(?) AND id != ?`).get(officeName, id);
  if (dupName) return res.status(409).json({ error: `المكتب العقاري «${officeName}» مسجل مسبقاً` });

  const landline = b.landline_phone !== undefined ? String(b.landline_phone || '').trim() : (existing.landline_phone || '');
  if (landline && !isValidKuwaitLandline(landline)) return res.status(400).json({ error: KUWAIT_LANDLINE_ERROR_MSG });
  const oldMembers = parseJson(existing.staff_members, []);
  let members = oldMembers;
  if (b.staff_members !== undefined) {
    const parsed = sanitizeOfficeMembers(b.staff_members);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    for (const m of parsed.members) {
      const dupMsg = findDuplicatePhoneSqlite(m.phone, { officeId: id });
      if (dupMsg) return res.status(409).json({ error: dupMsg });
    }
    members = parsed.members;
  }
  db.prepare(`
    UPDATE cooperating_offices SET office_name = ?, contact_person = ?, phones = ?, address = ?, landline_phone = ?, group_id = ?, staff_members = ?, is_active = ?, notes = ?
    WHERE id = ?
  `).run(
    officeName,
    members[0]?.name || officeName,
    JSON.stringify(members.map((m) => m.phone)),
    b.address !== undefined ? String(b.address || '').trim() : (existing.address || ''),
    landline,
    b.group_id !== undefined ? (b.group_id ? Number(b.group_id) : null) : existing.group_id,
    JSON.stringify(members),
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
    b.notes !== undefined ? String(b.notes || '') : existing.notes,
    id
  );
  // تحديث العقارات المرتبطة عند تعديل اسم الموظف أو رقم هاتفه
  for (let i = 0; i < members.length; i++) {
    const newM = members[i];
    const oldM = oldMembers[i];
    if (newM && oldM) {
      const oldPhone = oldM.mobile || oldM.phone;
      const newPhone = newM.mobile || newM.phone;
      if (oldPhone === newPhone && oldM.name !== newM.name) {
        db.prepare(`UPDATE properties SET coop_broker_name = ? WHERE cooperating_office_id = ? AND coop_broker_phone = ?`).run(newM.name, id, newPhone);
      } else if (oldM.name === newM.name && oldPhone !== newPhone) {
        db.prepare(`UPDATE properties SET coop_broker_phone = ? WHERE cooperating_office_id = ? AND coop_broker_name = ?`).run(newPhone, id, newM.name);
      }
    }
  }
  res.json({ message: 'تم تحديث بيانات المكتب بنجاح' });
});

router.delete('/offices/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM cooperating_offices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المكتب غير موجود' });
  const linked = db.prepare('SELECT id FROM properties WHERE cooperating_office_id = ? LIMIT 1').get(id);
  if (linked) {
    db.prepare('UPDATE cooperating_offices SET is_active = 0 WHERE id = ?').run(id);
    return res.json({ action: 'disabled', message: `المكتب «${existing.office_name}» مرتبط بعقارات سابقة، تم تعطيله بدلاً من حذفه نهائياً` });
  }
  db.prepare('DELETE FROM cooperating_offices WHERE id = ?').run(id);
  res.json({ action: 'deleted', message: `تم حذف المكتب «${existing.office_name}» بنجاح` });
});

router.post('/brokers', requireAuth, (req, res) => {
  const b = req.body || {};
  const name = String(b.full_name || '').trim();
  const phone = String(b.phone || '').trim();
  if (!isValidFullName(name)) return res.status(400).json({ error: 'يرجى إدخال اسم المسوق' });
  if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
  const dupName = db.prepare(`SELECT id FROM external_brokers WHERE LOWER(TRIM(full_name)) = LOWER(?)`).get(name);
  if (dupName) return res.status(409).json({ error: `المسوق الخارجي «${name}» مسجل مسبقاً` });
  const dupMsg = findDuplicatePhoneSqlite(phone);
  if (dupMsg) return res.status(409).json({ error: dupMsg });
  const info = db.prepare(`INSERT INTO external_brokers (full_name, phone, group_id, notes, is_active, created_by) VALUES (?, ?, ?, ?, 1, ?)`)
    .run(name, phone, b.group_id ? Number(b.group_id) : null, String(b.notes || ''), req.user.id);
  res.status(201).json(db.prepare('SELECT * FROM external_brokers WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/brokers/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM external_brokers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المسوق غير موجود' });
  const b = req.body || {};
  const name = b.full_name !== undefined ? String(b.full_name).trim() : existing.full_name;
  const phone = b.phone !== undefined ? String(b.phone).trim() : existing.phone;
  if (!isValidFullName(name)) return res.status(400).json({ error: 'اسم المسوق مطلوب' });
  if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
  const dupName = db.prepare(`SELECT id FROM external_brokers WHERE LOWER(TRIM(full_name)) = LOWER(?) AND id != ?`).get(name, id);
  if (dupName) return res.status(409).json({ error: `المسوق الخارجي «${name}» مسجل مسبقاً` });
  const dupMsg = findDuplicatePhoneSqlite(phone, { brokerId: id });
  if (dupMsg) return res.status(409).json({ error: dupMsg });
  db.prepare(`UPDATE external_brokers SET full_name = ?, phone = ?, group_id = ?, notes = ?, is_active = ? WHERE id = ?`)
    .run(name, phone, b.group_id !== undefined ? (b.group_id ? Number(b.group_id) : null) : existing.group_id,
      b.notes !== undefined ? String(b.notes || '') : existing.notes, b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active, id);
  db.prepare(`UPDATE properties SET external_broker_name = ?, external_broker_phone = ? WHERE external_broker_id = ?`).run(name, phone, id);
  res.json({ message: 'تم تحديث بيانات المسوق الخارجي وتحديث العقارات المرتبطة' });
});

router.delete('/brokers/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM external_brokers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المسوق غير موجود' });
  const linked = db.prepare('SELECT id FROM properties WHERE external_broker_id = ? LIMIT 1').get(id);
  if (linked) {
    db.prepare('UPDATE external_brokers SET is_active = 0 WHERE id = ?').run(id);
    return res.json({ action: 'disabled', message: `المسوق «${existing.full_name}» مرتبط بعقارات سابقة، تم تعطيله بدلاً من حذفه نهائياً` });
  }
  db.prepare('DELETE FROM external_brokers WHERE id = ?').run(id);
  res.json({ action: 'deleted', message: `تم حذف المسوق «${existing.full_name}» بنجاح` });
});

router.post('/staff', requireAuth, (req, res) => {
  const b = req.body || {};
  const name = String(b.full_name || '').trim();
  const phone = String(b.phone || '').trim();
  if (!isValidFullName(name)) return res.status(400).json({ error: 'يرجى إدخال اسم الموظف' });
  if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
  const dupMsg = findDuplicatePhoneSqlite(phone);
  if (dupMsg) return res.status(409).json({ error: dupMsg });
  const info = db.prepare(`INSERT INTO our_staff (full_name, job_title, phone, group_id, is_active, created_by) VALUES (?, ?, ?, ?, 1, ?)`)
    .run(name, String(b.job_title || 'موظف').trim(), phone, b.group_id ? Number(b.group_id) : null, req.user.id);
  res.status(201).json(db.prepare('SELECT * FROM our_staff WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/staff/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM our_staff WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الموظف غير موجود' });
  const b = req.body || {};
  const name = b.full_name !== undefined ? String(b.full_name).trim() : existing.full_name;
  const phone = b.phone !== undefined ? String(b.phone).trim() : existing.phone;
  if (!isValidFullName(name)) return res.status(400).json({ error: 'اسم الموظف مطلوب' });
  if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
  const dupMsg = findDuplicatePhoneSqlite(phone, { staffId: id });
  if (dupMsg) return res.status(409).json({ error: dupMsg });
  db.prepare(`UPDATE our_staff SET full_name = ?, job_title = ?, phone = ?, group_id = ?, is_active = ? WHERE id = ?`)
    .run(name, b.job_title !== undefined ? String(b.job_title || 'موظف').trim() : existing.job_title, phone,
      b.group_id !== undefined ? (b.group_id ? Number(b.group_id) : null) : existing.group_id,
      b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active, id);
  db.prepare(`UPDATE properties SET assigned_agent_name = ?, assigned_agent_phone = ? WHERE assigned_agent_id = ?`).run(name, phone, id);
  res.json({ message: 'تم تحديث بيانات الموظف وتحديث العقارات المرتبطة' });
});

router.delete('/staff/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM our_staff WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الموظف غير موجود' });
  const linked = db.prepare('SELECT id FROM properties WHERE assigned_agent_id = ? LIMIT 1').get(id);
  if (linked) {
    db.prepare('UPDATE our_staff SET is_active = 0 WHERE id = ?').run(id);
    return res.json({ action: 'disabled', message: `الموظف «${existing.full_name}» مرتبط بعقارات سابقة، تم تعطيله بدلاً من حذفه نهائياً` });
  }
  db.prepare('DELETE FROM our_staff WHERE id = ?').run(id);
  res.json({ action: 'deleted', message: `تم حذف الموظف «${existing.full_name}» بنجاح` });
});

router.get('/profile/:type/:id', requireAuth, (req, res) => {
  const fieldMap = { office: 'cooperating_office_id', broker: 'external_broker_id', staff: 'assigned_staff_id' };
  const col = fieldMap[req.params.type];
  if (!col) return res.status(400).json({ error: 'نوع المصدر غير صالح' });
  const numId = Number(req.params.id);
  const properties = db.prepare(`SELECT id, property_code, operation_type, property_type, governorate, area, asking_price, followup_status, created_at FROM properties WHERE ${col} = ? AND is_draft = 0 AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC`).all(numId);
  const requests = db.prepare(`SELECT id, request_code, operation_type, property_type, preferred_areas, all_kuwait, budget_max, status, approval_status, created_at FROM client_requests WHERE ${col} = ? AND is_draft = 0 AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC`).all(numId);
  const propIds = properties.map((p) => p.id);
  const reqIds = requests.map((r) => r.id);
  let opportunities = [];
  if (propIds.length || reqIds.length) {
    opportunities = db.prepare(`SELECT id, request_id, property_id, score, grade, status, is_active FROM match_opportunities WHERE is_active = 1`).all()
      .filter((o) => propIds.includes(o.property_id) || reqIds.includes(o.request_id));
  }
  res.json({ properties, requests, opportunities });
});

router.get('/entities/search', requireAuth, (req, res) => {
  const kind = req.query.kind === 'client_request' ? 'client_request' : 'property';
  const q = String(req.query.q || '').trim().toLowerCase();
  if (kind === 'property') {
    const rows = db.prepare(`SELECT id, property_code, operation_type, property_type, governorate, area, area_sqm, asking_price, followup_status FROM properties WHERE is_draft = 0 AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC LIMIT 50`).all();
    return res.json(rows.filter((p) => !q || String(p.property_code || '').toLowerCase().includes(q) || String(p.area || '').toLowerCase().includes(q)).slice(0, 20));
  }
  const rows = db.prepare(`SELECT id, request_code, operation_type, property_type, preferred_areas, all_kuwait, budget_max, status FROM client_requests WHERE is_draft = 0 AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC LIMIT 50`).all();
  res.json(rows.filter((r) => !q || String(r.request_code || '').toLowerCase().includes(q) || String(r.preferred_areas || '').toLowerCase().includes(q)).slice(0, 20));
});

export const dispatchRouter = express.Router();

dispatchRouter.post('/prepare', requireAuth, (req, res) => {
  const { entity_type, entity_id, office_ids, office_person_keys, broker_ids, staff_ids, group_ids, manual_phones, include_fields } = req.body || {};
  if (!['property', 'client_request'].includes(entity_type) || !entity_id) {
    return res.status(400).json({ error: 'يرجى تحديد العقار أو الطلب المراد إرساله' });
  }
  const record = entity_type === 'property'
    ? db.prepare('SELECT * FROM properties WHERE id = ?').get(Number(entity_id))
    : db.prepare('SELECT * FROM client_requests WHERE id = ?').get(Number(entity_id));
  if (!record) return res.status(404).json({ error: 'العنصر المطلوب إرساله غير موجود' });

  const media = entity_type === 'property'
    ? db.prepare(`SELECT id, file_path, file_name, media_type, is_cover FROM property_media WHERE property_id = ? AND media_type = 'image' ORDER BY sort_order`).all(Number(entity_id))
    : [];
  const groups = db.prepare('SELECT * FROM source_groups').all();
  const offices = db.prepare('SELECT * FROM cooperating_offices').all();
  const brokers = db.prepare('SELECT * FROM external_brokers').all();
  const staff = db.prepare('SELECT * FROM our_staff').all();
  const prevLogs = db.prepare(`SELECT recipients_json, created_at FROM dispatch_logs WHERE entity_type = ? AND entity_id = ? AND status = 'confirmed'`).all(entity_type, Number(entity_id));
  const companyName = db.prepare(`SELECT value FROM system_settings WHERE key = 'company_name'`).get()?.value || 'فيلا لأعمال السمسرة';
  const companyPhone = db.prepare(`SELECT value FROM system_settings WHERE key = 'company_phone'`).get()?.value || '';

  const resolved = resolveDispatchRecipients({
    officeIds: office_ids,
    officePersonKeys: office_person_keys,
    brokerIds: broker_ids,
    staffIds: staff_ids,
    groupIds: group_ids,
    manualPhones: manual_phones,
    offices,
    brokers,
    staff,
    groups,
  });

  const prevMap = new Map();
  for (const l of prevLogs) {
    for (const r of parseJson(l.recipients_json, [])) {
      if (r?.phone && !prevMap.has(r.phone)) prevMap.set(r.phone, l.created_at);
    }
  }
  const duplicate_warnings = resolved.recipients.filter((r) => prevMap.has(r.phone)).map((r) => ({ name: r.name, phone: r.phone, last_sent_at: prevMap.get(r.phone) }));
  const message_text = buildSanitizedDispatchMessage({ entityType: entity_type, record, companyName, companyPhone, includeFields: include_fields });

  res.json({
    entity_type,
    entity_id: Number(entity_id),
    entity_code: entity_type === 'property' ? record.property_code : record.request_code,
    ...resolved,
    duplicate_warnings,
    message_text,
    media,
  });
});

dispatchRouter.post('/confirm', requireAuth, (req, res) => {
  const { entity_type, entity_id, entity_code = '', recipients = [], selected_group_names = [], message_text = '', media_urls = [], confirmed = false } = req.body || {};
  if (!['property', 'client_request'].includes(entity_type) || !entity_id) return res.status(400).json({ error: 'بيانات الإرسال غير مكتملة' });
  if (!Array.isArray(recipients) || recipients.length === 0) return res.status(400).json({ error: 'يرجى اختيار مستلم واحد على الأقل برقم موبايل كويتي صالح' });
  const info = db.prepare(`
    INSERT INTO dispatch_logs (entity_type, entity_id, entity_code, recipients_json, groups_json, message_text, media_urls, channel, status, sent_by, confirmed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'whatsapp', ?, ?, CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END)
  `).run(
    entity_type,
    Number(entity_id),
    String(entity_code || ''),
    JSON.stringify(recipients),
    JSON.stringify(selected_group_names),
    String(message_text || ''),
    JSON.stringify(media_urls),
    confirmed ? 'confirmed' : 'prepared',
    req.user.id,
    confirmed ? 1 : 0
  );
  logAudit(req.user.id, confirmed ? 'dispatch_confirmed' : 'dispatch_prepared', entity_type, Number(entity_id), `${confirmed ? 'تأكيد إرسال' : 'تجهيز إرسال'} إلى ${recipients.length} مستلم`);
  res.status(201).json({
    log: db.prepare('SELECT * FROM dispatch_logs WHERE id = ?').get(info.lastInsertRowid),
    message: confirmed ? `تم تسجيل تأكيد الإرسال إلى ${recipients.length} مستلم` : 'تم تجهيز الرسالة (لم تُعتبر مرسلة بعد حتى تأكيدك)',
  });
});

dispatchRouter.get('/logs/:entityType/:entityId', requireAuth, (req, res) => {
  const { entityType, entityId } = req.params;
  if (!['property', 'client_request'].includes(entityType)) return res.status(400).json({ error: 'نوع السجل غير صالح' });
  const rows = db.prepare(`
    SELECT dl.*, u.full_name AS sent_by_name
    FROM dispatch_logs dl LEFT JOIN users u ON u.id = dl.sent_by
    WHERE dl.entity_type = ? AND dl.entity_id = ?
    ORDER BY dl.id DESC
  `).all(entityType, Number(entityId));
  res.json(rows.map((l) => ({ ...l, recipients: parseJson(l.recipients_json, []), groups: parseJson(l.groups_json, []) })));
});

export default router;
