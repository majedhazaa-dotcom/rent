import React, { useState, useEffect, useMemo } from 'react';
import {
  Save, FileText, Eye, Plus, Trash2, AlertTriangle, CheckCircle2,
  Building2, Calculator, MapPin, ArrowRight, Home, Store, Building, Briefcase,
  Layers, Landmark, Factory, DoorOpen, Map as MapIcon, Share2, Edit3, X,
  Image as ImageIcon, Video, UserPlus, ChevronUp, ChevronDown, Check, FolderOpen, Tag
} from 'lucide-react';
import {
  PROPERTY_TYPES,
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
import {
  sanitizePhoneInput,
  sanitizeWholeAmountInput,
  formatAmountInput,
  validatePropertyFields,
} from '../../shared/validationRules.js';
import { AREA_COORDINATES } from '../../shared/kuwaitCoordinates.js';

interface PropertyFormViewProps {
  propertyId?: number | null;
  user: any;
  companySettings: Record<string, string>;
  onSaved: () => void;
  onCancel: () => void;
}

interface IncomeUnitRow {
  unit_category: 'apartment_model' | 'shop' | 'office' | 'basement';
  model_name: string;
  unit_count: number;
  rental_status: 'مؤجر' | 'شاغر';
  monthly_rent: string;
  expected_rent: string;
  notes: string;
}

const TYPE_ICON_MAP: Record<string, React.ReactNode> = {
  Map: <MapIcon className="w-6 h-6" />,
  MapPin: <MapPin className="w-6 h-6" />,
  Home: <Home className="w-6 h-6" />,
  Building2: <Building2 className="w-6 h-6" />,
  Building: <Building className="w-6 h-6" />,
  DoorOpen: <DoorOpen className="w-6 h-6" />,
  Store: <Store className="w-6 h-6" />,
  Briefcase: <Briefcase className="w-6 h-6" />,
  Factory: <Factory className="w-6 h-6" />,
  Layers: <Layers className="w-6 h-6" />,
  Landmark: <Landmark className="w-6 h-6" />,
};

const VILLA_FLOORS = [
  'دور أرضي', 'دورين', 'دورين وربع', 'دورين ونصف', 'ثلاثة أدوار', 'ثلاثة أدوار وربع', 'أخرى',
];

const BUILDING_CONDITIONS = ['جديد', 'مجدد', 'بحالة جيدة', 'يحتاج ترميم', 'صالح للهدم'];
const APARTMENT_CONDITIONS = ['جديدة', 'مستعملة', 'مجددة'];
const HOUSING_SYSTEMS = ['سكن عائلة واحدة', 'أدوار منفصلة', 'شقق', 'مختلط'];
const COMPLEX_TYPES = ['مجمع محلات', 'مجمع مكاتب', 'مجمع مختلط'];

const INPUT_CLS = 'w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-base font-bold text-slate-900 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none disabled:bg-slate-100 disabled:text-slate-500';
const LABEL_CLS = 'block text-sm font-extrabold text-slate-800 mb-1.5';
const CARD_CLS = 'bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden';
const CARD_HDR_BLUE = 'bg-sky-50/80 text-slate-900 px-5 py-2.5 flex items-center justify-between border-b border-sky-100 cursor-pointer select-none';
const CARD_HDR_GREEN = 'bg-emerald-50/80 text-emerald-950 px-5 py-2.5 flex items-center justify-between border-b border-emerald-100 cursor-pointer select-none';
const CARD_HDR_GOLD = 'bg-amber-50/80 text-amber-950 px-5 py-2.5 flex items-center justify-between border-b border-amber-100 cursor-pointer select-none';

export const PropertyFormView: React.FC<PropertyFormViewProps> = ({
  propertyId,
  user,
  companySettings,
  onSaved,
  onCancel,
}) => {
  const isAdmin = user?.role === 'admin' || user?.job_role === 'super_admin' || user?.job_role === 'sales_manager';

  // Master lists
  const [propertyTypes, setPropertyTypes] = useState<any[]>([]);
  const [siteNatures, setSiteNatures] = useState<string[]>(DEFAULT_SITE_NATURES);
  const [agents, setAgents] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [externalBrokers, setExternalBrokers] = useState<any[]>([]);

  // UI & Edit state
  const [loading, setLoading] = useState(Boolean(propertyId));
  const [saving, setSaving] = useState(false);
  const [isEditMode, setIsEditMode] = useState(!propertyId);
  const [isDirty, setIsDirty] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Modals
  const [showTypeBuilder, setShowTypeBuilder] = useState(false);
  const [showA4Modal, setShowA4Modal] = useState(false);
  const [a4Visibility, setA4Visibility] = useState<Partial<ShareVisibilityOptions>>({});
  const [showShareModal, setShowShareModal] = useState(false);
  const [showNewBrokerBox, setShowNewBrokerBox] = useState(false);
  const [newBrokerName, setNewBrokerName] = useState('');
  const [newBrokerPhone, setNewBrokerPhone] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = (key: string) => setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  // Form fields
  const [propertyCode, setPropertyCode] = useState('');
  const [createdByName, setCreatedByName] = useState(user?.full_name || '');
  const [createdAt, setCreatedAt] = useState('');
  const [propertyType, setPropertyType] = useState('land');

  // Group 1: Source
  const [sourceType, setSourceType] = useState<'direct_office' | 'cooperating_office' | 'external_broker'>('direct_office');
  const [assignedAgentId, setAssignedAgentId] = useState<string>(user?.id ? String(user.id) : '');
  const [cooperatingOfficeId, setCooperatingOfficeId] = useState<string>('');
  const [coopBrokerName, setCoopBrokerName] = useState('');
  const [coopBrokerPhone, setCoopBrokerPhone] = useState('');
  const [externalBrokerId, setExternalBrokerId] = useState<string>('');
  const [sourceNotes, setSourceNotes] = useState('');

  // Group 2: Address & Media
  const [governorate, setGovernorate] = useState('');
  const [area, setArea] = useState('');
  const [block, setBlock] = useState('');
  const [street, setStreet] = useState('');
  const [plotNumber, setPlotNumber] = useState('');
  const [locationProvider, setLocationProvider] = useState<'google' | 'kuwait_finder'>('google');
  const [paciNumber, setPaciNumber] = useState('');
  const [kuwaitFinderMsg, setKuwaitFinderMsg] = useState('');
  const [kuwaitFinderLoading, setKuwaitFinderLoading] = useState(false);
  const [mapUrl, setMapUrl] = useState('');
  const [mediaList, setMediaList] = useState<any[]>([]);
  const [pendingFiles, setPendingFiles] = useState<Array<{ file: File; media_type: 'image' | 'video'; preview: string }>>([]);

  // Group 3: Location Attributes
  const [areaSqm, setAreaSqm] = useState('');
  const [frontage, setFrontage] = useState('');
  const [landDepth, setLandDepth] = useState('');
  const [siteNature, setSiteNature] = useState('');
  const [siteNatureDetails, setSiteNatureDetails] = useState('');

  // Group 4: Dynamic Specs & Revenue
  const [floors, setFloors] = useState('');
  const [customFloors, setCustomFloors] = useState('');
  const [hasBasement, setHasBasement] = useState<'نعم' | 'لا'>('لا');
  const [hasElevator, setHasElevator] = useState<'نعم' | 'لا'>('لا');
  const [elevatorsCount, setElevatorsCount] = useState('');
  const [buildingAge, setBuildingAge] = useState('');
  const [buildingAreaSqm, setBuildingAreaSqm] = useState('');
  const [parking, setParking] = useState('');
  const [hasPrivateParking, setHasPrivateParking] = useState<'نعم' | 'لا'>('لا');
  const [buildingCondition, setBuildingCondition] = useState('');
  const [housingSystem, setHousingSystem] = useState('');
  const [complexType, setComplexType] = useState('مجمع محلات');
  const [floorNumber, setFloorNumber] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [bedrooms, setBedrooms] = useState('');
  const [halls, setHalls] = useState('');
  const [bathrooms, setBathrooms] = useState('');
  const [activityType, setActivityType] = useState('');
  const [rentalStatus, setRentalStatus] = useState<'مؤجر' | 'شاغر'>('مؤجر');
  const [publicDescription, setPublicDescription] = useState('');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});

  // Revenue
  const [revenueMode, setRevenueMode] = useState<'total' | 'detailed'>('total');
  const [manualMonthlyIncome, setManualMonthlyIncome] = useState('');
  const [manualExpectedMonthlyIncome, setManualExpectedMonthlyIncome] = useState('');
  const [incomeUnits, setIncomeUnits] = useState<IncomeUnitRow[]>([]);

  // Group 5: Offer & Sale
  const [saleMethod, setSaleMethod] = useState<'limit' | 'on_offer' | 'final' | 'review'>('limit');
  const [askingPrice, setAskingPrice] = useState('');
  const [hasOffer, setHasOffer] = useState<'نعم' | 'لا'>('لا');
  const [currentOfferPrice, setCurrentOfferPrice] = useState('');
  const [offerDate, setOfferDate] = useState(new Date().toISOString().slice(0, 10));
  const [offerHistory, setOfferHistory] = useState<any[]>([]);
  const [followupStatus, setFollowupStatus] = useState('available');
  const [soldPrice, setSoldPrice] = useState('');
  const [soldDate, setSoldDate] = useState('');
  const [soldSource, setSoldSource] = useState('');
  const [notes, setNotes] = useState('');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Load reference data
  useEffect(() => {
    apiFetch('/api/reports/property-types')
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) setPropertyTypes(rows);
      })
      .catch(() => {});
    apiFetch('/api/reports/site-natures')
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) setSiteNatures(rows.map((r: any) => r.name));
      })
      .catch(() => {});
    apiFetch('/api/reports/agents-list').then(setAgents).catch(() => {});
    apiFetch('/api/offices').then(setOffices).catch(() => {});
    apiFetch('/api/reports/external-brokers').then(setExternalBrokers).catch(() => {});
  }, []);

  // Load existing property if editing/viewing
  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    apiFetch(`/api/properties/${propertyId}`)
      .then((p) => {
        setPropertyCode(p.property_code || '');
        setCreatedByName(p.created_by_name || user?.full_name || '');
        setCreatedAt(p.created_at || '');
        setPropertyType(p.property_type || 'land');

        const mappedSource = p.source_type === 'direct_owner' ? 'direct_office' : (p.source_type || 'direct_office');
        setSourceType(mappedSource as any);
        setAssignedAgentId(p.assigned_agent_id ? String(p.assigned_agent_id) : '');
        setCooperatingOfficeId(p.cooperating_office_id ? String(p.cooperating_office_id) : '');
        setCoopBrokerName(p.coop_broker_name || '');
        setCoopBrokerPhone(p.coop_broker_phone || p.owner_phone_override || '');
        setExternalBrokerId(p.external_broker_id ? String(p.external_broker_id) : '');
        setSourceNotes(p.source_notes || '');

        setGovernorate(p.governorate || '');
        setArea(p.area || '');
        setBlock(p.block || '');
        setStreet(p.street || '');
        setPlotNumber(p.plot_number || '');
        setLocationProvider(p.location_provider === 'kuwait_finder' ? 'kuwait_finder' : 'google');
        setPaciNumber(p.paci_number || '');
        setMapUrl(p.map_url || '');
        setMediaList(Array.isArray(p.media) ? p.media : []);

        setAreaSqm(p.area_sqm ? String(p.area_sqm) : '');
        setFrontage(p.frontage || '');
        setLandDepth(p.land_depth || '');
        setSiteNature(p.site_nature || '');
        setSiteNatureDetails(p.site_nature_details || '');

        const gs = p.general_specs || {};
        const ts = p.technical_specs || {};
        setFloors(gs.floors || '');
        setCustomFloors(gs.custom_floors || '');
        setHasBasement(gs.has_basement ? 'نعم' : 'لا');
        setHasElevator(gs.elevator ? 'نعم' : 'لا');
        setElevatorsCount(gs.elevators_count ? String(gs.elevators_count) : '');
        setBuildingAge(gs.building_age ? String(gs.building_age) : '');
        setBuildingAreaSqm(p.building_area_sqm ? String(p.building_area_sqm) : (gs.building_area_sqm || ''));
        setParking(gs.parking ? String(gs.parking) : '');
        setHasPrivateParking(p.has_private_parking ? 'نعم' : 'لا');
        setBuildingCondition(gs.building_condition || ts.finishing || '');
        setHousingSystem(p.housing_system || gs.housing_system || '');
        setComplexType(p.complex_type || gs.complex_type || 'مجمع محلات');
        setFloorNumber(p.floor_number || gs.floor_number || '');
        setUnitNumber(p.unit_number || gs.unit_number || '');
        setBedrooms(gs.rooms ? String(gs.rooms) : '');
        setHalls(gs.halls ? String(gs.halls) : '');
        setBathrooms(gs.bathrooms ? String(gs.bathrooms) : '');
        setActivityType(p.activity_type || ts.activity_type || '');
        setRentalStatus((p.rental_status === 'شاغر' || p.rental_status === 'شاغرة') ? 'شاغر' : 'مؤجر');
        setPublicDescription(p.public_description || '');
        setCustomFieldValues(p.custom_fields_json || {});

        setRevenueMode(p.revenue_mode === 'detailed' ? 'detailed' : 'total');
        setManualMonthlyIncome(p.monthly_income ? String(p.monthly_income) : '');
        setManualExpectedMonthlyIncome(p.expected_monthly_income ? String(p.expected_monthly_income) : '');
        if (Array.isArray(p.income_units)) {
          setIncomeUnits(p.income_units.map((u: any) => {
            let meta: any = {};
            try { meta = JSON.parse(u.notes || '{}'); } catch { meta = { note: u.notes || '' }; }
            return {
              unit_category: u.unit_category || 'apartment_model',
              model_name: u.model_name || '',
              unit_count: Number(u.unit_count) || 1,
              rental_status: meta.rental_status === 'شاغر' ? 'شاغر' : 'مؤجر',
              monthly_rent: u.monthly_rent ? String(u.monthly_rent) : '',
              expected_rent: meta.expected_rent ? String(meta.expected_rent) : '',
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
        setAskingPrice(p.asking_price ? String(p.asking_price) : '');
        setHasOffer(p.current_offer_price > 0 ? 'نعم' : 'لا');
        setCurrentOfferPrice(p.current_offer_price ? String(p.current_offer_price) : '');
        setOfferHistory(Array.isArray(p.offers) ? p.offers : []);
        setFollowupStatus(p.followup_status || 'available');
        setSoldPrice(p.sold_price ? String(p.sold_price) : '');
        setSoldDate(p.sold_date || '');
        setSoldSource(p.sold_source || '');
        setNotes(p.notes || '');
        setAuditLogs(Array.isArray(p.audit_logs) ? p.audit_logs : []);
        setIsDirty(false);
      })
      .catch((err) => setErrorMsg(err.message || 'تعذر تحميل بيانات العقار'))
      .finally(() => setLoading(false));
  }, [propertyId]);

  const markDirty = () => {
    if (!isDirty) setIsDirty(true);
  };

  // All area options grouped with auto-governorate lookup
  const allAreasList = useMemo(() => {
    const items: Array<{ governorate: string; area: string }> = [];
    for (const gov of GOVERNORATES) {
      for (const ar of (KUWAIT_LOCATIONS as any)[gov] || []) {
        items.push({ governorate: gov, area: ar });
      }
    }
    return items;
  }, []);

  const handleAreaChange = (selectedArea: string) => {
    setArea(selectedArea);
    const found = allAreasList.find((x) => x.area === selectedArea);
    if (found) {
      setGovernorate(found.governorate);
    }
    markDirty();
  };

  // Selected type metadata (builtin + DB custom)
  const activeTypeCards = useMemo(() => {
    if (propertyTypes.length > 0) {
      return propertyTypes.map((pt) => ({
        value: pt.value_key || pt.code,
        label: pt.name,
        code: pt.code,
        icon_name: pt.icon_name || 'Building2',
        show_group3: pt.show_group3 !== 0,
        show_group4: pt.show_group4 !== 0,
        enable_revenue: Boolean(pt.enable_revenue),
        custom_fields_config: Array.isArray(pt.custom_fields_config) ? pt.custom_fields_config : [],
        is_system: Boolean(pt.is_system),
      }));
    }
    return PROPERTY_TYPES.map((t) => ({
      value: t.value,
      label: t.label,
      code: t.code,
      icon_name: t.value === 'land' ? 'Map' : t.value === 'villa' ? 'Home' : t.value === 'investment_building' ? 'Building2' : t.value === 'commercial_complex' ? 'Building' : t.value === 'ownership_apartment' ? 'DoorOpen' : t.value === 'shop' ? 'Store' : 'Briefcase',
      show_group3: !['ownership_apartment', 'shop', 'office'].includes(t.value),
      show_group4: true,
      enable_revenue: ['investment_building', 'commercial_complex', 'ownership_apartment', 'shop', 'office'].includes(t.value),
      custom_fields_config: [],
      is_system: true,
    }));
  }, [propertyTypes]);

  const currentTypeObj = useMemo(
    () => activeTypeCards.find((t) => t.value === propertyType) || activeTypeCards[0],
    [activeTypeCards, propertyType]
  );

  const showGroup3 = currentTypeObj ? currentTypeObj.show_group3 : true;
  const isIncomeBuilding = ['investment_building', 'commercial_complex', 'commercial_building'].includes(propertyType);
  const isSingleUnitIncome = ['ownership_apartment', 'shop', 'office'].includes(propertyType);
  const showRevenueSection = isIncomeBuilding || isSingleUnitIncome || Boolean(currentTypeObj?.enable_revenue);

  // Live revenue & ROI calculation (no double counting, ROI only when price > 0)
  const liveIncome = useMemo(() => {
    const price = Number(askingPrice) || 0;
    let actualMonthly = 0;
    let expectedMonthly = 0;

    if (isSingleUnitIncome) {
      const val = Number(manualMonthlyIncome) || 0;
      const exp = Number(manualExpectedMonthlyIncome || manualMonthlyIncome) || 0;
      if (rentalStatus === 'مؤجر') {
        actualMonthly = val;
        expectedMonthly = val;
      } else {
        actualMonthly = 0;
        expectedMonthly = exp;
      }
    } else if (revenueMode === 'detailed') {
      for (const u of incomeUnits) {
        const count = Number(u.unit_count) || 1;
        if (u.rental_status === 'مؤجر') {
          const r = Number(u.monthly_rent) || 0;
          actualMonthly += count * r;
          expectedMonthly += count * r;
        } else {
          const er = Number(u.expected_rent || u.monthly_rent) || 0;
          expectedMonthly += count * er;
        }
      }
    } else {
      actualMonthly = Number(manualMonthlyIncome) || 0;
      expectedMonthly = Number(manualExpectedMonthlyIncome || manualMonthlyIncome) || 0;
    }

    const actualAnnual = actualMonthly * 12;
    const expectedAnnual = expectedMonthly * 12;
    const actualRoi = price > 0 ? Number(((actualAnnual / price) * 100).toFixed(2)) : null;
    const expectedRoi = price > 0 ? Number(((expectedAnnual / price) * 100).toFixed(2)) : null;

    return {
      actualMonthly,
      expectedMonthly,
      actualAnnual,
      expectedAnnual,
      actualRoi,
      expectedRoi,
    };
  }, [askingPrice, isSingleUnitIncome, rentalStatus, revenueMode, incomeUnits, manualMonthlyIncome, manualExpectedMonthlyIncome]);

  const selectedAgent = agents.find((a) => String(a.id) === assignedAgentId);
  const selectedOffice = offices.find((o) => String(o.id) === cooperatingOfficeId);
  const selectedExternalBroker = externalBrokers.find((b) => String(b.id) === externalBrokerId);

  const officePersonnel = useMemo(() => {
    if (!selectedOffice) return [];
    const staff = Array.isArray(selectedOffice.staff_members) ? selectedOffice.staff_members : [];
    const ext = Array.isArray(selectedOffice.external_brokers) ? selectedOffice.external_brokers : [];
    const list = [
      ...staff.filter((s: any) => s?.name).map((s: any) => ({ name: s.name, phone: s.phone || '', role: s.role || 'موظف' })),
      ...ext.filter((s: any) => s?.name).map((s: any) => ({ name: s.name, phone: s.phone || '', role: 'وسيط' })),
    ];
    if (selectedOffice.contact_person) {
      list.unshift({ name: selectedOffice.contact_person, phone: (selectedOffice.phones || [])[0] || '', role: 'مسؤول المكتب' });
    }
    return list;
  }, [selectedOffice]);

  const handleSmartMapCoords = () => {
    const coords = (AREA_COORDINATES as any)[area];
    if (coords) {
      setMapUrl(`https://maps.google.com/?q=${coords[0]},${coords[1]}`);
    } else {
      setMapUrl('https://maps.google.com/?q=29.3759,47.9774');
    }
    markDirty();
  };

  const handleKuwaitFinderLookup = async () => {
    const cleanPaci = paciNumber.replace(/\D/g, '').slice(0, 8);
    if (cleanPaci.length !== 8) {
      setKuwaitFinderMsg('يرجى إدخال الرقم الآلي للعنوان مكوّناً من 8 أرقام صحيحة.');
      return;
    }
    setKuwaitFinderLoading(true);
    setKuwaitFinderMsg('');
    try {
      const res = await apiFetch(`/api/properties/kuwait-finder/${cleanPaci}`);
      if (res.found) {
        if (res.governorate) setGovernorate(res.governorate);
        if (res.area) setArea(res.area);
        if (res.block) setBlock(res.block);
        if (res.street) setStreet(res.street);
        if (res.plot_number) setPlotNumber(res.plot_number);
        if (res.map_url) setMapUrl(res.map_url);
        setKuwaitFinderMsg('تم جلب بيانات العنوان بنجاح. يرجى مراجعتها قبل الحفظ.');
        markDirty();
      } else {
        setKuwaitFinderMsg(res.message || 'تعذر جلب العنوان تلقائياً. يمكنك حفظ الرقم الآلي وإدخال العنوان يدوياً.');
      }
    } catch (err: any) {
      setKuwaitFinderMsg(err.message || 'تعذر جلب العنوان. يمكنك حفظ الرقم الآلي وإدخال العنوان يدوياً.');
    } finally {
      setKuwaitFinderLoading(false);
    }
  };

  const handleAddExternalBroker = async () => {
    if (!newBrokerName.trim()) return;
    try {
      const created = await apiFetch('/api/reports/external-brokers', {
        method: 'POST',
        body: JSON.stringify({
          full_name: newBrokerName.trim(),
          phone: sanitizePhoneInput(newBrokerPhone),
        }),
      });
      setExternalBrokers((prev) => [created, ...prev]);
      setExternalBrokerId(String(created.id));
      setNewBrokerName('');
      setNewBrokerPhone('');
      setShowNewBrokerBox(false);
      markDirty();
    } catch (err: any) {
      setErrorMsg(err.message || 'تعذر إضافة المسوق الخارجي');
    }
  };

  const addIncomeRow = (unit_category: IncomeUnitRow['unit_category']) => {
    setIncomeUnits((prev) => [
      ...prev,
      {
        unit_category,
        model_name: unit_category === 'basement' ? 'سرداب' : '',
        unit_count: 1,
        rental_status: 'مؤجر',
        monthly_rent: '',
        expected_rent: '',
        notes: '',
      },
    ]);
    markDirty();
  };

  const updateIncomeRow = (idx: number, patch: Partial<IncomeUnitRow>) => {
    setIncomeUnits((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
    markDirty();
  };

  const removeIncomeRow = (idx: number) => {
    setIncomeUnits((prev) => prev.filter((_, i) => i !== idx));
    markDirty();
  };

  const handleFilesSelected = async (files: FileList | null, mediaType: 'image' | 'video') => {
    if (!files || files.length === 0) return;
    const arr = Array.from(files);
    if (propertyId) {
      const form = new FormData();
      arr.forEach((f) => form.append('files', f));
      form.append('media_type', mediaType);
      try {
        const uploaded = await apiFetch(`/api/properties/${propertyId}/media`, {
          method: 'POST',
          body: form,
        });
        setMediaList((prev) => [...prev, ...(Array.isArray(uploaded) ? uploaded : [])]);
      } catch (err: any) {
        setErrorMsg(err.message || 'تعذر رفع الملفات');
      }
    } else {
      const queued = arr.map((file) => ({
        file,
        media_type: mediaType,
        preview: URL.createObjectURL(file),
      }));
      setPendingFiles((prev) => [...prev, ...queued]);
    }
    markDirty();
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

  const buildPayload = (isDraft: boolean) => ({
    is_draft: isDraft,
    operation_type: 'sale',
    property_type: propertyType,
    source_type: sourceType,
    assigned_agent_id: sourceType === 'direct_office' && assignedAgentId ? Number(assignedAgentId) : null,
    assigned_agent_name: sourceType === 'direct_office' ? (selectedAgent?.full_name || '') : '',
    assigned_agent_phone: sourceType === 'direct_office' ? (selectedAgent?.phone || '') : '',
    cooperating_office_id: sourceType === 'cooperating_office' && cooperatingOfficeId ? Number(cooperatingOfficeId) : null,
    coop_broker_name: sourceType === 'cooperating_office' ? coopBrokerName : '',
    coop_broker_phone: sourceType === 'cooperating_office' ? coopBrokerPhone : '',
    external_broker_id: sourceType === 'external_broker' && externalBrokerId ? Number(externalBrokerId) : null,
    source_notes: sourceNotes,
    governorate,
    area,
    block,
    street,
    plot_number: plotNumber,
    location_provider: locationProvider,
    paci_number: locationProvider === 'kuwait_finder' ? paciNumber : paciNumber,
    map_url: mapUrl,
    area_sqm: showGroup3 ? (areaSqm ? Number(areaSqm) : null) : (areaSqm ? Number(areaSqm) : null),
    frontage: showGroup3 ? frontage : '',
    land_depth: showGroup3 ? landDepth : '',
    site_nature: showGroup3 ? siteNature : '',
    site_nature_details: showGroup3 ? siteNatureDetails : '',
    building_area_sqm: buildingAreaSqm ? Number(buildingAreaSqm) : null,
    housing_system: housingSystem,
    complex_type: complexType,
    has_private_parking: hasPrivateParking === 'نعم',
    floor_number: floorNumber,
    unit_number: unitNumber,
    activity_type: activityType,
    rental_status: rentalStatus,
    general_specs: {
      floors: floors === 'أخرى' ? customFloors || 'أخرى' : floors,
      custom_floors: customFloors,
      has_basement: hasBasement === 'نعم',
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
      activity_type: activityType,
      finishing: buildingCondition,
    },
    custom_fields_json: customFieldValues,
    revenue_mode: revenueMode,
    monthly_income: liveIncome.actualMonthly,
    expected_monthly_income: liveIncome.expectedMonthly,
    income_units: incomeUnits.map((u) => ({
      unit_category: u.unit_category,
      model_name: u.model_name || (u.unit_category === 'basement' ? 'سرداب' : 'وحدة'),
      unit_count: Number(u.unit_count) || 1,
      rental_status: u.rental_status,
      monthly_rent: Number(u.monthly_rent) || 0,
      expected_rent: Number(u.expected_rent) || 0,
      notes: u.notes,
    })),
    sale_method: saleMethod,
    asking_price: (propertyType === 'land' ? ['limit', 'final', 'on_offer'].includes(saleMethod) : ['limit', 'final'].includes(saleMethod)) && askingPrice ? Number(askingPrice) : null,
    current_offer_price: hasOffer === 'نعم' && currentOfferPrice ? Number(currentOfferPrice) : null,
    offer_date: hasOffer === 'نعم' ? offerDate : undefined,
    followup_status: followupStatus,
    sold_price: followupStatus === 'sold' && soldPrice ? Number(soldPrice) : null,
    sold_date: followupStatus === 'sold' ? soldDate : '',
    sold_source: followupStatus === 'sold' ? soldSource : '',
    public_description: publicDescription,
    notes,
  });

  const handleSave = async (isDraft: boolean) => {
    setErrorMsg('');
    setSuccessMsg('');
    const payload = buildPayload(isDraft);
    const { errors, fieldErrors: fe } = validatePropertyFields(payload, { isDraft, allowCustomType: true });
    if (errors.length > 0) {
      setFieldErrors(fe);
      setErrorMsg(errors[0]);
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
        for (const item of pendingFiles) {
          const fd = new FormData();
          fd.append('files', item.file);
          fd.append('media_type', item.media_type);
          await apiFetch(`/api/properties/${targetId}/media`, { method: 'POST', body: fd });
        }
        setPendingFiles([]);
      }

      if (saved.property_code) setPropertyCode(saved.property_code);
      setIsDirty(false);
      setSuccessMsg(isDraft ? 'تم حفظ العقار كمسودة بنجاح' : `تم حفظ العقار بنجاح${saved.property_code ? ` (${saved.property_code})` : ''}`);
      onSaved();
    } catch (err: any) {
      setErrorMsg(err.message || 'حدث خطأ أثناء حفظ العقار');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelClick = () => {
    if (isDirty) {
      const ok = window.confirm('لديك تعديلات غير محفوظة. هل تريد المغادرة دون حفظ؟');
      if (!ok) return;
    }
    onCancel();
  };

  const previewPropertyObj = {
    ...buildPayload(false),
    id: propertyId || undefined,
    property_code: propertyCode || 'معاينة',
    property_type_name: currentTypeObj?.label,
    assigned_agent_phone: selectedAgent?.phone || companySettings.company_phone,
    created_by_name: createdByName,
    annual_income: liveIncome.actualAnnual,
    roi_percent: liveIncome.actualRoi || 0,
    media: mediaList,
  };

  if (loading) {
    return (
      <div className="p-10 text-center text-slate-500 font-bold">جاري تحميل بيانات العقار...</div>
    );
  }

  return (
    <div className="space-y-4 pb-10" dir="rtl">
      {/* Top Header (Reference Layout Style) */}
      <div className="bg-white rounded-2xl px-5 py-3.5 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleCancelClick}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          رجوع
        </button>

        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-extrabold text-slate-900">
            {propertyId ? `ملف العقار ${propertyCode || `#${propertyId}`}` : 'إدخال عقار جديد'}
          </h1>
          <span className="w-6 h-6 rounded-full bg-slate-900 text-amber-400 inline-flex items-center justify-center">
            <Plus className="w-4 h-4" />
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600">
            مدخل البيانات: <strong className="text-slate-900">{createdByName || user?.full_name}</strong>
          </span>
          {createdAt && (
            <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600" dir="ltr">
              {new Date(createdAt).toLocaleDateString('en-GB')}
            </span>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-sm font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-bold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* First: Property Type Grid (RTL 7 + 1) */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_BLUE} onClick={() => toggleGroup('types')}>
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-amber-600 text-white text-xs font-extrabold inline-flex items-center justify-center">1</span>
            <span className="font-extrabold text-sm">اختيار نوع العقار</span>
          </div>
          {collapsedGroups.types ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronUp className="w-4 h-4 text-slate-500" />}
        </div>
        {!collapsedGroups.types && (
        <div className="p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {activeTypeCards.map((t) => {
            const active = propertyType === t.value;
            return (
              <button
                key={t.value}
                type="button"
                disabled={!isEditMode}
                onClick={() => { setPropertyType(t.value); markDirty(); }}
                className={`relative flex flex-col items-center justify-center gap-2 p-3 rounded-xl border-2 text-xs font-bold transition cursor-pointer ${
                  active
                    ? 'bg-sky-50/90 text-slate-950 border-sky-600 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:bg-amber-50/30'
                }`}
              >
                {active && (
                  <span className="absolute top-1.5 left-1.5 w-4 h-4 rounded-full bg-sky-600 text-white inline-flex items-center justify-center">
                    <Check className="w-3 h-3" />
                  </span>
                )}
                <span className={`p-2 rounded-xl ${active ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-600'}`}>
                  {TYPE_ICON_MAP[t.icon_name] || <Building2 className="w-6 h-6" />}
                </span>
                <span className="text-center leading-tight">{t.label}</span>
              </button>
            );
          })}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowTypeBuilder(true)}
              className="flex flex-col items-center justify-center gap-2 p-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 text-slate-700 hover:border-amber-400 hover:bg-amber-50/40 text-xs font-extrabold transition cursor-pointer"
            >
              <span className="p-2 rounded-full border border-slate-400 text-slate-600">
                <Plus className="w-5 h-5" />
              </span>
              <span className="text-center leading-tight">إضافة نوع عقار جديد</span>
            </button>
          )}
        </div>
        )}
      </div>

      {/* Group 1: مصدر العقار */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_BLUE} onClick={() => toggleGroup('g1')}>
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-amber-600" />
            <span className="font-black text-[1.75rem] leading-tight">مجموعة (1): مصدر العقار</span>
          </div>
          {collapsedGroups.g1 ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronUp className="w-4 h-4 text-slate-500" />}
        </div>
        {!collapsedGroups.g1 && (
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { value: 'direct_office', label: 'عقار مباشر لمكتبنا' },
              { value: 'cooperating_office', label: 'مكتب عقاري متعاون' },
              { value: 'external_broker', label: 'مسوق عقاري خارجي' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={!isEditMode}
                onClick={() => {
                  const next = opt.value as any;
                  setSourceType(next);
                  if (propertyType === 'land') {
                    if (next !== 'direct_office') setAssignedAgentId('');
                    if (next !== 'cooperating_office') {
                      setCooperatingOfficeId('');
                      setCoopBrokerName('');
                      setCoopBrokerPhone('');
                    }
                    if (next !== 'external_broker') setExternalBrokerId('');
                  }
                  markDirty();
                }}
                className={`py-2.5 px-4 rounded-xl border-2 text-sm font-bold transition cursor-pointer ${
                  sourceType === opt.value
                    ? 'bg-slate-900 text-amber-400 border-amber-500'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {sourceType === 'direct_office' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div>
                <label className={LABEL_CLS}>المسوق المسؤول</label>
                <select
                  disabled={!isEditMode}
                  value={assignedAgentId}
                  onChange={(e) => { setAssignedAgentId(e.target.value); markDirty(); }}
                  className={INPUT_CLS}
                >
                  <option value="">اختر الموظف من قائمة موظفينا...</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>{a.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>رقم التلفون (تلقائي)</label>
                <input
                  type="text"
                  readOnly
                  value={selectedAgent?.phone || ''}
                  placeholder="يظهر تلقائياً عند اختيار الموظف"
                  className={`${INPUT_CLS} bg-slate-100 font-mono`}
                  dir="ltr"
                />
              </div>
            </div>
          )}

          {sourceType === 'cooperating_office' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div>
                <label className={LABEL_CLS}>المكتب العقاري المتعاون</label>
                <select
                  disabled={!isEditMode}
                  value={cooperatingOfficeId}
                  onChange={(e) => {
                    const oid = e.target.value;
                    setCooperatingOfficeId(oid);
                    if (propertyType === 'land') {
                      setCoopBrokerName('');
                      setCoopBrokerPhone('');
                    } else {
                      const off = offices.find((o) => String(o.id) === oid);
                      if (off) {
                        setCoopBrokerName(off.contact_person || off.office_name);
                        setCoopBrokerPhone((off.phones || [])[0] || '');
                      } else {
                        setCoopBrokerName('');
                        setCoopBrokerPhone('');
                      }
                    }
                    markDirty();
                  }}
                  className={INPUT_CLS}
                >
                  <option value="">اختر المكتب...</option>
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>{o.office_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>المسوق المسؤول</label>
                {(() => {
                  const staffList = propertyType === 'land'
                    ? (Array.isArray(selectedOffice?.staff_members) ? selectedOffice.staff_members : []).filter((s: any) => s?.name).map((s: any) => ({ name: s.name, phone: s.phone || '', role: s.title || 'موظف' }))
                    : officePersonnel;
                  return staffList.length > 0 ? (
                    <select
                      disabled={!isEditMode || !cooperatingOfficeId}
                      value={coopBrokerName}
                      onChange={(e) => {
                        const person = staffList.find((p: any) => p.name === e.target.value);
                        setCoopBrokerName(e.target.value);
                        setCoopBrokerPhone(person?.phone || '');
                        markDirty();
                      }}
                      className={INPUT_CLS}
                    >
                      <option value="">{cooperatingOfficeId ? 'اختر الموظف من المكتب...' : 'اختر المكتب أولاً'}</option>
                      {staffList.map((p: any, i: number) => (
                        <option key={i} value={p.name}>{p.name}{p.role ? ` (${p.role})` : ''}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled={!isEditMode || (propertyType === 'land' && !cooperatingOfficeId)}
                      value={coopBrokerName}
                      onChange={(e) => { setCoopBrokerName(e.target.value); markDirty(); }}
                      placeholder={cooperatingOfficeId ? 'لا يوجد موظفون مسجلون في هذا المكتب' : 'اختر المكتب أولاً'}
                      className={INPUT_CLS}
                    />
                  );
                })()}
              </div>
              <div>
                <label className={LABEL_CLS}>رقم التلفون</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={8}
                  pattern="\d{8}"
                  readOnly={propertyType === 'land'}
                  disabled={!isEditMode}
                  value={coopBrokerPhone}
                  onChange={(e) => { setCoopBrokerPhone(sanitizePhoneInput(e.target.value)); markDirty(); }}
                  placeholder="يظهر تلقائياً عند اختيار الموظف"
                  className={`${INPUT_CLS} font-mono ${propertyType === 'land' ? 'bg-slate-100' : ''}`}
                  dir="ltr"
                />
              </div>
            </div>
          )}

          {sourceType === 'external_broker' && (
            <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-700">المسوق المسؤول (الوسطاء الخارجيون)</label>
                    {isEditMode && (
                      <button
                        type="button"
                        onClick={() => setShowNewBrokerBox(!showNewBrokerBox)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:text-amber-900"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        إضافة مسوق جديد
                      </button>
                    )}
                  </div>
                  <select
                    disabled={!isEditMode}
                    value={externalBrokerId}
                    onChange={(e) => { setExternalBrokerId(e.target.value); markDirty(); }}
                    className={INPUT_CLS}
                  >
                    <option value="">اختر المسوق الخارجي...</option>
                    {externalBrokers.map((b) => (
                      <option key={b.id} value={b.id}>{b.full_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>رقم هاتف المسوق الخارجي</label>
                  <input
                    type="text"
                    readOnly
                    value={selectedExternalBroker?.phone || '—'}
                    className={`${INPUT_CLS} bg-slate-100 font-mono`}
                    dir="ltr"
                  />
                </div>
              </div>

              {showNewBrokerBox && (
                <div className="p-3 bg-white border border-amber-300 rounded-xl flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[160px]">
                    <label className={LABEL_CLS}>اسم المسوق الخارجي</label>
                    <input
                      type="text"
                      value={newBrokerName}
                      onChange={(e) => setNewBrokerName(e.target.value)}
                      className={INPUT_CLS}
                      placeholder="الاسم الكامل"
                    />
                  </div>
                  <div className="w-40">
                    <label className={LABEL_CLS}>رقم الهاتف (8 أرقام)</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={8}
                      pattern="\d{8}"
                      value={newBrokerPhone}
                      onChange={(e) => setNewBrokerPhone(sanitizePhoneInput(e.target.value))}
                      className={`${INPUT_CLS} font-mono`}
                      dir="ltr"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddExternalBroker}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-amber-400 text-xs font-bold"
                  >
                    حفظ وإضافة
                  </button>
                </div>
              )}
            </div>
          )}

          <div>
            <label className={LABEL_CLS}>ملاحظات المصدر (اختياري — مثلاً المكاتب المشاركة أو تفاصيل الإحالة)</label>
            <textarea
              disabled={!isEditMode}
              value={sourceNotes}
              onChange={(e) => { setSourceNotes(e.target.value); markDirty(); }}
              rows={2}
              placeholder="أي ملاحظات داخلية تخص مصدر العقار..."
              className={INPUT_CLS}
            />
          </div>
        </div>
        )}
      </div>

      {/* Group 2: عنوان العقار والموقع والصور والفيديو */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_BLUE} onClick={() => toggleGroup('g2')}>
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-amber-600" />
            <span className="font-black text-[1.75rem] leading-tight">مجموعة (2): العنوان</span>
          </div>
          {collapsedGroups.g2 ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronUp className="w-4 h-4 text-slate-500" />}
        </div>
        {!collapsedGroups.g2 && (
        <div className="p-5 space-y-4">
          {propertyType === 'land' ? (
            <>
              {/* Land Order: المحافظة -> المنطقة -> القطعة -> الشارع -> رقم العقار */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <div>
                  <label className={LABEL_CLS}>المحافظة *</label>
                  <select
                    disabled={!isEditMode}
                    value={governorate}
                    onChange={(e) => {
                      const nextGov = e.target.value;
                      setGovernorate(nextGov);
                      const validAreas = (KUWAIT_LOCATIONS as any)[nextGov] || [];
                      if (area && !validAreas.includes(area)) {
                        setArea('');
                      }
                      markDirty();
                    }}
                    className={`${INPUT_CLS} ${fieldErrors.governorate ? 'border-red-500' : ''}`}
                  >
                    <option value="">اختر المحافظة...</option>
                    {GOVERNORATES.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>المنطقة *</label>
                  <select
                    disabled={!isEditMode || !governorate}
                    value={area}
                    onChange={(e) => { setArea(e.target.value); markDirty(); }}
                    className={`${INPUT_CLS} ${fieldErrors.area ? 'border-red-500' : ''}`}
                  >
                    <option value="">{governorate ? 'اختر المنطقة...' : 'اختر المحافظة أولاً'}</option>
                    {((KUWAIT_LOCATIONS as any)[governorate] || []).map((ar: string) => (
                      <option key={ar} value={ar}>{ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>القطعة</label>
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={block}
                    onChange={(e) => { setBlock(e.target.value); markDirty(); }}
                    placeholder="مثال: 4"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>الشارع</label>
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={street}
                    onChange={(e) => { setStreet(e.target.value); markDirty(); }}
                    placeholder="رقم أو اسم الشارع"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>رقم العقار</label>
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={plotNumber}
                    onChange={(e) => { setPlotNumber(e.target.value); markDirty(); }}
                    placeholder="رقم العقار"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              {/* Google Maps / Kuwait Finder Toggle */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 ml-2">أداة تحديد الموقع:</span>
                  <button
                    type="button"
                    disabled={!isEditMode}
                    onClick={() => { setLocationProvider('google'); setKuwaitFinderMsg(''); markDirty(); }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      locationProvider === 'google'
                        ? 'bg-slate-900 text-amber-400 border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    خرائط Google
                  </button>
                  <button
                    type="button"
                    disabled={!isEditMode}
                    onClick={() => { setLocationProvider('kuwait_finder'); markDirty(); }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      locationProvider === 'kuwait_finder'
                        ? 'bg-slate-900 text-amber-400 border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    كويت فايندر
                  </button>
                </div>

                {locationProvider === 'kuwait_finder' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-end gap-2.5">
                      <div className="w-56">
                        <label className={LABEL_CLS}>الرقم الآلي للعنوان</label>
                        <input
                          type="text"
                          disabled={!isEditMode}
                          value={paciNumber}
                          onChange={(e) => { setPaciNumber(sanitizePhoneInput(e.target.value)); markDirty(); }}
                          placeholder="8 أرقام"
                          className={`${INPUT_CLS} font-mono`}
                          dir="ltr"
                        />
                      </div>
                      {isEditMode && (
                        <button
                          type="button"
                          disabled={kuwaitFinderLoading}
                          onClick={handleKuwaitFinderLookup}
                          className="px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          {kuwaitFinderLoading ? 'جاري الجلب...' : 'جلب العنوان'}
                        </button>
                      )}
                    </div>
                    {kuwaitFinderMsg && (
                      <div className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                        {kuwaitFinderMsg}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex-1 min-w-[240px]">
                    <label className={LABEL_CLS}>رابط الموقع أو الإحداثيات (اختياري)</label>
                    <input
                      type="text"
                      disabled={!isEditMode}
                      value={mapUrl}
                      onChange={(e) => { setMapUrl(e.target.value); markDirty(); }}
                      placeholder="https://maps.google.com/?q=..."
                      className={INPUT_CLS}
                      dir="ltr"
                    />
                  </div>
                  {isEditMode && (
                    <button
                      type="button"
                      onClick={handleSmartMapCoords}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-50 text-amber-900 border border-amber-300 text-xs font-bold hover:bg-amber-100"
                    >
                      <MapPin className="w-4 h-4 text-amber-700" />
                      تحديد الموقع على الخريطة
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <div>
                  <label className={LABEL_CLS}>المحافظة *</label>
                  <select
                    disabled={!isEditMode}
                    value={governorate}
                    onChange={(e) => {
                      const nextGov = e.target.value;
                      setGovernorate(nextGov);
                      const validAreas = (KUWAIT_LOCATIONS as any)[nextGov] || [];
                      if (area && !validAreas.includes(area)) {
                        setArea('');
                      }
                      markDirty();
                    }}
                    className={`${INPUT_CLS} ${fieldErrors.governorate ? 'border-red-500' : ''}`}
                  >
                    <option value="">اختر المحافظة...</option>
                    {GOVERNORATES.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>المنطقة *</label>
                  <select
                    disabled={!isEditMode || !governorate}
                    value={area}
                    onChange={(e) => { setArea(e.target.value); markDirty(); }}
                    className={`${INPUT_CLS} ${fieldErrors.area ? 'border-red-500' : ''}`}
                  >
                    <option value="">{governorate ? 'اختر المنطقة...' : 'اختر المحافظة أولاً'}</option>
                    {((KUWAIT_LOCATIONS as any)[governorate] || []).map((ar: string) => (
                      <option key={ar} value={ar}>{ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>القطعة</label>
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={block}
                    onChange={(e) => { setBlock(e.target.value); markDirty(); }}
                    placeholder="مثال: 4"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>الشارع</label>
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={street}
                    onChange={(e) => { setStreet(e.target.value); markDirty(); }}
                    placeholder="رقم أو اسم الشارع"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>رقم العقار / القسيمة / المبنى</label>
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={plotNumber}
                    onChange={(e) => { setPlotNumber(e.target.value); markDirty(); }}
                    placeholder="رقم العقار"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[240px]">
                  <label className={LABEL_CLS}>رابط الموقع أو الإحداثيات (اختياري)</label>
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={mapUrl}
                    onChange={(e) => { setMapUrl(e.target.value); markDirty(); }}
                    placeholder="https://maps.google.com/?q=..."
                    className={INPUT_CLS}
                    dir="ltr"
                  />
                </div>
                {isEditMode && (
                  <button
                    type="button"
                    onClick={handleSmartMapCoords}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-50 text-amber-900 border border-amber-300 text-xs font-bold hover:bg-amber-100"
                  >
                    <MapPin className="w-4 h-4 text-amber-700" />
                    تحديد الموقع على الخريطة
                  </button>
                )}
              </div>
            </>
          )}

          {/* Photos & Videos (Optional) */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">صور وفيديو العقار (اختياري)</div>
              {isEditMode && (
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-amber-400 text-xs font-bold cursor-pointer hover:bg-slate-800">
                    <ImageIcon className="w-3.5 h-3.5" />
                    رفع صور
                    <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => handleFilesSelected(e.target.files, 'image')} />
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer hover:bg-slate-100">
                    <Video className="w-3.5 h-3.5" />
                    رفع فيديو
                    <input type="file" multiple accept="video/*" className="hidden" onChange={(e) => handleFilesSelected(e.target.files, 'video')} />
                  </label>
                </div>
              )}
            </div>

            {(mediaList.length > 0 || pendingFiles.length > 0) ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                {mediaList.map((m) => (
                  <div key={m.id} className="relative group rounded-xl overflow-hidden border border-slate-200 bg-white aspect-square">
                    {m.media_type === 'video' ? (
                      <video src={m.file_path} controls className="w-full h-full object-cover" />
                    ) : (
                      <img src={m.file_path} alt="" className="w-full h-full object-cover" />
                    )}
                    {isEditMode && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMedia(m.id)}
                        className="absolute top-1.5 left-1.5 p-1 rounded-full bg-red-600 text-white opacity-90 hover:opacity-100"
                        title="حذف"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                {pendingFiles.map((pf, idx) => (
                  <div key={idx} className="relative rounded-xl overflow-hidden border border-amber-300 bg-white aspect-square">
                    {pf.media_type === 'video' ? (
                      <video src={pf.preview} className="w-full h-full object-cover" />
                    ) : (
                      <img src={pf.preview} alt="" className="w-full h-full object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1.5 left-1.5 p-1 rounded-full bg-red-600 text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">لا توجد صور أو فيديوهات مرفقة حالياً (يمكن الحفظ بدون صور).</p>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Group 3: خصائص موقع العقار (hidden for apartment, shop, office) */}
      {showGroup3 && (
        <div className={CARD_CLS}>
          <div className={CARD_HDR_GREEN} onClick={() => toggleGroup('g3')}>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-700" />
              <span className="font-black text-[1.75rem] leading-tight">مجموعة (3): المساحة و طبيعة الموقع</span>
            </div>
            {collapsedGroups.g3 ? <ChevronDown className="w-4 h-4 text-emerald-700" /> : <ChevronUp className="w-4 h-4 text-emerald-700" />}
          </div>
          {!collapsedGroups.g3 && (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div>
              <label className={LABEL_CLS}>المساحة (م²)</label>
              <input
                type="number"
                disabled={!isEditMode}
                value={areaSqm}
                onChange={(e) => { setAreaSqm(e.target.value); markDirty(); }}
                placeholder="مثال: 400"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>عرض الواجهة (م)</label>
              <input
                type="text"
                disabled={!isEditMode}
                value={frontage}
                onChange={(e) => { setFrontage(e.target.value); markDirty(); }}
                placeholder="مثال: 20"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>عمق الأرض (م)</label>
              <input
                type="text"
                disabled={!isEditMode}
                value={landDepth}
                onChange={(e) => { setLandDepth(e.target.value); markDirty(); }}
                placeholder="مثال: 20"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>طبيعة الموقع</label>
              <select
                disabled={!isEditMode}
                value={siteNature}
                onChange={(e) => { setSiteNature(e.target.value); markDirty(); }}
                className={INPUT_CLS}
              >
                <option value="">اختر طبيعة الموقع...</option>
                {siteNatures.map((sn) => (
                  <option key={sn} value={sn}>{sn}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>ملاحظات الموقع</label>
              <input
                type="text"
                disabled={!isEditMode}
                value={siteNatureDetails}
                onChange={(e) => { setSiteNatureDetails(e.target.value); markDirty(); }}
                placeholder="ارتداد، ساحة، شارع رئيسي..."
                className={INPUT_CLS}
              />
            </div>
          </div>
          )}
        </div>
      )}

      {/* Group 4: مواصفات العقار (Dynamic per type) */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_BLUE} onClick={() => toggleGroup('g4')}>
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-amber-600" />
            <span className="font-black text-[1.75rem] leading-tight">مجموعة (4): مواصفات العقار ({currentTypeObj?.label})</span>
          </div>
          {collapsedGroups.g4 ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronUp className="w-4 h-4 text-slate-500" />}
        </div>
        {!collapsedGroups.g4 && (
        <div className="p-5 space-y-5">
          {propertyType === 'land' && (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">
              أرض فضاء: تم الاكتفاء بخصائص الموقع أعلاه. يمكنك إضافة أي تفاصيل إضافية في الملاحظات أدناه.
            </p>
          )}

          {propertyType === 'villa' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className={LABEL_CLS}>عدد الأدوار</label>
                <select disabled={!isEditMode} value={floors} onChange={(e) => { setFloors(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {VILLA_FLOORS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                {floors === 'أخرى' && (
                  <input
                    type="text"
                    disabled={!isEditMode}
                    value={customFloors}
                    onChange={(e) => { setCustomFloors(e.target.value); markDirty(); }}
                    placeholder="حدد عدد الأدوار"
                    className={`${INPUT_CLS} mt-2`}
                  />
                )}
              </div>
              <div>
                <label className={LABEL_CLS}>وجود سرداب</label>
                <select disabled={!isEditMode} value={hasBasement} onChange={(e) => { setHasBasement(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="لا">لا</option>
                  <option value="نعم">نعم</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>مصعد</label>
                <select disabled={!isEditMode} value={hasElevator} onChange={(e) => { setHasElevator(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="لا">لا</option>
                  <option value="نعم">نعم</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>عمر البناء (سنوات)</label>
                <input type="number" disabled={!isEditMode} value={buildingAge} onChange={(e) => { setBuildingAge(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>مسطح البناء (م²)</label>
                <input type="number" disabled={!isEditMode} value={buildingAreaSqm} onChange={(e) => { setBuildingAreaSqm(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد مواقف السيارات</label>
                <input type="number" disabled={!isEditMode} value={parking} onChange={(e) => { setParking(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>حالة العقار</label>
                <select disabled={!isEditMode} value={buildingCondition} onChange={(e) => { setBuildingCondition(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {BUILDING_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>نظام السكن</label>
                <select disabled={!isEditMode} value={housingSystem} onChange={(e) => { setHousingSystem(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {HOUSING_SYSTEMS.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
            </div>
          )}

          {isIncomeBuilding && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {propertyType === 'commercial_complex' && (
                <div>
                  <label className={LABEL_CLS}>نوع المجمع</label>
                  <select disabled={!isEditMode} value={complexType} onChange={(e) => { setComplexType(e.target.value); markDirty(); }} className={INPUT_CLS}>
                    {COMPLEX_TYPES.map((ct) => <option key={ct} value={ct}>{ct}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className={LABEL_CLS}>عدد الأدوار (بدون السرداب)</label>
                <select disabled={!isEditMode} value={floors} onChange={(e) => { setFloors(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {Array.from({ length: 50 }, (_, i) => String(i + 1)).map((n) => <option key={n} value={n}>{n}</option>)}
                  <option value="أخرى">أخرى</option>
                </select>
                {floors === 'أخرى' && (
                  <input type="text" disabled={!isEditMode} value={customFloors} onChange={(e) => { setCustomFloors(e.target.value); markDirty(); }} placeholder="حدد الأدوار" className={`${INPUT_CLS} mt-2`} />
                )}
              </div>
              <div>
                <label className={LABEL_CLS}>وجود سرداب</label>
                <select disabled={!isEditMode} value={hasBasement} onChange={(e) => { setHasBasement(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                  <option value="لا">لا</option>
                  <option value="نعم">نعم</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>عمر المبنى (سنوات)</label>
                <input type="number" disabled={!isEditMode} value={buildingAge} onChange={(e) => { setBuildingAge(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>حالة العقار</label>
                <select disabled={!isEditMode} value={buildingCondition} onChange={(e) => { setBuildingCondition(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {BUILDING_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>عدد المصاعد</label>
                <input type="number" disabled={!isEditMode} value={elevatorsCount} onChange={(e) => { setElevatorsCount(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              {propertyType === 'commercial_complex' && (
                <div>
                  <label className={LABEL_CLS}>مواقف خاصة</label>
                  <select disabled={!isEditMode} value={hasPrivateParking} onChange={(e) => { setHasPrivateParking(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                    <option value="لا">لا</option>
                    <option value="نعم">نعم</option>
                  </select>
                </div>
              )}
              <div>
                <label className={LABEL_CLS}>عدد مواقف السيارات</label>
                <input type="number" disabled={!isEditMode} value={parking} onChange={(e) => { setParking(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
            </div>
          )}

          {propertyType === 'ownership_apartment' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className={LABEL_CLS}>الدور</label>
                <input type="text" disabled={!isEditMode} value={floorNumber} onChange={(e) => { setFloorNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم الشقة</label>
                <input type="text" disabled={!isEditMode} value={unitNumber} onChange={(e) => { setUnitNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>المساحة (م²)</label>
                <input type="number" disabled={!isEditMode} value={areaSqm} onChange={(e) => { setAreaSqm(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد الغرف</label>
                <input type="number" disabled={!isEditMode} value={bedrooms} onChange={(e) => { setBedrooms(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد الصالات</label>
                <input type="number" disabled={!isEditMode} value={halls} onChange={(e) => { setHalls(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد الحمامات</label>
                <input type="number" disabled={!isEditMode} value={bathrooms} onChange={(e) => { setBathrooms(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>عدد المواقف</label>
                <input type="number" disabled={!isEditMode} value={parking} onChange={(e) => { setParking(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>حالة الشقة</label>
                <select disabled={!isEditMode} value={buildingCondition} onChange={(e) => { setBuildingCondition(e.target.value); markDirty(); }} className={INPUT_CLS}>
                  <option value="">اختر...</option>
                  {APARTMENT_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>
          )}

          {propertyType === 'shop' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className={LABEL_CLS}>المساحة (م²)</label>
                <input type="number" disabled={!isEditMode} value={areaSqm} onChange={(e) => { setAreaSqm(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم المحل</label>
                <input type="text" disabled={!isEditMode} value={unitNumber} onChange={(e) => { setUnitNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>النشاط</label>
                <input type="text" disabled={!isEditMode} value={activityType} onChange={(e) => { setActivityType(e.target.value); markDirty(); }} placeholder="نشاط المحل" className={INPUT_CLS} />
              </div>
            </div>
          )}

          {propertyType === 'office' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className={LABEL_CLS}>المساحة (م²)</label>
                <input type="number" disabled={!isEditMode} value={areaSqm} onChange={(e) => { setAreaSqm(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم الدور</label>
                <input type="text" disabled={!isEditMode} value={floorNumber} onChange={(e) => { setFloorNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>رقم المكتب</label>
                <input type="text" disabled={!isEditMode} value={unitNumber} onChange={(e) => { setUnitNumber(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
            </div>
          )}

          {/* Custom Type Dynamic Fields */}
          {currentTypeObj && !currentTypeObj.is_system && currentTypeObj.custom_fields_config?.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {currentTypeObj.custom_fields_config.map((cf: any) => (
                <div key={cf.key}>
                  <label className={LABEL_CLS}>{cf.label}{cf.required ? ' *' : ''}</label>
                  {cf.type === 'select' ? (
                    <select
                      disabled={!isEditMode}
                      value={customFieldValues[cf.key] || ''}
                      onChange={(e) => { setCustomFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value })); markDirty(); }}
                      className={INPUT_CLS}
                    >
                      <option value="">اختر...</option>
                      {(cf.options || []).map((o: string) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : cf.type === 'boolean' ? (
                    <select
                      disabled={!isEditMode}
                      value={customFieldValues[cf.key] || 'لا'}
                      onChange={(e) => { setCustomFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value })); markDirty(); }}
                      className={INPUT_CLS}
                    >
                      <option value="لا">لا</option>
                      <option value="نعم">نعم</option>
                    </select>
                  ) : (
                    <input
                      type={cf.type === 'number' ? 'number' : 'text'}
                      disabled={!isEditMode}
                      value={customFieldValues[cf.key] || ''}
                      onChange={(e) => { setCustomFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value })); markDirty(); }}
                      className={INPUT_CLS}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Revenue Section */}
          {showRevenueSection && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                  <Calculator className="w-4 h-4 text-amber-600" />
                  <span>بيانات الإيرادات والعائد</span>
                </div>
                {isIncomeBuilding && (
                  <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs">
                    <button
                      type="button"
                      disabled={!isEditMode}
                      onClick={() => { setRevenueMode('total'); markDirty(); }}
                      className={`px-3 py-1 rounded-lg font-bold ${revenueMode === 'total' ? 'bg-slate-900 text-amber-400' : 'text-slate-600'}`}
                    >
                      إدخال إجمالي
                    </button>
                    <button
                      type="button"
                      disabled={!isEditMode}
                      onClick={() => { setRevenueMode('detailed'); markDirty(); }}
                      className={`px-3 py-1 rounded-lg font-bold ${revenueMode === 'detailed' ? 'bg-slate-900 text-amber-400' : 'text-slate-600'}`}
                    >
                      إدخال تفصيلي
                    </button>
                  </div>
                )}
              </div>

              {isSingleUnitIncome ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={LABEL_CLS}>حالة التأجير</label>
                    <select disabled={!isEditMode} value={rentalStatus} onChange={(e) => { setRentalStatus(e.target.value as any); markDirty(); }} className={INPUT_CLS}>
                      <option value="مؤجر">{propertyType === 'ownership_apartment' ? 'مؤجرة' : 'مؤجر'}</option>
                      <option value="شاغر">{propertyType === 'ownership_apartment' ? 'شاغرة' : 'شاغر'}</option>
                    </select>
                  </div>
                  {rentalStatus === 'مؤجر' ? (
                    <div>
                      <label className={LABEL_CLS}>الإيجار الشهري الفعلي (د.ك)</label>
                      <input type="text" inputMode="numeric" disabled={!isEditMode} value={formatAmountInput(manualMonthlyIncome)} onChange={(e) => { setManualMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
                    </div>
                  ) : (
                    <div>
                      <label className={LABEL_CLS}>الإيجار الشهري المتوقع (د.ك)</label>
                      <input type="text" inputMode="numeric" disabled={!isEditMode} value={formatAmountInput(manualExpectedMonthlyIncome)} onChange={(e) => { setManualExpectedMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
                    </div>
                  )}
                </div>
              ) : revenueMode === 'total' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={LABEL_CLS}>إجمالي الإيجار الشهري الفعلي (د.ك)</label>
                    <input type="text" inputMode="numeric" disabled={!isEditMode} value={formatAmountInput(manualMonthlyIncome)} onChange={(e) => { setManualMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>إجمالي الإيجار الشهري المتوقع (د.ك)</label>
                    <input type="text" inputMode="numeric" disabled={!isEditMode} value={formatAmountInput(manualExpectedMonthlyIncome)} onChange={(e) => { setManualExpectedMonthlyIncome(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {isEditMode && (
                    <div className="flex flex-wrap gap-2">
                      {propertyType === 'investment_building' && (
                        <button type="button" onClick={() => addIncomeRow('apartment_model')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-amber-400 text-xs font-bold">
                          <Plus className="w-3.5 h-3.5" /> إضافة شقة / مجموعة شقق
                        </button>
                      )}
                      <button type="button" onClick={() => addIncomeRow('shop')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold">
                        <Plus className="w-3.5 h-3.5" /> إضافة محل
                      </button>
                      <button type="button" onClick={() => addIncomeRow('office')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold">
                        <Plus className="w-3.5 h-3.5" /> إضافة مكتب
                      </button>
                      <button type="button" onClick={() => addIncomeRow('basement')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold">
                        <Plus className="w-3.5 h-3.5" /> إضافة سرداب
                      </button>
                    </div>
                  )}

                  {incomeUnits.map((u, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-6 gap-2 bg-white p-3 rounded-xl border border-slate-200 items-end">
                      <div className="sm:col-span-2">
                        <label className={LABEL_CLS}>
                          {u.unit_category === 'apartment_model' ? 'نوع الشقة / الوصف' : u.unit_category === 'shop' ? 'رقم المحل' : u.unit_category === 'office' ? 'رقم المكتب' : 'السرداب'}
                        </label>
                        <input type="text" disabled={!isEditMode} value={u.model_name} onChange={(e) => updateIncomeRow(idx, { model_name: e.target.value })} className={INPUT_CLS} />
                      </div>
                      {u.unit_category === 'apartment_model' && (
                        <div>
                          <label className={LABEL_CLS}>العدد</label>
                          <input type="number" min={1} disabled={!isEditMode} value={u.unit_count} onChange={(e) => updateIncomeRow(idx, { unit_count: Number(e.target.value) || 1 })} className={INPUT_CLS} />
                        </div>
                      )}
                      <div>
                        <label className={LABEL_CLS}>الحالة</label>
                        <select disabled={!isEditMode} value={u.rental_status} onChange={(e) => updateIncomeRow(idx, { rental_status: e.target.value as any })} className={INPUT_CLS}>
                          <option value="مؤجر">مؤجر</option>
                          <option value="شاغر">شاغر</option>
                        </select>
                      </div>
                      <div>
                        <label className={LABEL_CLS}>{u.rental_status === 'مؤجر' ? 'الإيجار الشهري' : 'المتوقع شهرياً'}</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={!isEditMode}
                          value={formatAmountInput(u.rental_status === 'مؤجر' ? u.monthly_rent : u.expected_rent)}
                          onChange={(e) => updateIncomeRow(idx, u.rental_status === 'مؤجر' ? { monthly_rent: sanitizeWholeAmountInput(e.target.value) } : { expected_rent: sanitizeWholeAmountInput(e.target.value) })}
                          className={INPUT_CLS}
                          dir="ltr"
                        />
                      </div>
                      {isEditMode && (
                        <button type="button" onClick={() => removeIncomeRow(idx)} className="p-2 text-red-500 hover:bg-red-50 rounded-xl justify-self-start">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Auto-Calculated Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-bold">الدخل الشهري الفعلي</div>
                  <div className="text-base font-extrabold text-slate-900">{liveIncome.actualMonthly.toLocaleString('en-US')} د.ك</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-bold">الدخل السنوي الفعلي</div>
                  <div className="text-base font-extrabold text-emerald-700">{liveIncome.actualAnnual.toLocaleString('en-US')} د.ك</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-bold">الدخل السنوي المتوقع</div>
                  <div className="text-base font-extrabold text-amber-700">{liveIncome.expectedAnnual.toLocaleString('en-US')} د.ك</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 font-bold">نسبة العائد السنوي</div>
                  <div className="text-base font-extrabold text-slate-900">
                    {liveIncome.actualRoi !== null ? `${liveIncome.actualRoi}%` : '—'}
                    {liveIncome.expectedRoi !== null && liveIncome.expectedRoi !== liveIncome.actualRoi && (
                      <span className="text-[11px] text-amber-700 mr-1">(متوقع {liveIncome.expectedRoi}%)</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className={LABEL_CLS}>{propertyType === 'land' ? 'ملاحظات إضافية' : 'ملاحظات إضافية / الوصف العام للعقار (اختياري)'}</label>
            <textarea
              disabled={!isEditMode}
              value={publicDescription}
              onChange={(e) => { setPublicDescription(e.target.value); markDirty(); }}
              rows={2}
              placeholder={propertyType === 'land' ? 'أدخل أي مواصفات إضافية للأرض...' : 'أي مواصفات عامة إضافية قابلة للعرض...'}
              className={INPUT_CLS}
            />
          </div>
        </div>
        )}
      </div>

      {/* Group 5: بيانات العرض والبيع */}
      <div className={CARD_CLS}>
        <div className={CARD_HDR_GOLD} onClick={() => toggleGroup('g5')}>
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-amber-700" />
            <span className="font-black text-[1.75rem] leading-tight">مجموعة (5): السعر</span>
          </div>
          {collapsedGroups.g5 ? <ChevronDown className="w-4 h-4 text-amber-700" /> : <ChevronUp className="w-4 h-4 text-amber-700" />}
        </div>
        {!collapsedGroups.g5 && (
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={LABEL_CLS}>طريقة البيع</label>
              <select
                disabled={!isEditMode}
                value={saleMethod}
                onChange={(e) => { setSaleMethod(e.target.value as any); markDirty(); }}
                className={INPUT_CLS}
              >
                {SALE_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>

            {((propertyType === 'land' && ['limit', 'final', 'on_offer'].includes(saleMethod)) || ['limit', 'final'].includes(saleMethod)) && (
              <div>
                <label className={LABEL_CLS}>
                  {propertyType === 'land'
                    ? `المبلغ (${SALE_METHODS.find((m) => m.value === saleMethod)?.label || ''}) د.ك`
                    : `السعر المطلوب (${saleMethod === 'limit' ? 'حد' : 'نهائي'}) د.ك (اختياري)`}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={!isEditMode}
                  value={formatAmountInput(askingPrice)}
                  onChange={(e) => { setAskingPrice(sanitizeWholeAmountInput(e.target.value)); markDirty(); }}
                  placeholder="مثال: 350,000"
                  className={`${INPUT_CLS} font-mono`}
                  dir="ltr"
                />
              </div>
            )}

            <div>
              <label className={LABEL_CLS}>حالة العقار</label>
              <select
                disabled={!isEditMode}
                value={followupStatus}
                onChange={(e) => { setFollowupStatus(e.target.value); markDirty(); }}
                className={INPUT_CLS}
              >
                {FOLLOW_UP_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>
          </div>

          {followupStatus === 'sold' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-emerald-50 border border-emerald-200 p-4 rounded-xl">
              <div>
                <label className={LABEL_CLS}>سعر البيع الفعلي (د.ك)</label>
                <input type="text" inputMode="numeric" disabled={!isEditMode} value={formatAmountInput(soldPrice)} onChange={(e) => { setSoldPrice(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={INPUT_CLS} dir="ltr" />
              </div>
              <div>
                <label className={LABEL_CLS}>تاريخ البيع</label>
                <input type="date" disabled={!isEditMode} value={soldDate} onChange={(e) => { setSoldDate(e.target.value); markDirty(); }} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>جهة البيع</label>
                <input type="text" disabled={!isEditMode} value={soldSource} onChange={(e) => { setSoldSource(e.target.value); markDirty(); }} placeholder="مباشر / مكتب متعاون..." className={INPUT_CLS} />
              </div>
            </div>
          )}

          {/* Independent Somo section */}
          <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
              <div>
                <label className={LABEL_CLS}>{propertyType === 'land' ? 'هل تمت المساومة؟' : 'تسجيل السوم — هل توجد سومة حالية؟'}</label>
                <select
                  disabled={!isEditMode}
                  value={hasOffer}
                  onChange={(e) => {
                    const ans = e.target.value as 'نعم' | 'لا';
                    setHasOffer(ans);
                    if (ans === 'لا') {
                      setCurrentOfferPrice('');
                    }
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
                    <label className={LABEL_CLS}>{propertyType === 'land' ? 'مبلغ السوم (د.ك)' : 'قيمة السوم (د.ك)'}</label>
                    <input type="text" inputMode="numeric" disabled={!isEditMode} value={formatAmountInput(currentOfferPrice)} onChange={(e) => { setCurrentOfferPrice(sanitizeWholeAmountInput(e.target.value)); markDirty(); }} className={`${INPUT_CLS} font-mono`} dir="ltr" />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>تاريخ السوم</label>
                    <input type="date" disabled={!isEditMode} value={offerDate} onChange={(e) => { setOfferDate(e.target.value); markDirty(); }} className={INPUT_CLS} />
                  </div>
                </>
              )}
            </div>
            {offerHistory.length > 0 && (
              <div className="text-xs text-slate-600 pt-2 border-t border-amber-200/70">
                <div className="font-bold mb-1">سجل السومات السابقة:</div>
                <div className="flex flex-wrap gap-2">
                  {offerHistory.map((o: any, i: number) => (
                    <span key={i} className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 font-bold">
                      {Number(o.offer_amount).toLocaleString('en-US')} د.ك ({o.offer_date})
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className={LABEL_CLS}>ملاحظات داخلية خاصة بالمكتب (لا تظهر في المشاركة)</label>
            <textarea
              disabled={!isEditMode}
              value={notes}
              onChange={(e) => { setNotes(e.target.value); markDirty(); }}
              rows={2}
              className={INPUT_CLS}
            />
          </div>
        </div>
        )}
      </div>

      {/* Audit log history if existing */}
      {auditLogs.length > 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs text-slate-600">
          <div className="font-bold text-slate-800 mb-2">سجل التعديلات:</div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {auditLogs.map((l: any) => (
              <div key={l.id} className="flex justify-between">
                <span>{l.user_name}: {l.details}</span>
                <span dir="ltr">{new Date(l.created_at).toLocaleString('en-GB')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Control Bar (Reference Design Style) */}
      <div className="sticky bottom-3 z-20 bg-white rounded-2xl p-3.5 shadow-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {isEditMode && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm cursor-pointer disabled:opacity-60 shadow-xs"
              >
                <Save className="w-4 h-4" />
                {saving ? 'جاري الحفظ...' : 'حفظ العقار'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-sm border border-amber-300 cursor-pointer disabled:opacity-60"
              >
                <FileText className="w-4 h-4 text-amber-700" />
                حفظ كمسودة
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => { setA4Visibility({}); setShowA4Modal(true); }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-slate-800 font-bold text-sm border border-sky-200 cursor-pointer"
          >
            <Eye className="w-4 h-4 text-sky-700" />
            معاينة PDF
          </button>
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold text-sm cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            مشاركة العقار
          </button>
          {propertyId && !isEditMode && (
            <button
              type="button"
              onClick={() => setIsEditMode(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-extrabold text-sm cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              تعديل البيانات
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleCancelClick}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-sm cursor-pointer"
        >
          <X className="w-4 h-4" />
          إلغاء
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
    </div>
  );
};
