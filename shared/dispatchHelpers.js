import {
  isValidKuwaitMobile,
  isValidKuwaitLandline,
  toKuwaitWhatsappNumber,
} from './validationRules.js';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP } from './constants.js';

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

/**
 * Resolves and deduplicates WhatsApp recipients across selected:
 * - officeIds (all active staff mobiles of each selected office; excludes office landline)
 * - officePersonKeys (`${officeId}:${phone}`)
 * - brokerIds
 * - staffIds
 * - groupIds (includes all offices + specific office persons + brokers + staff in those groups)
 * - manualPhones (raw 8-digit Kuwaiti mobile numbers)
 */
export function resolveDispatchRecipients({
  officeIds = [],
  officePersonKeys = [],
  brokerIds = [],
  staffIds = [],
  groupIds = [],
  manualPhones = [],
  offices = [],
  brokers = [],
  staff = [],
  groups = [],
}) {
  const gMap = new Map(groups.map((g) => [Number(g.id), g.name]));
  const selectedGroupSet = new Set((groupIds || []).map(Number));
  const selectedOfficeSet = new Set((officeIds || []).map(Number));
  const selectedPersonSet = new Set((officePersonKeys || []).map((k) => String(k)));
  const selectedBrokerSet = new Set((brokerIds || []).map(Number));
  const selectedStaffSet = new Set((staffIds || []).map(Number));

  const seenPhones = new Set();
  const recipients = [];
  const excludedLandlines = [];
  const invalidManual = [];

  const pushRecipient = ({ name, phone, role_label, source_type, source_id, group_id }) => {
    const clean = String(phone || '').trim();
    if (!clean) return;
    if (isValidKuwaitLandline(clean)) {
      excludedLandlines.push({ name, phone: clean, reason: 'رقم أرضي (للاتصال فقط)' });
      return;
    }
    if (!isValidKuwaitMobile(clean)) return;
    if (seenPhones.has(clean)) return;
    seenPhones.add(clean);
    recipients.push({
      name: String(name || clean).trim(),
      phone: clean,
      whatsapp_phone: toKuwaitWhatsappNumber(clean),
      role_label: role_label || '',
      source_type,
      source_id: source_id || null,
      group_name: group_id ? (gMap.get(Number(group_id)) || '') : '',
    });
  };

  for (const o of offices) {
    if (o.is_active === false || o.is_active === 0) continue;
    const officeInGroup = o.group_id && selectedGroupSet.has(Number(o.group_id));
    const officeSelected = selectedOfficeSet.has(Number(o.id));
    const members = parseJson(o.staff_members, []);
    if (o.landline_phone && (officeSelected || officeInGroup)) {
      excludedLandlines.push({ name: o.office_name, phone: o.landline_phone, reason: 'هاتف مكتب أرضي' });
    }
    for (const m of members) {
      if (m?.is_active === false) continue;
      const effGroupId = m?.group_id || o.group_id || null;
      const personInGroup = effGroupId && selectedGroupSet.has(Number(effGroupId));
      const personSelected = selectedPersonSet.has(`${o.id}:${String(m?.phone || '').trim()}`);
      if (officeSelected || officeInGroup || personInGroup || personSelected) {
        pushRecipient({
          name: `${m?.name || o.office_name} (${o.office_name})`,
          phone: m?.phone,
          role_label: m?.job_title || 'مكتب متعاون',
          source_type: 'cooperating_office',
          source_id: o.id,
          group_id: effGroupId,
        });
      }
    }
  }

  for (const b of brokers) {
    if (b.is_active === false || b.is_active === 0) continue;
    if (selectedBrokerSet.has(Number(b.id)) || (b.group_id && selectedGroupSet.has(Number(b.group_id)))) {
      pushRecipient({
        name: b.full_name,
        phone: b.phone,
        role_label: 'وسيط خارجي',
        source_type: 'external_broker',
        source_id: b.id,
        group_id: b.group_id,
      });
    }
  }

  for (const s of staff) {
    if (s.is_active === false || s.is_active === 0) continue;
    if (selectedStaffSet.has(Number(s.id)) || (s.group_id && selectedGroupSet.has(Number(s.group_id)))) {
      pushRecipient({
        name: s.full_name,
        phone: s.phone,
        role_label: s.job_title || 'موظف فيلا',
        source_type: 'our_staff',
        source_id: s.id,
        group_id: s.group_id,
      });
    }
  }

  for (const raw of manualPhones || []) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    if (isValidKuwaitLandline(clean)) {
      excludedLandlines.push({ name: 'رقم يدوي', phone: clean, reason: 'رقم أرضي مستبعد من الواتساب' });
    } else if (!isValidKuwaitMobile(clean)) {
      invalidManual.push(clean);
    } else {
      pushRecipient({
        name: `رقم يدوي (${clean})`,
        phone: clean,
        role_label: 'إدخال يدوي',
        source_type: 'manual',
        source_id: null,
        group_id: null,
      });
    }
  }

  return {
    recipients,
    excluded_landlines: excludedLandlines,
    invalid_manual: invalidManual,
    selected_group_names: [...selectedGroupSet].map((id) => gMap.get(id)).filter(Boolean),
  };
}

