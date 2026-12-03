import test from 'node:test';
import assert from 'node:assert/strict';
import { initSchema, db } from '../db/database.js';
import { seedDatabase } from '../db/seed.js';
import {
  generateNextPropertyCode,
  calculateIncomeMetrics,
  generateWhatsappMessage,
} from '../utils/propertyHelpers.js';
import {
  findDuplicateProperties,
  findPhoneMatchedProperties,
  validatePropertyPayload,
  validatePropertyPayloadWithDetails,
  validateClientPayload,
  validateClientRequestPayload,
} from '../utils/validation.js';
import { isValidPhone, KUWAIT_PHONE_ERROR_MSG } from '../../shared/validationRules.js';
import { findMatchesForRequest, findClientsMatchingPriceDrop, computePropertyPulse } from '../utils/matchingEngine.js';
import { maskPropertyOwner, maskClientForUser, logAudit } from '../middleware/auth.js';
import { parseWhatsappOfferText } from '../../shared/whatsappParser.js';
import { resolvePropertyCoordinates, haversineDistanceKm } from '../../shared/kuwaitCoordinates.js';

initSchema();
seedDatabase();

// Ensure a known active test property exists for deterministic assertions
let fixtureProp = db.prepare(`SELECT * FROM properties WHERE property_code = 'V-TEST-01'`).get();
if (!fixtureProp) {
  const admin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
  db.prepare(`
    INSERT INTO properties (
      property_code, is_draft, operation_type, property_type,
      governorate, area, block, street, avenue, plot_number, site_nature,
      area_sqm, asking_price, hide_owner_from_staff, owner_phone_override, created_by, followup_status
    ) VALUES ('V-TEST-01', 0, 'sale', 'villa', 'العاصمة', 'السرة', '99', '1', '', '999', 'بطن وظهر', 500, 580000, 1, '99554433', ?, 'available')
  `).run(admin.id);
  fixtureProp = db.prepare(`SELECT * FROM properties WHERE property_code = 'V-TEST-01'`).get();
}

test('Independent sequential property code generation per type', () => {
  const code1 = generateNextPropertyCode('commercial_complex');
  const code2 = generateNextPropertyCode('commercial_complex');
  assert.match(code1, /^CC-\d{4}$/);
  assert.match(code2, /^CC-\d{4}$/);
  assert.notEqual(code1, code2);
});

test('Automatic monthly, annual income and ROI calculation for investment buildings', () => {
  const units = [
    { unit_category: 'apartment_model', model_name: 'شقق', unit_count: 10, monthly_rent: 350 },
    { unit_category: 'shop', model_name: 'محلات', unit_count: 2, monthly_rent: 750 },
  ];
  const metrics = calculateIncomeMetrics(units, 1000000);
  assert.equal(metrics.monthly_income, 5000);
  assert.equal(metrics.annual_income, 60000);
  assert.equal(metrics.roi_percent, 6);
});

test('Duplicate detection on Kuwaiti address (governorate + area + block + plot_number)', () => {
  const dups = findDuplicateProperties({
    governorate: 'العاصمة',
    area: 'السرة',
    block: '99',
    plot_number: '999',
  });
  assert.ok(dups.length >= 1);
  assert.equal(dups[0].property_code, 'V-TEST-01');
});

test('Validation rejects invalid operation on finalized property and allows incomplete drafts', () => {
  const errs = validatePropertyPayload(
    { operation_type: 'invalid_op', property_type: 'villa', governorate: 'العاصمة', area: 'السرة' },
    false
  );
  assert.ok(errs.length > 0);

  const draftOk = validatePropertyPayload({ property_type: 'villa' }, true);
  assert.equal(draftOk.length, 0);
});

test('Owner details are masked (null) for unauthorized employees and visible to Admin', () => {
  const emp = { id: 2, role: 'employee', job_role: 'agent', can_view_owner_details: 0 };
  const admin = { id: 1, role: 'admin', job_role: 'super_admin', can_view_owner_details: 1 };

  const masked = maskPropertyOwner(fixtureProp, emp);
  assert.equal(masked.owner_details_hidden, true);
  assert.equal(masked.owner_phone, null);
  assert.equal(masked.plot_number, null);

  const unmasked = maskPropertyOwner(fixtureProp, admin);
  assert.equal(unmasked.owner_details_hidden, false);
});

