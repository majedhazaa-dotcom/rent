import { checkExternalSite, fetchSiteListings, scoreExternalListing } from '../../shared/externalSearchEngine.js';

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

export function registerExternalSearchRoutes(app, { requireAuth, getSupabase, logAudit }) {
  app.get('/api/external-search/meta', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const [{ data: sites }, { data: reqs }, { data: props }, { data: runs }, { data: weights }] = await Promise.all([
      sb.from('external_sites').select('*').order('id'),
      sb.from('client_requests').select('id, request_code, operation_type, property_type, preferred_areas, all_kuwait, budget_min, budget_max, min_area_sqm, max_area_sqm, status, approval_status, is_draft').eq('is_draft', false).eq('approval_status', 'approved').in('status', ['active', 'negotiating']).order('id', { ascending: false }),
      sb.from('properties').select('id, property_code, operation_type, property_type, governorate, area, area_sqm, asking_price, followup_status, is_draft').eq('is_draft', false).in('followup_status', ['available', 'negotiating']).order('id', { ascending: false }),
      sb.from('external_search_runs').select('*').order('id', { ascending: false }).limit(10),
      sb.from('system_settings').select('key, value').like('key', 'match_%'),
    ]);
    res.json({
      sites: sites || [],
      active_requests: reqs || [],
      available_properties: props || [],
      runs: runs || [],
      last_run: runs?.[0] || null,
      weights: weights || [],
    });
  });

  app.post('/api/external-search/sites', requireAuth, async (req, res) => {
    const { name, url } = req.body || {};
    if (!String(name || '').trim() || !String(url || '').trim()) {
      return res.status(400).json({ error: 'يرجى إدخال اسم الموقع والرابط الإلكتروني' });
    }
    const check = await checkExternalSite(String(url).trim());
    if (check.site_type === 'invalid') return res.status(400).json({ error: check.note });
    const sb = getSupabase();
    const { data, error } = await sb.from('external_sites').insert({
      name: String(name).trim(),
      url: String(url).trim(),
      site_type: check.site_type,
      is_active: true,
      supports_offers: true,
      supports_buyers: false,
      last_checked_at: new Date().toISOString(),
      last_status: check.status,
      last_status_note: check.note,
      created_by: req.user.id,
    }).select('*').single();
    if (error) return res.status(400).json({ error: error.message.includes('duplicate') ? 'هذا الرابط مسجل مسبقاً' : error.message });
    res.status(201).json(data);
  });

  app.put('/api/external-search/sites/:id', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const { name, url, is_active } = req.body || {};
    const upd = {};
    if (name !== undefined) upd.name = String(name).trim();
    if (is_active !== undefined) upd.is_active = Boolean(is_active);
    if (url !== undefined) {
      const check = await checkExternalSite(String(url).trim());
      if (check.site_type === 'invalid') return res.status(400).json({ error: check.note });
      upd.url = String(url).trim();
      upd.site_type = check.site_type;
      upd.last_checked_at = new Date().toISOString();
      upd.last_status = check.status;
      upd.last_status_note = check.note;
    }
    const { error } = await sb.from('external_sites').update(upd).eq('id', Number(req.params.id));
    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'تم تحديث بيانات الموقع' });
  });

  app.post('/api/external-search/sites/:id/check', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const { data: site } = await sb.from('external_sites').select('*').eq('id', Number(req.params.id)).maybeSingle();
    if (!site) return res.status(404).json({ error: 'الموقع غير موجود' });
    const check = await checkExternalSite(site.url);
    await sb.from('external_sites').update({
      site_type: check.site_type,
      last_checked_at: new Date().toISOString(),
      last_status: check.status,
      last_status_note: check.note,
    }).eq('id', site.id);
    res.json({ ...check, site_id: site.id });
  });

  app.post('/api/external-search/run', requireAuth, async (req, res) => {
    const { mode = 'custom', site_ids = [], request_ids = [], property_ids = [], custom = {} } = req.body || {};
    if (!['offers', 'buyers', 'custom'].includes(mode)) return res.status(400).json({ error: 'وضع البحث غير صالح' });
    const sb = getSupabase();
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ac.abort(); });

    const [{ data: allSites }, { data: allReqs }, { data: allProps }, { data: existingResults }] = await Promise.all([
      sb.from('external_sites').select('*').eq('is_active', true),
      sb.from('client_requests').select('*').eq('is_draft', false).eq('approval_status', 'approved').in('status', ['active', 'negotiating']),
      sb.from('properties').select('*').eq('is_draft', false).in('followup_status', ['available', 'negotiating']),
      sb.from('external_search_results').select('id, site_id, external_url, status, follow_note, exclusion_reason, imported_entity_id, imported_entity_type'),
    ]);

    const selectedSites = (allSites || []).filter((s) => !site_ids.length || site_ids.map(Number).includes(s.id));
    if (selectedSites.length === 0) return res.status(400).json({ error: 'يرجى اختيار موقع إلكتروني مفعل واحد على الأقل' });

    const targets = mode === 'offers'
      ? (allReqs || []).filter((r) => !request_ids.length || request_ids.map(Number).includes(r.id)).map((r) => ({
          kind: 'request',
          id: r.id,
          operation_type: r.operation_type,
          property_type: r.property_type,
          areas: parseJson(r.preferred_areas, []),
          all_kuwait: Boolean(r.all_kuwait),
          price_min: r.budget_min,
          price_max: r.budget_max,
          area_min: r.min_area_sqm,
          area_max: r.max_area_sqm,
        }))
      : mode === 'buyers'
      ? (allProps || []).filter((p) => !property_ids.length || property_ids.map(Number).includes(p.id)).map((p) => ({
          kind: 'property',
          id: p.id,
          operation_type: p.operation_type,
          property_type: p.property_type,
          areas: [p.area].filter(Boolean),
          all_kuwait: false,
          price_min: null,
          price_max: p.asking_price,
          area_min: p.area_sqm,
          area_max: null,
        }))
      : [{
          kind: 'custom',
          id: null,
          operation_type: custom.operation_type || '',
          property_type: custom.property_type || '',
          areas: Array.isArray(custom.areas) ? custom.areas : [],
          all_kuwait: !Array.isArray(custom.areas) || custom.areas.length === 0,
          price_min: custom.price_min || null,
          price_max: custom.price_max || null,
          area_min: custom.area_min || null,
          area_max: custom.area_max || null,
        }];

    const existingMap = new Map((existingResults || []).map((e) => [`${e.site_id}:${e.external_url}`, e]));
    const siteSummaries = [];
    const collectedRows = [];
    const nowIso = new Date().toISOString();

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
          if (scored && (!best || scored.score > best.score)) {
            best = scored;
            bestTarget = t;
          }
        }
        if (!best || best.score < 70) continue;

        matchedCount += 1;
        const prev = existingMap.get(`${site.id}:${item.external_url}`);
        collectedRows.push({
          site_id: site.id,
          site_name: site.name,
          external_ad_id: item.external_ad_id,
          external_url: item.external_url,
          listing_kind: item.listing_kind,
          advertiser_name: item.advertiser_name,
          title: item.title,
          operation_type: item.operation_type,
          property_type: item.property_type,
          governorate: item.governorate,
          area: item.area,
          area_sqm: item.area_sqm,
          price: item.price,
          specs_text: item.specs_text,
          ad_date: item.ad_date,
          matched_request_id: bestTarget?.kind === 'request' ? bestTarget.id : null,
          matched_property_id: bestTarget?.kind === 'property' ? bestTarget.id : null,
          match_score: best.score,
          match_reasons: best.reasons,
          match_differences: best.differences,
          missing_fields: item.missing_fields,
          status: prev ? prev.status : 'new',
          created_by: req.user.id,
          updated_at: nowIso,
        });
      }

      siteSummaries.push({
        site_id: site.id,
        site_name: site.name,
        ok: true,
        fetched_total: fetched.listings.length,
        count: matchedCount,
        reason: matchedCount === 0 && mode === 'buyers' ? 'الموقع لم ينشر طلبات شراء/استئجار مطابقة في الإعلانات المتاحة' : '',
      });
    }

    const { data: run } = await sb.from('external_search_runs').insert({
      search_mode: mode,
      criteria_json: { request_ids, property_ids, custom },
      site_ids_json: selectedSites.map((s) => s.id),
      total_results: collectedRows.length,
      site_summaries_json: siteSummaries,
      created_by: req.user.id,
    }).select('*').single();

    if (collectedRows.length > 0 && run) {
      await sb.from('external_search_results').upsert(
        collectedRows.map((r) => ({ ...r, run_id: run.id })),
        { onConflict: 'site_id,external_url' }
      );
    }

    res.json({ run, site_summaries: siteSummaries, total_results: collectedRows.length });
  });

  app.get('/api/external-search/results', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const [{ data: results }, { data: runs }] = await Promise.all([
      sb.from('external_search_results').select('*').order('match_score', { ascending: false }).order('id', { ascending: false }).limit(200),
      sb.from('external_search_runs').select('*').order('id', { ascending: false }).limit(5),
    ]);
    res.json({ results: results || [], last_run: runs?.[0] || null, runs: runs || [] });
  });

  app.post('/api/external-search/results/:id/status', requireAuth, async (req, res) => {
    const { status, note = '' } = req.body || {};
    if (!['saved', 'following', 'excluded', 'new'].includes(status)) return res.status(400).json({ error: 'حالة غير صالحة' });
    if (status === 'excluded' && !String(note).trim()) return res.status(400).json({ error: 'يرجى تسجيل سبب الاستبعاد' });
    const sb = getSupabase();
    const upd = { status, updated_at: new Date().toISOString() };
    if (status === 'following') upd.follow_note = String(note).trim();
    if (status === 'excluded') upd.exclusion_reason = String(note).trim();
    const { error } = await sb.from('external_search_results').update(upd).eq('id', Number(req.params.id));
    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'تم تحديث حالة النتيجة الخارجية' });
  });

  app.post('/api/external-search/results/:id/import', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const { data: item } = await sb.from('external_search_results').select('*').eq('id', Number(req.params.id)).maybeSingle();
    if (!item) return res.status(404).json({ error: 'النتيجة غير موجودة' });
    if (item.status === 'imported' || item.imported_entity_id) {
      return res.status(409).json({ error: 'تم استيراد هذا الإعلان مسبقاً (منع التكرار)' });
    }

    const op = item.operation_type || 'sale';
    const propType = item.property_type || 'villa';
    const gov = item.governorate || 'العاصمة';
    const area = item.area || 'مدينة الكويت';

    if (item.listing_kind === 'buyer_request') {
      const { data: created, error } = await sb.from('client_requests').insert({
        is_draft: true,
        client_name_text: item.advertiser_name || 'طلب مستورد من البحث الخارجي',
        operation_type: op === 'sale' ? 'buy' : op,
        property_type: propType,
        preferred_governorates: [gov],
        preferred_areas: [area],
        budget_max: item.price || null,
        min_area_sqm: item.area_sqm || null,
        notes: `مستورد من: ${item.site_name} (${item.external_url})\n${item.specs_text || ''}`,
        status: 'active',
        approval_status: 'pending',
        source_type: 'external_broker',
        created_by: req.user.id,
      }).select('id').single();
      if (error) return res.status(400).json({ error: error.message });
      await sb.from('external_search_results').update({
        status: 'imported', imported_entity_type: 'client_request', imported_entity_id: created.id, updated_at: new Date().toISOString(),
      }).eq('id', item.id);
      await logAudit(sb, req.user.id, 'external_request_imported', 'client_request', created.id, `استيراد يدوي من ${item.site_name}`);
      return res.status(201).json({ entity_type: 'client_request', id: created.id, message: 'تم استيراد الطلب كمسودة للمراجعة والاعتماد اليدوي' });
    }

    const { data: created, error } = await sb.from('properties').insert({
      is_draft: true,
      operation_type: op === 'buy' ? 'sale' : op,
      property_type: propType,
      governorate: gov,
      area,
      area_sqm: item.area_sqm || null,
      asking_price: item.price || null,
      public_description: item.specs_text || item.title,
      notes: `مستورد للمراجعة من: ${item.site_name} (${item.external_url})`,
      source_type: 'cooperating_office',
      followup_status: 'available',
      created_by: req.user.id,
    }).select('id').single();
    if (error) return res.status(400).json({ error: error.message });
    await sb.from('external_search_results').update({
      status: 'imported', imported_entity_type: 'property', imported_entity_id: created.id, updated_at: new Date().toISOString(),
    }).eq('id', item.id);
    await logAudit(sb, req.user.id, 'external_property_imported', 'property', created.id, `استيراد يدوي من ${item.site_name}`);
    res.status(201).json({ entity_type: 'property', id: created.id, message: 'تم استيراد العقار كمسودة للمراجعة والاعتماد اليدوي' });
  });
}
