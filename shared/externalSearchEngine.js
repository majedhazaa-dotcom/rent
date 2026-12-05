import { KUWAIT_LOCATIONS, PROPERTY_TYPES } from './constants.js';

const ALL_AREA_ENTRIES = Object.entries(KUWAIT_LOCATIONS).flatMap(([gov, areas]) =>
  areas.map((area) => ({ gov, area }))
);

function stripHtml(html = '') {
  return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function extractKuwaitListingFields(title = '', rawBody = '', rawPrice = null) {
  const cleanBody = stripHtml(rawBody);
  const fullText = `${title} ${cleanBody}`;

  const isBuyerRequest = /(?:^|\s)(?:مطلوب|طلب شراء|طلب إيجار|نبحث عن)(?:\s|$)/.test(fullText);
  const listing_kind = isBuyerRequest ? 'buyer_request' : 'offer';

  let operation_type = '';
  if (/(?:للإيجار|للايجار|إيجار|ايجار)/.test(fullText)) operation_type = 'rent';
  else if (/(?:للبيع|بيع|للشراء|شراء)/.test(fullText)) operation_type = isBuyerRequest ? 'buy' : 'sale';
  else if (/(?:للبدل|بدل)/.test(fullText)) operation_type = 'exchange';

  let property_type = '';
  if (/شاليه|شالية/.test(fullText)) property_type = 'chalet';
  else if (/عمارة|بناية/.test(fullText)) property_type = 'investment_building';
  else if (/مجمع/.test(fullText)) property_type = 'commercial_complex';
  else if (/شقة|شقه/.test(fullText)) property_type = 'ownership_apartment';
  else if (/محل/.test(fullText)) property_type = 'shop';
  else if (/مكتب/.test(fullText)) property_type = 'office';
  else if (/أرض|ارض|قسيمة/.test(fullText)) property_type = 'land';
  else if (/بيت|فيلا|فلة/.test(fullText)) property_type = 'villa';

  let governorate = '';
  let area = '';
  for (const entry of ALL_AREA_ENTRIES) {
    if (fullText.includes(entry.area)) {
      governorate = entry.gov;
      area = entry.area;
      break;
    }
  }
  if (!governorate) {
    for (const gov of Object.keys(KUWAIT_LOCATIONS)) {
      if (fullText.includes(gov)) { governorate = gov; break; }
    }
  }

  let area_sqm = null;
  const areaMatch = fullText.match(/(\d{2,5})\s*(?:متر|م2|م²|sqm)/i);
  if (areaMatch) {
    const n = Number(areaMatch[1]);
    if (Number.isFinite(n) && n >= 20 && n <= 100000) area_sqm = n;
  }

  let price = rawPrice !== null && rawPrice !== undefined && Number(rawPrice) > 0 ? Number(rawPrice) : null;
  if (!price) {
    const pMatch = fullText.match(/(\d[\d,]{3,8})\s*(?:د\.ك|دينار|kd|kwd)/i);
    if (pMatch) {
      const n = Number(pMatch[1].replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0) price = n;
    }
  }

  const missing_fields = [];
  if (!operation_type) missing_fields.push('نوع العملية');
  if (!property_type) missing_fields.push('نوع العقار');
  if (!area) missing_fields.push('المنطقة');
  if (!area_sqm) missing_fields.push('المساحة');
  if (!price) missing_fields.push('السعر');

  return {
    listing_kind,
    operation_type,
    property_type,
    governorate,
    area,
    area_sqm,
    price,
    specs_text: cleanBody.slice(0, 350),
    missing_fields,
  };
}

export async function checkExternalSite(siteUrl, signal) {
  let parsed;
  try {
    parsed = new URL(siteUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { status: 'error', site_type: 'invalid', note: 'الرابط يجب أن يبدأ بـ http أو https' };
    }
  } catch {
    return { status: 'error', site_type: 'invalid', note: 'صيغة الرابط غير صالحة' };
  }

  const cleanUrl = parsed.toString().replace(/\/+$/, '');
  const headers = { 'User-Agent': 'VillaBrokerageBot/1.0 (+public-read)', Accept: 'application/json, text/html' };

  if (cleanUrl.includes('/collections/')) {
    try {
      const r = await fetch(`${cleanUrl}/products.json?limit=5`, { headers, signal });
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.products)) {
          return {
            status: 'ready',
            site_type: 'shopify_json',
            note: `متاح — يدعم قراءة الإعلانات العامة بصيغة JSON (${j.products.length} عينة)`,
          };
        }
      }
    } catch {}
  }

  try {
    const r = await fetch(cleanUrl, { headers, signal });
    if (r.status === 403 || r.status === 429) {
      return { status: 'blocked', site_type: 'blocked', note: `الموقع يمنع الوصول الآلي (${r.status}) — لا يتم تجاوز الحماية` };
    }
    if (!r.ok) {
      return { status: 'error', site_type: 'error', note: `تعذر الوصول للموقع (HTTP ${r.status})` };
    }
    const html = await r.text();
    if (/cf-browser-verification|challenge-platform|g-recaptcha|hcaptcha/i.test(html)) {
      return { status: 'blocked', site_type: 'blocked', note: 'الموقع محمي ببوابة تحقق/كابتشا — لا يتم تجاوزها' };
    }
    if (html.includes('application/ld+json')) {
      return { status: 'ready', site_type: 'json_ld', note: 'متاح — يدعم استخراج البيانات المنظمة JSON-LD' };
    }
    return { status: 'limited', site_type: 'html', note: 'الموقع متاح لكنه لا يوفر بنية JSON قياسية للاستخراج الآلي المباشر' };
  } catch (err) {
    return { status: 'error', site_type: 'error', note: err?.name === 'AbortError' ? 'تم إيقاف الفحص' : `تعذر الاتصال بالموقع: ${err.message}` };
  }
}