test('Smart matching excludes drafts and matches active properties', () => {
  const matches = findMatchesForRequest({
    operation_type: 'buy',
    property_type: 'villa',
    preferred_governorates: ['العاصمة'],
    preferred_areas: ['السرة'],
    budget_min: 450000,
    budget_max: 650000,
    min_area_sqm: 400,
  });
  assert.ok(matches.some((m) => m.property_code === 'V-TEST-01'));
  assert.ok(matches.every((m) => m.is_draft === 0));
});

test('WhatsApp message omits confidential owner contact details', () => {
  const msg = generateWhatsappMessage(fixtureProp);
  assert.ok(msg.includes('فيلا لأعمال السمسرة'));
  assert.ok(msg.includes('V-TEST-01'));
  assert.ok(!msg.includes('99554433'));
});

test('Dual-layer validation: two-word names, valid Kuwaiti/intl phones, full address, and property location', () => {
  // Client validation: rejects single-word name, fake/short phone, missing address, fils
  const singleWordName = validateClientPayload({ full_name: 'علي', phone: '99887766', address: 'العاصمة - السرة ق3' });
  assert.ok(singleWordName.length > 0);

  const nameWithDigits = validateClientPayload({ full_name: 'علي 123', phone: '99887766', address: 'العاصمة - السرة ق3' });
  assert.ok(nameWithDigits.length > 0);

  const shortPhone = validateClientPayload({ full_name: 'علي الأحمد', phone: '1234567', address: 'العاصمة - السرة ق3' });
  assert.ok(shortPhone.length > 0);

  const fakePhone = validateClientPayload({ full_name: 'علي الأحمد', phone: '12345678', address: 'العاصمة - السرة ق3' });
  assert.ok(fakePhone.length > 0);

  const missingAddress = validateClientPayload({ full_name: 'علي الأحمد', phone: '99887766', address: 'السرة' });
  assert.ok(missingAddress.length > 0);

  const badFils = validateClientPayload({ full_name: 'علي الأحمد', phone: '99887766', address: 'العاصمة - السرة ق3', budget_max: 500000.25 });
  assert.ok(badFils.length > 0);

  const validClient = validateClientPayload({ full_name: 'علي الأحمد', phone: '99887766', address: 'العاصمة - السرة ق3', budget_max: 500000 });
  assert.equal(validClient.length, 0);

  // Property validation: validates phone format when provided while keeping non-essential fields optional
  const invalidProp = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'villa',
    governorate: 'العاصمة',
    area: 'السرة',
    owner_phone_override: '00000000',
    asking_price: 100.5,
  });
  assert.ok(invalidProp.length >= 2);

  const staffRow = db.prepare(`SELECT id, full_name, phone FROM our_staff WHERE is_active = 1 AND length(phone) = 8 LIMIT 1`).get();
  const validProp = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'investment_building',
    governorate: 'العاصمة',
    area: 'السرة',
    block: '3',
    street: '10',
    plot_number: '149',
    area_sqm: 500,
    site_nature: 'شارع واحد',
    source_type: 'direct_office',
    assigned_agent_id: staffRow.id,
    assigned_agent_name: staffRow.full_name,
    assigned_agent_phone: staffRow.phone,
  });
  assert.equal(validProp.length, 0);

  const intlPhoneProp = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'investment_building',
    governorate: 'العاصمة',
    area: 'السرة',
    block: '3',
    street: '10',
    plot_number: '149',
    area_sqm: 500,
    site_nature: 'شارع واحد',
    owner_name_override: 'محمد العتيبي',
    owner_phone_override: '+96599887766',
  });
  assert.ok(intlPhoneProp.length > 0);

  const missingPlot = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'investment_building',
    governorate: 'العاصمة',
    area: 'السرة',
    block: '3',
    street: '10',
    plot_number: '',
    area_sqm: 500,
    site_nature: 'شارع واحد',
    source_type: 'direct_office',
    assigned_agent_name: 'محمد العتيبي',
    assigned_agent_phone: '99887766',
  });
  assert.ok(missingPlot.length > 0);

  // Client Request validation: requires preferred_areas and budget_max > 0, and supports manual client_name + client_phone
  const seedClient = db.prepare('SELECT id FROM clients LIMIT 1').get();
  const badReq = validateClientRequestPayload({
    client_id: seedClient.id,
    operation_type: 'buy',
    property_type: 'villa',
    preferred_areas: [],
    budget_max: 0,
  });
  assert.ok(badReq.length >= 2);

  const manualValidReq = validateClientRequestPayload({
    client_name: 'خالد العتيبي',
    client_phone: '99112233',
    operation_type: 'buy',
    property_type: 'villa',
    preferred_areas: ['السرة'],
    budget_max: 550000,
  });
  assert.equal(manualValidReq.length, 0);
});

