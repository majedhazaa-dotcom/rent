import { OPERATION_TYPES, LEGACY_OPERATION_LABELS, PROPERTY_TYPE_MAP, FOLLOW_UP_STATUSES } from './constants.js';
import { requestStatusLabel } from './requestRules.js';

const OP_MAP = {
  ...LEGACY_OPERATION_LABELS,
  ...Object.fromEntries(OPERATION_TYPES.map((o) => [o.value, o.label])),
};
const STATUS_MAP = Object.fromEntries(FOLLOW_UP_STATUSES.map((s) => [s.value, s.label]));
const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};
const num = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const daysSince = (iso) => {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(String(iso).replace(' ', 'T')).getTime()) / 86400000));
};
const inDateRange = (val, from, to) => {
  const d = String(val || '').slice(0, 10);
  if (!d) return !from && !to;
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
};

export function getReportPermissions(user, rolePermsMap = {}) {
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin' || user?.job_role === 'super_admin';
  if (isAdmin) return { view: true, print: true, export: true, save: true };
  const perms = parseJson(rolePermsMap?.[user?.role], {});
  return {
    view: perms.reports_view !== false,
    print: perms.reports_print !== false,
    export: perms.reports_export !== false,
    save: perms.reports_view !== false,
  };
}

export function buildReportsDashboard({
  properties = [],
  requests = [],
  matches = [],
  dispatchLogs = [],
  dateFrom = '',
  dateTo = '',
}) {
  const props = properties.filter((p) => !p.is_draft && !p.is_deleted && inDateRange(p.created_at, dateFrom, dateTo));
  const reqs = requests.filter((r) => !r.is_draft && !r.is_deleted && inDateRange(r.created_at, dateFrom, dateTo));
  const activeMatches = matches.filter((m) => m.is_active && inDateRange(m.first_matched_at || m.last_computed_at, dateFrom, dateTo));
  const logs = dispatchLogs.filter((l) => inDateRange(l.created_at, dateFrom, dateTo));

  const matchedReqIds = new Set(activeMatches.filter((m) => m.status !== 'excluded').map((m) => m.request_id));

  const byTypeMap = {};
  const byGovMap = {};
  for (const p of props) {
    const tLbl = PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type;
    byTypeMap[tLbl] = (byTypeMap[tLbl] || 0) + 1;
    const gLbl = p.governorate || 'غير محدد';
    byGovMap[gLbl] = (byGovMap[gLbl] || 0) + 1;
  }

  return {
    counters: {
      properties_total: props.length,
      properties_available: props.filter((p) => p.followup_status === 'available').length,
      properties_stale_30: props.filter((p) => ['available', 'negotiating'].includes(p.followup_status) && daysSince(p.last_followup_at || p.updated_at || p.created_at) >= 30).length,
      properties_stale_60: props.filter((p) => ['available', 'negotiating'].includes(p.followup_status) && daysSince(p.last_followup_at || p.updated_at || p.created_at) >= 60).length,
      properties_stale_90: props.filter((p) => ['available', 'negotiating'].includes(p.followup_status) && daysSince(p.last_followup_at || p.updated_at || p.created_at) >= 90).length,
      properties_closed: props.filter((p) => ['sold', 'rented', 'archived'].includes(p.followup_status)).length,
      requests_total: reqs.length,
      requests_active: reqs.filter((r) => ['active', 'negotiating'].includes(r.status)).length,
      requests_closed: reqs.filter((r) => ['fulfilled', 'cancelled', 'closed'].includes(r.status)).length,
      requests_unmatched: reqs.filter((r) => ['active', 'negotiating'].includes(r.status) && !matchedReqIds.has(r.id)).length,
      matches_total: activeMatches.filter((m) => m.status !== 'excluded').length,
      matches_exact: activeMatches.filter((m) => m.status !== 'excluded' && m.grade === 'exact').length,
      matches_near: activeMatches.filter((m) => m.status !== 'excluded' && m.grade === 'near').length,
      matches_partial: activeMatches.filter((m) => m.status !== 'excluded' && m.grade === 'partial').length,
      matches_following: activeMatches.filter((m) => ['following', 'offer_prepared'].includes(m.status)).length,
      matches_shared: activeMatches.filter((m) => m.status === 'shared').length,
      dispatches_total: logs.length,
      dispatches_confirmed: logs.filter((l) => l.status === 'confirmed').length,
    },
    charts: {
      by_property_type: Object.entries(byTypeMap).map(([label, value]) => ({ label, value })),
      by_governorate: Object.entries(byGovMap).map(([label, value]) => ({ label, value })),
      by_match_grade: [
        { label: 'مطابقة تامة (100%)', value: activeMatches.filter((m) => m.status !== 'excluded' && m.grade === 'exact').length },
        { label: 'مطابقة قريبة (90%+)', value: activeMatches.filter((m) => m.status !== 'excluded' && m.grade === 'near').length },
        { label: 'مطابقة جزئية (70%+)', value: activeMatches.filter((m) => m.status !== 'excluded' && m.grade === 'partial').length },
      ],
    },
  };
}

