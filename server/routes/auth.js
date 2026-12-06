import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { signToken, requireAuth, requireAdmin, normalizeJobRole } from '../middleware/auth.js';
import { resolveEffectivePermissions, resolveDataScope } from '../../shared/permissions.js';

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'هذا الحساب معطل، يرجى مراجعة المدير العام' });
  }

  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);
  const roleRow = user.internal_role_id ? db.prepare('SELECT * FROM internal_job_roles WHERE id = ?').get(user.internal_role_id) : null;

  const token = signToken(user);
  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      job_role: normalizeJobRole(user),
      phone: user.phone,
      can_view_owner_details: Boolean(user.can_view_owner_details),
      user_type: user.user_type === 'external' || user.cooperating_office_id ? 'external' : 'internal',
      must_change_password: Boolean(user.must_change_password),
      two_factor_enabled: Boolean(user.two_factor_enabled),
      is_primary_admin: Boolean(user.is_primary_admin || user.username === 'admin'),
      effective_permissions: resolveEffectivePermissions(user, roleRow),
      effective_data_scope: resolveDataScope(user, roleRow),
    },
  });
});

router.post('/change-password', requireAuth, (req, res) => {
  const { new_password } = req.body || {};
  if (!new_password || String(new_password).length < 6) {
    return res.status(400).json({ error: 'كلمة المرور الجديدة يجب ألا تقل عن 6 خانات' });
  }
  db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?`).run(bcrypt.hashSync(String(new_password), 10), req.user.id);
  res.json({ message: 'تم تغيير كلمة المرور بنجاح' });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: {
      ...req.user,
      job_role: normalizeJobRole(req.user),
      can_view_owner_details: Boolean(req.user.can_view_owner_details),
    },
  });
});

router.get('/users', requireAuth, (req, res) => {
  const users = db.prepare(
    'SELECT id, username, full_name, role, job_role, phone, can_view_owner_details, is_active, created_at FROM users ORDER BY id ASC'
  ).all();
  res.json(users.map((u) => ({
    ...u,
    job_role: normalizeJobRole(u),
    can_view_owner_details: Boolean(u.can_view_owner_details),
    is_active: Boolean(u.is_active),
  })));
});

router.post('/users', requireAuth, requireAdmin, (req, res) => {
  const { username, password, full_name, role, phone, can_view_owner_details } = req.body || {};
  if (!username || !password || !full_name || String(full_name).trim().length < 2) {
    return res.status(400).json({ error: 'اسم المستخدم وكلمة المرور والاسم الكامل (حرفين على الأقل) مطلوبة' });
  }
  if (phone && !/^\d{8}$/.test(String(phone).trim())) {
    return res.status(400).json({ error: 'رقم الهاتف يجب أن يتكون من 8 أرقام فقط بدون أحرف' });
  }
  if (!['admin', 'employee'].includes(role || 'employee')) {
    return res.status(400).json({ error: 'الصلاحية غير صالحة' });
  }

  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
  if (exists) {
    return res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل' });
  }

  const hash = bcrypt.hashSync(String(password), 10);
  const info = db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role, phone, can_view_owner_details, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `).run(username.trim(), hash, full_name.trim(), role || 'employee', phone || '', can_view_owner_details ? 1 : 0);

  res.status(201).json({ id: info.lastInsertRowid, message: 'تم إضافة الموظف بنجاح' });
});

router.patch('/users/:id', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const { full_name, role, phone, can_view_owner_details, is_active, password } = req.body || {};
  const nextHash = password ? bcrypt.hashSync(String(password), 10) : user.password_hash;

  db.prepare(`
    UPDATE users SET
      full_name = ?,
      role = ?,
      phone = ?,
      can_view_owner_details = ?,
      is_active = ?,
      password_hash = ?
    WHERE id = ?
  `).run(
    full_name !== undefined ? full_name : user.full_name,
    role !== undefined ? role : user.role,
    phone !== undefined ? phone : user.phone,
    can_view_owner_details !== undefined ? (can_view_owner_details ? 1 : 0) : user.can_view_owner_details,
    is_active !== undefined ? (is_active ? 1 : 0) : user.is_active,
    nextHash,
    targetId
  );

  res.json({ message: 'تم تحديث بيانات المستخدم وصلاحياته' });
});

export default router;