test('Database triggers enforce NOT NULL / CHECK constraints against direct SQL bypass', () => {
  assert.throws(() => {
    db.prepare(`INSERT INTO clients (full_name, phone, address) VALUES ('علي', '99887766', 'العاصمة - السرة ق3')`).run();
  }, /DB_VALIDATION/);
});

test('Shared offers bundle creation and client interested / rejection reasons tracking', () => {
  const admin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
  const client = db.prepare(`SELECT id FROM clients LIMIT 1`).get();
  const token = `test_${Date.now()}`;

  const offerInfo = db.prepare(`
    INSERT INTO shared_offers (token, client_id, employee_id, title, status)
    VALUES (?, ?, ?, 'اختبار باقة', 'pending')
  `).run(token, client.id, admin.id);

  db.prepare(`
    INSERT INTO shared_offer_items (offer_id, property_id, response_status, rejection_reasons, client_note)
    VALUES (?, ?, 'not_interested', ?, 'السعر أعلى من الميزانية')
  `).run(offerInfo.lastInsertRowid, fixtureProp.id, JSON.stringify(['السعر غير مناسب / أعلى من الميزانية']));

  const savedItem = db.prepare(`SELECT * FROM shared_offer_items WHERE offer_id = ?`).get(offerInfo.lastInsertRowid);
  assert.equal(savedItem.response_status, 'not_interested');
  assert.deepEqual(JSON.parse(savedItem.rejection_reasons), ['السعر غير مناسب / أعلى من الميزانية']);

  db.prepare(`DELETE FROM shared_offers WHERE id = ?`).run(offerInfo.lastInsertRowid);
});

test('Duplicate detection catches area+plot_number, PACI number, and phone matches with responsible agent', () => {
  const locDups = findDuplicateProperties({ area: 'السرة', plot_number: '999' });
  assert.ok(locDups.length >= 1);
  assert.ok(locDups[0].created_by_name);

  const phoneMatches = findPhoneMatchedProperties({ phone: '99554433', area: 'السرة' });
  assert.ok(phoneMatches.length >= 1);
});

test('Phone privacy masks colleague client phones as 99XX-XXXX and audit log records old/new values', () => {
  const emp = { id: 99, role: 'employee', job_role: 'agent' };
  const admin = { id: 1, role: 'admin', job_role: 'super_admin' };
  const sampleClient = { id: 1, full_name: 'أحمد العلي', phone: '99887766', created_by: 2 };

  const masked = maskClientForUser(sampleClient, emp);
  assert.equal(masked.phone, '99XX-XXXX');
  assert.equal(masked.phone_masked, true);

  const unmaskedAdmin = maskClientForUser(sampleClient, admin);
  assert.equal(unmaskedAdmin.phone, '99887766');

  const unmaskedOwner = maskClientForUser(sampleClient, { id: 2, role: 'employee', job_role: 'agent' });
  assert.equal(unmaskedOwner.phone, '99887766');

  logAudit(1, 'price_change', 'property', fixtureProp.id, 'اختبار تعديل السعر', '500000', '550000');
  const latestLog = db.prepare(`SELECT * FROM audit_logs WHERE action = 'price_change' ORDER BY id DESC LIMIT 1`).get();
  assert.equal(latestLog.old_value, '500000');
  assert.equal(latestLog.new_value, '550000');
});

