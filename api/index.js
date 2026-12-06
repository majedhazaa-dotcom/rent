import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { getSupabase } from './supabase.js';
import { registerClientRequestRoutes } from './_lib/clientRequests.js';
import { registerMatchingRoutes, syncMatchesSupabase } from './_lib/matching.js';
import { registerSourcesRoutes } from './_lib/sources.js';
import { registerExternalSearchRoutes } from './_lib/externalSearch.js';
import { registerUnifiedReportsRoutes } from './_lib/unifiedReports.js';
import { registerUsersPermissionsRoutes } from './_lib/usersPermissions.js';
import { registerAuditLogsRoutes } from './_lib/auditLogs.js';
import { registerAppointmentsRoutes } from './_lib/appointments.js';
import { registerGovRenewalsRoutes } from './_lib/govRenewals.js';
import { registerGeneralSettingsRoutes } from './_lib/generalSettings.js';
import { registerBackupsRoutes } from './_lib/backups.js';
import { registerDashboardRoutes } from './_lib/dashboard.js';
import { registerPropertyManagementRoutes } from './_lib/propertyManagement.js';
import { registerAccountingRoutes } from './_lib/accounting.js';
import { resolveEffectivePermissions, resolveDataScope } from '../shared/permissions.js';
import crypto from 'node:crypto';
import {
  OPERATION_TYPES,
  PROPERTY_TYPE_MAP,
  FOLLOW_UP_STATUSES,
  KUWAIT_LOCATIONS,
} from '../shared/constants.js';
import {
  isValidKuwaitPhone,
  isValidName,
  isWholeKwdAmount,
} from '../shared/validationRules.js';

const JWT_SECRET = process.env.JWT_SECRET || 'villa-kuwait-brokerage-secret-2026';
const VALID_OPS = new Set(OPERATION_TYPES.map((o) => o.value));
const VALID_STATUSES = new Set(FOLLOW_UP_STATUSES.map((s) => s.value));

const uploadMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

function verifyTotp(secretHex, code) {
  const step = Math.floor(Date.now() / 30000);
  const key = Buffer.from(String(secretHex || ''), 'hex');
  if (!key.length) return false;
  for (const offset of [-1, 0, 1]) {
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(step + offset));
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const pos = hmac[hmac.length - 1] & 0x0f;
    const bin = ((hmac[pos] & 0x7f) << 24) | ((hmac[pos + 1] & 0xff) << 16) | ((hmac[pos + 2] & 0xff) << 8) | (hmac[pos + 3] & 0xff);
    const otp = String(bin % 1000000).padStart(6, '0');
    if (otp === String(code).trim()) return true;
  }
  return false;
}

// ---------- Helpers ----------
function signToken(user) {
  return jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const sb = getSupabase();
    const { data: user, error } = await sb
      .from('users')
      .select('id, username, full_name, role, phone, can_view_owner_details, cooperating_office_id, is_active, user_type, internal_role_id, custom_permissions_json, data_scope, external_permissions_json, must_change_password, last_login_at, two_factor_enabled, is_primary_admin')
      .eq('id', payload.id)
      .single();

    if (error || !user || !user.is_active) {
      return res.status(401).json({ error: 'الحساب غير نشط أو غير موجود' });
    }
    let roleRow = null;
    if (user.internal_role_id) {
      const { data: r } = await sb.from('internal_job_roles').select('*').eq('id', user.internal_role_id).maybeSingle();
      roleRow = r;
    }
    user.effective_permissions = resolveEffectivePermissions(user, roleRow);
    user.effective_data_scope = resolveDataScope(user, roleRow);
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'هذه الصلاحية متاحة للمدير العام فقط' });
  }
  next();
}

function normalizeJobRole(user) {
  if (!user) return 'agent';
  const jr = user.job_role || user.role;
  if (jr === 'admin' || jr === 'super_admin') return 'super_admin';
  if (jr === 'sales_manager') return 'sales_manager';
  if (jr === 'coordinator') return 'coordinator';
  return 'agent';
}

function maskPropertyOwner(property, user) {
  const jobRole = normalizeJobRole(user);
  const allowed =
    jobRole === 'super_admin' ||
    jobRole === 'sales_manager' ||
    (jobRole === 'agent' && property.created_by && property.created_by === user?.id && !property.hide_owner_from_staff) ||
    Boolean(user?.can_view_owner_details);
  if (allowed) return { ...property, owner_details_hidden: false, exact_location_hidden: false };
  return {
    ...property,
    owner_details_hidden: true,
    exact_location_hidden: true,
    owner_name: null,
    owner_phone: null,
    owner_name_override: null,
    owner_phone_override: null,
    owner_client_phone: null,
    owner_client_name: null,
    block: null,
    street: null,
    avenue: null,
    plot_number: null,
  };
}

async function getSetting(sb, key, fallback = '') {
  const { data } = await sb.from('system_settings').select('value').eq('key', key).maybeSingle();
  return data ? data.value : fallback;
}

async function logAudit(sb, userId, action, entityType, entityId = null, details = '') {
  try {
    await sb.from('audit_logs').insert({
      user_id: userId,
      action,
      entity_type: entityType,
      entity_id: entityId ? Number(entityId) : null,
      details,
      log_uid: crypto.randomUUID(),
    });
  } catch {}
}

async function generateNextPropertyCode(sb, propertyType) {
  const typeInfo = PROPERTY_TYPE_MAP[propertyType];
  if (!typeInfo) throw new Error(`نوع العقار غير صالح: ${propertyType}`);
  const padLen = parseInt(await getSetting(sb, 'code_pad_length', '4'), 10) || 4;

  const { data: seq } = await sb
    .from('property_sequences')
    .select('last_number')
    .eq('property_type', propertyType)
    .maybeSingle();

  let nextNumber = (seq ? seq.last_number : 0) + 1;
  let candidate = `${typeInfo.code}-${String(nextNumber).padStart(padLen, '0')}`;

  while (true) {
    const { data: existing } = await sb
      .from('properties')
      .select('id')
      .eq('property_code', candidate)
      .maybeSingle();
    if (!existing) break;
    nextNumber += 1;
    candidate = `${typeInfo.code}-${String(nextNumber).padStart(padLen, '0')}`;
  }

  await sb.from('property_sequences').upsert({
    property_type: propertyType,
    prefix: typeInfo.code,
    last_number: nextNumber,
  });

  return candidate;
}

function calculateIncomeMetrics(units = [], askingPrice = 0) {
  const monthlyIncome = units.reduce((sum, u) => sum + (Number(u.unit_count) || 0) * (Number(u.monthly_rent) || 0), 0);
  const annualIncome = monthlyIncome * 12;
  const price = Number(askingPrice) || 0;
  const roiPercent = price > 0 ? Number(((annualIncome / price) * 100).toFixed(2)) : 0;
  return {
    monthly_income: Number(monthlyIncome.toFixed(3)),
    annual_income: Number(annualIncome.toFixed(3)),
    roi_percent: roiPercent,
  };
}

