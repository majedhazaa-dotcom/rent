import express from 'express';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { buildReportsDashboard, runUnifiedReport, getReportPermissions } from '../../shared/reportsEngine.js';

const router = express.Router();
const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

function loadAllData() {
  const properties = db.prepare('SELECT * FROM properties').all();
  const requests = db.prepare('SELECT * FROM client_requests').all();
  const matches = db.prepare('SELECT * FROM match_opportunities').all();
  const dispatchLogs = db.prepare('SELECT * FROM dispatch_logs ORDER BY id DESC').all();
  const offices = db.prepare('SELECT id, office_name FROM cooperating_offices').all();
  const brokers = db.prepare('SELECT id, full_name FROM external_brokers').all();
  const staff = db.prepare('SELECT id, full_name, job_title FROM our_staff').all();
  const users = db.prepare('SELECT id, full_name FROM users').all();
  const rolePerms = db.prepare('SELECT role, permissions FROM role_permissions').all();
  const rolePermsMap = Object.fromEntries(rolePerms.map((r) => [r.role, r.permissions]));
  return { properties, requests, matches, dispatchLogs, offices, brokers, staff, users, rolePermsMap };
}

router.get('/dashboard', requireAuth, (req, res) => {
  const data = loadAllData();
  const perms = getReportPermissions(req.user, data.rolePermsMap);
  if (!perms.view) return res.status(403).json({ error: 'لا تملك صلاحية عرض التقارير' });
  const dash = buildReportsDashboard({
    ...data,
    dateFrom: String(req.query.date_from || ''),
    dateTo: String(req.query.date_to || ''),
  });
  const saved_reports = db.prepare('SELECT * FROM saved_reports WHERE created_by = ? ORDER BY id DESC').all(req.user.id)
    .map((s) => ({ ...s, filters_json: parseJson(s.filters_json, {}), columns_json: parseJson(s.columns_json, []) }));
  res.json({
    ...dash,
    permissions: perms,
    saved_reports,
    meta: { offices: data.offices, brokers: data.brokers, staff: data.staff },
  });
});

router.post('/query', requireAuth, (req, res) => {
  const data = loadAllData();
  const perms = getReportPermissions(req.user, data.rolePermsMap);
  if (!perms.view) return res.status(403).json({ error: 'لا تملك صلاحية عرض التقارير' });
  const { report_type = 'properties', filters = {}, sort_by = 'created_at', sort_dir = 'desc' } = req.body || {};
  const result = runUnifiedReport({ reportType: report_type, filters, sortBy: sort_by, sortDir: sort_dir, user: req.user, data });
  res.json({ ...result, permissions: perms });
});

router.post('/saved', requireAuth, (req, res) => {
  const { name, report_type = 'custom', filters = {}, columns = [], sort_by = 'created_at', sort_dir = 'desc' } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'يرجى إدخال اسم التقرير المحفوظ' });
  const info = db.prepare(`INSERT INTO saved_reports (name, report_type, filters_json, columns_json, sort_by, sort_dir, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(String(name).trim(), report_type, JSON.stringify(filters), JSON.stringify(columns), sort_by, sort_dir, req.user.id);
  const row = db.prepare('SELECT * FROM saved_reports WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...row, filters_json: parseJson(row.filters_json, {}), columns_json: parseJson(row.columns_json, []) });
});

router.delete('/saved/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM saved_reports WHERE id = ? AND created_by = ?').run(Number(req.params.id), req.user.id);
  res.json({ message: 'تم حذف التقرير المحفوظ' });
});

export default router;