test('WhatsApp smart parser extracts Kuwaiti real estate fields accurately', () => {
  const { parsed } = parseWhatsappOfferText(
    'للبيع بيت في قرطبة ق2 مساحة 400م بطن وظهر 3 أدوار مراجعة 650 ألف للتواصل 99887766'
  );
  assert.equal(parsed.operation_type, 'sale');
  assert.equal(parsed.governorate, 'العاصمة');
  assert.equal(parsed.area, 'قرطبة');
  assert.equal(parsed.block, '2');
  assert.equal(parsed.area_sqm, '400');
  assert.equal(parsed.site_nature, 'بطن وظهر');
  assert.equal(parsed.asking_price, '650000');
  assert.equal(parsed.phone, '99887766');
  assert.equal(parsed.floors_count, '3');
});

test('External brokers custom commission split must sum to 100%', () => {
  const badSplit = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'villa',
    governorate: 'العاصمة',
    area: 'السرة',
    block: '3',
    plot_number: '149',
    site_nature: 'شارع واحد',
    source_type: 'cooperating_office',
    assigned_agent_id: 1,
    assigned_agent_phone: '99112233',
    coop_broker_name: 'مكتب الخليج',
    coop_broker_phone: '99887766',
    commission_split_preset: 'نسبة مخصصة',
    our_split_pct: 60,
    broker_split_pct: 30,
  });
  assert.ok(badSplit.length > 0);

  const staffRow = db.prepare(`SELECT id, full_name, phone FROM our_staff WHERE is_active = 1 AND length(phone) = 8 LIMIT 1`).get();
  const validSplit = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'villa',
    governorate: 'العاصمة',
    area: 'السرة',
    block: '3',
    street: '10',
    plot_number: '149',
    area_sqm: 500,
    site_nature: 'شارع واحد',
    source_type: 'direct_office',
    assigned_agent_id: staffRow.id,
    assigned_agent_name: staffRow.full_name,
    assigned_agent_phone: staffRow.phone,
    commission_split_preset: 'نسبة مخصصة',
    our_split_pct: 70,
    broker_split_pct: 30,
  });
  assert.equal(validSplit.length, 0);
});

test('Price drop matching unlocks clients and Property Pulse classifies engagement status', () => {
  const client = db.prepare(`SELECT id FROM clients WHERE COALESCE(is_deleted, 0) = 0 LIMIT 1`).get();
  const reqInfo = db.prepare(`
    INSERT INTO client_requests (client_id, operation_type, property_type, preferred_governorates, preferred_areas, budget_min, budget_max, min_area_sqm, status)
    VALUES (?, 'buy', 'villa', '["العاصمة"]', '["السرة"]', 400000, 600000, 400, 'active')
  `).run(client.id);

  const unlocked = findClientsMatchingPriceDrop(
    { operation_type: 'sale', property_type: 'villa', area: 'السرة', area_sqm: 500 },
    700000,
    580000
  );
  assert.ok(unlocked.some((u) => u.newly_unlocked === true));

  db.prepare(`DELETE FROM client_requests WHERE id = ?`).run(reqInfo.lastInsertRowid);

  const pulseHot = computePropertyPulse({ id: fixtureProp.id, created_at: new Date().toISOString().slice(0, 19).replace('T', ' ') });
  assert.equal(pulseHot.status, 'hot');

  const pulseStagnant = computePropertyPulse({ id: 999999, created_at: '2025-01-01 00:00:00' });
  assert.equal(pulseStagnant.status, 'stagnant');
});