async function generateWhatsappMessage(sb, property) {
  const opLabel = OPERATION_TYPES.find((o) => o.value === property.operation_type)?.label || property.operation_type;
  const typeLabel = PROPERTY_TYPE_MAP[property.property_type]?.label || property.property_type;
  const companyName = await getSetting(sb, 'company_name', 'فيلا لأعمال السمسرة');
  const companyPhone = await getSetting(sb, 'company_phone', '');
  const companyEmail = await getSetting(sb, 'company_email', '');
  const companyTwitter = await getSetting(sb, 'company_twitter', '');
  const companyInstagram = await getSetting(sb, 'company_instagram', '');
  const companyTiktok = await getSetting(sb, 'company_tiktok', '');
  const socialLine = [
    companyInstagram ? `IG: @${companyInstagram}` : null,
    companyTwitter ? `X: @${companyTwitter}` : null,
    companyTiktok ? `TikTok: @${companyTiktok}` : null,
  ].filter(Boolean).join(' | ');

  return [
    `🏢 *${companyName}*`,
    `📌 *عرض عقاري: ${opLabel} ${typeLabel}*`,
    property.property_code ? `🔖 رمز العقار: *${property.property_code}*` : null,
    `📍 الموقع: ${property.governorate} - ${property.area}${property.block ? ` - قطعة ${property.block}` : ''}`,
    property.area_sqm ? `📐 المساحة: ${Number(property.area_sqm).toLocaleString('en-US')} م²` : null,
    property.site_nature ? `🧭 طبيعة الموقع: ${property.site_nature}` : null,
    property.asking_price ? `💰 السعر المطلوب: ${Number(property.asking_price).toLocaleString('en-US')} د.ك` : null,
    property.annual_income > 0 ? `📈 الدخل السنوي: ${Number(property.annual_income).toLocaleString('en-US')} د.ك (العائد ${property.roi_percent}%)` : null,
    property.notes ? `📝 ملاحظات: ${property.notes}` : null,
    companyPhone ? `📞 للاستفسار: ${companyPhone}` : null,
    companyEmail ? `✉️ ${companyEmail}` : null,
    socialLine ? `🌐 ${socialLine}` : null,
  ].filter(Boolean).join('\n');
}

function validatePropertyPayload(body, isDraft = false) {
  const errors = [];
  if (!body.operation_type || !VALID_OPS.has(body.operation_type)) errors.push('نوع العملية غير صالح');
  if (!body.property_type || !PROPERTY_TYPE_MAP[body.property_type]) errors.push('نوع العقار غير صالح');
  if (!body.governorate || !KUWAIT_LOCATIONS[body.governorate]) errors.push('يرجى اختيار المحافظة الكويتية');
  if (!body.area || !String(body.area).trim()) errors.push('يرجى اختيار المنطقة');
  if (!isDraft && (!body.block || !String(body.block).trim())) errors.push('يرجى إدخال رقم القطعة للاعتماد النهائي');
  if (body.followup_status && !VALID_STATUSES.has(body.followup_status)) errors.push('حالة المتابعة غير صالحة');
  if (!isWholeKwdAmount(body.asking_price) || !isWholeKwdAmount(body.current_offer_price)) {
    errors.push('المبالغ يجب أن تكون بالدينار الكويتي الصحيح بدون أفلاس');
  }
  if (body.owner_name_override && !isValidName(body.owner_name_override)) {
    errors.push('اسم المالك يجب ألا يقل عن حرفين');
  }
  if (body.owner_phone_override && !isValidKuwaitPhone(body.owner_phone_override)) {
    errors.push('رقم هاتف المالك يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }
  if (body.paci_number && !isValidKuwaitPhone(body.paci_number)) {
    errors.push('الرقم الآلي يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }
  if (body.coop_broker_name && !isValidName(body.coop_broker_name)) {
    errors.push('اسم المكتب/الوسيط المتعاون يجب ألا يقل عن حرفين');
  }
  if (body.coop_broker_phone && !isValidKuwaitPhone(body.coop_broker_phone)) {
    errors.push('رقم هاتف المكتب/الوسيط المتعاون يجب أن يتكون من 8 أرقام فقط بدون أحرف');
  }
  return errors;
}

async function resolveOrCreateCooperatingOffice(sb, { name, phone, governorate, area, userId }) {
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();
  if (!cleanName || !cleanPhone) return null;

  const { data: allOffices } = await sb.from('cooperating_offices').select('id, office_name, phones');
  const matched = (allOffices || []).find((o) => {
    const phonesList = Array.isArray(o.phones) ? o.phones : [];
    const phoneMatch = phonesList.includes(cleanPhone);
    const nameMatch = String(o.office_name || '').trim() === cleanName;
    return phoneMatch || (nameMatch && phoneMatch);
  });

  if (matched) return matched.id;

  const { data: created } = await sb
    .from('cooperating_offices')
    .insert({
      office_name: cleanName,
      contact_person: cleanName,
      phones: [cleanPhone],
      covered_areas: [governorate, area].filter(Boolean),
      default_commission_split: 50,
      notes: 'تمت الإضافة تلقائياً من شاشة العقار (غير مباشر)',
      created_by: userId,
    })
    .select('id')
    .single();
  return created?.id || null;
}

// ---------- Health ----------
app.get('/api/health', (_, res) => {
  res.json({ status: 'ok', runtime: 'vercel-supabase', system: 'فيلا لأعمال السمسرة' });
});

// ---------- Auth & Users ----------
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });

    const sb = getSupabase();
    const { data: user, error } = await sb.from('users').select('*').eq('username', String(username).trim()).maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
      return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }
    if (!user.is_active) return res.status(403).json({ error: 'هذا الحساب معطل، يرجى مراجعة المدير العام' });

    if (user.two_factor_enabled && user.two_factor_secret) {
      const code = String(req.body?.totp_code || '').trim();
      if (!code) return res.status(200).json({ requires_2fa: true, message: 'يرجى إدخال رمز التحقق بخطوتين (6 أرقام)' });
      const valid = verifyTotp(user.two_factor_secret, code);
      if (!valid) return res.status(401).json({ error: 'رمز التحقق بخطوتين غير صحيح' });
    }

    await sb.from('users').update({ last_login_at: new Date().toISOString() }).eq('id', user.id);
    let roleRow = null;
    if (user.internal_role_id) {
      const { data: r } = await sb.from('internal_job_roles').select('*').eq('id', user.internal_role_id).maybeSingle();
      roleRow = r;
    }

    res.json({
      token: signToken(user),
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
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
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: { ...req.user, can_view_owner_details: Boolean(req.user.can_view_owner_details) } });
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const { new_password } = req.body || {};
  if (!new_password || String(new_password).length < 6) {
    return res.status(400).json({ error: 'كلمة المرور الجديدة يجب ألا تقل عن 6 خانات' });
  }
  const sb = getSupabase();
  await sb.from('users').update({
    password_hash: bcrypt.hashSync(String(new_password), 10),
    must_change_password: false,
  }).eq('id', req.user.id);
  res.json({ message: 'تم تغيير كلمة المرور بنجاح' });
});

app.post('/api/auth/2fa/setup', requireAuth, requireAdmin, async (req, res) => {
  const secret = crypto.randomBytes(10).toString('hex').toUpperCase();
  const sb = getSupabase();
  await sb.from('users').update({ two_factor_secret: secret, two_factor_enabled: true }).eq('id', req.user.id);
  res.json({ secret, message: 'تم تفعيل التحقق بخطوتين لحساب المدير العام' });
});

app.post('/api/auth/2fa/disable', requireAuth, requireAdmin, async (req, res) => {
  const sb = getSupabase();
  await sb.from('users').update({ two_factor_enabled: false }).eq('id', req.user.id);
  res.json({ message: 'تم تعطيل التحقق بخطوتين' });
});

app.get('/api/auth/users', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('users').select('id, username, full_name, role, phone, can_view_owner_details, is_active, created_at').order('id');
  res.json(data || []);
});

app.post('/api/auth/users', requireAuth, requireAdmin, async (req, res) => {
  const { username, password, full_name, role = 'employee', phone = '', can_view_owner_details = false } = req.body || {};
  if (!username || !password || !full_name) return res.status(400).json({ error: 'البيانات المطلوبة ناقصة' });
  const sb = getSupabase();
  const { data, error } = await sb
    .from('users')
    .insert({
      username: username.trim(),
      password_hash: bcrypt.hashSync(String(password), 10),
      full_name: full_name.trim(),
      role,
      phone,
      can_view_owner_details: Boolean(can_view_owner_details),
      is_active: true,
    })
    .select('id')
    .single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ id: data.id, message: 'تم إضافة الموظف بنجاح' });
});

