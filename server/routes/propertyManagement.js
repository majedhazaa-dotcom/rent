import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { requireAuth, logAudit, maskPropertyOwner } from '../middleware/auth.js';

const router = express.Router();

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

const isInternalOnly = (req, res, next) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'قسم إدارة العقارات متاح لموظفي شركة فيلا الداخليين فقط' });
  }
  next();
};

const hasPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
  if (key === 'pm_view' && user?.effective_permissions?.view_data) return true;
  return Boolean(user?.effective_permissions?.[key]);
};

router.get('/bootstrap', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض إدارة العقارات' });

  const staleSetting = db.prepare(`SELECT value FROM system_settings WHERE key = 'stale_property_days'`).get()?.value;
  const staleDays = Math.max(1, Number(staleSetting) || 30);
  const staleCutoff = new Date(Date.now() - staleDays * 86400000).toISOString().slice(0, 10);

  const rawProps = db.prepare(`SELECT * FROM properties ORDER BY is_pinned DESC, id DESC`).all();
  const rawReqs = db.prepare(`
    SELECT cr.*, c.full_name AS client_name, c.phone AS client_phone
    FROM client_requests cr LEFT JOIN clients c ON c.id = cr.client_id
    ORDER BY cr.is_pinned DESC, cr.id DESC
  `).all();

  const matchCountsProp = new Map();
  const matchCountsReq = new Map();
  try {
    db.prepare(`SELECT property_id, COUNT(*) AS c FROM match_opportunities WHERE is_active = 1 GROUP BY property_id`).all()
      .forEach((r) => matchCountsProp.set(Number(r.property_id), Number(r.c)));
    db.prepare(`SELECT request_id, COUNT(*) AS c FROM match_opportunities WHERE is_active = 1 GROUP BY request_id`).all()
      .forEach((r) => matchCountsReq.set(Number(r.request_id), Number(r.c)));
  } catch {}

  const mediaMap = new Map();
  try {
    db.prepare(`SELECT property_id, file_path, is_cover FROM property_media WHERE media_type = 'image' ORDER BY is_cover DESC, sort_order ASC, id ASC`).all()
      .forEach((m) => { if (!mediaMap.has(m.property_id)) mediaMap.set(m.property_id, m.file_path); });
  } catch {}

  const offerMap = new Map();
  try {
    db.prepare(`SELECT property_id, MAX(offer_amount) AS max_offer, COUNT(*) AS offer_count FROM property_offers GROUP BY property_id`).all()
      .forEach((o) => offerMap.set(Number(o.property_id), o));
  } catch {}

  const dupCounter = new Map();
  for (const p of rawProps) {
    if (p.is_deleted) continue;
    const key = `${p.governorate}|${p.area}|${p.block}|${p.plot_number}`.trim();
    if (p.block && p.plot_number) dupCounter.set(key, (dupCounter.get(key) || 0) + 1);
  }

  const officeNameMap = new Map();
  try {
    db.prepare('SELECT id, office_name FROM cooperating_offices').all().forEach((o) => officeNameMap.set(Number(o.id), o.office_name));
  } catch {}

  const canSeeDeleted = hasPerm(req.user, 'pm_delete') || hasPerm(req.user, 'pm_restore') || hasPerm(req.user, 'pm_permanent_delete');
  const properties = rawProps
    .filter((p) => !p.is_deleted || canSeeDeleted)
    .map((p) => {
      const masked = maskPropertyOwner(p, req.user);
      const sqm = Number(p.area_sqm) || 0;
      const price = Number(p.asking_price) || 0;
      const key = `${p.governorate}|${p.area}|${p.block}|${p.plot_number}`.trim();
      const lastDate = String(p.updated_at || p.created_at || '').slice(0, 10);
      return {
        ...masked,
        cooperating_office_name: p.cooperating_office_id ? (officeNameMap.get(Number(p.cooperating_office_id)) || '') : '',
        general_specs: parseJson(p.general_specs, {}),
        technical_specs: parseJson(p.technical_specs, {}),
        price_per_sqm: sqm > 0 && price > 0 ? Math.round(price / sqm) : 0,
        match_count: matchCountsProp.get(Number(p.id)) || 0,
        cover_image: mediaMap.get(Number(p.id)) || null,
        offer_summary: offerMap.get(Number(p.id)) || { max_offer: null, offer_count: 0 },
        is_stale: !p.is_draft && !p.is_deleted && !p.is_archived && (p.followup_status === 'available') && lastDate <= staleCutoff,
        is_duplicate: Boolean(p.block && p.plot_number && (dupCounter.get(key) || 0) > 1),
      };
    });

  const requests = rawReqs
    .filter((r) => !r.is_deleted || canSeeDeleted)
    .map((r) => ({
      ...r,
      preferred_governorates: parseJson(r.preferred_governorates, []),
      preferred_areas: parseJson(r.preferred_areas, []),
      match_count: matchCountsReq.get(Number(r.id)) || 0,
      client_phone: hasPerm(req.user, 'view_sources_phones') ? r.client_phone : 'مخفي',
    }));

  const activeProps = properties.filter((p) => !p.is_deleted && !p.is_archived && !p.is_draft);
  const notClosed = (p) => !['sold', 'rented'].includes(p.followup_status);
  const counters = {
    total_properties: activeProps.length,
    sale_properties: activeProps.filter((p) => p.operation_type === 'sale' && notClosed(p)).length,
    exchange_properties: activeProps.filter((p) => p.operation_type === 'exchange' && notClosed(p)).length,
    rent_properties: activeProps.filter((p) => p.operation_type === 'rent' && notClosed(p)).length,
    client_requests: requests.filter((r) => !r.is_deleted && !r.is_archived && !r.is_draft).length,
    available_properties: activeProps.filter((p) => (p.followup_status || 'available') === 'available').length,
    negotiating_properties: activeProps.filter((p) => p.followup_status === 'negotiating').length,
    sold_properties: activeProps.filter((p) => p.followup_status === 'sold').length,
    rented_properties: activeProps.filter((p) => p.followup_status === 'rented').length,
    sold_rented_properties: activeProps.filter((p) => ['sold', 'rented'].includes(p.followup_status)).length,
    stale_properties: activeProps.filter((p) => p.is_stale).length,
    pending_approval: activeProps.filter((p) => p.approval_status === 'pending').length + requests.filter((r) => !r.is_deleted && r.approval_status === 'pending').length,
    drafts: properties.filter((p) => !p.is_deleted && p.is_draft).length + requests.filter((r) => !r.is_deleted && r.is_draft).length,
  };

  const prefsRow = db.prepare('SELECT * FROM pm_user_preferences WHERE user_id = ?').get(req.user.id);
  const staff = db.prepare('SELECT id, full_name, phone FROM our_staff WHERE is_active = 1 ORDER BY full_name').all();
  const offices = db.prepare('SELECT id, office_name FROM cooperating_offices ORDER BY office_name').all();
  const brokers = db.prepare('SELECT id, full_name FROM external_brokers ORDER BY full_name').all();

  res.json({
    properties,
    requests,
    counters,
    preferences: {
      saved_searches: parseJson(prefsRow?.saved_searches_json, []),
      view_prefs: parseJson(prefsRow?.view_prefs_json, {}),
      recent_viewed: parseJson(prefsRow?.recent_viewed_json, []),
    },
    staff,
    offices,
    brokers,
  });
});

