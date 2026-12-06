import { enrichGovTransaction } from '../../shared/govRenewalsHelpers.js';

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

const hasPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
  return Boolean(user?.effective_permissions?.[key]);
};

export function registerDashboardRoutes(app, { requireAuth, getSupabase }) {
  app.get('/api/dashboard/home', requireAuth, async (req, res) => {
    if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
      return res.json({ external_only: true });
    }

    const sb = getSupabase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const { data: settingsRows } = await sb.from('system_settings').select('key, value');
    const settingsMap = {};
    for (const r of settingsRows || []) settingsMap[r.key] = r.value;

    const staleDays = Math.max(1, Number(settingsMap.stale_property_days) || 30);
    const confirmDays = Math.max(1, Number(settingsMap.request_confirm_days) || 14);
    const staleCutoff = new Date(Date.now() - staleDays * 86400000).toISOString().slice(0, 10);
    const confirmCutoff = new Date(Date.now() - confirmDays * 86400000).toISOString().slice(0, 10);

    const canViewData = hasPerm(req.user, 'view_data');
    const canMatch = hasPerm(req.user, 'matching_access');
    const canApprove = hasPerm(req.user, 'review_external_entries');

    const counters = {
      total_available: 0,
      sale_count: 0,
      rent_count: 0,
      exchange_count: 0,
      active_requests: 0,
      new_matches: 0,
      followup_opps: 0,
      pending_approval: 0,
    };

    let staleProperties = [];
    let followupRequests = [];

    if (canViewData) {
      const [{ data: props }, { data: reqs }] = await Promise.all([
        sb.from('properties').select('id, property_code, operation_type, property_type, governorate, area, followup_status, approval_status, updated_at, created_at, is_draft'),
        sb.from('client_requests').select('id, request_code, client_id, property_type, status, approval_status, updated_at, created_at, is_draft'),
      ]);
      const finalizedProps = (props || []).filter((p) => !p.is_draft);
      const avail = finalizedProps.filter((p) => (p.followup_status || 'available') === 'available');
      counters.total_available = avail.length;
      counters.sale_count = avail.filter((p) => p.operation_type === 'sale').length;
      counters.rent_count = avail.filter((p) => p.operation_type === 'rent').length;
      counters.exchange_count = avail.filter((p) => p.operation_type === 'exchange').length;

      staleProperties = avail
        .filter((p) => String(p.updated_at || p.created_at || '').slice(0, 10) <= staleCutoff)
        .slice(0, 6);

      const finalizedReqs = (reqs || []).filter((r) => !r.is_draft);
      const activeReqs = finalizedReqs.filter((r) => !['closed', 'مغلق', 'cancelled', 'ملغى'].includes(String(r.status || '').toLowerCase()));
      counters.active_requests = activeReqs.length;
      followupRequests = activeReqs
        .filter((r) => r.status === 'pending_confirm' || String(r.updated_at || r.created_at || '').slice(0, 10) <= confirmCutoff)
        .slice(0, 6);

      if (canApprove) {
        counters.pending_approval =
          finalizedProps.filter((p) => p.approval_status === 'pending').length +
          finalizedReqs.filter((r) => r.approval_status === 'pending').length;
      }
    }

    if (canMatch) {
      const [{ count: newC }, { count: folC }] = await Promise.all([
        sb.from('match_opportunities').select('*', { count: 'exact', head: true }).eq('is_active', true).eq('status', 'new'),
        sb.from('match_opportunities').select('*', { count: 'exact', head: true }).eq('is_active', true).in('status', ['seen', 'sent', 'contacted', 'followup']),
      ]);
      counters.new_matches = newC || 0;
      counters.followup_opps = folC || 0;
    }

    const canApptTeam = hasPerm(req.user, 'appointments_view_team');
    const canApptOwn = canApptTeam || hasPerm(req.user, 'appointments_view_own');
    const appointmentsData = { allowed: canApptOwn, today: [], upcoming: [], viewings_meetings_count: 0, leaves: [] };
    if (canApptOwn) {
      const { data: appts } = await sb.from('appointments').select('*').neq('status', 'cancelled').gte('start_at', todayStr).order('start_at').limit(50);
      const scoped = canApptTeam
        ? (appts || [])
        : (appts || []).filter((a) => {
            const ids = parseJson(a.assigned_user_ids, []);
            return Number(a.created_by) === Number(req.user.id) || ids.map(Number).includes(Number(req.user.id));
          });
      appointmentsData.today = scoped.filter((a) => String(a.start_at).slice(0, 10) === todayStr).slice(0, 5);
      appointmentsData.upcoming = scoped.filter((a) => String(a.start_at).slice(0, 10) > todayStr).slice(0, 5);
      appointmentsData.viewings_meetings_count = scoped.filter((a) => ['property_viewing', 'client_meeting'].includes(a.kind)).length;
      if (canApptTeam) appointmentsData.leaves = scoped.filter((a) => a.kind === 'employee_leave').slice(0, 5);
    }

    const canGovAll = hasPerm(req.user, 'gov_view_all');
    const canGovOwn = canGovAll || hasPerm(req.user, 'gov_view_own');
    let govItems = [];
    if (canGovOwn) {
      const [{ data: rawGov }, { data: types }] = await Promise.all([
        sb.from('gov_transactions').select('*').order('expiry_date'),
        sb.from('gov_transaction_types').select('id, name'),
      ]);
      const typeMap = new Map((types || []).map((t) => [Number(t.id), t]));
      const scopedGov = canGovAll
        ? (rawGov || [])
        : (rawGov || []).filter((g) => {
            const ids = parseJson(g.assigned_user_ids, []).map(Number);
            return ids.includes(Number(req.user.id)) || Number(g.supervisor_user_id) === Number(req.user.id);
          });
      govItems = scopedGov
        .map((g) => enrichGovTransaction(g, { typeMap, todayStr }))
        .filter((g) => g.status_color !== 'green' || (g.days_remaining !== null && g.days_remaining <= 30))
        .slice(0, 6);
    }

    res.json({
      external_only: false,
      counters,
      alerts: {
        stale_properties: staleProperties,
        followup_requests: followupRequests,
        new_matches: counters.new_matches,
        pending_approval: counters.pending_approval,
      },
      appointments: appointmentsData,
      gov_renewals: { allowed: canGovOwn, items: govItems },
    });
  });
}
