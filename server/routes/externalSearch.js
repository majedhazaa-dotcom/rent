import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import { checkExternalSite, fetchSiteListings, scoreExternalListing } from '../../shared/externalSearchEngine.js';

const router = express.Router();
const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

router.get('/meta', requireAuth, (req, res) => {
  const sites = db.prepare('SELECT * FROM external_sites ORDER BY id').all().map((s) => ({ ...s, is_active: s.is_active !== 0 }));
  const active_requests = db.prepare(`SELECT id, request_code, operation_type, property_type, preferred_areas, all_kuwait, budget_min, budget_max, min_area_sqm, max_area_sqm, status FROM client_requests WHERE is_draft = 0 AND approval_status = 'approved' AND status IN ('active', 'negotiating') AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC`).all()
    .map((r) => ({ ...r, preferred_areas: parseJson(r.preferred_areas, []), all_kuwait: Number(r.all_kuwait) === 1 }));
  const available_properties = db.prepare(`SELECT id, property_code, operation_type, property_type, governorate, area, area_sqm, asking_price, followup_status FROM properties WHERE is_draft = 0 AND followup_status IN ('available', 'negotiating') AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC`).all();
  const runs = db.prepare('SELECT * FROM external_search_runs ORDER BY id DESC LIMIT 10').all().map((r) => ({
    ...r,
    criteria_json: parseJson(r.criteria_json, {}),
    site_summaries_json: parseJson(r.site_summaries_json, []),
  }));
  res.json({ sites, active_requests, available_properties, runs, last_run: runs[0] || null });
});

router.post('/sites', requireAuth, async (req, res) => {
  const { name, url } = req.body || {};
  if (!String(name || '').trim() || !String(url || '').trim()) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الموقع والرابط الإلكتروني' });
  }
  const check = await checkExternalSite(String(url).trim());
  if (check.site_type === 'invalid') return res.status(400).json({ error: check.note });
  try {
    const info = db.prepare(`
      INSERT INTO external_sites (name, url, site_type, is_active, supports_offers, supports_buyers, last_checked_at, last_status, last_status_note, created_by)
      VALUES (?, ?, ?, 1, 1, 0, datetime('now'), ?, ?, ?)
    `).run(String(name).trim(), String(url).trim(), check.site_type, check.status, check.note, req.user.id);
    res.status(201).json(db.prepare('SELECT * FROM external_sites WHERE id = ?').get(info.lastInsertRowid));
  } catch {
    res.status(400).json({ error: 'هذا الرابط مسجل مسبقاً' });
  }
});

router.put('/sites/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM external_sites WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الموقع غير موجود' });
  const { name, url, is_active } = req.body || {};
  let nextUrl = existing.url;
  let siteType = existing.site_type;
  let lastStatus = existing.last_status;
  let lastNote = existing.last_status_note;
  if (url !== undefined && String(url).trim() !== existing.url) {
    const check = await checkExternalSite(String(url).trim());
    if (check.site_type === 'invalid') return res.status(400).json({ error: check.note });
    nextUrl = String(url).trim();
    siteType = check.site_type;
    lastStatus = check.status;
    lastNote = check.note;
  }
  db.prepare(`UPDATE external_sites SET name = ?, url = ?, site_type = ?, is_active = ?, last_status = ?, last_status_note = ? WHERE id = ?`)
    .run(name !== undefined ? String(name).trim() : existing.name, nextUrl, siteType, is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active, lastStatus, lastNote, id);
  res.json({ message: 'تم تحديث بيانات الموقع' });
});

router.post('/sites/:id/check', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const site = db.prepare('SELECT * FROM external_sites WHERE id = ?').get(id);
  if (!site) return res.status(404).json({ error: 'الموقع غير موجود' });
  const check = await checkExternalSite(site.url);
  db.prepare(`UPDATE external_sites SET site_type = ?, last_checked_at = datetime('now'), last_status = ?, last_status_note = ? WHERE id = ?`)
    .run(check.site_type, check.status, check.note, id);
  res.json({ ...check, site_id: id });
});