router.post('/preferences', requireAuth, isInternalOnly, (req, res) => {
  const b = req.body || {};
  const ex = db.prepare('SELECT * FROM pm_user_preferences WHERE user_id = ?').get(req.user.id);
  const savedSearches = b.saved_searches !== undefined ? JSON.stringify(b.saved_searches) : (ex?.saved_searches_json || '[]');
  const viewPrefs = b.view_prefs !== undefined ? JSON.stringify(b.view_prefs) : (ex?.view_prefs_json || '{}');
  const recentViewed = b.recent_viewed !== undefined ? JSON.stringify(b.recent_viewed) : (ex?.recent_viewed_json || '[]');
  db.prepare(`
    INSERT INTO pm_user_preferences (user_id, saved_searches_json, view_prefs_json, recent_viewed_json, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      saved_searches_json = excluded.saved_searches_json,
      view_prefs_json = excluded.view_prefs_json,
      recent_viewed_json = excluded.recent_viewed_json,
      updated_at = datetime('now')
  `).run(req.user.id, savedSearches, viewPrefs, recentViewed);
  res.json({ ok: true });
});

router.post('/property/:id/toggle-flag', requireAuth, isInternalOnly, (req, res) => {
  const id = Number(req.params.id);
  const { flag } = req.body || {};
  if (!['is_favorite', 'is_pinned', 'is_archived'].includes(flag)) return res.status(400).json({ error: 'حقل غير صالح' });
  if (flag === 'is_archived' && !hasPerm(req.user, 'pm_update_status')) return res.status(403).json({ error: 'لا تملك صلاحية الأرشفة' });
  const row = db.prepare(`SELECT id, ${flag} AS val FROM properties WHERE id = ?`).get(id);
  if (!row) return res.status(404).json({ error: 'العقار غير موجود' });
  const next = row.val ? 0 : 1;
  db.prepare(`UPDATE properties SET ${flag} = ? WHERE id = ?`).run(next, id);
  res.json({ id, [flag]: Boolean(next) });
});

