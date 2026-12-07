import crypto from 'node:crypto';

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

export function registerPropertyManagementRoutes(app, { requireAuth, getSupabase, logAudit, maskPropertyOwner }) {
  app.get('/api/property-management/bootstrap', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض إدارة العقارات' });
    const sb = getSupabase();

    const [{ data: staleSet }, { data: rawProps }, { data: rawReqs }, { data: matches }, { data: media }, { data: offers }, { data: prefsRow }, { data: staff }] = await Promise.all([
      sb.from('system_settings').select('value').eq('key', 'stale_property_days').maybeSingle(),
      sb.from('properties').select('*').order('is_pinned', { ascending: false }).order('id', { ascending: false }),
      sb.from('client_requests').select('*, clients(full_name, phone)').order('is_pinned', { ascending: false }).order('id', { ascending: false }),
      sb.from('match_opportunities').select('property_id, request_id').eq('is_active', true),
      sb.from('property_media').select('property_id, file_path, is_cover').eq('media_type', 'image').order('is_cover', { ascending: false }).order('sort_order'),
      sb.from('property_offers').select('property_id, offer_amount'),
      sb.from('pm_user_preferences').select('*').eq('user_id', req.user.id).maybeSingle(),
      sb.from('our_staff').select('id, full_name, phone').eq('is_active', true).order('full_name'),
    ]);

    const staleDays = Math.max(1, Number(staleSet?.value) || 30);
    const staleCutoff = new Date(Date.now() - staleDays * 86400000).toISOString().slice(0, 10);

    const matchCountsProp = new Map();
    const matchCountsReq = new Map();
    for (const m of matches || []) {
      matchCountsProp.set(Number(m.property_id), (matchCountsProp.get(Number(m.property_id)) || 0) + 1);
      matchCountsReq.set(Number(m.request_id), (matchCountsReq.get(Number(m.request_id)) || 0) + 1);
    }

    const mediaMap = new Map();
    for (const m of media || []) {
      if (!mediaMap.has(Number(m.property_id))) mediaMap.set(Number(m.property_id), m.file_path);
    }

    const offerMap = new Map();
    for (const o of offers || []) {
      const pid = Number(o.property_id);
      const prev = offerMap.get(pid) || { max_offer: 0, offer_count: 0 };
      offerMap.set(pid, { max_offer: Math.max(prev.max_offer, Number(o.offer_amount) || 0), offer_count: prev.offer_count + 1 });
    }

    const dupCounter = new Map();
    for (const p of rawProps || []) {
      if (p.is_deleted) continue;
      const key = `${p.governorate}|${p.area}|${p.block}|${p.plot_number}`.trim();
      if (p.block && p.plot_number) dupCounter.set(key, (dupCounter.get(key) || 0) + 1);
    }

    const canSeeDeleted = hasPerm(req.user, 'pm_delete') || hasPerm(req.user, 'pm_restore');
    const properties = (rawProps || [])
      .filter((p) => !p.is_deleted || canSeeDeleted)
      .map((p) => {
        const masked = maskPropertyOwner(p, req.user);
        const sqm = Number(p.area_sqm) || 0;
        const price = Number(p.asking_price) || 0;
        const key = `${p.governorate}|${p.area}|${p.block}|${p.plot_number}`.trim();
        const lastDate = String(p.updated_at || p.created_at || '').slice(0, 10);
        return {
          ...masked,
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

    const requests = (rawReqs || [])
      .filter((r) => !r.is_deleted || canSeeDeleted)
      .map((r) => ({
        ...r,
        client_name: r.clients?.full_name || r.client_name || '',
        client_phone: hasPerm(req.user, 'view_sources_phones') ? (r.clients?.phone || r.client_phone || '') : 'مخفي',
        preferred_governorates: parseJson(r.preferred_governorates, []),
        preferred_areas: parseJson(r.preferred_areas, []),
        match_count: matchCountsReq.get(Number(r.id)) || 0,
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

    const [{ data: offices }, { data: brokers }] = await Promise.all([
      sb.from('cooperating_offices').select('id, office_name').order('office_name'),
      sb.from('external_brokers').select('id, full_name').order('full_name'),
    ]);

    res.json({
      properties,
      requests,
      counters,
      preferences: {
        saved_searches: parseJson(prefsRow?.saved_searches_json, []),
        view_prefs: parseJson(prefsRow?.view_prefs_json, {}),
        recent_viewed: parseJson(prefsRow?.recent_viewed_json, []),
      },
      staff: staff || [],
      offices: offices || [],
      brokers: brokers || [],
    });
  });

  app.post('/api/property-management/preferences', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const b = req.body || {};
    const { data: ex } = await sb.from('pm_user_preferences').select('*').eq('user_id', req.user.id).maybeSingle();
    await sb.from('pm_user_preferences').upsert({
      user_id: req.user.id,
      saved_searches_json: b.saved_searches !== undefined ? b.saved_searches : (ex?.saved_searches_json || []),
      view_prefs_json: b.view_prefs !== undefined ? b.view_prefs : (ex?.view_prefs_json || {}),
      recent_viewed_json: b.recent_viewed !== undefined ? b.recent_viewed : (ex?.recent_viewed_json || []),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    res.json({ ok: true });
  });

  app.post('/api/property-management/property/:id/toggle-flag', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { flag } = req.body || {};
    if (!['is_favorite', 'is_pinned', 'is_archived'].includes(flag)) return res.status(400).json({ error: 'حقل غير صالح' });
    if (flag === 'is_archived' && !hasPerm(req.user, 'pm_update_status')) return res.status(403).json({ error: 'لا تملك صلاحية الأرشفة' });
    const { data: row } = await sb.from('properties').select(`id, ${flag}`).eq('id', id).maybeSingle();
    if (!row) return res.status(404).json({ error: 'العقار غير موجود' });
    const next = !Boolean(row[flag]);
    await sb.from('properties').update({ [flag]: next }).eq('id', id);
    res.json({ id, [flag]: next });
  });

  app.post('/api/property-management/property/:id/copy', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_copy')) return res.status(403).json({ error: 'لا تملك صلاحية نسخ العقارات' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: src } = await sb.from('properties').select('*').eq('id', id).maybeSingle();
    if (!src) return res.status(404).json({ error: 'العقار الأصلي غير موجود' });

    const { keep_owner_source = true, asking_price, area_sqm, notes } = req.body || {};
    const draftCode = `DRAFT-${Date.now().toString().slice(-6)}`;
    const { data: created, error } = await sb.from('properties').insert({
      property_code: draftCode,
      is_draft: true,
      operation_type: src.operation_type,
      property_type: src.property_type,
      governorate: src.governorate,
      area: src.area,
      block: '',
      street: '',
      avenue: '',
      plot_number: '',
      map_url: '',
      kuwait_finder_url: '',
      paci_number: '',
      area_sqm: area_sqm !== undefined && area_sqm !== '' ? Number(area_sqm) : src.area_sqm,
      dimensions: src.dimensions || '',
      frontage: src.frontage || '',
      site_nature: src.site_nature || '',
      property_directions: src.property_directions || '',
      chalet_row: src.chalet_row || '',
      general_specs: src.general_specs || {},
      technical_specs: src.technical_specs || {},
      sale_method: src.sale_method || 'limit',
      rent_period: src.rent_period || 'monthly',
      asking_price: asking_price !== undefined && asking_price !== '' ? Number(asking_price) : src.asking_price,
      source_type: keep_owner_source ? (src.source_type || 'direct_office') : 'direct_office',
      assigned_agent_id: src.assigned_agent_id || null,
      assigned_agent_name: src.assigned_agent_name || '',
      assigned_agent_phone: src.assigned_agent_phone || '',
      owner_client_id: keep_owner_source ? (src.owner_client_id || null) : null,
      owner_name_override: keep_owner_source ? (src.owner_name_override || '') : '',
      owner_phone_override: keep_owner_source ? (src.owner_phone_override || '') : '',
      cooperating_office_id: keep_owner_source ? (src.cooperating_office_id || null) : null,
      notes: notes !== undefined ? String(notes) : (src.notes || ''),
      created_by: req.user.id,
      followup_status: 'available',
    }).select('id').single();
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(req.user.id, 'pm_property_copied', 'properties', created.id, `إنشاء نسخة مسودة (${draftCode}) من العقار #${id}`, '', JSON.stringify({ source_id: id }));
    res.status(201).json({ id: created.id, property_code: draftCode, message: 'تم إنشاء نسخة مسودة جديدة بنجاح دون التأثير على السجل الأصلي' });
  });

  app.post('/api/property-management/property/:id/soft-delete', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_delete')) return res.status(403).json({ error: 'لا تملك صلاحية الحذف' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    await sb.from('properties').update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: req.user.id }).eq('id', id);
    await sb.from('match_opportunities').update({ is_active: false }).eq('property_id', id);
    await logAudit(req.user.id, 'pm_property_deleted', 'properties', id, `نقل العقار #${id} إلى سلة المحذوفات`, '', '');
    res.json({ message: 'تم نقل العقار إلى سلة المحذوفات' });
  });

  app.post('/api/property-management/property/:id/restore', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_restore')) return res.status(403).json({ error: 'لا تملك صلاحية الاستعادة' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    await sb.from('properties').update({ is_deleted: false, deleted_at: null, deleted_by: null }).eq('id', id);
    await logAudit(req.user.id, 'pm_property_restored', 'properties', id, `استعادة العقار #${id} من سلة المحذوفات`, '', '');
    res.json({ message: 'تمت استعادة العقار بنجاح' });
  });

  async function hasLinkedFinancialRecordsSb(sb, propertyId) {
    const { data: deals } = await sb.from('acc_deals').select('id').eq('property_id', propertyId).limit(1);
    return !!(deals && deals.length > 0);
  }

  async function permanentlyDeletePropertySb(sb, propertyId) {
    await sb.from('property_followups').delete().eq('property_id', propertyId);
    await sb.from('property_price_history').delete().eq('property_id', propertyId);
    await sb.from('property_offers').delete().eq('property_id', propertyId);
    await sb.from('match_opportunities').delete().eq('property_id', propertyId);
    await sb.from('dispatch_logs').delete().eq('entity_type', 'property').eq('entity_id', propertyId);
    await sb.from('properties').delete().eq('id', propertyId);
  }

  app.delete('/api/property-management/property/:id/permanent', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_permanent_delete')) {
      return res.status(403).json({ error: 'لا تملك صلاحية الحذف النهائي من قاعدة البيانات' });
    }
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: prop } = await sb.from('properties').select('id, property_code').eq('id', id).maybeSingle();
    if (!prop) return res.status(404).json({ error: 'العقار غير موجود' });
    if (await hasLinkedFinancialRecordsSb(sb, id)) {
      return res.status(409).json({ error: 'لا يمكن الحذف النهائي لوجود صفقات أو سجلات مالية مرتبطة بهذا العقار' });
    }
    await permanentlyDeletePropertySb(sb, id);
    await logAudit(req.user.id, 'pm_property_permanent_deleted', 'properties', id, `الحذف النهائي للعقار (${prop.property_code || `#${id}`}) من قاعدة البيانات`, JSON.stringify({ property_code: prop.property_code }), '');
    res.json({ message: 'تم حذف العقار نهائياً من قاعدة البيانات' });
  });

  app.post('/api/property-management/trash/bulk-permanent-delete', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_permanent_delete')) {
      return res.status(403).json({ error: 'لا تملك صلاحية الحذف النهائي من قاعدة البيانات' });
    }
    const sb = getSupabase();
    const { entity = 'property', ids = [] } = req.body || {};
    const idList = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
    if (!idList.length) return res.status(400).json({ error: 'يرجى تحديد سجل واحد على الأقل' });

    const deleted = [];
    const skipped = [];
    if (entity === 'request') {
      for (const id of idList) {
        await sb.from('match_opportunities').delete().eq('request_id', id);
        await sb.from('client_requests').delete().eq('id', id);
        deleted.push(id);
      }
    } else {
      for (const id of idList) {
        if (await hasLinkedFinancialRecordsSb(sb, id)) {
          skipped.push(id);
        } else {
          await permanentlyDeletePropertySb(sb, id);
          deleted.push(id);
        }
      }
    }
    await logAudit(req.user.id, 'pm_trash_bulk_deleted', entity === 'request' ? 'client_requests' : 'properties', null, `حذف نهائي جماعي (${deleted.length} تم حذفه، ${skipped.length} مرتبط بسجلات مالية)`, '', JSON.stringify({ deleted, skipped }));
    res.json({
      deletedCount: deleted.length,
      skippedCount: skipped.length,
      message: skipped.length > 0
        ? `تم حذف ${deleted.length} سجل نهائياً، وتم استثناء ${skipped.length} عقار لارتباطه بصفقات أو سجلات مالية`
        : `تم حذف ${deleted.length} سجل نهائياً من قاعدة البيانات`,
    });
  });

  app.post('/api/property-management/trash/empty', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_permanent_delete')) {
      return res.status(403).json({ error: 'لا تملك صلاحية إفراغ سلة المحذوفات' });
    }
    const sb = getSupabase();
    const { entity = 'property' } = req.body || {};
    const deleted = [];
    const skipped = [];
    if (entity === 'request') {
      const { data: rows } = await sb.from('client_requests').select('id').eq('is_deleted', true);
      for (const r of (rows || [])) {
        await sb.from('match_opportunities').delete().eq('request_id', r.id);
        await sb.from('client_requests').delete().eq('id', r.id);
        deleted.push(r.id);
      }
    } else {
      const { data: rows } = await sb.from('properties').select('id').eq('is_deleted', true);
      for (const r of (rows || [])) {
        if (await hasLinkedFinancialRecordsSb(sb, r.id)) {
          skipped.push(r.id);
        } else {
          await permanentlyDeletePropertySb(sb, r.id);
          deleted.push(r.id);
        }
      }
    }
    await logAudit(req.user.id, 'pm_trash_emptied', entity === 'request' ? 'client_requests' : 'properties', null, `إفراغ سلة المحذوفات (${deleted.length} تم حذفه، ${skipped.length} مستثنى)`, '', JSON.stringify({ deleted, skipped }));
    res.json({
      deletedCount: deleted.length,
      skippedCount: skipped.length,
      message: skipped.length > 0
        ? `تم إفراغ ${deleted.length} سجل نهائياً، وتم الإبقاء على ${skipped.length} عقار لارتباطه بصفقات أو سجلات مالية`
        : `تم إفراغ سلة المحذوفات بالكامل (${deleted.length} سجل)`,
    });
  });

  app.post('/api/property-management/request/:id/soft-delete', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_delete')) return res.status(403).json({ error: 'لا تملك صلاحية الحذف' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    await sb.from('client_requests').update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: req.user.id }).eq('id', id);
    await sb.from('match_opportunities').update({ is_active: false }).eq('request_id', id);
    await logAudit(req.user.id, 'pm_request_deleted', 'client_requests', id, `نقل طلب العميل #${id} إلى سلة المحذوفات`, '', '');
    res.json({ message: 'تم نقل الطلب إلى سلة المحذوفات' });
  });

  app.post('/api/property-management/request/:id/restore', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_restore')) return res.status(403).json({ error: 'لا تملك صلاحية الاستعادة' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    await sb.from('client_requests').update({ is_deleted: false, deleted_at: null, deleted_by: null }).eq('id', id);
    await logAudit(req.user.id, 'pm_request_restored', 'client_requests', id, `استعادة طلب العميل #${id} من سلة المحذوفات`, '', '');
    res.json({ message: 'تمت استعادة الطلب بنجاح' });
  });

  app.post('/api/property-management/bulk-action', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const { entity = 'property', ids = [], action, value } = req.body || {};
    const idList = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
    if (!idList.length) return res.status(400).json({ error: 'يرجى تحديد سجل واحد على الأقل' });
    const table = entity === 'request' ? 'client_requests' : 'properties';

    if (action === 'soft_delete') {
      if (!hasPerm(req.user, 'pm_delete')) return res.status(403).json({ error: 'لا تملك صلاحية الحذف' });
      await sb.from(table).update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: req.user.id }).in('id', idList);
    } else if (action === 'restore') {
      if (!hasPerm(req.user, 'pm_restore')) return res.status(403).json({ error: 'لا تملك صلاحية الاستعادة' });
      await sb.from(table).update({ is_deleted: false, deleted_at: null, deleted_by: null }).in('id', idList);
    } else {
      if (!hasPerm(req.user, 'pm_update_status')) return res.status(403).json({ error: 'لا تملك صلاحية التحديث الجماعي' });
      if (action === 'touch_update') {
        await sb.from(table).update({ updated_at: new Date().toISOString() }).in('id', idList);
      } else if (action === 'update_status' && entity === 'property') {
        await sb.from('properties').update({ followup_status: String(value || 'available'), updated_at: new Date().toISOString() }).in('id', idList);
      } else if (action === 'assign_staff' && entity === 'property') {
        const { data: st } = await sb.from('our_staff').select('id, full_name, phone').eq('id', Number(value)).maybeSingle();
        if (!st) return res.status(404).json({ error: 'الموظف غير موجود' });
        await sb.from('properties').update({ assigned_agent_id: st.id, assigned_agent_name: st.full_name, assigned_agent_phone: st.phone || '', updated_at: new Date().toISOString() }).in('id', idList);
      } else if (action === 'archive') {
        await sb.from(table).update({ is_archived: true }).in('id', idList);
      }
    }
    await logAudit(req.user.id, 'pm_bulk_action', table, null, `إجراء جماعي (${action}) على ${idList.length} سجل`, '', JSON.stringify({ ids: idList, value }));
    res.json({ message: `تم تنفيذ الإجراء على ${idList.length} سجل بنجاح` });
  });

  app.get('/api/property-management/property/:id/full-history', requireAuth, isInternalOnly, async (req, res) => {
    const sb = getSupabase();
    const id = Number(req.params.id);
    const [{ data: priceHistory }, { data: offers }, { data: followups }, { data: dispatchLogs }, { data: auditLogs }] = await Promise.all([
      sb.from('property_price_history').select('*').eq('property_id', id).order('id', { ascending: false }),
      sb.from('property_offers').select('*').eq('property_id', id).order('id', { ascending: false }),
      sb.from('property_followups').select('*').eq('property_id', id).order('id', { ascending: false }),
      sb.from('dispatch_logs').select('*').eq('entity_type', 'property').eq('entity_id', id).order('id', { ascending: false }),
      sb.from('audit_logs').select('*').in('entity_type', ['properties', 'property']).eq('entity_id', id).order('id', { ascending: false }).limit(50),
    ]);
    res.json({ price_history: priceHistory || [], offers: offers || [], followups: followups || [], dispatch_logs: dispatchLogs || [], audit_logs: auditLogs || [] });
  });

  app.post('/api/property-management/bundles', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'pm_dispatch')) return res.status(403).json({ error: 'لا تملك صلاحية تجهيز روابط العروض' });
    const sb = getSupabase();
    const { title = 'مجموعة عروض عقارية مختارة', property_ids = [] } = req.body || {};
    const ids = (Array.isArray(property_ids) ? property_ids : []).map(Number).filter(Boolean);
    if (!ids.length) return res.status(400).json({ error: 'يرجى تحديد عقار واحد على الأقل' });
    const token = crypto.randomBytes(8).toString('hex');
    await sb.from('shared_offer_bundles').insert({ token, title: String(title).trim(), property_ids_json: ids, created_by: req.user.id });
    await logAudit(req.user.id, 'pm_bundle_created', 'shared_offer_bundles', null, `إنشاء رابط عروض تفاعلي (${ids.length} عقارات)`, '', JSON.stringify({ token, ids }));
    res.status(201).json({ token, url: `/?bundle=${token}`, message: 'تم إنشاء رابط العروض التفاعلي للعميل' });
  });

  app.get('/api/property-management/public/bundle/:token', async (req, res) => {
    const sb = getSupabase();
    const { data: row } = await sb.from('shared_offer_bundles').select('*').eq('token', String(req.params.token)).maybeSingle();
    if (!row) return res.status(404).json({ error: 'رابط العروض غير موجود أو منتهي' });
    const ids = parseJson(row.property_ids_json, []).map(Number).filter(Boolean);
    const { data: props } = ids.length
      ? await sb.from('properties').select('id, property_code, operation_type, property_type, governorate, area, area_sqm, asking_price, sale_method, public_description, general_specs').in('id', ids).eq('is_deleted', false)
      : { data: [] };
    const [{ data: cname }, { data: cphone }] = await Promise.all([
      sb.from('system_settings').select('value').eq('key', 'company_name').maybeSingle(),
      sb.from('system_settings').select('value').eq('key', 'company_phone').maybeSingle(),
    ]);
    res.json({
      title: row.title,
      company_name: cname?.value || 'فيلا لأعمال السمسرة',
      company_phone: cphone?.value || '',
      properties: props || [],
      feedback: parseJson(row.client_feedback_json, {}),
    });
  });

  app.post('/api/property-management/public/bundle/:token/feedback', async (req, res) => {
    const sb = getSupabase();
    const { data: row } = await sb.from('shared_offer_bundles').select('*').eq('token', String(req.params.token)).maybeSingle();
    if (!row) return res.status(404).json({ error: 'رابط العروض غير موجود' });
    const { liked_ids = [], client_note = '', client_name = '' } = req.body || {};
    const fb = { liked_ids: liked_ids.map(Number), client_note: String(client_note), client_name: String(client_name), updated_at: new Date().toISOString() };
    await sb.from('shared_offer_bundles').update({ client_feedback_json: fb }).eq('id', row.id);
    res.json({ message: 'تم تسجيل اختياراتك وملاحظاتك وإرسالها لمستشار العقار', feedback: fb });
  });
}
