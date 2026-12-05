import {
  isValidKuwaitMobile,
  isValidKuwaitLandline,
  isValidFullName,
  KUWAIT_MOBILE_ERROR_MSG,
  KUWAIT_LANDLINE_ERROR_MSG,
} from '../../shared/validationRules.js';
import { resolveDispatchRecipients, buildSanitizedDispatchMessage } from '../../shared/dispatchHelpers.js';

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

function sanitizeOfficeMembers(members = []) {
  if (!Array.isArray(members)) return { error: 'قائمة الأشخاص غير صالحة' };
  if (members.length > 4) return { error: 'الحد الأقصى للأشخاص في المكتب الواحد هو 4 أشخاص فقط' };
  const out = [];
  for (let i = 0; i < members.length; i += 1) {
    const m = members[i] || {};
    const name = String(m.name || '').trim();
    const mobile = String(m.mobile || m.phone || '').trim();
    const jobTitle = String(m.job_title || 'موظف').trim();
    if (!name && !mobile) continue;
    if (!isValidFullName(name)) return { error: `اسم الشخص رقم ${i + 1} يجب أن لا يقل عن حرفين` };
    if (!isValidKuwaitMobile(mobile)) return { error: `رقم موبايل «${name}»: ${KUWAIT_MOBILE_ERROR_MSG}` };
    out.push({
      id: m.id || `${Date.now()}_${i}`,
      name,
      phone: mobile,
      mobile,
      job_title: jobTitle || 'موظف',
      group_id: m.group_id ? Number(m.group_id) : null,
      is_active: m.is_active !== false,
    });
  }
  return { members: out };
}