router.post('/property/:id/copy', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_copy')) return res.status(403).json({ error: 'لا تملك صلاحية نسخ العقارات' });
  const id = Number(req.params.id);
  const src = db.prepare('SELECT * FROM properties WHERE id = ?').get(id);
  if (!src) return res.status(404).json({ error: 'العقار الأصلي غير موجود' });

  const { keep_owner_source = true, asking_price, area_sqm, notes } = req.body || {};
  const draftCode = `DRAFT-${Date.now().toString().slice(-6)}`;
  const info = db.prepare(`
    INSERT INTO properties (
      property_code, is_draft, operation_type, property_type, governorate, area,
      block, street, avenue, plot_number, map_url, kuwait_finder_url, paci_number,
      area_sqm, dimensions, frontage, site_nature, property_directions, chalet_row,
      general_specs, technical_specs, sale_method, rent_period, asking_price,
      source_type, assigned_agent_id, assigned_agent_name, assigned_agent_phone,
      owner_client_id, owner_name_override, owner_phone_override, cooperating_office_id,
      notes, created_by, followup_status
    ) VALUES (
      ?, 1, ?, ?, ?, ?,
      '', '', '', '', '', '', '',
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, 'available'
    )
  `).run(
    draftCode,
    src.operation_type,
    src.property_type,
    src.governorate,
    src.area,
    area_sqm !== undefined && area_sqm !== '' ? Number(area_sqm) : src.area_sqm,
    src.dimensions || '',
    src.frontage || '',
    src.site_nature || '',
    src.property_directions || '',
    src.chalet_row || '',
    src.general_specs || '{}',
    src.technical_specs || '{}',
    src.sale_method || 'limit',
    src.rent_period || 'monthly',
    asking_price !== undefined && asking_price !== '' ? Number(asking_price) : src.asking_price,
    keep_owner_source ? (src.source_type || 'direct_office') : 'direct_office',
    src.assigned_agent_id || null,
    src.assigned_agent_name || '',
    src.assigned_agent_phone || '',
    keep_owner_source ? (src.owner_client_id || null) : null,
    keep_owner_source ? (src.owner_name_override || '') : '',
    keep_owner_source ? (src.owner_phone_override || '') : '',
    keep_owner_source ? (src.cooperating_office_id || null) : null,
    notes !== undefined ? String(notes) : (src.notes || ''),
    req.user.id
  );
  const newId = Number(info.lastInsertRowid);
  logAudit(req.user.id, 'pm_property_copied', 'properties', newId, `إنشاء نسخة مسودة (${draftCode}) من العقار #${id}`, '', JSON.stringify({ source_id: id }));
  res.status(201).json({ id: newId, property_code: draftCode, message: 'تم إنشاء نسخة مسودة جديدة بنجاح دون التأثير على السجل الأصلي' });
});