app.patch('/api/auth/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const sb = getSupabase();
  const updates = {};
  const { full_name, role, phone, can_view_owner_details, is_active, password } = req.body || {};
  if (full_name !== undefined) updates.full_name = full_name;
  if (role !== undefined) updates.role = role;
  if (phone !== undefined) updates.phone = phone;
  if (can_view_owner_details !== undefined) updates.can_view_owner_details = Boolean(can_view_owner_details);
  if (is_active !== undefined) updates.is_active = Boolean(is_active);
  if (password) updates.password_hash = bcrypt.hashSync(String(password), 10);

  await sb.from('users').update(updates).eq('id', Number(req.params.id));
  res.json({ message: 'تم تحديث بيانات المستخدم' });
});

// ---------- Properties ----------
app.get('/api/properties/check-duplicate', requireAuth, async (req, res) => {
  const { governorate, area, block, plot_number, exclude_id } = req.query;
  if (!governorate || !area || !block || !plot_number) return res.json({ has_duplicate: false, duplicates: [] });
  const sb = getSupabase();
  let q = sb
    .from('properties')
    .select('id, property_code, is_draft, operation_type, property_type, governorate, area, block, plot_number')
    .eq('governorate', String(governorate).trim())
    .eq('area', String(area).trim())
    .eq('block', String(block).trim())
    .eq('plot_number', String(plot_number).trim());
  if (exclude_id) q = q.neq('id', Number(exclude_id));
  const { data } = await q;
  res.json({ has_duplicate: (data || []).length > 0, duplicates: data || [] });
});

app.get('/api/properties', requireAuth, async (req, res) => {
  const { is_draft = '0', search = '', operation_type = '', property_type = '', governorate = '', area = '', followup_status = '' } = req.query;
  const sb = getSupabase();
  let q = sb
    .from('properties')
    .select(`*, users!properties_created_by_fkey(full_name), clients(full_name, phone), cooperating_offices(office_name)`)
    .eq('is_draft', is_draft === '1')
    .order('updated_at', { ascending: false });

  if (operation_type) q = q.eq('operation_type', operation_type);
  if (property_type) q = q.eq('property_type', property_type);
  if (governorate) q = q.eq('governorate', governorate);
  if (area) q = q.eq('area', area);
  if (followup_status) q = q.eq('followup_status', followup_status);

  const { data, error } = await q;
  if (error) return res.status(500).json({ error: error.message });

  let rows = (data || []).map((r) => {
    const daysSince = Math.floor((Date.now() - new Date(r.last_followup_at).getTime()) / 86400000);
    return maskPropertyOwner({
      ...r,
      created_by_name: r.users?.full_name || '',
      owner_client_name: r.clients?.full_name || '',
      owner_client_phone: r.clients?.phone || '',
      cooperating_office_name: r.cooperating_offices?.office_name || '',
      days_since_followup: daysSince,
    }, req.user);
  });

  if (search && String(search).trim()) {
    const term = String(search).trim().toLowerCase();
    rows = rows.filter((r) =>
      [r.property_code, r.governorate, r.area, r.block, r.plot_number, r.notes]
        .some((v) => String(v || '').toLowerCase().includes(term))
    );
  }

  res.json(rows);
});

app.get('/api/properties/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const sb = getSupabase();
  const { data: row, error } = await sb
    .from('properties')
    .select(`*, users!properties_created_by_fkey(full_name), clients(full_name, phone), cooperating_offices(office_name, contact_person, phones)`)
    .eq('id', id)
    .maybeSingle();

  if (error || !row) return res.status(404).json({ error: 'العقار غير موجود' });

  const [{ data: offers }, { data: income_units }, { data: media }, { data: documents }] = await Promise.all([
    sb.from('property_offers').select('*').eq('property_id', id).order('offer_date', { ascending: false }),
    sb.from('property_income_units').select('*').eq('property_id', id).order('id'),
    sb.from('property_media').select('*').eq('property_id', id).order('sort_order'),
    sb.from('property_documents').select('*').eq('property_id', id).order('created_at', { ascending: false }),
  ]);

  const enriched = maskPropertyOwner({
    ...row,
    created_by_name: row.users?.full_name || '',
    owner_client_name: row.clients?.full_name || '',
    owner_client_phone: row.clients?.phone || '',
    cooperating_office_name: row.cooperating_offices?.office_name || '',
  }, req.user);

  enriched.offers = offers || [];
  enriched.income_units = income_units || [];
  enriched.media = media || [];
  enriched.documents = documents || [];
  enriched.whatsapp_message = await generateWhatsappMessage(sb, enriched);

  res.json(enriched);
});

app.post('/api/properties', requireAuth, async (req, res) => {
  const body = req.body || {};
  const isDraft = Boolean(body.is_draft);
  const errors = validatePropertyPayload(body, isDraft);
  if (errors.length > 0) return res.status(400).json({ error: errors[0], errors });

  const sb = getSupabase();

  if (body.block && body.plot_number && !body.confirm_duplicate) {
    const { data: dups } = await sb
      .from('properties')
      .select('id, property_code')
      .eq('governorate', body.governorate)
      .eq('area', body.area)
      .eq('block', String(body.block).trim())
      .eq('plot_number', String(body.plot_number).trim());
    if ((dups || []).length > 0) {
      return res.status(409).json({ error: 'تنبيه: يوجد عقار مسجل مسبقاً بنفس العنوان', duplicates: dups, requires_confirmation: true });
    }
  }

  const incomeUnits = Array.isArray(body.income_units) ? body.income_units : [];
  const incomeMetrics = ['investment_building', 'commercial_building', 'commercial_complex'].includes(body.property_type)
    ? calculateIncomeMetrics(incomeUnits, body.asking_price)
    : { monthly_income: 0, annual_income: 0, roi_percent: 0 };

  let resolvedCoopOfficeId = body.cooperating_office_id ? Number(body.cooperating_office_id) : null;
  if (body.source_type === 'cooperating_office' && body.coop_broker_name && body.coop_broker_phone) {
    resolvedCoopOfficeId = await resolveOrCreateCooperatingOffice(sb, {
      name: body.coop_broker_name,
      phone: body.coop_broker_phone,
      governorate: body.governorate,
      area: body.area,
      userId: req.user.id,
    });
  }

  let assignedCode = null;
  if (!isDraft) {
    assignedCode = body.property_code && req.user.role === 'admin'
      ? body.property_code.trim()
      : await generateNextPropertyCode(sb, body.property_type);
  }

  const { data: created, error } = await sb
    .from('properties')
    .insert({
      property_code: assignedCode,
      is_draft: isDraft,
      operation_type: body.operation_type,
      property_type: body.property_type,
      governorate: body.governorate,
      area: body.area,
      block: body.block || '',
      street: body.street || '',
      avenue: body.avenue || '',
      plot_number: body.plot_number || '',
      map_url: body.map_url || '',
      kuwait_finder_url: body.kuwait_finder_url || '',
      paci_number: body.paci_number || '',
      area_sqm: body.area_sqm ? Number(body.area_sqm) : null,
      dimensions: body.dimensions || '',
      frontage: body.frontage || '',
      land_depth: body.land_depth || '',
      setback: body.setback || '',
      land_shape: body.land_shape || 'مستطيلة',
      site_nature: body.site_nature || '',
      site_nature_details: body.site_nature_details || '',
      general_specs: body.general_specs || {},
      technical_specs: body.technical_specs || {},
      sale_method: body.sale_method || 'fixed_price',
      asking_price: body.asking_price ? Number(body.asking_price) : null,
      current_offer_price: body.current_offer_price ? Number(body.current_offer_price) : null,
      monthly_income: incomeMetrics.monthly_income,
      annual_income: incomeMetrics.annual_income,
      roi_percent: incomeMetrics.roi_percent,
      source_type: ['direct_office', 'direct_owner', 'cooperating_office', 'external_broker'].includes(body.source_type) ? body.source_type : 'direct_office',
      owner_client_id: body.owner_client_id ? Number(body.owner_client_id) : null,
      owner_name_override: body.owner_name_override || '',
      owner_phone_override: body.owner_phone_override || '',
      hide_owner_from_staff: Boolean(body.hide_owner_from_staff),
      cooperating_office_id: resolvedCoopOfficeId,
      office_commission_agreement: body.office_commission_agreement || '',
      notes: body.notes || '',
      public_description: body.public_description || '',
      created_by: req.user.id,
      next_followup_date: body.next_followup_date || null,
      followup_status: body.followup_status || 'available',
    })
    .select('id')
    .single();

  if (error) {
    const msg = String(error.message || '');
    if (msg.includes('properties_source_type_check')) return res.status(400).json({ error: 'نوع مصدر العقار غير صالح؛ يرجى اختيار مصدر مباشر أو مكتب متعاون أو وسيط خارجي' });
    if (msg.includes('duplicate key') || msg.includes('unique')) return res.status(409).json({ error: 'رقم العقار مسجل مسبقاً في النظام' });
    return res.status(400).json({ error: 'تعذر حفظ بيانات العقار، يرجى مراجعة الحقول المطلوبة والمحاولة مرة أخرى' });
  }

  if (incomeUnits.length > 0) {
    await sb.from('property_income_units').insert(
      incomeUnits.map((u) => ({
        property_id: created.id,
        unit_category: u.unit_category || 'apartment_model',
        model_name: u.model_name || 'نموذج',
        unit_count: Number(u.unit_count) || 1,
        monthly_rent: Number(u.monthly_rent) || 0,
      }))
    );
  }

  if (body.current_offer_price && Number(body.current_offer_price) > 0) {
    await sb.from('property_offers').insert({
      property_id: created.id,
      offer_amount: Number(body.current_offer_price),
      offer_date: new Date().toISOString().slice(0, 10),
      bidder_name: 'سوم عند الإدخال',
      notes: 'تم تسجيله عند إدخال العقار',
      recorded_by: req.user.id,
    });
  }

  await syncMatchesSupabase(sb);

  res.status(201).json({
    id: created.id,
    property_code: assignedCode,
    is_draft: isDraft,
    message: isDraft ? 'تم حفظ المسودة بنجاح (بدون إصدار رمز عقار)' : `تم اعتماد العقار بنجاح بالرمز ${assignedCode}`,
  });
});