router.post('/run', requireAuth, async (req, res) => {
  const { mode = 'custom', site_ids = [], request_ids = [], property_ids = [], custom = {} } = req.body || {};
  if (!['offers', 'buyers', 'custom'].includes(mode)) return res.status(400).json({ error: 'وضع البحث غير صالح' });
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableEnded) ac.abort(); });

  const allSites = db.prepare('SELECT * FROM external_sites WHERE is_active = 1').all();
  const selectedSites = allSites.filter((s) => !site_ids.length || site_ids.map(Number).includes(s.id));
  if (selectedSites.length === 0) return res.status(400).json({ error: 'يرجى اختيار موقع إلكتروني مفعل واحد على الأقل' });

  const allReqs = db.prepare(`SELECT * FROM client_requests WHERE is_draft = 0 AND approval_status = 'approved' AND status IN ('active', 'negotiating') AND COALESCE(is_deleted, 0) = 0`).all();
  const allProps = db.prepare(`SELECT * FROM properties WHERE is_draft = 0 AND followup_status IN ('available', 'negotiating') AND COALESCE(is_deleted, 0) = 0`).all();

  const targets = mode === 'offers'
    ? allReqs.filter((r) => !request_ids.length || request_ids.map(Number).includes(r.id)).map((r) => ({
        kind: 'request', id: r.id, operation_type: r.operation_type, property_type: r.property_type,
        areas: parseJson(r.preferred_areas, []), all_kuwait: Number(r.all_kuwait) === 1,
        price_min: r.budget_min, price_max: r.budget_max, area_min: r.min_area_sqm, area_max: r.max_area_sqm,
      }))
    : mode === 'buyers'
    ? allProps.filter((p) => !property_ids.length || property_ids.map(Number).includes(p.id)).map((p) => ({
        kind: 'property', id: p.id, operation_type: p.operation_type, property_type: p.property_type,
        areas: [p.area].filter(Boolean), all_kuwait: false,
        price_min: null, price_max: p.asking_price, area_min: p.area_sqm, area_max: null,
      }))
    : [{
        kind: 'custom', id: null, operation_type: custom.operation_type || '', property_type: custom.property_type || '',
        areas: Array.isArray(custom.areas) ? custom.areas : [],
        all_kuwait: !Array.isArray(custom.areas) || custom.areas.length === 0,
        price_min: custom.price_min || null, price_max: custom.price_max || null,
        area_min: custom.area_min || null, area_max: custom.area_max || null,
      }];

  const siteSummaries = [];
  const collected = [];
  for (const site of selectedSites) {
    if (ac.signal.aborted) break;
    const fetched = await fetchSiteListings(site, ac.signal);
    if (!fetched.ok) {
      siteSummaries.push({ site_id: site.id, site_name: site.name, ok: false, count: 0, reason: fetched.reason });
      continue;
    }
    let matchedCount = 0;
    for (const item of fetched.listings) {
      if (mode === 'buyers' && item.listing_kind !== 'buyer_request') continue;
      if (mode === 'offers' && item.listing_kind === 'buyer_request') continue;
      let best = null;
      let bestTarget = null;
      for (const t of targets) {
        const scored = scoreExternalListing(item, t);
        if (scored && (!best || scored.score > best.score)) { best = scored; bestTarget = t; }
      }
      if (!best || best.score < 70) continue;
      matchedCount += 1;
      collected.push({ site_id: site.id, site_name: site.name, item, best, bestTarget });
    }
    siteSummaries.push({
      site_id: site.id, site_name: site.name, ok: true, fetched_total: fetched.listings.length, count: matchedCount,
      reason: matchedCount === 0 && mode === 'buyers' ? 'الموقع لم ينشر طلبات شراء/استئجار مطابقة في الإعلانات المتاحة' : '',
    });
  }

  const runInfo = db.prepare(`INSERT INTO external_search_runs (search_mode, criteria_json, site_ids_json, total_results, site_summaries_json, created_by) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(mode, JSON.stringify({ request_ids, property_ids, custom }), JSON.stringify(selectedSites.map((s) => s.id)), collected.length, JSON.stringify(siteSummaries), req.user.id);
  const runId = Number(runInfo.lastInsertRowid);

  const upsert = db.prepare(`
    INSERT INTO external_search_results (
      run_id, site_id, site_name, external_ad_id, external_url, listing_kind, advertiser_name, title,
      operation_type, property_type, governorate, area, area_sqm, price, specs_text, ad_date,
      matched_request_id, matched_property_id, match_score, match_reasons, match_differences, missing_fields, status, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)
    ON CONFLICT(site_id, external_url) DO UPDATE SET
      run_id = excluded.run_id, match_score = excluded.match_score, match_reasons = excluded.match_reasons,
      match_differences = excluded.match_differences, missing_fields = excluded.missing_fields, updated_at = datetime('now')
  `);
  for (const r of collected) {
    upsert.run(
      runId, r.site_id, r.site_name, r.item.external_ad_id, r.item.external_url, r.item.listing_kind, r.item.advertiser_name, r.item.title,
      r.item.operation_type, r.item.property_type, r.item.governorate, r.item.area, r.item.area_sqm, r.item.price, r.item.specs_text, r.item.ad_date,
      r.bestTarget?.kind === 'request' ? r.bestTarget.id : null,
      r.bestTarget?.kind === 'property' ? r.bestTarget.id : null,
      r.best.score, JSON.stringify(r.best.reasons), JSON.stringify(r.best.differences), JSON.stringify(r.item.missing_fields), req.user.id
    );
  }

  const run = db.prepare('SELECT * FROM external_search_runs WHERE id = ?').get(runId);
  res.json({ run, site_summaries: siteSummaries, total_results: collected.length });
});

router.get('/results', requireAuth, (req, res) => {
  const results = db.prepare('SELECT * FROM external_search_results ORDER BY match_score DESC, id DESC LIMIT 200').all().map((r) => ({
    ...r,
    match_reasons: parseJson(r.match_reasons, []),
    match_differences: parseJson(r.match_differences, []),
    missing_fields: parseJson(r.missing_fields, []),
  }));
  const runs = db.prepare('SELECT * FROM external_search_runs ORDER BY id DESC LIMIT 5').all().map((r) => ({
    ...r,
    site_summaries_json: parseJson(r.site_summaries_json, []),
  }));
  res.json({ results, last_run: runs[0] || null, runs });
});

router.post('/results/:id/status', requireAuth, (req, res) => {
  const { status, note = '' } = req.body || {};
  if (!['saved', 'following', 'excluded', 'new'].includes(status)) return res.status(400).json({ error: 'حالة غير صالحة' });
  if (status === 'excluded' && !String(note).trim()) return res.status(400).json({ error: 'يرجى تسجيل سبب الاستبعاد' });
  db.prepare(`
    UPDATE external_search_results SET status = ?, follow_note = CASE WHEN ? = 'following' THEN ? ELSE follow_note END,
      exclusion_reason = CASE WHEN ? = 'excluded' THEN ? ELSE exclusion_reason END, updated_at = datetime('now')
    WHERE id = ?
  `).run(status, status, String(note).trim(), status, String(note).trim(), Number(req.params.id));
  res.json({ message: 'تم تحديث حالة النتيجة الخارجية' });
});

router.post('/results/:id/import', requireAuth, (req, res) => {
  const item = db.prepare('SELECT * FROM external_search_results WHERE id = ?').get(Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'النتيجة غير موجودة' });
  if (item.status === 'imported' || item.imported_entity_id) {
    return res.status(409).json({ error: 'تم استيراد هذا الإعلان مسبقاً (منع التكرار)' });
  }
  const op = item.operation_type || 'sale';
  const propType = item.property_type || 'villa';
  const gov = item.governorate || 'العاصمة';
  const area = item.area || 'مدينة الكويت';

  if (item.listing_kind === 'buyer_request') {
    const info = db.prepare(`
      INSERT INTO client_requests (is_draft, client_name_text, operation_type, property_type, preferred_governorates, preferred_areas, budget_max, min_area_sqm, notes, status, approval_status, source_type, created_by)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'pending', 'external_broker', ?)
    `).run(item.advertiser_name || 'طلب مستورد من البحث الخارجي', op === 'sale' ? 'buy' : op, propType, JSON.stringify([gov]), JSON.stringify([area]),
      item.price || null, item.area_sqm || null, `مستورد من: ${item.site_name} (${item.external_url})\n${item.specs_text || ''}`, req.user.id);
    const id = Number(info.lastInsertRowid);
    db.prepare(`UPDATE external_search_results SET status = 'imported', imported_entity_type = 'client_request', imported_entity_id = ?, updated_at = datetime('now') WHERE id = ?`).run(id, item.id);
    logAudit(req.user.id, 'external_request_imported', 'client_request', id, `استيراد يدوي من ${item.site_name}`);
    return res.status(201).json({ entity_type: 'client_request', id, message: 'تم استيراد الطلب كمسودة للمراجعة والاعتماد اليدوي' });
  }

  const info = db.prepare(`
    INSERT INTO properties (is_draft, operation_type, property_type, governorate, area, area_sqm, asking_price, public_description, notes, source_type, followup_status, created_by)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, 'cooperating_office', 'available', ?)
  `).run(op === 'buy' ? 'sale' : op, propType, gov, area, item.area_sqm || null, item.price || null, item.specs_text || item.title,
    `مستورد للمراجعة من: ${item.site_name} (${item.external_url})`, req.user.id);
  const id = Number(info.lastInsertRowid);
  db.prepare(`UPDATE external_search_results SET status = 'imported', imported_entity_type = 'property', imported_entity_id = ?, updated_at = datetime('now') WHERE id = ?`).run(id, item.id);
  logAudit(req.user.id, 'external_property_imported', 'property', id, `استيراد يدوي من ${item.site_name}`);
  res.status(201).json({ entity_type: 'property', id, message: 'تم استيراد العقار كمسودة للمراجعة والاعتماد اليدوي' });
});

export default router;
