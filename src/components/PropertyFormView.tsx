import React, { useState, useEffect, useMemo } from 'react';
import {
  Save, FileText, Eye, Plus, Trash2, AlertTriangle, CheckCircle2,
  Building2, Calculator, MapPin, Home, Store, Building, Briefcase,
  Layers, Landmark, Factory, DoorOpen, Map as MapIcon, MessageCircle, X,
  Image as ImageIcon, Video, Check, FolderOpen, Tag, Sparkles, Mic, Camera,
  ExternalLink, ShieldAlert, Clock, Copy, Lock, User, Waves, ZoomIn, RefreshCw, Star, ChevronLeft, ChevronRight
} from 'lucide-react';
import {
  PROPERTY_TYPES,
  PROPERTY_DIRECTIONS,
  KUWAIT_LOCATIONS,
  GOVERNORATES,
  SALE_METHODS,
  FOLLOW_UP_STATUSES,
  SITE_NATURES as DEFAULT_SITE_NATURES,
} from '../../shared/constants.js';
import { apiFetch } from '../api/client';
import { A4PreviewModal } from './A4PreviewModal';
import { PropertyTypeBuilderModal } from './PropertyTypeBuilderModal';
import { SharePropertyModal, ShareVisibilityOptions } from './SharePropertyModal';
import { UnifiedDispatchModal } from './UnifiedDispatchModal';
import {
  sanitizePhoneInput,
  hasInvalidPhoneChars,
  isValidPhone,
  KUWAIT_PHONE_ERROR_MSG,
  normalizeKuwaitPhone,
  sanitizeWholeAmountInput,
  formatAmountInput,
  validatePropertyFields,
  detectIllogicalPropertyValues,
} from '../../shared/validationRules.js';
import { parseWhatsappOfferText } from '../../shared/whatsappParser.js';
import { AREA_COORDINATES } from '../../shared/kuwaitCoordinates.js';
import { compressImageFile } from '../utils/mediaCompress';
import { TYPE_ICON_MAP } from '../utils/propertyTypes';

interface PropertyFormViewProps {
  propertyId?: number | null;
  user: any;
  companySettings: Record<string, string>;
  onSaved: () => void;
  onViewProperty?: (id: number) => void;
  onNewProperty?: () => void;
  onCancel: () => void;
}

interface IncomeUnitRow {
  unit_category: string;
  model_name: string;
  unit_count: number;
  rented_count: number;
  vacant_count: number;
  monthly_rent: string;
  expected_rent: string;
  notes: string;
}

// TYPE_ICON_MAP is imported from the central property types list (src/utils/propertyTypes)

const VILLA_FLOORS = [
  'دور واحد', 'دور وربع', 'دور ونصف', 'دورين', 'دورين وربع', 'دورين ونصف',
  'ثلاثة أدوار', 'ثلاثة أدوار وربع', 'ثلاثة أدوار ونصف', 'أربعة أدوار',
];

const APARTMENT_UNIT_CATEGORIES = [
  'شقة غرفة وصالة',
  'شقة غرفتين وصالة',
  'شقة ثلاث غرف وصالة',
  'محل تجاري',
  'مكتب تجاري',
  'وحدات أخرى',
];

const COMMERCIAL_UNIT_CATEGORIES = [
  'محل تجاري',
  'مكتب تجاري',
  'وحدات أخرى',
];

const BUILDING_CONDITIONS = ['جديد', 'مجدد', 'بحالة جيدة', 'يحتاج ترميم', 'صالح للهدم'];
const APARTMENT_CONDITIONS = ['جديدة', 'مستعملة', 'مجددة'];
const HOUSING_SYSTEMS = ['سكن عائلة واحدة', 'أدوار منفصلة', 'شقق', 'مختلط'];
const COMPLEX_TYPES = ['مجمع محلات', 'مجمع مكاتب', 'مجمع مختلط'];

const INPUT_CLS = 'w-full px-3 py-2 bg-white border border-[#CDD5E0] rounded-xl text-sm font-bold text-[#142840] focus:ring-2 focus:ring-[#D4AD58] focus:border-[#D4AD58] outline-none disabled:bg-[#F3F4F6] disabled:text-slate-500';
const LABEL_CLS = 'block text-xs font-extrabold text-[#142840] mb-1';
const CARD_CLS = 'bg-white rounded-2xl border border-[#CDD5E0] shadow-xs overflow-hidden';
const CARD_HDR_NAVY = 'bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between border-b-2 border-[#D4AD58]';