export function registerSourcesRoutes(app, { requireAuth, getSupabase, normalizeJobRole, getSetting, logAudit }) {
  const isManager = (u) => ['super_admin', 'sales_manager'].includes(normalizeJobRole(u)) && !u?.cooperating_office_id;

  app.get('/api/sources/meta', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const [{ data: groups }, { data: jobTitles }, { data: offices }, { data: brokers }, { data: staff }] = await Promise.all([
      sb.from('source_groups').select('*').order('sort_order').order('id'),
      sb.from('source_job_titles').select('*').eq('is_active', true).order('sort_order').order('id'),
      sb.from('cooperating_offices').select('*').order('office_name'),
      sb.from('external_brokers').select('*').order('full_name'),
      sb.from('our_staff').select('*').order('full_name'),
    ]);

    const normalizedOffices = (offices || []).map((o) => ({
      ...o,
      staff_members: parseJson(o.staff_members, []),
      is_active: o.is_active !== false,
    }));

    const groupStats = new Map((groups || []).map((g) => [g.id, { offices_count: 0, people_count: 0 }]));
    for (const o of normalizedOffices) {
      if (!o.is_active) continue;
      if (o.group_id && groupStats.has(o.group_id)) groupStats.get(o.group_id).offices_count += 1;
      for (const m of o.staff_members) {
        if (m?.is_active === false) continue;
        const gid = m?.group_id || o.group_id;
        if (gid && groupStats.has(gid)) groupStats.get(gid).people_count += 1;
      }
    }
    for (const b of brokers || []) {
      if (b.is_active !== false && b.group_id && groupStats.has(b.group_id)) groupStats.get(b.group_id).people_count += 1;
    }
    for (const s of staff || []) {
      if (s.is_active !== false && s.group_id && groupStats.has(s.group_id)) groupStats.get(s.group_id).people_count += 1;
    }

    res.json({
      groups: (groups || []).map((g) => ({ ...g, ...(groupStats.get(g.id) || { offices_count: 0, people_count: 0 }) })),
      job_titles: jobTitles || [],
      offices: normalizedOffices,
      brokers: brokers || [],
      staff: staff || [],
      is_manager: isManager(req.user),
    });
  });

  // Groups CRUD
  app.post('/api/sources/groups', requireAuth, async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'يرجى إدخال اسم المجموعة' });
    const sb = getSupabase();
    const { data, error } = await sb.from('source_groups').insert({ name, sort_order: 99, is_active: true }).select('*').single();
    if (error) return res.status(400).json({ error: error.message.includes('duplicate') ? 'اسم المجموعة موجود مسبقاً' : error.message });
    res.status(201).json(data);
  });

  app.put('/api/sources/groups/:id', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const upd = {};
    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) return res.status(400).json({ error: 'اسم المجموعة مطلوب' });
      upd.name = name;
    }
    if (req.body?.is_active !== undefined) upd.is_active = Boolean(req.body.is_active);
    const { error } = await sb.from('source_groups').update(upd).eq('id', Number(req.params.id));
    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'تم تحديث المجموعة' });
  });

  // Job titles
  app.post('/api/sources/job-titles', requireAuth, async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'يرجى إدخال المسمى الوظيفي' });
    const sb = getSupabase();
    const { data, error } = await sb.from('source_job_titles').insert({ name, sort_order: 99, is_active: true }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  });

  // Cooperating Offices
  app.post('/api/sources/offices', requireAuth, async (req, res) => {
    const b = req.body || {};
    const officeName = String(b.office_name || '').trim();
    const landline = String(b.landline_phone || '').trim();
    if (!isValidFullName(officeName)) return res.status(400).json({ error: 'يرجى إدخال اسم المكتب العقاري' });
    if (landline && !isValidKuwaitLandline(landline)) return res.status(400).json({ error: KUWAIT_LANDLINE_ERROR_MSG });
    const parsed = sanitizeOfficeMembers(b.staff_members || []);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const sb = getSupabase();
    const firstMember = parsed.members[0];
    const { data, error } = await sb.from('cooperating_offices').insert({
      office_name: officeName,
      contact_person: firstMember?.name || officeName,
      phones: parsed.members.map((m) => m.phone),
      covered_areas: [],
      address: String(b.address || '').trim(),
      landline_phone: landline,
      group_id: b.group_id ? Number(b.group_id) : null,
      staff_members: parsed.members,
      is_active: true,
      notes: String(b.notes || ''),
      created_by: req.user.id,
    }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  });

  app.put('/api/sources/offices/:id', requireAuth, async (req, res) => {
    const b = req.body || {};
    const sb = getSupabase();
    const upd = {};
    if (b.office_name !== undefined) {
      if (!isValidFullName(b.office_name)) return res.status(400).json({ error: 'اسم المكتب مطلوب' });
      upd.office_name = String(b.office_name).trim();
    }
    if (b.address !== undefined) upd.address = String(b.address || '').trim();
    if (b.landline_phone !== undefined) {
      const landline = String(b.landline_phone || '').trim();
      if (landline && !isValidKuwaitLandline(landline)) return res.status(400).json({ error: KUWAIT_LANDLINE_ERROR_MSG });
      upd.landline_phone = landline;
    }
    if (b.group_id !== undefined) upd.group_id = b.group_id ? Number(b.group_id) : null;
    if (b.staff_members !== undefined) {
      const parsed = sanitizeOfficeMembers(b.staff_members);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      upd.staff_members = parsed.members;
      upd.phones = parsed.members.map((m) => m.phone);
      if (parsed.members[0]) upd.contact_person = parsed.members[0].name;
    }
    if (b.is_active !== undefined) upd.is_active = Boolean(b.is_active);
    if (b.notes !== undefined) upd.notes = String(b.notes || '');
    const { error } = await sb.from('cooperating_offices').update(upd).eq('id', Number(req.params.id));
    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'تم تحديث بيانات المكتب بنجاح' });
  });

  // External Brokers
  app.post('/api/sources/brokers', requireAuth, async (req, res) => {
    const b = req.body || {};
    const name = String(b.full_name || '').trim();
    const phone = String(b.phone || '').trim();
    if (!isValidFullName(name)) return res.status(400).json({ error: 'يرجى إدخال اسم الوسيط' });
    if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
    const sb = getSupabase();
    const { data, error } = await sb.from('external_brokers').insert({
      full_name: name,
      phone,
      group_id: b.group_id ? Number(b.group_id) : null,
      notes: String(b.notes || ''),
      is_active: true,
      created_by: req.user.id,
    }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  });

  app.put('/api/sources/brokers/:id', requireAuth, async (req, res) => {
    const b = req.body || {};
    const upd = {};
    if (b.full_name !== undefined) {
      if (!isValidFullName(b.full_name)) return res.status(400).json({ error: 'اسم الوسيط مطلوب' });
      upd.full_name = String(b.full_name).trim();
    }
    if (b.phone !== undefined) {
      const phone = String(b.phone || '').trim();
      if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
      upd.phone = phone;
    }
    if (b.group_id !== undefined) upd.group_id = b.group_id ? Number(b.group_id) : null;
    if (b.notes !== undefined) upd.notes = String(b.notes || '');
    if (b.is_active !== undefined) upd.is_active = Boolean(b.is_active);
    const sb = getSupabase();
    const { error } = await sb.from('external_brokers').update(upd).eq('id', Number(req.params.id));
    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'تم تحديث بيانات الوسيط الخارجي' });
  });

  // Our Staff
  app.post('/api/sources/staff', requireAuth, async (req, res) => {
    const b = req.body || {};
    const name = String(b.full_name || '').trim();
    const phone = String(b.phone || '').trim();
    if (!isValidFullName(name)) return res.status(400).json({ error: 'يرجى إدخال اسم الموظف' });
    if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
    const sb = getSupabase();
    const { data, error } = await sb.from('our_staff').insert({
      full_name: name,
      job_title: String(b.job_title || 'موظف').trim(),
      phone,
      group_id: b.group_id ? Number(b.group_id) : null,
      is_active: true,
      created_by: req.user.id,
    }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  });

  app.put('/api/sources/staff/:id', requireAuth, async (req, res) => {
    const b = req.body || {};
    const upd = {};
    if (b.full_name !== undefined) {
      if (!isValidFullName(b.full_name)) return res.status(400).json({ error: 'اسم الموظف مطلوب' });
      upd.full_name = String(b.full_name).trim();
    }
    if (b.job_title !== undefined) upd.job_title = String(b.job_title || 'موظف').trim();
    if (b.phone !== undefined) {
      const phone = String(b.phone || '').trim();
      if (!isValidKuwaitMobile(phone)) return res.status(400).json({ error: KUWAIT_MOBILE_ERROR_MSG });
      upd.phone = phone;
    }
    if (b.group_id !== undefined) upd.group_id = b.group_id ? Number(b.group_id) : null;
    if (b.is_active !== undefined) upd.is_active = Boolean(b.is_active);
    const sb = getSupabase();
    const { error } = await sb.from('our_staff').update(upd).eq('id', Number(req.params.id));
    if (error) return res.status(400).json({ error: error.message });
    res.json({ message: 'تم تحديث بيانات موظف فيلا' });
  });

  // Linked Properties, Client Requests & Opportunities inside a source profile
  app.get('/api/sources/profile/:type/:id', requireAuth, async (req, res) => {
    const { type, id } = req.params;
    const numId = Number(id);
    const sb = getSupabase();
    const fieldMap = { office: 'cooperating_office_id', broker: 'external_broker_id', staff: 'assigned_staff_id' };
    const col = fieldMap[type];
    if (!col) return res.status(400).json({ error: 'نوع المصدر غير صالح' });

    const [{ data: props }, { data: reqs }] = await Promise.all([
      sb.from('properties').select('id, property_code, operation_type, property_type, governorate, area, asking_price, followup_status, is_draft, created_at').eq(col, numId).order('id', { ascending: false }),
      sb.from('client_requests').select('id, request_code, operation_type, property_type, preferred_areas, all_kuwait, budget_max, status, approval_status, is_draft, created_at').eq(col, numId).order('id', { ascending: false }),
    ]);

    const propIds = (props || []).map((p) => p.id);
    const reqIds = (reqs || []).map((r) => r.id);
    let opportunities = [];
    if (propIds.length || reqIds.length) {
      const orParts = [];
      if (propIds.length) orParts.push(`property_id.in.(${propIds.join(',')})`);
      if (reqIds.length) orParts.push(`request_id.in.(${reqIds.join(',')})`);
      const { data: opps } = await sb.from('match_opportunities').select('id, request_id, property_id, score, grade, status, is_active').or(orParts.join(',')).eq('is_active', true);
      opportunities = opps || [];
    }

    res.json({
      properties: (props || []).filter((p) => !p.is_draft),
      requests: (reqs || []).filter((r) => !r.is_draft),
      opportunities,
    });
  });

  // Search finalized properties/requests when initiating dispatch from Real Estate Sources
  app.get('/api/sources/entities/search', requireAuth, async (req, res) => {
    const kind = req.query.kind === 'client_request' ? 'client_request' : 'property';
    const q = String(req.query.q || '').trim().toLowerCase();
    const sb = getSupabase();
    if (kind === 'property') {
      const { data } = await sb.from('properties').select('id, property_code, operation_type, property_type, governorate, area, area_sqm, asking_price, followup_status, is_draft').eq('is_draft', false).order('id', { ascending: false }).limit(50);
      const list = (data || []).filter((p) => !q || String(p.property_code || '').toLowerCase().includes(q) || String(p.area || '').toLowerCase().includes(q));
      return res.json(list.slice(0, 20));
    }
    const { data } = await sb.from('client_requests').select('id, request_code, operation_type, property_type, preferred_areas, all_kuwait, budget_max, status, is_draft').eq('is_draft', false).order('id', { ascending: false }).limit(50);
    const list = (data || []).filter((r) => !q || String(r.request_code || '').toLowerCase().includes(q) || JSON.stringify(r.preferred_areas || []).toLowerCase().includes(q));
    res.json(list.slice(0, 20));
  });

  // Unified Dispatch: Prepare
  app.post('/api/dispatch/prepare', requireAuth, async (req, res) => {
    const { entity_type, entity_id, office_ids, office_person_keys, broker_ids, staff_ids, group_ids, manual_phones, include_fields } = req.body || {};
    if (!['property', 'client_request'].includes(entity_type) || !entity_id) {
      return res.status(400).json({ error: 'يرجى تحديد العقار أو الطلب المراد إرساله' });
    }
    const sb = getSupabase();
    const [{ data: groups }, { data: offices }, { data: brokers }, { data: staff }, { data: prevLogs }, companyName, companyPhone] = await Promise.all([
      sb.from('source_groups').select('*'),
      sb.from('cooperating_offices').select('*'),
      sb.from('external_brokers').select('*'),
      sb.from('our_staff').select('*'),
      sb.from('dispatch_logs').select('recipients_json, created_at').eq('entity_type', entity_type).eq('entity_id', Number(entity_id)).eq('status', 'confirmed'),
      getSetting(sb, 'company_name', 'فيلا لأعمال السمسرة'),
      getSetting(sb, 'company_phone', ''),
    ]);

    let record = null;
    let media = [];
    if (entity_type === 'property') {
      const { data: prop } = await sb.from('properties').select('*').eq('id', Number(entity_id)).maybeSingle();
      record = prop;
      const { data: mRows } = await sb.from('property_media').select('id, file_path, file_name, media_type, is_cover').eq('property_id', Number(entity_id)).eq('media_type', 'image').order('sort_order');
      media = mRows || [];
    } else {
      const { data: cr } = await sb.from('client_requests').select('*').eq('id', Number(entity_id)).maybeSingle();
      record = cr;
    }
    if (!record) return res.status(404).json({ error: 'العنصر المطلوب إرساله غير موجود' });

    const resolved = resolveDispatchRecipients({
      officeIds: office_ids,
      officePersonKeys: office_person_keys,
      brokerIds: broker_ids,
      staffIds: staff_ids,
      groupIds: group_ids,
      manualPhones: manual_phones,
      offices: offices || [],
      brokers: brokers || [],
      staff: staff || [],
      groups: groups || [],
    });

    const previouslySentMap = new Map();
    for (const log of prevLogs || []) {
      for (const r of parseJson(log.recipients_json, [])) {
        if (r?.phone && !previouslySentMap.has(r.phone)) previouslySentMap.set(r.phone, log.created_at);
      }
    }
    const duplicateWarnings = resolved.recipients
      .filter((r) => previouslySentMap.has(r.phone))
      .map((r) => ({ name: r.name, phone: r.phone, last_sent_at: previouslySentMap.get(r.phone) }));

    const messageText = buildSanitizedDispatchMessage({
      entityType: entity_type,
      record,
      companyName,
      companyPhone,
      includeFields,
    });

    res.json({
      entity_type,
      entity_id: Number(entity_id),
      entity_code: entity_type === 'property' ? record.property_code : record.request_code,
      ...resolved,
      duplicate_warnings: duplicateWarnings,
      message_text: messageText,
      media,
    });
  });

  // Unified Dispatch: Confirm / Log
  app.post('/api/dispatch/confirm', requireAuth, async (req, res) => {
    const { entity_type, entity_id, entity_code = '', recipients = [], selected_group_names = [], message_text = '', media_urls = [], confirmed = false } = req.body || {};
    if (!['property', 'client_request'].includes(entity_type) || !entity_id) {
      return res.status(400).json({ error: 'بيانات الإرسال غير مكتملة' });
    }
    if (!Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: 'يرجى اختيار مستلم واحد على الأقل برقم موبايل كويتي صالح' });
    }
    const sb = getSupabase();
    const nowIso = new Date().toISOString();
    const { data, error } = await sb.from('dispatch_logs').insert({
      entity_type,
      entity_id: Number(entity_id),
      entity_code: String(entity_code || ''),
      recipients_json: recipients,
      groups_json: selected_group_names,
      message_text: String(message_text || ''),
      media_urls,
      channel: 'whatsapp',
      status: confirmed ? 'confirmed' : 'prepared',
      sent_by: req.user.id,
      confirmed_at: confirmed ? nowIso : null,
    }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });
    await logAudit(sb, req.user.id, confirmed ? 'dispatch_confirmed' : 'dispatch_prepared', entity_type, entity_id,
      `${confirmed ? 'تأكيد إرسال' : 'تجهيز إرسال'} إلى ${recipients.length} مستلم`);
    res.status(201).json({
      log: data,
      message: confirmed ? `تم تسجيل تأكيد الإرسال إلى ${recipients.length} مستلم` : 'تم تجهيز الرسالة (لم تُعتبر مرسلة بعد حتى تأكيدك)',
    });
  });

  app.get('/api/dispatch/logs/:entityType/:entityId', requireAuth, async (req, res) => {
    const { entityType, entityId } = req.params;
    if (!['property', 'client_request'].includes(entityType)) return res.status(400).json({ error: 'نوع السجل غير صالح' });
    const sb = getSupabase();
    const [{ data: logs }, { data: users }] = await Promise.all([
      sb.from('dispatch_logs').select('*').eq('entity_type', entityType).eq('entity_id', Number(entityId)).order('id', { ascending: false }),
      sb.from('users').select('id, full_name'),
    ]);
    const uMap = new Map((users || []).map((u) => [u.id, u.full_name]));
    res.json((logs || []).map((l) => ({
      ...l,
      recipients: parseJson(l.recipients_json, []),
      groups: parseJson(l.groups_json, []),
      sent_by_name: uMap.get(l.sent_by) || '',
    })));
  });
}
