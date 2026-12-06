import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';
import { resolveEffectivePermissions, resolveDataScope } from '../../shared/permissions.js';

const JWT_SECRET = process.env.JWT_SECRET || 'villa-kuwait-brokerage-secret-2026';

export function normalizeJobRole(user) {
  if (!user) return 'agent';
  const jr = user.job_role || user.role;
  if (jr === 'admin' || jr === 'super_admin') return 'super_admin';
  if (jr === 'sales_manager') return 'sales_manager';
  if (jr === 'coordinator') return 'coordinator';
  if (jr === 'office_partner') return 'office_partner';
  return 'agent';
}

export function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, job_role: normalizeJobRole(user) },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare(
      'SELECT id, username, full_name, role, job_role, phone, can_view_owner_details, is_active, cooperating_office_id, user_type, internal_role_id, custom_permissions_json, data_scope, external_permissions_json, must_change_password, last_login_at, two_factor_enabled, is_primary_admin FROM users WHERE id = ?'
    ).get(payload.id);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'الحساب غير نشط أو غير موجود' });
    }
    const roleRow = user.internal_role_id ? db.prepare('SELECT * FROM internal_job_roles WHERE id = ?').get(user.internal_role_id) : null;
    user.job_role = normalizeJobRole(user);
    user.effective_permissions = resolveEffectivePermissions(user, roleRow);
    user.effective_data_scope = resolveDataScope(user, roleRow);
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول' });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || normalizeJobRole(req.user) !== 'super_admin') {
    return res.status(403).json({ error: 'هذه الصلاحية متاحة للمدير العام فقط' });
  }
  next();
}

export function requireManagerOrAdmin(req, res, next) {
  const role = normalizeJobRole(req.user);
  if (!req.user || (role !== 'super_admin' && role !== 'sales_manager')) {
    return res.status(403).json({ error: 'هذه الصلاحية متاحة للمدير العام أو مدير المبيعات فقط' });
  }
  next();
}

export function hasActiveViewingApproval(userId, propertyId) {
  if (!userId || !propertyId) return false;
  const row = db.prepare(`
    SELECT id FROM appointments
    WHERE employee_id = ? AND property_id = ? AND approval_status = 'approved'
      AND approved_until IS NOT NULL AND datetime(approved_until) > datetime('now')
    LIMIT 1
  `).get(userId, propertyId);
  return Boolean(row);
}

export function canUserViewOwner(user, property) {
  if (!user) return false;
  const jobRole = normalizeJobRole(user);
  if (jobRole === 'super_admin' || jobRole === 'sales_manager') return true;
  if (jobRole === 'coordinator') return false;
  if (property.created_by && property.created_by === user.id && !property.hide_owner_from_staff) return true;
  return Boolean(user.can_view_owner_details);
}

export function canUserViewExactLocation(user, property) {
  if (canUserViewOwner(user, property)) return true;
  if (!user || !property?.id) return false;
  if (normalizeJobRole(user) === 'agent') {
    return hasActiveViewingApproval(user.id, property.id);
  }
  return false;
}

export function logAudit(userId, action, entityType, entityId = null, details = '', oldValue = '', newValue = '') {
  try {
    db.prepare(`
      INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, old_value, new_value)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(userId || null, action, entityType, entityId, details, String(oldValue ?? ''), String(newValue ?? ''));
  } catch {
    // Non-blocking audit log
  }
}

export function isPhonePrivacyEnabled() {
  try {
    const row = db.prepare(`SELECT value FROM system_settings WHERE key = 'mask_phones_for_staff'`).get();
    return row ? row.value === '1' || row.value === 'true' : true;
  } catch {
    return true;
  }
}

export function maskPhoneDigits(phone) {
  const s = String(phone || '').trim();
  if (!s || s.length < 4) return s ? 'XXXX-XXXX' : '';
  return `${s.slice(0, 2)}XX-XXXX`;
}

export function maskClientForUser(client, user) {
  if (!client || !user) return client;
  const jobRole = normalizeJobRole(user);
  if (jobRole === 'super_admin' || jobRole === 'sales_manager') {
    return { ...client, phone_masked: false };
  }
  if (!isPhonePrivacyEnabled()) {
    return { ...client, phone_masked: false };
  }
  if (client.created_by && client.created_by === user.id) {
    return { ...client, phone_masked: false };
  }
  return {
    ...client,
    phone: maskPhoneDigits(client.phone),
    secondary_phone: client.secondary_phone ? maskPhoneDigits(client.secondary_phone) : '',
    phone_masked: true,
  };
}

export function maskPropertyOwner(property, user) {
  const ownerAllowed = canUserViewOwner(user, property);
  const locationAllowed = ownerAllowed || canUserViewExactLocation(user, property);
  if (ownerAllowed && locationAllowed) {
    return { ...property, owner_details_hidden: false, exact_location_hidden: false };
  }
  return {
    ...property,
    owner_details_hidden: !ownerAllowed,
    exact_location_hidden: !locationAllowed,
    ...(ownerAllowed
      ? {}
      : {
          owner_name: null,
          owner_phone: null,
          owner_name_override: null,
          owner_phone_override: null,
          owner_client_phone: null,
          owner_client_name: null,
        }),
    ...(locationAllowed
      ? {}
      : {
          block: null,
          street: null,
          avenue: null,
          plot_number: null,
        }),
  };
}