app.put('/api/properties/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const sb = getSupabase();
  const { data: existing } = await sb.from('properties').select('*').eq('id', id).maybeSingle();
  if (!existing) return res.status(404).json({ error: 'العقار غير موجود' });
  if (req.user.role !== 'admin' && existing.created_by !== req.user.id) {
    return res.status(403).json({ error: 'يمكنك تعديل العقارات التي قمت بإدخالها فقط' });
  }

  const body = req.body || {};
  const isDraft = body.is_draft !== undefined ? Boolean(body.is_draft) : Boolean(existing.is_draft);
  if (body.property_code !== undefined && body.property_code !== existing.property_code && existing.property_code !== null && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'تعديل رمز العقار متاح للمدير العام فقط' });
  }

  const errors = validatePropertyPayload(body, isDraft);
  if (errors.length > 0) return res.status(400).json({ error: errors[0], errors });

  const incomeUnits = Array.isArray(body.income_units) ? body.income_units : [];
  const incomeMetrics = ['investment_building', 'commercial_building', 'commercial_complex'].includes(body.property_type)
    ? calculateIncomeMetrics(incomeUnits, body.asking_price)
    : { monthly_income: 0, annual_income: 0, roi_percent: 0 };

  let resolvedCoopOfficeId = body.cooperating_office_id ? Number(body.cooperating_office_id) : null;
  if (body.source_type === 'cooperating_office' && body.coop_broker_name && body.coop_broker_phone) {
    resolvedCoopOfficeId = await resolveOrCreateCooperatingOffice(sb, {
      name: body.coop_broker_name,
      phone: body.coop_broker_phone,
      governorate: body.governorate,
      area: body.area,
      userId: req.user.id,
    });
  }

  let nextCode = existing.property_code;
  if (!isDraft && !existing.property_code) {
    nextCode = await generateNextPropertyCode(sb, body.property_type);
  } else if (!isDraft && req.user.role === 'admin' && body.property_code && body.property_code.trim() !== existing.property_code) {
    nextCode = body.property_code.trim();
  }

  const { error } = await sb.from('properties').update({
    property_code: isDraft ? null : nextCode,
    is_draft: isDraft,
    operation_type: body.operation_type,
    property_type: body.property_type,
    governorate: body.governorate,
    area: body.area,
    block: body.block || '',
    street: body.street || '',
    avenue: body.avenue || '',
    plot_number: body.plot_number || '',
    map_url: body.map_url || '',
    kuwait_finder_url: body.kuwait_finder_url || '',
    paci_number: body.paci_number || '',
    area_sqm: body.area_sqm ? Number(body.area_sqm) : null,
    dimensions: body.dimensions || '',
    frontage: body.frontage || '',
    land_depth: body.land_depth || '',
    setback: body.setback || '',
    land_shape: body.land_shape || 'مستطيلة',
    site_nature: body.site_nature || '',
    site_nature_details: body.site_nature_details || '',
    general_specs: body.general_specs || {},
    technical_specs: body.technical_specs || {},
    sale_method: body.sale_method || 'fixed_price',
    asking_price: body.asking_price ? Number(body.asking_price) : null,
    current_offer_price: body.current_offer_price ? Number(body.current_offer_price) : null,
    monthly_income: incomeMetrics.monthly_income,
    annual_income: incomeMetrics.annual_income,
    roi_percent: incomeMetrics.roi_percent,
    source_type: ['direct_office', 'direct_owner', 'cooperating_office', 'external_broker'].includes(body.source_type) ? body.source_type : (existing.source_type || 'direct_office'),
    owner_client_id: body.owner_client_id ? Number(body.owner_client_id) : null,
    owner_name_override: body.owner_name_override || '',
    owner_phone_override: body.owner_phone_override || '',
    hide_owner_from_staff: body.hide_owner_from_staff !== undefined ? Boolean(body.hide_owner_from_staff) : existing.hide_owner_from_staff,
    cooperating_office_id: resolvedCoopOfficeId,
    office_commission_agreement: body.office_commission_agreement || '',
    notes: body.notes || '',
    public_description: body.public_description || '',
    updated_at: new Date().toISOString(),
    last_followup_at: new Date().toISOString(),
    next_followup_date: body.next_followup_date || null,
    followup_status: body.followup_status || existing.followup_status,
  }).eq('id', id);

  if (error) {
    const msg = String(error.message || '');
    if (msg.includes('properties_source_type_check')) return res.status(400).json({ error: 'نوع مصدر العقار غير صالح؛ يرجى اختيار مصدر مباشر أو مكتب متعاون أو وسيط خارجي' });
    return res.status(400).json({ error: 'تعذر تحديث بيانات العقار، يرجى مراجعة الحقول المطلوبة' });
  }

  if (Array.isArray(body.income_units)) {
    await sb.from('property_income_units').delete().eq('property_id', id);
    if (incomeUnits.length > 0) {
      await sb.from('property_income_units').insert(
        incomeUnits.map((u) => ({
          property_id: id,
          unit_category: u.unit_category || 'apartment_model',
          model_name: u.model_name || 'نموذج',
          unit_count: Number(u.unit_count) || 1,
          monthly_rent: Number(u.monthly_rent) || 0,
        }))
      );
    }
  }

  await syncMatchesSupabase(sb);

  res.json({ id, property_code: isDraft ? null : nextCode, message: isDraft ? 'تم تحديث المسودة' : `تم حفظ التعديلات بنجاح (${nextCode})` });
});

