import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db } from '../db/database.js';
import { requireAuth, requireAdmin, requireManagerOrAdmin, maskPropertyOwner, normalizeJobRole, logAudit } from '../middleware/auth.js';
import { validatePropertyPayloadWithDetails, findDuplicateProperties, findPhoneMatchedProperties, findOverCirculatedProperty } from '../utils/validation.js';
import { findClientsMatchingPriceDrop, computePropertyPulse } from '../utils/matchingEngine.js';
import { PROPERTY_TYPES, OPERATION_TYPES, KUWAIT_LOCATIONS } from '../../shared/constants.js';
import { isValidFullName, isValidPhone, normalizePhone } from '../../shared/validationRules.js';
import {
  generateNextPropertyCode,
  calculateIncomeMetrics,
  generateWhatsappMessage,
  getSetting,
} from '../utils/propertyHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');
const MEDIA_DIR = path.join(UPLOADS_ROOT, 'media');
const DOCS_DIR = path.join(UPLOADS_ROOT, 'docs');
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(DOCS_DIR, { recursive: true });

const mediaStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, MEDIA_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  },
});

const docsStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, DOCS_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `doc-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  },
});

const uploadMedia = multer({ storage: mediaStorage, limits: { fileSize: 50 * 1024 * 1024 } });
const uploadDocs = multer({ storage: docsStorage, limits: { fileSize: 25 * 1024 * 1024 } });

const router = express.Router();

function resolveOrCreateCooperatingOffice({ name, phone, governorate, area, broker_tier, credibility_rating, userId }) {
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();
  if (!cleanName || !cleanPhone) return null;

  const allOffices = db.prepare('SELECT id, office_name, phones FROM cooperating_offices').all();
  const matched = allOffices.find((o) => {
    const phonesList = JSON.parse(o.phones || '[]');
    const phoneMatch = phonesList.includes(cleanPhone);
    const nameMatch = String(o.office_name || '').trim() === cleanName;
    return phoneMatch || (nameMatch && phoneMatch);
  });

  if (matched) {
    if (broker_tier || credibility_rating) {
      db.prepare(`
        UPDATE cooperating_offices
        SET broker_tier = COALESCE(NULLIF(?, ''), broker_tier),
            credibility_rating = COALESCE(NULLIF(?, ''), credibility_rating)
        WHERE id = ?
      `).run(broker_tier || '', credibility_rating || '', matched.id);
    }
    return matched.id;
  }

  const info = db.prepare(`
    INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, default_commission_split, broker_tier, credibility_rating, notes, created_by)
    VALUES (?, ?, ?, ?, 50, ?, ?, ?, ?)
  `).run(
    cleanName,
    cleanName,
    JSON.stringify([cleanPhone]),
    JSON.stringify([governorate, area].filter(Boolean)),
    broker_tier || 'مباشر مع المالك',
    credibility_rating || 'متعاون',
    'تمت الإضافة تلقائياً من شاشة العقار (غير مباشر)',
    userId
  );
  return info.lastInsertRowid;
}

const ALLOWED_UNIT_CATEGORIES = new Set(['apartment_model', 'shop', 'office', 'showroom', 'basement', 'floor']);

function normalizeUnitCategory(raw = '') {
  const val = String(raw || '').trim();
  if (ALLOWED_UNIT_CATEGORIES.has(val)) return val;
  if (val.includes('محل')) return 'shop';
  if (val.includes('مكتب')) return 'office';
  if (val.includes('معرض')) return 'showroom';
  if (val.includes('سرداب')) return 'basement';
  if (val.includes('دور') || val.includes('أخرى')) return 'floor';
  return 'apartment_model';
}

function enrichProperty(row, user) {
  if (!row) return null;
  const parsed = {
    ...row,
    is_draft: Boolean(row.is_draft),
    hide_owner_from_staff: Boolean(row.hide_owner_from_staff),
    general_specs: JSON.parse(row.general_specs || '{}'),
    technical_specs: JSON.parse(row.technical_specs || '{}'),
    custom_fields_json: (() => { try { return JSON.parse(row.custom_fields_json || '{}'); } catch { return {}; } })(),
  };
  return maskPropertyOwner(parsed, user);
}

function computePropertyIncome(body, incomeUnits) {
  const type = body.property_type;
  const isBuiltinIncome = [
    'investment_building', 'commercial_building', 'commercial_complex',
    'ownership_apartment', 'shop', 'office',
  ].includes(type);
  const customType = !isBuiltinIncome
    ? db.prepare('SELECT enable_revenue FROM property_types WHERE value_key = ? OR code = ?').get(type, type)
    : null;
  const shouldCalc = isBuiltinIncome || Boolean(customType?.enable_revenue);
  if (!shouldCalc) {
    return {
      monthly_income: 0,
      annual_income: 0,
      roi_percent: 0,
      expected_monthly_income: 0,
      expected_annual_income: 0,
      expected_roi_percent: 0,
    };
  }
  const mode = body.revenue_mode === 'detailed' ? 'detailed' : 'total';
  // For single-unit types (apartment, shop, office), derive monthly_income from unit rent if detailed units aren't passed
  if (['ownership_apartment', 'shop', 'office'].includes(type) && incomeUnits.length === 0) {
    const isRented = (body.rental_status || 'مؤجر') !== 'شاغر' && (body.rental_status || '') !== 'شاغرة';
    const actual = isRented ? (Number(body.monthly_income) || 0) : 0;
    const expected = isRented ? actual : (Number(body.expected_monthly_income ?? body.monthly_income) || 0);
    return calculateIncomeMetrics([], body.asking_price, {
      revenueMode: 'total',
      manualMonthlyIncome: actual,
      manualExpectedMonthlyIncome: expected,
    });
  }
  return calculateIncomeMetrics(incomeUnits, body.asking_price, {
    revenueMode: mode,
    manualMonthlyIncome: body.monthly_income,
    manualExpectedMonthlyIncome: body.expected_monthly_income,
  });
}

router.get('/kuwait-finder/:paci', requireAuth, async (req, res) => {
  const cleanPaci = normalizePhone(req.params.paci || '');
  if (!/^\d{8}$/.test(cleanPaci)) {
    return res.status(400).json({ error: 'الرقم الآلي للعنوان يجب أن يتكون من 8 أرقام صحيحة' });
  }
  const apiUrl = process.env.KUWAIT_FINDER_API_URL || getSetting('kuwait_finder_api_url', '');
  if (!apiUrl) {
    // Check if an existing property in the system already has this PACI number
    const localMatch = db.prepare(`
      SELECT governorate, area, block, street, plot_number, map_url
      FROM properties
      WHERE TRIM(paci_number) = ? AND COALESCE(is_deleted, 0) = 0 AND governorate != '' AND area != ''
      ORDER BY id DESC LIMIT 1
    `).get(cleanPaci);
    if (localMatch) {
      return res.json({
        available: true,
        found: true,
        source: 'local_cache',
        paci_number: cleanPaci,
        governorate: localMatch.governorate || '',
        area: localMatch.area || '',
        block: localMatch.block || '',
        street: localMatch.street || '',
        plot_number: localMatch.plot_number || '',
        map_url: localMatch.map_url || '',
        message: 'تم جلب العنوان المطابق لهذا الرقم الآلي من سجل النظام — يرجى مراجعته قبل الحفظ.',
      });
    }
    return res.json({
      available: false,
      found: false,
      paci_number: cleanPaci,
      message: 'خدمة كويت فايندر الرسمية تتطلب ربطاً مؤسسياً مفعّلاً من الهيئة العامة للمعلومات المدنية. تم حفظ الرقم الآلي ويمكنك إدخال بيانات العنوان يدوياً.',
    });
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(`${apiUrl.replace(/\/$/, '')}/${cleanPaci}`, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) {
      return res.json({
        available: true,
        found: false,
        paci_number: cleanPaci,
        message: 'تعذر العثور على عنوان مطابق للرقم الآلي المدخل. يمكنك حفظ الرقم الآلي وإدخال العنوان يدوياً.',
      });
    }
    const data = await resp.json();
    return res.json({
      available: true,
      found: true,
      paci_number: cleanPaci,
      governorate: data.governorate || '',
      area: data.area || '',
      block: data.block || '',
      street: data.street || '',
      plot_number: data.plot_number || '',
      map_url: data.map_url || '',
    });
  } catch {
    return res.json({
      available: false,
      found: false,
      paci_number: cleanPaci,
      message: 'تعذر الاتصال بخدمة كويت فايندر حالياً. يمكنك حفظ الرقم الآلي للعنوان وإدخال العنوان يدوياً.',
    });
  }
});

router.post('/smart-parse-media', requireAuth, uploadMedia.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'يرجى إرفاق صورة أو رسالة صوتية للتحليل' });
  }
  const hasAiKey = Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
  if (!hasAiKey) {
    return res.json({
      available: false,
      file_name: req.file.originalname,
      message: 'خدمة تحليل الصور والرسائل الصوتية بالذكاء الاصطناعي غير مفعلة حالياً في البيئة الحالية (تتطلب ضبط GEMINI_API_KEY أو OPENAI_API_KEY). يمكنك استخدام الإدخال من نص رسالة واتساب أو الإدخال اليدوي.',
    });
  }
  return res.json({
    available: false,
    file_name: req.file.originalname,
    message: 'يرجى مراجعة إعدادات ربط الذكاء الاصطناعي قبل تفعيل التحليل الآلي.',
  });
});

router.get('/check-duplicate', requireAuth, (req, res) => {
  const { governorate, area, block, plot_number, paci_number, unit_number, phone, property_type, exclude_id } = req.query;
  const duplicates = findDuplicateProperties({
    governorate,
    area,
    block,
    plot_number,
    paci_number,
    unit_number,
    property_type,
    excludeId: exclude_id,
  });
  const phone_matches = findPhoneMatchedProperties({
    phone,
    area,
    property_type,
    excludeId: exclude_id,
  });
  const over_circulated = findOverCirculatedProperty({
    area,
    block,
    plot_number,
    paci_number,
    excludeId: exclude_id,
  });
  res.json({ has_duplicate: duplicates.length > 0, duplicates, phone_matches, over_circulated });
});

router.get('/', requireAuth, (req, res) => {
  const {
    is_draft = '0',
    search = '',
    operation_type = '',
    property_type = '',
    governorate = '',
    area = '',
    followup_status = '',
    chalet_row = '',
    site_nature = '',
    property_direction = '',
    stale_only = '0',
  } = req.query;

  const staleDays = parseInt(getSetting('stale_alert_days', '30'), 10) || 30;
  const conditions = ['p.is_draft = ?', 'COALESCE(p.is_deleted, 0) = 0'];
  const params = [is_draft === '1' ? 1 : 0];

  if (operation_type) {
    conditions.push('p.operation_type = ?');
    params.push(operation_type);
  }
  if (property_type) {
    conditions.push('p.property_type = ?');
    params.push(property_type);
  }
  if (governorate) {
    conditions.push('p.governorate = ?');
    params.push(governorate);
  }
  if (area) {
    conditions.push('p.area = ?');
    params.push(area);
  }
  if (followup_status) {
    conditions.push('p.followup_status = ?');
    params.push(followup_status);
  }
  if (chalet_row) {
    conditions.push('p.chalet_row = ?');
    params.push(chalet_row);
  }
  if (site_nature) {
    conditions.push('p.site_nature = ?');
    params.push(site_nature);
  }
  if (property_direction) {
    conditions.push('p.property_directions LIKE ?');
    params.push(`%${property_direction}%`);
  }
  if (req.query.available_only === '1') {
    conditions.push(`p.followup_status NOT IN ('sold', 'rented', 'withdrawn', 'stopped', 'archived')`);
  }
  if (stale_only === '1') {
    conditions.push(`julianday('now') - julianday(p.last_followup_at) >= ?`);
    conditions.push(`p.followup_status IN ('available', 'negotiating', 'reserved')`);
    params.push(staleDays);
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push(`(
      p.property_code LIKE ? OR p.governorate LIKE ? OR p.area LIKE ? OR
      p.block LIKE ? OR p.plot_number LIKE ? OR p.notes LIKE ? OR p.chalet_row LIKE ? OR
      p.site_nature LIKE ? OR p.property_directions LIKE ?
    )`);
    params.push(q, q, q, q, q, q, q, q, q);
  }

  const rows = db.prepare(`
    SELECT p.*,
      u.full_name AS created_by_name,
      COALESCE(NULLIF(p.assigned_agent_name, ''), os.full_name, ua.full_name) AS assigned_agent_name,
      COALESCE(NULLIF(p.assigned_agent_phone, ''), os.phone, ua.phone) AS assigned_agent_phone,
      eb.full_name AS external_broker_name,
      eb.phone AS external_broker_phone,
      c.full_name AS owner_client_name,
      c.phone AS owner_client_phone,
      co.office_name AS cooperating_office_name,
      CAST(julianday('now') - julianday(p.last_followup_at) AS INTEGER) AS days_since_followup,
      (SELECT file_path FROM property_media pm WHERE pm.property_id = p.id AND pm.media_type = 'image' ORDER BY pm.is_cover DESC, pm.sort_order ASC LIMIT 1) AS cover_image
    FROM properties p
    LEFT JOIN users u ON u.id = p.created_by
    LEFT JOIN our_staff os ON os.id = p.assigned_agent_id
    LEFT JOIN users ua ON ua.id = p.assigned_agent_id
    LEFT JOIN external_brokers eb ON eb.id = p.external_broker_id
    LEFT JOIN clients c ON c.id = p.owner_client_id
    LEFT JOIN cooperating_offices co ON co.id = p.cooperating_office_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY p.updated_at DESC, p.id DESC
  `).all(...params);

  res.json(rows.map((r) => ({
    ...enrichProperty(r, req.user),
    pulse: computePropertyPulse(r),
    over_circulated: findOverCirculatedProperty({
      area: r.area,
      block: r.block,
      plot_number: r.plot_number,
      paci_number: r.paci_number,
      excludeId: r.id,
    }),
  })));
});

router.get('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare(`
    SELECT p.*,
      u.full_name AS created_by_name,
      eb.full_name AS external_broker_name,
      eb.phone AS external_broker_phone,
      c.full_name AS owner_client_name,
      c.phone AS owner_client_phone,
      co.office_name AS cooperating_office_name,
      co.contact_person AS cooperating_contact_person,
      co.phones AS cooperating_phones,
      CAST(julianday('now') - julianday(p.last_followup_at) AS INTEGER) AS days_since_followup
    FROM properties p
    LEFT JOIN users u ON u.id = p.created_by
    LEFT JOIN external_brokers eb ON eb.id = p.external_broker_id
    LEFT JOIN clients c ON c.id = p.owner_client_id
    LEFT JOIN cooperating_offices co ON co.id = p.cooperating_office_id
    WHERE p.id = ?
  `).get(id);

  if (!row) return res.status(404).json({ error: 'العقار غير موجود' });

  const offers = db.prepare(`
    SELECT po.*, u.full_name AS recorded_by_name
    FROM property_offers po
    LEFT JOIN users u ON u.id = po.recorded_by
    WHERE po.property_id = ?
    ORDER BY po.offer_date DESC, po.id DESC
  `).all(id);

  const income_units = db.prepare(`
    SELECT * FROM property_income_units WHERE property_id = ? ORDER BY id ASC
  `).all(id);

  const media = db.prepare(`
    SELECT * FROM property_media WHERE property_id = ? ORDER BY is_cover DESC, sort_order ASC, id ASC
  `).all(id);

  const documents = db.prepare(`
    SELECT pd.*, u.full_name AS uploaded_by_name
    FROM property_documents pd
    LEFT JOIN users u ON u.id = pd.uploaded_by
    WHERE pd.property_id = ?
    ORDER BY pd.created_at DESC
  `).all(id);

  const enriched = enrichProperty(row, req.user);
  enriched.offers = offers;
  enriched.income_units = income_units;
  enriched.media = media;
  enriched.documents = documents;
  enriched.whatsapp_message = generateWhatsappMessage(enriched);

  res.json(enriched);
});

router.post('/', requireAuth, (req, res) => {
  const body = req.body || {};
  const jobRole = normalizeJobRole(req.user);
  // Coordinator entries are always saved as Draft (pending_review)
  const isDraft = jobRole === 'coordinator' ? true : Boolean(body.is_draft);

  const { errors, fieldErrors } = validatePropertyPayloadWithDetails(body, isDraft);
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors, fieldErrors });
  }
  if (body.owner_phone_override) {
    body.owner_phone_override = normalizePhone(body.owner_phone_override);
  }
  if (body.assigned_agent_phone) {
    body.assigned_agent_phone = normalizePhone(body.assigned_agent_phone);
  }
  if (body.coop_broker_phone) {
    body.coop_broker_phone = normalizePhone(body.coop_broker_phone);
  }
  if (body.external_broker_phone) {
    body.external_broker_phone = normalizePhone(body.external_broker_phone);
  }

  // Duplicate & conflict check (PACI or Area + Plot Number)
  const isAdminRole = jobRole === 'super_admin' || jobRole === 'sales_manager';
  const duplicates = findDuplicateProperties({
    governorate: body.governorate,
    area: body.area,
    block: body.block,
    plot_number: body.plot_number,
    paci_number: body.paci_number,
    unit_number: body.unit_number,
    property_type: body.property_type,
  });
  if (duplicates.length > 0) {
    const firstDup = duplicates[0];
    const isExternalMultiBroker = body.source_type === 'cooperating_office' &&
      duplicates.every((d) => d.source_type === 'cooperating_office' && d.created_by !== req.user.id);

    if (!isExternalMultiBroker) {
      if (!isAdminRole) {
        return res.status(409).json({
          error: `تنبيه: هذا العقار مسجل مسبقاً في النظام (المسؤول: ${firstDup.created_by_name || 'غير محدد'})`,
          duplicates,
          existing_property_id: firstDup.id,
          responsible_agent: firstDup.created_by_name,
          admin_override_allowed: false,
        });
      }
      if (!body.confirm_duplicate) {
        return res.status(409).json({
          error: `تنبيه: هذا العقار مسجل مسبقاً في النظام (المسؤول: ${firstDup.created_by_name || 'غير محدد'})`,
          duplicates,
          existing_property_id: firstDup.id,
          responsible_agent: firstDup.created_by_name,
          requires_confirmation: true,
          admin_override_allowed: true,
        });
      }
      logAudit(req.user.id, 'admin_duplicate_override', 'property', firstDup.id, `تجاوز المدير تحذير التكرار عند إضافة عقار مطابق للعقار #${firstDup.id}`);
    }
  }

  const incomeUnits = Array.isArray(body.income_units) ? body.income_units : [];
  const incomeMetrics = computePropertyIncome(body, incomeUnits);

  let propertyId;
  let assignedCode = null;

  try {
    db.exec('BEGIN IMMEDIATE');

    let resolvedCoopOfficeId = body.cooperating_office_id ? Number(body.cooperating_office_id) : null;

    if (!isDraft) {
      if (body.property_code && req.user.role === 'admin') {
        const dupCode = db.prepare('SELECT id FROM properties WHERE property_code = ?').get(body.property_code.trim());
        if (dupCode) throw new Error('رمز العقار المدخل مستخدم مسبقاً');
        assignedCode = body.property_code.trim();
      } else {
        assignedCode = generateNextPropertyCode(body.property_type);
      }
    }

    const info = db.prepare(`
      INSERT INTO properties (
        property_code, is_draft, operation_type, property_type,
        governorate, area, block, street, avenue, plot_number,
        map_url, kuwait_finder_url, paci_number,
        area_sqm, dimensions, frontage, street_width, setback, land_depth, land_shape,
        site_nature, site_nature_details, property_directions, chalet_row,
        general_specs, technical_specs,
        sale_method, rent_period, asking_price, current_offer_price,
        monthly_income, annual_income, roi_percent,
        revenue_mode, expected_monthly_income, expected_annual_income, expected_roi_percent,
        source_type, assigned_agent_id, assigned_agent_name, assigned_agent_phone,
        external_broker_id, coop_broker_name, coop_broker_phone, source_notes,
        location_provider, address_verified,
        owner_client_id, owner_name_override, owner_phone_override,
        hide_owner_from_staff, cooperating_office_id, office_commission_agreement,
        broker_tier, broker_rating, commission_split_preset,
        building_area_sqm, housing_system, complex_type, has_private_parking, private_parking_count,
        floor_number, unit_number, activity_type, rental_status,
        sold_price, sold_date, sold_source, custom_fields_json,
        notes, public_description, created_by, next_followup_date, followup_status
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `).run(
      assignedCode,
      isDraft ? 1 : 0,
      body.operation_type || 'sale',
      body.property_type || 'land',
      body.governorate || '',
      body.area || '',
      body.block || '',
      body.street || '',
      body.avenue || '',
      body.plot_number || '',
      body.map_url || '',
      body.kuwait_finder_url || '',
      body.paci_number || '',
      body.area_sqm ? Number(body.area_sqm) : null,
      body.dimensions || '',
      body.frontage || '',
      body.street_width || '',
      body.setback || '',
      body.land_depth || '',
      body.land_shape || 'مستطيلة',
      body.site_nature || '',
      body.site_nature_details || '',
      Array.isArray(body.property_directions) ? body.property_directions.join('، ') : String(body.property_directions || ''),
      body.property_type === 'chalet' ? (body.chalet_row || '') : '',
      JSON.stringify(body.general_specs || {}),
      JSON.stringify(body.technical_specs || {}),
      body.sale_method || 'limit',
      body.rent_period || 'monthly',
      body.asking_price ? Number(body.asking_price) : null,
      body.current_offer_price ? Number(body.current_offer_price) : null,
      incomeMetrics.monthly_income,
      incomeMetrics.annual_income,
      incomeMetrics.roi_percent,
      body.revenue_mode || 'total',
      incomeMetrics.expected_monthly_income,
      incomeMetrics.expected_annual_income,
      incomeMetrics.expected_roi_percent,
      body.source_type || 'direct_office',
      body.assigned_agent_id ? Number(body.assigned_agent_id) : null,
      body.assigned_agent_name || '',
      body.assigned_agent_phone || '',
      body.external_broker_id ? Number(body.external_broker_id) : null,
      body.coop_broker_name || '',
      body.coop_broker_phone || '',
      body.source_notes || '',
      body.location_provider || 'google',
      body.address_verified ? 1 : 0,
      body.owner_client_id ? Number(body.owner_client_id) : null,
      body.owner_name_override || '',
      body.owner_phone_override || '',
      body.hide_owner_from_staff ? 1 : 0,
      resolvedCoopOfficeId,
      body.office_commission_agreement || '',
      body.broker_tier || '',
      body.broker_rating || '',
      body.commission_split_preset || '',
      body.building_area_sqm ? Number(body.building_area_sqm) : null,
      body.housing_system || '',
      body.complex_type || '',
      body.has_private_parking ? 1 : 0,
      body.private_parking_count ? Number(body.private_parking_count) : null,
      body.floor_number || '',
      body.unit_number || '',
      body.activity_type || '',
      body.rental_status || '',
      body.sold_price ? Number(body.sold_price) : null,
      body.sold_date || '',
      body.sold_source || '',
      JSON.stringify(body.custom_fields_json || {}),
      body.notes || '',
      body.public_description || '',
      req.user.id,
      body.next_followup_date || null,
      body.followup_status || 'available'
    );

    propertyId = info.lastInsertRowid;

    // Save income units
    if (incomeUnits.length > 0) {
      const insertUnit = db.prepare(`
        INSERT INTO property_income_units (property_id, unit_category, model_name, unit_count, monthly_rent, area_sqm, rooms_count, bathrooms_count, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const u of incomeUnits) {
        insertUnit.run(
          propertyId,
          normalizeUnitCategory(u.unit_category),
          u.model_name || 'نموذج',
          Number(u.unit_count) || 1,
          Number(u.monthly_rent) || 0,
          u.area_sqm ? Number(u.area_sqm) : null,
          u.rooms_count ? Number(u.rooms_count) : null,
          u.bathrooms_count ? Number(u.bathrooms_count) : null,
          JSON.stringify({
            unit_type: u.unit_type || u.unit_category || '',
            rental_status: u.rental_status || 'مؤجر',
            rented_count: u.rented_count ?? null,
            vacant_count: u.vacant_count ?? null,
            expected_rent: u.expected_rent ?? null,
            note: u.notes || '',
          })
        );
      }
    }

    // Record initial offer in timeline if present
    if (body.current_offer_price && Number(body.current_offer_price) > 0) {
      db.prepare(`
        INSERT INTO property_offers (property_id, offer_amount, offer_date, bidder_name, notes, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        propertyId,
        Number(body.current_offer_price),
        body.offer_date || new Date().toISOString().slice(0, 10),
        body.initial_bidder_name || 'سوم عند الإدخال',
        'تم تسجيله عند إدخال العقار',
        req.user.id
      );
    }

    db.exec('COMMIT');

    logAudit(
      req.user.id,
      isDraft ? 'create_draft' : 'create_property',
      'property',
      propertyId,
      isDraft ? `حفظ مسودة عقار (#${propertyId})` : `إضافة عقار جديد (${assignedCode || `#${propertyId}`})`
    );
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(400).json({ error: err.message || 'تعذر حفظ العقار' });
  }

  res.status(201).json({
    id: propertyId,
    property_code: assignedCode,
    is_draft: isDraft,
    message: isDraft ? 'تم حفظ المسودة بنجاح (بدون إصدار رمز عقار)' : `تم اعتماد العقار بنجاح بالرمز ${assignedCode}`,
  });
});