export const PropertyFormView: React.FC<PropertyFormViewProps> = ({
  propertyId,
  user,
  companySettings,
  onSaved,
  onViewProperty,
  onNewProperty,
  onCancel,
}) => {
  const isAdmin = user?.role === 'admin' || user?.job_role === 'super_admin' || user?.job_role === 'sales_manager';
  const [saveConfirmation, setSaveConfirmation] = useState<{
    id: number;
    property_code: string;
    type_label: string;
    area: string;
    governorate: string;
    is_draft: boolean;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Master lists
  const [propertyTypes, setPropertyTypes] = useState<any[]>([]);
  const [siteNatures, setSiteNatures] = useState<string[]>(DEFAULT_SITE_NATURES);
  const [agents, setAgents] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [externalBrokers, setExternalBrokers] = useState<any[]>([]);
  const [quickOfficeModal, setQuickOfficeModal] = useState({ open: false, office_name: '', employee_name: '', phone: '', err: '', saving: false });
  const [quickMemberModal, setQuickMemberModal] = useState({ open: false, employee_name: '', phone: '', err: '', saving: false });
  const [quickBrokerModal, setQuickBrokerModal] = useState({ open: false, full_name: '', phone: '', err: '', saving: false });

  // UI & Edit state
  const [loading, setLoading] = useState(Boolean(propertyId));
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Smart Entry
  const [showSmartEntry, setShowSmartEntry] = useState(false);
  const [smartTab, setSmartTab] = useState<'whatsapp' | 'image' | 'audio'>('whatsapp');
  const [smartText, setSmartText] = useState('');
  const [smartResults, setSmartResults] = useState<any[]>([]);
  const [smartNotice, setSmartNotice] = useState('');
  const [smartMediaLoading, setSmartMediaLoading] = useState(false);

  // Duplicate & Illogical alerts
  const [duplicateAlert, setDuplicateAlert] = useState<any[]>([]);

  // Modals
  const [showTypeBuilder, setShowTypeBuilder] = useState(false);
  const [showA4Modal, setShowA4Modal] = useState(false);
  const [a4Visibility, setA4Visibility] = useState<Partial<ShareVisibilityOptions>>({});
  const [showShareModal, setShowShareModal] = useState(false);
  const [dispatchTarget, setDispatchTarget] = useState<{ id: number; code: string } | null>(null);

  // Form fields
  const [propertyCode, setPropertyCode] = useState('');
  const [operationType, setOperationType] = useState<'sale' | 'buy' | 'rent' | 'other' | 'exchange'>('sale');
  const [exchangeTargetType, setExchangeTargetType] = useState('');
  const [exchangeTargetArea, setExchangeTargetArea] = useState('');
  const [exchangePriceDiff, setExchangePriceDiff] = useState('');
  const [exchangeNotes, setExchangeNotes] = useState('');
  const [createdByName, setCreatedByName] = useState(user?.full_name || '');
  const [createdAt, setCreatedAt] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');
  const [daysSinceFollowup, setDaysSinceFollowup] = useState<number>(0);
  const [propertyType, setPropertyType] = useState('land');

  // Group 1 (new): Owner Data (Confidential)
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerDetailsHidden, setOwnerDetailsHidden] = useState(false);

  // Group 2: Source
  const [sourceType, setSourceType] = useState<'direct_office' | 'cooperating_office' | 'external_broker'>('direct_office');
  const [assignedAgentId, setAssignedAgentId] = useState<string>('');
  const [assignedAgentPhone, setAssignedAgentPhone] = useState<string>('');
  const [cooperatingOfficeId, setCooperatingOfficeId] = useState<string>('');
  const [coopBrokerName, setCoopBrokerName] = useState('');
  const [coopBrokerPhone, setCoopBrokerPhone] = useState('');
  const [externalBrokerId, setExternalBrokerId] = useState<string>('');
  const [externalBrokerPhone, setExternalBrokerPhone] = useState<string>('');
  const [sourceNotes, setSourceNotes] = useState('');

  // Group 2: Address & Maps
  const [governorate, setGovernorate] = useState('');
  const [area, setArea] = useState('');
  const [block, setBlock] = useState('');
  const [street, setStreet] = useState('');
  const [plotNumber, setPlotNumber] = useState('');
  const [paciNumber, setPaciNumber] = useState('');
  const [mapUrl, setMapUrl] = useState('');
  const [addressVerified, setAddressVerified] = useState(false);
  const [isCustomArea, setIsCustomArea] = useState(false);
  const [kuwaitFinderMsg, setKuwaitFinderMsg] = useState('');
  const [kuwaitFinderLoading, setKuwaitFinderLoading] = useState(false);

  // Group 3: Location Attributes
  const [areaSqm, setAreaSqm] = useState('');
  const [frontage, setFrontage] = useState('');
  const [streetWidth, setStreetWidth] = useState('');
  const [setback, setSetback] = useState('');
  const [landDepth, setLandDepth] = useState('');
  const [siteNature, setSiteNature] = useState('');
  const [siteNatureDetails, setSiteNatureDetails] = useState('');
  const [propertyDirections, setPropertyDirections] = useState<string[]>([]);
  const [chaletRow, setChaletRow] = useState('');

  // Group 4: Price & Somo
  const [saleMethod, setSaleMethod] = useState<'limit' | 'on_offer' | 'final' | 'review'>('limit');
  const [rentPeriod, setRentPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [askingPrice, setAskingPrice] = useState('');
  const [hasOffer, setHasOffer] = useState<'نعم' | 'لا'>('لا');
  const [currentOfferPrice, setCurrentOfferPrice] = useState('');
  const [offerDate, setOfferDate] = useState(new Date().toISOString().slice(0, 10));
  const [offerHistory, setOfferHistory] = useState<any[]>([]);

  // Group 5: Photos & Videos + Krooki
  const [mediaList, setMediaList] = useState<any[]>([]);
  const [pendingFiles, setPendingFiles] = useState<Array<{ file: File; media_type: 'image' | 'video'; preview: string; is_cover?: boolean; file_hash?: string }>>([]);
  const [pendingKrooki, setPendingKrooki] = useState<{ file: File; preview: string; file_hash?: string } | null>(null);
  const [duplicateMediaAlert, setDuplicateMediaAlert] = useState<any[]>([]);
  const [krookiZoomOpen, setKrookiZoomOpen] = useState(false);
  const [krookiZoomScale, setKrookiZoomScale] = useState<1 | 1.5 | 2>(1);
  const [compressingMedia, setCompressingMedia] = useState(false);

  // Type-specific specs
  const [floors, setFloors] = useState('');
  const [hasBasement, setHasBasement] = useState<'يوجد سرداب' | 'لا يوجد سرداب'>('لا يوجد سرداب');
  const [hasElevator, setHasElevator] = useState<'نعم' | 'لا'>('لا');
  const [elevatorsCount, setElevatorsCount] = useState('');
  const [buildingAge, setBuildingAge] = useState('');
  const [buildingAreaSqm, setBuildingAreaSqm] = useState('');
  const [parking, setParking] = useState('');
  const [hasPrivateParking, setHasPrivateParking] = useState<'نعم' | 'لا'>('لا');
  const [privateParkingCount, setPrivateParkingCount] = useState('');
  const [revenueMode, setRevenueMode] = useState<'total' | 'detailed'>('detailed');
  const [buildingCondition, setBuildingCondition] = useState('');
  const [housingSystem, setHousingSystem] = useState('');
  const [complexType, setComplexType] = useState('مجمع محلات');
  const [floorNumber, setFloorNumber] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [bedrooms, setBedrooms] = useState('');
  const [halls, setHalls] = useState('');
  const [bathrooms, setBathrooms] = useState('');
  const [rentalStatus, setRentalStatus] = useState<'مؤجر' | 'غير مؤجر'>('مؤجر');
  const [manualMonthlyIncome, setManualMonthlyIncome] = useState('');
  const [manualExpectedMonthlyIncome, setManualExpectedMonthlyIncome] = useState('');
  const [incomeUnits, setIncomeUnits] = useState<IncomeUnitRow[]>([]);
  const [typeNotes, setTypeNotes] = useState('');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});

  // Section 6: General Property Data
  const [followupStatus, setFollowupStatus] = useState('available');
  const [soldPrice, setSoldPrice] = useState('');
  const [soldDate, setSoldDate] = useState('');
  const [soldSource, setSoldSource] = useState('');
  const [notes, setNotes] = useState('');

  // Load reference data
  useEffect(() => {
    apiFetch('/api/reports/property-types')
      .then((rows) => { if (Array.isArray(rows) && rows.length > 0) setPropertyTypes(rows); })
      .catch(() => {});
    apiFetch('/api/reports/site-natures')
      .then((rows) => { if (Array.isArray(rows) && rows.length > 0) setSiteNatures(rows.map((r: any) => r.name)); })
      .catch(() => {});
    apiFetch('/api/reports/agents-list').then(setAgents).catch(() => {});
    apiFetch('/api/offices').then(setOffices).catch(() => {});
    apiFetch('/api/reports/external-brokers').then(setExternalBrokers).catch(() => {});
  }, []);

  // Load existing property
  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    apiFetch(`/api/properties/${propertyId}`)
      .then((p) => {
        setPropertyCode(p.property_code || '');
        setOperationType((p.operation_type as any) || 'sale');
        setCreatedByName(p.created_by_name || user?.full_name || '');
        setCreatedAt(p.created_at || '');
        setUpdatedAt(p.updated_at || '');
        setDaysSinceFollowup(Number(p.days_since_followup) || 0);
        setPropertyType(p.property_type || 'land');

        setOwnerName(p.owner_name_override || p.owner_client_name || '');
        setOwnerPhone(p.owner_phone_override || p.owner_client_phone || '');
        setOwnerDetailsHidden(Boolean(p.owner_details_hidden));

        const mappedSource = p.source_type === 'direct_owner' ? 'direct_office' : (p.source_type || 'direct_office');
        setSourceType(mappedSource as any);
        setAssignedAgentId(p.assigned_agent_id ? String(p.assigned_agent_id) : '');
        setAssignedAgentPhone(p.assigned_agent_phone || '');
        setCooperatingOfficeId(p.cooperating_office_id ? String(p.cooperating_office_id) : '');
        setCoopBrokerName(p.coop_broker_name || '');
        setCoopBrokerPhone(p.coop_broker_phone || '');
        setExternalBrokerId(p.external_broker_id ? String(p.external_broker_id) : '');
        setExternalBrokerPhone(p.external_broker_phone || '');
        setSourceNotes(p.source_notes || '');

        setGovernorate(p.governorate || '');
        setArea(p.area || '');
        const knownGovAreas = (KUWAIT_LOCATIONS as any)[p.governorate || ''] || [];
        setIsCustomArea(Boolean(p.area && !knownGovAreas.includes(p.area)));
        setBlock(p.block || '');
        setStreet(p.street || '');
        setPlotNumber(p.plot_number || '');
        setPaciNumber(p.paci_number || '');
        setMapUrl(p.map_url || '');
        setAddressVerified(Boolean(p.address_verified));
        setMediaList(Array.isArray(p.media) ? p.media : []);

        setAreaSqm(p.area_sqm ? String(p.area_sqm) : '');
        setFrontage(p.frontage || '');
        setStreetWidth(p.street_width || '');
        setSetback(p.setback || '');
        setLandDepth(p.land_depth || '');
        setSiteNature(p.site_nature || '');
        setSiteNatureDetails(p.site_nature_details || '');
        const rawDirs = p.property_directions;
        if (Array.isArray(rawDirs) && rawDirs.length > 0) {
          setPropertyDirections([String(rawDirs[0]).trim()].filter(Boolean));
        } else if (typeof rawDirs === 'string' && rawDirs.trim()) {
          const firstDir = rawDirs.split(/[،,]+/).map((d: string) => d.trim()).filter(Boolean)[0];
          setPropertyDirections(firstDir ? [firstDir] : []);
        } else {
          setPropertyDirections([]);
        }
        setChaletRow(p.chalet_row || '');

        const gs = p.general_specs || {};
        const ts = p.technical_specs || {};
        setExchangeTargetType(ts.exchange_target_type || '');
        setExchangeTargetArea(ts.exchange_target_area || '');
        setExchangePriceDiff(ts.exchange_price_diff || '');
        setExchangeNotes(ts.exchange_notes || '');
        setFloors(gs.floors || '');
        setHasBasement(gs.has_basement ? 'يوجد سرداب' : 'لا يوجد سرداب');
        setHasElevator(gs.elevator ? 'نعم' : 'لا');
        setElevatorsCount(gs.elevators_count ? String(gs.elevators_count) : '');
        setBuildingAge(gs.building_age ? String(gs.building_age) : '');
        setBuildingAreaSqm(p.building_area_sqm ? String(p.building_area_sqm) : (gs.building_area_sqm || ''));
        setParking(gs.parking ? String(gs.parking) : '');
        setHasPrivateParking(p.has_private_parking ? 'نعم' : 'لا');
        setPrivateParkingCount(p.private_parking_count ? String(p.private_parking_count) : '');
        setRevenueMode(p.revenue_mode === 'total' ? 'total' : 'detailed');
        if (p.monthly_income !== undefined && p.monthly_income !== null) {
          setManualMonthlyIncome(p.monthly_income ? String(Math.round(Number(p.monthly_income))) : '');
        }
        if (p.expected_monthly_income !== undefined && p.expected_monthly_income !== null) {
          setManualExpectedMonthlyIncome(p.expected_monthly_income ? String(Math.round(Number(p.expected_monthly_income))) : '');
        }
        setRentPeriod(p.rent_period === 'yearly' ? 'yearly' : 'monthly');
        setBuildingCondition(gs.building_condition || ts.finishing || '');
        setHousingSystem(p.housing_system || gs.housing_system || '');
        setComplexType(p.complex_type || gs.complex_type || 'مجمع محلات');
        setFloorNumber(p.floor_number || gs.floor_number || '');
        setUnitNumber(p.unit_number || gs.unit_number || '');
        setBedrooms(gs.rooms ? String(gs.rooms) : '');
        setHalls(gs.halls ? String(gs.halls) : '');
        setBathrooms(gs.bathrooms ? String(gs.bathrooms) : '');
        setRentalStatus((p.rental_status === 'شاغر' || p.rental_status === 'شاغرة' || p.rental_status === 'غير مؤجر') ? 'غير مؤجر' : 'مؤجر');
        setTypeNotes(p.public_description || '');
        setCustomFieldValues(p.custom_fields_json || {});

        setManualMonthlyIncome(p.monthly_income ? String(Math.round(Number(p.monthly_income))) : '');
        setManualExpectedMonthlyIncome(p.expected_monthly_income ? String(Math.round(Number(p.expected_monthly_income))) : '');
        if (Array.isArray(p.income_units)) {
          setIncomeUnits(p.income_units.map((u: any) => {
            let meta: any = {};
            try { meta = JSON.parse(u.notes || '{}'); } catch { meta = { note: u.notes || '' }; }
            const total = Number(u.unit_count) || 1;
            const rented = meta.rented_count !== null && meta.rented_count !== undefined
              ? Number(meta.rented_count)
              : (meta.rental_status === 'شاغر' ? 0 : total);
            const vacant = meta.vacant_count !== null && meta.vacant_count !== undefined
              ? Number(meta.vacant_count)
              : Math.max(0, total - rented);
            return {
              unit_category: meta.unit_type || u.unit_category || 'شقة غرفة وصالة',
              model_name: u.model_name || '',
              unit_count: total,
              rented_count: rented,
              vacant_count: vacant,
              monthly_rent: u.monthly_rent ? String(Math.round(Number(u.monthly_rent))) : '',
              expected_rent: meta.expected_rent ? String(Math.round(Number(meta.expected_rent))) : '',
              notes: meta.note || '',
            };
          }));
        }

        const mappedSaleMethod = ['limit', 'on_offer', 'final', 'review'].includes(p.sale_method)
          ? p.sale_method
          : p.sale_method === 'on_offer'
          ? 'on_offer'
          : 'limit';
        setSaleMethod(mappedSaleMethod);
        setAskingPrice(p.asking_price ? String(Math.round(Number(p.asking_price))) : '');
        setHasOffer(p.current_offer_price > 0 ? 'نعم' : 'لا');
        setCurrentOfferPrice(p.current_offer_price ? String(Math.round(Number(p.current_offer_price))) : '');
        setOfferHistory(Array.isArray(p.offers) ? p.offers : []);
        setFollowupStatus(p.followup_status || 'available');
        setSoldPrice(p.sold_price ? String(Math.round(Number(p.sold_price))) : '');
        setSoldDate(p.sold_date || '');
        setSoldSource(p.sold_source || '');
        setNotes(p.notes || '');
        setIsDirty(false);
      })
      .catch((err) => setErrorMsg(err.message || 'تعذر تحميل بيانات العقار'))
      .finally(() => setLoading(false));
  }, [propertyId]);

  // Automatic Duplicate Detection (Section 8)
  useEffect(() => {
    const cleanArea = area.trim();
    const cleanPlot = plotNumber.trim();
    const cleanPaci = paciNumber.replace(/\D/g, '');
    if ((!cleanArea || !cleanPlot) && cleanPaci.length !== 8) {
      setDuplicateAlert([]);
      return;
    }
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({
        governorate,
        area: cleanArea,
        block: block.trim(),
        plot_number: cleanPlot,
        paci_number: cleanPaci,
        unit_number: unitNumber.trim(),
        property_type: propertyType,
        ...(propertyId ? { exclude_id: String(propertyId) } : {}),
      });
      apiFetch(`/api/properties/check-duplicate?${qs.toString()}`)
        .then((res) => setDuplicateAlert(Array.isArray(res.duplicates) ? res.duplicates : []))
        .catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [governorate, area, block, plotNumber, paciNumber, unitNumber, propertyType, propertyId]);

  const markDirty = () => {
    if (!isDirty) setIsDirty(true);
  };

  // Property types for top fixed bar
  const activeTypeCards = useMemo(() => {
    if (propertyTypes.length > 0) {
      return propertyTypes.map((pt) => ({
        value: pt.value_key || pt.code,
        label: pt.value_key === 'land' ? 'أرض' : pt.name,
        code: pt.code,
        icon_name: pt.icon_name || 'Building2',
        enable_revenue: Boolean(pt.enable_revenue),
        custom_fields_config: Array.isArray(pt.custom_fields_config) ? pt.custom_fields_config : [],
        is_system: Boolean(pt.is_system),
      }));
    }
    return PROPERTY_TYPES.map((t) => ({
      value: t.value,
      label: t.label,
      code: t.code,
      icon_name: t.value === 'land' ? 'Map' : t.value === 'villa' ? 'Home' : t.value === 'chalet' ? 'Waves' : t.value === 'investment_building' ? 'Building2' : t.value === 'commercial_complex' ? 'Building' : t.value === 'ownership_apartment' ? 'DoorOpen' : t.value === 'shop' ? 'Store' : 'Briefcase',
      enable_revenue: ['investment_building', 'commercial_complex', 'shop', 'office'].includes(t.value),
      custom_fields_config: [],
      is_system: true,
    }));
  }, [propertyTypes]);

  const currentTypeObj = useMemo(
    () => activeTypeCards.find((t) => t.value === propertyType) || activeTypeCards[0],
    [activeTypeCards, propertyType]
  );

  const selectedAgent = agents.find((a) => String(a.id) === assignedAgentId);
  const selectedOffice = offices.find((o) => String(o.id) === cooperatingOfficeId);
  const selectedExternalBroker = externalBrokers.find((b) => String(b.id) === externalBrokerId);

  const officeStaffList = useMemo(() => {
    if (!selectedOffice) return [];
    const staff = Array.isArray(selectedOffice.staff_members) ? selectedOffice.staff_members : [];
    const filtered = staff.filter((s: any) => s?.name).map((s: any) => ({ name: s.name, phone: s.phone || '', role: s.title || 'موظف' }));
    if (filtered.length === 0 && selectedOffice.contact_person) {
      filtered.push({ name: selectedOffice.contact_person, phone: (selectedOffice.phones || [])[0] || '', role: 'مسؤول المكتب' });
    }
    return filtered;
  }, [selectedOffice]);

  // Reverse phone -> name binding for Group 1 (exclusive per list, strict 8-digit English Kuwaiti phone)
  const handleDirectPhoneChange = (val: string) => {
    const hasBad = hasInvalidPhoneChars(val);
    const clean = sanitizePhoneInput(val);
    setAssignedAgentPhone(clean);
    if (hasBad || (clean.length > 0 && clean.length < 8) || (clean.length === 8 && !isValidPhone(clean))) {
      setAssignedAgentId('');
      setFieldErrors((prev) => ({ ...prev, assigned_agent_phone: KUWAIT_PHONE_ERROR_MSG }));
    } else if (clean.length === 8) {
      const matched = agents.find((a) => String(a.phone || '').trim() === clean);
      if (matched) {
        setAssignedAgentId(String(matched.id));
        setFieldErrors((prev) => ({ ...prev, assigned_agent_id: '', assigned_agent_phone: '' }));
      } else {
        setAssignedAgentId('');
        setFieldErrors((prev) => ({ ...prev, assigned_agent_phone: 'رقم الهاتف غير مسجل ضمن موظفي شركة فيلا' }));
      }
    } else {
      setFieldErrors((prev) => ({ ...prev, assigned_agent_phone: '' }));
    }
    markDirty();
  };

  const handleCoopPhoneChange = (val: string) => {
    const hasBad = hasInvalidPhoneChars(val);
    const clean = sanitizePhoneInput(val);
    setCoopBrokerPhone(clean);
    if (hasBad || (clean.length > 0 && clean.length < 8) || (clean.length === 8 && !isValidPhone(clean))) {
      setCoopBrokerName('');
      setFieldErrors((prev) => ({ ...prev, coop_broker_phone: KUWAIT_PHONE_ERROR_MSG }));
    } else if (clean.length === 8) {
      let foundPerson: { officeId: string; name: string } | null = null;
      const targetOffices = cooperatingOfficeId
        ? offices.filter((o) => String(o.id) === cooperatingOfficeId)
        : offices;
      for (const off of targetOffices) {
        const staff = Array.isArray(off.staff_members) ? off.staff_members : [];
        const person = staff.find((s: any) => String(s.phone || '').trim() === clean);
        if (person) {
          foundPerson = { officeId: String(off.id), name: person.name };
          break;
        }
      }
      if (foundPerson) {
        setCooperatingOfficeId(foundPerson.officeId);
        setCoopBrokerName(foundPerson.name);
        setFieldErrors((prev) => ({ ...prev, cooperating_office_id: '', coop_broker_name: '', coop_broker_phone: '' }));
      } else {
        setCoopBrokerName('');
        setFieldErrors((prev) => ({ ...prev, coop_broker_phone: 'رقم الهاتف غير مسجل ضمن المكتب العقاري المتعاون المحدد' }));
      }
    } else {
      setFieldErrors((prev) => ({ ...prev, coop_broker_phone: '' }));
    }
    markDirty();
  };

  const handleExternalPhoneChange = (val: string) => {
    const hasBad = hasInvalidPhoneChars(val);
    const clean = sanitizePhoneInput(val);
    setExternalBrokerPhone(clean);
    if (hasBad || (clean.length > 0 && clean.length < 8) || (clean.length === 8 && !isValidPhone(clean))) {
      setExternalBrokerId('');
      setFieldErrors((prev) => ({ ...prev, external_broker_phone: KUWAIT_PHONE_ERROR_MSG }));
    } else if (clean.length === 8) {
      const matched = externalBrokers.find((b) => String(b.phone || '').trim() === clean);
      if (matched) {
        setExternalBrokerId(String(matched.id));
        setFieldErrors((prev) => ({ ...prev, external_broker_id: '', external_broker_phone: '' }));
      } else {
        setExternalBrokerId('');
        setFieldErrors((prev) => ({ ...prev, external_broker_phone: 'رقم الهاتف غير مسجل ضمن قائمة المسوقين الخارجيين' }));
      }
    } else {
      setFieldErrors((prev) => ({ ...prev, external_broker_phone: '' }));
    }
    markDirty();
  };

  // Income & ROI Calculation (Sections 3, 4, 6, 7)
  const isUnitType = ['ownership_apartment', 'shop', 'office'].includes(propertyType);
  const isIncomeBuilding = ['investment_building', 'commercial_complex', 'commercial_building'].includes(propertyType);
  const isSingleUnitIncome = ['ownership_apartment', 'shop', 'office'].includes(propertyType);

  const liveIncome = useMemo(() => {
    const price = ['limit', 'final', 'review'].includes(saleMethod) ? (Number(askingPrice) || 0) : 0;
    let actualMonthly = 0;
    let expectedMonthly = 0;

    if (isSingleUnitIncome) {
      const actual = rentalStatus === 'مؤجر' ? (Number(manualMonthlyIncome) || 0) : 0;
      const vacantExpected = rentalStatus === 'غير مؤجر' ? (Number(manualExpectedMonthlyIncome) || 0) : 0;
      actualMonthly = actual;
      expectedMonthly = actual + vacantExpected;
    } else if (isIncomeBuilding || currentTypeObj?.enable_revenue) {
      if (revenueMode === 'total') {
        actualMonthly = Math.max(0, Number(manualMonthlyIncome) || 0);
        expectedMonthly = Math.max(0, Number(manualExpectedMonthlyIncome) || 0);
      } else {
        for (const u of incomeUnits) {
          const rented = Math.max(0, Number(u.rented_count) || 0);
          const vacant = Math.max(0, Number(u.vacant_count) || 0);
          const rent = Number(u.monthly_rent) || 0;
          const expRent = Number(u.expected_rent) || 0;
          actualMonthly += rented * rent;
          expectedMonthly += rented * rent + vacant * expRent;
        }
      }
    }

    const actualAnnual = actualMonthly * 12;
    const expectedAnnual = expectedMonthly * 12;
    const actualRoi = price > 0 ? Number(((actualAnnual / price) * 100).toFixed(2)) : null;
    const expectedRoi = price > 0 ? Number(((expectedAnnual / price) * 100).toFixed(2)) : null;

    return { actualMonthly, expectedMonthly, actualAnnual, expectedAnnual, actualRoi, expectedRoi };
  }, [askingPrice, saleMethod, isSingleUnitIncome, isIncomeBuilding, currentTypeObj, revenueMode, rentalStatus, incomeUnits, manualMonthlyIncome, manualExpectedMonthlyIncome]);

  const pricePerSqm = useMemo(() => {
    if (operationType !== 'sale') return null;
    const price = ['limit', 'final', 'review'].includes(saleMethod) ? Number(askingPrice) || 0 : 0;
    const sqm = Number(areaSqm) || 0;
    if (price > 0 && sqm > 0) return Math.round(price / sqm);
    return null;
  }, [operationType, saleMethod, askingPrice, areaSqm]);

  const areaMismatchWarning = useMemo(() => {
    if (isUnitType) return '';
    const sqm = Number(areaSqm) || 0;
    const w = Number(frontage) || 0;
    const d = Number(landDepth) || 0;
    if (sqm > 0 && w > 0 && d > 0) {
      const calc = w * d;
      const diffPct = Math.abs(sqm - calc) / calc;
      if (diffPct > 0.15) {
        return `تنبيه للمراجعة: المساحة المدخلة (${sqm.toLocaleString('en-US')} م²) تختلف عن حاصل ضرب الواجهة × العمق (${Math.round(calc).toLocaleString('en-US')} م²) — قد يكون ذلك طبيعياً في العقارات غير المنتظمة.`;
      }
    }
    return '';
  }, [isUnitType, areaSqm, frontage, landDepth]);

  const parsedMapCoords = useMemo(() => {
    const raw = String(mapUrl || '').trim();
    if (!raw) return null;
    const m = raw.match(/(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)/);
    if (!m) return null;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (lat >= 28 && lat <= 31 && lng >= 46 && lng <= 49.5) return { lat, lng };
    return null;
  }, [mapUrl]);

  // Illogical values check (Section 9 — warning only)
  const illogicalWarnings = useMemo(() => {
    const price = ['limit', 'final', 'review'].includes(saleMethod) ? Number(askingPrice) || 0 : 0;
    return detectIllogicalPropertyValues({ area_sqm: areaSqm, asking_price: price });
  }, [areaSqm, askingPrice, saleMethod]);

  const handleKuwaitFinderLookup = async () => {
    const cleanPaci = paciNumber.replace(/\D/g, '').slice(0, 8);
    if (cleanPaci.length !== 8) {
      setKuwaitFinderMsg('يرجى إدخال الرقم الآلي للعنوان مكوّناً من 8 أرقام صحيحة، أو افتح موقع كويت فايندر مباشرة.');
      return;
    }
    setKuwaitFinderLoading(true);
    setKuwaitFinderMsg('');
    try {
      const res = await apiFetch(`/api/properties/kuwait-finder/${cleanPaci}`);
      if (res.found) {
        if (res.governorate) setGovernorate(res.governorate);
        if (res.area) { setArea(res.area); setIsCustomArea(false); }
        if (res.block) setBlock(res.block);
        if (res.street) setStreet(res.street);
        if (res.plot_number) setPlotNumber(res.plot_number);
        if (res.map_url) setMapUrl(res.map_url);
        setAddressVerified(true);
        setKuwaitFinderMsg(res.message || 'تم جلب بيانات العنوان. يرجى مراجعتها قبل الحفظ.');
        markDirty();
      } else {
        setKuwaitFinderMsg(res.message || 'تعذر جلب العنوان تلقائياً. يمكنك حفظ الرقم الآلي وإدخال العنوان يدوياً.');
      }
    } catch (err: any) {
      setKuwaitFinderMsg(err.message || 'تعذر جلب العنوان. يمكنك إدخال البيانات يدوياً.');
    } finally {
      setKuwaitFinderLoading(false);
    }
  };

  const handleOpenGoogleMaps = () => {
    if (mapUrl && mapUrl.startsWith('http')) {
      window.open(mapUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const q = [governorate, area, block ? `قطعة ${block}` : '', street ? `شارع ${street}` : '', plotNumber]
      .filter(Boolean)
      .join(' ');
    const coords = (AREA_COORDINATES as any)[area];
    const url = q
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`الكويت ${q}`)}`
      : coords
      ? `https://maps.google.com/?q=${coords[0]},${coords[1]}`
      : 'https://maps.google.com/?q=29.3759,47.9774';
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleOpenKuwaitFinder = () => {
    const cleanPaci = paciNumber.replace(/\D/g, '').slice(0, 8);
    const url = cleanPaci.length === 8
      ? `https://gis.paci.gov.kw/?paci=${cleanPaci}`
      : 'https://gis.paci.gov.kw/';
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const addUnitRow = () => {
    setIncomeUnits((prev) => [
      ...prev,
      {
        unit_category: propertyType === 'commercial_complex' ? 'محل تجاري' : 'شقة غرفة وصالة',
        model_name: '',
        unit_count: 1,
        rented_count: 1,
        vacant_count: 0,
        monthly_rent: '',
        expected_rent: '',
        notes: '',
      },
    ]);
    markDirty();
  };

  const updateUnitRow = (idx: number, patch: Partial<IncomeUnitRow>) => {
    setIncomeUnits((prev) => prev.map((r, i) => {
      if (i !== idx) return r;
      const next = { ...r, ...patch };
      if (patch.unit_count !== undefined && patch.rented_count === undefined && patch.vacant_count === undefined) {
        next.rented_count = Math.min(next.unit_count, next.rented_count);
        next.vacant_count = Math.max(0, next.unit_count - next.rented_count);
      } else if (patch.rented_count !== undefined) {
        next.rented_count = Math.min(next.unit_count, Math.max(0, next.rented_count));
        next.vacant_count = Math.max(0, next.unit_count - next.rented_count);
      } else if (patch.vacant_count !== undefined) {
        next.vacant_count = Math.min(next.unit_count, Math.max(0, next.vacant_count));
        next.rented_count = Math.max(0, next.unit_count - next.vacant_count);
      }
      return next;
    }));
    markDirty();
  };

  const computeFileSha256 = async (file: File): Promise<string> => {
    try {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return '';
    }
  };

  const handleFilesSelected = async (files: FileList | null, mediaType: 'image' | 'video') => {
    if (!files || files.length === 0) return;
    setCompressingMedia(true);
    try {
      const rawArr = Array.from(files);
      const processedArr = mediaType === 'image'
        ? await Promise.all(rawArr.map((f) => compressImageFile(f)))
        : rawArr;

      if (propertyId) {
        const form = new FormData();
        processedArr.forEach((f) => form.append('files', f));
        form.append('media_type', mediaType);
        const res = await apiFetch(`/api/properties/${propertyId}/media`, { method: 'POST', body: form });
        const uploaded = Array.isArray(res) ? res : (res?.uploaded || []);
        const dups = Array.isArray(res?.duplicate_media_matches) ? res.duplicate_media_matches : [];
        if (dups.length > 0) setDuplicateMediaAlert((prev) => [...prev, ...dups]);
        setMediaList((prev) => [...prev, ...uploaded]);
      } else {
        const hashes = await Promise.all(processedArr.map((f) => computeFileSha256(f)));
        const validHashes = hashes.filter(Boolean);
        if (validHashes.length > 0) {
          apiFetch('/api/properties/check-duplicate-media', {
            method: 'POST',
            body: JSON.stringify({ file_hashes: validHashes }),
          }).then((r) => {
            if (Array.isArray(r?.matches) && r.matches.length > 0) {
              setDuplicateMediaAlert((prev) => [...prev, ...r.matches]);
            }
          }).catch(() => {});
        }
        const queued = processedArr.map((file, i) => ({
          file,
          media_type: mediaType,
          preview: URL.createObjectURL(file),
          is_cover: pendingFiles.length === 0 && i === 0 && mediaType === 'image',
          file_hash: hashes[i] || '',
        }));
        setPendingFiles((prev) => [...prev, ...queued]);
      }
      markDirty();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر معالجة أو رفع الملفات');
    } finally {
      setCompressingMedia(false);
    }
  };

  const handleSetCoverMedia = async (mediaId: number) => {
    if (propertyId) {
      await apiFetch(`/api/properties/${propertyId}/media/${mediaId}/cover`, { method: 'PUT' }).catch(() => {});
      setMediaList((prev) => prev.map((m) => ({ ...m, is_cover: m.id === mediaId ? 1 : 0 })));
    }
  };

  const handleMoveMedia = async (index: number, dir: -1 | 1, isPending: boolean) => {
    if (isPending) {
      const target = index + dir;
      if (target < 0 || target >= pendingFiles.length) return;
      const next = [...pendingFiles];
      [next[index], next[target]] = [next[target], next[index]];
      setPendingFiles(next);
      return;
    }
    const target = index + dir;
    if (target < 0 || target >= regularMediaList.length) return;
    const nextReg = [...regularMediaList];
    [nextReg[index], nextReg[target]] = [nextReg[target], nextReg[index]];
    const krookis = mediaList.filter((m) => m.media_category === 'floorplan');
    setMediaList([...nextReg, ...krookis]);
    if (propertyId) {
      await apiFetch(`/api/properties/${propertyId}/media/reorder`, {
        method: 'PUT',
        body: JSON.stringify({ order: nextReg.map((m) => m.id) }),
      }).catch(() => {});
    }
  };

  const handleDeleteMedia = async (mediaId: number) => {
    if (!propertyId) return;
    try {
      await apiFetch(`/api/properties/${propertyId}/media/${mediaId}`, { method: 'DELETE' });
      setMediaList((prev) => prev.filter((m) => m.id !== mediaId));
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر حذف الملف');
    }
  };

  const savedKrooki = useMemo(
    () => mediaList.find((m) => m.media_type === 'image' && m.media_category === 'floorplan') || null,
    [mediaList]
  );
  const regularMediaList = useMemo(
    () => mediaList.filter((m) => m.media_category !== 'floorplan'),
    [mediaList]
  );
  const activeKrookiSrc = pendingKrooki?.preview || savedKrooki?.file_path || '';

  const handleKrookiSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setCompressingMedia(true);
    try {
      const compressed = await compressImageFile(files[0]);
      if (propertyId) {
        if (savedKrooki?.id) {
          await apiFetch(`/api/properties/${propertyId}/media/${savedKrooki.id}`, { method: 'DELETE' }).catch(() => {});
        }
        const form = new FormData();
        form.append('files', compressed);
        form.append('media_type', 'image');
        form.append('media_category', 'floorplan');
        const res = await apiFetch(`/api/properties/${propertyId}/media`, { method: 'POST', body: form });
        const uploaded = Array.isArray(res) ? res : (res?.uploaded || []);
        const dups = Array.isArray(res?.duplicate_media_matches) ? res.duplicate_media_matches : [];
        if (dups.length > 0) setDuplicateMediaAlert((prev) => [...prev, ...dups]);
        setMediaList((prev) => [
          ...prev.filter((m) => m.media_category !== 'floorplan'),
          ...uploaded,
        ]);
        setPendingKrooki(null);
      } else {
        const hash = await computeFileSha256(compressed);
        if (hash) {
          apiFetch('/api/properties/check-duplicate-media', {
            method: 'POST',
            body: JSON.stringify({ file_hashes: [hash] }),
          }).then((r) => {
            if (Array.isArray(r?.matches) && r.matches.length > 0) {
              setDuplicateMediaAlert((prev) => [...prev, ...r.matches]);
            }
          }).catch(() => {});
        }
        setPendingKrooki({ file: compressed, preview: URL.createObjectURL(compressed), file_hash: hash });
      }
      markDirty();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر معالجة صورة كروكي العقار');
    } finally {
      setCompressingMedia(false);
    }
  };

  const handleDeleteKrooki = async () => {
    if (pendingKrooki) {
      setPendingKrooki(null);
      markDirty();
    }
    if (savedKrooki?.id) {
      await handleDeleteMedia(savedKrooki.id);
      markDirty();
    }
  };

  // Smart Entry Handlers (Section 7)
  const handleParseWhatsappText = () => {
    if (!smartText.trim()) return;
    // Split multi-property messages by blank lines + numbered/bulleted headers or repeated governorate/type markers
    const chunks = smartText
      .split(/\n\s*\n+(?=(?:.*(?:للبيع|للإيجار|أرض|قسيمة|عمارة|مجمع|شقة|محل|مكتب|عقار)))/)
      .map((c) => c.trim())
      .filter(Boolean);
    const parsedList = (chunks.length > 0 ? chunks : [smartText.trim()]).map((chunk) => ({
      raw: chunk,
      parsed: parseWhatsappOfferText(chunk),
    }));
    setSmartResults(parsedList);
    setSmartNotice(
      parsedList.length > 1
        ? `تم فصل النص إلى ${parsedList.length} عروض مستقلة. اختر العرض المطلوب نقله للمراجعة قبل الحفظ.`
        : 'تم استخراج البيانات المتوفرة للمراجعة. يرجى التأكد من البيانات الناقصة قبل الحفظ.'
    );
  };

  const applyParsedOffer = (item: { raw: string; parsed: any }) => {
    const p = item.parsed?.parsed || item.parsed || {};
    if (p.property_type) setPropertyType(p.property_type);
    if (p.operation_type && ['sale', 'buy', 'rent', 'other', 'exchange'].includes(p.operation_type)) setOperationType(p.operation_type);
    if (p.governorate) setGovernorate(p.governorate);
    if (p.area) setArea(p.area);
    if (p.block) setBlock(p.block);
    if (p.street) setStreet(p.street);
    if (p.plot_number) setPlotNumber(p.plot_number);
    if (p.area_sqm) setAreaSqm(String(p.area_sqm));
    if (p.asking_price) {
      setSaleMethod('limit');
      setAskingPrice(String(Math.round(Number(p.asking_price))));
    }
    if (p.site_nature) setSiteNature(p.site_nature);
    if (Array.isArray(p.property_directions) && p.property_directions.length > 0) setPropertyDirections([p.property_directions[0]]);
    if (p.chalet_row) setChaletRow(p.chalet_row);
    setNotes((prev) => prev || `النص الأصلي:\n${item.raw}`);
    setShowSmartEntry(false);
    markDirty();
  };

  const handleSmartMediaUpload = async (file: File | undefined, kind: 'image' | 'audio') => {
    if (!file) return;
    setSmartMediaLoading(true);
    setSmartNotice('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', kind);
      const res = await apiFetch('/api/properties/smart-parse-media', { method: 'POST', body: fd });
      setSmartNotice(res.message || 'تعذر تحليل الملف حالياً.');
    } catch (err: any) {
      setSmartNotice(err.message || 'تعذر تحليل الملف.');
    } finally {
      setSmartMediaLoading(false);
    }
  };

  const buildPayload = (isDraft: boolean) => ({
    is_draft: isDraft,
    operation_type: operationType,
    property_type: propertyType,
    owner_name_override: ownerName.trim(),
    owner_phone_override: sanitizePhoneInput(ownerPhone),
    source_type: sourceType,
    assigned_agent_id: assignedAgentId ? Number(assignedAgentId) : null,
    assigned_agent_name: selectedAgent?.full_name || '',
    assigned_agent_phone: assignedAgentPhone,
    cooperating_office_id: sourceType === 'cooperating_office' && cooperatingOfficeId ? Number(cooperatingOfficeId) : null,
    coop_broker_name: sourceType === 'cooperating_office' ? coopBrokerName : '',
    coop_broker_phone: sourceType === 'cooperating_office' ? coopBrokerPhone : '',
    external_broker_id: sourceType === 'external_broker' && externalBrokerId ? Number(externalBrokerId) : null,
    external_broker_name: sourceType === 'external_broker' ? (selectedExternalBroker?.full_name || '') : '',
    external_broker_phone: sourceType === 'external_broker' ? externalBrokerPhone : '',
    source_notes: sourceNotes,
    governorate,
    area,
    block,
    street,
    plot_number: plotNumber,
    paci_number: paciNumber,
    map_url: mapUrl,
    address_verified: addressVerified,
    area_sqm: areaSqm ? Number(areaSqm) : null,
    frontage,
    street_width: streetWidth,
    setback,
    land_depth: landDepth,
    site_nature: isUnitType ? '' : siteNature,
    site_nature_details: siteNatureDetails,
    property_directions: propertyDirections,
    chalet_row: propertyType === 'chalet' ? chaletRow : '',
    building_area_sqm: buildingAreaSqm ? Number(buildingAreaSqm) : null,
    housing_system: housingSystem,
    complex_type: complexType,
    has_private_parking: hasPrivateParking === 'نعم',
    private_parking_count: hasPrivateParking === 'نعم' && privateParkingCount ? Number(privateParkingCount) : null,
    floor_number: floorNumber,
    unit_number: unitNumber,
    rental_status: rentalStatus,
    general_specs: {
      floors,
      has_basement: hasBasement === 'يوجد سرداب',
      elevator: hasElevator === 'نعم',
      elevators_count: elevatorsCount,
      building_age: buildingAge,
      parking,
      building_condition: buildingCondition,
      rooms: bedrooms,
      halls,
      bathrooms,
    },
    technical_specs: {
      finishing: buildingCondition,
      ...(operationType === 'exchange' ? {
        exchange_target_type: exchangeTargetType,
        exchange_target_area: exchangeTargetArea,
        exchange_price_diff: exchangePriceDiff,
        exchange_notes: exchangeNotes,
      } : {}),
    },
    custom_fields_json: customFieldValues,
    revenue_mode: isIncomeBuilding ? revenueMode : 'total',
    monthly_income: liveIncome.actualMonthly,
    expected_monthly_income: liveIncome.expectedMonthly,
    income_units: incomeUnits.map((u) => {
      const cat = u.unit_category || '';
      const dbCategory = cat.includes('محل')
        ? 'shop'
        : cat.includes('مكتب')
        ? 'office'
        : cat.includes('أخرى')
        ? 'floor'
        : 'apartment_model';
      return {
        unit_category: dbCategory,
        unit_type: cat,
        model_name: u.model_name || cat || 'وحدة',
        unit_count: Number(u.unit_count) || 1,
        rented_count: Number(u.rented_count) || 0,
        vacant_count: Number(u.vacant_count) || 0,
        monthly_rent: Number(u.monthly_rent) || 0,
        expected_rent: Number(u.expected_rent) || 0,
        notes: u.notes,
      };
    }),
    sale_method: saleMethod,
    rent_period: operationType === 'rent' ? rentPeriod : 'monthly',
    asking_price: ['limit', 'final', 'review'].includes(saleMethod) && askingPrice ? Number(askingPrice) : null,
    current_offer_price: hasOffer === 'نعم' && currentOfferPrice ? Number(currentOfferPrice) : null,
    offer_date: hasOffer === 'نعم' ? offerDate : undefined,
    followup_status: followupStatus,
    sold_price: followupStatus === 'sold' && soldPrice ? Number(soldPrice) : null,
    sold_date: followupStatus === 'sold' ? soldDate : '',
    sold_source: followupStatus === 'sold' ? soldSource : '',
    public_description: typeNotes,
    notes,
  });

  const handleSave = async (isDraft: boolean) => {
    setErrorMsg('');
    setSuccessMsg('');
    const payload = buildPayload(isDraft);
    const { errors, fieldErrors: fe } = validatePropertyFields(payload, { isDraft, allowCustomType: true });

    if (!isDraft) {
      const cleanAgentPhone = normalizeKuwaitPhone(assignedAgentPhone);
      const matchedAgent = agents.find((a) => String(a.id) === assignedAgentId);
      if (!matchedAgent || (cleanAgentPhone.length === 8 && normalizeKuwaitPhone(matchedAgent.phone || '') !== cleanAgentPhone)) {
        fe.assigned_agent_phone = 'رقم الهاتف غير مسجل ضمن موظفي شركة فيلا';
        if (!errors.includes(fe.assigned_agent_phone)) errors.push(fe.assigned_agent_phone);
      }

      if (sourceType === 'cooperating_office') {
        const cleanCoopPhone = normalizeKuwaitPhone(coopBrokerPhone);
        const matchedCoop = officeStaffList.find((p) => p.name === coopBrokerName && normalizeKuwaitPhone(p.phone || '') === cleanCoopPhone);
        if (!selectedOffice || !matchedCoop) {
          fe.coop_broker_phone = 'رقم الهاتف غير مسجل ضمن المكتب العقاري المتعاون المحدد';
          if (!errors.includes(fe.coop_broker_phone)) errors.push(fe.coop_broker_phone);
        }
      }

      if (sourceType === 'external_broker') {
        const cleanExtPhone = normalizeKuwaitPhone(externalBrokerPhone);
        const matchedExt = externalBrokers.find((b) => String(b.id) === externalBrokerId && normalizeKuwaitPhone(b.phone || '') === cleanExtPhone);
        if (!matchedExt) {
          fe.external_broker_phone = 'رقم الهاتف غير مسجل ضمن قائمة المسوقين الخارجيين';
          if (!errors.includes(fe.external_broker_phone)) errors.push(fe.external_broker_phone);
        }
      }
    }

    if (errors.length > 0) {
      setFieldErrors(fe);
      setErrorMsg(errors[0]);
      requestAnimationFrame(() => {
        const firstInvalid = document.querySelector('.border-\\[\\#DC2626\\]') as HTMLElement | null;
        if (firstInvalid) {
          firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
          firstInvalid.focus?.();
        }
      });
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const saved = propertyId
        ? await apiFetch(`/api/properties/${propertyId}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiFetch('/api/properties', { method: 'POST', body: JSON.stringify(payload) });

      const targetId = saved.id || propertyId;
      if (targetId && pendingFiles.length > 0) {
        const uploadedIds: number[] = [];
        let coverId: number | null = null;
        for (const item of pendingFiles) {
          const fd = new FormData();
          fd.append('files', item.file);
          fd.append('media_type', item.media_type);
          const upRes = await apiFetch(`/api/properties/${targetId}/media`, { method: 'POST', body: fd });
          const upArr = Array.isArray(upRes) ? upRes : (upRes?.uploaded || []);
          upArr.forEach((u: any) => {
            uploadedIds.push(u.id);
            if (item.is_cover && !coverId && u.media_type === 'image') coverId = u.id;
          });
        }
        if (coverId) {
          await apiFetch(`/api/properties/${targetId}/media/${coverId}/cover`, { method: 'PUT' }).catch(() => {});
        }
        if (uploadedIds.length > 1) {
          await apiFetch(`/api/properties/${targetId}/media/reorder`, {
            method: 'PUT',
            body: JSON.stringify({ order: uploadedIds }),
          }).catch(() => {});
        }
        setPendingFiles([]);
      }
      if (targetId && pendingKrooki) {
        if (savedKrooki?.id) {
          await apiFetch(`/api/properties/${targetId}/media/${savedKrooki.id}`, { method: 'DELETE' }).catch(() => {});
        }
        const kfd = new FormData();
        kfd.append('files', pendingKrooki.file);
        kfd.append('media_type', 'image');
        kfd.append('media_category', 'floorplan');
        const kRes = await apiFetch(`/api/properties/${targetId}/media`, { method: 'POST', body: kfd });
        const uploadedKrooki = Array.isArray(kRes) ? kRes : (kRes?.uploaded || []);
        setMediaList((prev) => [
          ...prev.filter((m) => m.media_category !== 'floorplan'),
          ...uploadedKrooki,
        ]);
        setPendingKrooki(null);
      }

      if (saved.property_code) setPropertyCode(saved.property_code);
      setIsDirty(false);
      setCopiedCode(false);
      setSuccessMsg(isDraft ? 'تم حفظ العقار كمسودة بنجاح' : `تم حفظ العقار بنجاح (${saved.property_code || propertyCode || 'معتمد'})`);
      setSaveConfirmation({
        id: Number(targetId),
        property_code: saved.property_code || propertyCode || (isDraft ? 'مسودة بدون رمز' : ''),
        type_label: currentTypeObj?.label || propertyType,
        area: area || '—',
        governorate: governorate || '',
        is_draft: isDraft,
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'حدث خطأ أثناء حفظ العقار');
    } finally {
      setSaving(false);
    }
  };

  const previewPropertyObj = {
    ...buildPayload(false),
    owner_name_override: '',
    owner_phone_override: '',
    id: propertyId || undefined,
    property_code: propertyCode || 'معاينة',
    property_type_name: currentTypeObj?.label,
    assigned_agent_phone: assignedAgentPhone || coopBrokerPhone || externalBrokerPhone || companySettings.company_phone,
    created_by_name: createdByName,
    annual_income: liveIncome.actualAnnual,
    roi_percent: liveIncome.actualRoi || 0,
    media: [
      ...regularMediaList,
      ...pendingFiles.map((pf, idx) => ({ id: -100 - idx, media_type: pf.media_type, media_category: 'photo', file_path: pf.preview })),
      ...(activeKrookiSrc
        ? [{ id: savedKrooki?.id || -999, media_type: 'image', media_category: 'floorplan', file_path: activeKrookiSrc }]
        : []),
    ],
  };

  if (loading) {
    return <div className="p-10 text-center text-[#142840] font-bold">جاري تحميل بيانات العقار...</div>;
  }

  return (
    <div className="space-y-4 pb-10" dir="rtl">
      {/* Sticky Top Row: Navy Header + Fixed Property Types Bar */}
      <div className="sticky top-0 z-30 bg-white rounded-2xl border border-[#CDD5E0] shadow-sm overflow-hidden">
        <div className="bg-[#142840] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#D4AD58]">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#D4AD58] to-[#F3D78D] text-[#142840] inline-flex items-center justify-center font-black">
              <Plus className="w-4 h-4" />
            </span>
            <h1 className="text-base font-black text-white">
              {propertyId ? `ملف العقار ${propertyCode || `#${propertyId}`}` : 'إدخال بيانات عقار جديد'}
            </h1>
            {propertyCode && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#F3D78D] text-[#142840] text-xs font-black">{propertyCode}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSmartEntry(!showSmartEntry)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              الإدخال الذكي للعقارات
            </button>
          </div>
        </div>

        <div className="p-3 grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-9 gap-2">
          {activeTypeCards.map((t) => {
            const active = propertyType === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => { setPropertyType(t.value); markDirty(); }}
                className={`relative flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border-2 text-xs font-extrabold transition cursor-pointer ${
                  active
                    ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58] shadow-sm'
                    : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'
                }`}
              >
                {active && (
                  <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-[#D4AD58] text-[#142840] inline-flex items-center justify-center">
                    <Check className="w-3 h-3" />
                  </span>
                )}
                <span className={active ? 'text-[#D4AD58]' : 'text-[#142840]'}>
                  {TYPE_ICON_MAP[t.icon_name] || <Building2 className="w-5 h-5" />}
                </span>
                <span className="text-center leading-tight">{t.label}</span>
              </button>
            );
          })}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowTypeBuilder(true)}
              className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border-2 border-dashed border-[#D4AD58] bg-[#F3D78D]/20 text-[#142840] hover:bg-[#F3D78D]/40 text-xs font-extrabold transition cursor-pointer"
            >
              <Plus className="w-5 h-5 text-[#D4AD58]" />
              <span className="text-center leading-tight">إضافة نوع عقار جديد</span>
            </button>
          )}
        </div>
      </div>

      {/* Section 7: Smart Entry Panel */}
      {showSmartEntry && (
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D4AD58]" />
              الإدخال الذكي للعقارات
            </span>
            <button type="button" onClick={() => setShowSmartEntry(false)} className="text-slate-300 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'whatsapp', label: '1. الإدخال من رسالة واتساب', icon: <MessageCircle className="w-4 h-4" /> },
                { id: 'image', label: '2. الإدخال من صورة إعلان عقاري', icon: <Camera className="w-4 h-4" /> },
                { id: 'audio', label: '3. الإدخال من رسالة صوتية', icon: <Mic className="w-4 h-4" /> },
              ].map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => { setSmartTab(tb.id as any); setSmartNotice(''); }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    smartTab === tb.id ? 'bg-[#142840] text-[#F3D78D] border-[#142840]' : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0]'
                  }`}
                >
                  {tb.icon}
                  {tb.label}
                </button>
              ))}
            </div>

            {smartTab === 'whatsapp' && (
              <div className="space-y-2.5">
                <textarea
                  rows={4}
                  value={smartText}
                  onChange={(e) => setSmartText(e.target.value)}
                  placeholder="ألصق نص رسالة الواتساب هنا (يدعم اللهجة الكويتية وفصل أكثر من عقار للمراجعة قبل الحفظ)..."
                  className={INPUT_CLS}
                />
                <button
                  type="button"
                  onClick={handleParseWhatsappText}
                  className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-extrabold cursor-pointer"
                >
                  تحليل الرسالة وتعبئة الحقول للمراجعة
                </button>
                {smartResults.length > 0 && (
                  <div className="space-y-2 pt-2">
                    {smartResults.map((res, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <strong>عرض #{idx + 1}:</strong>{' '}
                          {[res.parsed.governorate, res.parsed.area, res.parsed.block ? `ق${res.parsed.block}` : '', res.parsed.area_sqm ? `${res.parsed.area_sqm} م²` : '', res.parsed.asking_price ? `${Number(res.parsed.asking_price).toLocaleString('en-US')} د.ك` : '']
                            .filter(Boolean).join(' • ') || 'بيانات أولية'}
                        </div>
                        <button
                          type="button"
                          onClick={() => applyParsedOffer(res)}
                          className="px-3 py-1 rounded-lg bg-[#237B3B] text-white font-bold cursor-pointer"
                        >
                          نقل للمراجعة في النموذج
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {smartTab === 'image' && (
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-xs font-bold cursor-pointer">
                  <Camera className="w-4 h-4 text-[#142840]" />
                  {smartMediaLoading ? 'جاري التحليل...' : 'إرفاق صورة إعلان عقاري'}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => handleSmartMediaUpload(e.target.files?.[0], 'image')} />
                </label>
              </div>
            )}

            {smartTab === 'audio' && (
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-xs font-bold cursor-pointer">
                  <Mic className="w-4 h-4 text-[#142840]" />
                  {smartMediaLoading ? 'جاري التحليل...' : 'إرفاق رسالة صوتية'}
                  <input type="file" accept="audio/*" className="hidden" onChange={(e) => handleSmartMediaUpload(e.target.files?.[0], 'audio')} />
                </label>
              </div>
            )}

            {smartNotice && (
              <div className="p-2.5 rounded-xl bg-[#F3D78D]/30 border border-[#D4AD58] text-[#142840] text-xs font-bold">
                {smartNotice}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Alerts: Errors / Success / Duplicate / Illogical */}
      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-[#DC2626] text-[#DC2626] text-sm font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-[#E0F1DF] border border-[#237B3B] text-[#237B3B] text-sm font-bold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {duplicateAlert.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-red-50 border-2 border-[#DC2626] text-[#142840] text-xs space-y-1.5">
          <div className="font-extrabold text-[#DC2626] flex items-center gap-1.5 text-sm">
            <ShieldAlert className="w-4 h-4" />
            <span>تنبيه: يوجد عقار مسجل مسبقاً بنفس العنوان</span>
          </div>
          {duplicateAlert.map((d) => (
            <div key={d.id} className="bg-white border border-red-200 rounded-xl px-3 py-2 flex flex-wrap justify-between gap-2">
              <span>
                <strong>{d.property_code || `مسودة #${d.id}`}</strong> — {d.governorate} / {d.area}
                {d.block ? ` ق${d.block}` : ''}{d.plot_number ? ` رقم ${d.plot_number}` : ''}
                {d.unit_number ? ` وحدة ${d.unit_number}` : ''}
              </span>
              <span>المسؤول: <strong>{d.created_by_name || 'غير محدد'}</strong></span>
            </div>
          ))}
        </div>
      )}
      {illogicalWarnings.map((w, i) => (
        <div key={i} className="p-3.5 rounded-2xl bg-[#F3D78D]/30 border border-[#D4AD58] text-[#142840] text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[#D4AD58] shrink-0" />
          <span>{w}</span>
        </div>
      ))}

      {/* Operation Type (نوع العملية) - Directly below Property Types row and before Source Group */}
      <div className={CARD_CLS}>
        <div className="p-3.5 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-black text-[#142840] ml-2">نوع العملية:</span>
            <div className="grid grid-cols-3 gap-2.5 flex-1">
              {[
                { value: 'sale', label: 'بيع' },
                { value: 'exchange', label: 'بدل' },
                { value: 'rent', label: 'إيجار' },
                ...(propertyId && operationType === 'buy' ? [{ value: 'buy', label: 'شراء (سجل سابق)' }] : []),
              ].map((op) => {
                const selected = operationType === op.value;
                return (
                  <label
                    key={op.value}
                    className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl border-2 text-xs font-extrabold cursor-pointer transition ${
                      selected
                        ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58] shadow-xs'
                        : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0] hover:border-[#D4AD58]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="operation_type"
                      checked={selected}
                      onChange={() => { setOperationType(op.value as any); markDirty(); }}
                      className="accent-[#D4AD58]"
                    />
                    <span>{op.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {operationType === 'exchange' && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 pt-2 border-t border-[#CDD5E0] bg-[#FFFDF7] p-3 rounded-xl">
              <div>
                <label className="block text-[11px] font-black text-[#142840] mb-1">نوع العقار المطلوب للبدل</label>
                <select
                  value={exchangeTargetType}
                  onChange={(e) => { setExchangeTargetType(e.target.value); markDirty(); }}
                  className={INPUT_CLS}
                >
                  <option value="">اختر نوع العقار المطلوب...</option>
                  {PROPERTY_TYPES.map((t: any) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-black text-[#142840] mb-1">المنطقة المطلوبة للبدل</label>
                <select
                  value={exchangeTargetArea}
                  onChange={(e) => { setExchangeTargetArea(e.target.value); markDirty(); }}
                  className={INPUT_CLS}
                >
                  <option value="">اختر المنطقة المطلوبة...</option>
                  {Object.entries(KUWAIT_LOCATIONS).map(([gov, areas]) => (
                    <optgroup key={gov} label={gov}>
                      {(areas as string[]).map((a) => <option key={a} value={a}>{a}</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-black text-[#142840] mb-1">فرق السعر إن وجد (د.ك)</label>
                <input
                  value={exchangePriceDiff}
                  onChange={(e) => { setExchangePriceDiff(formatAmountInput(e.target.value)); markDirty(); }}
                  placeholder="مثال: 50,000"
                  className={INPUT_CLS}
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-[11px] font-black text-[#142840] mb-1">ملاحظات البدل</label>
                <input
                  value={exchangeNotes}
                  onChange={(e) => { setExchangeNotes(e.target.value); markDirty(); }}
                  placeholder="تفاصيل أو شروط البدل..."
                  className={INPUT_CLS}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Core Group 1: بيانات مالك العقار (Confidential - Internal Only) */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_NAVY}>
          <span className="font-extrabold text-sm flex items-center gap-2">
            <User className="w-4 h-4 text-[#D4AD58]" />
            بيانات مالك العقار
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 text-[#F3D78D] text-[11px] font-bold">
            <Lock className="w-3 h-3 text-[#D4AD58]" />
            سري — للاستخدام الداخلي فقط (لا يظهر في المشاركة أو PDF)
          </span>
        </div>
        <div className="p-4">
          {ownerDetailsHidden ? (
            <div className="p-3 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-xs font-bold text-[#142840] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#D4AD58]" />
              <span>بيانات مالك العقار محمية ومخفية حسب صلاحيات حسابك.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLS}>اسم مالك العقار</label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => { setOwnerName(e.target.value); markDirty(); }}
                  placeholder="الاسم الكامل للمالك"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم هاتف مالك العقار (8 أرقام)</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={8}
                  value={ownerPhone}
                  onChange={(e) => {
                    const hasBad = hasInvalidPhoneChars(e.target.value);
                    const clean = sanitizePhoneInput(e.target.value);
                    setOwnerPhone(clean);
                    setFieldErrors((prev) => ({
                      ...prev,
                      owner_phone: (hasBad || (clean.length > 0 && !isValidPhone(clean))) ? KUWAIT_PHONE_ERROR_MSG : '',
                    }));
                    markDirty();
                  }}
                  placeholder="8 أرقام (اختياري)"
                  className={`${INPUT_CLS} font-mono ${fieldErrors.owner_phone ? 'border-[#DC2626]' : ''}`}
                  dir="ltr"
                />
                {fieldErrors.owner_phone && (
                  <p className="text-[11px] font-bold text-[#DC2626] mt-1">{fieldErrors.owner_phone}</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Core Groups 2 & 3 Side-by-Side (مصدر العقار & عنوان العقار) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Group 1: مصدر العقار */}
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[#D4AD58]" />
              مصدر العقار
            </span>
          </div>
          <div className="p-4 space-y-3">
            {/* أولاً: الموظف المسؤول عن العقار (إلزامي لجميع العقارات) */}
            <div className="bg-[#FBF9F5] border border-[#CDD5E0] rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#142840]">الموظف المسؤول عن العقار (شركة فيلا) *</span>
                {Boolean(propertyId) && !isAdmin && (
                  <span className="text-[10px] font-bold text-slate-500">تغيير الموظف المسؤول متاح للمدير فقط</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>اسم الموظف المسؤول *</label>
                  <select
                    value={assignedAgentId}
                    disabled={Boolean(propertyId) && !isAdmin}
                    onChange={(e) => {
                      const id = e.target.value;
                      setAssignedAgentId(id);
                      const ag = agents.find((a) => String(a.id) === id);
                      setAssignedAgentPhone(normalizeKuwaitPhone(ag?.phone || ''));
                      setFieldErrors((prev) => ({ ...prev, assigned_agent_id: '', assigned_agent_phone: '' }));
                      markDirty();
                    }}
                    className={`${INPUT_CLS} ${fieldErrors.assigned_agent_id ? 'border-[#DC2626]' : ''} disabled:bg-slate-100 disabled:cursor-not-allowed`}
                  >
                    <option value="">اختر الموظف...</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>{a.full_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>رقم هاتف الموظف المسؤول * (8 أرقام)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={8}
                    value={assignedAgentPhone}
                    disabled={Boolean(propertyId) && !isAdmin}
                    onChange={(e) => handleDirectPhoneChange(e.target.value)}
                    placeholder="أدخل الرقم أو اختر الاسم"
                    className={`${INPUT_CLS} font-mono ${fieldErrors.assigned_agent_phone ? 'border-[#DC2626]' : ''} disabled:bg-slate-100 disabled:cursor-not-allowed`}
                    dir="ltr"
                  />
                  {fieldErrors.assigned_agent_phone && (
                    <p className="text-[11px] font-bold text-[#DC2626] mt-1">{fieldErrors.assigned_agent_phone}</p>
                  )}
                </div>
              </div>
            </div>

            {/* ثانياً: نوع مصدر العقار (مباشر / غير مباشر) */}
            <div>
              <label className={LABEL_CLS}>نوع مصدر العقار *</label>
              <div className="grid grid-cols-2 gap-2">
                <label
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                    sourceType === 'direct_office'
                      ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]'
                      : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0]'
                  }`}
                >
                  <input
                    type="radio"
                    name="source_mode"
                    checked={sourceType === 'direct_office'}
                    onChange={() => {
                      setSourceType('direct_office');
                      setCooperatingOfficeId('');
                      setCoopBrokerName('');
                      setCoopBrokerPhone('');
                      setExternalBrokerId('');
                      setExternalBrokerPhone('');
                      markDirty();
                    }}
                    className="accent-[#D4AD58]"
                  />
                  <span>مباشر</span>
                </label>
                <label
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                    sourceType !== 'direct_office'
                      ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]'
                      : 'bg-[#F3F4F6] text-[#142840] border-[#CDD5E0]'
                  }`}
                >
                  <input
                    type="radio"
                    name="source_mode"
                    checked={sourceType !== 'direct_office'}
                    onChange={() => {
                      if (sourceType === 'direct_office') {
                        setSourceType('cooperating_office');
                      }
                      markDirty();
                    }}
                    className="accent-[#D4AD58]"
                  />
                  <span>غير مباشر</span>
                </label>
              </div>
            </div>

            {sourceType === 'direct_office' && (
              <div className="text-[11px] font-bold text-[#142840] bg-[#F3F4F6] border border-[#CDD5E0] rounded-xl px-3 py-2">
                مصدر مباشر عن طريق موظف شركة فيلا المسؤول المحدد أعلاه.
              </div>
            )}

            {sourceType !== 'direct_office' && (
              <div className="space-y-3 border border-[#CDD5E0] rounded-xl p-3 bg-[#FBF9F5]">
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: 'cooperating_office', label: 'مكتب عقاري متعاون' },
                    { value: 'external_broker', label: 'مسوق عقاري خارجي' },
                  ].map((opt) => (
                    <label
                      key={opt.value}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                        sourceType === opt.value
                          ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]'
                          : 'bg-white text-[#142840] border-[#CDD5E0]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="indirect_source_type"
                        checked={sourceType === opt.value}
                        onChange={() => {
                          const next = opt.value as any;
                          setSourceType(next);
                          if (next !== 'cooperating_office') {
                            setCooperatingOfficeId('');
                            setCoopBrokerName('');
                            setCoopBrokerPhone('');
                          }
                          if (next !== 'external_broker') {
                            setExternalBrokerId('');
                            setExternalBrokerPhone('');
                          }
                          markDirty();
                        }}
                        className="accent-[#D4AD58]"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>

                {sourceType === 'cooperating_office' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className={LABEL_CLS}>اسم المكتب العقاري *</label>
                      <div className="flex gap-1.5">
                        <select
                          value={cooperatingOfficeId}
                          onChange={(e) => {
                            setCooperatingOfficeId(e.target.value);
                            setCoopBrokerName('');
                            setCoopBrokerPhone('');
                            markDirty();
                          }}
                          className={`${INPUT_CLS} flex-1 ${fieldErrors.cooperating_office_id ? 'border-[#DC2626]' : ''}`}
                        >
                          <option value="">اختر المكتب...</option>
                          {offices.filter((o) => o.is_active !== 0 && o.is_active !== false).map((o) => (
                            <option key={o.id} value={o.id}>{o.office_name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setQuickOfficeModal({ open: true, office_name: '', employee_name: '', phone: '', err: '', saving: false })}
                          className="px-2.5 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black text-xs cursor-pointer shrink-0"
                          title="إضافة مكتب عقاري جديد"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className={LABEL_CLS}>اسم الموظف التابع للمكتب *</label>
                      <div className="flex gap-1.5">
                        <select
                          disabled={!cooperatingOfficeId}
                          value={coopBrokerName}
                          onChange={(e) => {
                            const person = officeStaffList.find((p) => p.name === e.target.value);
                            setCoopBrokerName(e.target.value);
                            setCoopBrokerPhone(person?.phone || '');
                            markDirty();
                          }}
                          className={`${INPUT_CLS} flex-1 ${fieldErrors.coop_broker_name ? 'border-[#DC2626]' : ''}`}
                        >
                          <option value="">{cooperatingOfficeId ? 'اختر الموظف...' : 'اختر المكتب أولاً'}</option>
                          {officeStaffList.map((p, i) => (
                            <option key={i} value={p.name}>{p.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!cooperatingOfficeId}
                          onClick={() => setQuickMemberModal({ open: true, employee_name: '', phone: '', err: '', saving: false })}
                          className="px-2.5 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black text-xs cursor-pointer disabled:opacity-40 shrink-0"
                          title="إضافة موظف للمكتب المحدد"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className={LABEL_CLS}>رقم هاتف الشخص * (8 أرقام)</label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={8}
                        value={coopBrokerPhone}
                        onChange={(e) => handleCoopPhoneChange(e.target.value)}
                        placeholder="8 أرقام"
                        className={`${INPUT_CLS} font-mono ${fieldErrors.coop_broker_phone ? 'border-[#DC2626]' : ''}`}
                        dir="ltr"
                      />
                      {fieldErrors.coop_broker_phone && (
                        <p className="text-[11px] font-bold text-[#DC2626] mt-1">{fieldErrors.coop_broker_phone}</p>
                      )}
                    </div>
                  </div>
                )}

                {sourceType === 'external_broker' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={LABEL_CLS}>اسم المسوق الخارجي *</label>
                      <div className="flex gap-1.5">
                        <select
                          value={externalBrokerId}
                          onChange={(e) => {
                            const id = e.target.value;
                            setExternalBrokerId(id);
                            const br = externalBrokers.find((b) => String(b.id) === id);
                            setExternalBrokerPhone(br?.phone || '');
                            markDirty();
                          }}
                          className={`${INPUT_CLS} flex-1 ${fieldErrors.external_broker_id ? 'border-[#DC2626]' : ''}`}
                        >
                          <option value="">اختر المسوق...</option>
                          {externalBrokers.filter((b) => b.is_active !== 0 && b.is_active !== false).map((b) => (
                            <option key={b.id} value={b.id}>{b.full_name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setQuickBrokerModal({ open: true, full_name: '', phone: '', err: '', saving: false })}
                          className="px-2.5 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black text-xs cursor-pointer shrink-0"
                          title="إضافة مسوق خارجي جديد"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className={LABEL_CLS}>رقم هاتف المسوق الخارجي * (8 أرقام)</label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={8}
                        value={externalBrokerPhone}
                        onChange={(e) => handleExternalPhoneChange(e.target.value)}
                        placeholder="8 أرقام"
                        className={`${INPUT_CLS} font-mono ${fieldErrors.external_broker_phone ? 'border-[#DC2626]' : ''}`}
                        dir="ltr"
                      />
                      {fieldErrors.external_broker_phone && (
                        <p className="text-[11px] font-bold text-[#DC2626] mt-1">{fieldErrors.external_broker_phone}</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className={LABEL_CLS}>ملاحظات المصدر</label>
              <textarea
                rows={2}
                value={sourceNotes}
                onChange={(e) => { setSourceNotes(e.target.value); markDirty(); }}
                placeholder="ملاحظات داخلية تخص مصدر العقار..."
                className={INPUT_CLS}
              />
            </div>
          </div>
        </div>

        {/* Group 2: عنوان العقار */}
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#D4AD58]" />
              عنوان العقار
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              addressVerified ? 'bg-[#E0F1DF] text-[#237B3B]' : 'bg-white/15 text-[#F3D78D]'
            }`}>
              {addressVerified ? '✓ تم التحقق (Kuwait Finder)' : 'إدخال يدوي'}
            </span>
          </div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label className={LABEL_CLS}>المحافظة *</label>
                <select
                  value={governorate}
                  onChange={(e) => {
                    const nextGov = e.target.value;
                    setGovernorate(nextGov);
                    const validAreas = (KUWAIT_LOCATIONS as any)[nextGov] || [];
                    if (area && !validAreas.includes(area) && !isCustomArea) setArea('');
                    setAddressVerified(false);
                    markDirty();
                  }}
                  className={`${INPUT_CLS} ${fieldErrors.governorate ? 'border-[#DC2626]' : ''}`}
                >
                  <option value="">اختر...</option>
                  {GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>المنطقة *</label>
                <select
                  value={isCustomArea ? '__other__' : area}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__other__') {
                      setIsCustomArea(true);
                      setArea('');
                    } else {
                      setIsCustomArea(false);
                      setArea(val);
                      for (const [g, list] of Object.entries(KUWAIT_LOCATIONS)) {
                        if ((list as string[]).includes(val)) {
                          setGovernorate(g);
                          break;
                        }
                      }
                    }
                    setAddressVerified(false);
                    markDirty();
                  }}
                  className={`${INPUT_CLS} ${fieldErrors.area ? 'border-[#DC2626]' : ''}`}
                >
                  <option value="">اختر...</option>
                  {(governorate
                    ? ((KUWAIT_LOCATIONS as any)[governorate] || [])
                    : Object.values(KUWAIT_LOCATIONS).flat()
                  ).map((ar: string) => (
                    <option key={ar} value={ar}>{ar}</option>
                  ))}
                  <option value="__other__">أخرى (إضافة منطقة)</option>
                </select>
                {isCustomArea && (
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => {
                      const typed = e.target.value;
                      setArea(typed);
                      for (const [g, list] of Object.entries(KUWAIT_LOCATIONS)) {
                        if ((list as string[]).includes(typed.trim())) {
                          setGovernorate(g);
                          break;
                        }
                      }
                      markDirty();
                    }}
                    placeholder="اكتب اسم المنطقة..."
                    className={`${INPUT_CLS} mt-1.5 ${fieldErrors.area ? 'border-[#DC2626]' : ''}`}
                  />
                )}
              </div>
              <div>
                <label className={LABEL_CLS}>القطعة *</label>
                <input
                  type="text"
                  value={block}
                  onChange={(e) => { setBlock(e.target.value); markDirty(); }}
                  className={`${INPUT_CLS} ${fieldErrors.block ? 'border-[#DC2626]' : ''}`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>الشارع *</label>
                <input
                  type="text"
                  value={street}
                  onChange={(e) => { setStreet(e.target.value); markDirty(); }}
                  className={`${INPUT_CLS} ${fieldErrors.street ? 'border-[#DC2626]' : ''}`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم العقار *</label>
                <input
                  type="text"
                  value={plotNumber}
                  onChange={(e) => { setPlotNumber(e.target.value); markDirty(); }}
                  className={`${INPUT_CLS} ${fieldErrors.plot_number ? 'border-[#DC2626]' : ''}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
              <div>
                <label className={LABEL_CLS}>الرقم الآلي للعنوان</label>
                <div className="flex gap-1.5">
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={8}
                    value={paciNumber}
                    onChange={(e) => { setPaciNumber(sanitizePhoneInput(e.target.value)); markDirty(); }}
                    placeholder="8 أرقام"
                    className={`${INPUT_CLS} font-mono`}
                    dir="ltr"
                  />
                  <button
                    type="button"
                    disabled={kuwaitFinderLoading}
                    onClick={handleKuwaitFinderLookup}
                    className="px-3 py-2 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-bold shrink-0 cursor-pointer"
                  >
                    {kuwaitFinderLoading ? '...' : 'جلب'}
                  </button>
                </div>
              </div>
              <div>
                <label className={LABEL_CLS}>الإحداثيات الجغرافية / رابط الموقع</label>
                <input
                  type="text"
                  value={mapUrl}
                  onChange={(e) => { setMapUrl(e.target.value); markDirty(); }}
                  placeholder="29.3759, 47.9774 أو رابط"
                  className={INPUT_CLS}
                  dir="ltr"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleOpenKuwaitFinder}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#CDD5E0]/50 border border-[#CDD5E0] text-[#142840] text-xs font-bold cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#D4AD58]" />
                Kuwait Finder
              </button>
              <button
                type="button"
                onClick={handleOpenGoogleMaps}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#CDD5E0]/50 border border-[#CDD5E0] text-[#142840] text-xs font-bold cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-[#D4AD58]" />
                Google Maps
              </button>
            </div>

            {kuwaitFinderMsg && (
              <div className="p-2 rounded-xl bg-[#F3D78D]/30 border border-[#D4AD58] text-[#142840] text-xs font-bold">
                {kuwaitFinderMsg}
              </div>
            )}

            {parsedMapCoords && (
              <div className="rounded-xl overflow-hidden border border-[#CDD5E0] bg-[#F3F4F6]">
                <div className="px-3 py-1 bg-[#142840] text-[#F3D78D] text-[11px] font-bold flex items-center justify-between">
                  <span>معاينة موقع العقار على الخريطة</span>
                  <span className="font-mono" dir="ltr">{parsedMapCoords.lat.toFixed(5)}, {parsedMapCoords.lng.toFixed(5)}</span>
                </div>
                <iframe
                  title="معاينة الخريطة"
                  src={`https://www.openstreetmap.org/export/embed.html?bbox=${parsedMapCoords.lng - 0.006}%2C${parsedMapCoords.lat - 0.004}%2C${parsedMapCoords.lng + 0.006}%2C${parsedMapCoords.lat + 0.004}&layer=mapnik&marker=${parsedMapCoords.lat}%2C${parsedMapCoords.lng}`}
                  className="w-full h-36 border-0"
                  loading="lazy"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Core Group 3 & Group 4 Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Group 3: موقع العقار */}
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#D4AD58]" />
              موقع العقار
            </span>
          </div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className={LABEL_CLS}>
                  {propertyType === 'ownership_apartment'
                    ? 'مساحة الشقة (م²) *'
                    : isUnitType
                    ? 'مساحة الوحدة (م²) *'
                    : 'المساحة (م²) *'}
                </label>
                <input
                  type="number"
                  value={areaSqm}
                  onChange={(e) => { setAreaSqm(e.target.value); markDirty(); }}
                  placeholder="مثال: 400"
                  className={`${INPUT_CLS} ${fieldErrors.area_sqm ? 'border-[#DC2626]' : ''}`}
                />
              </div>
              {!isUnitType && (
                <>
                  <div>
                    <label className={LABEL_CLS}>طول الواجهة (م)</label>
                    <input
                      type="text"
                      value={frontage}
                      onChange={(e) => { setFrontage(e.target.value); markDirty(); }}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>العمق (م)</label>
                    <input
                      type="text"
                      value={landDepth}
                      onChange={(e) => { setLandDepth(e.target.value); markDirty(); }}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>طبيعة موقع العقار</label>
                    <select
                      value={siteNature}
                      onChange={(e) => { setSiteNature(e.target.value); markDirty(); }}
                      className={INPUT_CLS}
                    >
                      <option value="">اختر...</option>
                      {siteNatures.map((sn) => <option key={sn} value={sn}>{sn}</option>)}
                    </select>
                  </div>
                </>
              )}
              <div>
                <label className={LABEL_CLS}>عرض الشارع (م)</label>
                <input
                  type="text"
                  value={streetWidth}
                  onChange={(e) => { setStreetWidth(e.target.value); markDirty(); }}
                  placeholder="اختياري"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>الارتداد (م)</label>
                <input
                  type="text"
                  value={setback}
                  onChange={(e) => { setSetback(e.target.value); markDirty(); }}
                  placeholder="اختياري"
                  className={INPUT_CLS}
                />
              </div>
              {propertyType === 'chalet' && (
                <div>
                  <label className={LABEL_CLS}>صف الشالية</label>
                  <select
                    value={chaletRow}
                    onChange={(e) => { setChaletRow(e.target.value); markDirty(); }}
                    className={INPUT_CLS}
                  >
                    <option value="">اختر...</option>
                    <option value="صف أول">صف أول</option>
                    <option value="صف ثاني">صف ثاني</option>
                  </select>
                </div>
              )}
            </div>
            {areaMismatchWarning && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>{areaMismatchWarning}</span>
              </div>
            )}
            <div>
              <label className={LABEL_CLS}>واجهات العقار</label>
              <div className="grid grid-cols-4 gap-2">
                {PROPERTY_DIRECTIONS.map((dir) => {
                  const checked = propertyDirections.includes(dir);
                  return (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => {
                        setPropertyDirections(checked ? [] : [dir]);
                        markDirty();
                      }}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                        checked
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-500 shadow-xs'
                          : 'bg-white text-[#142840] border-[#CDD5E0] hover:bg-slate-50'
                      }`}
                    >
                      {checked && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                      <span>{dir}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className={LABEL_CLS}>
                {siteNature === 'أخرى' ? 'وصف الموقع (أخرى) *' : 'ملاحظات الموقع'}
              </label>
              <input
                type="text"
                value={siteNatureDetails}
                onChange={(e) => { setSiteNatureDetails(e.target.value); markDirty(); }}
                placeholder={siteNature === 'أخرى' ? 'اكتب وصف موقع العقار...' : 'ملاحظات حول الموقع والارتداد...'}
                className={INPUT_CLS}
              />
            </div>
          </div>
        </div>

        {/* Group 4: السعر */}
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#D4AD58]" />
              السعر
            </span>
          </div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLS}>طريقة العرض</label>
                <select
                  value={saleMethod}
                  onChange={(e) => { setSaleMethod(e.target.value as any); markDirty(); }}
                  className={INPUT_CLS}
                >
                  {SALE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              {operationType === 'rent' && (
                <div>
                  <label className={LABEL_CLS}>وحدة الإيجار</label>
                  <select
                    value={rentPeriod}
                    onChange={(e) => { setRentPeriod(e.target.value as any); markDirty(); }}
                    className={INPUT_CLS}
                  >
                    <option value="monthly">شهري</option>
                    <option value="yearly">سنوي</option>
                  </select>
                </div>
              )}
              {['limit', 'final', 'review'].includes(saleMethod) && (
                <div>
                  <label className={LABEL_CLS}>المبلغ (د.ك)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatAmountInput(askingPrice)}
                    onChange={(e) => { setAskingPrice(sanitizeWholeAmountInput(e.target.value)); markDirty(); }}
                    placeholder="0"
                    className={`${INPUT_CLS} font-mono`}
                    dir="ltr"
                  />
                  {pricePerSqm !== null && (
                    <p className="text-[11px] font-bold text-[#237B3B] mt-1">
                      سعر المتر المربع: {pricePerSqm.toLocaleString('en-US')} د.ك / م²
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end bg-[#F3F4F6] p-3 rounded-xl border border-[#CDD5E0]">
              <div>
                <label className={LABEL_CLS}>مسيوم</label>
                <select
                  value={hasOffer}
                  onChange={(e) => {
                    const ans = e.target.value as 'نعم' | 'لا';
                    setHasOffer(ans);
                    if (ans === 'لا') setCurrentOfferPrice('');
                    markDirty();
                  }}
                  className={INPUT_CLS}
                >
                  <option value="لا">لا</option>
                  <option value="نعم">نعم</option>
                </select>
              </div>
              {hasOffer === 'نعم' && (
                <>
                  <div>
                    <label className={LABEL_CLS}>مبلغ السوم (د.ك)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatAmountInput(currentOfferPrice)}
                      onChange={(e) => { setCurrentOfferPrice(sanitizeWholeAmountInput(e.target.value)); markDirty(); }}
                      className={`${INPUT_CLS} font-mono`}
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>تاريخ السوم</label>
                    <input
                      type="date"
                      value={offerDate}
                      onChange={(e) => { setOfferDate(e.target.value); markDirty(); }}
                      className={INPUT_CLS}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Core Group 5: صور وفيديوهات العقار (اختياري) */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_NAVY}>
          <span className="font-extrabold text-sm flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#D4AD58]" />
            صور وفيديوهات العقار (اختياري)
          </span>
          {compressingMedia && <span className="text-xs text-[#F3D78D]">جاري ضغط الصور...</span>}
        </div>
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap gap-2.5">
            <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-extrabold cursor-pointer">
              <ImageIcon className="w-4 h-4 text-[#D4AD58]" />
              إضافة صور (يتم الضغط تلقائياً)
              <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => handleFilesSelected(e.target.files, 'image')} />
            </label>
            <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-[#142840] text-xs font-extrabold cursor-pointer">
              <Video className="w-4 h-4 text-[#D4AD58]" />
              إضافة فيديو
              <input type="file" multiple accept="video/*" className="hidden" onChange={(e) => handleFilesSelected(e.target.files, 'video')} />
            </label>
            <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F3F4F6] border border-[#CDD5E0] text-[#142840] text-xs font-extrabold cursor-pointer">
              <MapIcon className="w-4 h-4 text-[#D4AD58]" />
              إضافة كروكي
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleKrookiSelected(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {duplicateMediaAlert.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                تنبيه للمراجعة: تم العثور على صورة/كروكي مطابق في عقار آخر (
                {duplicateMediaAlert.map((d) => d.property_code || `#${d.property_id}`).join('، ')}
                ). لا يمنع الحفظ.
              </span>
            </div>
          )}

          {(regularMediaList.length > 0 || pendingFiles.length > 0 || Boolean(activeKrookiSrc)) && (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {regularMediaList.map((m, idx) => (
                <div key={m.id} className={`relative rounded-xl overflow-hidden border-2 aspect-square bg-[#F3F4F6] ${m.is_cover ? 'border-[#D4AD58]' : 'border-[#CDD5E0]'}`}>
                  {m.media_type === 'video' ? (
                    <video src={m.file_path} controls className="w-full h-full object-cover" />
                  ) : (
                    <img src={m.file_path} alt="" className="w-full h-full object-cover" />
                  )}
                  {m.is_cover ? (
                    <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded-md bg-[#142840]/90 text-[#F3D78D] text-[10px] font-extrabold">
                      رئيسية
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => handleDeleteMedia(m.id)}
                    className="absolute top-1 left-1 p-1 rounded-full bg-[#DC2626] text-white cursor-pointer"
                    title="حذف"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <div className="absolute bottom-1 left-1 right-1 flex items-center justify-center gap-1">
                    {m.media_type !== 'video' && (
                      <button
                        type="button"
                        onClick={() => handleSetCoverMedia(m.id)}
                        title="تعيين كصورة رئيسية"
                        className={`p-1 rounded-full cursor-pointer ${m.is_cover ? 'bg-[#D4AD58] text-[#142840]' : 'bg-white/90 text-[#142840]'}`}
                      >
                        <Star className="w-3 h-3" />
                      </button>
                    )}
                    {idx > 0 && (
                      <button type="button" onClick={() => handleMoveMedia(idx, -1, false)} title="تقديم" className="p-1 rounded-full bg-white/90 text-[#142840] cursor-pointer">
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    )}
                    {idx < regularMediaList.length - 1 && (
                      <button type="button" onClick={() => handleMoveMedia(idx, 1, false)} title="تأخير" className="p-1 rounded-full bg-white/90 text-[#142840] cursor-pointer">
                        <ChevronLeft className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {pendingFiles.map((pf, idx) => (
                <div key={idx} className={`relative rounded-xl overflow-hidden border-2 aspect-square bg-[#F3F4F6] ${pf.is_cover ? 'border-[#D4AD58]' : 'border-[#CDD5E0]'}`}>
                  {pf.media_type === 'video' ? (
                    <video src={pf.preview} controls className="w-full h-full object-cover" />
                  ) : (
                    <img src={pf.preview} alt="" className="w-full h-full object-cover" />
                  )}
                  {pf.is_cover && (
                    <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded-md bg-[#142840]/90 text-[#F3D78D] text-[10px] font-extrabold">
                      رئيسية
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1 left-1 p-1 rounded-full bg-[#DC2626] text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <div className="absolute bottom-1 left-1 right-1 flex items-center justify-center gap-1">
                    {pf.media_type !== 'video' && (
                      <button
                        type="button"
                        onClick={() => setPendingFiles((prev) => prev.map((x, i) => ({ ...x, is_cover: i === idx })))}
                        title="تعيين كصورة رئيسية"
                        className={`p-1 rounded-full cursor-pointer ${pf.is_cover ? 'bg-[#D4AD58] text-[#142840]' : 'bg-white/90 text-[#142840]'}`}
                      >
                        <Star className="w-3 h-3" />
                      </button>
                    )}
                    {idx > 0 && (
                      <button type="button" onClick={() => handleMoveMedia(idx, -1, true)} title="تقديم" className="p-1 rounded-full bg-white/90 text-[#142840] cursor-pointer">
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    )}
                    {idx < pendingFiles.length - 1 && (
                      <button type="button" onClick={() => handleMoveMedia(idx, 1, true)} title="تأخير" className="p-1 rounded-full bg-white/90 text-[#142840] cursor-pointer">
                        <ChevronLeft className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {activeKrookiSrc && (
                <div className="relative rounded-xl overflow-hidden border-2 border-[#D4AD58] aspect-square bg-[#F3F4F6]">
                  <img
                    src={activeKrookiSrc}
                    alt="كروكي العقار"
                    onClick={() => { setKrookiZoomScale(1); setKrookiZoomOpen(true); }}
                    className="w-full h-full object-cover cursor-zoom-in"
                    title="اضغط للتكبير والمعاينة"
                  />
                  <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded-md bg-[#142840]/90 text-[#F3D78D] text-[10px] font-extrabold">
                    كروكي
                  </span>
                  <div className="absolute bottom-1 left-1 right-1 flex items-center justify-center gap-1">
                    <button
                      type="button"
                      onClick={() => { setKrookiZoomScale(1); setKrookiZoomOpen(true); }}
                      title="تكبير"
                      className="p-1 rounded-full bg-[#142840]/90 text-[#F3D78D] cursor-pointer"
                    >
                      <ZoomIn className="w-3 h-3" />
                    </button>
                    <label
                      title="استبدال"
                      className="p-1 rounded-full bg-white/95 border border-[#CDD5E0] text-[#142840] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          handleKrookiSelected(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleDeleteKrooki}
                      title="حذف"
                      className="p-1 rounded-full bg-[#DC2626] text-white cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {krookiZoomOpen && activeKrookiSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          onClick={() => setKrookiZoomOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border-2 border-[#D4AD58] max-w-4xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#142840] text-white px-4 py-2.5 flex items-center justify-between">
              <span className="font-extrabold text-sm">معاينة كروكي العقار</span>
              <div className="flex items-center gap-2">
                {([1, 1.5, 2] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setKrookiZoomScale(sc)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      krookiZoomScale === sc ? 'bg-[#D4AD58] text-[#142840]' : 'bg-white/10 text-white'
                    }`}
                  >
                    {sc}x
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setKrookiZoomOpen(false)}
                  className="p-1 rounded-lg hover:bg-white/10 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-[#F3F4F6] max-h-[80vh] overflow-auto flex items-center justify-center">
              <img
                src={activeKrookiSrc}
                alt="كروكي العقار"
                style={{ transform: `scale(${krookiZoomScale})`, transformOrigin: 'center center' }}
                className="max-h-[72vh] object-contain transition-transform"
              />
            </div>
          </div>
        </div>
      )}

      {/* Type-Specific Additional Groups (Section 5) */}
      {(propertyType === 'villa' || propertyType === 'chalet') && (
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm">
              {propertyType === 'chalet' ? 'مواصفات الشالية' : 'مواصفات البيت'}
            </span>
          </div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className={LABEL_CLS}>السرداب</label>
                <select value={hasBasement} onChange={(e) => { setHasBasement(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="لا يوجد سرداب">لا يوجد سرداب</option>
                  <option value="يوجد سرداب">يوجد سرداب</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>عدد الأدوار</label>
                <select value={floors} onChange={(e) => { setFloors(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {VILLA_FLOORS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>مصعد</label>
                <select value={hasElevator} onChange={(e) => { setHasElevator(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="لا">لا</option>
                  <option value="نعم">نعم</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>عمر البناء (سنوات)</label>
                <input type="number" value={buildingAge} onChange={(e) => { setBuildingAge(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>مسطح البناء (م²)</label>
                <input type="number" value={buildingAreaSqm} onChange={(e) => { setBuildingAreaSqm(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>مواقف السيارات</label>
                <input type="number" value={parking} onChange={(e) => { setParking(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>حالة العقار</label>
                <select value={buildingCondition} onChange={(e) => { setBuildingCondition(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {BUILDING_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>نظام السكن</label>
                <select value={housingSystem} onChange={(e) => { setHousingSystem(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {HOUSING_SYSTEMS.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className={LABEL_CLS}>الملاحظات</label>
              <textarea rows={2} value={typeNotes} onChange={(e) => { setTypeNotes(e.target.value); markDirty(); }} className={INPUT_CLS} />
            </div>
          </div>
        </div>
      )}

      {isIncomeBuilding && (
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm">
              {propertyType === 'commercial_complex' ? 'مواصفات المجمع التجاري وبيانات الإيرادات' : 'مواصفات العمارة الاستثمارية وبيانات الوحدات والإيجارات'}
            </span>
          </div>
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {propertyType === 'commercial_complex' && (
                <>
                  <div>
                    <label className={LABEL_CLS}>نوع المجمع</label>
                    <select value={complexType} onChange={(e) => { setComplexType(e.target.value); markDirty(); }} className={INPUT_CLS}>
                      {COMPLEX_TYPES.map((ct) => <option key={ct} value={ct}>{ct}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>يوجد مواقف سيارات خاصة</label>
                    <select value={hasPrivateParking} onChange={(e) => { setHasPrivateParking(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                      <option value="لا">لا</option>
                      <option value="نعم">نعم</option>
                    </select>
                  </div>
                  {hasPrivateParking === 'نعم' && (
                    <div>
                      <label className={LABEL_CLS}>عدد المواقف الخاصة</label>
                      <input type="number" min={0} value={privateParkingCount} onChange={(e) => { setPrivateParkingCount(e.target.value); markDirty(); }} placeholder="إذا كان معروفاً" className={INPUT_CLS} />
                    </div>
                  )}
                </>
              )}
              <div>
                <label className={LABEL_CLS}>عدد الأدوار</label>
                <input type="number" value={floors} onChange={(e) => { setFloors(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>السرداب</label>
                <select value={hasBasement} onChange={(e) => { setHasBasement(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="لا يوجد سرداب">لا يوجد سرداب</option>
                  <option value="يوجد سرداب">يوجد سرداب</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>عمر المبنى (سنوات)</label>
                <input type="number" value={buildingAge} onChange={(e) => { setBuildingAge(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد المصاعد</label>
                <input type="number" value={elevatorsCount} onChange={(e) => { setElevatorsCount(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>مواقف السيارات</label>
                <input type="number" value={parking} onChange={(e) => { setParking(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>حالة المبنى</label>
                <select value={buildingCondition} onChange={(e) => { setBuildingCondition(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {BUILDING_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>

            {/* Units & Rents / Total Income Toggle */}
            <div className="bg-[#F3F4F6] border border-[#CDD5E0] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-[#142840]">بيانات الدخل والإيرادات:</span>
                  <div className="inline-flex rounded-xl bg-white border border-[#CDD5E0] p-0.5">
                    <button
                      type="button"
                      onClick={() => { setRevenueMode('detailed'); markDirty(); }}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer ${
                        revenueMode === 'detailed' ? 'bg-[#142840] text-[#F3D78D]' : 'text-[#142840]'
                      }`}
                    >
                      تفاصيل الوحدات والإيجارات
                    </button>
                    <button
                      type="button"
                      onClick={() => { setRevenueMode('total'); markDirty(); }}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer ${
                        revenueMode === 'total' ? 'bg-[#142840] text-[#F3D78D]' : 'text-[#142840]'
                      }`}
                    >
                      إدخال إجمالي الدخل
                    </button>
                  </div>
                </div>
                {revenueMode === 'detailed' && (
                  <button
                    type="button"
                    onClick={addUnitRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-extrabold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#D4AD58]" />
                    إضافة وحدة / مجموعة وحدات
                  </button>
                )}
              </div>

              {revenueMode === 'total' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-[#CDD5E0] rounded-xl p-3">
                  <div>
                    <label className={LABEL_CLS}>الدخل الشهري الفعلي (د.ك)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatAmountInput(manualMonthlyIncome)}
                      onChange={(e) => { setManualMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }}
                      placeholder="0"
                      className={`${INPUT_CLS} font-mono`}
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>الدخل الشهري المتوقع (د.ك)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatAmountInput(manualExpectedMonthlyIncome)}
                      onChange={(e) => { setManualExpectedMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }}
                      placeholder="0"
                      className={`${INPUT_CLS} font-mono`}
                      dir="ltr"
                    />
                  </div>
                </div>
              ) : (
                <>
                  {fieldErrors.income_units && (
                    <div className="text-xs font-bold text-[#DC2626]">{fieldErrors.income_units}</div>
                  )}
                  {incomeUnits.map((u, idx) => (
                <div key={idx} className="bg-white border border-[#CDD5E0] rounded-xl p-3 grid grid-cols-2 sm:grid-cols-8 gap-2 items-end">
                  <div className="col-span-2 sm:col-span-2">
                    <label className={LABEL_CLS}>رقم الوحدة / الوصف</label>
                    <input type="text" value={u.model_name} onChange={(e) => updateUnitRow(idx, { model_name: e.target.value })} placeholder="مثال: 15 شقة غرفة وصالة" className={INPUT_CLS} />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className={LABEL_CLS}>نوع الوحدة</label>
                    <select value={u.unit_category} onChange={(e) => updateUnitRow(idx, { unit_category: e.target.value })} className={INPUT_CLS}>
                      {(propertyType === 'commercial_complex' ? COMMERCIAL_UNIT_CATEGORIES : APARTMENT_UNIT_CATEGORIES).map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>العدد</label>
                    <input type="number" min={1} value={u.unit_count} onChange={(e) => updateUnitRow(idx, { unit_count: Number(e.target.value) || 1 })} className={INPUT_CLS} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>المؤجرة</label>
                    <input type="number" min={0} max={u.unit_count} value={u.rented_count} onChange={(e) => updateUnitRow(idx, { rented_count: Number(e.target.value) || 0 })} className={INPUT_CLS} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>الشاغرة</label>
                    <input type="number" min={0} max={u.unit_count} value={u.vacant_count} onChange={(e) => updateUnitRow(idx, { vacant_count: Number(e.target.value) || 0 })} className={INPUT_CLS} />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>إيجار فعلي</label>
                    <input type="text" inputMode="numeric" value={formatAmountInput(u.monthly_rent)} onChange={(e) => updateUnitRow(idx, { monthly_rent: sanitizeWholeAmountInput(e.target.value) })} className={INPUT_CLS} dir="ltr" />
                  </div>
                  <div className="flex items-end gap-1">
                    <div className="flex-1">
                      <label className={LABEL_CLS}>متوقع (شاغر)</label>
                      <input type="text" inputMode="numeric" value={formatAmountInput(u.expected_rent)} onChange={(e) => updateUnitRow(idx, { expected_rent: sanitizeWholeAmountInput(e.target.value) })} className={INPUT_CLS} dir="ltr" />
                    </div>
                    <button type="button" onClick={() => setIncomeUnits((p) => p.filter((_, i) => i !== idx))} className="p-2 text-[#DC2626] hover:bg-red-50 rounded-xl">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                  ))}
                </>
              )}

              {/* Revenue & ROI Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-2">
                <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                  <div className="text-[11px] text-slate-500 font-bold">الدخل الشهري الفعلي</div>
                  <div className="text-sm font-black text-[#142840]">{liveIncome.actualMonthly.toLocaleString('en-US')} د.ك</div>
                </div>
                <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                  <div className="text-[11px] text-slate-500 font-bold">الدخل الشهري المتوقع</div>
                  <div className="text-sm font-black text-[#142840]">{liveIncome.expectedMonthly.toLocaleString('en-US')} د.ك</div>
                </div>
                <div className="bg-[#E0F1DF] border border-[#237B3B]/30 rounded-xl p-2.5">
                  <div className="text-[11px] text-[#237B3B] font-bold">الدخل السنوي الفعلي</div>
                  <div className="text-sm font-black text-[#237B3B]">{liveIncome.actualAnnual.toLocaleString('en-US')} د.ك</div>
                </div>
                <div className="bg-[#F3D78D]/30 border border-[#D4AD58] rounded-xl p-2.5">
                  <div className="text-[11px] text-[#142840] font-bold">الدخل السنوي المتوقع</div>
                  <div className="text-sm font-black text-[#142840]">{liveIncome.expectedAnnual.toLocaleString('en-US')} د.ك</div>
                </div>
                <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                  <div className="text-[11px] text-slate-500 font-bold">العائد السنوي الفعلي</div>
                  <div className="text-sm font-black text-[#237B3B]">{liveIncome.actualRoi !== null ? `${liveIncome.actualRoi}%` : '—'}</div>
                </div>
                <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                  <div className="text-[11px] text-slate-500 font-bold">العائد السنوي المتوقع</div>
                  <div className="text-sm font-black text-[#142840]">{liveIncome.expectedRoi !== null ? `${liveIncome.expectedRoi}%` : '—'}</div>
                </div>
              </div>
            </div>

            <div>
              <label className={LABEL_CLS}>الملاحظات</label>
              <textarea rows={2} value={typeNotes} onChange={(e) => { setTypeNotes(e.target.value); markDirty(); }} className={INPUT_CLS} />
            </div>
          </div>
        </div>
      )}

      {propertyType === 'ownership_apartment' && (
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm">مواصفات شقة التمليك</span>
          </div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className={LABEL_CLS}>الدور</label>
                <input type="text" value={floorNumber} onChange={(e) => { setFloorNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم الشقة</label>
                <input type="text" value={unitNumber} onChange={(e) => { setUnitNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد الغرف</label>
                <input type="number" value={bedrooms} onChange={(e) => { setBedrooms(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد الصالات</label>
                <input type="number" value={halls} onChange={(e) => { setHalls(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد الحمامات</label>
                <input type="number" value={bathrooms} onChange={(e) => { setBathrooms(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد المواقف</label>
                <input type="number" value={parking} onChange={(e) => { setParking(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>حالة الشقة</label>
                <select value={buildingCondition} onChange={(e) => { setBuildingCondition(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {APARTMENT_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>حالة التأجير</label>
                <select value={rentalStatus} onChange={(e) => { setRentalStatus(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="مؤجر">مؤجرة</option>
                  <option value="غير مؤجر">غير مؤجرة</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>الإيجار الشهري الفعلي (د.ك)</label>
                <input type="text" inputMode="numeric" disabled={rentalStatus !== 'مؤجر'} value={formatAmountInput(manualMonthlyIncome)} onChange={(e) => { setManualMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
              </div>
              <div>
                <label className={LABEL_CLS}>الإيجار الشهري المتوقع (د.ك)</label>
                <input type="text" inputMode="numeric" disabled={rentalStatus === 'مؤجر'} value={formatAmountInput(manualExpectedMonthlyIncome)} onChange={(e) => { setManualExpectedMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-[#E0F1DF] border border-[#237B3B]/30 rounded-xl p-2.5">
                <div className="text-[11px] text-[#237B3B] font-bold">الدخل السنوي الفعلي</div>
                <div className="text-sm font-black text-[#237B3B]">{liveIncome.actualAnnual.toLocaleString('en-US')} د.ك</div>
              </div>
              <div className="bg-[#F3D78D]/30 border border-[#D4AD58] rounded-xl p-2.5">
                <div className="text-[11px] text-[#142840] font-bold">الدخل السنوي المتوقع</div>
                <div className="text-sm font-black text-[#142840]">{liveIncome.expectedAnnual.toLocaleString('en-US')} د.ك</div>
              </div>
              <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                <div className="text-[11px] text-slate-500 font-bold">العائد الاستثماري الفعلي</div>
                <div className="text-sm font-black text-[#237B3B]">{liveIncome.actualRoi !== null ? `${liveIncome.actualRoi}%` : '—'}</div>
              </div>
              <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                <div className="text-[11px] text-slate-500 font-bold">العائد الاستثماري المتوقع</div>
                <div className="text-sm font-black text-[#142840]">{liveIncome.expectedRoi !== null ? `${liveIncome.expectedRoi}%` : '—'}</div>
              </div>
            </div>
            <div>
              <label className={LABEL_CLS}>الملاحظات</label>
              <textarea rows={2} value={typeNotes} onChange={(e) => { setTypeNotes(e.target.value); markDirty(); }} className={INPUT_CLS} />
            </div>
          </div>
        </div>
      )}

      {['shop', 'office'].includes(propertyType) && (
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm">
              {propertyType === 'shop' ? 'بيانات دخل المحل التجاري' : 'بيانات دخل المكتب التجاري'}
            </span>
          </div>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className={LABEL_CLS}>رقم الوحدة</label>
                <input type="text" value={unitNumber} onChange={(e) => { setUnitNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>حالة التأجير</label>
                <select value={rentalStatus} onChange={(e) => { setRentalStatus(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="مؤجر">مؤجر</option>
                  <option value="غير مؤجر">غير مؤجر</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>الإيجار الشهري الفعلي (د.ك)</label>
                <input type="text" inputMode="numeric" disabled={rentalStatus !== 'مؤجر'} value={formatAmountInput(manualMonthlyIncome)} onChange={(e) => { setManualMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
              </div>
              <div>
                <label className={LABEL_CLS}>الإيجار الشهري المتوقع (د.ك)</label>
                <input type="text" inputMode="numeric" disabled={rentalStatus === 'مؤجر'} value={formatAmountInput(manualExpectedMonthlyIncome)} onChange={(e) => { setManualExpectedMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-[#E0F1DF] border border-[#237B3B]/30 rounded-xl p-2.5">
                <div className="text-[11px] text-[#237B3B] font-bold">الإيجار السنوي الفعلي</div>
                <div className="text-sm font-black text-[#237B3B]">{liveIncome.actualAnnual.toLocaleString('en-US')} د.ك</div>
              </div>
              <div className="bg-[#F3D78D]/30 border border-[#D4AD58] rounded-xl p-2.5">
                <div className="text-[11px] text-[#142840] font-bold">الإيجار السنوي المتوقع</div>
                <div className="text-sm font-black text-[#142840]">{liveIncome.expectedAnnual.toLocaleString('en-US')} د.ك</div>
              </div>
              <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                <div className="text-[11px] text-slate-500 font-bold">العائد الاستثماري الفعلي</div>
                <div className="text-sm font-black text-[#237B3B]">{liveIncome.actualRoi !== null ? `${liveIncome.actualRoi}%` : '—'}</div>
              </div>
              <div className="bg-white border border-[#CDD5E0] rounded-xl p-2.5">
                <div className="text-[11px] text-slate-500 font-bold">العائد الاستثماري المتوقع</div>
                <div className="text-sm font-black text-[#142840]">{liveIncome.expectedRoi !== null ? `${liveIncome.expectedRoi}%` : '—'}</div>
              </div>
            </div>

            <div>
              <label className={LABEL_CLS}>الملاحظات</label>
              <textarea rows={2} value={typeNotes} onChange={(e) => { setTypeNotes(e.target.value); markDirty(); }} className={INPUT_CLS} />
            </div>
          </div>
        </div>
      )}

      {/* Custom Type Fields */}
      {currentTypeObj && !currentTypeObj.is_system && currentTypeObj.custom_fields_config?.length > 0 && (
        <div className={CARD_CLS}>
          <div className={CARD_HDR_NAVY}>
            <span className="font-extrabold text-sm">مواصفات {currentTypeObj.label}</span>
          </div>
          <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            {currentTypeObj.custom_fields_config.map((cf: any) => (
              <div key={cf.key}>
                <label className={LABEL_CLS}>{cf.label}{cf.required ? ' *' : ''}</label>
                <input
                  type={cf.type === 'number' ? 'number' : 'text'}
                  value={customFieldValues[cf.key] || ''}
                  onChange={(e) => { setCustomFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value })); markDirty(); }}
                  className={INPUT_CLS}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Section 6: البيانات العامة للعقار */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_NAVY}>
          <span className="font-extrabold text-sm">البيانات العامة للعقار</span>
          {propertyId && daysSinceFollowup >= 30 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[11px] font-bold">
              <Clock className="w-3 h-3" />
              تنبيه: لم يتم التحديث منذ {daysSinceFollowup} يوماً
            </span>
          )}
        </div>
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={LABEL_CLS}>حالة العقار</label>
              <select value={followupStatus} onChange={(e) => { setFollowupStatus(e.target.value); markDirty(); }} className={INPUT_CLS}>
                {FOLLOW_UP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>مدخل العقار</label>
              <input type="text" readOnly value={createdByName || user?.full_name || ''} className={`${INPUT_CLS} bg-[#F3F4F6]`} />
            </div>
            <div>
              <label className={LABEL_CLS}>تاريخ الإدخال</label>
              <input type="text" readOnly value={createdAt ? new Date(createdAt).toLocaleDateString('en-GB') : new Date().toLocaleDateString('en-GB')} className={`${INPUT_CLS} bg-[#F3F4F6] font-mono`} dir="ltr" />
            </div>
            <div>
              <label className={LABEL_CLS}>آخر تحديث</label>
              <input type="text" readOnly value={updatedAt ? new Date(updatedAt).toLocaleDateString('en-GB') : 'الآن'} className={`${INPUT_CLS} bg-[#F3F4F6] font-mono`} dir="ltr" />
            </div>
          </div>

          {followupStatus === 'sold' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#E0F1DF] border border-[#237B3B]/30 p-3 rounded-xl">
              <div>
                <label className={LABEL_CLS}>سعر البيع الفعلي (د.ك)</label>
                <input type="text" inputMode="numeric" value={formatAmountInput(soldPrice)} onChange={(e) => { setSoldPrice(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
              </div>
              <div>
                <label className={LABEL_CLS}>تاريخ البيع</label>
                <input type="date" value={soldDate} onChange={(e) => { setSoldDate(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>جهة البيع</label>
                <input type="text" value={soldSource} onChange={(e) => { setSoldSource(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
            </div>
          )}

          <div>
            <label className={LABEL_CLS}>الملاحظات العامة</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => { setNotes(e.target.value); markDirty(); }}
              placeholder="ملاحظات عامة..."
              className={INPUT_CLS}
            />
          </div>
        </div>
      </div>

      {/* Section 10: Unified 4 Bottom Buttons */}
      <div className="sticky bottom-3 z-20 bg-white rounded-2xl p-3.5 shadow-lg border border-[#CDD5E0] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] hover:brightness-95 text-[#142840] font-black text-sm cursor-pointer disabled:opacity-60 shadow-sm border border-[#D4AD58]"
          >
            <Check className="w-4 h-4" />
            {saving ? 'جاري الحفظ...' : 'حفظ العقار'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F3D78D] hover:bg-[#D4AD58] text-[#142840] font-extrabold text-sm cursor-pointer disabled:opacity-60"
          >
            <FileText className="w-4 h-4" />
            حفظ كمسودة
          </button>
          <button
            type="button"
            onClick={() => { setA4Visibility({}); setShowA4Modal(true); }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#142840] hover:bg-[#1e3a5c] text-white font-bold text-sm cursor-pointer"
          >
            <Eye className="w-4 h-4 text-[#D4AD58]" />
            معاينة العقار قبل الحفظ
          </button>
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#E0F1DF] hover:bg-emerald-200 text-[#237B3B] border border-[#237B3B]/40 font-extrabold text-sm cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            إرسال عرض العقار بالواتساب
          </button>
          {propertyId && !previewPropertyObj.is_draft && (
            <button
              type="button"
              onClick={() => setDispatchTarget({ id: propertyId, code: previewPropertyObj.property_code || `#${propertyId}` })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#142840] hover:bg-[#1e3a5c] text-[#F3D78D] border border-[#D4AD58] font-extrabold text-sm cursor-pointer"
            >
              إرسال موحد للمصادر والمجموعات
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (isDirty && !window.confirm('لديك تعديلات غير محفوظة. هل تريد المغادرة دون حفظ؟')) return;
            onCancel();
          }}
          className="px-4 py-2.5 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 text-[#142840] border border-[#CDD5E0] font-bold text-sm cursor-pointer"
        >
          رجوع
        </button>
      </div>

      {showTypeBuilder && (
        <PropertyTypeBuilderModal
          onClose={() => setShowTypeBuilder(false)}
          onCreated={(created) => {
            setPropertyTypes((prev) => [...prev, created]);
            setPropertyType(created.value_key || created.code);
            setShowTypeBuilder(false);
            markDirty();
          }}
        />
      )}

      {showA4Modal && (
        <A4PreviewModal
          property={previewPropertyObj}
          user={user}
          companySettings={companySettings}
          initialVisibility={a4Visibility}
          onClose={() => setShowA4Modal(false)}
        />
      )}

      {showShareModal && (
        <SharePropertyModal
          property={previewPropertyObj}
          companySettings={companySettings}
          onClose={() => setShowShareModal(false)}
          onOpenPdf={(vis) => {
            setShowShareModal(false);
            setA4Visibility(vis);
            setShowA4Modal(true);
          }}
        />
      )}

      {saveConfirmation && (
        <div className="fixed inset-0 z-50 bg-[#142840]/60 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl border-2 border-[#D4AD58] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-[#142840] text-white px-5 py-3.5 flex items-center justify-between border-b-2 border-[#D4AD58]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#D4AD58]" />
                <span className="font-black text-base">
                  {saveConfirmation.is_draft ? 'تم حفظ المسودة بنجاح' : 'تم حفظ العقار بنجاح'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => { setSaveConfirmation(null); onSaved(); }}
                className="text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-[#E0F1DF] border border-[#237B3B]/30 rounded-xl p-4 space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#142840]">رمز العقار التلقائي:</span>
                  <span className="px-3 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-black font-mono" dir="ltr">
                    {saveConfirmation.property_code}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#142840]">نوع العقار:</span>
                  <span className="font-extrabold text-[#237B3B]">{saveConfirmation.type_label}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#142840]">المنطقة:</span>
                  <span className="font-extrabold text-[#142840]">
                    {saveConfirmation.governorate ? `${saveConfirmation.governorate} - ` : ''}{saveConfirmation.area}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = saveConfirmation.id;
                    setSaveConfirmation(null);
                    if (onViewProperty) onViewProperty(id);
                    else onSaved();
                  }}
                  className="px-3 py-2.5 rounded-xl bg-[#142840] text-white text-xs font-extrabold cursor-pointer hover:bg-[#1e3a5c]"
                >
                  عرض العقار
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(saveConfirmation.property_code).catch(() => {});
                    setCopiedCode(true);
                  }}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl bg-[#F3D78D] text-[#142840] text-xs font-extrabold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedCode ? 'تم النسخ ✓' : 'نسخ رمز العقار'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSaveConfirmation(null);
                    if (onNewProperty) onNewProperty();
                    else onSaved();
                  }}
                  className="px-3 py-2.5 rounded-xl bg-[#237B3B] text-white text-xs font-extrabold cursor-pointer"
                >
                  إضافة عقار جديد
                </button>
              </div>
              {!saveConfirmation.is_draft && (
                <button
                  type="button"
                  onClick={() => {
                    const t = { id: saveConfirmation.id, code: saveConfirmation.property_code };
                    setSaveConfirmation(null);
                    setDispatchTarget(t);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-gradient-to-l from-[#D4AD58] to-[#F3D78D] text-[#142840] text-xs font-black cursor-pointer"
                >
                  إرسال العقار للمصادر والمجموعات (واتساب)
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <UnifiedDispatchModal
        open={Boolean(dispatchTarget)}
        onClose={() => setDispatchTarget(null)}
        entityType="property"
        entityId={dispatchTarget?.id || null}
        entityCode={dispatchTarget?.code || ''}
      />

      {/* Quick Add Office Modal */}
      {quickOfficeModal.open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setQuickOfficeModal({ ...quickOfficeModal, open: false })}>
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 border border-[#D4AD58]" onClick={(e) => e.stopPropagation()} dir="rtl">
            <div className="font-black text-sm text-[#142840]">إضافة مكتب عقاري جديد</div>
            {quickOfficeModal.err && <div className="p-2 rounded-xl bg-red-50 text-red-700 text-xs font-bold">{quickOfficeModal.err}</div>}
            <div className="space-y-2.5 text-xs">
              <div>
                <label className={LABEL_CLS}>اسم المكتب العقاري *</label>
                <input value={quickOfficeModal.office_name} onChange={(e) => setQuickOfficeModal({ ...quickOfficeModal, office_name: e.target.value })} placeholder="اسم المكتب..." className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>اسم الموظف *</label>
                <input value={quickOfficeModal.employee_name} onChange={(e) => setQuickOfficeModal({ ...quickOfficeModal, employee_name: e.target.value })} placeholder="اسم الموظف..." className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم الهاتف * (8 أرقام)</label>
                <input type="tel" inputMode="numeric" maxLength={8} value={quickOfficeModal.phone} onChange={(e) => setQuickOfficeModal({ ...quickOfficeModal, phone: e.target.value.replace(/\D/g, '').slice(0, 8) })} placeholder="8 أرقام" className={`${INPUT_CLS} font-mono`} dir="ltr" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setQuickOfficeModal({ ...quickOfficeModal, open: false })} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">إلغاء</button>
              <button
                type="button"
                disabled={quickOfficeModal.saving}
                onClick={async () => {
                  setQuickOfficeModal((p) => ({ ...p, err: '', saving: true }));
                  try {
                    const created = await apiFetch('/api/sources/offices', {
                      method: 'POST',
                      body: JSON.stringify({
                        office_name: quickOfficeModal.office_name,
                        staff_members: [{ name: quickOfficeModal.employee_name, phone: quickOfficeModal.phone, job_title: 'مسوق' }],
                      }),
                    });
                    const updatedOffices = await apiFetch('/api/offices');
                    setOffices(updatedOffices);
                    setCooperatingOfficeId(String(created.id));
                    setCoopBrokerName(quickOfficeModal.employee_name.trim());
                    setCoopBrokerPhone(quickOfficeModal.phone.trim());
                    markDirty();
                    setQuickOfficeModal({ open: false, office_name: '', employee_name: '', phone: '', err: '', saving: false });
                  } catch (e: any) {
                    setQuickOfficeModal((p) => ({ ...p, err: e.message || 'تعذر الحفظ', saving: false }));
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {quickOfficeModal.saving ? 'جاري الحفظ...' : 'حفظ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Office Employee Modal */}
      {quickMemberModal.open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setQuickMemberModal({ ...quickMemberModal, open: false })}>
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 border border-[#D4AD58]" onClick={(e) => e.stopPropagation()} dir="rtl">
            <div className="font-black text-sm text-[#142840]">إضافة موظف إلى المكتب: {offices.find((o) => String(o.id) === cooperatingOfficeId)?.office_name || ''}</div>
            {quickMemberModal.err && <div className="p-2 rounded-xl bg-red-50 text-red-700 text-xs font-bold">{quickMemberModal.err}</div>}
            <div className="space-y-2.5 text-xs">
              <div>
                <label className={LABEL_CLS}>اسم الموظف *</label>
                <input value={quickMemberModal.employee_name} onChange={(e) => setQuickMemberModal({ ...quickMemberModal, employee_name: e.target.value })} placeholder="اسم الموظف..." className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم الهاتف * (8 أرقام)</label>
                <input type="tel" inputMode="numeric" maxLength={8} value={quickMemberModal.phone} onChange={(e) => setQuickMemberModal({ ...quickMemberModal, phone: e.target.value.replace(/\D/g, '').slice(0, 8) })} placeholder="8 أرقام" className={`${INPUT_CLS} font-mono`} dir="ltr" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setQuickMemberModal({ ...quickMemberModal, open: false })} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">إلغاء</button>
              <button
                type="button"
                disabled={quickMemberModal.saving}
                onClick={async () => {
                  setQuickMemberModal((p) => ({ ...p, err: '', saving: true }));
                  try {
                    await apiFetch(`/api/sources/offices/${cooperatingOfficeId}/members`, {
                      method: 'POST',
                      body: JSON.stringify({ name: quickMemberModal.employee_name, phone: quickMemberModal.phone }),
                    });
                    const updatedOffices = await apiFetch('/api/offices');
                    setOffices(updatedOffices);
                    setCoopBrokerName(quickMemberModal.employee_name.trim());
                    setCoopBrokerPhone(quickMemberModal.phone.trim());
                    markDirty();
                    setQuickMemberModal({ open: false, employee_name: '', phone: '', err: '', saving: false });
                  } catch (e: any) {
                    setQuickMemberModal((p) => ({ ...p, err: e.message || 'تعذر الحفظ', saving: false }));
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {quickMemberModal.saving ? 'جاري الحفظ...' : 'حفظ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add External Broker Modal */}
      {quickBrokerModal.open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setQuickBrokerModal({ ...quickBrokerModal, open: false })}>
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 border border-[#D4AD58]" onClick={(e) => e.stopPropagation()} dir="rtl">
            <div className="font-black text-sm text-[#142840]">إضافة مسوّق خارجي جديد</div>
            {quickBrokerModal.err && <div className="p-2 rounded-xl bg-red-50 text-red-700 text-xs font-bold">{quickBrokerModal.err}</div>}
            <div className="space-y-2.5 text-xs">
              <div>
                <label className={LABEL_CLS}>اسم المسوّق *</label>
                <input value={quickBrokerModal.full_name} onChange={(e) => setQuickBrokerModal({ ...quickBrokerModal, full_name: e.target.value })} placeholder="اسم المسوّق..." className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم الهاتف * (8 أرقام)</label>
                <input type="tel" inputMode="numeric" maxLength={8} value={quickBrokerModal.phone} onChange={(e) => setQuickBrokerModal({ ...quickBrokerModal, phone: e.target.value.replace(/\D/g, '').slice(0, 8) })} placeholder="8 أرقام" className={`${INPUT_CLS} font-mono`} dir="ltr" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setQuickBrokerModal({ ...quickBrokerModal, open: false })} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">إلغاء</button>
              <button
                type="button"
                disabled={quickBrokerModal.saving}
                onClick={async () => {
                  setQuickBrokerModal((p) => ({ ...p, err: '', saving: true }));
                  try {
                    const created = await apiFetch('/api/sources/brokers', {
                      method: 'POST',
                      body: JSON.stringify({ full_name: quickBrokerModal.full_name, phone: quickBrokerModal.phone }),
                    });
                    const updatedBrokers = await apiFetch('/api/reports/external-brokers');
                    setExternalBrokers(updatedBrokers);
                    setExternalBrokerId(String(created.id));
                    setExternalBrokerPhone(created.phone || quickBrokerModal.phone);
                    markDirty();
                    setQuickBrokerModal({ open: false, full_name: '', phone: '', err: '', saving: false });
                  } catch (e: any) {
                    setQuickBrokerModal((p) => ({ ...p, err: e.message || 'تعذر الحفظ', saving: false }));
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {quickBrokerModal.saving ? 'جاري الحفظ...' : 'حفظ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
