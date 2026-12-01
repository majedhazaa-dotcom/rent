import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';

const JWT_SECRET = process.env.JWT_SECRET || 'villa-kuwait-brokerage-secret-2026';

export function normalizeJobRole(user) {
  if (!user) return 'agent';
  const jr = user.job_role || user.role;
  if (jr === 'admin' || jr === 'super_admin') return 'super_admin';
  if (jr === 'sales_manager') return 'sales_manager';
  if (jr === 'coordinator') return 'coordinator';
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
      'SELECT id, username, full_name, role, job_role, phone, can_view_owner_details, is_active FROM users WHERE id = ?'
    ).get(payload.id);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'الحساب غير نشط أو غير موجود' });
    }
    user.job_role = normalizeJobRole(user);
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

export function logAudit(userId, action, entityType, entityId = null, details = '') {
  try {
    db.prepare(`
      INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(userId || null, action, entityType, entityId, details);
  } catch {
    // Non-blocking audit log
  }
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