router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM properties WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'العقار غير موجود' });

  const jobRole = normalizeJobRole(req.user);
  if (jobRole === 'coordinator') {
    if (existing.created_by !== req.user.id || !existing.is_draft) {
      return res.status(403).json({ error: 'صلاحية مدخل البيانات تقتصر على تعديل مسوداته فقط قبل الاعتماد' });
    }
  } else if (jobRole === 'agent' && existing.created_by !== req.user.id) {
    return res.status(403).json({ error: 'يمكنك تعديل العقارات التي قمت بإدخالها فقط' });
  }

  const body = req.body || {};
  const isDraft = jobRole === 'coordinator'
    ? true
    : (body.is_draft !== undefined ? Boolean(body.is_draft) : Boolean(existing.is_draft));

  // Agent price cap (±10%) and status change guard
  if (jobRole === 'agent') {
    if (body.asking_price && existing.asking_price && Number(existing.asking_price) > 0) {
      const diffPct = Math.abs(Number(body.asking_price) - Number(existing.asking_price)) / Number(existing.asking_price);
      if (diffPct > 0.1001) {
        return res.status(403).json({ error: 'يُسمح للمسوق بتعديل السعر بحد أقصى ±10% فقط؛ التعديل الأكبر يتطلب موافقة المدير' });
      }
    }
    if (body.followup_status && ['sold', 'reserved', 'archived'].includes(body.followup_status) && body.followup_status !== existing.followup_status) {
      return res.status(403).json({ error: 'تغيير حالة العقار إلى محجوز/مباع/مجمد متاح للمدير أو مشرف المبيعات فقط' });
    }
  }

  // Code modification check: ONLY Super Admin can edit property_code
  if (body.property_code !== undefined && body.property_code !== existing.property_code && existing.property_code !== null) {
    if (jobRole !== 'super_admin') {
      return res.status(403).json({ error: 'تعديل رمز العقار متاح للمدير العام فقط' });
    }
  }

  // Responsible agent reassignment check: ONLY Manager / Admin can change assigned_agent_id
  if (
    jobRole !== 'super_admin' &&
    jobRole !== 'sales_manager' &&
    existing.assigned_agent_id &&
    body.assigned_agent_id !== undefined &&
    Number(body.assigned_agent_id) !== Number(existing.assigned_agent_id)
  ) {
    return res.status(403).json({ error: 'تغيير الموظف المسؤول عن العقار متاح للمدير فقط' });
  }

  const { errors, fieldErrors } = validatePropertyPayloadWithDetails(body, isDraft, {
    existingAssignedAgentId: existing.assigned_agent_id,
  });
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors, fieldErrors });
  }
  if (body.owner_phone_override) {
    body.owner_phone_override = normalizePhone(body.owner_phone_override);
  }
  if (body.assigned_agent_phone) {
    body.assigned_agent_phone = normalizePhone(body.assigned_agent_phone);
  }
  if (body.coop_broker_phone) {
    body.coop_broker_phone = normalizePhone(body.coop_broker_phone);
  }
  if (body.external_broker_phone) {
    body.external_broker_phone = normalizePhone(body.external_broker_phone);
  }

  const isAdminRole = jobRole === 'super_admin' || jobRole === 'sales_manager';
  const duplicates = findDuplicateProperties({
    governorate: body.governorate,
    area: body.area,
    block: body.block,
    plot_number: body.plot_number,
    paci_number: body.paci_number,
    unit_number: body.unit_number,
    property_type: body.property_type,
    excludeId: id,
  });
  if (duplicates.length > 0) {
    const firstDup = duplicates[0];
    if (!isAdminRole) {
      return res.status(409).json({
        error: `تنبيه: هذا العقار مسجل مسبقاً في النظام (المسؤول: ${firstDup.created_by_name || 'غير محدد'})`,
        duplicates,
        existing_property_id: firstDup.id,
        responsible_agent: firstDup.created_by_name,
        admin_override_allowed: false,
      });
    }
    if (!body.confirm_duplicate) {
      return res.status(409).json({
        error: `تنبيه: هذا العقار مسجل مسبقاً في النظام (المسؤول: ${firstDup.created_by_name || 'غير محدد'})`,
        duplicates,
        existing_property_id: firstDup.id,
        responsible_agent: firstDup.created_by_name,
        requires_confirmation: true,
        admin_override_allowed: true,
      });
    }
    logAudit(req.user.id, 'admin_duplicate_override', 'property', id, `تجاوز المدير تحذير التكرار عند تعديل العقار #${id}`);
  }

  const incomeUnits = Array.isArray(body.income_units) ? body.income_units : [];
  const incomeMetrics = computePropertyIncome(body, incomeUnits);

  let nextCode = existing.property_code;

  try {
    db.exec('BEGIN IMMEDIATE');

    let resolvedCoopOfficeId = body.cooperating_office_id ? Number(body.cooperating_office_id) : null;

    if (!isDraft && !existing.property_code) {
      // Transitioning from Draft -> Finalized
      nextCode = generateNextPropertyCode(body.property_type);
    } else if (!isDraft && req.user.role === 'admin' && body.property_code && body.property_code.trim() !== existing.property_code) {
      const dupCode = db.prepare('SELECT id FROM properties WHERE property_code = ? AND id != ?').get(body.property_code.trim(), id);
      if (dupCode) throw new Error('رمز العقار المدخل مستخدم لعقار آخر');
      nextCode = body.property_code.trim();
    }

    db.prepare(`
      UPDATE properties SET
        property_code = ?,
        is_draft = ?,
        operation_type = ?,
        property_type = ?,
        governorate = ?,
        area = ?,
        block = ?,
        street = ?,
        avenue = ?,
        plot_number = ?,
        map_url = ?,
        kuwait_finder_url = ?,
        paci_number = ?,
        area_sqm = ?,
        dimensions = ?,
        frontage = ?,
        street_width = ?,
        setback = ?,
        land_depth = ?,
        land_shape = ?,
        site_nature = ?,
        site_nature_details = ?,
        property_directions = ?,
        chalet_row = ?,
        general_specs = ?,
        technical_specs = ?,
        sale_method = ?,
        rent_period = ?,
        asking_price = ?,
        current_offer_price = ?,
        monthly_income = ?,
        annual_income = ?,
        roi_percent = ?,
        revenue_mode = ?,
        expected_monthly_income = ?,
        expected_annual_income = ?,
        expected_roi_percent = ?,
        source_type = ?,
        assigned_agent_id = ?,
        assigned_agent_name = ?,
        assigned_agent_phone = ?,
        external_broker_id = ?,
        coop_broker_name = ?,
        coop_broker_phone = ?,
        source_notes = ?,
        location_provider = ?,
        address_verified = ?,
        owner_client_id = ?,
        owner_name_override = ?,
        owner_phone_override = ?,
        hide_owner_from_staff = ?,
        cooperating_office_id = ?,
        office_commission_agreement = ?,
        broker_tier = ?,
        broker_rating = ?,
        commission_split_preset = ?,
        building_area_sqm = ?,
        housing_system = ?,
        complex_type = ?,
        has_private_parking = ?,
        private_parking_count = ?,
        floor_number = ?,
        unit_number = ?,
        activity_type = ?,
        rental_status = ?,
        sold_price = ?,
        sold_date = ?,
        sold_source = ?,
        custom_fields_json = ?,
        notes = ?,
        public_description = ?,
        updated_at = datetime('now'),
        last_followup_at = datetime('now'),
        next_followup_date = ?,
        followup_status = ?
      WHERE id = ?
    `).run(
      isDraft ? null : nextCode,
      isDraft ? 1 : 0,
      body.operation_type || existing.operation_type || 'sale',
      body.property_type || existing.property_type,
      body.governorate ?? existing.governorate ?? '',
      body.area ?? existing.area ?? '',
      body.block || '',
      body.street || '',
      body.avenue || '',
      body.plot_number || '',
      body.map_url || '',
      body.kuwait_finder_url || '',
      body.paci_number || '',
      body.area_sqm ? Number(body.area_sqm) : null,
      body.dimensions || '',
      body.frontage || '',
      body.street_width || '',
      body.setback || '',
      body.land_depth || '',
      body.land_shape || 'مستطيلة',
      body.site_nature || '',
      body.site_nature_details || '',
      Array.isArray(body.property_directions) ? body.property_directions.join('، ') : String(body.property_directions || ''),
      body.property_type === 'chalet' ? (body.chalet_row || '') : '',
      JSON.stringify(body.general_specs || {}),
      JSON.stringify(body.technical_specs || {}),
      body.sale_method || existing.sale_method || 'limit',
      body.asking_price ? Number(body.asking_price) : null,
      body.current_offer_price ? Number(body.current_offer_price) : null,
      incomeMetrics.monthly_income,
      incomeMetrics.annual_income,
      incomeMetrics.roi_percent,
      body.revenue_mode || 'total',
      incomeMetrics.expected_monthly_income,
      incomeMetrics.expected_annual_income,
      incomeMetrics.expected_roi_percent,
      body.source_type || existing.source_type || 'direct_office',
      body.assigned_agent_id ? Number(body.assigned_agent_id) : null,
      body.assigned_agent_name || '',
      body.assigned_agent_phone || '',
      body.external_broker_id ? Number(body.external_broker_id) : null,
      body.coop_broker_name || '',
      body.coop_broker_phone || '',
      body.source_notes || '',
      body.location_provider || existing.location_provider || 'google',
      body.owner_client_id ? Number(body.owner_client_id) : null,
      body.owner_name_override || '',
      body.owner_phone_override || '',
      body.hide_owner_from_staff !== undefined ? (body.hide_owner_from_staff ? 1 : 0) : existing.hide_owner_from_staff,
      resolvedCoopOfficeId,
      body.office_commission_agreement || '',
      body.broker_tier || '',
      body.broker_rating || '',
      body.commission_split_preset || '',
      body.building_area_sqm ? Number(body.building_area_sqm) : null,
      body.housing_system || '',
      body.complex_type || '',
      body.has_private_parking ? 1 : 0,
      body.private_parking_count ? Number(body.private_parking_count) : null,
      body.floor_number || '',
      body.unit_number || '',
      body.activity_type || '',
      body.rental_status || '',
      body.sold_price ? Number(body.sold_price) : null,
      body.sold_date || '',
      body.sold_source || '',
      JSON.stringify(body.custom_fields_json || {}),
      body.notes || '',
      body.public_description || '',
      body.next_followup_date || null,
      body.followup_status || existing.followup_status,
      id
    );

    if (Array.isArray(body.income_units)) {
      db.prepare('DELETE FROM property_income_units WHERE property_id = ?').run(id);
      const insertUnit = db.prepare(`
        INSERT INTO property_income_units (property_id, unit_category, model_name, unit_count, monthly_rent, area_sqm, rooms_count, bathrooms_count, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const u of incomeUnits) {
        insertUnit.run(
          id,
          normalizeUnitCategory(u.unit_category),
          u.model_name || 'نموذج',
          Number(u.unit_count) || 1,
          Number(u.monthly_rent) || 0,
          u.area_sqm ? Number(u.area_sqm) : null,
          u.rooms_count ? Number(u.rooms_count) : null,
          u.bathrooms_count ? Number(u.bathrooms_count) : null,
          JSON.stringify({
            unit_type: u.unit_type || u.unit_category || '',
            rental_status: u.rental_status || 'مؤجر',
            rented_count: u.rented_count ?? null,
            vacant_count: u.vacant_count ?? null,
            expected_rent: u.expected_rent ?? null,
            note: u.notes || '',
          })
        );
      }
    }

    if (body.current_offer_price && Number(body.current_offer_price) > 0 && Number(body.current_offer_price) !== Number(existing.current_offer_price || 0)) {
      db.prepare(`
        INSERT INTO property_offers (property_id, offer_amount, offer_date, bidder_name, notes, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id,
        Number(body.current_offer_price),
        body.offer_date || new Date().toISOString().slice(0, 10),
        body.initial_bidder_name || 'سوم محدّث',
        'تم تسجيله عند تعديل العقار',
        req.user.id
      );
    }

    db.exec('COMMIT');

    if (body.asking_price !== undefined && Number(body.asking_price) !== Number(existing.asking_price)) {
      logAudit(
        req.user.id,
        'price_change',
        'property',
        id,
        `تعديل سعر العقار (${existing.property_code || `#${id}`})`,
        existing.asking_price ?? '',
        body.asking_price ?? ''
      );
    }
    if (body.followup_status && body.followup_status !== existing.followup_status) {
      logAudit(
        req.user.id,
        'status_change',
        'property',
        id,
        `تغيير حالة العقار (${existing.property_code || `#${id}`})`,
        existing.followup_status,
        body.followup_status
      );
    }
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(400).json({ error: err.message || 'تعذر تحديث العقار' });
  }

  let priceDropMatches = [];
  if (!isDraft && body.asking_price !== undefined && Number(body.asking_price) > 0 && Number(existing.asking_price) > 0 && Number(body.asking_price) < Number(existing.asking_price)) {
    const updatedProp = db.prepare('SELECT * FROM properties WHERE id = ?').get(id);
    priceDropMatches = findClientsMatchingPriceDrop(updatedProp, Number(existing.asking_price), Number(body.asking_price));
  }

  res.json({
    id,
    property_code: isDraft ? null : nextCode,
    price_drop_matches: priceDropMatches,
    message: isDraft ? 'تم تحديث المسودة' : `تم حفظ التعديلات بنجاح (${nextCode})`,
  });
});