router.post('/property/:id/soft-delete', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_delete')) return res.status(403).json({ error: 'لا تملك صلاحية الحذف' });
  const id = Number(req.params.id);
  db.prepare(`UPDATE properties SET is_deleted = 1, deleted_at = datetime('now'), deleted_by = ? WHERE id = ?`).run(req.user.id, id);
  try { db.prepare(`UPDATE match_opportunities SET is_active = 0 WHERE property_id = ?`).run(id); } catch {}
  logAudit(req.user.id, 'pm_property_deleted', 'properties', id, `نقل العقار #${id} إلى سلة المحذوفات`, '', '');
  res.json({ message: 'تم نقل العقار إلى سلة المحذوفات' });
});

router.post('/property/:id/restore', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_restore')) return res.status(403).json({ error: 'لا تملك صلاحية الاستعادة' });
  const id = Number(req.params.id);
  db.prepare(`UPDATE properties SET is_deleted = 0, deleted_at = NULL, deleted_by = NULL WHERE id = ?`).run(id);
  logAudit(req.user.id, 'pm_property_restored', 'properties', id, `استعادة العقار #${id} من سلة المحذوفات`, '', '');
  res.json({ message: 'تمت استعادة العقار بنجاح' });
});

function hasLinkedFinancialRecordsSqlite(propertyId) {
  try {
    const deal = db.prepare(`SELECT id FROM acc_deals WHERE property_id = ? LIMIT 1`).get(propertyId);
    if (deal) return true;
  } catch {}
  return false;
}

function permanentlyDeletePropertySqlite(propertyId) {
  try { db.prepare(`DELETE FROM property_followups WHERE property_id = ?`).run(propertyId); } catch {}
  try { db.prepare(`DELETE FROM property_price_history WHERE property_id = ?`).run(propertyId); } catch {}
  try { db.prepare(`DELETE FROM property_offers WHERE property_id = ?`).run(propertyId); } catch {}
  try { db.prepare(`DELETE FROM match_opportunities WHERE property_id = ?`).run(propertyId); } catch {}
  try { db.prepare(`DELETE FROM dispatch_logs WHERE entity_type = 'property' AND entity_id = ?`).run(propertyId); } catch {}
  db.prepare(`DELETE FROM properties WHERE id = ?`).run(propertyId);
}

router.delete('/property/:id/permanent', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_permanent_delete')) {
    return res.status(403).json({ error: 'لا تملك صلاحية الحذف النهائي من قاعدة البيانات' });
  }
  const id = Number(req.params.id);
  const prop = db.prepare(`SELECT id, property_code FROM properties WHERE id = ?`).get(id);
  if (!prop) return res.status(404).json({ error: 'العقار غير موجود' });
  if (hasLinkedFinancialRecordsSqlite(id)) {
    return res.status(409).json({ error: 'لا يمكن الحذف النهائي لوجود صفقات أو سجلات مالية مرتبطة بهذا العقار' });
  }
  permanentlyDeletePropertySqlite(id);
  logAudit(req.user.id, 'pm_property_permanent_deleted', 'properties', id, `الحذف النهائي للعقار (${prop.property_code || `#${id}`}) من قاعدة البيانات`, JSON.stringify({ property_code: prop.property_code }), '');
  res.json({ message: 'تم حذف العقار نهائياً من قاعدة البيانات' });
});

