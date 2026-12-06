import crypto from 'node:crypto';

const SECTION_LABELS = {
  property: 'العقارات',
  client_request: 'طلبات العملاء',
  client: 'العملاء',
  match_opportunity: 'المطابقة والفرص العقارية',
  user: 'المستخدمون والصلاحيات',
  internal_job_role: 'المستخدمون والصلاحيات',
  dispatch: 'الإرسال الموحد',
  report: 'التقارير والإحصائيات',
  audit_log: 'سجل العمليات',
};

function computeCutoffIso(preset, customBefore = '') {
  if (preset === 'custom') return customBefore ? `${customBefore}T23:59:59.999Z` : null;
  const daysMap = { '1m': 30, '3m': 90, '6m': 180, '1y': 365 };
  const days = daysMap[preset];
  if (!days) return null;
  return new Date(Date.now() - days * 86400000).toISOString();
}

export function registerAuditLogsRoutes(app, { requireAuth, getSupabase, logAudit }) {
  const requireAuditPerm = (permKey) => (req, res, next) => {
    if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
      return res.status(403).json({ error: 'غير مصرح للمستخدمين الخارجيين بالوصول إلى سجل العمليات' });
    }
    const isAdmin = req.user?.is_primary_admin || req.user?.role === 'admin' || req.user?.role === 'super_admin';
    if (isAdmin || req.user?.effective_permissions?.[permKey]) return next();
    return res.status(403).json({ error: 'لا تملك الصلاحية المطلوبة لهذه العملية في سجل العمليات' });
  };

  app.get('/api/audit-logs', requireAuth, requireAuditPerm('view_audit_logs'), async (req, res) => {
    const sb = getSupabase();
    const { user_name = '', section = '', action = '', date_from = '', date_to = '', code = '' } = req.query;
    const [{ data: logs }, { data: users }] = await Promise.all([
      sb.from('audit_logs').select('*').order('id', { ascending: false }).limit(500),
      sb.from('users').select('id, full_name, user_type'),
    ]);
    const uMap = new Map((users || []).map((u) => [u.id, u]));

    const enriched = (logs || []).map((l) => {
      const u = uMap.get(l.user_id);
      const sec = l.section || SECTION_LABELS[l.entity_type] || l.entity_type || '';
      return {
        ...l,
        user_name: l.user_name || u?.full_name || 'النظام',
        user_type: l.user_type || u?.user_type || 'internal',
        section: sec,
      };
    });

    const qCode = String(code || '').trim().toLowerCase();
    const filtered = enriched.filter((l) => {
      if (user_name && l.user_name !== user_name) return false;
      if (section && l.section !== section) return false;
      if (action && l.action !== action) return false;
      const d = String(l.created_at || '').slice(0, 10);
      if (date_from && d < String(date_from)) return false;
      if (date_to && d > String(date_to)) return false;
      if (qCode) {
        const hay = `${l.entity_code || ''} ${l.entity_name || ''} ${l.details || ''} ${l.entity_id || ''}`.toLowerCase();
        if (!hay.includes(qCode)) return false;
      }
      return true;
    });

    const isAdmin = req.user?.is_primary_admin || req.user?.role === 'admin';
    const perms = req.user?.effective_permissions || {};
    res.json({
      logs: filtered,
      facets: {
        users: [...new Set(enriched.map((l) => l.user_name).filter(Boolean))],
        sections: [...new Set(enriched.map((l) => l.section).filter(Boolean))],
        actions: [...new Set(enriched.map((l) => l.action).filter(Boolean))],
      },
      permissions: {
        print: isAdmin || Boolean(perms.audit_print ?? perms.reports_print),
        export: isAdmin || Boolean(perms.audit_export ?? perms.reports_export),
        backup: isAdmin || Boolean(perms.audit_backup),
        restore: isAdmin || Boolean(perms.audit_restore),
        delete: isAdmin || Boolean(perms.audit_delete),
      },
    });
  });

  // Explicitly block any edit attempt on audit logs
  app.put('/api/audit-logs/:id', requireAuth, (_, res) => res.status(403).json({ error: 'لا يمكن تعديل محتويات سجل العمليات' }));
  app.patch('/api/audit-logs/:id', requireAuth, (_, res) => res.status(403).json({ error: 'لا يمكن تعديل محتويات سجل العمليات' }));

  app.post('/api/audit-logs/event', requireAuth, async (req, res) => {
    const { action = 'report_exported', entity_type = 'report', entity_id = null, entity_code = '', details = '' } = req.body || {};
    const sb = getSupabase();
    await logAudit(sb, req.user.id, String(action), String(entity_type), entity_id, `${entity_code ? `[${entity_code}] ` : ''}${details}`);
    res.status(201).json({ ok: true });
  });

  app.post('/api/audit-logs/purge/preview', requireAuth, requireAuditPerm('audit_delete'), async (req, res) => {
    const { preset = '1m', date_from = '', date_to = '' } = req.body || {};
    const sb = getSupabase();
    let query = sb.from('audit_logs').select('id', { count: 'exact', head: true });
    if (preset === 'custom') {
      if (date_from) query = query.gte('created_at', `${date_from}T00:00:00.000Z`);
      if (date_to) query = query.lte('created_at', `${date_to}T23:59:59.999Z`);
    } else {
      const cutoff = computeCutoffIso(preset);
      if (!cutoff) return res.status(400).json({ error: 'الفترة الزمنية غير صالحة' });
      query = query.lte('created_at', cutoff);
    }
    const { count } = await query;
    res.json({ count: count || 0 });
  });

  app.post('/api/audit-logs/purge', requireAuth, requireAuditPerm('audit_delete'), async (req, res) => {
    const { preset = '1m', date_from = '', date_to = '', create_backup_first = true } = req.body || {};
    const sb = getSupabase();

    let selQuery = sb.from('audit_logs').select('*').order('id', { ascending: true });
    let delQuery = sb.from('audit_logs').delete();
    if (preset === 'custom') {
      if (!date_from && !date_to) return res.status(400).json({ error: 'يرجى تحديد الفترة الزمنية المخصصة' });
      if (date_from) {
        selQuery = selQuery.gte('created_at', `${date_from}T00:00:00.000Z`);
        delQuery = delQuery.gte('created_at', `${date_from}T00:00:00.000Z`);
      }
      if (date_to) {
        selQuery = selQuery.lte('created_at', `${date_to}T23:59:59.999Z`);
        delQuery = delQuery.lte('created_at', `${date_to}T23:59:59.999Z`);
      }
    } else {
      const cutoff = computeCutoffIso(preset);
      if (!cutoff) return res.status(400).json({ error: 'الفترة الزمنية غير صالحة' });
      selQuery = selQuery.lte('created_at', cutoff);
      delQuery = delQuery.lte('created_at', cutoff);
    }

    const { data: rowsToDelete } = await selQuery;
    const count = (rowsToDelete || []).length;
    const backupPayload = create_backup_first ? {
      type: 'villa_audit_logs_backup',
      exported_at: new Date().toISOString(),
      rows: rowsToDelete || [],
    } : null;

    if (count > 0) await delQuery;
    await logAudit(sb, req.user.id, 'audit_logs_purged', 'audit_log', null,
      `حذف ${count} سجل عمليات قديم (${preset}) بواسطة ${req.user.full_name}`);

    res.json({ deleted_count: count, backup: backupPayload, message: `تم حذف ${count} سجل وتوثيق العملية بنجاح` });
  });

  app.post('/api/audit-logs/backup', requireAuth, requireAuditPerm('audit_backup'), async (req, res) => {
    const { date_from = '', date_to = '' } = req.body || {};
    const sb = getSupabase();
    let q = sb.from('audit_logs').select('*').order('id', { ascending: true });
    if (date_from) q = q.gte('created_at', `${date_from}T00:00:00.000Z`);
    if (date_to) q = q.lte('created_at', `${date_to}T23:59:59.999Z`);
    const { data: rows } = await q;
    await logAudit(sb, req.user.id, 'audit_backup_created', 'audit_log', null,
      `إنشاء نسخة احتياطية مستقلة لسجل العمليات (${(rows || []).length} سجل) بواسطة ${req.user.full_name}`);
    res.json({
      type: 'villa_audit_logs_backup',
      exported_at: new Date().toISOString(),
      range: { date_from, date_to },
      count: (rows || []).length,
      rows: rows || [],
    });
  });

  app.post('/api/audit-logs/restore', requireAuth, requireAuditPerm('audit_restore'), async (req, res) => {
    const { rows = [] } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ error: 'ملف النسخة الاحتياطية لا يحتوي على سجلات صالحة' });
    const sb = getSupabase();
    const cleanRows = rows.map((r) => ({
      user_id: r.user_id || null,
      user_name: r.user_name || '',
      user_type: r.user_type || 'internal',
      section: r.section || '',
      action: r.action || 'restored_event',
      entity_type: r.entity_type || 'audit_log',
      entity_id: r.entity_id || null,
      entity_code: r.entity_code || '',
      entity_name: r.entity_name || '',
      old_value: r.old_value || '',
      new_value: r.new_value || '',
      details: r.details || '',
      created_at: r.created_at || new Date().toISOString(),
      log_uid: r.log_uid || `restored_${crypto.createHash('sha1').update(`${r.created_at}|${r.action}|${r.entity_id}|${r.details}`).digest('hex')}`,
    }));

    const { data: existing } = await sb.from('audit_logs').select('log_uid');
    const existingUids = new Set((existing || []).map((x) => x.log_uid).filter(Boolean));
    const toInsert = cleanRows.filter((r) => !existingUids.has(r.log_uid));

    if (toInsert.length > 0) {
      await sb.from('audit_logs').insert(toInsert);
    }
    await logAudit(sb, req.user.id, 'audit_backup_restored', 'audit_log', null,
      `استعادة ${toInsert.length} سجل عمليات (تخطي ${cleanRows.length - toInsert.length} مكرر) بواسطة ${req.user.full_name}`);
    res.json({ restored_count: toInsert.length, skipped_duplicates: cleanRows.length - toInsert.length, message: `تمت استعادة ${toInsert.length} سجل دون تكرار` });
  });
}