router.post('/:id/offers', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const { offer_amount, offer_date, bidder_name, bidder_phone, notes } = req.body || {};
  if (!offer_amount || Number(offer_amount) <= 0) {
    return res.status(400).json({ error: 'يرجى إدخال قيمة سوم صحيحة' });
  }
  if (bidder_phone && !isValidPhone(bidder_phone)) {
    return res.status(400).json({ error: 'يجب أن يتكون رقم هاتف السائم من 8 أرقام فقط' });
  }
  const prop = db.prepare('SELECT id FROM properties WHERE id = ?').get(id);
  if (!prop) return res.status(404).json({ error: 'العقار غير موجود' });

  db.prepare(`
    INSERT INTO property_offers (property_id, offer_amount, offer_date, bidder_name, bidder_phone, notes, recorded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, Number(offer_amount), offer_date || new Date().toISOString().slice(0, 10), bidder_name || '', bidder_phone || '', notes || '', req.user.id);

  db.prepare(`
    UPDATE properties SET current_offer_price = ?, last_followup_at = datetime('now'), updated_at = datetime('now') WHERE id = ?
  `).run(Number(offer_amount), id);

  res.status(201).json({ message: 'تم تسجيل السوم في السجل الزمني وتحديث السوم الحالي' });
});

// Internal cooperation request / notify responsible agent on duplicate property
router.post('/:id/request-cooperation', requireAuth, (req, res) => {
  const propertyId = Number(req.params.id);
  const prop = db.prepare(`
    SELECT p.id, p.property_code, p.created_by, u.full_name AS owner_agent_name
    FROM properties p
    LEFT JOIN users u ON u.id = p.created_by
    WHERE p.id = ?
  `).get(propertyId);
  if (!prop) return res.status(404).json({ error: 'العقار غير موجود' });

  const message = String(req.body?.message || `طلب تعاون داخلي على العقار ${prop.property_code || `#${prop.id}`}`).trim();
  db.prepare(`
    INSERT INTO cooperation_requests (property_id, requester_id, owner_agent_id, message)
    VALUES (?, ?, ?, ?)
  `).run(prop.id, req.user.id, prop.created_by, message);

  logAudit(req.user.id, 'cooperation_request', 'property', prop.id, `طلب تعاون داخلي مع الموظف ${prop.owner_agent_name}: ${message}`);

  res.status(201).json({
    message: `تم إرسال طلب التعاون الداخلي وإشعار الموظف المسؤول (${prop.owner_agent_name || 'المسؤول'}) بنجاح`,
  });
});

// ================= SMART EXCEL IMPORT (Admin / Manager) =================

function normalizeImportRow(raw = {}) {
  const opInput = String(raw.operation_type || 'بيع').trim();
  const opFound = OPERATION_TYPES.find((o) => o.value === opInput || o.label === opInput);
  const operation_type = opFound ? opFound.value : 'sale';

  const typeInput = String(raw.property_type || 'قسيمة').trim();
  const typeFound = PROPERTY_TYPES.find((t) => t.value === typeInput || t.label === typeInput || t.code === typeInput);
  const property_type = typeFound ? typeFound.value : 'villa';

  const area = String(raw.area || '').trim();
  let governorate = String(raw.governorate || '').trim();
  if (!governorate && area) {
    governorate = Object.keys(KUWAIT_LOCATIONS).find((g) => KUWAIT_LOCATIONS[g].includes(area)) || 'العاصمة';
  }

  return {
    owner_name: String(raw.owner_name || '').trim(),
    owner_phone: normalizePhone(raw.owner_phone || ''),
    operation_type,
    property_type,
    governorate: governorate || 'العاصمة',
    area,
    block: String(raw.block || '').trim(),
    plot_number: String(raw.plot_number || '').trim(),
    paci_number: normalizePhone(raw.paci_number || ''),
    site_nature: String(raw.site_nature || 'شارع واحد').trim(),
    area_sqm: raw.area_sqm ? Number(raw.area_sqm) : null,
    asking_price: raw.asking_price ? Number(String(raw.asking_price).replace(/\D/g, '')) : null,
  };
}

router.post('/import-preview', requireAuth, requireManagerOrAdmin, (req, res) => {
  const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const target = req.body?.target === 'draft' ? 'draft' : 'active';
  const valid_rows = [];
  const duplicate_rows = [];
  const invalid_rows = [];
  const report = [];

  const seenPaci = new Set();
  const seenLoc = new Set();

  rawRows.forEach((raw, idx) => {
    const row = normalizeImportRow(raw);
    const errors = [];
    if (target === 'active') {
      if (!isValidFullName(row.owner_name)) errors.push('اسم المالك يجب أن يكون ثنائياً');
      if (!isValidPhone(row.owner_phone)) errors.push('رقم الهاتف يجب أن يكون 8 أرقام');
      if (!row.area) errors.push('المنطقة مطلوبة');
      if (!row.block) errors.push('القطعة مطلوبة');
      if (!row.plot_number) errors.push('رقم القسيمة مطلوب');
    } else {
      if (!row.area) errors.push('المنطقة مطلوبة');
      if (row.owner_phone && !isValidPhone(row.owner_phone)) errors.push('رقم الهاتف إن وُجد يجب أن يكون 8 أرقام');
    }

    if (errors.length > 0) {
      invalid_rows.push(row);
      report.push({ row_index: idx + 1, status: 'invalid', reason: errors.join(' • '), row });
      return;
    }

    const locKey = row.area && row.plot_number ? `${row.area}|${row.block}|${row.plot_number}` : '';
    const paciKey = /^\d{8}$/.test(row.paci_number) ? row.paci_number : '';
    const dbDups = (row.area && row.plot_number) || paciKey
      ? findDuplicateProperties({
          governorate: row.governorate,
          area: row.area,
          block: row.block,
          plot_number: row.plot_number,
          paci_number: row.paci_number,
        })
      : [];

    if (dbDups.length > 0 || (locKey && seenLoc.has(locKey)) || (paciKey && seenPaci.has(paciKey))) {
      duplicate_rows.push(row);
      report.push({
        row_index: idx + 1,
        status: 'duplicate',
        reason: dbDups.length > 0 ? `مكرر في القاعدة (${dbDups[0].property_code || `#${dbDups[0].id}`})` : 'مكرر داخل الملف',
        row,
      });
      return;
    }

    if (locKey) seenLoc.add(locKey);
    if (paciKey) seenPaci.add(paciKey);
    valid_rows.push(row);
    report.push({ row_index: idx + 1, status: 'valid', reason: target === 'draft' ? 'صالح للمسودات' : 'صالح', row });
  });

  res.json({ valid_rows, duplicate_rows, invalid_rows, report });
});

router.post('/import-commit', requireAuth, requireManagerOrAdmin, (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const target = req.body?.target === 'draft' ? 'draft' : 'active';
  const isDraft = target === 'draft' ? 1 : 0;
  if (rows.length === 0) return res.status(400).json({ error: 'لا توجد صفوف صالحة للاستيراد' });

  let inserted = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    const ins = db.prepare(`
      INSERT INTO properties (
        property_code, is_draft, operation_type, property_type,
        governorate, area, block, plot_number, paci_number,
        area_sqm, site_nature, asking_price,
        source_type, owner_name_override, owner_phone_override,
        notes, created_by, followup_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'direct_owner', ?, ?, ?, ?, 'available')
    `);

    for (const r of rows) {
      const code = isDraft ? null : generateNextPropertyCode(r.property_type || 'villa');
      ins.run(
        code,
        isDraft,
        r.operation_type || 'sale',
        r.property_type || 'villa',
        r.governorate || 'العاصمة',
        r.area,
        r.block || '',
        r.plot_number || '',
        r.paci_number || '',
        r.area_sqm || null,
        r.site_nature || 'شارع واحد',
        r.asking_price || null,
        r.owner_name || '',
        r.owner_phone || '',
        isDraft ? 'مستورد كمسودة من Excel' : '',
        req.user.id
      );
      inserted++;
    }
    db.exec('COMMIT');
    logAudit(
      req.user.id,
      'import_data',
      'property',
      null,
      `استيراد ${inserted} ${isDraft ? 'مسودة' : 'عقار'} من ملف Excel`,
      '',
      String(inserted)
    );
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(400).json({ error: err.message || 'تعذر استيراد العقارات' });
  }

  res.status(201).json({
    inserted,
    message: `تم استيراد وحفظ ${inserted} ${isDraft ? 'مسودة' : 'عقار'} بنجاح`,
  });
});

router.post('/check-duplicate-media', requireAuth, (req, res) => {
  const { file_hashes = [], exclude_id = null } = req.body || {};
  const hashes = Array.isArray(file_hashes) ? file_hashes.filter(Boolean) : [];
  if (hashes.length === 0) return res.json({ matches: [] });
  const placeholders = hashes.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT pm.property_id, pm.file_hash, pm.media_category, p.property_code, p.area, p.governorate
    FROM property_media pm
    JOIN properties p ON p.id = pm.property_id
    WHERE pm.file_hash IN (${placeholders})
      AND COALESCE(p.is_deleted, 0) = 0
      ${exclude_id ? 'AND pm.property_id != ?' : ''}
    GROUP BY pm.property_id, pm.file_hash
  `).all(...(exclude_id ? [...hashes, Number(exclude_id)] : hashes));
  res.json({ matches: rows });
});