export async function fetchSiteListings(site, signal) {
  const cleanUrl = String(site.url || '').replace(/\/+$/, '');
  const headers = { 'User-Agent': 'VillaBrokerageBot/1.0 (+public-read)', Accept: 'application/json, text/html' };

  if (site.site_type === 'blocked') {
    return { ok: false, reason: site.last_status_note || 'الموقع محمي أو مقيد الوصول', listings: [] };
  }

  if (site.site_type === 'shopify_json' || cleanUrl.includes('/collections/')) {
    try {
      const r = await fetch(`${cleanUrl}/products.json?limit=50`, { headers, signal });
      if (!r.ok) {
        return { ok: false, reason: r.status === 403 || r.status === 429 ? 'الموقع رفض الوصول الآلي' : `HTTP ${r.status}`, listings: [] };
      }
      const j = await r.json();
      const origin = new URL(cleanUrl).origin;
      const listings = (j.products || []).map((p) => {
        const rawPrice = Number(p.variants?.[0]?.price) || null;
        const fields = extractKuwaitListingFields(p.title, p.body_html || '', rawPrice);
        return {
          external_ad_id: String(p.id),
          external_url: `${origin}/products/${encodeURIComponent(p.handle)}`,
          title: String(p.title || '').trim(),
          advertiser_name: String(p.vendor || site.name || '').trim(),
          ad_date: String(p.published_at || p.created_at || '').slice(0, 10),
          ...fields,
        };
      });
      return { ok: true, reason: '', listings };
    } catch (err) {
      return { ok: false, reason: err?.name === 'AbortError' ? 'تم إيقاف البحث يدوياً' : err.message, listings: [] };
    }
  }

  if (site.site_type === 'json_ld') {
    try {
      const r = await fetch(cleanUrl, { headers, signal });
      if (!r.ok) return { ok: false, reason: `HTTP ${r.status}`, listings: [] };
      const html = await r.text();
      const matches = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
      const listings = [];
      for (const m of matches) {
        try {
          const parsed = JSON.parse(m[1]);
          const items = Array.isArray(parsed) ? parsed : (parsed.itemListElement || [parsed]);
          for (const it of items) {
            const node = it.item || it;
            if (!node?.name || !node?.url) continue;
            const fields = extractKuwaitListingFields(node.name, node.description || '', node.offers?.price || null);
            listings.push({
              external_ad_id: String(node.sku || node.identifier || ''),
              external_url: String(node.url),
              title: String(node.name),
              advertiser_name: site.name,
              ad_date: String(node.datePosted || '').slice(0, 10),
              ...fields,
            });
          }
        } catch {}
      }
      return { ok: true, reason: listings.length ? '' : 'لم يتم العثور على إعلانات مهيكلة في الصفحة', listings };
    } catch (err) {
      return { ok: false, reason: err?.name === 'AbortError' ? 'تم إيقاف البحث يدوياً' : err.message, listings: [] };
    }
  }

  return { ok: false, reason: site.last_status_note || 'الموقع لا يوفر مصدر بيانات منظم مسموح بالاستخراج', listings: [] };
}