router.post('/trash/bulk-permanent-delete', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_permanent_delete')) {
    return res.status(403).json({ error: 'لا تملك صلاحية الحذف النهائي من قاعدة البيانات' });
  }
  const { entity = 'property', ids = [] } = req.body || {};
  const idList = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
  if (!idList.length) return res.status(400).json({ error: 'يرجى تحديد سجل واحد على الأقل' });

  const deleted = [];
  const skipped = [];
  if (entity === 'request') {
    for (const id of idList) {
      try { db.prepare(`DELETE FROM match_opportunities WHERE request_id = ?`).run(id); } catch {}
      db.prepare(`DELETE FROM client_requests WHERE id = ?`).run(id);
      deleted.push(id);
    }
  } else {
    for (const id of idList) {
      if (hasLinkedFinancialRecordsSqlite(id)) {
        skipped.push(id);
      } else {
        permanentlyDeletePropertySqlite(id);
        deleted.push(id);
      }
    }
  }
  logAudit(req.user.id, 'pm_trash_bulk_deleted', entity === 'request' ? 'client_requests' : 'properties', null, `حذف نهائي جماعي (${deleted.length} تم حذفه، ${skipped.length} مرتبط بسجلات مالية)`, '', JSON.stringify({ deleted, skipped }));
  res.json({
    deletedCount: deleted.length,
    skippedCount: skipped.length,
    message: skipped.length > 0
      ? `تم حذف ${deleted.length} سجل نهائياً، وتم استثناء ${skipped.length} عقار لارتباطه بصفقات أو سجلات مالية`
      : `تم حذف ${deleted.length} سجل نهائياً من قاعدة البيانات`,
  });
});

router.post('/trash/empty', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_permanent_delete')) {
    return res.status(403).json({ error: 'لا تملك صلاحية إفراغ سلة المحذوفات' });
  }
  const { entity = 'property' } = req.body || {};
  const deleted = [];
  const skipped = [];
  if (entity === 'request') {
    const rows = db.prepare(`SELECT id FROM client_requests WHERE COALESCE(is_deleted, 0) = 1`).all();
    for (const r of rows) {
      try { db.prepare(`DELETE FROM match_opportunities WHERE request_id = ?`).run(r.id); } catch {}
      db.prepare(`DELETE FROM client_requests WHERE id = ?`).run(r.id);
      deleted.push(r.id);
    }
  } else {
    const rows = db.prepare(`SELECT id FROM properties WHERE COALESCE(is_deleted, 0) = 1`).all();
    for (const r of rows) {
      if (hasLinkedFinancialRecordsSqlite(r.id)) {
        skipped.push(r.id);
      } else {
        permanentlyDeletePropertySqlite(r.id);
        deleted.push(r.id);
      }
    }
  }
  logAudit(req.user.id, 'pm_trash_emptied', entity === 'request' ? 'client_requests' : 'properties', null, `إفراغ سلة المحذوفات (${deleted.length} تم حذفه، ${skipped.length} مستثنى)`, '', JSON.stringify({ deleted, skipped }));
  res.json({
    deletedCount: deleted.length,
    skippedCount: skipped.length,
    message: skipped.length > 0
      ? `تم إفراغ ${deleted.length} سجل نهائياً، وتم الإبقاء على ${skipped.length} عقار لارتباطه بصفقات أو سجلات مالية`
      : `تم إفراغ سلة المحذوفات بالكامل (${deleted.length} سجل)`,
  });
});