test('Kuwait coordinates resolver parses exact map coords, falls back to area center, and calculates distance', () => {
  const exact = resolvePropertyCoordinates({ id: 1, map_url: '29.3117, 48.0040', area: 'السرة', governorate: 'العاصمة' });
  assert.equal(exact.isExact, true);
  assert.equal(exact.coords[0], 29.3117);

  const fallback = resolvePropertyCoordinates({ id: 2, area: 'قرطبة', governorate: 'العاصمة' });
  assert.equal(fallback.isExact, false);
  assert.ok(haversineDistanceKm(29.3117, 48.004, fallback.coords[0], fallback.coords[1]) < 10);
});

test('Investment building income units CHECK constraint and rented/vacant ROI calculations', () => {
  assert.throws(() => {
    db.prepare(`
      INSERT INTO property_income_units (property_id, unit_category, model_name, unit_count, monthly_rent)
      VALUES (?, 'invalid_category', 'اختبار', 1, 100)
    `).run(fixtureProp.id);
  }, /CHECK constraint failed/i);

  const metrics = calculateIncomeMetrics([
    { unit_category: 'apartment_model', unit_count: 15, rented_count: 15, vacant_count: 0, monthly_rent: 200, expected_rent: 200 },
    { unit_category: 'apartment_model', unit_count: 10, rented_count: 8, vacant_count: 2, monthly_rent: 300, expected_rent: 350 },
  ], 1000000, { revenueMode: 'detailed' });

  // Actual: 15*200 + 8*300 = 3000 + 2400 = 5400/mo -> 64800/yr (6.48%)
  // Expected: 5400 + 2*350 = 6100/mo -> 73200/yr (7.32%)
  assert.equal(metrics.monthly_income, 5400);
  assert.equal(metrics.annual_income, 64800);
  assert.equal(metrics.roi_percent, 6.48);
  assert.equal(metrics.expected_monthly_income, 6100);
  assert.equal(metrics.expected_annual_income, 73200);
  assert.equal(metrics.expected_roi_percent, 7.32);
});

test('Chalet property type supports independent CH code, validation, WhatsApp parser, and chalet_row', () => {
  const staffRow = db.prepare(`SELECT id, full_name, phone FROM our_staff WHERE is_active = 1 AND length(phone) = 8 LIMIT 1`).get();
  const validErrs = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'chalet',
    governorate: 'الأحمدي',
    area: 'الخيران',
    block: '1',
    street: '5',
    plot_number: '12',
    area_sqm: 400,
    site_nature: 'شارع واحد',
    chalet_row: 'صف أول',
    source_type: 'direct_office',
    assigned_agent_id: staffRow.id,
    assigned_agent_name: staffRow.full_name,
    assigned_agent_phone: staffRow.phone,
  });
  assert.equal(validErrs.length, 0);

  const parsed = parseWhatsappOfferText('للبيع شالية في الخيران صف أول مساحة 400م');
  assert.equal(parsed.parsed.property_type, 'chalet');
  assert.equal(parsed.parsed.chalet_row, 'صف أول');
  assert.equal(parsed.parsed.area, 'الخيران');

  const msg = generateWhatsappMessage({
    operation_type: 'sale',
    property_type: 'chalet',
    property_code: 'CH-0001',
    governorate: 'الأحمدي',
    area: 'الخيران',
    chalet_row: 'صف ثاني',
  });
  assert.ok(msg.includes('شالية'));
  assert.ok(msg.includes('CH-0001'));
  assert.ok(msg.includes('صف الشالية: صف ثاني'));

  db.exec('SAVEPOINT chalet_test');
  try {
    const admin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
    const code1 = generateNextPropertyCode('chalet');
    const code2 = generateNextPropertyCode('chalet');
    assert.match(code1, /^CH-\d{4}$/);
    assert.match(code2, /^CH-\d{4}$/);
    assert.notEqual(code1, code2);

    const ins = db.prepare(`
      INSERT INTO properties (
        property_code, is_draft, operation_type, property_type,
        governorate, area, block, street, plot_number, site_nature, chalet_row,
        area_sqm, asking_price, general_specs, created_by, followup_status
      ) VALUES (?, 0, 'sale', 'chalet', 'الأحمدي', 'الخيران', '1', '5', '88', 'شارع واحد', 'صف أول', 400, 280000, ?, ?, 'available')
    `).run(code1, JSON.stringify({ floors: 'دورين', has_basement: false }), admin.id);

    const found = db.prepare(`SELECT * FROM properties WHERE property_type = 'chalet' AND chalet_row = ? AND property_code = ?`).get('صف أول', code1);
    assert.ok(found);
    assert.equal(found.id, ins.lastInsertRowid);
    assert.equal(found.chalet_row, 'صف أول');
    assert.equal(found.property_code, code1);
  } finally {
    db.exec('ROLLBACK TO chalet_test');
    db.exec('RELEASE chalet_test');
  }
});

