import React, { useState, useEffect, useMemo } from 'react';
import {
  Save, FileText, Eye, Plus, Trash2, AlertTriangle, Lock, Unlock,
  Upload, CheckCircle2, Building2, Calculator, ShieldAlert, MapPin,
  ExternalLink, MessageCircle, ArrowRight, Home, Landmark, Store,
  Factory, Building, Layers, X, Image as ImageIcon
} from 'lucide-react';
import {
  OPERATION_TYPES,
  PROPERTY_TYPES,
  PROPERTY_TYPE_MAP,
  KUWAIT_LOCATIONS,
  GOVERNORATES,
  FOLLOW_UP_STATUSES,
} from '../../shared/constants.js';
import { apiFetch } from '../api/client';
import { A4PreviewModal } from './A4PreviewModal';
import { BrochureGeneratorModal } from './BrochureGeneratorModal';
import {
  sanitizePhoneInput,
  sanitizeWholeAmountInput,
  validatePropertyFields,
  isValidPhone,
  normalizePhone,
} from '../../shared/validationRules.js';
import { parseWhatsappOfferText } from '../../shared/whatsappParser.js';
import { AREA_COORDINATES } from '../../shared/kuwaitCoordinates.js';

interface PropertyFormViewProps {
  propertyId?: number | null;
  user: any;
  companySettings: Record<string, string>;
  onSaved: () => void;
  onCancel: () => void;
}

const INCOME_TYPES = ['investment_building', 'commercial_building', 'commercial_complex'];

const LOCATION_OPTIONS = [
  'شارع واحد',
  'زاوية شارعين',
  'شارع وسكة جانبية',
  'شارع وسكة خلفية',
  'زاوية محول',
  'شارع وساحة',
  'ثلاث واجهات',
  'ثلاث شوارع',
  'بطن وظهر',
];

const LAND_ORIENTATION_OPTIONS = ['غربية', 'جنوبية', 'شمالية', 'شرقية'];

const PROPERTY_ICONS: Record<string, React.ReactNode> = {
  land: <MapPin className="w-6 h-6" />,
  gov_house: <Home className="w-6 h-6" />,
  villa: <Building2 className="w-6 h-6" />,
  investment_building: <Building className="w-6 h-6" />,
  commercial_building: <Landmark className="w-6 h-6" />,
  commercial_complex: <Layers className="w-6 h-6" />,
  ownership_apartment: <Building2 className="w-6 h-6" />,
  industrial_plot: <Factory className="w-6 h-6" />,
  commercial_property: <Store className="w-6 h-6" />,
  shop: <Store className="w-6 h-6" />,
};

const UNIT_CATEGORY_OPTIONS: Record<string, { value: string; label: string }[]> = {
  investment_building: [
    { value: 'apartment_model', label: 'نموذج شقة (قابل للتكرار)' },
    { value: 'shop', label: 'محل تجاري' },
    { value: 'office', label: 'مكتب' },
    { value: 'basement', label: 'سرداب' },
  ],
  commercial_complex: [
    { value: 'showroom', label: 'معرض تجاري' },
    { value: 'shop', label: 'محل تجاري' },
    { value: 'office', label: 'مكتب' },
    { value: 'basement', label: 'سرداب' },
  ],
  commercial_building: [
    { value: 'floor', label: 'دور كامل' },
    { value: 'office', label: 'مكتب' },
    { value: 'shop', label: 'محل تجاري' },
    { value: 'basement', label: 'سرداب' },
  ],
};

