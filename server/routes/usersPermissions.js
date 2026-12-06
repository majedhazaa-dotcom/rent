import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import {
  PERMISSION_DEFINITIONS,
  ALL_PERMISSIONS_FALSE,
  resolveEffectivePermissions,
  resolveDataScope,
  checkPrivilegeEscalation,
} from '../../shared/permissions.js';

const router = express.Router();
const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

function requireManageUsers(req, res, next) {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'غير مصرح للمستخدمين الخارجيين بالوصول إلى إدارة المستخدمين والصلاحيات' });
  }
  const roleRow = req.user?.internal_role_id ? db.prepare('SELECT * FROM internal_job_roles WHERE id = ?').get(req.user.internal_role_id) : null;
  const eff = resolveEffectivePermissions(req.user, roleRow);
  if (!eff.manage_users_permissions && req.user?.role !== 'admin' && !req.user?.is_primary_admin) {
    return res.status(403).json({ error: 'لا تملك صلاحية إدارة المستخدمين والصلاحيات' });
  }
  next();
}

function sanitizeUser(u, roleMap) {
  const roleRow = u.internal_role_id ? roleMap.get(Number(u.internal_role_id)) : null;
  return {
    id: u.id,
    username: u.username,
    full_name: u.full_name,
    role: u.role,
    phone: u.phone || '',
    is_active: u.is_active !== 0,
    user_type: u.user_type === 'external' || u.cooperating_office_id ? 'external' : 'internal',
    internal_role_id: u.internal_role_id || null,
    internal_role_name: roleRow?.name || (u.is_primary_admin || u.username === 'admin' ? 'مدير عام' : ''),
    custom_permissions_json: parseJson(u.custom_permissions_json, null),
    data_scope: u.data_scope || 'inherit',
    effective_data_scope: resolveDataScope(u, roleRow),
    effective_permissions: resolveEffectivePermissions(u, roleRow),
    source_kind: u.source_kind || '',
    source_id: u.source_id || null,
    source_person_name: u.source_person_name || '',
    cooperating_office_id: u.cooperating_office_id || null,
    external_broker_id: u.external_broker_id || null,
    external_permissions_json: parseJson(u.external_permissions_json, { add_property: false, add_request: false }),
    must_change_password: Boolean(u.must_change_password),
    last_login_at: u.last_login_at || null,
    two_factor_enabled: Boolean(u.two_factor_enabled),
    is_primary_admin: Boolean(u.is_primary_admin || u.username === 'admin'),
    created_at: u.created_at,
  };
}

function generateTempPassword() {
  return `V${crypto.randomBytes(4).toString('hex')}!9`;
}

router.get('/meta', requireAuth, requireManageUsers, (req, res) => {
  const roles = db.prepare('SELECT * FROM internal_job_roles ORDER BY sort_order, id').all();
  const roleMap = new Map(roles.map((r) => [Number(r.id), r]));
  const users = db.prepare('SELECT * FROM users ORDER BY id').all().map((u) => sanitizeUser(u, roleMap));
  const staff = db.prepare('SELECT id, full_name, job_title, phone, is_active FROM our_staff WHERE is_active = 1 ORDER BY full_name').all();
  const offices = db.prepare('SELECT id, office_name, staff_members, is_active FROM cooperating_offices WHERE COALESCE(is_active, 1) = 1 ORDER BY office_name').all()
    .map((o) => ({ ...o, staff_members: parseJson(o.staff_members, []) }));
  const brokers = db.prepare('SELECT id, full_name, phone, is_active FROM external_brokers WHERE is_active = 1 ORDER BY full_name').all();

  res.json({
    permission_definitions: PERMISSION_DEFINITIONS,
    roles: roles.map((r) => ({ ...r, is_active: r.is_active !== 0, is_system: r.is_system !== 0, permissions_json: parseJson(r.permissions_json, { ...ALL_PERMISSIONS_FALSE }) })),
    internal_users: users.filter((u) => u.user_type === 'internal'),
    external_users: users.filter((u) => u.user_type === 'external'),
    sources: { staff, offices, brokers },
  });
});

