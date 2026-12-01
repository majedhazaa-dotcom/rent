import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';

const JWT_SECRET = process.env.JWT_SECRET || 'villa-kuwait-brokerage-secret-2026';

export function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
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
      'SELECT id, username, full_name, role, phone, can_view_owner_details, is_active FROM users WHERE id = ?'
    ).get(payload.id);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'الحساب غير نشط أو غير موجود' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول' });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'هذه الصلاحية متاحة للمدير العام فقط' });
  }
  next();
}

export function canUserViewOwner(user, property) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (property.created_by && property.created_by === user.id && !property.hide_owner_from_staff) return true;
  return Boolean(user.can_view_owner_details);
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
  const allowed = canUserViewOwner(user, property);
  if (allowed) {
    return { ...property, owner_details_hidden: false };
  }
  return {
    ...property,
    owner_details_hidden: true,
    owner_name: 'بيانات المالك محجوبة (للمدير فقط)',
    owner_phone: 'محجوب',
    owner_name_override: 'محجوب',
    owner_phone_override: 'محجوب',
    owner_client_phone: 'محجوب',
    owner_client_name: 'بيانات المالك محجوبة',
    block: 'محجوب',
    street: 'محجوب',
    avenue: 'محجوب',
    plot_number: 'محجوب',
  };
}
