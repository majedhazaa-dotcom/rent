import { KUWAIT_LOCATIONS, SITE_NATURES } from './constants.js';
import { toWesternDigits, isValidPhone } from './validationRules.js';

const LAND_ORIENTATIONS = ['غربية', 'جنوبية', 'شمالية', 'شرقية'];

function normalizeArabicText(str = '') {
  return toWesternDigits(str)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

const PROPERTY_TYPE_KEYWORDS = [
  { value: 'commercial_building', keywords: ['برج تجاري', 'عماره تجاريه', 'عمارة تجارية', 'مبنى تجاري'] },
  { value: 'commercial_complex', keywords: ['مجمع تجاري', 'مجمع'] },
  { value: 'investment_building', keywords: ['عماره استثماريه', 'عمارة استثمارية', 'عماره', 'عمارة'] },
  { value: 'chalet', keywords: ['شاليهات', 'شاليه', 'شالية'] },
  { value: 'villa', keywords: ['بيت حكومي', 'بيت حكومه', 'بيت في', 'بيت سكن', 'بيت', 'قسيمه', 'قسيمة', 'فيلا', 'فله', 'فيللا'] },
  { value: 'land', keywords: ['ارض فضاء', 'أرض', 'ارض'] },
  { value: 'ownership_apartment', keywords: ['شقه تمليك', 'شقة تمليك', 'شقه', 'شقة'] },
  { value: 'industrial', keywords: ['قسيمه صناعيه', 'قسيمة صناعية', 'صناعيه', 'صناعية', 'شبره', 'شبرة', 'مخزن'] },
  { value: 'commercial_property', keywords: ['عقار تجاري'] },
  { value: 'shop', keywords: ['محل تجاري', 'محل'] },
];

const SITE_ALIASES = [
  { target: 'بطن وظهر', keywords: ['بطن وظهر', 'بطن و ظهر'] },
  { target: 'زاوية شارعين', keywords: ['زاويه شارعين', 'زاوية شارعين', 'زاويه', 'زاوية'] },
  { target: 'شارع وسكة جانبية', keywords: ['شارع وسكه جانبيه', 'سكه جانبيه', 'سكة جانبية'] },
  { target: 'شارع وسكة خلفية', keywords: ['شارع وسكه خلفيه', 'سكه خلفيه', 'سكة خلفية'] },
  { target: 'زاوية محول', keywords: ['زاويه محول', 'زاوية محول'] },
  { target: 'شارع وساحة', keywords: ['شارع وساحه', 'شارع وساحة', 'ساحه', 'ساحة'] },
  { target: 'ثلاث واجهات', keywords: ['ثلاث واجهات', '3 واجهات'] },
  { target: 'ثلاث شوارع', keywords: ['ثلاث شوارع', '3 شوارع', 'راس 3 شوارع', 'رأس 3 شوارع', 'راس'] },
  { target: 'شارع واحد', keywords: ['شارع واحد'] },
];

export function parseWhatsappOfferText(rawText = '') {
  const original = String(rawText || '').trim();
  if (!original) {
    return { parsed: {}, filledFields: [] };
  }

  const western = toWesternDigits(original);
  const norm = normalizeArabicText(western);
  const parsed = {};
  const filledFields = [];

  const mark = (key, val) => {
    if (val !== undefined && val !== null && val !== '') {
      parsed[key] = val;
      if (!filledFields.includes(key)) filledFields.push(key);
    }
  };

  // 1. Operation Type
  if (/مطلوب|للشراء|نشتري|ابحث عن|يبحث عن/.test(norm)) {
    mark('operation_type', 'buy');
  } else if (/للايجار|للإيجار|ايجار|إيجار|للاجار/.test(norm)) {
    mark('operation_type', 'rent');
  } else if (/للبدل|بدل/.test(norm)) {
    mark('operation_type', 'exchange');
  } else if (/للبيع|بيع/.test(norm)) {
    mark('operation_type', 'sale');
  }

  // 2. Property Type
  for (const item of PROPERTY_TYPE_KEYWORDS) {
    if (item.keywords.some((kw) => norm.includes(normalizeArabicText(kw)))) {
      mark('property_type', item.value);
      break;
    }
  }

  // 3. Governorate & Area
  let matchedArea = '';
  let matchedGov = '';
  for (const [gov, areas] of Object.entries(KUWAIT_LOCATIONS)) {
    for (const areaName of areas) {
      const normArea = normalizeArabicText(areaName);
      if (norm.includes(normArea)) {
        if (normArea.length > normalizeArabicText(matchedArea).length) {
          matchedArea = areaName;
          matchedGov = gov;
        }
      }
    }
  }
  if (!matchedArea) {
    for (const gov of Object.keys(KUWAIT_LOCATIONS)) {
      if (norm.includes(normalizeArabicText(gov))) {
        matchedGov = gov;
        break;
      }
    }
  }
  if (matchedGov) mark('governorate', matchedGov);
  if (matchedArea) mark('area', matchedArea);

  // 4. Block (ق2 / قطعة 2)
  const blockMatch = western.match(/(?:قطعة|قطعه|ق)\s*[:\-]?\s*(\d{1,3})\b/);
  if (blockMatch) {
    mark('block', blockMatch[1]);
  }

  // 5. Plot Number (قسيمة 149 / منزل 14)
  const plotMatch = western.match(/(?:قسيمة|قسيمه|منزل)\s*[:\-]?\s*(\d{1,5})\b/);
  if (plotMatch) {
    mark('plot_number', plotMatch[1]);
  }

  // 6. PACI Number (8 digits near آلي / paci)
  const paciMatch = western.match(/(?:الرقم\s*الآلي|الرقم\s*الالي|آلي|الي|paci)\s*[:\-]?\s*(\d{8})\b/i);
  if (paciMatch) {
    mark('paci_number', paciMatch[1]);
  }

  // 7. Area Sqm (400م / 400 م2 / مساحة 400)
  const areaSqmMatch = western.match(/(?:مساحة|مساحه)?\s*(\d{2,5}(?:\.\d+)?)\s*(?:م2|م²|متر|م\b)/) ||
    western.match(/(?:مساحة|مساحه)\s*[:\-]?\s*(\d{2,5})/);
  if (areaSqmMatch) {
    mark('area_sqm', String(Math.round(Number(areaSqmMatch[1]))));
  }

  // 8. Site Nature
  for (const alias of SITE_ALIASES) {
    if (alias.keywords.some((kw) => norm.includes(normalizeArabicText(kw)))) {
      if (SITE_NATURES.includes(alias.target)) {
        mark('site_nature', alias.target);
      }
      break;
    }
  }

  // 8b. Chalet Row (صف أول / صف ثاني)
  if (/صف\s*اول|صف\s*أول|الصف\s*الاول|الصف\s*الأول/.test(norm)) {
    mark('chalet_row', 'صف أول');
  } else if (/صف\s*ثاني|الصف\s*الثاني/.test(norm)) {
    mark('chalet_row', 'صف ثاني');
  }

  // 9. Property Directions (multi-select: شرق، غرب، شمال، جنوب) & Land Orientation
  const dirKeywords = [
    { dir: 'شرق', re: /شرقية|شرقيه|\bشرق\b/ },
    { dir: 'غرب', re: /غربية|غربيه|\bغرب\b/ },
    { dir: 'شمال', re: /شمالية|شماليه|\bشمال\b/ },
    { dir: 'جنوب', re: /جنوبية|جنوبيه|\bجنوب\b/ },
  ];
  const matchedDirs = dirKeywords.filter((d) => d.re.test(norm)).map((d) => d.dir);
  if (matchedDirs.length > 0) {
    mark('property_directions', [matchedDirs[0]]);
  }
  for (const dir of LAND_ORIENTATIONS) {
    if (norm.includes(normalizeArabicText(dir))) {
      mark('land_shape', dir);
      break;
    }
  }

  // 10. Price (650 ألف / 1.2 مليون / مراجعة 650000)
  const priceMatch = western.match(/(?:مراجعة|مراجعه|حد|السعر|بسعر|سوم|واصل|مطلوب)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(ألف|الف|مليون)?/) ||
    western.match(/(\d+(?:[.,]\d+)?)\s*(ألف|الف|مليون)/);
  if (priceMatch) {
    let num = Number(String(priceMatch[1]).replace(',', '.'));
    const unit = priceMatch[2] || '';
    if (unit === 'ألف' || unit === 'الف') num *= 1000;
    else if (unit === 'مليون') num *= 1000000;
    else if (num > 0 && num < 2000 && /سوم|مراجعة|مراجعه|حد/.test(priceMatch[0])) {
      // e.g. "سوم 650" in Kuwaiti real estate means 650,000
      num *= 1000;
    }
    if (num > 0) {
      const wholePrice = String(Math.round(num));
      if (/سوم|واصل/.test(priceMatch[0])) {
        mark('sale_method', 'on_offer');
        mark('current_offer_price', wholePrice);
        mark('asking_price', wholePrice);
      } else {
        mark('sale_method', 'fixed_price');
        mark('asking_price', wholePrice);
      }
    }
  }

  // 11. Phone (strictly 8 English digits matching Kuwaiti prefixes, no +965 or Arabic digits)
  const strippedPrefixed = original.replace(/(?:\+|00)\s*965[\s\-]?[0-9٠-٩]{8}/g, ' ');
  const all8Digits = strippedPrefixed.match(/\b[0-9]{8}\b/g) || [];
  const candidatePhone = all8Digits.find((d) => d !== parsed.paci_number && isValidPhone(d));
  if (candidatePhone) {
    mark('phone', candidatePhone);
  }

  // 12. Extra specs (floors, basement, description)
  const floorsMatch = western.match(/(\d+)\s*(?:أدوار|ادوار|دور)/);
  if (floorsMatch) {
    mark('floors_count', floorsMatch[1]);
  }
  if (/سرداب/.test(norm)) {
    mark('has_basement', true);
  }

  mark('public_description', original);

  return { parsed, filledFields };
}