router.post('/roles', requireAuth, requireManageUsers, (req, res) => {
  const { name, permissions_json = {}, data_scope = 'own' } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'يرجى إدخال اسم المسمى الوظيفي' });
  const escErr = checkPrivilegeEscalation(req.user, { targetPerms: permissions_json, targetDataScope: data_scope, targetRoleName: name });
  if (escErr) return res.status(403).json({ error: escErr });
  try {
    const info = db.prepare(`INSERT INTO internal_job_roles (name, permissions_json, data_scope, is_active, is_system, sort_order) VALUES (?, ?, ?, 1, 0, 99)`)
      .run(String(name).trim(), JSON.stringify(permissions_json), data_scope === 'office' ? 'office' : 'own');
    logAudit(req.user.id, 'role_created', 'internal_job_role', Number(info.lastInsertRowid), `إضافة المسمى الوظيفي: ${name}`);
    res.status(201).json(db.prepare('SELECT * FROM internal_job_roles WHERE id = ?').get(info.lastInsertRowid));
  } catch {
    res.status(400).json({ error: 'المسمى الوظيفي موجود مسبقاً' });
  }
});

router.put('/roles/:id', requireAuth, requireManageUsers, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM internal_job_roles WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المسمى الوظيفي غير موجود' });
  const { name, permissions_json, data_scope, is_active } = req.body || {};
  if (existing.name === 'مدير عام' && is_active === false) return res.status(400).json({ error: 'لا يمكن تعطيل مسمى المدير العام الأساسي' });
  const escErr = checkPrivilegeEscalation(req.user, { targetPerms: permissions_json, targetDataScope: data_scope, targetRoleName: existing.name });
  if (escErr) return res.status(403).json({ error: escErr });
  db.prepare(`UPDATE internal_job_roles SET name = ?, permissions_json = ?, data_scope = ?, is_active = ? WHERE id = ?`).run(
    name !== undefined && existing.name !== 'مدير عام' ? String(name).trim() : existing.name,
    permissions_json !== undefined ? JSON.stringify(permissions_json) : existing.permissions_json,
    data_scope !== undefined ? (data_scope === 'office' ? 'office' : 'own') : existing.data_scope,
    is_active !== undefined && existing.name !== 'مدير عام' ? (is_active ? 1 : 0) : existing.is_active,
    id
  );
  logAudit(req.user.id, 'role_updated', 'internal_job_role', id, `تحديث صلاحيات المسمى الوظيفي: ${existing.name}`);
  res.json({ message: 'تم تحديث المسمى الوظيفي وصلاحياته بنجاح' });
});