test('Property source requires Villa responsible staff and enforces exclusive list matching', () => {
  db.exec('SAVEPOINT source_validation_test');
  try {
    const staffId = db.prepare(`INSERT INTO our_staff (full_name, job_title, phone, is_active) VALUES ('سعد الفضلي', 'موظف', '99112233', 1)`).run().lastInsertRowid;
    const officeId = db.prepare(`
      INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, staff_members, is_active)
      VALUES ('مكتب الخليج المتعاون', 'خالد المكتب', '["99887766"]', '["السرة"]', ?, 1)
    `).run(JSON.stringify([{ title: 'مدير', name: 'خالد المكتب', phone: '99887766' }])).lastInsertRowid;
    const extId = db.prepare(`INSERT INTO external_brokers (full_name, phone, is_active) VALUES ('بدر الخارجي', '99776655', 1)`).run().lastInsertRowid;

    const base = {
      operation_type: 'sale',
      property_type: 'villa',
      governorate: 'العاصمة',
      area: 'السرة',
      block: '2',
      street: '4',
      plot_number: '15',
      area_sqm: 400,
      site_nature: 'شارع واحد',
    };

    // 1. Missing responsible staff must fail even for cooperating_office & external_broker
    assert.ok(validatePropertyPayload({
      ...base,
      source_type: 'cooperating_office',
      cooperating_office_id: officeId,
      coop_broker_name: 'خالد المكتب',
      coop_broker_phone: '99887766',
    }).length > 0);

    // 2. Unregistered Villa staff phone -> exact error message
    const badStaff = validatePropertyPayloadWithDetails({
      ...base,
      source_type: 'direct_office',
      assigned_agent_id: staffId,
      assigned_agent_phone: '99000001',
    });
    assert.equal(badStaff.fieldErrors.assigned_agent_phone, 'رقم الهاتف غير مسجل ضمن موظفي شركة فيلا');

    // 3. Cross-list rejection: Villa staff phone used as cooperating office -> exact error message
    const crossCoop = validatePropertyPayloadWithDetails({
      ...base,
      source_type: 'cooperating_office',
      assigned_agent_id: staffId,
      assigned_agent_phone: '99112233',
      cooperating_office_id: officeId,
      coop_broker_name: 'خالد المكتب',
      coop_broker_phone: '99112233',
    });
    assert.equal(crossCoop.fieldErrors.coop_broker_phone, 'رقم الهاتف غير مسجل ضمن المكتب العقاري المتعاون المحدد');

    // 4. Cross-list rejection: Cooperating office phone used as external broker -> exact error message
    const crossExt = validatePropertyPayloadWithDetails({
      ...base,
      source_type: 'external_broker',
      assigned_agent_id: staffId,
      assigned_agent_phone: '99112233',
      external_broker_id: extId,
      external_broker_phone: '99887766',
    });
    assert.equal(crossExt.fieldErrors.external_broker_phone, 'رقم الهاتف غير مسجل ضمن قائمة المسوقين الخارجيين');

    // 5. All 3 valid cases pass with strict 8-digit English Kuwaiti phones
    assert.equal(validatePropertyPayload({
      ...base,
      source_type: 'direct_office',
      assigned_agent_id: staffId,
      assigned_agent_phone: '99112233',
    }).length, 0);

    assert.equal(validatePropertyPayload({
      ...base,
      source_type: 'cooperating_office',
      assigned_agent_id: staffId,
      assigned_agent_phone: '99112233',
      cooperating_office_id: officeId,
      coop_broker_name: 'خالد المكتب',
      coop_broker_phone: '99887766',
    }).length, 0);

    assert.equal(validatePropertyPayload({
      ...base,
      source_type: 'external_broker',
      assigned_agent_id: staffId,
      assigned_agent_phone: '99112233',
      external_broker_id: extId,
      external_broker_phone: '99776655',
    }).length, 0);

    // 6. DB trigger rejects invalid assigned_agent_id
    assert.throws(() => {
      db.prepare(`
        INSERT INTO properties (
          property_code, is_draft, operation_type, property_type,
          governorate, area, assigned_agent_id, created_by, followup_status
        ) VALUES ('V-BAD-01', 0, 'sale', 'villa', 'العاصمة', 'السرة', 999999, 1, 'available')
      `).run();
    }, /DB_VALIDATION/i);
  } finally {
    db.exec('ROLLBACK TO source_validation_test');
    db.exec('RELEASE source_validation_test');
  }
});

