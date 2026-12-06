import { buildReportsDashboard, runUnifiedReport, getReportPermissions } from '../../shared/reportsEngine.js';

export function registerUnifiedReportsRoutes(app, { requireAuth, getSupabase }) {
  async function loadAllData(sb) {
    const [
      { data: properties },
      { data: requests },
      { data: matches },
      { data: dispatchLogs },
      { data: offices },
      { data: brokers },
      { data: staff },
      { data: users },
      { data: rolePerms },
    ] = await Promise.all([
      sb.from('properties').select('*'),
      sb.from('client_requests').select('*'),
      sb.from('match_opportunities').select('*'),
      sb.from('dispatch_logs').select('*').order('id', { ascending: false }),
      sb.from('cooperating_offices').select('id, office_name'),
      sb.from('external_brokers').select('id, full_name'),
      sb.from('our_staff').select('id, full_name, job_title'),
      sb.from('users').select('id, full_name'),
      sb.from('role_permissions').select('role, permissions'),
    ]);
    const rolePermsMap = Object.fromEntries((rolePerms || []).map((r) => [r.role, r.permissions]));
    return {
      properties: properties || [],
      requests: requests || [],
      matches: matches || [],
      dispatchLogs: dispatchLogs || [],
      offices: offices || [],
      brokers: brokers || [],
      staff: staff || [],
      users: users || [],
      rolePermsMap,
    };
  }

  app.get('/api/unified-reports/dashboard', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const data = await loadAllData(sb);
    const perms = getReportPermissions(req.user, data.rolePermsMap);
    if (!perms.view) return res.status(403).json({ error: 'لا تملك صلاحية عرض التقارير' });
    const dash = buildReportsDashboard({
      ...data,
      dateFrom: String(req.query.date_from || ''),
      dateTo: String(req.query.date_to || ''),
    });
    const { data: saved } = await sb.from('saved_reports').select('*').eq('created_by', req.user.id).order('id', { ascending: false });
    res.json({
      ...dash,
      permissions: perms,
      saved_reports: saved || [],
      meta: { offices: data.offices, brokers: data.brokers, staff: data.staff },
    });
  });

  app.post('/api/unified-reports/query', requireAuth, async (req, res) => {
    const sb = getSupabase();
    const data = await loadAllData(sb);
    const perms = getReportPermissions(req.user, data.rolePermsMap);
    if (!perms.view) return res.status(403).json({ error: 'لا تملك صلاحية عرض التقارير' });
    const { report_type = 'properties', filters = {}, sort_by = 'created_at', sort_dir = 'desc' } = req.body || {};
    const result = runUnifiedReport({ reportType: report_type, filters, sortBy: sort_by, sortDir: sort_dir, user: req.user, data });
    res.json({ ...result, permissions: perms });
  });

  app.post('/api/unified-reports/saved', requireAuth, async (req, res) => {
    const { name, report_type = 'custom', filters = {}, columns = [], sort_by = 'created_at', sort_dir = 'desc' } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'يرجى إدخال اسم التقرير المحفوظ' });
    const sb = getSupabase();
    const { data, error } = await sb.from('saved_reports').insert({
      name: String(name).trim(),
      report_type,
      filters_json: filters,
      columns_json: columns,
      sort_by,
      sort_dir,
      created_by: req.user.id,
    }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  });

  app.delete('/api/unified-reports/saved/:id', requireAuth, async (req, res) => {
    const sb = getSupabase();
    await sb.from('saved_reports').delete().eq('id', Number(req.params.id)).eq('created_by', req.user.id);
    res.json({ message: 'تم حذف التقرير المحفوظ' });
  });
}