/**
 * Compares an external listing against a target (client_request, property, or custom criteria)
 * using the approved 70/20/10 weights without assuming missing fields.
 */
export function scoreExternalListing(listing, target, weights = { area: 70, price: 20, specs: 10, tolerancePct: 5 }) {
  const reasons = [];
  const differences = [];

  const targetAreas = Array.isArray(target.areas) ? target.areas : (target.area ? [target.area] : []);
  const allKuwait = Boolean(target.all_kuwait);

  if (target.operation_type) {
    const reqOp = target.operation_type === 'buy' ? 'sale' : target.operation_type;
    if (listing.operation_type && listing.operation_type !== reqOp && listing.operation_type !== target.operation_type) {
      return null;
    }
  }
  if (target.property_type && listing.property_type && listing.property_type !== target.property_type) {
    return null;
  }

  // Area (70% mandatory when areas are specified)
  let areaScore = 0;
  if (allKuwait || targetAreas.length === 0) {
    areaScore = weights.area;
    if (listing.area) reasons.push(`المنطقة: ${listing.area}`);
    else differences.push('المنطقة غير مذكورة في الإعلان الأصلي');
  } else if (listing.area && targetAreas.includes(listing.area)) {
    areaScore = weights.area;
    reasons.push(`المنطقة مطابقة (${listing.area})`);
  } else if (!listing.area) {
    differences.push('المنطقة غير محددة في الإعلان الأصلي');
    return null;
  } else {
    return null; // Outside requested areas -> excluded
  }

  // Price (20% with 5% tolerance)
  let priceScore = 0;
  const minP = target.price_min ? Number(target.price_min) : null;
  const maxP = target.price_max ? Number(target.price_max) : null;
  if (!minP && !maxP) {
    priceScore = weights.price;
    reasons.push('السعر غير مقيد');
  } else if (!listing.price) {
    differences.push('السعر غير مذكور في الإعلان الأصلي');
  } else if (maxP && listing.price > maxP) {
    const overPct = ((listing.price - maxP) / maxP) * 100;
    if (overPct <= weights.tolerancePct) {
      priceScore = weights.price / 2;
      differences.push(`السعر ${listing.price.toLocaleString('en-US')} د.ك ضمن سماحية ${weights.tolerancePct}%`);
    } else {
      differences.push(`السعر ${listing.price.toLocaleString('en-US')} د.ك يتجاوز الميزانية`);
    }
  } else if (minP && listing.price < minP) {
    priceScore = weights.price / 2;
    differences.push(`السعر أقل من الحد الأدنى`);
  } else {
    priceScore = weights.price;
    reasons.push(`السعر ${listing.price.toLocaleString('en-US')} د.ك ضمن النطاق`);
  }

  // Area/specs (10%) — never assume missing data
  let specScore = 0;
  const minA = target.area_min ? Number(target.area_min) : null;
  const maxA = target.area_max ? Number(target.area_max) : null;
  if (!minA && !maxA) {
    specScore = weights.specs;
  } else if (!listing.area_sqm) {
    differences.push('المساحة غير مذكورة في الإعلان الأصلي');
  } else if ((minA && listing.area_sqm < minA) || (maxA && listing.area_sqm > maxA)) {
    differences.push(`المساحة ${listing.area_sqm} م² خارج النطاق المطلوب`);
  } else {
    specScore = weights.specs;
    reasons.push(`المساحة ${listing.area_sqm} م² مطابقة`);
  }

  const score = Math.round(areaScore + priceScore + specScore);
  return { score, reasons, differences };
}

export function getApprovedPropertyTypeCodes() {
  return PROPERTY_TYPES.map((t) => ({ value: t.value, label: t.label }));
}