test('Site natures ordered list (9 items) and single-direction property_directions parsing & DB storage', () => {
  const snRows = db.prepare(`SELECT name FROM site_natures WHERE is_active = 1 ORDER BY sort_order ASC`).all().map((r) => r.name);
  assert.deepEqual(snRows, [
    'شارع واحد',
    'شارع وسكة جانبية',
    'شارع وسكة خلفية',
    'بطن وظهر',
    'زاوية شارعين',
    'زاوية',
    'ثلاث واجهات',
    'ثلاث شوارع',
    'أخرى',
  ]);

  const parsed = parseWhatsappOfferText('للبيع بيت في السرة شارع وسكة جانبية واجهة شرقية وشمالية مساحة 400م');
  assert.equal(parsed.parsed.site_nature, 'شارع وسكة جانبية');
  assert.deepEqual(parsed.parsed.property_directions, ['شرق']);

  db.exec('SAVEPOINT direction_test');
  try {
    const admin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
    const ins = db.prepare(`
      INSERT INTO properties (
        property_code, is_draft, operation_type, property_type,
        governorate, area, site_nature, property_directions, created_by, followup_status
      ) VALUES ('V-DIR-01', 0, 'sale', 'villa', 'العاصمة', 'السرة', 'شارع واحد', 'شمال', ?, 'available')
    `).run(admin.id);
    const saved = db.prepare(`SELECT property_directions FROM properties WHERE id = ?`).get(ins.lastInsertRowid);
    assert.equal(saved.property_directions, 'شمال');
  } finally {
    db.exec('ROLLBACK TO direction_test');
    db.exec('RELEASE direction_test');
  }
});

