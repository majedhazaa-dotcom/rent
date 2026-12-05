// Client Requests module (طلبات عملاء المكتب) — end-to-end API tests against an isolated temporary database.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const TMP_DB = path.join(os.tmpdir(), `villa_requests_test_${process.pid}_${Date.now()}.sqlite`);
process.env.VILLA_DB_PATH = TMP_DB;

const { initSchema, db } = await import('../db/database.js');
const { seedDatabase } = await import('../db/seed.js');
const { signToken } = await import('../middleware/auth.js');
const { findMatchesForClientRequest, findClientsMatchingPriceDrop } = await import('../utils/matchingEngine.js');
const express = (await import('express')).default;
const clientRequestsRoutes = (await import('../routes/clientRequests.js')).default;

initSchema();
seedDatabase();

let server;
let base;
const tokens = {};
const ids = {};

async function api(who, method, url, body) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[who]}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  // Safe test fixtures
  const admin = db.prepare(`SELECT * FROM users WHERE username = 'admin'`).get();
  const agent = db.prepare(`SELECT * FROM users WHERE job_role = 'agent' OR role = 'employee' ORDER BY id LIMIT 1`).get();
  ids.staffA = Number(db.prepare(`INSERT INTO our_staff (full_name, job_title, phone, is_active) VALUES ('موظف اختبار أول', 'موظف', '99100001', 1)`).run().lastInsertRowid);
  ids.staffJarrah = Number(db.prepare(`INSERT INTO our_staff (full_name, job_title, phone, is_active) VALUES ('جراح الاختبار', 'مسؤول', '99100002', 1)`).run().lastInsertRowid);
  ids.office1 = Number(db.prepare(`
    INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, staff_members, is_active)
    VALUES ('مكتب اختبار الأول', 'سالم الأول', '["55100001"]', '[]', ?, 1)
  `).run(JSON.stringify([{ title: 'مدير', name: 'سالم الأول', phone: '55100001' }])).lastInsertRowid);
  ids.office2 = Number(db.prepare(`
    INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, staff_members, is_active)
    VALUES ('مكتب اختبار الثاني', 'ناصر الثاني', '["55100002"]', '[]', ?, 1)
  `).run(JSON.stringify([{ title: 'مدير', name: 'ناصر الثاني', phone: '55100002' }])).lastInsertRowid);
  ids.broker = Number(db.prepare(`INSERT INTO external_brokers (full_name, phone, is_active) VALUES ('مسوق اختبار', '66100001', 1)`).run().lastInsertRowid);
  const mkPartner = (username, officeId) => Number(db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role, job_role, phone, is_active, cooperating_office_id)
    VALUES (?, 'x', ?, 'employee', 'office_partner', '', 1, ?)
  `).run(username, `حساب ${username}`, officeId).lastInsertRowid);
  const p1 = mkPartner('partner_one', ids.office1);
  const p2 = mkPartner('partner_two', ids.office2);

  tokens.admin = signToken(admin);
  tokens.agent = signToken(agent);
  tokens.partner1 = signToken(db.prepare('SELECT * FROM users WHERE id = ?').get(p1));
  tokens.partner2 = signToken(db.prepare('SELECT * FROM users WHERE id = ?').get(p2));
  ids.agentUser = agent.id;

  // A villa listed for sale in السرة at 410,000 KWD (for flex budget tests)
  ids.propVilla = Number(db.prepare(`
    INSERT INTO properties (property_code, is_draft, operation_type, property_type, governorate, area, block, street, plot_number,
      area_sqm, asking_price, sale_method, site_nature, general_specs, created_by, followup_status)
    VALUES ('V-RQ-01', 0, 'sale', 'villa', 'العاصمة', 'السرة', '3', '1', '77', 500, 410000, 'limit', 'شارع واحد', ?, ?, 'available')
  `).run(JSON.stringify({ floors: 'دورين', has_basement: true, elevator: false }), admin.id).lastInsertRowid);

  const app = express();
  app.use(express.json());
  app.use('/api/client-requests', clientRequestsRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server?.close();
  try { db.close(); } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(TMP_DB + suffix); } catch {}
  }
});

const directBase = (extra = {}) => ({
  source_type: 'direct_office',
  client_name: 'فهد العنزي',
  client_phone: '99887711',
  assigned_staff_id: ids.staffA,
  operation_type: 'buy',
  property_type: 'villa',
  preferred_areas: ['السرة', 'الجابرية'],
  preferred_governorates: ['العاصمة', 'حولي'],
  budget_mode: 'strict',
  budget_max: 400000,
  ...extra,
});

test('Direct requests require client name + phone; cooperating office and broker requests do not', async () => {
  const missing = await api('agent', 'POST', '/api/client-requests', directBase({ client_name: '', client_phone: '' }));
  assert.equal(missing.status, 400);
  assert.ok(missing.data.fieldErrors.client_name);
  assert.ok(missing.data.fieldErrors.client_phone);

  const badPhone = await api('agent', 'POST', '/api/client-requests', directBase({ client_phone: '31234567' }));
  assert.equal(badPhone.status, 400);

  const noStaff = await api('agent', 'POST', '/api/client-requests', directBase({ assigned_staff_id: null }));
  assert.equal(noStaff.status, 400);
  assert.ok(noStaff.data.fieldErrors.assigned_staff_id);

  const coop = await api('agent', 'POST', '/api/client-requests', {
    source_type: 'cooperating_office', cooperating_office_id: ids.office1, assigned_staff_id: ids.staffA,
    operation_type: 'buy', property_type: 'land', all_kuwait: true, budget_mode: 'open',
  });
  assert.equal(coop.status, 201, JSON.stringify(coop.data));
  assert.equal(coop.data.approval_status, 'pending');
  ids.coopReq = coop.data.id;

  const broker = await api('agent', 'POST', '/api/client-requests', {
    source_type: 'external_broker', external_broker_id: ids.broker,
    operation_type: 'rent', property_type: 'ownership_apartment', preferred_areas: ['السالمية'], rent_period: 'monthly', budget_max: 500,
  });
  assert.equal(broker.status, 201, JSON.stringify(broker.data));
  // Default staff for external requests resolved from settings / name (جراح)
  const brokerRow = db.prepare('SELECT assigned_staff_id, approval_status FROM client_requests WHERE id = ?').get(broker.data.id);
  assert.equal(brokerRow.assigned_staff_id, ids.staffJarrah);
  assert.equal(brokerRow.approval_status, 'approved');
});

test('Final save issues unique sequential REQ numbers; drafts get none; numbers never change on edit', async () => {
  const draft = await api('agent', 'POST', '/api/client-requests', { is_draft: true, source_type: 'direct_office', operation_type: 'buy', property_type: 'office' });
  assert.equal(draft.status, 201);
  assert.equal(draft.data.request_code, null);
  ids.draftReq = draft.data.id;

  const a = await api('agent', 'POST', '/api/client-requests', directBase({ submit_token: 'tok-A' }));
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.match(a.data.request_code, /^REQ-\d{4}$/);
  ids.directReq = a.data.id;

  // Double-submit protection: same token returns the same request
  const again = await api('agent', 'POST', '/api/client-requests', directBase({ submit_token: 'tok-A' }));
  assert.equal(again.data.id, a.data.id);
  assert.equal(again.data.duplicate_submit, true);

  // Same client + same type + overlapping areas → duplicate warning (not a hard block)
  const dup = await api('agent', 'POST', '/api/client-requests', directBase({ submit_token: 'tok-B' }));
  assert.equal(dup.status, 409);
  assert.ok(dup.data.duplicates.length >= 1);
  const forced = await api('agent', 'POST', '/api/client-requests', directBase({ submit_token: 'tok-B', confirm_duplicate: true }));
  assert.equal(forced.status, 201);
  assert.notEqual(forced.data.request_code, a.data.request_code);
  ids.dupReq = forced.data.id;

  // Client stored once and reused
  const clientsCount = db.prepare(`SELECT COUNT(*) AS c FROM clients WHERE phone = '99887711'`).get().c;
  assert.equal(clientsCount, 1);

  // Edit keeps the number; changes are logged in history
  const edit = await api('agent', 'PUT', `/api/client-requests/${a.data.id}`, directBase({ budget_max: 450000, client_id: undefined }));
  assert.equal(edit.status, 200, JSON.stringify(edit.data));
  assert.equal(edit.data.request_code, a.data.request_code);
  const hist = db.prepare(`SELECT COUNT(*) AS c FROM audit_logs WHERE entity_type = 'client_request' AND entity_id = ? AND action = 'request_updated'`).get(a.data.id).c;
  assert.equal(hist, 1);

  // DB refuses to change an issued number
  assert.throws(() => db.prepare(`UPDATE client_requests SET request_code = 'REQ-9999' WHERE id = ?`).run(a.data.id), /DB_VALIDATION/);

  // Draft → final gets a number
  const finalize = await api('agent', 'PUT', `/api/client-requests/${ids.draftReq}`, {
    is_draft: false, source_type: 'direct_office', client_name: 'منيرة الصباح', client_phone: '66554433', assigned_staff_id: ids.staffA,
    operation_type: 'buy', property_type: 'office', preferred_areas: ['شرق'],
  });
  assert.equal(finalize.status, 200, JSON.stringify(finalize.data));
  assert.match(finalize.data.request_code, /^REQ-\d{4}$/);
});

test('Range validation: min must not exceed max (area, budget, specs)', async () => {
  const bad = await api('agent', 'POST', '/api/client-requests', directBase({
    client_phone: '99001133', min_area_sqm: 900, max_area_sqm: 400, specs: { building_age_min: 20, building_age_max: 5 },
  }));
  assert.equal(bad.status, 400);
  assert.ok(bad.data.fieldErrors.area_range);
  assert.ok(bad.data.fieldErrors.building_age_range);

  const badBudget = await api('agent', 'POST', '/api/client-requests', directBase({ client_phone: '99001134', budget_min: 500000, budget_max: 100000 }));
  assert.equal(badBudget.status, 400);
  assert.ok(badBudget.data.fieldErrors.budget_range);
});

test('Budget flexibility: 410,000 is a near match with 5% flex on 400,000 and excluded when strict', () => {
  const baseReq = {
    is_draft: 0, approval_status: 'approved', status: 'active', operation_type: 'buy', property_type: 'villa',
    preferred_areas: JSON.stringify(['السرة']), area_blocks: '{}', all_kuwait: 0, budget_max: 400000, specs_json: '{}',
  };
  const strict = findMatchesForClientRequest({ ...baseReq, budget_mode: 'strict' });
  assert.ok(!strict.some((m) => m.id === ids.propVilla));
  const flex = findMatchesForClientRequest({ ...baseReq, budget_mode: 'flex', budget_flex_pct: 5 });
  const hit = flex.find((m) => m.id === ids.propVilla);
  assert.ok(hit);
  assert.equal(hit.match_type, 'near');
  const open = findMatchesForClientRequest({ ...baseReq, budget_mode: 'open', budget_max: null });
  assert.equal(open.find((m) => m.id === ids.propVilla)?.match_type, 'exact');

  // Unspecified specs are not conditions; requested specs with unknown property data are never "exact"
  const withUnknown = findMatchesForClientRequest({ ...baseReq, budget_mode: 'open', budget_max: null, specs_json: JSON.stringify({ separate_apartments: 'yes' }) });
  assert.equal(withUnknown.find((m) => m.id === ids.propVilla)?.match_type, 'near');
  // Conflicting known data excludes the property
  const conflict = findMatchesForClientRequest({ ...baseReq, budget_mode: 'open', budget_max: null, specs_json: JSON.stringify({ basement: 'no' }) });
  assert.ok(!conflict.some((m) => m.id === ids.propVilla));
  // Multiple areas across governorates and all-Kuwait
  assert.ok(findMatchesForClientRequest({ ...baseReq, budget_mode: 'open', preferred_areas: JSON.stringify(['الجابرية', 'السرة']) }).some((m) => m.id === ids.propVilla));
  assert.ok(findMatchesForClientRequest({ ...baseReq, budget_mode: 'open', preferred_areas: '[]', all_kuwait: 1 }).some((m) => m.id === ids.propVilla));
  // Area block filter
  const blockMismatch = findMatchesForClientRequest({ ...baseReq, budget_mode: 'open', area_blocks: JSON.stringify({ 'السرة': '9' }) });
  assert.ok(!blockMismatch.some((m) => m.id === ids.propVilla));
});

test('Paused, cancelled, fulfilled, draft and unapproved requests are excluded from matching', async () => {
  const req = await api('agent', 'POST', '/api/client-requests', directBase({
    client_phone: '99001144', submit_token: 'tok-match', budget_mode: 'open', budget_max: null, preferred_areas: ['السرة'],
  }));
  assert.equal(req.status, 201, JSON.stringify(req.data));
  ids.matchReq = req.data.id;
  const detail = await api('agent', 'GET', `/api/client-requests/${req.data.id}`);
  assert.ok(detail.data.matches.some((m) => m.id === ids.propVilla));

  const pause = await api('agent', 'PATCH', `/api/client-requests/${req.data.id}/status`, { status: 'paused' });
  assert.equal(pause.status, 200);
  assert.equal((await api('agent', 'GET', `/api/client-requests/${req.data.id}`)).data.matches.length, 0);

  const reactivate = await api('agent', 'PATCH', `/api/client-requests/${req.data.id}/status`, { status: 'active' });
  assert.equal(reactivate.status, 200);
  assert.ok((await api('agent', 'GET', `/api/client-requests/${req.data.id}`)).data.matches.length > 0);

  // Pending (unapproved) cooperating-office request: no matching until approved
  const coopRow = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(ids.coopReq);
  assert.equal(findMatchesForClientRequest(coopRow).length, 0);

  // "fulfilled" only via the deal link action
  const direct = await api('agent', 'PATCH', `/api/client-requests/${req.data.id}/status`, { status: 'fulfilled' });
  assert.equal(direct.status, 400);
});

test('Manager approval: agents cannot approve; reject/needs-info require a reason; approve enters matching', async () => {
  const byAgent = await api('agent', 'POST', `/api/client-requests/${ids.coopReq}/approval`, { decision: 'approve' });
  assert.equal(byAgent.status, 403);
  const noReason = await api('admin', 'POST', `/api/client-requests/${ids.coopReq}/approval`, { decision: 'reject', note: '' });
  assert.equal(noReason.status, 400);
  const needsInfo = await api('admin', 'POST', `/api/client-requests/${ids.coopReq}/approval`, { decision: 'needs_info', note: 'يرجى تحديد المساحة' });
  assert.equal(needsInfo.status, 200);
  const ok = await api('admin', 'POST', `/api/client-requests/${ids.coopReq}/approval`, { decision: 'approve' });
  assert.equal(ok.status, 200);
  const row = db.prepare('SELECT approval_status, approved_by, status FROM client_requests WHERE id = ?').get(ids.coopReq);
  assert.equal(row.approval_status, 'approved');
  assert.ok(row.approved_by);
  assert.equal(row.status, 'active'); // approval status is independent from request status

  // DB blocks approving a cooperating-office request without an approver
  assert.throws(() => db.prepare(`UPDATE client_requests SET approval_status = 'approved', approved_by = NULL WHERE id = ?`).run(ids.coopReq), /DB_VALIDATION/);
});

test('Cooperating-office accounts see only their own office requests and never other offices or Villa clients', async () => {
  const own = await api('partner1', 'POST', '/api/client-requests', {
    // Attempt to spoof another office/source is overridden server-side
    source_type: 'direct_office', cooperating_office_id: ids.office2, assigned_staff_id: ids.staffA,
    client_name: 'عميل المكتب الأول', client_phone: '50100001',
    operation_type: 'buy', property_type: 'shop', preferred_areas: ['حولي'],
  });
  assert.equal(own.status, 201, JSON.stringify(own.data));
  const ownRow = db.prepare('SELECT source_type, cooperating_office_id, approval_status, client_id FROM client_requests WHERE id = ?').get(own.data.id);
  assert.equal(ownRow.source_type, 'cooperating_office');
  assert.equal(ownRow.cooperating_office_id, ids.office1);
  assert.equal(ownRow.approval_status, 'pending');
  assert.equal(ownRow.client_id, null); // office client not added to Villa's shared clients table
  ids.partnerReq = own.data.id;

  const list1 = await api('partner1', 'GET', '/api/client-requests');
  assert.ok(list1.data.items.every((r) => r.cooperating_office_id === ids.office1));
  assert.ok(list1.data.items.some((r) => r.id === own.data.id));
  assert.ok(!list1.data.items.some((r) => r.id === ids.directReq));

  const list2 = await api('partner2', 'GET', '/api/client-requests');
  assert.ok(!list2.data.items.some((r) => r.id === own.data.id));
  const peek = await api('partner2', 'GET', `/api/client-requests/${own.data.id}`);
  assert.equal(peek.status, 404);
  const clientSearch = await api('partner1', 'GET', '/api/client-requests/clients/search?q=فهد');
  assert.deepEqual(clientSearch.data, []);

  // Villa agent (not creator) cannot see the office client's private data
  const agentView = await api('agent', 'GET', `/api/client-requests/${own.data.id}`);
  assert.equal(agentView.status, 200);
  assert.ok(!String(agentView.data.client_phone || '').includes('50100001'));
  assert.equal(agentView.data.client_data_masked, true);
  // Manager can
  const adminView = await api('admin', 'GET', `/api/client-requests/${own.data.id}`);
  assert.equal(adminView.data.client_phone, '50100001');
});

test('Sharing / circular text never includes client name, phone or private notes', async () => {
  const share = await api('agent', 'GET', `/api/client-requests/${ids.directReq}/share`);
  assert.equal(share.status, 200);
  assert.ok(!share.data.text.includes('99887711'));
  assert.ok(!share.data.text.includes('فهد العنزي'));
  assert.ok(share.data.text.includes('REQ-'));
  const circularPending = await api('admin', 'GET', `/api/client-requests/${ids.partnerReq}/share?kind=circular`);
  assert.equal(circularPending.status, 400); // unapproved requests cannot be circulated
});

test('Presented properties log warns before repeats; feedback, contact log, transfer and deal link', async () => {
  const first = await api('agent', 'POST', `/api/client-requests/${ids.matchReq}/presented`, { property_id: ids.propVilla, channel: 'whatsapp' });
  assert.equal(first.status, 201);
  const repeat = await api('agent', 'POST', `/api/client-requests/${ids.matchReq}/presented`, { property_id: ids.propVilla });
  assert.equal(repeat.status, 409);
  const log = db.prepare('SELECT id, delivery_confirmed FROM client_request_presented WHERE request_id = ?').get(ids.matchReq);
  assert.equal(log.delivery_confirmed, 0); // not marked as sent without confirmation
  const fb = await api('agent', 'PATCH', `/api/client-requests/${ids.matchReq}/presented/${log.id}`, { feedback: 'wants_viewing', feedback_reason: 'قريب من العمل' });
  assert.equal(fb.status, 200);

  const fu = await api('agent', 'POST', `/api/client-requests/${ids.matchReq}/followups`, { entry_type: 'whatsapp', summary: 'إرسال تفاصيل العقار', delivery_confirmed: false, next_followup_date: '2026-12-20' });
  assert.equal(fu.status, 201);

  const card = (await api('agent', 'GET', `/api/client-requests/${ids.matchReq}`)).data.card;
  assert.equal(card.presented, 1);
  assert.equal(card.wants_viewing, 1);
  assert.equal(card.not_presented, card.matches - 1);
  assert.equal(card.communications, 1);
  assert.equal(card.next_followup_date, '2026-12-20');

  // Transfer by non-manager → pending manager approval
  const tr = await api('agent', 'POST', `/api/client-requests/${ids.matchReq}/transfer`, { to_staff_id: ids.staffJarrah, reason: 'إجازة' });
  assert.equal(tr.status, 200);
  assert.equal(db.prepare('SELECT assigned_staff_id FROM client_requests WHERE id = ?').get(ids.matchReq).assigned_staff_id, ids.staffA);
  const dec = await api('admin', 'POST', `/api/client-requests/${ids.matchReq}/transfer/decision`, { approve: true });
  assert.equal(dec.status, 200);
  assert.equal(db.prepare('SELECT assigned_staff_id FROM client_requests WHERE id = ?').get(ids.matchReq).assigned_staff_id, ids.staffJarrah);

  // Deal link without a known price stores NULL (no invented price)
  const done = await api('agent', 'POST', `/api/client-requests/${ids.matchReq}/fulfil`, { property_code: 'V-RQ-01', fulfilled_date: '2026-12-05' });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const fr = db.prepare('SELECT status, fulfilled_property_id, fulfilled_price FROM client_requests WHERE id = ?').get(ids.matchReq);
  assert.equal(fr.status, 'fulfilled');
  assert.equal(fr.fulfilled_property_id, ids.propVilla);
  assert.equal(fr.fulfilled_price, null);
});

test('Counters reflect real data and price-drop alert respects approval/status/flex rules', async () => {
  const list = await api('admin', 'GET', '/api/client-requests');
  const c = list.data.counters;
  const finals = list.data.items.filter((r) => Number(r.is_draft) !== 1);
  assert.equal(c.total, finals.length);
  assert.equal(c.fulfilled, finals.filter((r) => ['fulfilled', 'closed'].includes(r.status)).length);
  assert.equal(c.pending_approval, finals.filter((r) => ['pending', 'needs_info'].includes(r.approval_status)).length);
  assert.ok(c.drafts >= 0);

  const prop = db.prepare('SELECT * FROM properties WHERE id = ?').get(ids.propVilla);
  const alerts = findClientsMatchingPriceDrop(prop, 450000, 399000);
  assert.ok(alerts.some((a) => a.request_id === ids.directReq)); // budget 450,000 (edited)
  assert.ok(!alerts.some((a) => a.request_id === ids.partnerReq)); // pending approval excluded
  assert.ok(!alerts.some((a) => a.request_id === ids.matchReq)); // fulfilled excluded
});

test('All eight property types are accepted with their spec groups', async () => {
  const types = ['land', 'villa', 'chalet', 'investment_building', 'commercial_complex', 'ownership_apartment', 'shop', 'office'];
  const specsByType = {
    land: { site_natures: ['زاوية'], frontage_min: 15 },
    villa: { floors_options: ['دورين'], basement: 'yes', building_age_max: 10 },
    chalet: { chalet_rows: ['صف أول', 'صف ثاني'], frontage_min: 20 },
    investment_building: { units_min: 10, roi_actual_min: 6, roi_actual_max: 8.5 },
    commercial_complex: { complex_types: ['shops', 'mixed'], parking_min: 20, income_expected_min: 5000 },
    ownership_apartment: { bedrooms_min: 2, occupancy: 'vacant', maid_room: 'yes' },
    shop: { frontage_min: 5, frontage_max: 12, activity: 'مطعم' },
    office: { rooms_min: 3, furnished: 'furnished', pantry: 'yes' },
  };
  let phone = 99200000;
  for (const t of types) {
    phone += 1;
    const res = await api('admin', 'POST', '/api/client-requests', directBase({
      client_name: 'عميل أنواع العقارات', client_phone: String(phone), property_type: t, preferred_areas: ['حولي'],
      min_area_sqm: 100, max_area_sqm: 1000, specs: specsByType[t], budget_mode: 'flex', budget_flex_pct: 5,
    }));
    assert.equal(res.status, 201, `${t}: ${JSON.stringify(res.data)}`);
    const row = db.prepare('SELECT property_type, specs_json FROM client_requests WHERE id = ?').get(res.data.id);
    assert.equal(row.property_type, t);
    assert.deepEqual(JSON.parse(row.specs_json), specsByType[t]);
  }
});