app.post('/api/properties/:id/offers', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const { offer_amount, offer_date, bidder_name = '', bidder_phone = '', notes = '' } = req.body || {};
  if (!offer_amount || Number(offer_amount) <= 0) return res.status(400).json({ error: 'يرجى إدخال قيمة سوم صحيحة' });
  const sb = getSupabase();
  await sb.from('property_offers').insert({
    property_id: id,
    offer_amount: Number(offer_amount),
    offer_date: offer_date || new Date().toISOString().slice(0, 10),
    bidder_name,
    bidder_phone,
    notes,
    recorded_by: req.user.id,
  });
  await sb.from('properties').update({
    current_offer_price: Number(offer_amount),
    last_followup_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  res.status(201).json({ message: 'تم تسجيل السوم وتحديث السوم الحالي' });
});

app.post('/api/properties/:id/media', requireAuth, uploadMem.array('files', 10), async (req, res) => {
  const id = Number(req.params.id);
  const sb = getSupabase();
  const mediaCategory = req.body?.media_category === 'floorplan' ? 'floorplan' : 'photo';
  const uploaded = [];
  for (const file of req.files || []) {
    const isVideo = file.mimetype.startsWith('video/');
    const dataUri = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
    const { data } = await sb
      .from('property_media')
      .insert({
        property_id: id,
        media_type: isVideo ? 'video' : 'image',
        media_category: mediaCategory,
        file_path: dataUri,
        file_name: file.originalname,
      })
      .select('id, file_path, media_type, media_category, file_name')
      .single();
    if (data) uploaded.push(data);
  }
  res.status(201).json({ uploaded });
});

app.post('/api/properties/:id/documents', requireAuth, uploadMem.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'يرجى إرفاق ملف' });
  const sb = getSupabase();
  const dataUri = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  const { data } = await sb
    .from('property_documents')
    .insert({
      property_id: Number(req.params.id),
      doc_type: req.body?.doc_type || 'other',
      title: req.body?.title || req.file.originalname,
      file_path: dataUri,
      file_name: req.file.originalname,
      uploaded_by: req.user.id,
    })
    .select('id, file_path, title')
    .single();
  res.status(201).json(data);
});

app.delete('/api/properties/:id', requireAuth, async (req, res) => {
  const sb = getSupabase();
  await sb.from('properties').delete().eq('id', Number(req.params.id));
  res.json({ message: 'تم حذف العقار بنجاح' });
});

// ---------- Clients & Smart Matching ----------
app.get('/api/clients', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('clients').select('*').order('updated_at', { ascending: false });
  res.json(data || []);
});

app.get('/api/clients/requests/all', requireAuth, async (req, res) => {
  const sb = getSupabase();
  const [{ data: reqs }, { data: props }] = await Promise.all([
    sb.from('client_requests').select('*, clients(full_name, phone)').order('id', { ascending: false }),
    sb.from('properties').select('*').eq('is_draft', false).in('followup_status', ['available', 'negotiating']),
  ]);

  const enriched = (reqs || []).map((r) => {
    const targetOp = r.operation_type === 'buy' ? 'sale' : r.operation_type;
    const prefGovs = r.preferred_governorates || [];
    const prefAreas = r.preferred_areas || [];
    const matches = (props || [])
      .filter((p) => p.operation_type === targetOp && p.property_type === r.property_type)
      .filter((p) => prefGovs.length === 0 || prefGovs.includes(p.governorate))
      .filter((p) => !r.budget_max || !p.asking_price || Number(p.asking_price) <= Number(r.budget_max) * 1.1)
      .map((p) => maskPropertyOwner({
        ...p,
        match_score: prefAreas.includes(p.area) ? 95 : 80,
        match_reasons: ['تطابق نوع العملية ونوع العقار', `المحافظة: ${p.governorate}`],
      }, req.user));
    return {
      ...r,
      client_name: r.clients?.full_name || '',
      client_phone: r.clients?.phone || '',
      matches_count: matches.length,
      matches,
    };
  });
  res.json(enriched);
});

app.get('/api/clients/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const sb = getSupabase();
  const { data: client } = await sb.from('clients').select('*').eq('id', id).maybeSingle();
  if (!client) return res.status(404).json({ error: 'العميل غير موجود' });
  const { data: comms } = await sb.from('client_communications').select('*, users(full_name)').eq('client_id', id).order('contact_date', { ascending: false });
  res.json({
    ...client,
    communications: (comms || []).map((c) => ({ ...c, user_name: c.users?.full_name || '' })),
  });
});

app.post('/api/clients', requireAuth, async (req, res) => {
  const body = req.body || {};
  if (!isValidName(body.full_name)) return res.status(400).json({ error: 'اسم العميل مطلوب ويجب ألا يقل عن حرفين' });
  if (!isValidKuwaitPhone(body.phone)) return res.status(400).json({ error: 'رقم هاتف العميل يجب أن يتكون من 8 أرقام فقط بدون أحرف' });
  if (!isWholeKwdAmount(body.budget_min) || !isWholeKwdAmount(body.budget_max)) {
    return res.status(400).json({ error: 'الميزانية يجب أن تكون بالدينار الكويتي الصحيح بدون أفلاس' });
  }
  const sb = getSupabase();
  const { data, error } = await sb.from('clients').insert({
    full_name: body.full_name.trim(),
    civil_id: body.civil_id || '',
    phone: body.phone.trim(),
    secondary_phone: body.secondary_phone || '',
    address: body.address || '',
    client_type: body.client_type || 'both',
    budget_min: body.budget_min ? Number(body.budget_min) : null,
    budget_max: body.budget_max ? Number(body.budget_max) : null,
    notes: body.notes || '',
    created_by: req.user.id,
  }).select('id').single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ id: data.id, message: 'تم إضافة العميل بنجاح' });
});

app.put('/api/clients/:id', requireAuth, async (req, res) => {
  const body = req.body || {};
  if (!isValidName(body.full_name)) return res.status(400).json({ error: 'اسم العميل مطلوب ويجب ألا يقل عن حرفين' });
  if (!isValidKuwaitPhone(body.phone)) return res.status(400).json({ error: 'رقم هاتف العميل يجب أن يتكون من 8 أرقام فقط بدون أحرف' });
  if (!isWholeKwdAmount(body.budget_min) || !isWholeKwdAmount(body.budget_max)) {
    return res.status(400).json({ error: 'الميزانية يجب أن تكون بالدينار الكويتي الصحيح بدون أفلاس' });
  }
  const sb = getSupabase();
  const { error } = await sb.from('clients').update({
    full_name: body.full_name.trim(),
    phone: body.phone.trim(),
    address: body.address || '',
    client_type: body.client_type || 'both',
    budget_min: body.budget_min ? Number(body.budget_min) : null,
    budget_max: body.budget_max ? Number(body.budget_max) : null,
    notes: body.notes || '',
    updated_at: new Date().toISOString(),
  }).eq('id', Number(req.params.id));
  if (error) return res.status(400).json({ error: error.message });
  res.json({ message: 'تم تحديث بيانات العميل' });
});

app.delete('/api/clients/:id', requireAuth, async (req, res) => {
  const sb = getSupabase();
  await sb.from('clients').delete().eq('id', Number(req.params.id));
  res.json({ message: 'تم حذف ملف العميل بنجاح' });
});

