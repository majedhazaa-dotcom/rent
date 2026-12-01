import test from 'node:test';
import assert from 'node:assert/strict';
import { initSchema, db } from '../db/database.js';
import { seedDatabase } from '../db/seed.js';
import {
  generateNextPropertyCode,
  calculateIncomeMetrics,
  generateWhatsappMessage,
} from '../utils/propertyHelpers.js';
import { findDuplicateProperties, validatePropertyPayload, validateClientPayload } from '../utils/validation.js';
import { findMatchesForRequest } from '../utils/matchingEngine.js';
import { maskPropertyOwner } from '../middleware/auth.js';

initSchema();
seedDatabase();

// Ensure a known active test property exists for deterministic assertions
let fixtureProp = db.prepare(`SELECT * FROM properties WHERE property_code = 'V-TEST-01'`).get();
if (!fixtureProp) {
  const admin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
  db.prepare(`
    INSERT INTO properties (
      property_code, is_draft, operation_type, property_type,
      governorate, area, block, street, avenue, plot_number,
      area_sqm, asking_price, hide_owner_from_staff, owner_phone_override, created_by, followup_status
    ) VALUES ('V-TEST-01', 0, 'sale', 'villa', 'العاصمة', 'السرة', '99', '1', '', '999', 500, 580000, 1, '99554433', ?, 'available')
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

test('Validation rejects invalid operation or missing block on finalized property', () => {
  const errs = validatePropertyPayload(
    { operation_type: 'sale', property_type: 'villa', governorate: 'العاصمة', area: 'السرة', block: '' },
    false
  );
  assert.ok(errs.length > 0);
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

test('Phone must be 8 digits, names >= 2 chars, and amounts whole KWD without fils', () => {
  const badPhone = validateClientPayload({ full_name: 'علي', phone: '1234567' });
  assert.ok(badPhone.length > 0);
  const badName = validateClientPayload({ full_name: 'ع', phone: '99887766' });
  assert.ok(badName.length > 0);
  const badFils = validateClientPayload({ full_name: 'علي', phone: '99887766', budget_max: 500000.25 });
  assert.ok(badFils.length > 0);
  const validClient = validateClientPayload({ full_name: 'علي', phone: '99887766', budget_max: 500000 });
  assert.equal(validClient.length, 0);
});