export const PropertyFormView: React.FC<PropertyFormViewProps> = ({
  propertyId,
  user,
  companySettings,
  onSaved,
  onCancel,
}) => {
  const isAdmin = user?.role === 'admin';
  const [loading, setLoading] = useState(Boolean(propertyId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  const [clients, setClients] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [duplicates, setDuplicates] = useState<any[]>([]);
  const [phoneMatches, setPhoneMatches] = useState<any[]>([]);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [inspectDupProperty, setInspectDupProperty] = useState<any | null>(null);
  const [coopStatusMsg, setCoopStatusMsg] = useState('');

  // 1-3 Core
  const [operationType, setOperationType] = useState('sale');
  const [propertyType, setPropertyType] = useState('land');
  const [propertyCode, setPropertyCode] = useState('');
  const [isDraft, setIsDraft] = useState(false);

  // 4. Location & Address + Google Maps + Kuwait Finder + PACI Number
  const [governorate, setGovernorate] = useState('حولي');
  const [area, setArea] = useState('السالمية');
  const [block, setBlock] = useState('');
  const [street, setStreet] = useState('');
  const [avenue, setAvenue] = useState('');
  const [plotNumber, setPlotNumber] = useState('');
  const [paciNumber, setPaciNumber] = useState('');
  const [mapUrl, setMapUrl] = useState('');
  const [kuwaitFinderUrl, setKuwaitFinderUrl] = useState('');

  // 5. Land Data
  const [areaSqm, setAreaSqm] = useState('');
  const [frontage, setFrontage] = useState('');
  const [landDepth, setLandDepth] = useState('');
  const [setback, setSetback] = useState('');
  const [landShape, setLandShape] = useState('');

  // 6. Site Location
  const [siteNature, setSiteNature] = useState('شارع واحد');
  const [siteNatureDetails, setSiteNatureDetails] = useState('');

  // 7. General & Technical Specs + Income Units
  const [generalSpecs, setGeneralSpecs] = useState<Record<string, any>>({
    floors: '',
    has_basement: false,
  });
  const [technicalSpecs, setTechnicalSpecs] = useState<Record<string, any>>({});
  const [incomeUnits, setIncomeUnits] = useState<any[]>([]);

  // 8. Price & Offers
  const [saleMethod, setSaleMethod] = useState<'fixed_price' | 'on_offer'>('on_offer');
  const [askingPrice, setAskingPrice] = useState('');
  const [currentOfferPrice, setCurrentOfferPrice] = useState('');
  const [offersTimeline, setOffersTimeline] = useState<any[]>([]);
  const [showOfferModal, setShowOfferModal] = useState(false);
  const [newOfferAmount, setNewOfferAmount] = useState('');
  const [newOfferBidder, setNewOfferBidder] = useState('');
  const [newOfferPhone, setNewOfferPhone] = useState('');
  const [newOfferNotes, setNewOfferNotes] = useState('');

  // 9. Source & Cooperating Office
  const [sourceType, setSourceType] = useState<'direct_owner' | 'cooperating_office'>('direct_owner');
  const [ownerClientId, setOwnerClientId] = useState('');
  const [ownerNameOverride, setOwnerNameOverride] = useState('');
  const [ownerPhoneOverride, setOwnerPhoneOverride] = useState('');
  const [hideOwnerFromStaff, setHideOwnerFromStaff] = useState(false);
  const [cooperatingOfficeId, setCooperatingOfficeId] = useState('');
  const [coopBrokerName, setCoopBrokerName] = useState('');
  const [coopBrokerPhone, setCoopBrokerPhone] = useState('');
  const [brokerTier, setBrokerTier] = useState('مباشر مع المالك');
  const [brokerRating, setBrokerRating] = useState('متعاون');
  const [commissionSplitPreset, setCommissionSplitPreset] = useState('50% لنا / 50% للوسيط');
  const [ourSplitPct, setOurSplitPct] = useState('50');
  const [brokerSplitPct, setBrokerSplitPct] = useState('50');
  const [officeCommissionAgreement, setOfficeCommissionAgreement] = useState('');
  const [ownerDetailsHidden, setOwnerDetailsHidden] = useState(false);

  // WhatsApp Smart Paste & Over-Circulated Alert
  const [waPasteText, setWaPasteText] = useState('');
  const [autoFilledFields, setAutoFilledFields] = useState<string[]>([]);
  const [overCirculated, setOverCirculated] = useState<any | null>(null);
  const [showBrochure, setShowBrochure] = useState(false);
  const [priceDropMatches, setPriceDropMatches] = useState<any[]>([]);

  // 10. Notes (Internal + Public sanitized description)
  const [notes, setNotes] = useState('');
  const [publicDescription, setPublicDescription] = useState('');

  // 11. Media (Photos & Floorplan) & Docs
  const [media, setMedia] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [pendingFloorplans, setPendingFloorplans] = useState<File[]>([]);

  // 12. Entry & Follow-up
  const [createdByName, setCreatedByName] = useState(user?.full_name || '');
  const [createdAt, setCreatedAt] = useState('');
  const [followupStatus, setFollowupStatus] = useState('available');

  useEffect(() => {
    Promise.all([apiFetch('/api/clients'), apiFetch('/api/offices')]).then(([c, o]) => {
      setClients(c);
      setOffices(o);
    });
  }, []);

  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    apiFetch(`/api/properties/${propertyId}`)
      .then((p) => {
        setOperationType(p.operation_type);
        setPropertyType(p.property_type);
        setPropertyCode(p.property_code || '');
        setIsDraft(Boolean(p.is_draft));
        setGovernorate(p.governorate || 'حولي');
        setArea(p.area || '');
        setBlock(p.block || '');
        setStreet(p.street || '');
        setAvenue(p.avenue || '');
        setPlotNumber(p.plot_number || '');
        setPaciNumber(p.paci_number || '');
        setMapUrl(p.map_url || '');
        setKuwaitFinderUrl(p.kuwait_finder_url || '');
        setAreaSqm(p.area_sqm ?? '');
        setFrontage(p.frontage || '');
        setLandDepth(p.land_depth || '');
        setSetback(p.setback || '');
        setLandShape(p.land_shape && LAND_ORIENTATION_OPTIONS.includes(p.land_shape) ? p.land_shape : '');
        setSiteNature(p.site_nature || 'شارع واحد');
        setSiteNatureDetails(p.site_nature_details || '');
        setGeneralSpecs(p.general_specs || {});
        setTechnicalSpecs(p.technical_specs || {});
        setIncomeUnits(p.income_units || []);
        setSaleMethod(p.sale_method || 'fixed_price');
        setAskingPrice(p.asking_price ?? '');
        setCurrentOfferPrice(p.current_offer_price ?? '');
        setOffersTimeline(p.offers || []);
        setSourceType(p.source_type || 'direct_owner');
        setOwnerClientId(p.owner_client_id ? String(p.owner_client_id) : '');
        setOwnerNameOverride(p.owner_name_override || '');
        setOwnerPhoneOverride(p.owner_phone_override || '');
        setHideOwnerFromStaff(Boolean(p.hide_owner_from_staff));
        setOwnerDetailsHidden(Boolean(p.owner_details_hidden));
        setCooperatingOfficeId(p.cooperating_office_id ? String(p.cooperating_office_id) : '');
        setCoopBrokerName(p.cooperating_office_name || '');
        try {
          const parsedPhones = typeof p.cooperating_phones === 'string' ? JSON.parse(p.cooperating_phones || '[]') : (p.cooperating_phones || []);
          setCoopBrokerPhone(parsedPhones[0] || '');
        } catch {
          setCoopBrokerPhone('');
        }
        setOfficeCommissionAgreement(p.office_commission_agreement || '');
        setNotes(p.notes || '');
        setPublicDescription(p.public_description || '');
        setMedia(p.media || []);
        setDocuments(p.documents || []);
        setCreatedByName(p.created_by_name || '');
        setCreatedAt(p.created_at || '');
        setFollowupStatus(p.followup_status || 'available');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [propertyId]);

  useEffect(() => {
    const activePhone = sourceType === 'cooperating_office' ? coopBrokerPhone : ownerPhoneOverride;
    const hasLocation = Boolean(area && plotNumber.trim());
    const hasPaci = /^\d{8}$/.test(paciNumber.trim());
    const hasPhone = /^\d{8}$/.test(activePhone.trim());

    if (!hasLocation && !hasPaci && !hasPhone) {
      setDuplicates([]);
      setPhoneMatches([]);
      return;
    }

    const timer = setTimeout(() => {
      const qs = new URLSearchParams({
        ...(governorate ? { governorate } : {}),
        ...(area ? { area } : {}),
        ...(block.trim() ? { block: block.trim() } : {}),
        ...(plotNumber.trim() ? { plot_number: plotNumber.trim() } : {}),
        ...(hasPaci ? { paci_number: paciNumber.trim() } : {}),
        ...(hasPhone ? { phone: activePhone.trim() } : {}),
        ...(propertyType ? { property_type: propertyType } : {}),
        ...(propertyId ? { exclude_id: String(propertyId) } : {}),
      });
      apiFetch(`/api/properties/check-duplicate?${qs.toString()}`)
        .then((res) => {
          setDuplicates(res.duplicates || []);
          setPhoneMatches(res.phone_matches || []);
          setOverCirculated(res.over_circulated || null);
          setCoopStatusMsg('');
        })
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [governorate, area, block, plotNumber, paciNumber, ownerPhoneOverride, coopBrokerPhone, sourceType, propertyType, propertyId]);

  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [showValidation, setShowValidation] = useState(false);
  const [phoneRecognizedName, setPhoneRecognizedName] = useState('');

  // Auto-recognize client / cooperating office by phone number
  useEffect(() => {
    const activePhone = sourceType === 'cooperating_office' ? coopBrokerPhone : ownerPhoneOverride;
    if (ownerDetailsHidden || !isValidPhone(activePhone)) {
      setPhoneRecognizedName('');
      return;
    }
    const clean = normalizePhone(activePhone);
    let cancelled = false;
    const timer = setTimeout(() => {
      apiFetch(`/api/clients/lookup-by-phone?phone=${encodeURIComponent(clean)}`)
        .then((res) => {
          if (cancelled || !res.found) {
            if (!cancelled) setPhoneRecognizedName('');
            return;
          }
          if (sourceType === 'cooperating_office') {
            if (res.office) {
              setCoopBrokerName(res.office.office_name);
              setCooperatingOfficeId(String(res.office.id));
              if (res.office.broker_tier) setBrokerTier(res.office.broker_tier);
              if (res.office.credibility_rating) setBrokerRating(res.office.credibility_rating);
              setPhoneRecognizedName(
                `تم التعرف تلقائياً على الوسيط: ${res.office.office_name} (${res.office.credibility_rating || 'متعاون'}) • سبق التعامل في ${res.office.properties_count || 0} عقار`
              );
            } else if (res.client) {
              setCoopBrokerName(res.client.full_name);
              setPhoneRecognizedName(`تم التعرف تلقائياً على العميل: ${res.client.full_name}`);
            }
          } else if (res.client) {
            setOwnerNameOverride(res.client.full_name);
            setOwnerClientId(String(res.client.id));
            setPhoneRecognizedName(`تم التعرف تلقائياً على المالك: ${res.client.full_name}`);
          }
        })
        .catch(() => {});
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [sourceType, coopBrokerPhone, ownerPhoneOverride, ownerDetailsHidden]);

  const markTouched = (field: string) => {
    setTouchedFields((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const validationResult = useMemo(() => {
    return validatePropertyFields(
      {
        operation_type: operationType,
        property_type: propertyType,
        governorate,
        area,
        block,
        plot_number: plotNumber,
        site_nature: siteNature,
        area_sqm: areaSqm,
        asking_price: askingPrice,
        current_offer_price: currentOfferPrice,
        paci_number: paciNumber,
        source_type: sourceType,
        owner_client_id: ownerClientId,
        owner_name_override: ownerNameOverride,
        owner_phone_override: ownerPhoneOverride,
        cooperating_office_id: cooperatingOfficeId,
        coop_broker_name: coopBrokerName,
        coop_broker_phone: coopBrokerPhone,
        commission_split_preset: commissionSplitPreset,
        our_split_pct: ourSplitPct,
        broker_split_pct: brokerSplitPct,
      },
      { isDraft: false, skipOwnerValidation: ownerDetailsHidden }
    );
  }, [
    operationType, propertyType, governorate, area, block, plotNumber, siteNature,
    areaSqm, askingPrice, currentOfferPrice, paciNumber, sourceType,
    ownerClientId, ownerNameOverride, ownerPhoneOverride, ownerDetailsHidden,
    cooperatingOfficeId, coopBrokerName, coopBrokerPhone, commissionSplitPreset, ourSplitPct, brokerSplitPct,
  ]);

  const isPropertyFormValid = validationResult.errors.length === 0;
  const hasBlockingDuplicate = duplicates.length > 0 && (!isAdmin || !confirmDuplicate);
  const getFieldError = (field: string) =>
    (showValidation || touchedFields[field]) ? validationResult.fieldErrors[field] : '';

  const isIncomeBuilding = INCOME_TYPES.includes(propertyType);
  const incomeMetrics = useMemo(() => {
    const monthly = incomeUnits.reduce(
      (sum, u) => sum + (Number(u.unit_count) || 0) * (Number(u.monthly_rent) || 0),
      0
    );
    const annual = monthly * 12;
    const price = Number(askingPrice) || 0;
    const roi = price > 0 ? Number(((annual / price) * 100).toFixed(2)) : 0;
    return { monthly, annual, roi };
  }, [incomeUnits, askingPrice]);

  const pricePerSqm = useMemo(() => {
    if (!askingPrice || !areaSqm || Number(areaSqm) <= 0) return '';
    return Math.round(Number(askingPrice) / Number(areaSqm)).toLocaleString('en-US');
  }, [askingPrice, areaSqm]);

  const handleParseWhatsapp = (textToParse: string) => {
    const { parsed, filledFields } = parseWhatsappOfferText(textToParse);
    if (parsed.operation_type) setOperationType(parsed.operation_type);
    if (parsed.property_type) setPropertyType(parsed.property_type);
    if (parsed.governorate) setGovernorate(parsed.governorate);
    if (parsed.area) setArea(parsed.area);
    if (parsed.block) setBlock(parsed.block);
    if (parsed.plot_number) setPlotNumber(parsed.plot_number);
    if (parsed.paci_number) setPaciNumber(parsed.paci_number);
    if (parsed.area_sqm) setAreaSqm(parsed.area_sqm);
    if (parsed.site_nature) setSiteNature(parsed.site_nature);
    if (parsed.land_shape) setLandShape(parsed.land_shape);
    if (parsed.sale_method) setSaleMethod(parsed.sale_method);
    if (parsed.asking_price) setAskingPrice(parsed.asking_price);
    if (parsed.current_offer_price) setCurrentOfferPrice(parsed.current_offer_price);
    if (parsed.phone) {
      if (sourceType === 'cooperating_office') setCoopBrokerPhone(parsed.phone);
      else setOwnerPhoneOverride(parsed.phone);
    }
    if (parsed.floors_count || parsed.has_basement !== undefined) {
      setGeneralSpecs((prev) => ({
        ...prev,
        ...(parsed.floors_count ? { floors: parsed.floors_count } : {}),
        ...(parsed.has_basement !== undefined ? { has_basement: parsed.has_basement } : {}),
      }));
    }
    if (parsed.public_description) setPublicDescription(parsed.public_description);
    setAutoFilledFields(filledFields);
  };

  const areasForGov = KUWAIT_LOCATIONS[governorate] || [];
  const typeInfo = PROPERTY_TYPE_MAP[propertyType];
  const opBadgeMap: Record<string, string> = {
    sale: 'للبيع',
    buy: 'للشراء',
    rent: 'للإيجار',
    exchange: 'للبدل',
  };
  const opTitleBadge = opBadgeMap[operationType] || 'للبيع';

  const handleGovernorateChange = (gov: string) => {
    setGovernorate(gov);
    const list = KUWAIT_LOCATIONS[gov] || [];
    setArea(list[0] || '');
  };

  const resetFormForNext = () => {
    setBlock('');
    setStreet('');
    setAvenue('');
    setPlotNumber('');
    setPaciNumber('');
    setMapUrl('');
    setKuwaitFinderUrl('');
    setAreaSqm('');
    setFrontage('');
    setLandDepth('');
    setSetback('');
    setSiteNatureDetails('');
    setAskingPrice('');
    setCurrentOfferPrice('');
    setOffersTimeline([]);
    setNotes('');
    setPublicDescription('');
    setPendingFiles([]);
    setPendingFloorplans([]);
    setConfirmDuplicate(false);
  };

  const handleSave = async (saveAsDraft: boolean, addAnother = false) => {
    setError('');
    setSuccessMsg('');
    setShowValidation(true);

    if (validationResult.errors.length > 0) {
      setError(validationResult.errors[0]);
      return;
    }

    if (duplicates.length > 0 && (!isAdmin || !confirmDuplicate)) {
      setError(
        isAdmin
          ? 'تنبيه: هذا العقار مسجل مسبقاً في النظام. يرجى تفعيل خيار تجاوز المدير أو مراجعة السجل القائم.'
          : 'تنبيه: هذا العقار مسجل مسبقاً في النظام ولا يمكن حفظه مكرراً. يمكنك طلب تعاون داخلي مع الموظف المسؤول.'
      );
      return;
    }

    setSaving(true);
    try {
      const dimensionsStr = frontage && landDepth ? `${frontage} × ${landDepth} م` : '';
      const payload = {
        is_draft: saveAsDraft,
        operation_type: operationType,
        property_type: propertyType,
        property_code: isAdmin ? propertyCode : undefined,
        governorate,
        area,
        block,
        street,
        avenue,
        plot_number: plotNumber,
        paci_number: paciNumber,
        map_url: mapUrl,
        kuwait_finder_url: kuwaitFinderUrl,
        area_sqm: areaSqm ? Number(areaSqm) : null,
        dimensions: dimensionsStr,
        frontage,
        land_depth: landDepth,
        setback,
        land_shape: landShape,
        site_nature: siteNature,
        site_nature_details: siteNatureDetails,
        general_specs: generalSpecs,
        technical_specs: technicalSpecs,
        income_units: isIncomeBuilding ? incomeUnits : [],
        sale_method: saleMethod,
        asking_price: askingPrice ? Number(askingPrice) : null,
        current_offer_price: currentOfferPrice ? Number(currentOfferPrice) : null,
        source_type: sourceType,
        owner_client_id: ownerClientId ? Number(ownerClientId) : null,
        owner_name_override: ownerNameOverride,
        owner_phone_override: ownerPhoneOverride,
        hide_owner_from_staff: hideOwnerFromStaff,
        cooperating_office_id: sourceType === 'cooperating_office' && cooperatingOfficeId ? Number(cooperatingOfficeId) : null,
        coop_broker_name: sourceType === 'cooperating_office' ? coopBrokerName : '',
        coop_broker_phone: sourceType === 'cooperating_office' ? coopBrokerPhone : '',
        broker_tier: sourceType === 'cooperating_office' ? brokerTier : '',
        broker_rating: sourceType === 'cooperating_office' ? brokerRating : '',
        commission_split_preset: sourceType === 'cooperating_office' ? commissionSplitPreset : '',
        office_commission_agreement: officeCommissionAgreement,
        notes,
        public_description: publicDescription,
        followup_status: followupStatus,
        confirm_duplicate: confirmDuplicate,
      };

      const res = propertyId
        ? await apiFetch(`/api/properties/${propertyId}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiFetch('/api/properties', { method: 'POST', body: JSON.stringify(payload) });

      const targetId = propertyId || res.id;

      if (pendingFiles.length > 0 && targetId) {
        const fd = new FormData();
        fd.append('media_category', 'photo');
        pendingFiles.forEach((f) => fd.append('files', f));
        await apiFetch(`/api/properties/${targetId}/media`, { method: 'POST', body: fd });
        setPendingFiles([]);
      }
      if (pendingFloorplans.length > 0 && targetId) {
        const fd2 = new FormData();
        fd2.append('media_category', 'floorplan');
        pendingFloorplans.forEach((f) => fd2.append('files', f));
        await apiFetch(`/api/properties/${targetId}/media`, { method: 'POST', body: fd2 });
        setPendingFloorplans([]);
      }

      setSuccessMsg(res.message);
      if (Array.isArray(res.price_drop_matches) && res.price_drop_matches.length > 0) {
        setPriceDropMatches(res.price_drop_matches);
      } else if (addAnother) {
        resetFormForNext();
      } else {
        setTimeout(() => onSaved(), 700);
      }
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ العقار');
    } finally {
      setSaving(false);
    }
  };

  const handleAddOffer = async () => {
    if (!newOfferAmount) return;
    if (propertyId) {
      await apiFetch(`/api/properties/${propertyId}/offers`, {
        method: 'POST',
        body: JSON.stringify({
          offer_amount: Number(newOfferAmount),
          bidder_name: newOfferBidder,
          bidder_phone: newOfferPhone,
          notes: newOfferNotes,
        }),
      });
    }
    setCurrentOfferPrice(newOfferAmount);
    setOffersTimeline([
      {
        id: Date.now(),
        offer_amount: Number(newOfferAmount),
        offer_date: new Date().toISOString().slice(0, 10),
        bidder_name: newOfferBidder || 'عميل',
        bidder_phone: newOfferPhone || '-',
        notes: newOfferNotes || '-',
      },
      ...offersTimeline,
    ]);
    setNewOfferAmount('');
    setNewOfferBidder('');
    setNewOfferPhone('');
    setNewOfferNotes('');
    setShowOfferModal(false);
  };

  const resolveLocationHref = (val: string) => {
    const clean = String(val || '').trim();
    if (!clean) return '';
    if (/^https?:\/\//i.test(clean)) return clean;
    if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(clean)) {
      return `https://www.google.com/maps?q=${encodeURIComponent(clean.replace(/\s+/g, ''))}`;
    }
    return `https://${clean}`;
  };

  const handleShareLocationWa = () => {
    const gMap = mapUrl ? resolveLocationHref(mapUrl) : `https://maps.google.com/?q=${encodeURIComponent(`${governorate} ${area} قطعة ${block}`)}`;
    const kfAuto = paciNumber && /^\d{8}$/.test(paciNumber.trim()) ? `https://gis.paci.gov.kw/Search/${paciNumber.trim()}` : '';
    const kfMap = kuwaitFinderUrl ? `\nكويت فايندر: ${resolveLocationHref(kuwaitFinderUrl)}` : kfAuto ? `\nكويت فايندر: ${kfAuto}` : '';
    const paciLine = paciNumber ? `\nالرقم الآلي: ${paciNumber}` : '';
    const text = `موقع العقار (${typeInfo?.label}): ${governorate} - ${area}${block ? ` قطعة ${block}` : ''}${paciLine}\nقوقل ماب: ${gMap}${kfMap}`;
    navigator.clipboard.writeText(text);
    setSuccessMsg('تم نسخ بيانات وروابط الموقع لمشاركتها عبر الواتساب');
    setTimeout(() => setSuccessMsg(''), 2500);
  };

  const addIncomeUnit = (category: string) => {
    const defaultLabel = UNIT_CATEGORY_OPTIONS[propertyType]?.find((o) => o.value === category)?.label || 'وحدة';
    setIncomeUnits([
      ...incomeUnits,
      { unit_category: category, model_name: `${defaultLabel} ${incomeUnits.length + 1}`, unit_count: 1, monthly_rent: 0 },
    ]);
  };

  const previewPropertyObj = {
    property_code: isDraft ? null : propertyCode || `${typeInfo?.code}-معاينة`,
    operation_type: operationType,
    property_type: propertyType,
    governorate,
    area,
    block,
    street,
    avenue,
    plot_number: plotNumber,
    area_sqm: areaSqm,
    dimensions: frontage && landDepth ? `${frontage} × ${landDepth} م` : '',
    frontage,
    setback,
    site_nature: siteNature,
    general_specs: propertyType === 'land' ? {} : generalSpecs,
    technical_specs: technicalSpecs,
    income_units: incomeUnits,
    monthly_income: incomeMetrics.monthly,
    annual_income: incomeMetrics.annual,
    roi_percent: incomeMetrics.roi,
    asking_price: askingPrice,
    current_offer_price: currentOfferPrice,
    source_type: sourceType,
    owner_client_name: clients.find((c) => String(c.id) === ownerClientId)?.full_name || ownerNameOverride,
    owner_client_phone: clients.find((c) => String(c.id) === ownerClientId)?.phone || ownerPhoneOverride,
    cooperating_office_name: offices.find((o) => String(o.id) === cooperatingOfficeId)?.office_name,
    hide_owner_from_staff: hideOwnerFromStaff,
    owner_details_hidden: ownerDetailsHidden,
    notes,
    public_description: publicDescription,
    media,
    created_by_name: createdByName,
    followup_status: followupStatus,
  };

  if (loading) {
    return <div className="p-12 text-center text-emerald-700 font-semibold">جاري تحميل بيانات العقار...</div>;
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4 pb-10">
      {/* Dark Green Header Bar matching Mockup */}
      <div className="bg-gradient-to-l from-emerald-950 via-emerald-900 to-emerald-800 text-white rounded-2xl px-5 py-3.5 shadow-md flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="bg-emerald-800/80 hover:bg-emerald-700 border border-emerald-600/50 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          عودة للقائمة
        </button>

        <div className="flex flex-col items-center">
          <div className="text-lg font-extrabold tracking-tight">
            {propertyId ? `تعديل عقار (${propertyCode || 'مسودة'})` : `إضافة عقار جديد`}{' '}
            <span className="text-lime-300">({opTitleBadge})</span>
          </div>
          <div className="flex gap-1.5 mt-1.5">
            {OPERATION_TYPES.map((op) => (
              <button
                key={op.value}
                type="button"
                onClick={() => setOperationType(op.value)}
                className={`px-3 py-0.5 rounded-full text-[11px] font-bold transition cursor-pointer ${
                  operationType === op.value
                    ? 'bg-lime-400 text-emerald-950'
                    : 'bg-emerald-800/70 text-emerald-100 hover:bg-emerald-700'
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>
        </div>

        {/* Property Code Pill */}
        <div className="flex items-center gap-2 bg-emerald-950/70 border border-emerald-700 px-3 py-1.5 rounded-xl">
          <span className="text-[11px] text-emerald-200">الرمز:</span>
          {isAdmin ? (
            <input
              type="text"
              value={propertyCode}
              onChange={(e) => setPropertyCode(e.target.value)}
              placeholder={`${typeInfo?.code}-تلقائي`}
              className="w-24 bg-emerald-900 text-white text-xs font-bold px-2 py-0.5 rounded border border-emerald-600 outline-none"
            />
          ) : (
            <span className="text-xs font-extrabold text-lime-300 flex items-center gap-1">
              <Lock className="w-3 h-3" />
              {propertyCode || `${typeInfo?.code}-تلقائي`}
            </span>
          )}
        </div>
      </div>

      {duplicates.length > 0 && (
        <div className="bg-gradient-to-l from-rose-50 to-amber-50 border-2 border-rose-400 rounded-2xl p-4 shadow-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-rose-900 font-extrabold text-sm">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>تنبيه: هذا العقار مسجل مسبقاً في النظام ({duplicates.length})</span>
            </div>
            <span className="text-[11px] font-bold bg-rose-600 text-white px-2.5 py-0.5 rounded-full">
              منع تضارب العقارات
            </span>
          </div>

          <div className="space-y-2">
            {duplicates.map((d) => {
              const dType = PROPERTY_TYPE_MAP[d.property_type]?.label || d.property_type;
              const dStatus = FOLLOW_UP_STATUSES.find((s) => s.value === d.followup_status)?.label || d.followup_status;
              const dSource = d.source_type === 'cooperating_office' ? 'غير مباشر (مكتب/وسيط)' : 'مباشر من المالك';
              return (
                <div key={d.id} className="bg-white border border-rose-200 rounded-xl p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-xs text-slate-900">
                      {d.property_code || 'مسودة'} — {dType} في {d.area} (قطعة {d.block || '-'} • قسيمة {d.plot_number || '-'})
                      {d.paci_number ? ` • الآلي: ${d.paci_number}` : ''}
                    </div>
                    <span className="bg-amber-100 text-amber-900 text-[11px] font-extrabold px-2 py-0.5 rounded-full">
                      الحالة: {dStatus}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                    <span>الموظف المسؤول: <strong className="text-slate-900">{d.created_by_name || 'غير محدد'}</strong></span>
                    <span>تاريخ الإضافة: <strong dir="ltr">{d.created_at ? d.created_at.slice(0, 10) : '-'}</strong></span>
                    <span>نوع الإدخال: <strong>{dSource}</strong></span>
                  </div>
                  {d.match_reasons?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {d.match_reasons.map((r: string) => (
                        <span key={r} className="bg-rose-50 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-md text-[10px] font-bold">
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const detail = await apiFetch(`/api/properties/${d.id}`);
                        setInspectDupProperty(detail);
                      }}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      عرض تفاصيل العقار المسجل
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiFetch(`/api/properties/${d.id}/request-cooperation`, {
                          method: 'POST',
                          body: JSON.stringify({
                            message: `طلب تعاون داخلي على العقار ${d.property_code || `#${d.id}`} (${d.area} - قسيمة ${d.plot_number || '-'})`,
                          }),
                        });
                        setCoopStatusMsg(res.message);
                      }}
                      className="bg-[#8D91AC] hover:bg-[#767a96] text-white px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      طلب تعاون داخلي / إشعار الموظف المسؤول
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {coopStatusMsg && (
            <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 px-3 py-2 rounded-xl text-xs font-bold">
              {coopStatusMsg}
            </div>
          )}

          {isAdmin ? (
            <label className="inline-flex items-center gap-2 bg-white border border-amber-300 px-3 py-2 rounded-xl text-xs font-extrabold text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmDuplicate}
                onChange={(e) => setConfirmDuplicate(e.target.checked)}
                className="rounded text-amber-700"
              />
              تجاوز تحذير التكرار وحفظ العقار (استثناء المدير)
            </label>
          ) : (
            <div className="text-[11px] font-bold text-rose-800">
              تم تعطيل الحفظ لمنع تكرار العقار. تواصل مع الموظف المسؤول أو اطلب تعاوناً داخلياً، أو راجع المدير للاعتماد.
            </div>
          )}
        </div>
      )}

      {phoneMatches.length > 0 && duplicates.length === 0 && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-2xl text-xs space-y-1.5">
          <div className="font-extrabold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>تنبيه مساعد: رقم الهاتف المدخل مرتبط بعقارات نشطة مسجلة مسبقاً ({phoneMatches.length}):</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {phoneMatches.map((pm) => (
              <span key={pm.id} className="bg-white border border-amber-200 px-2.5 py-1 rounded-lg text-[11px] font-bold">
                {pm.property_code} — {PROPERTY_TYPE_MAP[pm.property_type]?.label} ({pm.area}) • المسؤول: {pm.created_by_name}
              </span>
            ))}
          </div>
        </div>
      )}

      {overCirculated && (
        <div className="bg-amber-50 border-2 border-amber-400 text-amber-950 rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="font-extrabold text-sm flex items-center gap-2 text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>
              تنبيه سوقي: عقار متداول بكثرة (معروض لدى {overCirculated.brokers_count} وسطاء خارجيين)
            </span>
          </div>
          {overCirculated.has_price_conflict && (
            <div className="text-xs font-bold text-rose-800">
              تفاوت الأسعار المسجلة: من {Number(overCirculated.min_price).toLocaleString('en-US')} د.ك إلى {Number(overCirculated.max_price).toLocaleString('en-US')} د.ك
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {(overCirculated.brokers || []).map((b: any, i: number) => (
              <span key={i} className="bg-white border border-amber-200 px-2.5 py-1 rounded-lg text-[11px] font-bold">
                {b.name} {b.asking_price ? `• ${Number(b.asking_price).toLocaleString('en-US')} د.ك` : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* WhatsApp Smart Paste Box */}
      <div className="bg-gradient-to-l from-emerald-50 to-[#FBF9F5] border border-emerald-300 rounded-2xl p-4 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-xs text-emerald-950 flex items-center gap-1.5">
            <MessageCircle className="w-4 h-4 text-emerald-700" />
            لصق ذكي من الواتساب (استخراج وتعبئة الحقول تلقائياً)
          </div>
          {autoFilledFields.length > 0 && (
            <span className="bg-amber-100 border border-amber-300 text-amber-950 px-2.5 py-0.5 rounded-full text-[11px] font-bold">
              تم تعبئة {autoFilledFields.length} حقل تلقائياً — يرجى المراجعة وإكمال رقم القسيمة
            </span>
          )}
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <textarea
            rows={2}
            placeholder="الصق نص رسالة الواتساب هنا (مثال: للبيع بيت في قرطبة ق2 مساحة 400م بطن وظهر 3 أدوار مراجعة 650 ألف...)"
            value={waPasteText}
            onChange={(e) => setWaPasteText(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              if (pasted) {
                setTimeout(() => handleParseWhatsapp(pasted), 50);
              }
            }}
            className="flex-1 px-3 py-2 rounded-xl border border-emerald-200 bg-white text-xs"
          />
          <button
            type="button"
            onClick={() => handleParseWhatsapp(waPasteText)}
            className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer shrink-0"
          >
            تحليل وتعبئة الحقول تلقائياً
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-300 text-red-800 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-100 border border-emerald-400 text-emerald-950 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* 1. نوع العقار (Icon Card Grid matching Mockup) */}
      <div className="bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold flex items-center gap-2">
          <span className="w-5 h-5 rounded-full bg-white text-emerald-900 flex items-center justify-center text-[11px]">1</span>
          نوع العقار
        </div>
        <div className="p-3 grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
          {PROPERTY_TYPES.map((pt) => {
            const active = propertyType === pt.value;
            return (
              <button
                key={pt.value}
                type="button"
                onClick={() => setPropertyType(pt.value)}
                className={`relative p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 text-center transition cursor-pointer ${
                  active
                    ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-500/30 text-emerald-950'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-emerald-400'
                }`}
              >
                {active && (
                  <span className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </span>
                )}
                <div className={active ? 'text-emerald-700' : 'text-slate-500'}>
                  {PROPERTY_ICONS[pt.value] || <Building2 className="w-6 h-6" />}
                </div>
                <span className="text-[11px] font-bold leading-tight">{pt.label}</span>
                <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 rounded">
                  {pt.code}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. بيانات الموقع والعنوان + Google Maps + Kuwait Finder */}
      <div className="bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold flex items-center gap-2">
          <MapPin className="w-4 h-4 text-lime-300" />
          بيانات الموقع والعنوان
        </div>
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Right: Address Fields + PACI Automated Number */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">المحافظة <span className="text-rose-600">*</span></label>
              <select
                value={governorate}
                onChange={(e) => { markTouched('governorate'); handleGovernorateChange(e.target.value); }}
                className={`w-full px-3 py-2 rounded-xl border text-xs font-bold bg-white ${
                  getFieldError('governorate') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                }`}
              >
                {GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              {getFieldError('governorate') && (
                <p className="text-[11px] font-bold text-rose-600 mt-1">{getFieldError('governorate')}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">المنطقة <span className="text-rose-600">*</span></label>
              <select
                value={area}
                onChange={(e) => { markTouched('area'); setArea(e.target.value); }}
                className={`w-full px-3 py-2 rounded-xl border text-xs font-bold bg-white ${
                  getFieldError('area') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                }`}
              >
                {areasForGov.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              {getFieldError('area') && (
                <p className="text-[11px] font-bold text-rose-600 mt-1">{getFieldError('area')}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">القطعة <span className="text-rose-600">*</span></label>
              <input
                type="text"
                value={block}
                onChange={(e) => { markTouched('block'); setBlock(e.target.value); }}
                onBlur={() => markTouched('block')}
                placeholder="مثال: 3"
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  getFieldError('block') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                }`}
              />
              {getFieldError('block') && (
                <p className="text-[11px] font-bold text-rose-600 mt-1">{getFieldError('block')}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">الشارع</label>
              <input
                type="text"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="اسم أو رقم الشارع"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">الجادة</label>
              <input
                type="text"
                value={avenue}
                onChange={(e) => setAvenue(e.target.value)}
                placeholder="اختياري"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-rose-700 mb-1">
                رقم القسيمة / المنزل / العمارة <span className="text-rose-600">*</span>
              </label>
              <input
                required
                type="text"
                value={plotNumber}
                onChange={(e) => { markTouched('plot_number'); setPlotNumber(e.target.value); }}
                onBlur={() => markTouched('plot_number')}
                placeholder="مثال: 149 (إلزامي)"
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  !plotNumber.trim()
                    ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-300'
                    : 'border-slate-200'
                }`}
              />
              {(!plotNumber.trim() || getFieldError('plot_number')) && (
                <p className="text-[11px] font-bold text-rose-600 mt-1">
                  {getFieldError('plot_number') || 'رقم القسيمة إلزامي ولا يمكن حفظ العقار بدونه'}
                </p>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-emerald-900 mb-1">الرقم الآلي (8 أرقام)</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{8}"
                maxLength={8}
                title="الرقم الآلي يجب أن يتكون من 8 أرقام فقط"
                value={paciNumber}
                onChange={(e) => setPaciNumber(sanitizePhoneInput(e.target.value))}
                placeholder="أدخل الرقم الآلي المكون من 8 أرقام"
                className="w-full px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50/30 text-xs font-bold"
              />
            </div>

            {duplicates.length > 0 && (
              <div className="sm:col-span-2 bg-rose-50 border border-rose-300 rounded-xl p-2.5 text-xs text-rose-900 font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>تطابق مؤكد مع عقار مسجل مسبقاً ({duplicates[0].property_code || `#${duplicates[0].id}`}) — راجع بطاقة التنبيه أعلى الصفحة.</span>
              </div>
            )}
          </div>

          {/* Left: Google Maps + Kuwait Finder Links & Actions */}
          <div className="lg:col-span-5 bg-emerald-50/50 border border-emerald-100 rounded-xl p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-emerald-900">رابط قوقل ماب أو الإحداثيات (اختياري)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={mapUrl}
                  onChange={(e) => setMapUrl(e.target.value)}
                  placeholder="https://maps.google.com/... أو 29.286, 47.876"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] bg-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const coords = AREA_COORDINATES[area];
                    if (coords) setMapUrl(`${coords[0]}, ${coords[1]}`);
                  }}
                  className="w-full bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  تعبئة إحداثيات مركز ({area}) تلقائياً
                </button>
                <a
                  href={`https://www.google.com/maps/search/${encodeURIComponent(`${governorate} ${area} قطعة ${block}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full bg-emerald-100 hover:bg-emerald-200 text-emerald-900 py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  تحديد على قوقل ماب
                </a>
                {mapUrl && (
                  <a
                    href={resolveLocationHref(mapUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    فتح قوقل ماب
                  </a>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-emerald-900">رابط كويت فايندر أو الإحداثيات (اختياري)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={kuwaitFinderUrl}
                  onChange={(e) => setKuwaitFinderUrl(e.target.value)}
                  placeholder="رابط كويت فايندر أو 29.286075, 47.876778"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] bg-white"
                />
                <a
                  href={
                    paciNumber && /^\d{8}$/.test(paciNumber.trim())
                      ? `https://gis.paci.gov.kw/Search/${paciNumber.trim()}`
                      : 'https://gis.paci.gov.kw/'
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="w-full bg-emerald-100 hover:bg-emerald-200 text-emerald-900 py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  {paciNumber && /^\d{8}$/.test(paciNumber.trim())
                    ? `الانتقال إلى الرقم الآلي (${paciNumber}) في كويت فايندر`
                    : 'تحديد على كويت فايندر (PACI)'}
                </a>
                {kuwaitFinderUrl && (
                  <a
                    href={resolveLocationHref(kuwaitFinderUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    فتح الموقع / الإحداثيات
                  </a>
                )}
              </div>
            </div>

            <div className="h-24 rounded-xl bg-gradient-to-br from-emerald-100 to-teal-50 border border-emerald-200 flex items-center justify-between px-4">
              <div className="flex items-center gap-2.5">
                <MapPin className="w-7 h-7 text-red-600 shrink-0" />
                <div>
                  <div className="text-xs font-extrabold text-emerald-950">{governorate} - {area}</div>
                  <div className="text-[11px] text-emerald-700">
                    {block ? `قطعة ${block}` : ''} {plotNumber ? `• قسيمة ${plotNumber}` : ''} {paciNumber ? `• آلي: ${paciNumber}` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleShareLocationWa}
                className="bg-emerald-700 hover:bg-emerald-800 text-white py-2 px-3 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                مشاركة عبر الواتساب
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Row: الموقع (Right) + بيانات الأرض (Left) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`bg-white border rounded-2xl overflow-hidden shadow-sm ${
          getFieldError('site_nature') ? 'border-rose-500 ring-1 ring-rose-300' : 'border-emerald-200'
        }`}>
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold flex items-center justify-between">
            <span>الموقع <span className="text-rose-300">*</span></span>
          </div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {LOCATION_OPTIONS.map((sn) => {
                const active = siteNature === sn;
                return (
                  <button
                    key={sn}
                    type="button"
                    onClick={() => { markTouched('site_nature'); setSiteNature(sn); }}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-between cursor-pointer transition ${
                      active
                        ? 'bg-emerald-100 border-emerald-600 text-emerald-950'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-300'
                    }`}
                  >
                    <span>{sn}</span>
                    <span className={`w-3.5 h-3.5 rounded-full border shrink-0 flex items-center justify-center ${active ? 'border-emerald-700 bg-emerald-700' : 'border-slate-300 bg-white'}`}>
                      {active && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </button>
                );
              })}
            </div>
            {getFieldError('site_nature') && (
              <p className="text-[11px] font-bold text-rose-600">{getFieldError('site_nature')}</p>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">تفاصيل الموقع</label>
              <input
                type="text"
                value={siteNatureDetails}
                onChange={(e) => setSiteNatureDetails(e.target.value)}
                placeholder="أضف وصفاً تفصيلياً للموقع عند الحاجة..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
              />
            </div>
          </div>
        </div>

        <div className="bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">بيانات الأرض</div>
          <div className="p-4 grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">مساحة الأرض (م²) *</label>
              <input
                type="number"
                value={areaSqm}
                onChange={(e) => setAreaSqm(e.target.value)}
                placeholder="600"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">طول الواجهة (م)</label>
              <input
                type="text"
                value={frontage}
                onChange={(e) => setFrontage(e.target.value)}
                placeholder="20"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">العمق (م)</label>
              <input
                type="text"
                value={landDepth}
                onChange={(e) => setLandDepth(e.target.value)}
                placeholder="30"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">الارتداد (م)</label>
              <input
                type="text"
                value={setback}
                onChange={(e) => setSetback(e.target.value)}
                placeholder="5"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                واجهة الأرض <span className="text-[11px] font-normal text-slate-400">(اختياري)</span>
              </label>
              <div className="grid grid-cols-4 gap-2">
                {LAND_ORIENTATION_OPTIONS.map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setLandShape(landShape === dir ? '' : dir)}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold cursor-pointer transition ${
                      landShape === dir
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row: سجل السومات (مستقل) + بيانات السعر */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold flex items-center justify-between">
            <span>سجل السومات</span>
            <button
              type="button"
              onClick={() => setShowOfferModal(true)}
              className="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة سومة جديدة
            </button>
          </div>
          <div className="p-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="p-2">م</th>
                    <th className="p-2">مبلغ السومة</th>
                    <th className="p-2">اسم صاحب السومة</th>
                    <th className="p-2">رقم الهاتف</th>
                    <th className="p-2">الملاحظات</th>
                  </tr>
                </thead>
                <tbody>
                  {offersTimeline.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-4 text-center text-slate-400">لا توجد سومات مسجلة بعد</td>
                    </tr>
                  ) : (
                    offersTimeline.map((o, idx) => (
                      <tr key={o.id || idx} className="border-t border-slate-100">
                        <td className="p-2 font-bold">{idx + 1}</td>
                        <td className="p-2 font-extrabold text-emerald-900">{Number(o.offer_amount).toLocaleString('en-US')} د.ك</td>
                        <td className="p-2">{o.bidder_name || '-'}</td>
                        <td className="p-2" dir="ltr">{o.bidder_phone || '-'}</td>
                        <td className="p-2 text-slate-500">{o.notes || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Left: بيانات السعر */}
        <div className="lg:col-span-5 bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">بيانات السعر</div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3 items-center">
              <label className="text-xs font-bold text-slate-700">طريقة البيع *</label>
              <select
                value={saleMethod}
                onChange={(e) => setSaleMethod(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
              >
                <option value="on_offer">على السوم</option>
                <option value="fixed_price">حد السعر</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <label className="text-xs font-bold text-slate-700">السوم الحالي (د.ك بدون أفلاس)</label>
              <input
                type="text"
                inputMode="numeric"
                value={currentOfferPrice}
                onChange={(e) => setCurrentOfferPrice(sanitizeWholeAmountInput(e.target.value))}
                placeholder="أدخل المبلغ"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-amber-800"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <label className="text-xs font-bold text-slate-700">السعر المطلوب للبيع (د.ك بدون أفلاس)</label>
              <input
                type="text"
                inputMode="numeric"
                value={askingPrice}
                onChange={(e) => setAskingPrice(sanitizeWholeAmountInput(e.target.value))}
                placeholder="أدخل المبلغ"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-emerald-900"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <label className="text-xs font-bold text-slate-700">سعر المتر المربع</label>
              <div className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-extrabold text-emerald-900">
                {pricePerSqm ? `${pricePerSqm} د.ك` : '— د.ك'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* القسم المستقل الثاني: وصف القسيمة */}
      <div className="bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">
          {propertyType === 'land' ? 'وصف القسيمة / البيانات التنظيمية' : `وصف القسيمة (${typeInfo?.label})`}
        </div>
        <div className="p-4 space-y-3">
          {propertyType === 'land' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <TechInput label="الاستخدام التنظيمي" value={technicalSpecs.land_use} onChange={(v) => setTechnicalSpecs({ ...technicalSpecs, land_use: v })} placeholder="سكن خاص" />
              <TechInput label="فحص التربة" value={technicalSpecs.soil_test} onChange={(v) => setTechnicalSpecs({ ...technicalSpecs, soil_test: v })} placeholder="منجز" />
              <TechInput label="حالة الأرض" value={technicalSpecs.build_status} onChange={(v) => setTechnicalSpecs({ ...technicalSpecs, build_status: v })} placeholder="أرض فضاء" />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <TechInput
                label="عدد الأدوار"
                value={generalSpecs.floors}
                onChange={(v) => setGeneralSpecs({ ...generalSpecs, floors: v })}
                placeholder="مثال: 3 أدوار"
              />
              <TechInput
                label="عمر البناء"
                value={technicalSpecs.building_age}
                onChange={(v) => setTechnicalSpecs({ ...technicalSpecs, building_age: v })}
                placeholder="مثال: 5 سنوات"
              />
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">يوجد سرداب</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGeneralSpecs({ ...generalSpecs, has_basement: true })}
                    className={`py-1.5 px-3 rounded-lg border text-xs font-bold cursor-pointer transition ${
                      generalSpecs.has_basement === true
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    نعم
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeneralSpecs({ ...generalSpecs, has_basement: false })}
                    className={`py-1.5 px-3 rounded-lg border text-xs font-bold cursor-pointer transition ${
                      !generalSpecs.has_basement
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    لا
                  </button>
                </div>
              </div>
            </div>
          )}

          {isIncomeBuilding && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-950 flex items-center gap-1">
                  <Calculator className="w-4 h-4 text-emerald-700" />
                  الوحدات وحساب الدخل والعائد تلقائياً
                </span>
                <div className="flex flex-wrap gap-1">
                  {(UNIT_CATEGORY_OPTIONS[propertyType] || []).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => addIncomeUnit(opt.value)}
                      className="bg-emerald-700 text-white text-[10px] font-bold px-2 py-1 rounded-lg cursor-pointer"
                    >
                      + {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {incomeUnits.map((u, idx) => (
                <div key={idx} className="grid grid-cols-4 gap-2 items-center bg-white p-2 rounded-lg border border-emerald-100 text-xs">
                  <input value={u.model_name} onChange={(e) => setIncomeUnits(incomeUnits.map((x, i) => i === idx ? { ...x, model_name: e.target.value } : x))} className="px-2 py-1 border rounded" placeholder="النموذج" />
                  <input type="number" value={u.unit_count} onChange={(e) => setIncomeUnits(incomeUnits.map((x, i) => i === idx ? { ...x, unit_count: e.target.value } : x))} className="px-2 py-1 border rounded" placeholder="العدد" />
                  <input type="number" value={u.monthly_rent} onChange={(e) => setIncomeUnits(incomeUnits.map((x, i) => i === idx ? { ...x, monthly_rent: e.target.value } : x))} className="px-2 py-1 border rounded" placeholder="الإيجار" />
                  <button type="button" onClick={() => setIncomeUnits(incomeUnits.filter((_, i) => i !== idx))} className="text-red-500 justify-self-end cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-3 gap-2 bg-emerald-800 text-white p-2 rounded-lg text-center text-[11px]">
                <div>الشهري: <b>{incomeMetrics.monthly.toLocaleString('en-US')} د.ك</b></div>
                <div>السنوي: <b>{incomeMetrics.annual.toLocaleString('en-US')} د.ك</b></div>
                <div>العائد: <b>{incomeMetrics.roi}%</b></div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom 3 Cards: وصف العقار + الصور والمخطط + مصدر العرض وبيانات الإدخال */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 10. وصف العقار */}
        <div className="bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">وصف العقار</div>
          <div className="p-3 space-y-2.5">
            <div>
              <label className="block text-[11px] font-bold text-emerald-900 mb-1">وصف عام منقّح للنشر (واتساب و A4)</label>
              <textarea
                rows={2}
                value={publicDescription}
                onChange={(e) => setPublicDescription(e.target.value)}
                placeholder="وصف تسويقي للنشر بدون أي بيانات سرية أو رقم قسيمة..."
                className="w-full px-3 py-1.5 rounded-xl border border-emerald-200 text-xs bg-emerald-50/30 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">وصف شامل للعقار وتفاصيله ومميزاته</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="اكتب وصفاً شاملاً للعقار وتفاصيله ومميزاته..."
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50 outline-none"
              />
            </div>
          </div>
        </div>

        {/* 11. إرفاق صور العقار وصورة المخطط (الكروكي) */}
        <div className="bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">صور العقار والمخطط (الكروكي)</div>
          <div className="p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="border-2 border-dashed border-emerald-300 rounded-xl p-2.5 text-center cursor-pointer hover:bg-emerald-50">
                <Upload className="w-5 h-5 text-emerald-700 mx-auto mb-1" />
                <span className="text-[11px] font-bold text-emerald-900 block">صور العقار</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,video/*"
                  onChange={(e) => setPendingFiles([...pendingFiles, ...Array.from(e.target.files || [])])}
                  className="hidden"
                />
              </label>
              <label className="border-2 border-dashed border-amber-400 rounded-xl p-2.5 text-center cursor-pointer hover:bg-amber-50">
                <Upload className="w-5 h-5 text-amber-700 mx-auto mb-1" />
                <span className="text-[11px] font-bold text-amber-900 block">صورة المخطط (الكروكي)</span>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={(e) => setPendingFloorplans([...pendingFloorplans, ...Array.from(e.target.files || [])])}
                  className="hidden"
                />
              </label>
            </div>
            {(pendingFiles.length > 0 || pendingFloorplans.length > 0) && (
              <div className="text-[11px] text-emerald-800 font-bold text-center">
                جاهز للرفع: {pendingFiles.length} صور عقار • {pendingFloorplans.length} مخطط
              </div>
            )}
            {media.length > 0 && (
              <div className="grid grid-cols-3 gap-1.5">
                {media.map((m) => (
                  <div key={m.id} className="relative">
                    <img src={m.file_path} alt="" className="h-14 w-full object-cover rounded-lg border" />
                    {m.media_category === 'floorplan' && (
                      <span className="absolute bottom-0.5 right-0.5 bg-amber-600 text-white text-[9px] px-1 rounded">مخطط</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 9 & 12. مصدر العرض وبيانات الإدخال */}
        <div className="bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-emerald-900 text-white px-4 py-2 text-xs font-extrabold">مصدر العرض وبيانات الإدخال</div>
          <div className="p-3 space-y-2.5 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSourceType('direct_owner')}
                className={`flex-1 py-2 rounded-lg border font-bold cursor-pointer ${
                  sourceType === 'direct_owner' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                مباشر
              </button>
              <button
                type="button"
                onClick={() => setSourceType('cooperating_office')}
                className={`flex-1 py-2 rounded-lg border font-bold cursor-pointer ${
                  sourceType === 'cooperating_office' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                غير مباشر
              </button>
            </div>

            {ownerDetailsHidden ? (
              <div className="bg-amber-50 border border-amber-200 p-2 rounded-lg text-[11px] font-bold text-amber-900 flex items-center gap-1">
                <ShieldAlert className="w-4 h-4" />
                بيانات المالك محجوبة للمدير فقط
              </div>
            ) : sourceType === 'direct_owner' ? (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    اسم المالك / صاحب العقار <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    placeholder="الاسم الثنائي للمالك (مثال: محمد العتيبي)"
                    value={ownerNameOverride}
                    onChange={(e) => { markTouched('owner_name'); setOwnerNameOverride(e.target.value); }}
                    onBlur={() => markTouched('owner_name')}
                    className={`w-full px-2.5 py-1.5 rounded-lg border ${
                      getFieldError('owner_name') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getFieldError('owner_name') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getFieldError('owner_name')}</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    رقم هاتف المالك <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]{8}"
                    dir="ltr"
                    maxLength={8}
                    placeholder="8 أرقام فقط (مثال: 99887766)"
                    value={ownerPhoneOverride}
                    onChange={(e) => { markTouched('owner_phone'); setOwnerPhoneOverride(sanitizePhoneInput(e.target.value)); }}
                    onBlur={() => markTouched('owner_phone')}
                    className={`w-full px-2.5 py-1.5 rounded-lg border text-right ${
                      getFieldError('owner_phone') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getFieldError('owner_phone') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getFieldError('owner_phone')}</p>
                  )}
                  {phoneRecognizedName && sourceType === 'direct_owner' && (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1">{phoneRecognizedName}</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    اسم المكتب المتعاون / الوسيط <span className="text-rose-600">*</span>
                  </label>
                  <input
                    minLength={2}
                    placeholder="اسم المكتب المتعاون / الوسيط (يُحفظ تلقائياً)"
                    value={coopBrokerName}
                    onChange={(e) => { markTouched('coop_broker_name'); setCoopBrokerName(e.target.value); }}
                    onBlur={() => markTouched('coop_broker_name')}
                    className={`w-full px-2.5 py-1.5 rounded-lg border ${
                      getFieldError('coop_broker_name') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getFieldError('coop_broker_name') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getFieldError('coop_broker_name')}</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    رقم هاتف المكتب / الوسيط <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]{8}"
                    dir="ltr"
                    maxLength={8}
                    placeholder="8 أرقام فقط (مثال: 99887766)"
                    value={coopBrokerPhone}
                    onChange={(e) => { markTouched('coop_broker_phone'); setCoopBrokerPhone(sanitizePhoneInput(e.target.value)); }}
                    onBlur={() => markTouched('coop_broker_phone')}
                    className={`w-full px-2.5 py-1.5 rounded-lg border text-right ${
                      getFieldError('coop_broker_phone') ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                    }`}
                  />
                  {getFieldError('coop_broker_phone') && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">{getFieldError('coop_broker_phone')}</p>
                  )}
                  {phoneRecognizedName && sourceType === 'cooperating_office' && (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1">{phoneRecognizedName}</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">صفة الوسيط / القرب من المالك</label>
                    <select
                      value={brokerTier}
                      onChange={(e) => setBrokerTier(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] bg-white font-bold"
                    >
                      <option value="مباشر مع المالك">مباشر مع المالك</option>
                      <option value="طرف أول">طرف أول</option>
                      <option value="طرف ثاني">طرف ثاني</option>
                      <option value="طرف ثالث">طرف ثالث</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">تقييم المصداقية والتعامل</label>
                    <select
                      value={brokerRating}
                      onChange={(e) => setBrokerRating(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] bg-white font-bold"
                    >
                      <option value="جاد وموثوق">جاد وموثوق</option>
                      <option value="متعاون">متعاون</option>
                      <option value="بطيء الاستجابة">بطيء الاستجابة</option>
                      <option value="غير متجاوب">غير متجاوب</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1.5 pt-1 border-t border-slate-100">
                  <label className="block text-[10px] font-bold text-slate-700">
                    اتفاق تقسيم العمولة مع الطرف الخارجي <span className="text-rose-600">*</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: '50% لنا / 50% للوسيط', our: '50', broker: '50' },
                      { label: '60% لنا / 40% للوسيط', our: '60', broker: '40' },
                      { label: 'نسبة مخصصة', our: ourSplitPct, broker: brokerSplitPct },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setCommissionSplitPreset(preset.label);
                          if (preset.label !== 'نسبة مخصصة') {
                            setOurSplitPct(preset.our);
                            setBrokerSplitPct(preset.broker);
                          }
                        }}
                        className={`flex-1 py-1.5 px-2 rounded-lg border text-[10px] font-bold cursor-pointer ${
                          commissionSplitPreset === preset.label
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  {commissionSplitPreset === 'نسبة مخصصة' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <input
                        type="number"
                        min={1}
                        max={99}
                        placeholder="نسبتنا %"
                        value={ourSplitPct}
                        onChange={(e) => {
                          const v = e.target.value;
                          setOurSplitPct(v);
                          if (Number(v) >= 0 && Number(v) <= 100) setBrokerSplitPct(String(100 - Number(v)));
                        }}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                      />
                      <input
                        type="number"
                        min={1}
                        max={99}
                        placeholder="نسبة الوسيط %"
                        value={brokerSplitPct}
                        onChange={(e) => setBrokerSplitPct(e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                      />
                    </div>
                  )}
                  {validationResult.fieldErrors.commission_split && (
                    <p className="text-[11px] font-bold text-rose-600">{validationResult.fieldErrors.commission_split}</p>
                  )}
                  <input
                    placeholder="ملاحظات الاتفاق (مثال: السعي من المشتري فقط أو تقسيم سعي الطرفين)"
                    value={officeCommissionAgreement}
                    onChange={(e) => setOfficeCommissionAgreement(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px]"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-2 border-t border-slate-100">
              <span className="font-semibold">الموظف: {createdByName}</span>
              <span dir="ltr" className="font-semibold">{createdAt ? createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10)}</span>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer pt-1">
              <input type="checkbox" checked={hideOwnerFromStaff} onChange={(e) => setHideOwnerFromStaff(e.target.checked)} className="rounded text-emerald-700" />
              <span>إخفاء بيانات المالك عن الموظفين</span>
            </label>
          </div>
        </div>
      </div>

      {!isPropertyFormValid && (
        <div className="bg-rose-50 border border-rose-300 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-bold flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div>
            <div>لا يمكن حفظ العقار قبل استكمال الحقول الإلزامية (*) بشكل صحيح:</div>
            <ul className="list-disc list-inside mt-1 space-y-0.5 text-[11px]">
              {validationResult.errors.map((errMsg, idx) => (
                <li key={idx}>{errMsg}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Bottom 5-Button Action Bar matching Mockup */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2">
        <button
          type="button"
          disabled={saving || !isPropertyFormValid || hasBlockingDuplicate}
          onClick={() => handleSave(false, true)}
          className="bg-lime-200 hover:bg-lime-300 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-950 font-extrabold py-3 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 border border-lime-400 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          حفظ وإضافة عقار آخر
        </button>
        <button
          type="button"
          disabled={saving || !isPropertyFormValid || hasBlockingDuplicate}
          onClick={() => handleSave(false, false)}
          className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold py-3 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? 'جاري الحفظ...' : 'حفظ العقار'}
        </button>
        <button
          type="button"
          disabled={saving || !isPropertyFormValid || hasBlockingDuplicate}
          onClick={() => handleSave(true, false)}
          className="bg-slate-200 hover:bg-slate-300 disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 font-extrabold py-3 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <FileText className="w-4 h-4" />
          مسودة
        </button>
        <button
          type="button"
          onClick={() => setShowPreview(true)}
          className="bg-white hover:bg-emerald-50 text-emerald-900 font-extrabold py-3 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 border border-emerald-300 cursor-pointer"
        >
          <Eye className="w-4 h-4" />
          معاينة (A4)
        </button>
        <button
          type="button"
          onClick={() => setShowBrochure(true)}
          className="bg-[#D4B48E]/25 hover:bg-[#D4B48E]/45 text-slate-900 font-extrabold py-3 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 border border-[#D4B48E] cursor-pointer"
        >
          <ImageIcon className="w-4 h-4" />
          توليد بروشور مصوّر (PNG/JPG)
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="bg-white hover:bg-red-50 text-slate-700 hover:text-red-700 font-extrabold py-3 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 border border-slate-200 cursor-pointer"
        >
          <X className="w-4 h-4" />
          إلغاء
        </button>
      </div>

      {/* Add Offer Modal */}
      {showOfferModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 w-full max-w-md space-y-3 shadow-xl border border-emerald-200">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-emerald-950 text-sm">إضافة سومة جديدة</h3>
              <button onClick={() => setShowOfferModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input type="text" inputMode="numeric" placeholder="مبلغ السومة (د.ك بدون أفلاس) *" value={newOfferAmount} onChange={(e) => setNewOfferAmount(sanitizeWholeAmountInput(e.target.value))} className="w-full px-3 py-2 rounded-xl border text-xs" />
            <input type="text" minLength={2} placeholder="اسم صاحب السومة (حرفين على الأقل)" value={newOfferBidder} onChange={(e) => setNewOfferBidder(e.target.value)} className="w-full px-3 py-2 rounded-xl border text-xs" />
            <input type="tel" inputMode="numeric" pattern="\d{8}" maxLength={8} placeholder="رقم الهاتف (8 أرقام)" value={newOfferPhone} onChange={(e) => setNewOfferPhone(sanitizePhoneInput(e.target.value))} className="w-full px-3 py-2 rounded-xl border text-xs" />
            <input type="text" placeholder="ملاحظات" value={newOfferNotes} onChange={(e) => setNewOfferNotes(e.target.value)} className="w-full px-3 py-2 rounded-xl border text-xs" />
            <button onClick={handleAddOffer} className="w-full bg-emerald-700 text-white py-2 rounded-xl text-xs font-bold cursor-pointer">
              إضافة للسجل
            </button>
          </div>
        </div>
      )}

      {showPreview && (
        <A4PreviewModal
          property={previewPropertyObj}
          user={user}
          companySettings={companySettings}
          onClose={() => setShowPreview(false)}
        />
      )}

      {showBrochure && (
        <BrochureGeneratorModal
          property={previewPropertyObj}
          user={user}
          companySettings={companySettings}
          onClose={() => setShowBrochure(false)}
        />
      )}

      {priceDropMatches.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border-2 border-emerald-400 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden">
            <div className="bg-emerald-800 text-white px-5 py-3 flex items-center justify-between">
              <span className="font-extrabold text-sm">فرص مطابقة جديدة بعد تخفيض السعر ({priceDropMatches.length})</span>
              <button type="button" onClick={() => { setPriceDropMatches([]); onSaved(); }} className="text-emerald-200 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
              <p className="text-xs text-slate-600 font-bold">
                أصبح سعر العقار الجديد ({Number(askingPrice).toLocaleString('en-US')} د.ك) ضمن ميزانية العملاء التاليين:
              </p>
              {priceDropMatches.map((m) => (
                <div key={m.request_id} className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-extrabold text-emerald-950">
                      {m.client_name}
                      {m.newly_unlocked && (
                        <span className="mr-2 bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full text-[10px]">
                          دخل ضمن الميزانية الآن
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      أقصى ميزانية: {Number(m.budget_max).toLocaleString('en-US')} د.ك
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      let shareLink = window.location.origin;
                      if (propertyId) {
                        try {
                          const offer = await apiFetch('/api/shared-offers', {
                            method: 'POST',
                            body: JSON.stringify({
                              client_id: m.client_id,
                              property_ids: [propertyId],
                              title: `تخفيض سعر: ${PROPERTY_TYPE_MAP[propertyType]?.label || ''} - ${area}`,
                            }),
                          });
                          shareLink = `${window.location.origin}/?offer=${offer.token}`;
                        } catch {
                          // fallback
                        }
                      }
                      const msg = `مرحباً ${m.client_name}، تم تخفيض سعر العقار [${PROPERTY_TYPE_MAP[propertyType]?.label || ''} - ${area}] ليصبح ضمن ميزانيتك (${Number(askingPrice).toLocaleString('en-US')} د.ك)، للاطلاع على التفاصيل: ${shareLink}`;
                      window.open(`https://wa.me/965${m.client_phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
                    }}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    إرسال تنبيه واتساب / رابط
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => { setPriceDropMatches([]); onSaved(); }}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                إغلاق والعودة للقائمة
              </button>
            </div>
          </div>
        </div>
      )}

      {inspectDupProperty && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-emerald-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="bg-emerald-900 text-white px-5 py-3 flex items-center justify-between">
              <span className="font-extrabold text-sm">
                تفاصيل العقار المسجل ({inspectDupProperty.property_code || `#${inspectDupProperty.id}`})
              </span>
              <button type="button" onClick={() => setInspectDupProperty(null)} className="text-emerald-200 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-500">نوع العقار</div>
                  <div className="font-extrabold text-slate-900">{PROPERTY_TYPE_MAP[inspectDupProperty.property_type]?.label || inspectDupProperty.property_type}</div>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-500">الحالة الحالية</div>
                  <div className="font-extrabold text-slate-900">{FOLLOW_UP_STATUSES.find((s) => s.value === inspectDupProperty.followup_status)?.label || inspectDupProperty.followup_status}</div>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-500">المحافظة / المنطقة</div>
                  <div className="font-extrabold text-slate-900">{inspectDupProperty.governorate} — {inspectDupProperty.area}</div>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-500">المساحة / الموقع</div>
                  <div className="font-extrabold text-slate-900">
                    {inspectDupProperty.area_sqm ? `${inspectDupProperty.area_sqm} م²` : '-'} {inspectDupProperty.site_nature ? `• ${inspectDupProperty.site_nature}` : ''}
                  </div>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-500">السعر المطلوب</div>
                  <div className="font-extrabold text-emerald-900">
                    {inspectDupProperty.asking_price ? `${Number(inspectDupProperty.asking_price).toLocaleString('en-US')} د.ك` : 'على السوم'}
                  </div>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-500">الموظف المسؤول</div>
                  <div className="font-extrabold text-slate-900">{inspectDupProperty.created_by_name || 'غير محدد'}</div>
                </div>
              </div>
              {inspectDupProperty.owner_details_hidden ? (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 p-2.5 rounded-xl font-bold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>بيانات المالك ورقم القسيمة الدقيق محجوبة وفق صلاحيات الخصوصية.</span>
                </div>
              ) : (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 p-2.5 rounded-xl font-bold">
                  قطعة {inspectDupProperty.block || '-'} • قسيمة {inspectDupProperty.plot_number || '-'} • آلي {inspectDupProperty.paci_number || '-'}
                </div>
              )}
              {inspectDupProperty.public_description && (
                <div className="bg-slate-50 p-2.5 rounded-xl text-slate-700">{inspectDupProperty.public_description}</div>
              )}
              <button
                type="button"
                onClick={() => setInspectDupProperty(null)}
                className="w-full bg-emerald-700 text-white py-2 rounded-xl font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const TechInput: React.FC<{
  label: string;
  value: any;
  onChange: (v: string) => void;
  placeholder?: string;
}> = ({ label, value, onChange, placeholder }) => (
  <div>
    <label className="block text-[11px] font-bold text-slate-600 mb-1">{label}</label>
    <input
      type="text"
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
    />
  </div>
);