router.post('/request/:id/soft-delete', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_delete')) return res.status(403).json({ error: 'لا تملك صلاحية الحذف' });
  const id = Number(req.params.id);
  db.prepare(`UPDATE client_requests SET is_deleted = 1, deleted_at = datetime('now'), deleted_by = ? WHERE id = ?`).run(req.user.id, id);
  try { db.prepare(`UPDATE match_opportunities SET is_active = 0 WHERE request_id = ?`).run(id); } catch {}
  logAudit(req.user.id, 'pm_request_deleted', 'client_requests', id, `نقل طلب العميل #${id} إلى سلة المحذوفات`, '', '');
  res.json({ message: 'تم نقل الطلب إلى سلة المحذوفات' });
});

router.post('/request/:id/restore', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_restore')) return res.status(403).json({ error: 'لا تملك صلاحية الاستعادة' });
  const id = Number(req.params.id);
  db.prepare(`UPDATE client_requests SET is_deleted = 0, deleted_at = NULL, deleted_by = NULL WHERE id = ?`).run(id);
  logAudit(req.user.id, 'pm_request_restored', 'client_requests', id, `استعادة طلب العميل #${id} من سلة المحذوفات`, '', '');
  res.json({ message: 'تمت استعادة الطلب بنجاح' });
});

router.post('/bulk-action', requireAuth, isInternalOnly, (req, res) => {
  const { entity = 'property', ids = [], action, value } = req.body || {};
  const idList = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
  if (!idList.length) return res.status(400).json({ error: 'يرجى تحديد سجل واحد على الأقل' });

  const table = entity === 'request' ? 'client_requests' : 'properties';
  if (action === 'soft_delete') {
    if (!hasPerm(req.user, 'pm_delete')) return res.status(403).json({ error: 'لا تملك صلاحية الحذف' });
    for (const id of idList) {
      db.prepare(`UPDATE ${table} SET is_deleted = 1, deleted_at = datetime('now'), deleted_by = ? WHERE id = ?`).run(req.user.id, id);
    }
  } else if (action === 'restore') {
    if (!hasPerm(req.user, 'pm_restore')) return res.status(403).json({ error: 'لا تملك صلاحية الاستعادة' });
    for (const id of idList) {
      db.prepare(`UPDATE ${table} SET is_deleted = 0, deleted_at = NULL, deleted_by = NULL WHERE id = ?`).run(id);
    }
  } else {
    if (!hasPerm(req.user, 'pm_update_status')) return res.status(403).json({ error: 'لا تملك صلاحية التحديث الجماعي' });
    if (action === 'touch_update') {
      for (const id of idList) db.prepare(`UPDATE ${table} SET updated_at = datetime('now') WHERE id = ?`).run(id);
    } else if (action === 'update_status' && entity === 'property') {
      for (const id of idList) db.prepare(`UPDATE properties SET followup_status = ?, updated_at = datetime('now') WHERE id = ?`).run(String(value || 'available'), id);
    } else if (action === 'assign_staff' && entity === 'property') {
      const st = db.prepare('SELECT id, full_name, phone FROM our_staff WHERE id = ?').get(Number(value));
      if (!st) return res.status(404).json({ error: 'الموظف غير موجود' });
      for (const id of idList) {
        db.prepare(`UPDATE properties SET assigned_agent_id = ?, assigned_agent_name = ?, assigned_agent_phone = ?, updated_at = datetime('now') WHERE id = ?`)
          .run(st.id, st.full_name, st.phone || '', id);
      }
    } else if (action === 'archive') {
      for (const id of idList) db.prepare(`UPDATE ${table} SET is_archived = 1 WHERE id = ?`).run(id);
    }
  }

  logAudit(req.user.id, 'pm_bulk_action', table, null, `إجراء جماعي (${action}) على ${idList.length} سجل`, '', JSON.stringify({ ids: idList, value }));
  res.json({ message: `تم تنفيذ الإجراء على ${idList.length} سجل بنجاح` });
});