router.post('/:id/media', requireAuth, uploadMedia.array('files', 20), (req, res) => {
  const id = Number(req.params.id);
  const prop = db.prepare('SELECT id FROM properties WHERE id = ?').get(id);
  if (!prop) return res.status(404).json({ error: 'العقار غير موجود' });

  const mediaCategory = req.body?.media_category === 'floorplan' ? 'floorplan' : 'photo';

  const insert = db.prepare(`
    INSERT INTO property_media (property_id, media_type, media_category, file_path, file_name, file_hash, sort_order, is_cover)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM property_media WHERE property_id = ?').get(id).cnt;
  const uploaded = [];
  const duplicate_media_matches = [];

  (req.files || []).forEach((file, idx) => {
    const isVideo = file.mimetype.startsWith('video/');
    const filePath = `/uploads/media/${file.filename}`;
    let fileHash = '';
    try {
      const buf = fs.readFileSync(file.path);
      fileHash = crypto.createHash('sha256').update(buf).digest('hex');
    } catch {}

    if (fileHash) {
      const dupRows = db.prepare(`
        SELECT pm.property_id, p.property_code, p.area, pm.media_category
        FROM property_media pm
        JOIN properties p ON p.id = pm.property_id
        WHERE pm.file_hash = ? AND pm.property_id != ? AND COALESCE(p.is_deleted, 0) = 0
        GROUP BY pm.property_id
      `).all(fileHash, id);
      dupRows.forEach((d) => duplicate_media_matches.push({ ...d, file_name: file.originalname }));
    }

    const isCoverVal = existingCount === 0 && idx === 0 && !isVideo && mediaCategory === 'photo' ? 1 : 0;
    const info = insert.run(
      id,
      isVideo ? 'video' : 'image',
      mediaCategory,
      filePath,
      file.originalname,
      fileHash,
      existingCount + idx,
      isCoverVal
    );
    uploaded.push({
      id: info.lastInsertRowid,
      file_path: filePath,
      media_type: isVideo ? 'video' : 'image',
      media_category: mediaCategory,
      file_name: file.originalname,
      file_hash: fileHash,
      is_cover: isCoverVal,
      sort_order: existingCount + idx,
    });
  });

  res.status(201).json({ uploaded, duplicate_media_matches });
});

router.put('/:id/media/reorder', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const order = Array.isArray(req.body?.order) ? req.body.order : [];
  const stmt = db.prepare('UPDATE property_media SET sort_order = ? WHERE id = ? AND property_id = ?');
  order.forEach((mediaId, idx) => stmt.run(idx, Number(mediaId), id));
  res.json({ message: 'تم تحديث ترتيب الصور' });
});

router.put('/:id/media/:mediaId/cover', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const mediaId = Number(req.params.mediaId);
  db.prepare(`UPDATE property_media SET is_cover = 0 WHERE property_id = ? AND media_category = 'photo'`).run(id);
  db.prepare(`UPDATE property_media SET is_cover = 1 WHERE id = ? AND property_id = ?`).run(mediaId, id);
  res.json({ message: 'تم تعيين الصورة الرئيسية بنجاح' });
});

router.delete('/:id/media/:mediaId', requireAuth, (req, res) => {
  db.prepare('DELETE FROM property_media WHERE id = ? AND property_id = ?').run(Number(req.params.mediaId), Number(req.params.id));
  res.json({ message: 'تم حذف الوسيط' });
});

router.post('/:id/documents', requireAuth, uploadDocs.single('file'), (req, res) => {
  const id = Number(req.params.id);
  if (!req.file) return res.status(400).json({ error: 'يرجى إرفاق ملف' });

  const { doc_type = 'other', title = req.file.originalname } = req.body || {};
  const filePath = `/uploads/docs/${req.file.filename}`;
  const info = db.prepare(`
    INSERT INTO property_documents (property_id, doc_type, title, file_path, file_name, uploaded_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, doc_type, title, filePath, req.file.originalname, req.user.id);

  res.status(201).json({ id: info.lastInsertRowid, file_path: filePath, title });
});

router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM properties WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'العقار غير موجود' });
  db.prepare(`UPDATE properties SET is_deleted = 1, deleted_at = datetime('now'), deleted_by = ? WHERE id = ?`).run(req.user.id, id);
  logAudit(req.user.id, 'soft_delete', 'property', id, `حذف (أرشفة) العقار ${existing.property_code || id}`, existing.followup_status, 'deleted');
  res.json({ message: 'تم حذف العقار بنجاح (مع الاحتفاظ بسجل المحذوفات للمدير)' });
});

export default router;