app.post('/api/clients/:id/communications', requireAuth, async (req, res) => {
  const { channel = 'call', summary, contact_date } = req.body || {};
  if (!summary) return res.status(400).json({ error: 'يرجى إدخال ملخص التواصل' });
  const sb = getSupabase();
  await sb.from('client_communications').insert({
    client_id: Number(req.params.id),
    user_id: req.user.id,
    contact_date: contact_date || new Date().toISOString().slice(0, 10),
    channel,
    summary,
  });
  res.status(201).json({ message: 'تم تسجيل التواصل' });
});

app.post('/api/clients/requests', requireAuth, async (req, res) => {
  const body = req.body || {};
  const sb = getSupabase();
  const { data: existingReq } = await sb
    .from('client_requests')
    .select('id')
    .eq('client_id', Number(body.client_id))
    .maybeSingle();
  if (existingReq) {
    return res.status(409).json({ error: 'هذا العميل لديه طلب مسجل مسبقاً. يرجى تعديل طلبه الحالي بدلاً من إضافة طلب جديد.' });
  }
  const preferredAreas = Array.isArray(body.preferred_areas) ? body.preferred_areas.slice(0, 10) : [];
  const { data, error } = await sb.from('client_requests').insert({
    client_id: Number(body.client_id),
    operation_type: body.operation_type,
    property_type: body.property_type,
    preferred_governorates: body.preferred_governorates || [],
    preferred_areas: preferredAreas,
    budget_min: body.budget_min ? Number(body.budget_min) : null,
    budget_max: body.budget_max ? Number(body.budget_max) : null,
    min_area_sqm: body.min_area_sqm ? Number(body.min_area_sqm) : null,
    notes: body.notes || '',
    status: 'active',
    created_by: req.user.id,
  }).select('id').single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ id: data.id, message: 'تم حفظ الطلب بنجاح' });
});

app.put('/api/clients/requests/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const body = req.body || {};
  const sb = getSupabase();
  const preferredAreas = Array.isArray(body.preferred_areas) ? body.preferred_areas.slice(0, 10) : [];
  const updates = {
    client_id: Number(body.client_id),
    operation_type: body.operation_type,
    property_type: body.property_type,
    preferred_governorates: body.preferred_governorates || [],
    preferred_areas: preferredAreas,
    budget_min: body.budget_min ? Number(body.budget_min) : null,
    budget_max: body.budget_max ? Number(body.budget_max) : null,
    min_area_sqm: body.min_area_sqm ? Number(body.min_area_sqm) : null,
    notes: body.notes || '',
  };
  if (['active', 'matched', 'closed'].includes(body.status)) updates.status = body.status;

  const { error } = await sb.from('client_requests').update(updates).eq('id', id);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ id, message: 'تم تحديث الطلب بنجاح' });
});

app.delete('/api/clients/requests/:id', requireAuth, async (req, res) => {
  const sb = getSupabase();
  await sb.from('client_requests').delete().eq('id', Number(req.params.id));
  res.json({ message: 'تم حذف الطلب بنجاح' });
});

// ---------- Offices & Deals ----------
app.get('/api/offices', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const [{ data: offices }, { data: props }] = await Promise.all([
    sb.from('cooperating_offices').select('*').order('id', { ascending: false }),
    sb.from('properties').select('cooperating_office_id').eq('is_draft', false).not('cooperating_office_id', 'is', null),
  ]);
  const counts = {};
  for (const p of props || []) {
    counts[p.cooperating_office_id] = (counts[p.cooperating_office_id] || 0) + 1;
  }
  res.json((offices || []).map((o) => ({
    ...o,
    shared_properties_count: counts[o.id] || 0,
  })));
});

app.post('/api/offices', requireAuth, async (req, res) => {
  const { office_name, contact_person, phones, covered_areas, default_commission_split = 50, notes = '' } = req.body || {};
  if (!isValidName(office_name) || !isValidName(contact_person)) return res.status(400).json({ error: 'اسم المكتب والوسيط مطلوبان' });
  const sb = getSupabase();
  const phonesArr = Array.isArray(phones) ? phones : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (phonesArr.length === 0 || phonesArr.some((p) => !isValidKuwaitPhone(p))) {
    return res.status(400).json({ error: 'رقم هاتف المكتب المتعاون يجب أن يتكون من 8 أرقام فقط بدون أحرف' });
  }
  const { data: existingOffices } = await sb.from('cooperating_offices').select('id, office_name, phones');
  const duplicate = (existingOffices || []).find((o) => {
    const list = Array.isArray(o.phones) ? o.phones : [];
    return phonesArr.some((p) => list.includes(p));
  });
  if (duplicate) {
    return res.status(409).json({ error: `هذا المكتب/الوسيط مسجل مسبقاً برقم الهاتف (${duplicate.office_name})` });
  }
  const areasArr = Array.isArray(covered_areas) ? covered_areas : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);
  const { data, error } = await sb.from('cooperating_offices').insert({
    office_name: office_name.trim(),
    contact_person: contact_person.trim(),
    phones: phonesArr,
    covered_areas: areasArr,
    default_commission_split: Number(default_commission_split) || 50,
    notes,
    created_by: req.user.id,
  }).select('id').single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ id: data.id, message: 'تم إضافة المكتب المتعاون' });
});

app.put('/api/offices/:id', requireAuth, async (req, res) => {
  const { office_name, contact_person, phones, covered_areas, default_commission_split = 50, notes = '' } = req.body || {};
  if (!isValidName(office_name) || !isValidName(contact_person)) {
    return res.status(400).json({ error: 'اسم المكتب والوسيط مطلوبان (لا يقل كل منهما عن حرفين)' });
  }
  const sb = getSupabase();
  const phonesArr = Array.isArray(phones) ? phones : String(phones || '').split(',').map((s) => s.trim()).filter(Boolean);
  const areasArr = Array.isArray(covered_areas) ? covered_areas : String(covered_areas || '').split(',').map((s) => s.trim()).filter(Boolean);
  await sb.from('cooperating_offices').update({
    office_name: office_name.trim(),
    contact_person: contact_person.trim(),
    phones: phonesArr,
    covered_areas: areasArr,
    default_commission_split: Number(default_commission_split) || 50,
    notes,
  }).eq('id', Number(req.params.id));
  res.json({ message: 'تم تحديث بيانات المكتب المتعاون' });
});

app.delete('/api/offices/:id', requireAuth, async (req, res) => {
  const sb = getSupabase();
  await sb.from('cooperating_offices').delete().eq('id', Number(req.params.id));
  res.json({ message: 'تم حذف المكتب المتعاون' });
});

app.get('/api/deals', requireAuth, async (req, res) => {
  const sb = getSupabase();
  const isAdmin = req.user.role === 'admin';
  let q = sb
    .from('deals')
    .select('*, properties(property_code, governorate, area, property_type), clients(full_name), cooperating_offices(office_name), users(full_name)')
    .order('deal_date', { ascending: false });
  if (!isAdmin) q = q.eq('employee_id', req.user.id);
  const { data } = await q;
  res.json((data || []).map((d) => ({
    ...d,
    office_share: isAdmin ? d.office_share : null,
    cooperating_office_share: isAdmin ? d.cooperating_office_share : null,
    property_code: d.properties?.property_code || '',
    area: d.properties?.area || '',
    client_name: d.clients?.full_name || '',
    cooperating_office_name: d.cooperating_offices?.office_name || '',
    employee_name: d.users?.full_name || '',
  })));
});