/**
 * Builds sanitized dispatch message (never exposes owner name/phone, client phone, or confidential source).
 */
export function buildSanitizedDispatchMessage({
  entityType,
  record,
  companyName = 'فيلا لأعمال السمسرة',
  companyPhone = '',
  includeFields = { price: true, area: true, location: true, specs: true, notes: true },
}) {
  if (!record) return '';
  const fmt = (n) => Number(n).toLocaleString('en-US');
  if (entityType === 'property') {
    const opLabel = OPERATION_TYPES.find((o) => o.value === record.operation_type)?.label || record.operation_type;
    const typeLabel = PROPERTY_TYPE_MAP[record.property_type]?.label || record.property_type;
    return [
      `🏢 *${companyName}*`,
      `📌 *عرض عقاري: ${opLabel} ${typeLabel}*`,
      record.property_code ? `🔖 رمز العقار: *${record.property_code}*` : null,
      includeFields.location !== false ? `📍 الموقع: ${record.governorate || ''} - ${record.area || ''}` : null,
      includeFields.area !== false && record.area_sqm ? `📐 المساحة: ${fmt(record.area_sqm)} م²` : null,
      includeFields.specs !== false && record.site_nature ? `🧭 طبيعة الموقع: ${record.site_nature}` : null,
      includeFields.price !== false && record.asking_price ? `💰 السعر: ${fmt(record.asking_price)} د.ك` : null,
      includeFields.price !== false && Number(record.annual_income) > 0 ? `📈 الدخل السنوي: ${fmt(record.annual_income)} د.ك` : null,
      includeFields.notes !== false && record.public_description ? `📝 الوصف: ${record.public_description}` : null,
      companyPhone ? `📞 للتواصل: ${companyPhone}` : null,
    ].filter(Boolean).join('\n');
  }

  const areas = parseJson(record.preferred_areas, []);
  const blocks = parseJson(record.area_blocks, {});
  const budget = record.budget_mode === 'open'
    ? 'مفتوحة'
    : record.budget_min && record.budget_max ? `من ${fmt(record.budget_min)} إلى ${fmt(record.budget_max)} د.ك`
    : record.budget_max ? `حتى ${fmt(record.budget_max)} د.ك`
    : record.budget_min ? `من ${fmt(record.budget_min)} د.ك`
    : 'غير محددة';
  const areaTxt = record.min_area_sqm && record.max_area_sqm ? `${fmt(record.min_area_sqm)} - ${fmt(record.max_area_sqm)} م²`
    : record.min_area_sqm ? `من ${fmt(record.min_area_sqm)} م²`
    : record.max_area_sqm ? `حتى ${fmt(record.max_area_sqm)} م²` : '';
  return [
    `🏢 *${companyName}*`,
    '📣 *تعميم طلب عقاري*',
    record.request_code ? `🔖 رقم الطلب: *${record.request_code}*` : null,
    `📌 مطلوب ${record.operation_type === 'rent' ? 'للإيجار' : 'للشراء'}: ${PROPERTY_TYPE_MAP[record.property_type]?.label || record.property_type}`,
    includeFields.location !== false ? `📍 المناطق: ${record.all_kuwait ? 'جميع مناطق الكويت' : areas.map((a) => (blocks[a] ? `${a} (ق ${blocks[a]})` : a)).join('، ')}` : null,
    includeFields.area !== false && areaTxt ? `📐 المساحة: ${areaTxt}` : null,
    includeFields.price !== false ? `💰 الميزانية${record.operation_type === 'rent' ? (record.rent_period === 'yearly' ? ' (سنوي)' : ' (شهري)') : ''}: ${budget}` : null,
    includeFields.notes !== false && record.notes ? `📝 ملاحظات: ${record.notes}` : null,
    companyPhone ? `📞 للتواصل: ${companyPhone}` : null,
  ].filter(Boolean).join('\n');
}
