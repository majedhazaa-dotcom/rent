import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2, ListChecks, MapPin, Sliders, Sparkles, Bell, MessageSquare,
  Printer, Cog, Save, Plus, RotateCcw, Upload, Eye, Trash2, CheckCircle2, AlertTriangle, Lock
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { DEFAULT_PRINT_CONFIG, LIST_CATEGORIES } from '../../shared/generalSettingsDefaults';
import { PROPERTY_TYPES } from '../../shared/constants';

type TabKey = 'company' | 'lists' | 'locations' | 'fields' | 'matching' | 'alerts' | 'templates' | 'print' | 'operations';

const TABS: { key: TabKey; label: string; perm: string; icon: React.ReactNode }[] = [
  { key: 'company', label: 'بيانات الشركة والهوية', perm: 'settings_company', icon: <Building2 className="w-4 h-4" /> },
  { key: 'lists', label: 'إدارة القوائم', perm: 'settings_lists', icon: <ListChecks className="w-4 h-4" /> },
  { key: 'locations', label: 'المحافظات والمناطق', perm: 'settings_lists', icon: <MapPin className="w-4 h-4" /> },
  { key: 'fields', label: 'حقول العقارات والطلبات', perm: 'settings_fields', icon: <Sliders className="w-4 h-4" /> },
  { key: 'matching', label: 'المطابقة والفرص', perm: 'settings_matching', icon: <Sparkles className="w-4 h-4" /> },
  { key: 'alerts', label: 'التنبيهات والمتابعة', perm: 'settings_alerts', icon: <Bell className="w-4 h-4" /> },
  { key: 'templates', label: 'قوالب الرسائل والعروض', perm: 'settings_templates', icon: <MessageSquare className="w-4 h-4" /> },
  { key: 'print', label: 'إعدادات الطباعة وPDF', perm: 'settings_print', icon: <Printer className="w-4 h-4" /> },
  { key: 'operations', label: 'الإعدادات التشغيلية', perm: 'settings_operations', icon: <Cog className="w-4 h-4" /> },
];

const parseJson = <T,>(raw: any, fallback: T): T => {
  if (raw && typeof raw === 'object') return raw as T;
  try { return JSON.parse(String(raw || '')) as T; } catch { return fallback; }
};