app.post('/api/deals', requireAuth, async (req, res) => {
  const body = req.body || {};
  const sb = getSupabase();
  const dealValue = Number(body.deal_value);
  const commissionRate = Number(body.commission_rate ?? 1.0);
  const totalCommission = Number(((dealValue * commissionRate) / 100).toFixed(3));
  const coopSplit = body.cooperating_office_id ? Number(body.cooperating_office_split_percent ?? 50) : 0;
  const coopShare = Number(((totalCommission * coopSplit) / 100).toFixed(3));
  const netForVilla = totalCommission - coopShare;
  const officeShare = Number((netForVilla * 0.5).toFixed(3));
  const employeeShare = Number((netForVilla - officeShare).toFixed(3));

  const { count } = await sb.from('deals').select('id', { count: 'exact', head: true });
  const dealNumber = `DEAL-${new Date().getFullYear()}-${String((count || 0) + 1).padStart(3, '0')}`;

  const { data, error } = await sb.from('deals').insert({
    deal_number: dealNumber,
    property_id: Number(body.property_id),
    client_id: Number(body.client_id),
    cooperating_office_id: body.cooperating_office_id ? Number(body.cooperating_office_id) : null,
    employee_id: req.user.id,
    deal_type: body.deal_type || 'sale',
    deal_value: dealValue,
    commission_rate: commissionRate,
    total_commission: totalCommission,
    office_share: officeShare,
    employee_share: employeeShare,
    cooperating_office_share: coopShare,
    commission_status: body.commission_status || 'pending',
    deal_date: body.deal_date || new Date().toISOString().slice(0, 10),
    notes: body.notes || '',
  }).select('id').single();

  if (error) return res.status(400).json({ error: error.message });
  if (body.mark_property_closed) {
    await sb.from('properties').update({ followup_status: body.deal_type === 'rent' ? 'rented' : 'sold' }).eq('id', Number(body.property_id));
    await syncMatchesSupabase(sb);
  }
  res.status(201).json({ id: data.id, deal_number: dealNumber, message: `تم تسجيل الصفقة ${dealNumber}` });
});

app.patch('/api/deals/:id/status', requireAuth, requireAdmin, async (req, res) => {
  const sb = getSupabase();
  await sb.from('deals').update({ commission_status: req.body?.commission_status }).eq('id', Number(req.params.id));
  res.json({ message: 'تم تحديث حالة العمولة' });
});

app.patch('/api/deals/:id/approve', requireAuth, requireAdmin, async (req, res) => {
  const sb = getSupabase();
  const approval_status = req.body?.approval_status || 'approved';
  await sb.from('deals').update({
    approval_status,
    approved_by: req.user.id,
    approved_at: new Date().toISOString(),
  }).eq('id', Number(req.params.id));
  res.json({ message: approval_status === 'approved' ? 'تم اعتماد الصفقة من المدير العام' : 'تم تحديث حالة الاعتماد' });
});

app.put('/api/deals/:id', requireAuth, async (req, res) => {
  const body = req.body || {};
  const sb = getSupabase();
  const dealValue = Number(body.deal_value);
  const commissionRate = Number(body.commission_rate ?? 1.0);
  const totalCommission = Number(((dealValue * commissionRate) / 100).toFixed(3));
  const coopSplit = body.cooperating_office_id ? Number(body.cooperating_office_split_percent ?? 50) : 0;
  const coopShare = Number(((totalCommission * coopSplit) / 100).toFixed(3));
  const netForVilla = totalCommission - coopShare;
  const officeShare = Number((netForVilla * 0.5).toFixed(3));
  const employeeShare = Number((netForVilla - officeShare).toFixed(3));

  await sb.from('deals').update({
    property_id: Number(body.property_id),
    client_id: Number(body.client_id),
    cooperating_office_id: body.cooperating_office_id ? Number(body.cooperating_office_id) : null,
    deal_type: body.deal_type || 'sale',
    deal_value: dealValue,
    commission_rate: commissionRate,
    total_commission: totalCommission,
    office_share: officeShare,
    employee_share: employeeShare,
    cooperating_office_share: coopShare,
    notes: body.notes || '',
  }).eq('id', Number(req.params.id));
  res.json({ message: 'تم تحديث بيانات الصفقة وحساب العمولات' });
});

app.delete('/api/deals/:id', requireAuth, async (req, res) => {
  const sb = getSupabase();
  await sb.from('deals').delete().eq('id', Number(req.params.id));
  res.json({ message: 'تم حذف الصفقة بنجاح' });
});

// ---------- Reports, Alerts & Settings ----------
app.get('/api/reports/dashboard', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const staleDays = parseInt(await getSetting(sb, 'stale_alert_days', '30'), 10) || 30;
  const [{ data: props }, { data: clients }, { data: reqs }, { data: deals }, { data: appts }] = await Promise.all([
    sb.from('properties').select('id, property_code, is_draft, property_type, governorate, area, last_followup_at, followup_status, users!properties_created_by_fkey(full_name)'),
    sb.from('clients').select('id', { count: 'exact', head: true }),
    sb.from('client_requests').select('id').eq('status', 'active'),
    sb.from('deals').select('total_commission, commission_status'),
    sb.from('appointments').select('*').eq('status', 'pending').order('scheduled_at').limit(15),
  ]);

  const activeProps = (props || []).filter((p) => !p.is_draft);
  const draftProps = (props || []).filter((p) => p.is_draft);
  const staleProperties = activeProps
    .filter((p) => ['available', 'negotiating', 'reserved'].includes(p.followup_status))
    .map((p) => ({
      ...p,
      created_by_name: p.users?.full_name || '',
      days_since_followup: Math.floor((Date.now() - new Date(p.last_followup_at).getTime()) / 86400000),
    }))
    .filter((p) => p.days_since_followup >= staleDays);

  const totalComm = (deals || []).reduce((s, d) => s + Number(d.total_commission || 0), 0);
  const collectedComm = (deals || []).filter((d) => d.commission_status === 'collected').reduce((s, d) => s + Number(d.total_commission || 0), 0);

  res.json({
    summary: {
      active_properties: activeProps.length,
      draft_properties: draftProps.length,
      available_properties: activeProps.filter((p) => p.followup_status === 'available').length,
      clients_count: clients?.length || 0,
      active_requests: (reqs || []).length,
      deals_count: (deals || []).length,
      total_commissions: totalComm,
      collected_commissions: collectedComm,
      pending_commissions: totalComm - collectedComm,
    },
    stale_days_threshold: staleDays,
    stale_properties: staleProperties,
    upcoming_appointments: appts || [],
  });
});

app.get('/api/reports/analytics', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const [{ data: props }, { data: deals }, { data: users }, { data: comms }] = await Promise.all([
    sb.from('properties').select('governorate, property_type, followup_status, created_by').eq('is_draft', false),
    sb.from('deals').select('total_commission, commission_status, office_share, employee_share, cooperating_office_share, employee_id'),
    sb.from('users').select('id, full_name, role').eq('is_active', true),
    sb.from('client_communications').select('user_id'),
  ]);

  const statusCounts = {};
  const govMap = {};
  const typeMap = {};
  for (const p of props || []) {
    statusCounts[p.followup_status] = (statusCounts[p.followup_status] || 0) + 1;
    govMap[p.governorate] = govMap[p.governorate] || { governorate: p.governorate, total: 0, available: 0, reserved: 0, closed: 0 };
    govMap[p.governorate].total += 1;
    if (p.followup_status === 'available') govMap[p.governorate].available += 1;
    if (p.followup_status === 'reserved') govMap[p.governorate].reserved += 1;
    if (['sold', 'rented'].includes(p.followup_status)) govMap[p.governorate].closed += 1;

    typeMap[p.property_type] = typeMap[p.property_type] || { property_type: p.property_type, total: 0, available: 0, closed: 0 };
    typeMap[p.property_type].total += 1;
    if (p.followup_status === 'available') typeMap[p.property_type].available += 1;
    if (['sold', 'rented'].includes(p.followup_status)) typeMap[p.property_type].closed += 1;
  }

  const commissions = (deals || []).reduce(
    (acc, d) => {
      const tc = Number(d.total_commission || 0);
      acc.total_commission += tc;
      if (d.commission_status === 'collected') acc.collected += tc;
      else acc.pending += tc;
      acc.office_share += Number(d.office_share || 0);
      acc.employee_share += Number(d.employee_share || 0);
      acc.cooperating_office_share += Number(d.cooperating_office_share || 0);
      return acc;
    },
    { total_commission: 0, collected: 0, pending: 0, office_share: 0, employee_share: 0, cooperating_office_share: 0 }
  );

  const employee_performance = (users || []).map((u) => ({
    id: u.id,
    full_name: u.full_name,
    role: u.role,
    properties_added: (props || []).filter((p) => p.created_by === u.id).length,
    followups_count: (comms || []).filter((c) => c.user_id === u.id).length,
    deals_count: (deals || []).filter((d) => d.employee_id === u.id).length,
    total_employee_commission: (deals || []).filter((d) => d.employee_id === u.id).reduce((s, d) => s + Number(d.employee_share || 0), 0),
  }));

  res.json({
    by_status: Object.entries(statusCounts).map(([followup_status, count]) => ({ followup_status, count })),
    by_governorate: Object.values(govMap),
    by_property_type: Object.values(typeMap),
    commissions,
    employee_performance,
  });
});