test('Approved property entry suite: ROI example (1M / 5600 / 6500), unit count bounds, and all 8 property types', () => {
  // 1. Section 12 ROI example: 1,000,000 KWD | 5,600 actual | 6,500 expected -> 67,200 | 78,000 | 6.72% | 7.80%
  const totalMetrics = calculateIncomeMetrics([], 1000000, {
    revenueMode: 'total',
    manualMonthlyIncome: 5600,
    manualExpectedMonthlyIncome: 6500,
  });
  assert.equal(totalMetrics.monthly_income, 5600);
  assert.equal(totalMetrics.expected_monthly_income, 6500);
  assert.equal(totalMetrics.annual_income, 67200);
  assert.equal(totalMetrics.expected_annual_income, 78000);
  assert.equal(totalMetrics.roi_percent, 6.72);
  assert.equal(totalMetrics.expected_roi_percent, 7.8);

  // No ROI when asking price is missing/zero
  const noPriceMetrics = calculateIncomeMetrics([], 0, {
    revenueMode: 'total',
    manualMonthlyIncome: 5600,
    manualExpectedMonthlyIncome: 6500,
  });
  assert.equal(noPriceMetrics.roi_percent, 0);

  // 2. Section 7 unit count validation (no negatives, rented + vacant <= unit_count)
  const staffRow = db.prepare(`SELECT id, full_name, phone FROM our_staff WHERE is_active = 1 AND length(phone) = 8 LIMIT 1`).get();
  const badUnits = validatePropertyPayload({
    operation_type: 'sale',
    property_type: 'investment_building',
    governorate: 'حولي',
    area: 'السالمية',
    block: '1',
    street: '2',
    plot_number: '3',
    area_sqm: 500,
    source_type: 'direct_office',
    assigned_agent_id: staffRow.id,
    assigned_agent_name: staffRow.full_name,
    assigned_agent_phone: staffRow.phone,
    revenue_mode: 'detailed',
    income_units: [{ unit_category: 'apartment_model', unit_count: 5, rented_count: 4, vacant_count: 3, monthly_rent: 200 }],
  });
  assert.ok(badUnits.length > 0);

  // 3. All 8 property types validate & generate independent codes
  db.exec('SAVEPOINT all_types_test');
  try {
    const typesAndPrefixes = [
      ['land', 'L'],
      ['villa', 'V'],
      ['chalet', 'CH'],
      ['investment_building', 'B'],
      ['commercial_complex', 'CC'],
      ['ownership_apartment', 'A'],
      ['shop', 'S'],
      ['office', 'O'],
    ];
    for (const [ptype, prefix] of typesAndPrefixes) {
      const errs = validatePropertyPayload({
        operation_type: 'sale',
        property_type: ptype,
        governorate: 'العاصمة',
        area: 'السرة',
        block: '1',
        street: '1',
        plot_number: '10',
        area_sqm: 300,
        source_type: 'direct_office',
        assigned_agent_id: staffRow.id,
        assigned_agent_name: staffRow.full_name,
        assigned_agent_phone: staffRow.phone,
      });
      assert.equal(errs.length, 0, `Expected 0 errors for ${ptype}`);
      const code = generateNextPropertyCode(ptype);
      assert.ok(code.startsWith(`${prefix}-`), `Expected ${code} to start with ${prefix}-`);
    }
  } finally {
    db.exec('ROLLBACK TO all_types_test');
    db.exec('RELEASE all_types_test');
  }
});

test('Strict Kuwaiti phone validation: prefixes (2,5,6,9,41), 8 English digits only, rejects Arabic/country-code/symbols, DB triggers', () => {
  // Valid Kuwaiti prefixes: 2, 5, 6, 9, 41
  for (const valid of ['22458899', '55112233', '66112233', '99112233', '41001122']) {
    assert.equal(isValidPhone(valid), true, `Expected ${valid} to be valid`);
  }

  // Rejected: Arabic digits, country code, symbols, spaces, wrong length, invalid prefixes
  for (const invalid of ['٩٩٨٨٧٧٦٦', '+96599887766', '0096599887766', '96599887766', '9988 7766', '9988-7766', '9988776', '998877665', '12345678', '31234567', '40123456', '42123456', '71234567', '81234567']) {
    assert.equal(isValidPhone(invalid), false, `Expected ${invalid} to be rejected`);
  }

  const clientBad = validateClientPayload({ full_name: 'فهد العتيبي', phone: '31234567', address: 'العاصمة - السرة ق3' });
  assert.ok(clientBad.includes(KUWAIT_PHONE_ERROR_MSG));

  // Smart parser ignores +965 prefixed and Arabic-digit numbers
  const parsedPrefixed = parseWhatsappOfferText('للبيع بيت في السرة ت +96599887766');
  assert.equal(parsedPrefixed.parsed.phone, undefined);
  const parsedValid = parseWhatsappOfferText('للبيع بيت في السرة ت 41001122');
  assert.equal(parsedValid.parsed.phone, '41001122');

  // DB triggers reject invalid prefix on clients and our_staff
  assert.throws(() => {
    db.prepare(`INSERT INTO clients (full_name, phone, address) VALUES ('فهد العتيبي', '31234567', 'العاصمة - السرة ق3')`).run();
  }, /DB_VALIDATION/);
  assert.throws(() => {
    db.prepare(`INSERT INTO our_staff (full_name, job_title, phone, is_active) VALUES ('موظف اختبار', 'موظف', '42123456', 1)`).run();
  }, /DB_VALIDATION/);
});
