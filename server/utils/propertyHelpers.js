import { db } from '../db/database.js';
import { PROPERTY_TYPE_MAP, OPERATION_TYPES } from '../../shared/constants.js';

export function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

/**
 * Generates the next unique sequential code for a finalized property (e.g., V-0001, CB-0002).
 * Must be called inside a transaction when saving a non-draft property.
 */
export function generateNextPropertyCode(propertyType) {
  let typeInfo = PROPERTY_TYPE_MAP[propertyType];
  if (!typeInfo) {
    const dbType = db.prepare('SELECT name, code FROM property_types WHERE value_key = ? OR code = ?').get(propertyType, propertyType);
    if (dbType) {
      typeInfo = { code: dbType.code, label: dbType.name };
    }
  }
  if (!typeInfo) {
    throw new Error(`نوع العقار غير صالح: ${propertyType}`);
  }
  const padLen = parseInt(getSetting('code_pad_length', '4'), 10) || 4;

  const seq = db.prepare('SELECT prefix, last_number FROM property_sequences WHERE property_type = ?').get(propertyType);
  let nextNumber = (seq ? seq.last_number : 0) + 1;

  // Ensure no collision if Admin manually edited a code to a higher number
  let candidate = `${typeInfo.code}-${String(nextNumber).padStart(padLen, '0')}`;
  while (db.prepare('SELECT id FROM properties WHERE property_code = ?').get(candidate)) {
    nextNumber += 1;
    candidate = `${typeInfo.code}-${String(nextNumber).padStart(padLen, '0')}`;
  }

  db.prepare(`
    INSERT INTO property_sequences (property_type, prefix, last_number)
    VALUES (?, ?, ?)
    ON CONFLICT(property_type) DO UPDATE SET last_number = excluded.last_number
  `).run(propertyType, typeInfo.code, nextNumber);

  return candidate;
}

/**
 * Automatically calculates monthly income, annual income, and ROI % for income-generating properties.
 */
export function calculateIncomeMetrics(units = [], askingPrice = 0, options = {}) {
  const {
    revenueMode = 'total',
    manualMonthlyIncome = 0,
    manualExpectedMonthlyIncome = 0,
  } = options;

  let monthlyIncome = 0;
  let expectedMonthlyIncome = 0;

  if (revenueMode === 'detailed') {
    for (const u of units) {
      const total = Math.max(0, Number(u.unit_count) || 1);
      const hasCounts = u.rented_count !== undefined || u.vacant_count !== undefined;
      let rented = 0;
      let vacant = 0;
      if (hasCounts) {
        rented = Math.min(total, Math.max(0, Number(u.rented_count) || 0));
        vacant = u.vacant_count !== undefined ? Math.max(0, Number(u.vacant_count) || 0) : Math.max(0, total - rented);
      } else {
        const isRented = (u.rental_status || 'مؤجر') !== 'شاغر' && (u.rental_status || '') !== 'شاغرة';
        rented = isRented ? total : 0;
        vacant = isRented ? 0 : total;
      }
      const rent = Number(u.monthly_rent) || 0;
      const expRent = Number(u.expected_rent ?? u.monthly_rent) || 0;
      monthlyIncome += rented * rent;
      expectedMonthlyIncome += rented * rent + vacant * expRent;
    }
  } else {
    monthlyIncome = Number(manualMonthlyIncome) || 0;
    expectedMonthlyIncome = Number(manualExpectedMonthlyIncome) || monthlyIncome;
    if (monthlyIncome === 0 && units.length > 0) {
      monthlyIncome = units.reduce((sum, u) => sum + (Number(u.unit_count) || 1) * (Number(u.monthly_rent) || 0), 0);
      expectedMonthlyIncome = monthlyIncome;
    }
  }

  const annualIncome = monthlyIncome * 12;
  const expectedAnnualIncome = expectedMonthlyIncome * 12;
  const price = Number(askingPrice) || 0;
  const roiPercent = price > 0 ? Number(((annualIncome / price) * 100).toFixed(2)) : 0;
  const expectedRoiPercent = price > 0 ? Number(((expectedAnnualIncome / price) * 100).toFixed(2)) : 0;

  return {
    monthly_income: Math.round(monthlyIncome),
    annual_income: Math.round(annualIncome),
    roi_percent: roiPercent,
    expected_monthly_income: Math.round(expectedMonthlyIncome),
    expected_annual_income: Math.round(expectedAnnualIncome),
    expected_roi_percent: expectedRoiPercent,
  };
}

/**
 * Generates a clean, formatted WhatsApp share message without any confidential owner details.
 */
export function generateWhatsappMessage(property) {
  const opLabel = OPERATION_TYPES.find((o) => o.value === property.operation_type)?.label || property.operation_type;
  const typeLabel = PROPERTY_TYPE_MAP[property.property_type]?.label || property.property_type;
  const companyName = getSetting('company_name', 'فيلا لأعمال السمسرة');
  const companyPhone = getSetting('company_phone', '');
  const companyEmail = getSetting('company_email', '');
  const companyTwitter = getSetting('company_twitter', '');
  const companyInstagram = getSetting('company_instagram', '');
  const companyTiktok = getSetting('company_tiktok', '');

  const socialLine = [
    companyInstagram ? `IG: @${companyInstagram}` : null,
    companyTwitter ? `X: @${companyTwitter}` : null,
    companyTiktok ? `TikTok: @${companyTiktok}` : null,
  ].filter(Boolean).join(' | ');

  const lines = [
    `🏢 *${companyName}*`,
    `📌 *عرض عقاري: ${opLabel} ${typeLabel}*`,
    property.property_code ? `🔖 رمز العقار: *${property.property_code}*` : null,
    `📍 الموقع: ${property.governorate} - ${property.area}${property.block ? ` - قطعة ${property.block}` : ''}`,
    property.area_sqm ? `📐 المساحة: ${Number(property.area_sqm).toLocaleString('en-US')} م²` : null,
    property.site_nature ? `🧭 طبيعة الموقع: ${property.site_nature}` : null,
    property.property_directions ? `🧭 واجهات العقار: ${Array.isArray(property.property_directions) ? property.property_directions.join('، ') : property.property_directions}` : null,
    property.property_type === 'chalet' && property.chalet_row ? `🏖️ صف الشالية: ${property.chalet_row}` : null,
    property.dimensions ? `📏 الأبعاد: ${property.dimensions}` : null,
    property.asking_price ? `💰 السعر المطلوب: ${Number(property.asking_price).toLocaleString('en-US')} د.ك` : null,
    property.annual_income > 0 ? `📈 الدخل السنوي: ${Number(property.annual_income).toLocaleString('en-US')} د.ك (العائد ${property.roi_percent}%)` : null,
    (property.public_description || property.notes) ? `📝 الوصف: ${property.public_description || property.notes}` : null,
    companyPhone ? `📞 للاستفسار: ${companyPhone}` : null,
    companyEmail ? `✉️ ${companyEmail}` : null,
    socialLine ? `🌐 ${socialLine}` : null,
  ].filter(Boolean);

  return lines.join('\n');
}