function summarizeNumericStats(rows, priceKey, ppsKey) {
  const prices = rows.map((r) => num(r[priceKey])).filter((v) => v !== null && v > 0);
  const pps = ppsKey ? rows.map((r) => num(r[ppsKey])).filter((v) => v !== null && v > 0) : [];
  const calc = (arr) => arr.length ? {
    min: Math.min(...arr),
    max: Math.max(...arr),
    avg: Math.round(arr.reduce((a, b) => a + b, 0) / arr.length),
  } : null;
  return {
    total_count: rows.length,
    price: calc(prices),
    price_per_sqm: calc(pps),
  };
}

export function runUnifiedReport({
  reportType = 'properties',
  filters = {},
  sortBy = 'created_at',
  sortDir = 'desc',
  user,
  data = {},
}) {
  const {
    properties = [],
    requests = [],
    matches = [],
    dispatchLogs = [],
    offices = [],
    brokers = [],
    staff = [],
    users = [],
  } = data;

  const isManager = ['admin', 'super_admin', 'sales_manager'].includes(user?.job_role || user?.role) && !user?.cooperating_office_id;
  const officeMap = new Map(offices.map((o) => [o.id, o.office_name]));
  const brokerMap = new Map(brokers.map((b) => [b.id, b.full_name]));
  const staffMap = new Map(staff.map((s) => [s.id, s.full_name]));
  const userMap = new Map(users.map((u) => [u.id, u.full_name]));

  const f = filters || {};
  const targetAreas = Array.isArray(f.areas) ? f.areas.filter(Boolean) : [];
  const limit = num(f.limit) && num(f.limit) > 0 ? Math.min(1000, num(f.limit)) : 500;

  let columns = [];
  let rows = [];
  let priceKey = null;
  let ppsKey = null;

  const sortRows = (list, defaultKey) => {
    const k = sortBy || defaultKey;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const av = a[k];
      const bv = b[k];
      if (av === bv) return 0;
      if (av === null || av === undefined || av === '') return 1;
      if (bv === null || bv === undefined || bv === '') return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    }).slice(0, limit);
  };

  if (reportType === 'properties' || reportType === 'custom' || reportType === 'property_followup') {
    const staleThreshold = num(f.stale_days);
    const filtered = properties
      .filter((p) => !p.is_draft && !p.is_deleted)
      .filter((p) => !f.governorate || p.governorate === f.governorate)
      .filter((p) => !targetAreas.length || targetAreas.includes(p.area))
      .filter((p) => !f.property_type || p.property_type === f.property_type)
      .filter((p) => !f.operation_type || p.operation_type === f.operation_type)
      .filter((p) => !f.status || p.followup_status === f.status)
      .filter((p) => !f.source_type || p.source_type === f.source_type)
      .filter((p) => !f.office_id || Number(p.cooperating_office_id) === Number(f.office_id))
      .filter((p) => !f.broker_id || Number(p.external_broker_id) === Number(f.broker_id))
      .filter((p) => !f.staff_id || Number(p.assigned_staff_id) === Number(f.staff_id))
      .filter((p) => inDateRange(p.created_at, f.date_from, f.date_to))
      .filter((p) => inDateRange(p.updated_at || p.created_at, f.updated_from, f.updated_to))
      .map((p) => {
        const price = num(p.asking_price);
        const areaSqm = num(p.area_sqm);
        const pps = price && areaSqm > 0 ? Math.round(price / areaSqm) : null;
        const stale = daysSince(p.last_followup_at || p.updated_at || p.created_at);
        const srcLabel = p.source_type === 'cooperating_office'
          ? (isManager ? `مكتب متعاون: ${officeMap.get(p.cooperating_office_id) || '—'}` : 'مكتب متعاون')
          : p.source_type === 'external_broker'
          ? (isManager ? `وسيط خارجي: ${brokerMap.get(p.external_broker_id) || '—'}` : 'وسيط خارجي')
          : 'مباشر لمكتب فيلا';
        return {
          id: p.id,
          property_code: p.property_code || `#${p.id}`,
          operation_label: OP_MAP[p.operation_type] || p.operation_type,
          type_label: PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type,
          governorate: p.governorate || '',
          area: p.area || '',
          area_sqm: areaSqm,
          asking_price: price,
          price_per_sqm: pps,
          status_label: STATUS_MAP[p.followup_status] || p.followup_status,
          source_label: srcLabel,
          days_since_update: stale,
          created_at: String(p.created_at || '').slice(0, 10),
          updated_at: String(p.updated_at || p.created_at || '').slice(0, 10),
        };
      })
      .filter((r) => !num(f.price_min) || (r.asking_price !== null && r.asking_price >= num(f.price_min)))
      .filter((r) => !num(f.price_max) || (r.asking_price !== null && r.asking_price <= num(f.price_max)))
      .filter((r) => !num(f.area_min) || (r.area_sqm !== null && r.area_sqm >= num(f.area_min)))
      .filter((r) => !num(f.area_max) || (r.area_sqm !== null && r.area_sqm <= num(f.area_max)))
      .filter((r) => !num(f.price_per_sqm_min) || (r.price_per_sqm !== null && r.price_per_sqm >= num(f.price_per_sqm_min)))
      .filter((r) => !num(f.price_per_sqm_max) || (r.price_per_sqm !== null && r.price_per_sqm <= num(f.price_per_sqm_max)))
      .filter((r) => !staleThreshold || r.days_since_update >= staleThreshold);

    columns = [
      { key: 'property_code', label: 'رمز العقار', type: 'text' },
      { key: 'operation_label', label: 'العملية', type: 'text' },
      { key: 'type_label', label: 'النوع', type: 'text' },
      { key: 'governorate', label: 'المحافظة', type: 'text' },
      { key: 'area', label: 'المنطقة', type: 'text' },
      { key: 'area_sqm', label: 'المساحة (م²)', type: 'number' },
      { key: 'asking_price', label: 'السعر (د.ك)', type: 'number' },
      { key: 'price_per_sqm', label: 'سعر المتر (د.ك)', type: 'number' },
      { key: 'status_label', label: 'الحالة', type: 'text' },
      { key: 'source_label', label: 'المصدر', type: 'text' },
      { key: 'days_since_update', label: 'أيام عدم التحديث', type: 'number' },
      { key: 'created_at', label: 'تاريخ الإدخال', type: 'date' },
      { key: 'updated_at', label: 'آخر تحديث', type: 'date' },
    ];
    priceKey = 'asking_price';
    ppsKey = 'price_per_sqm';
    rows = sortRows(filtered, reportType === 'property_followup' ? 'days_since_update' : 'created_at');
  } else if (reportType === 'client_requests') {
    const activeMatchedReqIds = new Set(matches.filter((m) => m.is_active && m.status !== 'excluded').map((m) => m.request_id));
    const filtered = requests
      .filter((r) => !r.is_draft && !r.is_deleted)
      .filter((r) => !f.property_type || r.property_type === f.property_type)
      .filter((r) => !f.operation_type || r.operation_type === f.operation_type || (f.operation_type === 'sale' && r.operation_type === 'buy'))
      .filter((r) => !f.status || r.status === f.status)
      .filter((r) => !f.source_type || r.source_type === f.source_type)
      .filter((r) => !f.staff_id || Number(r.assigned_staff_id) === Number(f.staff_id))
      .filter((r) => !f.office_id || Number(r.cooperating_office_id) === Number(f.office_id))
      .filter((r) => !f.broker_id || Number(r.external_broker_id) === Number(f.broker_id))
      .filter((r) => inDateRange(r.created_at, f.date_from, f.date_to))
      .filter((r) => {
        if (!targetAreas.length) return true;
        if (r.all_kuwait) return true;
        const areas = parseJson(r.preferred_areas, []);
        return areas.some((a) => targetAreas.includes(a));
      })
      .filter((r) => {
        if (f.request_bucket === 'active') return ['active', 'negotiating'].includes(r.status);
        if (f.request_bucket === 'closed') return ['fulfilled', 'cancelled', 'closed'].includes(r.status);
        if (f.request_bucket === 'unmatched') return ['active', 'negotiating'].includes(r.status) && !activeMatchedReqIds.has(r.id);
        return true;
      })
      .map((r) => ({
        id: r.id,
        request_code: r.request_code || `#${r.id}`,
        operation_label: OP_MAP[r.operation_type] || r.operation_type,
        type_label: PROPERTY_TYPE_MAP[r.property_type]?.label || r.property_type,
        areas_label: r.all_kuwait ? 'جميع مناطق الكويت' : parseJson(r.preferred_areas, []).join('، '),
        budget_max: num(r.budget_max),
        min_area_sqm: num(r.min_area_sqm),
        status_label: requestStatusLabel(r.status),
        staff_name: staffMap.get(r.assigned_staff_id) || '—',
        matches_count: matches.filter((m) => m.is_active && m.status !== 'excluded' && m.request_id === r.id).length,
        created_at: String(r.created_at || '').slice(0, 10),
      }));

    columns = [
      { key: 'request_code', label: 'رقم الطلب', type: 'text' },
      { key: 'operation_label', label: 'العملية', type: 'text' },
      { key: 'type_label', label: 'النوع', type: 'text' },
      { key: 'areas_label', label: 'المناطق المطلوبة', type: 'text' },
      { key: 'min_area_sqm', label: 'الحد الأدنى للمساحة (م²)', type: 'number' },
      { key: 'budget_max', label: 'الحد الأقصى للميزانية (د.ك)', type: 'number' },
      { key: 'status_label', label: 'الحالة', type: 'text' },
      { key: 'staff_name', label: 'الموظف المسؤول', type: 'text' },
      { key: 'matches_count', label: 'عدد المطابقات', type: 'number' },
      { key: 'created_at', label: 'تاريخ الإدخال', type: 'date' },
    ];
    priceKey = 'budget_max';
    rows = sortRows(filtered, 'created_at');
  } else if (reportType === 'matching') {
    const reqMap = new Map(requests.map((r) => [r.id, r]));
    const propMap = new Map(properties.map((p) => [p.id, p]));
    const GRADE_LBL = { exact: 'تامة', near: 'قريبة', partial: 'جزئية' };
    const M_STATUS_LBL = { new: 'جديدة', seen: 'مراجعة', following: 'قيد المتابعة', offer_prepared: 'عرض مجهز', shared: 'صفقة مشتركة', excluded: 'مستبعدة' };
    const filtered = matches
      .filter((m) => m.is_active || m.status === 'excluded')
      .filter((m) => !f.grade || m.grade === f.grade)
      .filter((m) => !f.status || m.status === f.status)
      .filter((m) => inDateRange(m.first_matched_at || m.last_computed_at, f.date_from, f.date_to))
      .map((m) => {
        const cr = reqMap.get(m.request_id) || {};
        const p = propMap.get(m.property_id) || {};
        return {
          id: m.id,
          request_code: cr.request_code || `#${m.request_id}`,
          property_code: p.property_code || `#${m.property_id}`,
          area: p.area || '',
          asking_price: num(p.asking_price),
          score: num(m.score),
          grade_label: GRADE_LBL[m.grade] || m.grade,
          status_label: M_STATUS_LBL[m.status] || m.status,
          created_at: String(m.first_matched_at || m.last_computed_at || '').slice(0, 10),
        };
      });

    columns = [
      { key: 'request_code', label: 'رقم الطلب', type: 'text' },
      { key: 'property_code', label: 'رمز العقار', type: 'text' },
      { key: 'area', label: 'المنطقة', type: 'text' },
      { key: 'asking_price', label: 'السعر (د.ك)', type: 'number' },
      { key: 'score', label: 'نسبة المطابقة %', type: 'number' },
      { key: 'grade_label', label: 'الدرجة', type: 'text' },
      { key: 'status_label', label: 'الحالة', type: 'text' },
      { key: 'created_at', label: 'تاريخ المطابقة', type: 'date' },
    ];
    priceKey = 'asking_price';
    rows = sortRows(filtered, 'score');
  } else if (reportType === 'staff_performance') {
    const filtered = staff.map((s) => {
      const pCount = properties.filter((p) => !p.is_draft && !p.is_deleted && Number(p.assigned_staff_id) === Number(s.id) && inDateRange(p.created_at, f.date_from, f.date_to)).length;
      const rIds = requests.filter((r) => !r.is_draft && !r.is_deleted && Number(r.assigned_staff_id) === Number(s.id) && inDateRange(r.created_at, f.date_from, f.date_to)).map((r) => r.id);
      const followingCount = matches.filter((m) => m.is_active && ['following', 'offer_prepared'].includes(m.status) && rIds.includes(m.request_id)).length;
      const uMatch = users.find((u) => u.full_name === s.full_name);
      const sentCount = uMatch ? dispatchLogs.filter((l) => l.status === 'confirmed' && Number(l.sent_by) === Number(uMatch.id) && inDateRange(l.created_at, f.date_from, f.date_to)).length : 0;
      return {
        id: s.id,
        full_name: s.full_name,
        job_title: s.job_title || 'موظف',
        properties_count: pCount,
        requests_count: rIds.length,
        dispatches_count: sentCount,
        following_count: followingCount,
      };
    });
    columns = [
      { key: 'full_name', label: 'اسم الموظف', type: 'text' },
      { key: 'job_title', label: 'المسمى الوظيفي', type: 'text' },
      { key: 'properties_count', label: 'العقارات المدخلة', type: 'number' },
      { key: 'requests_count', label: 'الطلبات المدخلة', type: 'number' },
      { key: 'dispatches_count', label: 'العروض المرسلة', type: 'number' },
      { key: 'following_count', label: 'الفرص قيد المتابعة', type: 'number' },
    ];
    rows = sortRows(filtered, 'requests_count');
  } else if (reportType === 'offices_brokers') {
    const offRows = (isManager ? offices : []).map((o) => {
      const pIds = properties.filter((p) => !p.is_draft && !p.is_deleted && Number(p.cooperating_office_id) === Number(o.id)).map((p) => p.id);
      const rIds = requests.filter((r) => !r.is_draft && !r.is_deleted && Number(r.cooperating_office_id) === Number(o.id)).map((r) => r.id);
      const oppCount = matches.filter((m) => m.is_active && (pIds.includes(m.property_id) || rIds.includes(m.request_id))).length;
      return { id: `o_${o.id}`, kind: 'مكتب متعاون', name: o.office_name, properties_count: pIds.length, requests_count: rIds.length, opportunities_count: oppCount };
    });
    const brRows = (isManager ? brokers : []).map((b) => {
      const pIds = properties.filter((p) => !p.is_draft && !p.is_deleted && Number(p.external_broker_id) === Number(b.id)).map((p) => p.id);
      const rIds = requests.filter((r) => !r.is_draft && !r.is_deleted && Number(r.external_broker_id) === Number(b.id)).map((r) => r.id);
      const oppCount = matches.filter((m) => m.is_active && (pIds.includes(m.property_id) || rIds.includes(m.request_id))).length;
      return { id: `b_${b.id}`, kind: 'وسيط خارجي', name: b.full_name, properties_count: pIds.length, requests_count: rIds.length, opportunities_count: oppCount };
    });
    columns = [
      { key: 'kind', label: 'التصنيف', type: 'text' },
      { key: 'name', label: 'الاسم', type: 'text' },
      { key: 'properties_count', label: 'العقارات', type: 'number' },
      { key: 'requests_count', label: 'الطلبات', type: 'number' },
      { key: 'opportunities_count', label: 'الفرص النشطة', type: 'number' },
    ];
    rows = sortRows([...offRows, ...brRows], 'opportunities_count');
  } else if (reportType === 'dispatch') {
    const filtered = dispatchLogs
      .filter((l) => inDateRange(l.created_at, f.date_from, f.date_to))
      .filter((l) => !f.status || l.status === f.status)
      .map((l) => {
        const recips = parseJson(l.recipients_json, []);
        const grps = parseJson(l.groups_json, []);
        return {
          id: l.id,
          entity_label: l.entity_type === 'property' ? 'عقار' : 'طلب عميل',
          entity_code: l.entity_code || `#${l.entity_id}`,
          recipients_count: recips.length,
          recipients_names: recips.map((r) => r.name).join('، '),
          groups_label: grps.join('، ') || '—',
          sent_by_name: userMap.get(l.sent_by) || '—',
          status_label: l.status === 'confirmed' ? 'تم تأكيد الإرسال' : 'تم التجهيز فقط',
          created_at: String(l.created_at || '').slice(0, 16).replace('T', ' '),
        };
      });
    columns = [
      { key: 'entity_label', label: 'النوع', type: 'text' },
      { key: 'entity_code', label: 'الرمز', type: 'text' },
      { key: 'recipients_count', label: 'عدد المستلمين', type: 'number' },
      { key: 'recipients_names', label: 'المستلمون', type: 'text' },
      { key: 'groups_label', label: 'المجموعات', type: 'text' },
      { key: 'sent_by_name', label: 'الموظف', type: 'text' },
      { key: 'status_label', label: 'الحالة', type: 'text' },
      { key: 'created_at', label: 'تاريخ الإرسال', type: 'date' },
    ];
    rows = sortRows(filtered, 'created_at');
  }

  const stats = summarizeNumericStats(rows, priceKey, ppsKey);
  return { columns, rows, stats };
}