router.post('/users', requireAuth, requireManageUsers, (req, res) => {
  const b = req.body || {};
  const userType = b.user_type === 'external' ? 'external' : 'internal';
  const fullName = String(b.full_name || '').trim();
  if (!fullName) return res.status(400).json({ error: 'يرجى اختيار الشخص من المصادر العقارية' });
  if (userType === 'internal') {
    const roleRow = b.internal_role_id ? db.prepare('SELECT * FROM internal_job_roles WHERE id = ?').get(Number(b.internal_role_id)) : null;
    const targetPerms = b.custom_permissions_json || (roleRow ? parseJson(roleRow.permissions_json, {}) : null);
    const escErr = checkPrivilegeEscalation(req.user, {
      targetPerms,
      targetDataScope: b.data_scope || roleRow?.data_scope,
      targetRoleName: b.internal_role_name || roleRow?.name,
    });
    if (escErr) return res.status(403).json({ error: escErr });
  }

  const username = (String(b.username || '').trim().toLowerCase().replace(/\s+/g, '_')) || `${userType === 'external' ? 'ext' : 'staff'}_${Date.now().toString().slice(-5)}`;
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
    return res.status(400).json({ error: 'اسم المستخدم مستخدم مسبقاً، يرجى اختيار اسم آخر' });
  }
  const tempPassword = String(b.temp_password || '').trim() || generateTempPassword();
  if (tempPassword.length < 6) return res.status(400).json({ error: 'كلمة المرور المؤقتة يجب ألا تقل عن 6 خانات' });

  const info = db.prepare(`
    INSERT INTO users (
      username, password_hash, full_name, role, phone, can_view_owner_details, is_active,
      user_type, internal_role_id, custom_permissions_json, data_scope, source_kind, source_id, source_person_name,
      cooperating_office_id, external_broker_id, external_permissions_json, must_change_password
    ) VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    username,
    bcrypt.hashSync(tempPassword, 10),
    fullName,
    userType === 'external' ? 'employee' : (b.internal_role_name === 'مدير عام' ? 'admin' : 'employee'),
    String(b.phone || '').trim(),
    userType,
    userType === 'internal' && b.internal_role_id ? Number(b.internal_role_id) : null,
    userType === 'internal' && b.custom_permissions_json ? JSON.stringify(b.custom_permissions_json) : null,
    userType === 'internal' ? (b.data_scope || 'inherit') : 'own',
    String(b.source_kind || ''),
    b.source_id ? Number(b.source_id) : null,
    String(b.source_person_name || fullName),
    userType === 'external' && b.source_kind === 'cooperating_office' && b.source_id ? Number(b.source_id) : null,
    userType === 'external' && b.source_kind === 'external_broker' && b.source_id ? Number(b.source_id) : null,
    JSON.stringify(userType === 'external'
      ? { add_property: Boolean(b.external_permissions_json?.add_property), add_request: Boolean(b.external_permissions_json?.add_request) }
      : { add_property: false, add_request: false })
  );
  const created = db.prepare('SELECT id, username, full_name, user_type FROM users WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req.user.id, 'user_created', 'user', created.id, `إنشاء حساب (${userType === 'external' ? 'خارجي' : 'داخلي'}): ${created.username}`);
  res.status(201).json({ user: created, temp_password: tempPassword, message: `تم إنشاء حساب ${created.username} بنجاح` });
});

router.put('/users/:id', requireAuth, requireManageUsers, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المستخدم غير موجود' });
  const b = req.body || {};
  const isPrimary = Boolean(existing.is_primary_admin || existing.username === 'admin');
  if (isPrimary && b.is_active === false) return res.status(403).json({ error: 'لا يمكن تعطيل حساب المدير العام الأساسي' });
  if (existing.user_type === 'external' && b.user_type === 'internal') return res.status(403).json({ error: 'يُمنع رفع صلاحيات الحساب الخارجي إلى حساب داخلي' });
  const nextRoleRow = b.internal_role_id ? db.prepare('SELECT * FROM internal_job_roles WHERE id = ?').get(Number(b.internal_role_id)) : null;
  const escErr = checkPrivilegeEscalation(req.user, {
    targetUser: existing,
    targetPerms: b.custom_permissions_json || (nextRoleRow ? parseJson(nextRoleRow.permissions_json, {}) : null),
    targetDataScope: b.data_scope || nextRoleRow?.data_scope,
    targetRoleName: nextRoleRow?.name,
  });
  if (escErr) return res.status(403).json({ error: escErr });

  const isActive = b.is_active !== undefined && !isPrimary ? (b.is_active ? 1 : 0) : existing.is_active;
  if (existing.user_type === 'external' || existing.cooperating_office_id) {
    const extPerms = b.external_permissions_json !== undefined
      ? JSON.stringify({ add_property: Boolean(b.external_permissions_json?.add_property), add_request: Boolean(b.external_permissions_json?.add_request) })
      : existing.external_permissions_json;
    db.prepare(`UPDATE users SET is_active = ?, external_permissions_json = ? WHERE id = ?`).run(isActive, extPerms, id);
  } else {
    db.prepare(`UPDATE users SET is_active = ?, internal_role_id = ?, custom_permissions_json = ?, data_scope = ? WHERE id = ?`).run(
      isActive,
      b.internal_role_id !== undefined && !isPrimary ? (b.internal_role_id ? Number(b.internal_role_id) : null) : existing.internal_role_id,
      b.custom_permissions_json !== undefined && !isPrimary ? (b.custom_permissions_json ? JSON.stringify(b.custom_permissions_json) : null) : existing.custom_permissions_json,
      b.data_scope !== undefined && !isPrimary && ['inherit', 'own', 'office'].includes(b.data_scope) ? b.data_scope : existing.data_scope,
      id
    );
  }
  logAudit(req.user.id, 'user_permissions_updated', 'user', id, `تحديث صلاحيات/حالة المستخدم: ${existing.username}`);
  res.json({ message: 'تم حفظ تحديثات الحساب والصلاحيات' });
});

router.post('/users/:id/reset-password', requireAuth, requireManageUsers, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, username, role, job_role, is_primary_admin FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المستخدم غير موجود' });
  const escErr = checkPrivilegeEscalation(req.user, { targetUser: existing });
  if (escErr) return res.status(403).json({ error: escErr });
  const tempPassword = String(req.body?.temp_password || '').trim() || generateTempPassword();
  if (tempPassword.length < 6) return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 6 خانات' });
  db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?`).run(bcrypt.hashSync(tempPassword, 10), id);
  logAudit(req.user.id, 'user_password_reset', 'user', id, `إعادة تعيين كلمة المرور المؤقتة للمستخدم: ${existing.username}`);
  res.json({ temp_password: tempPassword, message: 'تم إصدار كلمة مرور مؤقتة جديدة وإلزام المستخدم بتغييرها عند الدخول' });
});

export default router;