app.post('/api/reports/appointments', requireAuth, async (req, res) => {
  const { title, scheduled_at, appointment_type = 'viewing', property_id, client_id } = req.body || {};
  if (!title || !scheduled_at) return res.status(400).json({ error: 'عنوان الموعد والتاريخ مطلوبان' });
  const sb = getSupabase();
  const { data } = await sb.from('appointments').insert({
    property_id: property_id ? Number(property_id) : null,
    client_id: client_id ? Number(client_id) : null,
    employee_id: req.user.id,
    title: title.trim(),
    appointment_type,
    scheduled_at,
    status: 'pending',
  }).select('id').single();
  res.status(201).json({ id: data.id, message: 'تم جدولة الموعد' });
});

app.patch('/api/reports/appointments/:id', requireAuth, async (req, res) => {
  const sb = getSupabase();
  await sb.from('appointments').update({ status: req.body?.status }).eq('id', Number(req.params.id));
  res.json({ message: 'تم تحديث الموعد' });
});

app.get('/api/reports/settings', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const [{ data: settings }, { data: sequences }] = await Promise.all([
    sb.from('system_settings').select('*').order('category').order('key'),
    sb.from('property_sequences').select('*').order('prefix'),
  ]);
  res.json({ settings: settings || [], sequences: sequences || [] });
});

app.put('/api/reports/settings', requireAuth, requireAdmin, async (req, res) => {
  const sb = getSupabase();
  for (const item of req.body?.settings || []) {
    if (item.key && item.value !== undefined) {
      await sb.from('system_settings').update({ value: String(item.value), updated_at: new Date().toISOString() }).eq('key', item.key);
    }
  }
  res.json({ message: 'تم حفظ إعدادات النظام بنجاح' });
});

app.get('/api/reports/audit-logs', requireAuth, requireAdmin, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('audit_logs').select('*, users(full_name)').order('id', { ascending: false }).limit(50);
  res.json((data || []).map((r) => ({ ...r, user_name: r.users?.full_name || '' })));
});

app.post('/api/reports/audit-logs', requireAuth, async (req, res) => {
  const sb = getSupabase();
  const { action, entity_type = 'property', entity_id = null, details = '' } = req.body || {};
  await sb.from('audit_logs').insert({
    user_id: req.user.id,
    action,
    entity_type,
    entity_id: entity_id ? Number(entity_id) : null,
    details,
  });
  res.status(201).json({ ok: true });
});

app.get('/api/reports/locations', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('locations').select('*').eq('is_active', true).order('governorate');
  res.json(data || []);
});

app.post('/api/reports/locations', requireAuth, requireAdmin, async (req, res) => {
  const { governorate, area, area_code } = req.body || {};
  if (!governorate || !area || !area_code) return res.status(400).json({ error: 'المحافظة والمنطقة والرمز المختصر مطلوبة' });
  const sb = getSupabase();
  const { data, error } = await sb.from('locations').insert({ governorate: governorate.trim(), area: area.trim(), area_code: area_code.trim().toUpperCase() }).select('id').single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ id: data.id, message: 'تمت إضافة المنطقة' });
});

app.delete('/api/reports/locations/:id', requireAuth, requireAdmin, async (req, res) => {
  const sb = getSupabase();
  await sb.from('locations').delete().eq('id', Number(req.params.id));
  res.json({ message: 'تم حذف المنطقة' });
});

app.get('/api/reports/property-types', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('property_types').select('*').eq('is_active', true).order('id');
  res.json(data || []);
});

app.post('/api/reports/property-types', requireAuth, requireAdmin, async (req, res) => {
  const { name, code, short_code } = req.body || {};
  if (!name || !code || !short_code) return res.status(400).json({ error: 'اسم النوع والرمز والرمز المختصر مطلوبة' });
  const sb = getSupabase();
  const { data, error } = await sb.from('property_types').insert({ name: name.trim(), code: code.trim().toUpperCase(), short_code: short_code.trim().toUpperCase() }).select('id').single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json({ id: data.id, message: 'تمت إضافة نوع العقار' });
});

app.delete('/api/reports/property-types/:id', requireAuth, requireAdmin, async (req, res) => {
  const sb = getSupabase();
  await sb.from('property_types').delete().eq('id', Number(req.params.id));
  res.json({ message: 'تم حذف نوع العقار' });
});

app.get('/api/reports/site-natures', requireAuth, async (req, res) => {
  const sb = getSupabase();
  let q = sb.from('site_natures').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
  if (req.query.include_inactive !== '1') q = q.eq('is_active', true);
  const { data } = await q;
  res.json(data || []);
});

app.get('/api/reports/our-staff', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('our_staff').select('*').eq('is_active', true).order('full_name', { ascending: true }).order('id', { ascending: true });
  res.json(data || []);
});

app.get('/api/reports/agents-list', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('our_staff').select('id, full_name, job_title, phone').eq('is_active', true).order('full_name', { ascending: true }).order('id', { ascending: true });
  res.json(data || []);
});

app.get('/api/reports/external-brokers', requireAuth, async (_, res) => {
  const sb = getSupabase();
  const { data } = await sb.from('external_brokers').select('*').eq('is_active', true).order('full_name', { ascending: true }).order('id', { ascending: false });
  res.json(data || []);
});

registerClientRequestRoutes(app, {
  requireAuth,
  getSupabase,
  normalizeJobRole,
  maskPropertyOwner,
  logAudit,
  getSetting,
});

registerMatchingRoutes(app, {
  requireAuth,
  getSupabase,
  normalizeJobRole,
  generateWhatsappMessage,
  logAudit,
});

registerSourcesRoutes(app, {
  requireAuth,
  getSupabase,
  normalizeJobRole,
  getSetting,
  logAudit,
});

registerExternalSearchRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

registerUnifiedReportsRoutes(app, {
  requireAuth,
  getSupabase,
});

registerUsersPermissionsRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

registerAuditLogsRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

registerAppointmentsRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

registerGovRenewalsRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

registerGeneralSettingsRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

registerBackupsRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

registerDashboardRoutes(app, {
  requireAuth,
  getSupabase,
});

registerPropertyManagementRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
  maskPropertyOwner,
});

registerAccountingRoutes(app, {
  requireAuth,
  getSupabase,
  logAudit,
});

app.use((err, _req, res, _next) => {
  res.status(err?.status || 500).json({ error: err?.message || 'حدث خطأ غير متوقع في الخادم' });
});

export default app;