export const GeneralSettingsView: React.FC<{
  user: any;
  onSettingsUpdated: () => void;
}> = ({ user, onSettingsUpdated }) => {
  const [tab, setTab] = useState<TabKey>('company');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [settings, setSettings] = useState<Record<string, string>>({});
  const [lists, setLists] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [fields, setFields] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [printTemplates, setPrintTemplates] = useState<any[]>([]);
  const [matchSettings, setMatchSettings] = useState<Record<string, number>>({});

  // Sub-states
  const [activeListKey, setActiveListKey] = useState('property_types');
  const [newListLabel, setNewListLabel] = useState('');
  const [newListOrder, setNewListOrder] = useState(99);

  const [selectedGov, setSelectedGov] = useState('');
  const [newGov, setNewGov] = useState('');
  const [newArea, setNewArea] = useState('');
  const [newAreaOrder, setNewAreaOrder] = useState(100);

  const [fieldEntity, setFieldEntity] = useState<'property' | 'request'>('property');
  const [newField, setNewField] = useState({
    property_type: 'all', label: '', field_type: 'text', is_required: false,
    searchable: true, reportable: true, matchable: false, sort_order: 50,
  });

  const [tplCat, setTplCat] = useState<'whatsapp' | 'property_offer' | 'client_request' | 'login_credentials'>('whatsapp');
  const [editingTpl, setEditingTpl] = useState<any | null>(null);
  const [newTpl, setNewTpl] = useState({ name: '', subject: '', body: '', is_default: false });

  const [selectedPrintId, setSelectedPrintId] = useState<number | null>(null);
  const [printConfig, setPrintConfig] = useState<any>({ ...DEFAULT_PRINT_CONFIG });
  const [newPrintName, setNewPrintName] = useState('');

  const canEdit = (permKey: string) => {
    if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
    if (user?.effective_permissions?.manage_settings) return true;
    return Boolean(user?.effective_permissions?.[permKey]);
  };

  const notify = (type: 'ok' | 'err', text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 5000);
  };

  const loadBootstrap = async () => {
    setLoading(true);
    try {
      const data = await apiFetch('/api/general-settings/bootstrap');
      setSettings(data.settings || {});
      setLists(data.lists || []);
      setLocations(data.locations || []);
      setFields(data.fields || []);
      setTemplates(data.templates || []);
      const pts = data.print_templates || [];
      setPrintTemplates(pts);
      const defPt = pts.find((p: any) => p.is_default) || pts[0];
      if (defPt) {
        setSelectedPrintId(defPt.id);
        setPrintConfig({ ...DEFAULT_PRINT_CONFIG, ...defPt.config_json });
      }
      setMatchSettings(data.match_settings || {});
      const govs = Array.from(new Set((data.locations || []).map((l: any) => l.governorate)));
      if (!selectedGov && govs.length) setSelectedGov(String(govs[0]));
    } catch (e: any) {
      notify('err', e.message || 'تعذر تحميل الإعدادات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadBootstrap(); }, []);

  const governorates = useMemo(
    () => Array.from(new Set(locations.map((l) => l.governorate))),
    [locations]
  );

  const generalWeightSum =
    (Number(matchSettings.match_weight_area) || 0) +
    (Number(matchSettings.match_weight_price) || 0) +
    (Number(matchSettings.match_weight_specs) || 0);

  const chaletWeightSum =
    (Number(matchSettings.match_chalet_weight_area) || 0) +
    (Number(matchSettings.match_chalet_weight_price) || 0) +
    (Number(matchSettings.match_chalet_weight_phase) || 0) +
    (Number(matchSettings.match_chalet_weight_row) || 0);

  const homeAlerts = useMemo(
    () => parseJson(settings.home_alerts_config, { matches: true, gov_renewals: true, appointments: true, stale_properties: true, pending_requests: true }),
    [settings.home_alerts_config]
  );

  const homeCounters = useMemo(
    () => parseJson<any[]>(settings.home_counters_config, []),
    [settings.home_counters_config]
  );

  const defaultReminders = useMemo(
    () => parseJson<number[]>(settings.default_appointment_reminders, [60, 15]),
    [settings.default_appointment_reminders]
  );

  const handleSaveCompany = async () => {
    try {
      const res = await apiFetch('/api/general-settings/company', {
        method: 'PUT',
        body: JSON.stringify({
          company_name: settings.company_name,
          company_name_en: settings.company_name_en,
          company_logo: settings.company_logo,
          company_address: settings.company_address,
          company_phone: settings.company_phone,
          company_phones: settings.company_phones,
          company_whatsapp: settings.company_whatsapp,
          company_email: settings.company_email,
          company_website: settings.company_website,
          company_license_no: settings.company_license_no,
        }),
      });
      setSettings(res.settings);
      onSettingsUpdated();
      notify('ok', res.message);
    } catch (e: any) { notify('err', e.message); }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1500000) { notify('err', 'الحد الأقصى لحجم الشعار 1.5 ميجابايت'); return; }
    const reader = new FileReader();
    reader.onload = () => setSettings({ ...settings, company_logo: String(reader.result || '') });
    reader.readAsDataURL(file);
  };

  const handleAddList = async () => {
    if (!newListLabel.trim()) return;
    try {
      const res = await apiFetch('/api/general-settings/lists', {
        method: 'POST',
        body: JSON.stringify({ list_key: activeListKey, label: newListLabel.trim(), sort_order: newListOrder }),
      });
      setNewListLabel('');
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleUpdateList = async (item: any, patch: any) => {
    try {
      await apiFetch(`/api/general-settings/lists/${item.id}`, { method: 'PUT', body: JSON.stringify({ ...item, ...patch }) });
      await loadBootstrap();
      notify('ok', 'تم تحديث الخيار');
    } catch (e: any) { notify('err', e.message); }
  };

  const handleAddLocation = async () => {
    const gov = (newGov.trim() || selectedGov).trim();
    if (!gov || !newArea.trim()) { notify('err', 'يرجى تحديد المحافظة واسم المنطقة'); return; }
    try {
      const res = await apiFetch('/api/general-settings/locations', {
        method: 'POST',
        body: JSON.stringify({ governorate: gov, area: newArea.trim(), sort_order: newAreaOrder }),
      });
      setNewArea('');
      setNewGov('');
      setSelectedGov(gov);
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleUpdateLocation = async (loc: any, patch: any) => {
    try {
      await apiFetch(`/api/general-settings/locations/${loc.id}`, { method: 'PUT', body: JSON.stringify({ ...loc, ...patch }) });
      await loadBootstrap();
      notify('ok', 'تم تحديث المنطقة');
    } catch (e: any) { notify('err', e.message); }
  };

  const handleAddField = async () => {
    if (!newField.label.trim()) return;
    try {
      const res = await apiFetch('/api/general-settings/fields', {
        method: 'POST',
        body: JSON.stringify({ ...newField, entity_type: fieldEntity }),
      });
      setNewField({ ...newField, label: '' });
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleUpdateField = async (f: any, patch: any) => {
    try {
      await apiFetch(`/api/general-settings/fields/${f.id}`, { method: 'PUT', body: JSON.stringify({ ...f, ...patch }) });
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleDeleteField = async (id: number) => {
    try {
      const res = await apiFetch(`/api/general-settings/fields/${id}`, { method: 'DELETE' });
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleSaveMatching = async () => {
    try {
      const res = await apiFetch('/api/general-settings/matching', { method: 'PUT', body: JSON.stringify(matchSettings) });
      setMatchSettings(res.settings);
      notify('ok', res.message);
    } catch (e: any) { notify('err', e.message); }
  };

  const handleResetMatching = async () => {
    try {
      const res = await apiFetch('/api/general-settings/matching/reset', { method: 'POST' });
      setMatchSettings(res.settings);
      notify('ok', res.message);
    } catch (e: any) { notify('err', e.message); }
  };

  const handleSaveAlerts = async () => {
    try {
      const res = await apiFetch('/api/general-settings/alerts', {
        method: 'PUT',
        body: JSON.stringify({
          stale_property_days: settings.stale_property_days,
          request_confirm_days: settings.request_confirm_days,
          gov_yellow_days: settings.gov_yellow_days,
          gov_red_days: settings.gov_red_days,
          default_appointment_reminders: defaultReminders,
          home_alerts_config: homeAlerts,
        }),
      });
      setSettings(res.settings);
      onSettingsUpdated();
      notify('ok', res.message);
    } catch (e: any) { notify('err', e.message); }
  };

  const handleSaveTemplate = async () => {
    try {
      if (editingTpl) {
        const res = await apiFetch(`/api/general-settings/templates/${editingTpl.id}`, {
          method: 'PUT',
          body: JSON.stringify(editingTpl),
        });
        setEditingTpl(null);
        notify('ok', res.message);
      } else {
        const res = await apiFetch('/api/general-settings/templates', {
          method: 'POST',
          body: JSON.stringify({ ...newTpl, category: tplCat }),
        });
        setNewTpl({ name: '', subject: '', body: '', is_default: false });
        notify('ok', res.message);
      }
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const renderTemplatePreview = (body: string) =>
    String(body || '')
      .replace(/\{\{company_name\}\}/g, settings.company_name || 'فيلا لأعمال السمسرة')
      .replace(/\{\{company_phone\}\}/g, settings.company_phone || '22200000')
      .replace(/\{\{property_type\}\}/g, 'بيت')
      .replace(/\{\{operation_type\}\}/g, 'بيع')
      .replace(/\{\{governorate\}\}/g, 'حولي')
      .replace(/\{\{area\}\}/g, 'السالمية')
      .replace(/\{\{area_sqm\}\}/g, '500')
      .replace(/\{\{price\}\}/g, '450,000 د.ك')
      .replace(/\{\{budget\}\}/g, '400,000 - 500,000 د.ك')
      .replace(/\{\{user_name\}\}/g, 'أحمد الكندري')
      .replace(/\{\{username\}\}/g, 'ahmad.k')
      .replace(/\{\{temp_password\}\}/g, 'Villa@2026')
      .replace(/\{\{app_url\}\}/g, window.location.origin);

  const handleSavePrintTemplate = async (asNew = false) => {
    try {
      if (asNew) {
        if (!newPrintName.trim()) { notify('err', 'أدخل اسم القالب الجديد'); return; }
        const res = await apiFetch('/api/general-settings/print-templates', {
          method: 'POST',
          body: JSON.stringify({ name: newPrintName.trim(), is_default: false, config_json: printConfig }),
        });
        setNewPrintName('');
        notify('ok', res.message);
      } else if (selectedPrintId) {
        const pt = printTemplates.find((p) => p.id === selectedPrintId);
        const res = await apiFetch(`/api/general-settings/print-templates/${selectedPrintId}`, {
          method: 'PUT',
          body: JSON.stringify({ name: pt?.name || 'القالب الافتراضي', is_default: true, config_json: printConfig }),
        });
        onSettingsUpdated();
        notify('ok', res.message);
      }
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleResetPrint = async () => {
    try {
      const res = await apiFetch('/api/general-settings/print-templates/reset', { method: 'POST' });
      setPrintConfig({ ...DEFAULT_PRINT_CONFIG, ...res.config });
      onSettingsUpdated();
      notify('ok', res.message);
      await loadBootstrap();
    } catch (e: any) { notify('err', e.message); }
  };

  const handleSaveOperations = async () => {
    try {
      const res = await apiFetch('/api/general-settings/operations', {
        method: 'PUT',
        body: JSON.stringify({
          property_code_prefix: settings.property_code_prefix,
          property_next_seq: settings.property_next_seq,
          request_code_prefix: settings.request_code_prefix,
          request_next_seq: settings.request_next_seq,
          require_external_approval: settings.require_external_approval,
          default_commission_pct: settings.default_commission_pct,
          max_images: settings.max_images,
          max_videos: settings.max_videos,
          max_attachment_mb: settings.max_attachment_mb,
          home_counters_config: homeCounters,
        }),
      });
      setSettings(res.settings);
      onSettingsUpdated();
      notify('ok', res.message);
    } catch (e: any) { notify('err', e.message); }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm font-bold text-[#142840]">جاري تحميل الإعدادات العامة...</div>;
  }

  const activeTabDef = TABS.find((t) => t.key === tab)!;
  const editable = canEdit(activeTabDef.perm);

  return (
    <div className="space-y-5" dir="rtl">
      <div className="bg-gradient-to-l from-[#142840] to-[#1D3557] text-white rounded-2xl p-5 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#F3D78D]">الإعدادات العامة وإدارة القوائم</h1>
          <p className="text-xs text-slate-300 mt-1">إدارة هوية الشركة، القوائم الموحدة، المحافظات والمناطق، الحقول، المطابقة، التنبيهات، القوالب، ومصمم طباعة A4</p>
        </div>
        {!editable && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 text-[#F3D78D] text-xs font-bold border border-[#D4AD58]/40">
            <Lock className="w-3.5 h-3.5" /> وضع العرض فقط (تحتاج صلاحية تعديل هذا القسم)
          </span>
        )}
      </div>

      {msg && (
        <div className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
          msg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
        }`}>
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          {msg.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer border ${
              tab === t.key
                ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]'
                : 'bg-white text-[#142840] border-slate-200 hover:border-[#D4AD58]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Company */}
      {tab === 'company' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-slate-100">
            <img src={settings.company_logo || '/villa-logo.png'} alt="Logo" className="h-16 w-16 object-contain rounded-xl border border-slate-200 p-1 bg-slate-50" />
            <div className="space-y-1.5">
              <div className="text-xs font-black text-[#142840]">شعار الشركة</div>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-bold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> رفع شعار جديد
                  <input type="file" accept="image/*" className="hidden" disabled={!editable} onChange={handleLogoUpload} />
                </label>
                <button
                  type="button"
                  disabled={!editable}
                  onClick={() => setSettings({ ...settings, company_logo: '/villa-logo.png' })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> الشعار الافتراضي
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {[
              ['company_name', 'اسم الشركة (عربي)'],
              ['company_name_en', 'اسم الشركة (إنجليزي)'],
              ['company_address', 'عنوان الشركة'],
              ['company_phones', 'أرقام الهواتف (مفصولة بفاصلة)'],
              ['company_whatsapp', 'رقم الواتساب'],
              ['company_email', 'البريد الإلكتروني'],
              ['company_website', 'الموقع الإلكتروني'],
              ['company_license_no', 'رقم الترخيص التجاري'],
            ].map(([k, lbl]) => (
              <div key={k}>
                <label className="block font-bold text-[#142840] mb-1">{lbl}</label>
                <input
                  disabled={!editable}
                  value={settings[k] || ''}
                  onChange={(e) => setSettings({ ...settings, [k]: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-[#D4AD58] outline-none"
                />
              </div>
            ))}
          </div>

          {editable && (
            <button onClick={handleSaveCompany} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-black cursor-pointer">
              <Save className="w-4 h-4" /> حفظ بيانات الشركة والهوية
            </button>
          )}
        </div>
      )}

      {/* Tab 2: Lists */}
      {tab === 'lists' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {LIST_CATEGORIES.map((c) => (
              <button
                key={c.key}
                onClick={() => setActiveListKey(c.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                  activeListKey === c.key ? 'bg-[#D4AD58]/20 border-[#D4AD58] text-[#142840]' : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {editable && (
            <div className="flex flex-wrap gap-2 items-center bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <input
                value={newListLabel}
                onChange={(e) => setNewListLabel(e.target.value)}
                placeholder="مسمى الخيار الجديد..."
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
              <input
                type="number"
                value={newListOrder}
                onChange={(e) => setNewListOrder(Number(e.target.value))}
                className="w-24 px-3 py-2 rounded-xl border border-slate-200 bg-white"
                title="الترتيب"
              />
              <button onClick={handleAddList} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
                <Plus className="w-4 h-4" /> إضافة خيار
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-[#142840] text-[#F3D78D]">
                  <th className="p-2.5">الترتيب</th>
                  <th className="p-2.5">المسمى</th>
                  <th className="p-2.5">المعرّف</th>
                  <th className="p-2.5">الحالة</th>
                  <th className="p-2.5">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {lists.filter((l) => l.list_key === activeListKey).map((item) => (
                  <tr key={item.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="p-2">
                      <input
                        type="number"
                        disabled={!editable}
                        defaultValue={item.sort_order}
                        onBlur={(e) => Number(e.target.value) !== item.sort_order && handleUpdateList(item, { sort_order: Number(e.target.value) })}
                        className="w-16 px-2 py-1 rounded border border-slate-200"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        disabled={!editable}
                        defaultValue={item.label}
                        onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== item.label && handleUpdateList(item, { label: e.target.value.trim() })}
                        className="w-full px-2 py-1 rounded border border-slate-200 font-bold text-[#142840]"
                      />
                    </td>
                    <td className="p-2 font-mono text-slate-500">{item.value}</td>
                    <td className="p-2">
                      <span className={`px-2 py-0.5 rounded-full font-bold ${item.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                        {item.is_active ? 'مفعّل' : 'معطّل'}
                      </span>
                    </td>
                    <td className="p-2">
                      {editable && (
                        <button
                          onClick={() => handleUpdateList(item, { is_active: !item.is_active })}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:border-[#D4AD58] font-bold cursor-pointer"
                        >
                          {item.is_active ? 'تعطيل' : 'تفعيل'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Locations */}
      {tab === 'locations' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {governorates.map((g) => (
              <button
                key={g}
                onClick={() => setSelectedGov(g)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                  selectedGov === g ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 text-[#142840] border-slate-200'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          {editable && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <input value={newGov} onChange={(e) => setNewGov(e.target.value)} placeholder={`محافظة جديدة (أو اتركه لـ ${selectedGov})`} className="px-3 py-2 rounded-xl border border-slate-200 bg-white" />
              <input value={newArea} onChange={(e) => setNewArea(e.target.value)} placeholder="اسم المنطقة الجديدة..." className="px-3 py-2 rounded-xl border border-slate-200 bg-white" />
              <input type="number" value={newAreaOrder} onChange={(e) => setNewAreaOrder(Number(e.target.value))} placeholder="الترتيب" className="px-3 py-2 rounded-xl border border-slate-200 bg-white" />
              <button onClick={handleAddLocation} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
                <Plus className="w-4 h-4" /> إضافة منطقة
              </button>
            </div>
          )}

          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-[#142840] text-[#F3D78D]">
                  <th className="p-2.5">الترتيب</th>
                  <th className="p-2.5">المحافظة</th>
                  <th className="p-2.5">المنطقة</th>
                  <th className="p-2.5">الحالة</th>
                  <th className="p-2.5">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {locations.filter((l) => l.governorate === selectedGov).map((loc) => (
                  <tr key={loc.id} className="border-b border-slate-100">
                    <td className="p-2">
                      <input type="number" disabled={!editable} defaultValue={loc.sort_order} onBlur={(e) => Number(e.target.value) !== loc.sort_order && handleUpdateLocation(loc, { sort_order: Number(e.target.value) })} className="w-16 px-2 py-1 rounded border border-slate-200" />
                    </td>
                    <td className="p-2 font-bold text-slate-600">{loc.governorate}</td>
                    <td className="p-2">
                      <input disabled={!editable} defaultValue={loc.area} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== loc.area && handleUpdateLocation(loc, { area: e.target.value.trim() })} className="w-full px-2 py-1 rounded border border-slate-200 font-bold text-[#142840]" />
                    </td>
                    <td className="p-2">
                      <span className={`px-2 py-0.5 rounded-full font-bold ${loc.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                        {loc.is_active ? 'مفعّلة' : 'معطّلة'}
                      </span>
                    </td>
                    <td className="p-2">
                      {editable && (
                        <button onClick={() => handleUpdateLocation(loc, { is_active: !loc.is_active })} className="px-2.5 py-1 rounded-lg border border-slate-200 font-bold cursor-pointer">
                          {loc.is_active ? 'تعطيل' : 'تفعيل'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Fields */}
      {tab === 'fields' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex gap-2">
            <button onClick={() => setFieldEntity('property')} className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${fieldEntity === 'property' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-slate-100 text-slate-700'}`}>حقول العقارات</button>
            <button onClick={() => setFieldEntity('request')} className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${fieldEntity === 'request' ? 'bg-[#142840] text-[#F3D78D]' : 'bg-slate-100 text-slate-700'}`}>حقول طلبات العملاء</button>
          </div>

          {editable && (
            <div className="grid grid-cols-1 md:grid-cols-6 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs items-center">
              <select value={newField.property_type} onChange={(e) => setNewField({ ...newField, property_type: e.target.value })} className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white">
                <option value="all">كل أنواع العقارات</option>
                {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <input value={newField.label} onChange={(e) => setNewField({ ...newField, label: e.target.value })} placeholder="اسم الحقل الجديد..." className="px-3 py-2 rounded-xl border border-slate-200 bg-white md:col-span-2" />
              <select value={newField.field_type} onChange={(e) => setNewField({ ...newField, field_type: e.target.value })} className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white">
                <option value="text">نص</option>
                <option value="number">رقم</option>
                <option value="boolean">نعم / لا</option>
                <option value="date">تاريخ</option>
              </select>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1"><input type="checkbox" checked={newField.is_required} onChange={(e) => setNewField({ ...newField, is_required: e.target.checked })} /> إلزامي</label>
                <label className="inline-flex items-center gap-1"><input type="checkbox" checked={newField.matchable} onChange={(e) => setNewField({ ...newField, matchable: e.target.checked })} /> مطابقة</label>
              </div>
              <button onClick={handleAddField} className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
                <Plus className="w-4 h-4" /> إضافة حقل
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-[#142840] text-[#F3D78D]">
                  <th className="p-2.5">الحقل</th>
                  <th className="p-2.5">نوع العقار</th>
                  <th className="p-2.5">إلزامي</th>
                  <th className="p-2.5">ظاهر</th>
                  <th className="p-2.5">بحث</th>
                  <th className="p-2.5">تقارير</th>
                  <th className="p-2.5">مطابقة</th>
                  <th className="p-2.5">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {fields.filter((f) => f.entity_type === fieldEntity).map((f) => (
                  <tr key={f.id} className="border-b border-slate-100">
                    <td className="p-2 font-bold text-[#142840]">
                      {f.label} {f.is_system ? <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">أساسي</span> : null}
                    </td>
                    <td className="p-2">{f.property_type === 'all' ? 'الكل' : f.property_type}</td>
                    {(['is_required', 'is_visible', 'searchable', 'reportable', 'matchable'] as const).map((k) => (
                      <td key={k} className="p-2">
                        <input
                          type="checkbox"
                          disabled={!editable || (Boolean(f.is_system) && k === 'is_visible')}
                          checked={Boolean(f[k])}
                          onChange={(e) => handleUpdateField(f, { [k]: e.target.checked })}
                        />
                      </td>
                    ))}
                    <td className="p-2">
                      {!f.is_system && editable && (
                        <button onClick={() => handleDeleteField(f.id)} className="text-red-600 hover:underline font-bold cursor-pointer inline-flex items-center gap-1">
                          <Trash2 className="w-3.5 h-3.5" /> حذف
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Matching */}
      {tab === 'matching' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-black text-[#142840]">أوزان المطابقة العامة</h3>
                <span className={`font-black px-2 py-0.5 rounded ${generalWeightSum === 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                  المجموع: {generalWeightSum}%
                </span>
              </div>
              {[
                ['match_weight_area', 'وزن المنطقة / الموقع (%)'],
                ['match_weight_price', 'وزن السعر / الميزانية (%)'],
                ['match_weight_specs', 'وزن المواصفات والمساحة (%)'],
                ['match_price_tolerance_pct', 'نسبة السماحية في السعر (%)'],
              ].map(([k, lbl]) => (
                <div key={k} className="flex items-center justify-between gap-2">
                  <label className="font-bold text-slate-700">{lbl}</label>
                  <input type="number" disabled={!editable} value={matchSettings[k] ?? 0} onChange={(e) => setMatchSettings({ ...matchSettings, [k]: Number(e.target.value) })} className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200" />
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-black text-[#142840]">أوزان الشاليهات ودرجات المطابقة</h3>
                <span className={`font-black px-2 py-0.5 rounded ${chaletWeightSum === 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                  مجموع الشاليهات: {chaletWeightSum}%
                </span>
              </div>
              {[
                ['match_chalet_weight_area', 'شاليه: وزن المنطقة (%)'],
                ['match_chalet_weight_price', 'شاليه: وزن السعر (%)'],
                ['match_chalet_weight_phase', 'شاليه: وزن المرحلة (%)'],
                ['match_chalet_weight_row', 'شاليه: وزن الصف (%)'],
                ['match_grade_exact', 'حد المطابقة التامة (%)'],
                ['match_grade_near', 'حد المطابقة القريبة (%)'],
                ['match_grade_partial', 'حد المطابقة الجزئية (%)'],
              ].map(([k, lbl]) => (
                <div key={k} className="flex items-center justify-between gap-2">
                  <label className="font-bold text-slate-700">{lbl}</label>
                  <input type="number" disabled={!editable} value={matchSettings[k] ?? 0} onChange={(e) => setMatchSettings({ ...matchSettings, [k]: Number(e.target.value) })} className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200" />
                </div>
              ))}
            </div>
          </div>

          {editable && (
            <div className="flex flex-wrap gap-3">
              <button onClick={handleSaveMatching} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
                <Save className="w-4 h-4" /> حفظ وإعادة احتساب المطابقات
              </button>
              <button onClick={handleResetMatching} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer">
                <RotateCcw className="w-4 h-4" /> استعادة الإعدادات الافتراضية
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tab 6: Alerts */}
      {tab === 'alerts' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              ['stale_property_days', 'مدة اعتبار العقار غير محدث (بالأيام)'],
              ['request_confirm_days', 'مدة متابعة طلبات العملاء (بالأيام)'],
              ['gov_yellow_days', 'المعاملات الحكومية: حد اللون الأصفر (بالأيام)'],
              ['gov_red_days', 'المعاملات الحكومية: حد اللون الأحمر العاجل (بالأيام)'],
            ].map(([k, lbl]) => (
              <div key={k}>
                <label className="block font-bold text-[#142840] mb-1">{lbl}</label>
                <input type="number" disabled={!editable} value={settings[k] || ''} onChange={(e) => setSettings({ ...settings, [k]: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
              </div>
            ))}
          </div>

          <div>
            <div className="font-black text-[#142840] mb-2">مدد التذكير الافتراضية للمواعيد (بالدقائق قبل الموعد)</div>
            <div className="flex flex-wrap gap-2">
              {[1440, 120, 60, 30, 15, 5].map((m) => {
                const active = defaultReminders.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={!editable}
                    onClick={() => {
                      const next = active ? defaultReminders.filter((x) => x !== m) : [...defaultReminders, m];
                      setSettings({ ...settings, default_appointment_reminders: JSON.stringify(next) });
                    }}
                    className={`px-3 py-1.5 rounded-xl font-bold border cursor-pointer ${active ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 text-slate-600 border-slate-200'}`}
                  >
                    {m >= 60 ? `${m / 60} ساعة` : `${m} دقيقة`}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="font-black text-[#142840] mb-2">التنبيهات الظاهرة في الصفحة الرئيسية</div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {[
                ['matches', 'تنبيهات المطابقات الجديدة'],
                ['gov_renewals', 'تنبيهات المعاملات الحكومية والتجديدات'],
                ['appointments', 'تنبيهات المواعيد والتذكيرات'],
                ['stale_properties', 'تنبيهات العقارات غير المحدثة'],
                ['pending_requests', 'تنبيهات متابعة طلبات العملاء'],
              ].map(([k, lbl]) => (
                <label key={k} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold">
                  <input
                    type="checkbox"
                    disabled={!editable}
                    checked={Boolean(homeAlerts[k])}
                    onChange={(e) => setSettings({ ...settings, home_alerts_config: JSON.stringify({ ...homeAlerts, [k]: e.target.checked }) })}
                  />
                  {lbl}
                </label>
              ))}
            </div>
          </div>

          {editable && (
            <button onClick={handleSaveAlerts} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
              <Save className="w-4 h-4" /> حفظ إعدادات التنبيهات والمتابعة
            </button>
          )}
        </div>
      )}

      {/* Tab 7: Templates */}
      {tab === 'templates' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap gap-2">
            {[
              ['whatsapp', 'رسائل الواتساب'],
              ['property_offer', 'العروض العقارية'],
              ['client_request', 'طلبات العملاء'],
              ['login_credentials', 'بيانات الدخول'],
            ].map(([k, lbl]) => (
              <button key={k} onClick={() => { setTplCat(k as any); setEditingTpl(null); }} className={`px-3.5 py-2 rounded-xl font-black cursor-pointer ${tplCat === k ? 'bg-[#142840] text-[#F3D78D]' : 'bg-slate-100 text-slate-700'}`}>
                {lbl}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3 border border-slate-200 rounded-xl p-4">
              <div className="font-black text-[#142840]">{editingTpl ? 'تعديل القالب' : 'إضافة قالب جديد'}</div>
              <input
                disabled={!editable}
                value={editingTpl ? editingTpl.name : newTpl.name}
                onChange={(e) => editingTpl ? setEditingTpl({ ...editingTpl, name: e.target.value }) : setNewTpl({ ...newTpl, name: e.target.value })}
                placeholder="اسم القالب..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
              <textarea
                rows={5}
                disabled={!editable}
                value={editingTpl ? editingTpl.body : newTpl.body}
                onChange={(e) => editingTpl ? setEditingTpl({ ...editingTpl, body: e.target.value }) : setNewTpl({ ...newTpl, body: e.target.value })}
                placeholder="نص القالب (المتغيرات المتاحة: {{company_name}}, {{property_type}}, {{area}}, {{price}}, {{company_phone}})"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
              <label className="inline-flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  disabled={!editable}
                  checked={editingTpl ? Boolean(editingTpl.is_default) : newTpl.is_default}
                  onChange={(e) => editingTpl ? setEditingTpl({ ...editingTpl, is_default: e.target.checked }) : setNewTpl({ ...newTpl, is_default: e.target.checked })}
                />
                تعيين كقالب افتراضي لهذه الفئة
              </label>
              {editable && (
                <div className="flex gap-2">
                  <button onClick={handleSaveTemplate} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
                    <Save className="w-4 h-4" /> حفظ القالب
                  </button>
                  {editingTpl && <button onClick={() => setEditingTpl(null)} className="px-3 py-2 rounded-xl border border-slate-200 font-bold cursor-pointer">إلغاء</button>}
                </div>
              )}
            </div>

            <div className="space-y-2 border border-slate-200 rounded-xl p-4 bg-slate-50">
              <div className="font-black text-[#142840] flex items-center gap-1.5"><Eye className="w-4 h-4 text-[#D4AD58]" /> معاينة الرسالة (مع حماية بيانات الملاك والعملاء)</div>
              <pre className="whitespace-pre-wrap bg-white p-3 rounded-xl border border-slate-200 text-xs text-slate-800 leading-6">
                {renderTemplatePreview(editingTpl ? editingTpl.body : newTpl.body)}
              </pre>
            </div>
          </div>

          <div className="space-y-2">
            {templates.filter((t) => t.category === tplCat).map((t) => (
              <div key={t.id} className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-black text-[#142840]">{t.name}</span>
                  {t.is_default ? <span className="mr-2 px-2 py-0.5 rounded-full bg-[#D4AD58]/20 text-[#142840] font-bold text-[10px]">افتراضي</span> : null}
                  {!t.is_active ? <span className="mr-2 px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 font-bold text-[10px]">معطّل</span> : null}
                </div>
                {editable && (
                  <div className="flex gap-2">
                    <button onClick={() => setEditingTpl(t)} className="px-2.5 py-1 rounded-lg border border-slate-200 font-bold cursor-pointer">تعديل</button>
                    <button onClick={async () => { await apiFetch(`/api/general-settings/templates/${t.id}`, { method: 'PUT', body: JSON.stringify({ is_active: !t.is_active }) }); loadBootstrap(); }} className="px-2.5 py-1 rounded-lg border border-slate-200 font-bold cursor-pointer">{t.is_active ? 'تعطيل' : 'تفعيل'}</button>
                    <button onClick={async () => { await apiFetch(`/api/general-settings/templates/${t.id}`, { method: 'DELETE' }); loadBootstrap(); }} className="px-2.5 py-1 rounded-lg text-red-600 border border-red-200 font-bold cursor-pointer">حذف</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 8: Print & PDF Designer */}
      {tab === 'print' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedPrintId || ''}
                onChange={(e) => {
                  const pt = printTemplates.find((p) => p.id === Number(e.target.value));
                  if (pt) { setSelectedPrintId(pt.id); setPrintConfig({ ...DEFAULT_PRINT_CONFIG, ...pt.config_json }); }
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 font-bold"
              >
                {printTemplates.map((pt) => (
                  <option key={pt.id} value={pt.id}>{pt.name} {pt.is_default ? '(افتراضي)' : ''}</option>
                ))}
              </select>
              {editable && (
                <>
                  <input value={newPrintName} onChange={(e) => setNewPrintName(e.target.value)} placeholder="اسم قالب جديد..." className="px-3 py-2 rounded-xl border border-slate-200" />
                  <button onClick={() => handleSavePrintTemplate(true)} className="px-3 py-2 rounded-xl border border-[#142840] text-[#142840] font-black cursor-pointer">حفظ كقالب جديد</button>
                </>
              )}
            </div>
            {editable && (
              <div className="flex gap-2">
                <button onClick={() => handleSavePrintTemplate(false)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"><Save className="w-4 h-4" /> حفظ كقالب افتراضي</button>
                <button onClick={handleResetPrint} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 font-bold cursor-pointer"><RotateCcw className="w-4 h-4" /> استعادة الافتراضي</button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-4">
              <div className="font-black text-[#142840]">العناصر الظاهرة في ورقة A4</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['show_logo', 'شعار الشركة'],
                  ['show_company_name', 'اسم الشركة'],
                  ['show_address', 'عنوان الشركة'],
                  ['show_phones', 'أرقام الهواتف'],
                  ['show_whatsapp', 'رقم الواتساب'],
                  ['show_email', 'البريد الإلكتروني'],
                  ['show_website', 'الموقع الإلكتروني'],
                  ['show_license', 'رقم الترخيص التجاري'],
                  ['show_report_title', 'عنوان التقرير'],
                  ['show_print_date', 'تاريخ الطباعة'],
                  ['show_employee_name', 'اسم الموظف'],
                  ['show_page_numbers', 'ترقيم الصفحات'],
                ].map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-2 p-2 rounded-lg border border-slate-200">
                    <input type="checkbox" disabled={!editable} checked={Boolean(printConfig[k])} onChange={(e) => setPrintConfig({ ...printConfig, [k]: e.target.checked })} />
                    {lbl}
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">مكان الشعار</label>
                  <select disabled={!editable} value={printConfig.logo_position} onChange={(e) => setPrintConfig({ ...printConfig, logo_position: e.target.value })} className="w-full px-2.5 py-2 rounded-xl border border-slate-200">
                    <option value="right">يمين</option>
                    <option value="center">وسط</option>
                    <option value="left">يسار</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">حجم الشعار</label>
                  <select disabled={!editable} value={printConfig.logo_size} onChange={(e) => setPrintConfig({ ...printConfig, logo_size: e.target.value })} className="w-full px-2.5 py-2 rounded-xl border border-slate-200">
                    <option value="sm">صغير</option>
                    <option value="md">متوسط</option>
                    <option value="lg">كبير</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">اتجاه الورقة</label>
                  <select disabled={!editable} value={printConfig.orientation} onChange={(e) => setPrintConfig({ ...printConfig, orientation: e.target.value })} className="w-full px-2.5 py-2 rounded-xl border border-slate-200">
                    <option value="portrait">طولي (Portrait)</option>
                    <option value="landscape">عرضي (Landscape)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">حجم الخط (px)</label>
                  <input type="number" disabled={!editable} min={8} max={16} value={printConfig.font_size} onChange={(e) => setPrintConfig({ ...printConfig, font_size: Number(e.target.value) })} className="w-full px-2.5 py-2 rounded-xl border border-slate-200" />
                </div>
                <div>
                  <label className="block font-bold mb-1">هوامش الصفحة (mm)</label>
                  <input type="number" disabled={!editable} min={5} max={25} value={printConfig.margin_mm} onChange={(e) => setPrintConfig({ ...printConfig, margin_mm: Number(e.target.value) })} className="w-full px-2.5 py-2 rounded-xl border border-slate-200" />
                </div>
                <div>
                  <label className="block font-bold mb-1">لون العناوين / الحدود</label>
                  <input type="color" disabled={!editable} value={printConfig.header_color} onChange={(e) => setPrintConfig({ ...printConfig, header_color: e.target.value })} className="w-full h-9 rounded-xl border border-slate-200" />
                </div>
                <div>
                  <label className="block font-bold mb-1">لون خلفية رأس الجدول</label>
                  <input type="color" disabled={!editable} value={printConfig.table_header_bg} onChange={(e) => setPrintConfig({ ...printConfig, table_header_bg: e.target.value })} className="w-full h-9 rounded-xl border border-slate-200" />
                </div>
                <div>
                  <label className="block font-bold mb-1">لون خط رأس الجدول</label>
                  <input type="color" disabled={!editable} value={printConfig.table_header_text} onChange={(e) => setPrintConfig({ ...printConfig, table_header_text: e.target.value })} className="w-full h-9 rounded-xl border border-slate-200" />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">نص إضافي أسفل الصفحة</label>
                <input disabled={!editable} value={printConfig.footer_text || ''} onChange={(e) => setPrintConfig({ ...printConfig, footer_text: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
              </div>
            </div>

            {/* Live A4 Preview */}
            <div className="bg-slate-100 rounded-2xl p-4 border border-slate-200 flex flex-col items-center">
              <div className="text-xs font-black text-[#142840] mb-2">معاينة مباشرة لورقة A4 ({printConfig.orientation === 'portrait' ? 'طولي' : 'عرضي'})</div>
              <div
                className="bg-white shadow-md border border-slate-300 w-full flex flex-col justify-between"
                style={{ padding: `${printConfig.margin_mm}px`, fontSize: `${printConfig.font_size}px`, minHeight: '380px' }}
              >
                <div>
                  <div
                    className={`flex items-center gap-3 pb-2 mb-3 border-b-2 ${
                      printConfig.logo_position === 'center' ? 'flex-col text-center' : printConfig.logo_position === 'left' ? 'flex-row-reverse justify-between' : 'justify-between'
                    }`}
                    style={{ borderColor: printConfig.header_color }}
                  >
                    <div className="flex items-center gap-2">
                      {printConfig.show_logo && (
                        <img
                          src={settings.company_logo || '/villa-logo.png'}
                          className={printConfig.logo_size === 'lg' ? 'h-12' : printConfig.logo_size === 'sm' ? 'h-7' : 'h-10'}
                          alt="logo"
                        />
                      )}
                      <div>
                        {printConfig.show_company_name && <div className="font-black text-[#142840]">{settings.company_name || 'فيلا لأعمال السمسرة'}</div>}
                        {printConfig.show_report_title && <div className="text-[11px] font-bold text-slate-600">تقرير العقارات الشهري (معاينة)</div>}
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-500 space-y-0.5">
                      {printConfig.show_address && <div>{settings.company_address}</div>}
                      {printConfig.show_phones && <div>هاتف: {settings.company_phones || settings.company_phone}</div>}
                      {printConfig.show_whatsapp && <div>واتساب: {settings.company_whatsapp}</div>}
                      {printConfig.show_email && <div>{settings.company_email}</div>}
                      {printConfig.show_website && <div>{settings.company_website}</div>}
                      {printConfig.show_license && settings.company_license_no && <div>ترخيص: {settings.company_license_no}</div>}
                    </div>
                  </div>

                  <div className="flex justify-between text-[10px] text-slate-500 mb-2">
                    {printConfig.show_print_date && <span>تاريخ الطباعة: {new Date().toLocaleDateString('ar-KW')}</span>}
                    {printConfig.show_employee_name && <span>الموظف: {user?.full_name || 'المدير'}</span>}
                  </div>

                  <table className="w-full border-collapse text-right">
                    <thead>
                      <tr style={{ backgroundColor: printConfig.table_header_bg, color: printConfig.table_header_text }}>
                        <th className="p-1.5 border border-slate-300">الرمز</th>
                        <th className="p-1.5 border border-slate-300">العقار</th>
                        <th className="p-1.5 border border-slate-300">المنطقة</th>
                        <th className="p-1.5 border border-slate-300">السعر</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="p-1.5 border border-slate-200">V-1001</td>
                        <td className="p-1.5 border border-slate-200">بيت للبيع</td>
                        <td className="p-1.5 border border-slate-200">السالمية</td>
                        <td className="p-1.5 border border-slate-200">450,000 د.ك</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="pt-2 mt-4 border-t border-slate-200 flex justify-between text-[10px] text-slate-500">
                  <span>{printConfig.footer_text}</span>
                  {printConfig.show_page_numbers && <span>صفحة 1 من 1</span>}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 9: Operations */}
      {tab === 'operations' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              ['property_code_prefix', 'بادئة ترقيم العقارات'],
              ['property_next_seq', 'الرقم التسلسلي القادم للعقارات'],
              ['request_code_prefix', 'بادئة ترقيم الطلبات'],
              ['request_next_seq', 'الرقم التسلسلي القادم للطلبات'],
              ['default_commission_pct', 'نسبة عمولة المكتب الافتراضية (%)'],
              ['max_images', 'الحد الأقصى لعدد الصور'],
              ['max_videos', 'الحد الأقصى لعدد الفيديوهات'],
              ['max_attachment_mb', 'الحد الأقصى لحجم المرفق (MB)'],
            ].map(([k, lbl]) => (
              <div key={k}>
                <label className="block font-bold text-[#142840] mb-1">{lbl}</label>
                <input disabled={!editable} value={settings[k] || ''} onChange={(e) => setSettings({ ...settings, [k]: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
              </div>
            ))}
            <div className="flex items-center gap-2 pt-5">
              <input
                type="checkbox"
                disabled={!editable}
                checked={settings.require_external_approval === '1'}
                onChange={(e) => setSettings({ ...settings, require_external_approval: e.target.checked ? '1' : '0' })}
              />
              <span className="font-bold text-[#142840]">اعتماد العقارات والطلبات الواردة قبل النشر</span>
            </div>
          </div>

          <div>
            <div className="font-black text-[#142840] mb-2">عدادات الصفحة الرئيسية (الترتيب والإظهار)</div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {homeCounters.map((c, idx) => (
                <div key={c.key} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                  <label className="flex items-center gap-2 font-bold">
                    <input
                      type="checkbox"
                      disabled={!editable}
                      checked={Boolean(c.visible)}
                      onChange={(e) => {
                        const next = homeCounters.map((x, i) => (i === idx ? { ...x, visible: e.target.checked } : x));
                        setSettings({ ...settings, home_counters_config: JSON.stringify(next) });
                      }}
                    />
                    {c.label}
                  </label>
                  <input
                    type="number"
                    disabled={!editable}
                    value={c.order}
                    onChange={(e) => {
                      const next = homeCounters.map((x, i) => (i === idx ? { ...x, order: Number(e.target.value) } : x));
                      setSettings({ ...settings, home_counters_config: JSON.stringify(next) });
                    }}
                    className="w-14 px-2 py-1 rounded border border-slate-200 bg-white"
                  />
                </div>
              ))}
            </div>
          </div>

          {editable && (
            <button onClick={handleSaveOperations} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
              <Save className="w-4 h-4" /> حفظ الإعدادات التشغيلية
            </button>
          )}
        </div>
      )}
    </div>
  );
};
