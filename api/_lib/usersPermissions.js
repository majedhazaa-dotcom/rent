import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import {
  PERMISSION_DEFINITIONS,
  ALL_PERMISSIONS_FALSE,
  resolveEffectivePermissions,
  resolveDataScope,
  checkPrivilegeEscalation,
} from '../../shared/permissions.js';

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

function sanitizeUserForResponse(u, roleMap) {
  const roleRow = u.internal_role_id ? roleMap.get(Number(u.internal_role_id)) : null;
  const out = {
    id: u.id,
    username: u.username,
    full_name: u.full_name,
    role: u.role,
    phone: u.phone || '',
    is_active: Boolean(u.is_active),
    user_type: u.user_type === 'external' || u.cooperating_office_id ? 'external' : 'internal',
    internal_role_id: u.internal_role_id || null,
    internal_role_name: roleRow?.name || (u.is_primary_admin ? 'مدير عام' : ''),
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
  return out;
}

function generateTempPassword() {
  return `V${crypto.randomBytes(4).toString('hex')}!9`;
}

export function registerUsersPermissionsRoutes(app, { requireAuth, getSupabase, logAudit }) {
  const requireManageUsers = (req, res, next) => {
    if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
      return res.status(403).json({ error: 'غير مصرح للمستخدمين الخارجيين بالوصول إلى إدارة المستخدمين والصلاحيات' });
    }
    if (!req.user?.effective_permissions?.manage_users_permissions && req.user?.role !== 'admin' && !req.user?.is_primary_admin) {
      return res.status(403).json({ error: 'لا تملك صلاحية إدارة المستخدمين والصلاحيات' });
    }
    next();
  };

  app.get('/api/users-permissions/meta', requireAuth, requireManageUsers, async (req, res) => {
    const sb = getSupabase();
    const [{ data: roles }, { data: users }, { data: staff }, { data: offices }, { data: brokers }] = await Promise.all([
      sb.from('internal_job_roles').select('*').order('sort_order').order('id'),
      sb.from('users').select('id, username, full_name, role, phone, is_active, user_type, internal_role_id, custom_permissions_json, data_scope, source_kind, source_id, source_person_name, cooperating_office_id, external_broker_id, external_permissions_json, must_change_password, last_login_at, two_factor_enabled, is_primary_admin, created_at').order('id'),
      sb.from('our_staff').select('id, full_name, job_title, phone, is_active').eq('is_active', true).order('full_name'),
      sb.from('cooperating_offices').select('id, office_name, staff_members, is_active').order('office_name'),
      sb.from('external_brokers').select('id, full_name, phone, is_active').eq('is_active', true).order('full_name'),
    ]);

    const roleMap = new Map((roles || []).map((r) => [Number(r.id), r]));
    const sanitizedUsers = (users || []).map((u) => sanitizeUserForResponse(u, roleMap));

    res.json({
      permission_definitions: PERMISSION_DEFINITIONS,
      roles: (roles || []).map((r) => ({ ...r, permissions_json: parseJson(r.permissions_json, { ...ALL_PERMISSIONS_FALSE }) })),
      internal_users: sanitizedUsers.filter((u) => u.user_type === 'internal'),
      external_users: sanitizedUsers.filter((u) => u.user_type === 'external'),
      sources: {
        staff: staff || [],
        offices: (offices || []).filter((o) => o.is_active !== false).map((o) => ({ ...o, staff_members: parseJson(o.staff_members, []) })),
        brokers: brokers || [],
      },
    });
  });

  // Job Roles CRUD
  app.post('/api/users-permissions/roles', requireAuth, requireManageUsers, async (req, res) => {
    const { name, permissions_json = {}, data_scope = 'own' } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'يرجى إدخال اسم المسمى الوظيفي' });
    const escErr = checkPrivilegeEscalation(req.user, { targetPerms: permissions_json, targetDataScope: data_scope, targetRoleName: name });
    if (escErr) return res.status(403).json({ error: escErr });
    const sb = getSupabase();
    const { data, error } = await sb.from('internal_job_roles').insert({
      name: String(name).trim(),
      permissions_json,
      data_scope: data_scope === 'office' ? 'office' : 'own',
      is_active: true,
      is_system: false,
      sort_order: 99,
    }).select('*').single();
    if (error) return res.status(400).json({ error: error.message.includes('duplicate') ? 'المسمى الوظيفي موجود مسبقاً' : error.message });
    await logAudit(sb, req.user.id, 'role_created', 'internal_job_role', data.id, `إضافة المسمى الوظيفي: ${data.name}`);
    res.status(201).json(data);
  });

  app.put('/api/users-permissions/roles/:id', requireAuth, requireManageUsers, async (req, res) => {
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('internal_job_roles').select('*').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'المسمى الوظيفي غير موجود' });
    const { name, permissions_json, data_scope, is_active } = req.body || {};
    if (existing.name === 'مدير عام' && is_active === false) {
      return res.status(400).json({ error: 'لا يمكن تعطيل مسمى المدير العام الأساسي' });
    }
    const escErr = checkPrivilegeEscalation(req.user, { targetPerms: permissions_json, targetDataScope: data_scope, targetRoleName: existing.name });
    if (escErr) return res.status(403).json({ error: escErr });
    const upd = {};
    if (name !== undefined && existing.name !== 'مدير عام') upd.name = String(name).trim();
    if (permissions_json !== undefined) upd.permissions_json = permissions_json;
    if (data_scope !== undefined) upd.data_scope = data_scope === 'office' ? 'office' : 'own';
    if (is_active !== undefined && existing.name !== 'مدير عام') upd.is_active = Boolean(is_active);
    const { error } = await sb.from('internal_job_roles').update(upd).eq('id', id);
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, 'role_updated', 'internal_job_role', id, `تحديث صلاحيات المسمى الوظيفي: ${existing.name}`);
    res.json({ message: 'تم تحديث المسمى الوظيفي وصلاحياته بنجاح' });
  });

  // Create User (linked to Real Estate Sources)
  app.post('/api/users-permissions/users', requireAuth, requireManageUsers, async (req, res) => {
    const b = req.body || {};
    const userType = b.user_type === 'external' ? 'external' : 'internal';
    const fullName = String(b.full_name || '').trim();
    if (!fullName) return res.status(400).json({ error: 'يرجى اختيار الشخص من المصادر العقارية' });

    const sb = getSupabase();
    if (userType === 'internal') {
      const roleRow = b.internal_role_id ? (await sb.from('internal_job_roles').select('*').eq('id', Number(b.internal_role_id)).maybeSingle()).data : null;
      const escErr = checkPrivilegeEscalation(req.user, {
        targetPerms: b.custom_permissions_json || roleRow?.permissions_json || null,
        targetDataScope: b.data_scope || roleRow?.data_scope,
        targetRoleName: b.internal_role_name || roleRow?.name,
      });
      if (escErr) return res.status(403).json({ error: escErr });
    }
    let username = String(b.username || '').trim().toLowerCase().replace(/\s+/g, '_');
    if (!username) {
      username = `${userType === 'external' ? 'ext' : 'staff'}_${Date.now().toString().slice(-5)}`;
    }
    const { data: dup } = await sb.from('users').select('id').eq('username', username).maybeSingle();
    if (dup) return res.status(400).json({ error: 'اسم المستخدم مستخدم مسبقاً، يرجى اختيار اسم آخر' });

    const tempPassword = String(b.temp_password || '').trim() || generateTempPassword();
    if (tempPassword.length < 6) return res.status(400).json({ error: 'كلمة المرور المؤقتة يجب ألا تقل عن 6 خانات' });
    const passwordHash = bcrypt.hashSync(tempPassword, 10);

    const payload = {
      username,
      password_hash: passwordHash,
      full_name: fullName,
      role: userType === 'external' ? 'employee' : (b.internal_role_name === 'مدير عام' ? 'admin' : 'employee'),
      phone: String(b.phone || '').trim(),
      can_view_owner_details: false,
      is_active: true,
      user_type: userType,
      internal_role_id: userType === 'internal' && b.internal_role_id ? Number(b.internal_role_id) : null,
      custom_permissions_json: userType === 'internal' && b.custom_permissions_json ? b.custom_permissions_json : null,
      data_scope: userType === 'internal' ? (b.data_scope || 'inherit') : 'own',
      source_kind: String(b.source_kind || ''),
      source_id: b.source_id ? Number(b.source_id) : null,
      source_person_name: String(b.source_person_name || fullName),
      cooperating_office_id: userType === 'external' && b.source_kind === 'cooperating_office' && b.source_id ? Number(b.source_id) : null,
      external_broker_id: userType === 'external' && b.source_kind === 'external_broker' && b.source_id ? Number(b.source_id) : null,
      external_permissions_json: userType === 'external'
        ? { add_property: Boolean(b.external_permissions_json?.add_property), add_request: Boolean(b.external_permissions_json?.add_request) }
        : { add_property: false, add_request: false },
      must_change_password: true,
    };

    const { data: created, error } = await sb.from('users').insert(payload).select('id, username, full_name, user_type').single();
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, 'user_created', 'user', created.id, `إنشاء حساب (${userType === 'external' ? 'خارجي' : 'داخلي'}): ${created.username}`);
    res.status(201).json({ user: created, temp_password: tempPassword, message: `تم إنشاء حساب ${created.username} بنجاح` });
  });

  // Update User Permissions / Role / Status (with strict primary-admin & external-isolation guards)
  app.put('/api/users-permissions/users/:id', requireAuth, requireManageUsers, async (req, res) => {
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('users').select('*').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'المستخدم غير موجود' });

    const b = req.body || {};
    const isPrimary = Boolean(existing.is_primary_admin || existing.username === 'admin');
    if (isPrimary && b.is_active === false) {
      return res.status(403).json({ error: 'لا يمكن تعطيل حساب المدير العام الأساسي' });
    }
    if (existing.user_type === 'external' && b.user_type === 'internal') {
      return res.status(403).json({ error: 'يُمنع رفع صلاحيات الحساب الخارجي إلى حساب داخلي' });
    }
    const nextRoleRow = b.internal_role_id ? (await sb.from('internal_job_roles').select('*').eq('id', Number(b.internal_role_id)).maybeSingle()).data : null;
    const escErr = checkPrivilegeEscalation(req.user, {
      targetUser: existing,
      targetPerms: b.custom_permissions_json || nextRoleRow?.permissions_json || null,
      targetDataScope: b.data_scope || nextRoleRow?.data_scope,
      targetRoleName: nextRoleRow?.name,
    });
    if (escErr) return res.status(403).json({ error: escErr });

    const upd = {};
    if (b.is_active !== undefined && !isPrimary) upd.is_active = Boolean(b.is_active);
    if (existing.user_type === 'external' || existing.cooperating_office_id) {
      if (b.external_permissions_json !== undefined) {
        upd.external_permissions_json = {
          add_property: Boolean(b.external_permissions_json?.add_property),
          add_request: Boolean(b.external_permissions_json?.add_request),
        };
      }
    } else {
      if (b.internal_role_id !== undefined && !isPrimary) upd.internal_role_id = b.internal_role_id ? Number(b.internal_role_id) : null;
      if (b.custom_permissions_json !== undefined && !isPrimary) upd.custom_permissions_json = b.custom_permissions_json;
      if (b.data_scope !== undefined && !isPrimary) upd.data_scope = ['inherit', 'own', 'office'].includes(b.data_scope) ? b.data_scope : 'inherit';
    }

    const { error } = await sb.from('users').update(upd).eq('id', id);
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, 'user_permissions_updated', 'user', id, `تحديث صلاحيات/حالة المستخدم: ${existing.username}`);
    res.json({ message: 'تم حفظ تحديثات الحساب والصلاحيات' });
  });

  // Reset Password
  app.post('/api/users-permissions/users/:id/reset-password', requireAuth, requireManageUsers, async (req, res) => {
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: existing } = await sb.from('users').select('id, username, role, job_role, is_primary_admin').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ error: 'المستخدم غير موجود' });
    const escErr = checkPrivilegeEscalation(req.user, { targetUser: existing });
    if (escErr) return res.status(403).json({ error: escErr });
    const tempPassword = String(req.body?.temp_password || '').trim() || generateTempPassword();
    if (tempPassword.length < 6) return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 6 خانات' });
    await sb.from('users').update({ password_hash: bcrypt.hashSync(tempPassword, 10), must_change_password: true }).eq('id', id);
    await logAudit(sb, req.user.id, 'user_password_reset', 'user', id, `إعادة تعيين كلمة المرور المؤقتة للمستخدم: ${existing.username}`);
    res.json({ temp_password: tempPassword, message: 'تم إصدار كلمة مرور مؤقتة جديدة وإلزام المستخدم بتغييرها عند الدخول' });
  });
}
