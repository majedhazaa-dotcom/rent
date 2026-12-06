import express from 'express';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { enrichGovTransaction } from '../../shared/govRenewalsHelpers.js';

const router = express.Router();

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

const hasPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
  return Boolean(user?.effective_permissions?.[key]);
};

router.get('/home', requireAuth, (req, res) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.json({ external_only: true });
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const settingsRows = db.prepare('SELECT key, value FROM system_settings').all();
  const settingsMap = {};
  for (const r of settingsRows) settingsMap[r.key] = r.value;

  const staleDays = Math.max(1, Number(settingsMap.stale_property_days) || 30);
  const confirmDays = Math.max(1, Number(settingsMap.request_confirm_days) || 14);
  const staleCutoff = new Date(Date.now() - staleDays * 86400000).toISOString().slice(0, 10);
  const confirmCutoff = new Date(Date.now() - confirmDays * 86400000).toISOString().slice(0, 10);

  // Counters
  const canViewData = hasPerm(req.user, 'view_data');
  const canMatch = hasPerm(req.user, 'matching_access');
  const canApprove = hasPerm(req.user, 'review_external_entries');

  let counters = {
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
    const props = db.prepare(`SELECT id, property_code, operation_type, property_type, governorate, area, followup_status, updated_at, created_at FROM properties WHERE COALESCE(is_draft, 0) = 0`).all();
    const avail = props.filter((p) => (p.followup_status || 'available') === 'available');
    counters.total_available = avail.length;
    counters.sale_count = avail.filter((p) => p.operation_type === 'sale').length;
    counters.rent_count = avail.filter((p) => p.operation_type === 'rent').length;
    counters.exchange_count = avail.filter((p) => p.operation_type === 'exchange').length;

    staleProperties = avail
      .filter((p) => String(p.updated_at || p.created_at || '').slice(0, 10) <= staleCutoff)
      .slice(0, 6);

    const reqs = db.prepare(`
      SELECT cr.id, cr.request_code, c.full_name AS client_name, cr.property_type, cr.status, cr.updated_at, cr.created_at
      FROM client_requests cr
      LEFT JOIN clients c ON c.id = cr.client_id
      WHERE COALESCE(cr.is_draft, 0) = 0
    `).all();
    const activeReqs = reqs.filter((r) => !['closed', 'مغلق', 'cancelled', 'ملغى'].includes(String(r.status || '').toLowerCase()));
    counters.active_requests = activeReqs.length;
    followupRequests = activeReqs
      .filter((r) => r.status === 'pending_confirm' || String(r.updated_at || r.created_at || '').slice(0, 10) <= confirmCutoff)
      .slice(0, 6);
  }

  if (canMatch) {
    try {
      counters.new_matches = db.prepare(`SELECT COUNT(*) AS c FROM match_opportunities WHERE is_active = 1 AND status = 'new'`).get()?.c || 0;
      counters.followup_opps = db.prepare(`SELECT COUNT(*) AS c FROM match_opportunities WHERE is_active = 1 AND status IN ('seen', 'sent', 'contacted', 'followup')`).get()?.c || 0;
    } catch {}
  }

  if (canApprove) {
    try {
      const pPending = db.prepare(`SELECT COUNT(*) AS c FROM properties WHERE approval_status = 'pending'`).get()?.c || 0;
      const rPending = db.prepare(`SELECT COUNT(*) AS c FROM client_requests WHERE approval_status = 'pending'`).get()?.c || 0;
      counters.pending_approval = pPending + rPending;
    } catch {}
  }

  // Appointments
  const canApptTeam = hasPerm(req.user, 'appointments_view_team');
  const canApptOwn = canApptTeam || hasPerm(req.user, 'appointments_view_own');
  let appointmentsData = { allowed: canApptOwn, today: [], upcoming: [], viewings_meetings_count: 0, leaves: [] };
  if (canApptOwn) {
    try {
      const allAppts = db.prepare(`SELECT * FROM appointments WHERE status != 'cancelled' AND start_at >= ? ORDER BY start_at ASC LIMIT 50`).all(todayStr);
      const scoped = canApptTeam
        ? allAppts
        : allAppts.filter((a) => {
            const ids = parseJson(a.assigned_user_ids, []);
            return Number(a.created_by) === Number(req.user.id) || ids.map(Number).includes(Number(req.user.id));
          });
      appointmentsData.today = scoped.filter((a) => String(a.start_at).slice(0, 10) === todayStr).slice(0, 5);
      appointmentsData.upcoming = scoped.filter((a) => String(a.start_at).slice(0, 10) > todayStr).slice(0, 5);
      appointmentsData.viewings_meetings_count = scoped.filter((a) => ['property_viewing', 'client_meeting'].includes(a.kind)).length;
      if (canApptTeam) {
        appointmentsData.leaves = scoped.filter((a) => a.kind === 'employee_leave').slice(0, 5);
      }
    } catch {}
  }

  // Gov Renewals
  const canGovAll = hasPerm(req.user, 'gov_view_all');
  const canGovOwn = canGovAll || hasPerm(req.user, 'gov_view_own');
  let govItems = [];
  if (canGovOwn) {
    try {
      const rawGov = db.prepare(`SELECT * FROM gov_transactions ORDER BY expiry_date ASC`).all();
      const types = db.prepare(`SELECT id, name FROM gov_transaction_types`).all();
      const typeMap = new Map(types.map((t) => [Number(t.id), t]));
      const scopedGov = canGovAll
        ? rawGov
        : rawGov.filter((g) => {
            const ids = parseJson(g.assigned_user_ids, []).map(Number);
            return ids.includes(Number(req.user.id)) || Number(g.supervisor_user_id) === Number(req.user.id);
          });
      govItems = scopedGov
        .map((g) => enrichGovTransaction(g, { typeMap, todayStr }))
        .filter((g) => g.status_color !== 'green' || (g.days_remaining !== null && g.days_remaining <= 30))
        .slice(0, 6);
    } catch {}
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

export default router;