router.get('/property/:id/full-history', requireAuth, isInternalOnly, (req, res) => {
  const id = Number(req.params.id);
  const priceHistory = db.prepare('SELECT * FROM property_price_history WHERE property_id = ? ORDER BY id DESC').all(id);
  const offers = db.prepare('SELECT * FROM property_offers WHERE property_id = ? ORDER BY id DESC').all(id);
  const followups = db.prepare('SELECT * FROM property_followups WHERE property_id = ? ORDER BY id DESC').all(id);
  const dispatchLogs = db.prepare(`SELECT * FROM dispatch_logs WHERE entity_type = 'property' AND entity_id = ? ORDER BY id DESC`).all(id);
  const auditLogs = db.prepare(`SELECT * FROM audit_logs WHERE (entity_type = 'properties' OR entity_type = 'property') AND entity_id = ? ORDER BY id DESC LIMIT 50`).all(id);
  res.json({ price_history: priceHistory, offers, followups, dispatch_logs: dispatchLogs, audit_logs: auditLogs });
});

router.post('/bundles', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'pm_dispatch')) return res.status(403).json({ error: 'لا تملك صلاحية تجهيز روابط العروض' });
  const { title = 'مجموعة عروض عقارية مختارة', property_ids = [] } = req.body || {};
  const ids = (Array.isArray(property_ids) ? property_ids : []).map(Number).filter(Boolean);
  if (!ids.length) return res.status(400).json({ error: 'يرجى تحديد عقار واحد على الأقل' });
  const token = crypto.randomBytes(8).toString('hex');
  db.prepare(`INSERT INTO shared_offer_bundles (token, title, property_ids_json, created_by) VALUES (?, ?, ?, ?)`)
    .run(token, String(title).trim(), JSON.stringify(ids), req.user.id);
  logAudit(req.user.id, 'pm_bundle_created', 'shared_offer_bundles', null, `إنشاء رابط عروض تفاعلي (${ids.length} عقارات)`, '', JSON.stringify({ token, ids }));
  res.status(201).json({ token, url: `/?bundle=${token}`, message: 'تم إنشاء رابط العروض التفاعلي للعميل' });
});

router.get('/public/bundle/:token', (req, res) => {
  const row = db.prepare('SELECT * FROM shared_offer_bundles WHERE token = ?').get(String(req.params.token));
  if (!row) return res.status(404).json({ error: 'رابط العروض غير موجود أو منتهي' });
  const ids = parseJson(row.property_ids_json, []).map(Number).filter(Boolean);
  const props = ids.length
    ? db.prepare(`SELECT id, property_code, operation_type, property_type, governorate, area, area_sqm, asking_price, sale_method, public_description, general_specs FROM properties WHERE id IN (${ids.map(() => '?').join(',')}) AND COALESCE(is_deleted, 0) = 0`).all(...ids)
    : [];
  const companyName = db.prepare(`SELECT value FROM system_settings WHERE key = 'company_name'`).get()?.value || 'فيلا لأعمال السمسرة';
  const companyPhone = db.prepare(`SELECT value FROM system_settings WHERE key = 'company_phone'`).get()?.value || '';
  res.json({
    title: row.title,
    company_name: companyName,
    company_phone: companyPhone,
    properties: props,
    feedback: parseJson(row.client_feedback_json, {}),
  });
});

router.post('/public/bundle/:token/feedback', (req, res) => {
  const row = db.prepare('SELECT * FROM shared_offer_bundles WHERE token = ?').get(String(req.params.token));
  if (!row) return res.status(404).json({ error: 'رابط العروض غير موجود' });
  const { liked_ids = [], client_note = '', client_name = '' } = req.body || {};
  const fb = { liked_ids: liked_ids.map(Number), client_note: String(client_note), client_name: String(client_name), updated_at: new Date().toISOString() };
  db.prepare('UPDATE shared_offer_bundles SET client_feedback_json = ? WHERE id = ?').run(JSON.stringify(fb), row.id);
  res.json({ message: 'تم تسجيل اختياراتك وملاحظاتك وإرسالها لمستشار العقار', feedback: fb });
});

export default router;
