import React, { useEffect, useMemo, useState } from 'react';
import {
  FileOutput, Receipt, Users, Settings, BarChart3, Plus, Printer,
  Edit, Trash2, Eye, CheckCircle2, AlertTriangle, Download
} from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_REVENUE_CATEGORIES,
  DEFAULT_PAYMENT_METHODS,
  getPaymentMethodMeta,
  formatKwd,
  numberToArabicWords,
} from '../../shared/accountingHelpers';

type TabKey = 'payment_vouchers' | 'receipt_vouchers' | 'payroll' | 'settings' | 'reports';

const TABS: { key: TabKey; label: string; perm: string }[] = [
  { key: 'payment_vouchers', label: 'سندات الصرف', perm: 'acc_view' },
  { key: 'receipt_vouchers', label: 'سندات القبض', perm: 'acc_view' },
  { key: 'payroll', label: 'الرواتب', perm: 'acc_payroll' },
  { key: 'settings', label: 'إعدادات الحسابات', perm: 'acc_accounts' },
  { key: 'reports', label: 'التقارير', perm: 'acc_view' },
];

const REPORT_TYPES = [
  { key: 'revenues', label: 'تقرير الإيرادات' },
  { key: 'expenses', label: 'تقرير المصروفات' },
  { key: 'pnl', label: 'تقرير الأرباح والخسائر' },
  { key: 'receipt_vouchers', label: 'تقرير سندات القبض' },
  { key: 'payment_vouchers', label: 'تقرير سندات الصرف' },
  { key: 'payroll', label: 'تقرير الرواتب' },
  { key: 'bank_balances', label: 'تقرير أرصدة الحسابات البنكية' },
  { key: 'bank_ledger', label: 'كشف حركة الحساب البنكي' },
  { key: 'cash_balance', label: 'تقرير رصيد الصندوق النقدي' },
  { key: 'cash_ledger', label: 'كشف حركة الصندوق' },
  { key: 'by_category', label: 'تقرير الإيرادات والمصروفات حسب التصنيف' },
  { key: 'monthly_pnl', label: 'تقرير الأرباح والخسائر الشهرية' },
];

const ARABIC_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

const fmtKwd = (n: any) => `${formatKwd(n)} د.ك`;

function getPeriodRange(preset: string, specificMonth: string, customFrom: string, customTo: string) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const today = now.toISOString().slice(0, 10);
  if (preset === 'today') return { from: today, to: today, label: `اليوم (${today})` };
  if (preset === 'this_month') {
    const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
    return { from: `${y}-${m}-01`, to: `${y}-${m}-${String(lastDay).padStart(2, '0')}`, label: `الشهر الحالي (${y}-${m})` };
  }
  if (preset === 'prev_month') {
    const prev = new Date(y, now.getMonth() - 1, 1);
    const py = prev.getFullYear();
    const pm = String(prev.getMonth() + 1).padStart(2, '0');
    const lastDay = new Date(py, prev.getMonth() + 1, 0).getDate();
    return { from: `${py}-${pm}-01`, to: `${py}-${pm}-${String(lastDay).padStart(2, '0')}`, label: `الشهر السابق (${py}-${pm})` };
  }
  if (preset === 'this_year') return { from: `${y}-01-01`, to: `${y}-12-31`, label: `السنة الحالية (${y})` };
  if (preset === 'specific_month' && specificMonth) {
    const [sy, sm] = specificMonth.split('-').map(Number);
    const lastDay = new Date(sy, sm, 0).getDate();
    return { from: `${specificMonth}-01`, to: `${specificMonth}-${String(lastDay).padStart(2, '0')}`, label: `شهر (${specificMonth})` };
  }
  return { from: customFrom || '', to: customTo || '', label: `من ${customFrom || 'البداية'} إلى ${customTo || 'الآن'}` };
}

export const AccountingView: React.FC<{
  user: any;
  companySettings?: Record<string, string>;
  initialDealProperty?: any | null;
  onClearInitialDeal?: () => void;
}> = ({ user, companySettings = {}, initialDealProperty = null, onClearInitialDeal }) => {
  const [tab, setTab] = useState<TabKey>('payment_vouchers');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [data, setData] = useState<any>({ accounts: [], categories: [], vouchers: [], employees: [], payroll_runs: [], summary: {} });

  // Voucher Form (shared cleanly for Payment & Receipt tabs)
  const [vForm, setVForm] = useState({
    voucher_date: new Date().toISOString().slice(0, 10),
    party_name: '',
    category_name: '',
    amount: '',
    payment_method: 'نقدي',
    account_id: '',
    reference_number: '',
    is_collected: true,
    notes: '',
  });
  const [vSearch, setVSearch] = useState('');
  const [vCatFilter, setVCatFilter] = useState('');
  const [vMethodFilter, setVMethodFilter] = useState('');
  const [vDateFrom, setVDateFrom] = useState('');
  const [vDateTo, setVDateTo] = useState('');
  const [viewVoucher, setViewVoucher] = useState<any | null>(null);
  const [editVoucher, setEditVoucher] = useState<any | null>(null);

  // Payroll state
  const [payrollMonth, setPayrollMonth] = useState(new Date().toISOString().slice(0, 7));
  const [selectedPayrollIds, setSelectedPayrollIds] = useState<number[]>([]);
  const [addMonthEmpId, setAddMonthEmpId] = useState('');
  const [editPayrollRow, setEditPayrollRow] = useState<any | null>(null);
  const [payModal, setPayModal] = useState<{
    mode: 'single' | 'selected' | 'all';
    row?: any;
    payment_method: string;
    account_id: string;
    reference_number: string;
    paid_date: string;
  } | null>(null);

  // Settings state
  const [newExpCat, setNewExpCat] = useState('');
  const [newRevCat, setNewRevCat] = useState('');
  const [newPayMethod, setNewPayMethod] = useState('');
  const [editingCat, setEditingCat] = useState<{ id: number; name: string; sort_order: string } | null>(null);
  const [bankForm, setBankForm] = useState({ id: 0, bank_name: '', name: '', account_number: '', opening_balance: '0' });
  const [cashOpeningEdit, setCashOpeningEdit] = useState('');
  const [empForm, setEmpForm] = useState({ id: 0, full_name: '', phone: '', base_salary: '', hire_date: new Date().toISOString().slice(0, 10), employment_status: 'active' });

  // Reports state
  const [reportKey, setReportKey] = useState('pnl');
  const [periodPreset, setPeriodPreset] = useState('this_month');
  const [specificMonth, setSpecificMonth] = useState(new Date().toISOString().slice(0, 7));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [repFilters, setRepFilters] = useState({
    revenue_cat: '',
    expense_cat: '',
    bank_id: '',
    cash_only: false,
    payment_method: '',
    employee_name: '',
    payroll_status: '',
    search: '',
  });

  const isAdmin = Boolean(user?.role === 'admin' || user?.is_primary_admin || user?.job_role === 'super_admin');
  const pMap = user?.effective_permissions || {};
  const can = (k: string) => isAdmin || Boolean(pMap[k]);
  const canDeleteVoucher = isAdmin || can('acc_cancel');

  const notify = (type: 'ok' | 'err', text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 5000);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/accounting/bootstrap');
      setData(res);
      const cashAcc = (res.accounts || []).find((a: any) => a.account_type === 'cash');
      if (cashAcc) setCashOpeningEdit(String(cashAcc.opening_balance ?? 0));
    } catch (e: any) {
      notify('err', e.message || 'تعذر تحميل بيانات الحسابات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  useEffect(() => {
    if (initialDealProperty) {
      setTab('receipt_vouchers');
      setVForm((p) => ({
        ...p,
        category_name: 'عمولة بيع عقار مباشر',
        notes: `عقار رقم ${initialDealProperty.property_code || initialDealProperty.id} — ${initialDealProperty.governorate || ''} / ${initialDealProperty.area || ''}`,
      }));
      onClearInitialDeal?.();
    }
  }, [initialDealProperty]);

  const cashAccount = useMemo(() => (data.accounts || []).find((a: any) => a.account_type === 'cash'), [data.accounts]);
  const bankAccounts = useMemo(() => (data.accounts || []).filter((a: any) => a.account_type === 'bank'), [data.accounts]);
  const activeBankAccounts = useMemo(() => bankAccounts.filter((a: any) => a.is_active !== 0 && a.is_active !== false), [bankAccounts]);

  const expenseCategories = useMemo(() => (data.categories || []).filter((c: any) => c.kind === 'expense'), [data.categories]);
  const revenueCategories = useMemo(() => (data.categories || []).filter((c: any) => c.kind === 'revenue'), [data.categories]);
  const paymentMethods = useMemo(() => {
    const dbMethods = (data.categories || []).filter((c: any) => c.kind === 'payment_method' && c.is_active !== 0 && c.is_active !== false).map((c: any) => c.name);
    return dbMethods.length ? dbMethods : DEFAULT_PAYMENT_METHODS.map((m) => m.name);
  }, [data.categories]);

  const activeExpCatNames = useMemo(() => {
    const list = expenseCategories.filter((c: any) => c.is_active !== 0 && c.is_active !== false).map((c: any) => c.name);
    return list.length ? list : DEFAULT_EXPENSE_CATEGORIES;
  }, [expenseCategories]);

  const activeRevCatNames = useMemo(() => {
    const list = revenueCategories.filter((c: any) => c.is_active !== 0 && c.is_active !== false).map((c: any) => c.name);
    return list.length ? list : DEFAULT_REVENUE_CATEGORIES;
  }, [revenueCategories]);

  const handleMethodChange = (methodName: string, setter: (fn: (p: any) => any) => void) => {
    const meta = getPaymentMethodMeta(methodName);
    setter((p: any) => ({
      ...p,
      payment_method: methodName,
      account_id: meta.target === 'cash'
        ? (cashAccount ? String(cashAccount.id) : '')
        : (activeBankAccounts.length === 1 ? String(activeBankAccounts[0].id) : ''),
      reference_number: meta.needsRef ? p.reference_number : '',
      is_collected: methodName === 'شيك' ? p.is_collected : true,
    }));
  };

  // Print Voucher A4 / PDF
  const printVoucherDoc = (v: any) => {
    const win = window.open('', '_blank', 'width=850,height=650');
    if (!win) return;
    const isRec = v.voucher_type === 'receipt';
    const companyName = companySettings.company_name || 'شركة فيلا لأعمال السمسرة العقارية';
    const logo = companySettings.company_logo ? `<img src="${companySettings.company_logo}" style="height:56px;object-fit:contain;" />` : '';
    const bankDetails = v.account_type === 'bank'
      ? `${v.bank_name || v.account_name || ''} ${v.account_number ? `— رقم الحساب: ${v.account_number}` : ''}`
      : (v.account_name || 'الصندوق النقدي');
    win.document.write(`
      <html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${v.voucher_code}</title>
      <style>
        body{font-family:Tahoma,Arial,sans-serif;padding:28px;color:#142840;background:#fff}
        .box{border:2px solid #142840;border-radius:12px;padding:24px}
        .hdr{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #D4AD58;padding-bottom:14px;margin-bottom:18px}
        .title{background:#142840;color:#F3D78D;padding:8px 20px;border-radius:8px;font-weight:bold;font-size:18px;display:inline-block}
        .row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px dashed #cbd5e1;font-size:14px}
        .amt{background:#FFFDF7;border:2px solid #D4AD58;padding:12px;border-radius:8px;margin:14px 0;font-size:16px;font-weight:bold}
        .sigs{display:flex;justify-content:space-between;margin-top:36px;font-size:13px;font-weight:bold}
      </style></head><body>
      <div class="box">
        <div class="hdr">
          <div><div style="font-size:18px;font-weight:bold">${companyName}</div><div style="font-size:12px;color:#64748b">${companySettings.company_phone || ''}</div></div>
          <div class="title">${isRec ? 'سند قبض' : 'سند صرف'}</div>
          <div>${logo}<div style="font-family:monospace;font-weight:bold;margin-top:4px">${v.voucher_code}</div></div>
        </div>
        <div class="row"><span><b>التاريخ:</b> ${v.voucher_date}</span><span><b>طريقة ${isRec ? 'الاستلام' : 'الدفع'}:</b> ${v.payment_method}</span></div>
        <div class="row"><span><b>${isRec ? 'استلمنا من السيد / السادة' : 'اصرفوا للسيد / السادة'}:</b> ${v.party_name}</span><span><b>التصنيف:</b> ${v.category_name || v.reason || '—'}</span></div>
        <div class="row"><span><b>الحساب المالي:</b> ${bankDetails}</span><span>${v.reference_number ? `<b>رقم المرجع:</b> ${v.reference_number}` : ''}</span></div>
        <div class="amt">المبلغ: ${fmtKwd(v.amount)} — (${v.amount_words || numberToArabicWords(v.amount)})</div>
        <div class="row"><span><b>الملاحظات:</b> ${v.notes || '—'}</span></div>
        <div class="sigs"><span>المحرر: ${v.issuer_name || '—'}</span><span>توقيع المستلم</span><span>اعتماد الإدارة</span></div>
      </div>
      <script>window.onload=function(){window.print();}</script>
      </body></html>
    `);
    win.document.close();
  };

  // Print Report A4 / PDF
  const printReportDoc = (title: string, periodLabel: string, headers: string[], rows: string[][], footerSummary: string) => {
    const win = window.open('', '_blank', 'width=960,height=700');
    if (!win) return;
    const companyName = companySettings.company_name || 'شركة فيلا لأعمال السمسرة العقارية';
    const logo = companySettings.company_logo ? `<img src="${companySettings.company_logo}" style="height:52px;object-fit:contain;" />` : '';
    const thead = `<tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr>`;
    const tbody = rows.length
      ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${headers.length}" style="text-align:center;color:#64748b;padding:18px">لا توجد بيانات مطابقة</td></tr>`;
    win.document.write(`
      <html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#142840;background:#fff}
        .hdr{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #D4AD58;padding-bottom:12px;margin-bottom:14px}
        table{width:100%;border-collapse:collapse;font-size:12px;margin-top:10px}
        th{background:#142840;color:#F3D78D;padding:8px;text-align:right;border:1px solid #142840}
        td{padding:7px 8px;border:1px solid #cbd5e1}
        tr:nth-child(even){background:#f8fafc}
        .sum{margin-top:14px;padding:10px 14px;background:#FFFDF7;border:1.5px solid #D4AD58;border-radius:8px;font-weight:bold;font-size:13px}
      </style></head><body>
      <div class="hdr">
        <div><div style="font-size:17px;font-weight:bold">${companyName}</div><div style="font-size:12px;color:#475569">${periodLabel}</div></div>
        <div style="font-size:18px;font-weight:bold">${title}</div>
        <div>${logo}</div>
      </div>
      <table><thead>${thead}</thead><tbody>${tbody}</tbody></table>
      ${footerSummary ? `<div class="sum">${footerSummary}</div>` : ''}
      <script>window.onload=function(){window.print();}</script>
      </body></html>
    `);
    win.document.close();
  };

  // Filtered vouchers for Tab 1 & Tab 2
  const currentVoucherType = tab === 'receipt_vouchers' ? 'receipt' : 'payment';
  const filteredVouchers = useMemo(() => {
    const q = vSearch.trim().toLowerCase();
    return (data.vouchers || []).filter((v: any) => {
      if (v.voucher_type !== currentVoucherType) return false;
      if (vCatFilter && v.category_name !== vCatFilter) return false;
      if (vMethodFilter && v.payment_method !== vMethodFilter) return false;
      if (vDateFrom && v.voucher_date < vDateFrom) return false;
      if (vDateTo && v.voucher_date > vDateTo) return false;
      if (q && !`${v.voucher_code} ${v.party_name} ${v.category_name} ${v.reference_number || ''} ${v.notes || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.vouchers, currentVoucherType, vCatFilter, vMethodFilter, vDateFrom, vDateTo, vSearch]);

  const filteredVouchersTotal = useMemo(() => filteredVouchers.reduce((s: number, v: any) => s + Number(v.amount || 0), 0), [filteredVouchers]);

  // Payroll runs for selected month
  const monthPayrollRuns = useMemo(() => {
    return (data.payroll_runs || []).filter((p: any) => p.month_key === payrollMonth && !p.is_excluded);
  }, [data.payroll_runs, payrollMonth]);

  const excludedMonthRuns = useMemo(() => {
    return (data.payroll_runs || []).filter((p: any) => p.month_key === payrollMonth && p.is_excluded);
  }, [data.payroll_runs, payrollMonth]);

  const payrollTotals = useMemo(() => {
    const base = monthPayrollRuns.reduce((s: number, r: any) => s + Number(r.base_salary || 0), 0);
    const bonuses = monthPayrollRuns.reduce((s: number, r: any) => s + Number(r.bonuses || 0), 0);
    const deductions = monthPayrollRuns.reduce((s: number, r: any) => s + Number(r.deductions || 0), 0);
    const net = monthPayrollRuns.reduce((s: number, r: any) => s + Number(r.net_due || 0), 0);
    const paid = monthPayrollRuns.filter((r: any) => r.status === 'paid').reduce((s: number, r: any) => s + Number(r.net_due || 0), 0);
    const unpaid = Math.max(0, net - paid);
    return { base, bonuses, deductions, net, paid, unpaid };
  }, [monthPayrollRuns]);

  // Reports computation
  const periodInfo = useMemo(() => getPeriodRange(periodPreset, specificMonth, customFrom, customTo), [periodPreset, specificMonth, customFrom, customTo]);

  const reportData = useMemo(() => {
    const vouchers: any[] = data.vouchers || [];
    const accounts: any[] = data.accounts || [];
    const payrollRuns: any[] = (data.payroll_runs || []).filter((p: any) => !p.is_excluded);
    const q = repFilters.search.trim().toLowerCase();

    const inPeriod = (d: string) => {
      if (!d) return false;
      if (periodInfo.from && d < periodInfo.from) return false;
      if (periodInfo.to && d > periodInfo.to) return false;
      return true;
    };

    const matchVoucherFilters = (v: any) => {
      if (!inPeriod(v.voucher_date)) return false;
      if (repFilters.revenue_cat && v.voucher_type === 'receipt' && v.category_name !== repFilters.revenue_cat) return false;
      if (repFilters.expense_cat && v.voucher_type === 'payment' && v.category_name !== repFilters.expense_cat) return false;
      if (repFilters.bank_id && String(v.account_id) !== repFilters.bank_id) return false;
      if (repFilters.cash_only && v.account_type !== 'cash') return false;
      if (repFilters.payment_method && v.payment_method !== repFilters.payment_method) return false;
      if (q && !`${v.voucher_code} ${v.party_name} ${v.category_name} ${v.reference_number || ''} ${v.notes || ''}`.toLowerCase().includes(q)) return false;
      return true;
    };

    const filteredV = vouchers.filter(matchVoucherFilters);
    const collectedReceipts = filteredV.filter((v) => v.voucher_type === 'receipt' && v.is_collected !== 0 && v.is_collected !== false);
    const paidPayments = filteredV.filter((v) => v.voucher_type === 'payment');
    const revTotal = collectedReceipts.reduce((s, v) => s + Number(v.amount || 0), 0);
    const expTotal = paidPayments.reduce((s, v) => s + Number(v.amount || 0), 0);

    if (reportKey === 'revenues' || reportKey === 'receipt_vouchers') {
      const list = reportKey === 'revenues' ? collectedReceipts : filteredV.filter((v) => v.voucher_type === 'receipt');
      const tot = list.reduce((s, v) => s + Number(v.amount || 0), 0);
      return {
        title: REPORT_TYPES.find((r) => r.key === reportKey)?.label || '',
        headers: ['رقم السند', 'التاريخ', 'الدافع', 'نوع الإيراد', 'الطريقة', 'الحساب', 'المبلغ', 'الحالة'],
        rows: list.map((v) => [v.voucher_code, v.voucher_date, v.party_name, v.category_name, v.payment_method, v.account_name || '—', fmtKwd(v.amount), v.is_collected === 0 || v.is_collected === false ? 'شيك قيد التحصيل' : 'محصل']),
        summary: `إجمالي الإيرادات / المقبوضات: ${fmtKwd(tot)} (${list.length} سند)`,
      };
    }

    if (reportKey === 'expenses' || reportKey === 'payment_vouchers') {
      const tot = paidPayments.reduce((s, v) => s + Number(v.amount || 0), 0);
      return {
        title: REPORT_TYPES.find((r) => r.key === reportKey)?.label || '',
        headers: ['رقم السند', 'التاريخ', 'المستفيد', 'نوع المصروف', 'الطريقة', 'الحساب', 'المرجع', 'المبلغ'],
        rows: paidPayments.map((v) => [v.voucher_code, v.voucher_date, v.party_name, v.category_name, v.payment_method, v.account_name || '—', v.reference_number || '—', fmtKwd(v.amount)]),
        summary: `إجمالي المصروفات / المدفوعات: ${fmtKwd(tot)} (${paidPayments.length} سند)`,
      };
    }

    if (reportKey === 'pnl') {
      const net = revTotal - expTotal;
      return {
        title: 'تقرير الأرباح والخسائر النقدية',
        headers: ['البند', 'التفصيل', 'المبلغ (د.ك)'],
        rows: [
          ['الإيرادات المستلمة فعلياً', `${collectedReceipts.length} سند قبض محصل`, fmtKwd(revTotal)],
          ['المصروفات المدفوعة فعلياً', `${paidPayments.length} سند صرف`, fmtKwd(expTotal)],
          ['صافي الربح أو الخسارة النقدية', net >= 0 ? 'ربح' : 'خسارة', fmtKwd(net)],
        ],
        summary: `صافي الربح أو الخسارة: ${fmtKwd(net)}`,
        netValue: net,
      };
    }

    if (reportKey === 'payroll') {
      const filteredP = payrollRuns.filter((p) => {
        const dSample = `${p.month_key}-01`;
        if (periodInfo.from && `${p.month_key}-31` < periodInfo.from) return false;
        if (periodInfo.to && dSample > periodInfo.to) return false;
        if (repFilters.employee_name && !String(p.employee_name).includes(repFilters.employee_name)) return false;
        if (repFilters.payroll_status && p.status !== repFilters.payroll_status) return false;
        if (q && !`${p.employee_name} ${p.phone || ''} ${p.month_key}`.toLowerCase().includes(q)) return false;
        return true;
      });
      const totNet = filteredP.reduce((s, p) => s + Number(p.net_due || 0), 0);
      const totPaid = filteredP.filter((p) => p.status === 'paid').reduce((s, p) => s + Number(p.net_due || 0), 0);
      return {
        title: 'تقرير الرواتب',
        headers: ['الشهر', 'الموظف', 'الهاتف', 'الأساسي', 'الإضافات', 'الخصومات', 'الصافي', 'الحالة'],
        rows: filteredP.map((p) => [p.month_key, p.employee_name, p.phone || '—', fmtKwd(p.base_salary), fmtKwd(p.bonuses), fmtKwd(p.deductions), fmtKwd(p.net_due), p.status === 'paid' ? 'مصروف' : 'غير مصروف']),
        summary: `إجمالي صافي الرواتب: ${fmtKwd(totNet)} | المصروف: ${fmtKwd(totPaid)} | غير المصروف: ${fmtKwd(totNet - totPaid)}`,
      };
    }

    if (reportKey === 'bank_balances') {
      const banks = accounts.filter((a) => a.account_type === 'bank' && (!repFilters.bank_id || String(a.id) === repFilters.bank_id));
      const tot = banks.reduce((s, a) => s + Number(a.current_balance || 0), 0);
      return {
        title: 'تقرير أرصدة الحسابات البنكية',
        headers: ['البنك', 'اسم الحساب', 'رقم الحساب', 'الرصيد الافتتاحي', 'إجمالي المقبوضات', 'إجمالي المدفوعات', 'الرصيد الحالي'],
        rows: banks.map((a) => [a.bank_name || '—', a.name, a.account_number || '—', fmtKwd(a.opening_balance), fmtKwd(a.total_receipts), fmtKwd(a.total_payments), fmtKwd(a.current_balance)]),
        summary: `إجمالي أرصدة البنوك: ${fmtKwd(tot)}`,
      };
    }

    if (reportKey === 'bank_ledger') {
      const bankTx = filteredV.filter((v) => v.account_type === 'bank');
      return {
        title: 'كشف حركة الحساب البنكي',
        headers: ['التاريخ', 'السند', 'الحساب البنكي', 'النوع', 'الطرف', 'المرجع', 'وارد (+)', 'صادر (-)'],
        rows: bankTx.map((v) => [
          v.voucher_date, v.voucher_code, `${v.bank_name || ''} ${v.account_name || ''}`,
          v.voucher_type === 'receipt' ? 'قبض' : 'صرف', v.party_name, v.reference_number || '—',
          v.voucher_type === 'receipt' ? fmtKwd(v.amount) : '—',
          v.voucher_type === 'payment' ? fmtKwd(v.amount) : '—',
        ]),
        summary: `وارد بنكي: ${fmtKwd(bankTx.filter((v) => v.voucher_type === 'receipt' && v.is_collected !== 0).reduce((s, v) => s + Number(v.amount || 0), 0))} | صادر بنكي: ${fmtKwd(bankTx.filter((v) => v.voucher_type === 'payment').reduce((s, v) => s + Number(v.amount || 0), 0))}`,
      };
    }

    if (reportKey === 'cash_balance') {
      const cashes = accounts.filter((a) => a.account_type === 'cash');
      const tot = cashes.reduce((s, a) => s + Number(a.current_balance || 0), 0);
      return {
        title: 'تقرير رصيد الصندوق النقدي',
        headers: ['الصندوق', 'الرصيد الافتتاحي', 'إجمالي المقبوضات', 'إجمالي المدفوعات', 'الرصيد الحالي'],
        rows: cashes.map((a) => [a.name, fmtKwd(a.opening_balance), fmtKwd(a.total_receipts), fmtKwd(a.total_payments), fmtKwd(a.current_balance)]),
        summary: `رصيد الصندوق الحالي: ${fmtKwd(tot)}`,
      };
    }

    if (reportKey === 'cash_ledger') {
      const cashTx = filteredV.filter((v) => v.account_type === 'cash');
      return {
        title: 'كشف حركة الصندوق',
        headers: ['التاريخ', 'السند', 'النوع', 'الطرف', 'التصنيف', 'وارد (+)', 'صادر (-)'],
        rows: cashTx.map((v) => [
          v.voucher_date, v.voucher_code, v.voucher_type === 'receipt' ? 'قبض' : 'صرف', v.party_name, v.category_name,
          v.voucher_type === 'receipt' ? fmtKwd(v.amount) : '—',
          v.voucher_type === 'payment' ? fmtKwd(v.amount) : '—',
        ]),
        summary: `مقبوضات الصندوق: ${fmtKwd(cashTx.filter((v) => v.voucher_type === 'receipt').reduce((s, v) => s + Number(v.amount || 0), 0))} | مدفوعات الصندوق: ${fmtKwd(cashTx.filter((v) => v.voucher_type === 'payment').reduce((s, v) => s + Number(v.amount || 0), 0))}`,
      };
    }

    if (reportKey === 'by_category') {
      const map = new Map<string, { type: string; cat: string; total: number; count: number }>();
      for (const v of collectedReceipts) {
        const key = `R|${v.category_name}`;
        const cur = map.get(key) || { type: 'إيراد', cat: v.category_name, total: 0, count: 0 };
        cur.total += Number(v.amount || 0);
        cur.count++;
        map.set(key, cur);
      }
      for (const v of paidPayments) {
        const key = `E|${v.category_name}`;
        const cur = map.get(key) || { type: 'مصروف', cat: v.category_name, total: 0, count: 0 };
        cur.total += Number(v.amount || 0);
        cur.count++;
        map.set(key, cur);
      }
      const items = Array.from(map.values());
      return {
        title: 'تقرير الإيرادات والمصروفات حسب التصنيف',
        headers: ['النوع', 'التصنيف', 'عدد السندات', 'الإجمالي (د.ك)'],
        rows: items.map((i) => [i.type, i.cat, String(i.count), fmtKwd(i.total)]),
        summary: `إجمالي الإيرادات: ${fmtKwd(revTotal)} | إجمالي المصروفات: ${fmtKwd(expTotal)} | الصافي: ${fmtKwd(revTotal - expTotal)}`,
      };
    }

    // monthly_pnl (يناير .. ديسمبر + الإجمالي)
    const yearPrefix = (periodInfo.from || new Date().toISOString().slice(0, 4)).slice(0, 4);
    const monthRows = ARABIC_MONTHS.map((mName, idx) => {
      const mKey = `${yearPrefix}-${String(idx + 1).padStart(2, '0')}`;
      const mRev = vouchers.filter((v) => v.voucher_type === 'receipt' && v.is_collected !== 0 && v.is_collected !== false && String(v.voucher_date).startsWith(mKey) && (!repFilters.payment_method || v.payment_method === repFilters.payment_method)).reduce((s, v) => s + Number(v.amount || 0), 0);
      const mExp = vouchers.filter((v) => v.voucher_type === 'payment' && String(v.voucher_date).startsWith(mKey) && (!repFilters.payment_method || v.payment_method === repFilters.payment_method)).reduce((s, v) => s + Number(v.amount || 0), 0);
      return { mName, mRev, mExp, net: mRev - mExp };
    });
    const yrRev = monthRows.reduce((s, r) => s + r.mRev, 0);
    const yrExp = monthRows.reduce((s, r) => s + r.mExp, 0);
    const yrNet = yrRev - yrExp;
    return {
      title: `تقرير الأرباح والخسائر الشهرية (${yearPrefix})`,
      headers: ['الشهر', 'الإيرادات', 'المصروفات', 'صافي الربح أو الخسارة'],
      rows: [
        ...monthRows.map((r) => [r.mName, fmtKwd(r.mRev), fmtKwd(r.mExp), fmtKwd(r.net)]),
        ['الإجمالي', fmtKwd(yrRev), fmtKwd(yrExp), fmtKwd(yrNet)],
      ],
      monthRows,
      summary: `إجمالي الإيرادات (${yearPrefix}): ${fmtKwd(yrRev)} | إجمالي المصروفات: ${fmtKwd(yrExp)} | الصافي: ${fmtKwd(yrNet)}`,
      netValue: yrNet,
    };
  }, [data, reportKey, periodInfo, repFilters]);

  const currentFormMeta = getPaymentMethodMeta(vForm.payment_method);
  const selectedBankInfo = activeBankAccounts.find((a: any) => String(a.id) === vForm.account_id);

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* Header */}
      <div className="bg-[#142840] text-white rounded-2xl p-4 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-[#F3D78D]">قسم الحسابات — شركة فيلا</h2>
          <p className="text-[11px] text-slate-300">الصندوق النقدي: {fmtKwd(data.summary?.cash_balance)} | البنوك: {fmtKwd(data.summary?.bank_balance)} | صافي التدفق: {fmtKwd(data.summary?.net_profit)}</p>
        </div>
        <button onClick={loadData} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold cursor-pointer">
          {loading ? 'جاري التحديث...' : 'تحديث البيانات'}
        </button>
      </div>

      {msg && (
        <div className={`px-4 py-2.5 rounded-xl border font-bold flex items-center gap-2 ${msg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Horizontal Top Tabs (ONLY 5) */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200">
        {TABS.filter((t) => can(t.perm)).map((t) => {
          const Icon = t.key === 'payment_vouchers' ? FileOutput : t.key === 'receipt_vouchers' ? Receipt : t.key === 'payroll' ? Users : t.key === 'settings' ? Settings : BarChart3;
          return (
            <button
              key={t.key}
              onClick={() => {
                setTab(t.key);
                setVSearch(''); setVCatFilter(''); setVMethodFilter('');
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-black border cursor-pointer transition ${
                tab === t.key ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 text-[#142840] border-slate-200 hover:border-[#D4AD58]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1 & TAB 2: سندات الصرف / سندات القبض */}
      {(tab === 'payment_vouchers' || tab === 'receipt_vouchers') && (() => {
        const isReceipt = tab === 'receipt_vouchers';
        const catOptions = isReceipt ? activeRevCatNames : activeExpCatNames;
        return (
          <div className="space-y-4">
            {(can('acc_vouchers') || can('acc_revenues') || can('acc_expenses')) && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="font-black text-sm text-[#142840]">
                  {isReceipt ? 'إضافة سند قبض جديد' : 'إضافة سند صرف جديد'}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-bold text-[#142840] mb-1">{isReceipt ? 'رقم سند القبض' : 'رقم سند الصرف'}</label>
                    <input value="تلقائي عند الحفظ" disabled className="w-full px-3 py-2 rounded-xl border bg-slate-100 text-slate-500 font-bold" />
                  </div>
                  <div>
                    <label className="block font-bold text-[#142840] mb-1">التاريخ *</label>
                    <input type="date" value={vForm.voucher_date} onChange={(e) => setVForm({ ...vForm, voucher_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" />
                  </div>
                  <div>
                    <label className="block font-bold text-[#142840] mb-1">{isReceipt ? 'اسم الدافع *' : 'اسم المستفيد *'}</label>
                    <input value={vForm.party_name} onChange={(e) => setVForm({ ...vForm, party_name: e.target.value })} placeholder={isReceipt ? 'أدخل اسم الدافع...' : 'أدخل اسم المستفيد...'} className="w-full px-3 py-2 rounded-xl border" />
                  </div>
                  <div>
                    <label className="block font-bold text-[#142840] mb-1">{isReceipt ? 'نوع الإيراد *' : 'نوع المصروف *'}</label>
                    <select value={vForm.category_name} onChange={(e) => setVForm({ ...vForm, category_name: e.target.value })} className="w-full px-3 py-2 rounded-xl border">
                      <option value="">{isReceipt ? 'اختر نوع الإيراد...' : 'اختر نوع المصروف...'}</option>
                      {catOptions.map((c: string) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-[#142840] mb-1">المبلغ (د.ك) *</label>
                    <input type="number" step="0.001" min="0" value={vForm.amount} onChange={(e) => setVForm({ ...vForm, amount: e.target.value })} placeholder="0.000" className="w-full px-3 py-2 rounded-xl border font-bold" />
                  </div>
                  <div>
                    <label className="block font-bold text-[#142840] mb-1">{isReceipt ? 'طريقة الاستلام *' : 'طريقة الدفع *'}</label>
                    <select value={vForm.payment_method} onChange={(e) => handleMethodChange(e.target.value, setVForm)} className="w-full px-3 py-2 rounded-xl border font-bold">
                      {paymentMethods.map((m: string) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>

                  {currentFormMeta.target === 'bank' && (
                    <>
                      <div>
                        <label className="block font-bold text-[#142840] mb-1">الحساب البنكي *</label>
                        <select value={vForm.account_id} onChange={(e) => setVForm({ ...vForm, account_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border">
                          {activeBankAccounts.length === 0 && <option value="">لا توجد حسابات بنكية مضافة</option>}
                          {activeBankAccounts.length > 1 && <option value="">اختر الحساب البنكي...</option>}
                          {activeBankAccounts.map((a: any) => <option key={a.id} value={a.id}>{a.bank_name ? `${a.bank_name} — ` : ''}{a.name} ({a.account_number || 'بدون رقم'})</option>)}
                        </select>
                        {selectedBankInfo && (
                          <div className="text-[11px] text-slate-600 mt-1">البنك: {selectedBankInfo.bank_name || '—'} | رقم الحساب: {selectedBankInfo.account_number || '—'}</div>
                        )}
                      </div>
                      <div>
                        <label className="block font-bold text-[#142840] mb-1">{currentFormMeta.refLabel}</label>
                        <input value={vForm.reference_number} onChange={(e) => setVForm({ ...vForm, reference_number: e.target.value })} placeholder={`أدخل ${currentFormMeta.refLabel}...`} className="w-full px-3 py-2 rounded-xl border" />
                      </div>
                    </>
                  )}

                  {isReceipt && vForm.payment_method === 'شيك' && (
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 font-bold text-[#142840] cursor-pointer">
                        <input type="checkbox" checked={vForm.is_collected} onChange={(e) => setVForm({ ...vForm, is_collected: e.target.checked })} />
                        <span>تم التحصيل الفعلي (يضاف للرصيد المتاح)</span>
                      </label>
                    </div>
                  )}

                  <div className="md:col-span-2">
                    <label className="block font-bold text-[#142840] mb-1">الملاحظات</label>
                    <input value={vForm.notes} onChange={(e) => setVForm({ ...vForm, notes: e.target.value })} placeholder={isReceipt ? 'تفاصيل الإيراد (رقم العقار، الصفقة، المنطقة، المكتب المشارك...)' : 'تفاصيل المصروف...'} className="w-full px-3 py-2 rounded-xl border" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
                  <div className="text-slate-600 font-bold">{vForm.amount ? `التفقيط: ${numberToArabicWords(vForm.amount)}` : ''}</div>
                  <button
                    onClick={async () => {
                      try {
                        const r = await apiFetch('/api/accounting/vouchers', {
                          method: 'POST',
                          body: JSON.stringify({ ...vForm, voucher_type: currentVoucherType }),
                        });
                        notify('ok', r.message);
                        setVForm((p) => ({ ...p, party_name: '', category_name: '', amount: '', reference_number: '', notes: '', is_collected: true }));
                        loadData();
                      } catch (e: any) { notify('err', e.message); }
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> حفظ واعتماد السند
                  </button>
                </div>
              </div>
            )}

            {/* Search & Filter Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap gap-2 items-end">
              <div className="flex-1 min-w-[180px]">
                <label className="block font-bold text-slate-600 mb-1">بحث</label>
                <input value={vSearch} onChange={(e) => setVSearch(e.target.value)} placeholder="رقم السند، الاسم، المرجع، الملاحظات..." className="w-full px-3 py-1.5 rounded-xl border" />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">التصنيف</label>
                <select value={vCatFilter} onChange={(e) => setVCatFilter(e.target.value)} className="px-3 py-1.5 rounded-xl border">
                  <option value="">الكل</option>
                  {catOptions.map((c: string) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">الطريقة</label>
                <select value={vMethodFilter} onChange={(e) => setVMethodFilter(e.target.value)} className="px-3 py-1.5 rounded-xl border">
                  <option value="">الكل</option>
                  {paymentMethods.map((m: string) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">من تاريخ</label>
                <input type="date" value={vDateFrom} onChange={(e) => setVDateFrom(e.target.value)} className="px-2.5 py-1.5 rounded-xl border" />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">إلى تاريخ</label>
                <input type="date" value={vDateTo} onChange={(e) => setVDateTo(e.target.value)} className="px-2.5 py-1.5 rounded-xl border" />
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black">
                الإجمالي: {fmtKwd(filteredVouchersTotal)}
              </div>
            </div>

            {/* Vouchers Table */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#142840] text-[#F3D78D]">
                    <th className="p-2.5">رقم السند</th>
                    <th className="p-2.5">التاريخ</th>
                    <th className="p-2.5">{isReceipt ? 'الدافع' : 'المستفيد'}</th>
                    <th className="p-2.5">{isReceipt ? 'نوع الإيراد' : 'نوع المصروف'}</th>
                    <th className="p-2.5">الطريقة والحساب</th>
                    <th className="p-2.5">المبلغ</th>
                    <th className="p-2.5">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVouchers.length === 0 ? (
                    <tr><td colSpan={7} className="p-6 text-center text-slate-400 font-bold">لا توجد سندات مسجلة</td></tr>
                  ) : filteredVouchers.map((v: any) => (
                    <tr key={v.id} className="border-b hover:bg-slate-50">
                      <td className="p-2.5 font-mono font-bold text-[#142840]">{v.voucher_code}</td>
                      <td className="p-2.5">{v.voucher_date}</td>
                      <td className="p-2.5 font-bold">{v.party_name}</td>
                      <td className="p-2.5">{v.category_name || v.reason}</td>
                      <td className="p-2.5">
                        <div>{v.payment_method} — {v.account_name || '—'}</div>
                        {v.reference_number && <div className="text-[11px] text-slate-500">مرجع: {v.reference_number}</div>}
                        {v.is_collected === 0 || v.is_collected === false ? <span className="inline-block mt-0.5 px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">قيد التحصيل</span> : null}
                      </td>
                      <td className="p-2.5 font-black">{fmtKwd(v.amount)}</td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap gap-1">
                          <button onClick={() => setViewVoucher(v)} className="p-1.5 rounded-lg border hover:border-[#D4AD58] cursor-pointer" title="عرض"><Eye className="w-3.5 h-3.5" /></button>
                          <button onClick={() => printVoucherDoc(v)} className="px-2 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold inline-flex items-center gap-1 cursor-pointer" title="طباعة / PDF"><Printer className="w-3.5 h-3.5" /> طباعة / PDF</button>
                          {(v.is_collected === 0 || v.is_collected === false) && (
                            <button onClick={async () => { try { const r = await apiFetch(`/api/accounting/vouchers/${v.id}/collect`, { method: 'POST' }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-2 py-1 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer">تحصيل</button>
                          )}
                          {can('acc_edit') && (
                            <button onClick={() => setEditVoucher({ ...v, amount: String(v.amount), account_id: String(v.account_id || ''), is_collected: v.is_collected !== 0 && v.is_collected !== false })} className="p-1.5 rounded-lg border hover:border-[#D4AD58] cursor-pointer" title="تعديل"><Edit className="w-3.5 h-3.5" /></button>
                          )}
                          {canDeleteVoucher && (
                            <button
                              onClick={async () => {
                                if (!window.confirm(`حذف السند ${v.voucher_code} وعكس أثره المالي؟`)) return;
                                try {
                                  const r = await apiFetch(`/api/accounting/vouchers/${v.id}`, { method: 'DELETE' });
                                  notify('ok', r.message);
                                  loadData();
                                } catch (e: any) { notify('err', e.message); }
                              }}
                              className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                              title="حذف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* TAB 3: الرواتب */}
      {tab === 'payroll' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="block font-bold text-[#142840] mb-1">الشهر والسنة</label>
                <input type="month" value={payrollMonth} onChange={(e) => { setPayrollMonth(e.target.value); setSelectedPayrollIds([]); }} className="px-3 py-2 rounded-xl border font-bold" />
              </div>
              <button
                onClick={async () => {
                  try {
                    const r = await apiFetch('/api/accounting/payroll/generate', { method: 'POST', body: JSON.stringify({ month_key: payrollMonth }) });
                    notify('ok', r.message);
                    loadData();
                  } catch (e: any) { notify('err', e.message); }
                }}
                className="px-4 py-2 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer"
              >
                إظهار / تجهيز رواتب الشهر
              </button>
              <div className="flex items-end gap-1.5">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">إضافة موظف للشهر</label>
                  <select value={addMonthEmpId} onChange={(e) => setAddMonthEmpId(e.target.value)} className="px-2.5 py-2 rounded-xl border">
                    <option value="">اختر موظفاً...</option>
                    {(data.employees || []).map((emp: any) => <option key={emp.id} value={emp.id}>{emp.full_name}</option>)}
                  </select>
                </div>
                {addMonthEmpId && (
                  <button
                    onClick={async () => {
                      try {
                        const r = await apiFetch('/api/accounting/payroll/add-to-month', { method: 'POST', body: JSON.stringify({ month_key: payrollMonth, employee_id: Number(addMonthEmpId) }) });
                        notify('ok', r.message);
                        setAddMonthEmpId('');
                        loadData();
                      } catch (e: any) { notify('err', e.message); }
                    }}
                    className="px-3 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"
                  >
                    إدراج
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {selectedPayrollIds.length > 0 && (
                <button
                  onClick={() => setPayModal({
                    mode: 'selected',
                    payment_method: 'تحويل بنكي',
                    account_id: activeBankAccounts.length === 1 ? String(activeBankAccounts[0].id) : '',
                    reference_number: '',
                    paid_date: new Date().toISOString().slice(0, 10),
                  })}
                  className="px-4 py-2 rounded-xl bg-emerald-700 text-white font-black cursor-pointer"
                >
                  صرف المحدد ({selectedPayrollIds.length})
                </button>
              )}
              {monthPayrollRuns.some((r: any) => r.status !== 'paid') && (
                <button
                  onClick={() => setPayModal({
                    mode: 'all',
                    payment_method: 'تحويل بنكي',
                    account_id: activeBankAccounts.length === 1 ? String(activeBankAccounts[0].id) : '',
                    reference_number: '',
                    paid_date: new Date().toISOString().slice(0, 10),
                  })}
                  className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
                >
                  صرف جميع الموظفين دفعة واحدة
                </button>
              )}
            </div>
          </div>

          {/* Payroll Totals */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
            <div className="bg-white p-3 rounded-xl border border-slate-200"><div className="text-slate-500">إجمالي الأساسية</div><div className="font-black text-sm text-[#142840]">{fmtKwd(payrollTotals.base)}</div></div>
            <div className="bg-white p-3 rounded-xl border border-slate-200"><div className="text-slate-500">إجمالي الإضافات</div><div className="font-black text-sm text-emerald-700">{fmtKwd(payrollTotals.bonuses)}</div></div>
            <div className="bg-white p-3 rounded-xl border border-slate-200"><div className="text-slate-500">إجمالي الخصومات</div><div className="font-black text-sm text-red-700">{fmtKwd(payrollTotals.deductions)}</div></div>
            <div className="bg-white p-3 rounded-xl border border-slate-200"><div className="text-slate-500">إجمالي صافي الرواتب</div><div className="font-black text-sm text-[#142840]">{fmtKwd(payrollTotals.net)}</div></div>
            <div className="bg-white p-3 rounded-xl border border-slate-200"><div className="text-slate-500">الرواتب المصروفة</div><div className="font-black text-sm text-emerald-700">{fmtKwd(payrollTotals.paid)}</div></div>
            <div className="bg-white p-3 rounded-xl border border-slate-200"><div className="text-slate-500">غير المصروفة</div><div className="font-black text-sm text-amber-700">{fmtKwd(payrollTotals.unpaid)}</div></div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#142840] text-[#F3D78D]">
                  <th className="p-2.5 w-8"></th>
                  <th className="p-2.5">اسم الموظف</th>
                  <th className="p-2.5">رقم الهاتف</th>
                  <th className="p-2.5">الراتب الأساسي</th>
                  <th className="p-2.5">الإضافات</th>
                  <th className="p-2.5">الخصومات</th>
                  <th className="p-2.5">الصافي</th>
                  <th className="p-2.5">حالة الصرف</th>
                  <th className="p-2.5">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {monthPayrollRuns.length === 0 ? (
                  <tr><td colSpan={9} className="p-6 text-center text-slate-400 font-bold">اضغط «إظهار / تجهيز رواتب الشهر» لعرض الموظفين لهذا الشهر</td></tr>
                ) : monthPayrollRuns.map((r: any) => (
                  <tr key={r.id} className="border-b hover:bg-slate-50">
                    <td className="p-2.5">
                      <input type="checkbox" disabled={r.status === 'paid'} checked={selectedPayrollIds.includes(r.id)} onChange={(e) => setSelectedPayrollIds(e.target.checked ? [...selectedPayrollIds, r.id] : selectedPayrollIds.filter((x) => x !== r.id))} />
                    </td>
                    <td className="p-2.5 font-bold">{r.employee_name}</td>
                    <td className="p-2.5 font-mono">{r.phone || '—'}</td>
                    <td className="p-2.5">{fmtKwd(r.base_salary)}</td>
                    <td className="p-2.5 text-emerald-700">{fmtKwd(r.bonuses)}</td>
                    <td className="p-2.5 text-red-700">{fmtKwd(r.deductions)}</td>
                    <td className="p-2.5 font-black">{fmtKwd(r.net_due)}</td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${r.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                        {r.status === 'paid' ? `مصروف (${r.paid_date || ''})` : 'غير مصروف'}
                      </span>
                    </td>
                    <td className="p-2.5 flex flex-wrap gap-1">
                      {r.status !== 'paid' && (
                        <>
                          <button onClick={() => setEditPayrollRow({ ...r, base_salary: String(r.base_salary), bonuses: String(r.bonuses || 0), deductions: String(r.deductions || 0), notes: r.notes || '' })} className="px-2 py-1 rounded-lg border font-bold cursor-pointer">تعديل</button>
                          <button
                            onClick={() => setPayModal({
                              mode: 'single',
                              row: r,
                              payment_method: 'تحويل بنكي',
                              account_id: activeBankAccounts.length === 1 ? String(activeBankAccounts[0].id) : '',
                              reference_number: '',
                              paid_date: new Date().toISOString().slice(0, 10),
                            })}
                            className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer"
                          >
                            صرف
                          </button>
                          <button
                            onClick={async () => {
                              try {
                                const res = await apiFetch(`/api/accounting/payroll/${r.id}`, { method: 'PUT', body: JSON.stringify({ is_excluded: true }) });
                                notify('ok', res.message);
                                loadData();
                              } catch (e: any) { notify('err', e.message); }
                            }}
                            className="px-2 py-1 rounded-lg border text-red-600 font-bold cursor-pointer"
                          >
                            استبعاد
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {excludedMonthRuns.length > 0 && (
            <div className="bg-slate-50 rounded-xl border p-3 flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-600">مستبعدون من هذا الشهر:</span>
              {excludedMonthRuns.map((r: any) => (
                <button
                  key={r.id}
                  onClick={async () => {
                    await apiFetch(`/api/accounting/payroll/${r.id}`, { method: 'PUT', body: JSON.stringify({ is_excluded: false }) });
                    loadData();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white border font-bold text-[#142840] cursor-pointer"
                >
                  + إعادة {r.employee_name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: إعدادات الحسابات */}
      {tab === 'settings' && (
        <div className="space-y-4">
          {/* الصندوق النقدي */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="font-black text-sm text-[#142840]">الصندوق النقدي</div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border">
                <label className="block font-bold text-slate-600 mb-1">الرصيد الافتتاحي (د.ك)</label>
                <div className="flex gap-1.5">
                  <input type="number" step="0.001" value={cashOpeningEdit} onChange={(e) => setCashOpeningEdit(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border bg-white font-bold" />
                  <button
                    onClick={async () => {
                      if (!cashAccount) return;
                      const r = await apiFetch(`/api/accounting/accounts/${cashAccount.id}`, { method: 'PUT', body: JSON.stringify({ opening_balance: Number(cashOpeningEdit) || 0 }) });
                      notify('ok', r.message);
                      loadData();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"
                  >
                    حفظ
                  </button>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border"><div className="text-slate-500">إجمالي المقبوضات</div><div className="font-black text-sm text-emerald-700 mt-1">{fmtKwd(cashAccount?.total_receipts || 0)}</div></div>
              <div className="p-3 rounded-xl bg-slate-50 border"><div className="text-slate-500">إجمالي المدفوعات</div><div className="font-black text-sm text-red-700 mt-1">{fmtKwd(cashAccount?.total_payments || 0)}</div></div>
              <div className="p-3 rounded-xl bg-[#142840] text-[#F3D78D]"><div className="text-xs">الرصيد الحالي</div><div className="font-black text-base mt-1">{fmtKwd(cashAccount?.current_balance || 0)}</div></div>
            </div>
          </div>

          {/* الحسابات البنكية */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="font-black text-sm text-[#142840]">الحسابات البنكية</div>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 items-end">
              <div><label className="block font-bold mb-1">اسم البنك *</label><input value={bankForm.bank_name} onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })} placeholder="مثال: بيت التمويل / الوطني" className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">اسم الحساب *</label><input value={bankForm.name} onChange={(e) => setBankForm({ ...bankForm, name: e.target.value })} placeholder="الحساب الرئيسي للشركة" className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">رقم الحساب</label><input value={bankForm.account_number} onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value })} placeholder="KW..." className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">الرصيد الافتتاحي (د.ك)</label><input type="number" step="0.001" value={bankForm.opening_balance} onChange={(e) => setBankForm({ ...bankForm, opening_balance: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              <button
                onClick={async () => {
                  try {
                    const r = bankForm.id
                      ? await apiFetch(`/api/accounting/accounts/${bankForm.id}`, { method: 'PUT', body: JSON.stringify(bankForm) })
                      : await apiFetch('/api/accounting/accounts', { method: 'POST', body: JSON.stringify({ ...bankForm, account_type: 'bank' }) });
                    notify('ok', r.message);
                    setBankForm({ id: 0, bank_name: '', name: '', account_number: '', opening_balance: '0' });
                    loadData();
                  } catch (e: any) { notify('err', e.message); }
                }}
                className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
              >
                {bankForm.id ? 'تحديث الحساب' : '+ إضافة حساب بنكي'}
              </button>
            </div>
            <table className="w-full text-right border-collapse">
              <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2">البنك</th><th className="p-2">اسم الحساب</th><th className="p-2">رقم الحساب</th><th className="p-2">الافتتاحي</th><th className="p-2">الحالي</th><th className="p-2">الحالة</th><th className="p-2">إجراء</th></tr></thead>
              <tbody>
                {bankAccounts.map((a: any) => (
                  <tr key={a.id} className="border-b">
                    <td className="p-2 font-bold">{a.bank_name || '—'}</td>
                    <td className="p-2">{a.name}</td>
                    <td className="p-2 font-mono">{a.account_number || '—'}</td>
                    <td className="p-2">{fmtKwd(a.opening_balance)}</td>
                    <td className="p-2 font-black">{fmtKwd(a.current_balance)}</td>
                    <td className="p-2">{a.is_active ? 'نشط' : 'معطل'}</td>
                    <td className="p-2 flex gap-1">
                      <button onClick={() => setBankForm({ id: a.id, bank_name: a.bank_name || '', name: a.name, account_number: a.account_number || '', opening_balance: String(a.opening_balance || 0) })} className="px-2 py-1 rounded border cursor-pointer">تعديل</button>
                      <button onClick={async () => { await apiFetch(`/api/accounting/accounts/${a.id}`, { method: 'PUT', body: JSON.stringify({ is_active: !a.is_active }) }); loadData(); }} className="px-2 py-1 rounded border cursor-pointer">{a.is_active ? 'تعطيل' : 'تفعيل'}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* بيانات الموظفين والرواتب */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="font-black text-sm text-[#142840]">بيانات الموظفين والرواتب</div>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-2 items-end">
              <div><label className="block font-bold mb-1">اسم الموظف *</label><input value={empForm.full_name} onChange={(e) => setEmpForm({ ...empForm, full_name: e.target.value })} placeholder="الاسم الكامل..." className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">رقم الهاتف</label><input value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} placeholder="8 أرقام..." className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">الراتب الأساسي (د.ك)</label><input type="number" step="0.001" value={empForm.base_salary} onChange={(e) => setEmpForm({ ...empForm, base_salary: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">تاريخ بدء العمل</label><input type="date" value={empForm.hire_date} onChange={(e) => setEmpForm({ ...empForm, hire_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              <div>
                <label className="block font-bold mb-1">الحالة</label>
                <select value={empForm.employment_status} onChange={(e) => setEmpForm({ ...empForm, employment_status: e.target.value })} className="w-full px-3 py-2 rounded-xl border">
                  <option value="active">نشط</option>
                  <option value="stopped">متوقف</option>
                </select>
              </div>
              <button
                onClick={async () => {
                  try {
                    const r = empForm.id
                      ? await apiFetch(`/api/accounting/employees/${empForm.id}`, { method: 'PUT', body: JSON.stringify(empForm) })
                      : await apiFetch('/api/accounting/employees', { method: 'POST', body: JSON.stringify(empForm) });
                    notify('ok', r.message);
                    setEmpForm({ id: 0, full_name: '', phone: '', base_salary: '', hire_date: new Date().toISOString().slice(0, 10), employment_status: 'active' });
                    loadData();
                  } catch (e: any) { notify('err', e.message); }
                }}
                className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
              >
                {empForm.id ? 'تحديث الموظف' : '+ إضافة موظف'}
              </button>
            </div>
            <table className="w-full text-right border-collapse">
              <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2">الموظف</th><th className="p-2">الهاتف</th><th className="p-2">الراتب الأساسي</th><th className="p-2">بدء العمل</th><th className="p-2">الحالة</th><th className="p-2">إجراء</th></tr></thead>
              <tbody>
                {(data.employees || []).map((e: any) => (
                  <tr key={e.id} className="border-b">
                    <td className="p-2 font-bold">{e.full_name}</td>
                    <td className="p-2 font-mono">{e.phone || '—'}</td>
                    <td className="p-2 font-bold">{fmtKwd(e.base_salary)}</td>
                    <td className="p-2">{e.hire_date || '—'}</td>
                    <td className="p-2">{e.employment_status === 'active' ? 'نشط' : 'متوقف'}</td>
                    <td className="p-2 flex gap-1">
                      <button onClick={() => setEmpForm({ id: e.id, full_name: e.full_name, phone: e.phone || '', base_salary: String(e.base_salary || 0), hire_date: e.hire_date || '', employment_status: e.employment_status || 'active' })} className="px-2 py-1 rounded border cursor-pointer">تعديل</button>
                      <button onClick={async () => { await apiFetch(`/api/accounting/employees/${e.id}`, { method: 'PUT', body: JSON.stringify({ employment_status: e.employment_status === 'active' ? 'stopped' : 'active' }) }); loadData(); }} className="px-2 py-1 rounded border cursor-pointer">{e.employment_status === 'active' ? 'إيقاف' : 'تفعيل'}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* تصنيفات المصروفات والإيرادات وطرق الدفع */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { title: 'تصنيفات المصروفات', kind: 'expense', items: expenseCategories, val: newExpCat, setVal: setNewExpCat },
              { title: 'تصنيفات الإيرادات', kind: 'revenue', items: revenueCategories, val: newRevCat, setVal: setNewRevCat },
              { title: 'طرق الدفع والقبض', kind: 'payment_method', items: (data.categories || []).filter((c: any) => c.kind === 'payment_method'), val: newPayMethod, setVal: setNewPayMethod },
            ].map((grp) => (
              <div key={grp.kind} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="font-black text-sm text-[#142840]">{grp.title}</div>
                <div className="flex gap-1.5">
                  <input value={grp.val} onChange={(e) => grp.setVal(e.target.value)} placeholder="إضافة جديدة..." className="flex-1 px-2.5 py-1.5 rounded-xl border" />
                  <button
                    onClick={async () => {
                      if (!grp.val.trim()) return;
                      try {
                        await apiFetch('/api/accounting/categories', { method: 'POST', body: JSON.stringify({ kind: grp.kind, name: grp.val.trim(), sort_order: grp.items.length + 1 }) });
                        grp.setVal('');
                        loadData();
                      } catch (e: any) { notify('err', e.message); }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"
                  >
                    إضافة
                  </button>
                </div>
                <div className="space-y-1.5 max-h-72 overflow-y-auto">
                  {grp.items.map((c: any) => {
                    const active = c.is_active !== 0 && c.is_active !== false;
                    return (
                      <div key={c.id} className="flex items-center justify-between gap-2 p-2 rounded-xl border bg-slate-50">
                        <span className={`font-bold ${!active ? 'line-through text-slate-400' : ''}`}>{c.name} <span className="text-[10px] text-slate-400">#{c.sort_order}</span></span>
                        <div className="flex gap-1">
                          <button onClick={() => setEditingCat({ id: c.id, name: c.name, sort_order: String(c.sort_order || 0) })} className="px-2 py-0.5 rounded bg-white border text-[11px] cursor-pointer">تعديل</button>
                          <button onClick={async () => { await apiFetch(`/api/accounting/categories/${c.id}`, { method: 'PUT', body: JSON.stringify({ is_active: !active }) }); loadData(); }} className="px-2 py-0.5 rounded bg-white border text-[11px] cursor-pointer">{active ? 'تعطيل' : 'تفعيل'}</button>
                          <button onClick={async () => { const r = await apiFetch(`/api/accounting/categories/${c.id}`, { method: 'DELETE' }); notify('ok', r.message); loadData(); }} className="px-2 py-0.5 rounded bg-white border text-red-600 text-[11px] cursor-pointer">حذف</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: التقارير */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-[#142840] mb-1">اختر التقرير</label>
                <select value={reportKey} onChange={(e) => setReportKey(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold bg-[#142840] text-[#F3D78D]">
                  {REPORT_TYPES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-bold text-[#142840] mb-1">الفترة الزمنية</label>
                <select value={periodPreset} onChange={(e) => setPeriodPreset(e.target.value)} className="w-full px-3 py-2 rounded-xl border">
                  <option value="today">اليوم</option>
                  <option value="this_month">الشهر الحالي</option>
                  <option value="prev_month">الشهر السابق</option>
                  <option value="this_year">السنة الحالية</option>
                  <option value="specific_month">شهر معين</option>
                  <option value="custom">من تاريخ إلى تاريخ</option>
                </select>
              </div>
              {periodPreset === 'specific_month' && (
                <div>
                  <label className="block font-bold text-[#142840] mb-1">اختر الشهر</label>
                  <input type="month" value={specificMonth} onChange={(e) => setSpecificMonth(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
                </div>
              )}
              {periodPreset === 'custom' && (
                <>
                  <div><label className="block font-bold mb-1">من تاريخ</label><input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="w-full px-3 py-2 rounded-xl border" /></div>
                  <div><label className="block font-bold mb-1">إلى تاريخ</label><input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="w-full px-3 py-2 rounded-xl border" /></div>
                </>
              )}
            </div>

            {/* Filters */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-2 pt-2 border-t">
              <select value={repFilters.revenue_cat} onChange={(e) => setRepFilters({ ...repFilters, revenue_cat: e.target.value })} className="px-2.5 py-1.5 rounded-xl border">
                <option value="">كل أنواع الإيرادات</option>
                {activeRevCatNames.map((c: string) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={repFilters.expense_cat} onChange={(e) => setRepFilters({ ...repFilters, expense_cat: e.target.value })} className="px-2.5 py-1.5 rounded-xl border">
                <option value="">كل أنواع المصروفات</option>
                {activeExpCatNames.map((c: string) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={repFilters.bank_id} onChange={(e) => setRepFilters({ ...repFilters, bank_id: e.target.value, cash_only: false })} className="px-2.5 py-1.5 rounded-xl border">
                <option value="">كل الحسابات البنكية</option>
                {bankAccounts.map((b: any) => <option key={b.id} value={b.id}>{b.bank_name || b.name}</option>)}
              </select>
              <select value={repFilters.payment_method} onChange={(e) => setRepFilters({ ...repFilters, payment_method: e.target.value })} className="px-2.5 py-1.5 rounded-xl border">
                <option value="">كل طرق الدفع</option>
                {paymentMethods.map((m: string) => <option key={m} value={m}>{m}</option>)}
              </select>
              <select value={repFilters.payroll_status} onChange={(e) => setRepFilters({ ...repFilters, payroll_status: e.target.value })} className="px-2.5 py-1.5 rounded-xl border">
                <option value="">حالة صرف الرواتب</option>
                <option value="paid">مصروف</option>
                <option value="pending">غير مصروف</option>
              </select>
              <input value={repFilters.search} onChange={(e) => setRepFilters({ ...repFilters, search: e.target.value })} placeholder="بحث في التقرير..." className="px-2.5 py-1.5 rounded-xl border" />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="font-black text-[#142840]">{reportData.title} — <span className="text-slate-500 font-bold">{periodInfo.label}</span></div>
              <div className="flex gap-2">
                <button
                  onClick={() => printReportDoc(reportData.title, periodInfo.label, reportData.headers, reportData.rows, reportData.summary)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"
                >
                  <Printer className="w-4 h-4" /> طباعة مباشرة
                </button>
                <button
                  onClick={() => printReportDoc(reportData.title, periodInfo.label, reportData.headers, reportData.rows, reportData.summary)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer"
                >
                  <Download className="w-4 h-4" /> حفظ PDF
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#142840] text-[#F3D78D]">
                  {reportData.headers.map((h: string) => <th key={h} className="p-2.5">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {reportData.rows.length === 0 ? (
                  <tr><td colSpan={reportData.headers.length} className="p-6 text-center text-slate-400 font-bold">لا توجد بيانات مطابقة للفلاتر المختارة</td></tr>
                ) : reportData.rows.map((row: string[], idx: number) => {
                  const isLastTotal = reportKey === 'monthly_pnl' && idx === reportData.rows.length - 1;
                  return (
                    <tr key={idx} className={`border-b ${isLastTotal ? 'bg-slate-100 font-black' : 'hover:bg-slate-50'}`}>
                      {row.map((cell: string, cIdx: number) => {
                        let cls = 'p-2.5';
                        if ((reportKey === 'monthly_pnl' || reportKey === 'pnl') && cIdx === row.length - 1) {
                          const numVal = Number(String(cell).replace(/[^0-9.-]/g, ''));
                          if (!Number.isNaN(numVal)) cls += numVal >= 0 ? ' text-emerald-700 font-black' : ' text-red-700 font-black';
                        }
                        return <td key={cIdx} className={cls}>{cell}</td>;
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {reportData.summary && (
              <div className="p-3 bg-[#FFFDF7] border-t border-[#D4AD58]/40 font-black text-[#142840]">
                {reportData.summary}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: View Voucher */}
      {viewVoucher && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setViewVoucher(null)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-black text-base text-[#142840]">{viewVoucher.voucher_type === 'receipt' ? 'سند قبض' : 'سند صرف'} — {viewVoucher.voucher_code}</div>
            <div className="space-y-1.5 text-xs border-y py-3">
              <div><b>التاريخ:</b> {viewVoucher.voucher_date}</div>
              <div><b>الطرف:</b> {viewVoucher.party_name}</div>
              <div><b>التصنيف:</b> {viewVoucher.category_name || viewVoucher.reason}</div>
              <div><b>المبلغ:</b> {fmtKwd(viewVoucher.amount)} ({viewVoucher.amount_words})</div>
              <div><b>الطريقة:</b> {viewVoucher.payment_method} — {viewVoucher.account_name}</div>
              {viewVoucher.reference_number && <div><b>رقم المرجع:</b> {viewVoucher.reference_number}</div>}
              <div><b>الملاحظات:</b> {viewVoucher.notes || '—'}</div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setViewVoucher(null)} className="px-4 py-1.5 rounded-xl border font-bold cursor-pointer">إغلاق</button>
              <button onClick={() => printVoucherDoc(viewVoucher)} className="px-4 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-bold cursor-pointer">طباعة / PDF</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Voucher */}
      {editVoucher && (() => {
        const editMeta = getPaymentMethodMeta(editVoucher.payment_method);
        const isRec = editVoucher.voucher_type === 'receipt';
        const catOpts = isRec ? activeRevCatNames : activeExpCatNames;
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setEditVoucher(null)}>
            <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
              <div className="font-black text-base text-[#142840]">تعديل السند ({editVoucher.voucher_code})</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <div><label className="block font-bold mb-1">التاريخ</label><input type="date" value={editVoucher.voucher_date} onChange={(e) => setEditVoucher({ ...editVoucher, voucher_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div><label className="block font-bold mb-1">الاسم</label><input value={editVoucher.party_name} onChange={(e) => setEditVoucher({ ...editVoucher, party_name: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div>
                  <label className="block font-bold mb-1">التصنيف</label>
                  <select value={editVoucher.category_name} onChange={(e) => setEditVoucher({ ...editVoucher, category_name: e.target.value })} className="w-full px-3 py-2 rounded-xl border">
                    {catOpts.map((c: string) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div><label className="block font-bold mb-1">المبلغ (د.ك)</label><input type="number" step="0.001" value={editVoucher.amount} onChange={(e) => setEditVoucher({ ...editVoucher, amount: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div>
                  <label className="block font-bold mb-1">الطريقة</label>
                  <select value={editVoucher.payment_method} onChange={(e) => handleMethodChange(e.target.value, setEditVoucher)} className="w-full px-3 py-2 rounded-xl border">
                    {paymentMethods.map((m: string) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                {editMeta.target === 'bank' && (
                  <>
                    <div>
                      <label className="block font-bold mb-1">الحساب البنكي</label>
                      <select value={editVoucher.account_id} onChange={(e) => setEditVoucher({ ...editVoucher, account_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border">
                        {activeBankAccounts.map((a: any) => <option key={a.id} value={a.id}>{a.bank_name ? `${a.bank_name} — ` : ''}{a.name}</option>)}
                      </select>
                    </div>
                    <div><label className="block font-bold mb-1">{editMeta.refLabel}</label><input value={editVoucher.reference_number || ''} onChange={(e) => setEditVoucher({ ...editVoucher, reference_number: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
                  </>
                )}
                <div className="md:col-span-2"><label className="block font-bold mb-1">الملاحظات</label><input value={editVoucher.notes || ''} onChange={(e) => setEditVoucher({ ...editVoucher, notes: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button onClick={() => setEditVoucher(null)} className="px-4 py-2 rounded-xl border font-bold cursor-pointer">إلغاء</button>
                <button
                  onClick={async () => {
                    try {
                      const r = await apiFetch(`/api/accounting/vouchers/${editVoucher.id}`, { method: 'PUT', body: JSON.stringify(editVoucher) });
                      notify('ok', r.message);
                      setEditVoucher(null);
                      loadData();
                    } catch (e: any) { notify('err', e.message); }
                  }}
                  className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
                >
                  حفظ التعديل
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: Edit Payroll Row */}
      {editPayrollRow && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setEditPayrollRow(null)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-black text-base text-[#142840]">تعديل راتب: {editPayrollRow.employee_name}</div>
            <div className="grid grid-cols-1 gap-2.5">
              <div><label className="block font-bold mb-1">الراتب الأساسي (د.ك)</label><input type="number" step="0.001" value={editPayrollRow.base_salary} onChange={(e) => setEditPayrollRow({ ...editPayrollRow, base_salary: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">الإضافات / المكافآت (د.ك)</label><input type="number" step="0.001" value={editPayrollRow.bonuses} onChange={(e) => setEditPayrollRow({ ...editPayrollRow, bonuses: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">الخصومات (د.ك)</label><input type="number" step="0.001" value={editPayrollRow.deductions} onChange={(e) => setEditPayrollRow({ ...editPayrollRow, deductions: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              <div><label className="block font-bold mb-1">الملاحظات</label><input value={editPayrollRow.notes} onChange={(e) => setEditPayrollRow({ ...editPayrollRow, notes: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
              <div className="p-2.5 rounded-xl bg-slate-50 font-black text-[#142840]">
                الصافي المحسوب: {fmtKwd(Math.max(0, (Number(editPayrollRow.base_salary) || 0) + (Number(editPayrollRow.bonuses) || 0) - (Number(editPayrollRow.deductions) || 0)))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditPayrollRow(null)} className="px-4 py-2 rounded-xl border font-bold cursor-pointer">إلغاء</button>
              <button
                onClick={async () => {
                  try {
                    const r = await apiFetch(`/api/accounting/payroll/${editPayrollRow.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({
                        base_salary: Number(editPayrollRow.base_salary) || 0,
                        bonuses: Number(editPayrollRow.bonuses) || 0,
                        deductions: Number(editPayrollRow.deductions) || 0,
                        notes: editPayrollRow.notes,
                      }),
                    });
                    notify('ok', r.message);
                    setEditPayrollRow(null);
                    loadData();
                  } catch (e: any) { notify('err', e.message); }
                }}
                className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Pay Salary (Single / Selected / All) */}
      {payModal && (() => {
        const payMeta = getPaymentMethodMeta(payModal.payment_method);
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setPayModal(null)}>
            <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
              <div className="font-black text-base text-[#142840]">
                {payModal.mode === 'single' ? `صرف راتب: ${payModal.row?.employee_name} (${fmtKwd(payModal.row?.net_due)})` : payModal.mode === 'selected' ? `صرف رواتب (${selectedPayrollIds.length} موظف)` : `صرف جميع رواتب شهر ${payrollMonth}`}
              </div>
              <div className="space-y-2.5">
                <div><label className="block font-bold mb-1">تاريخ الصرف</label><input type="date" value={payModal.paid_date} onChange={(e) => setPayModal({ ...payModal, paid_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
                <div>
                  <label className="block font-bold mb-1">طريقة الصرف</label>
                  <select value={payModal.payment_method} onChange={(e) => handleMethodChange(e.target.value, setPayModal)} className="w-full px-3 py-2 rounded-xl border font-bold">
                    {paymentMethods.map((m: string) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                {payMeta.target === 'bank' && (
                  <>
                    <div>
                      <label className="block font-bold mb-1">الحساب البنكي *</label>
                      <select value={payModal.account_id} onChange={(e) => setPayModal({ ...payModal, account_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border">
                        {activeBankAccounts.length > 1 && <option value="">اختر الحساب البنكي...</option>}
                        {activeBankAccounts.map((a: any) => <option key={a.id} value={a.id}>{a.bank_name ? `${a.bank_name} — ` : ''}{a.name}</option>)}
                      </select>
                    </div>
                    <div><label className="block font-bold mb-1">{payMeta.refLabel}</label><input value={payModal.reference_number} onChange={(e) => setPayModal({ ...payModal, reference_number: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
                  </>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button onClick={() => setPayModal(null)} className="px-4 py-2 rounded-xl border font-bold cursor-pointer">إلغاء</button>
                <button
                  onClick={async () => {
                    try {
                      const r = payModal.mode === 'single'
                        ? await apiFetch(`/api/accounting/payroll/${payModal.row.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ pay_now: true, payment_method: payModal.payment_method, account_id: payModal.account_id, reference_number: payModal.reference_number, paid_date: payModal.paid_date }),
                          })
                        : await apiFetch('/api/accounting/payroll/bulk-pay', {
                            method: 'POST',
                            body: JSON.stringify({
                              ids: payModal.mode === 'selected' ? selectedPayrollIds : [],
                              pay_all: payModal.mode === 'all',
                              month_key: payrollMonth,
                              payment_method: payModal.payment_method,
                              account_id: payModal.account_id,
                              reference_number: payModal.reference_number,
                              paid_date: payModal.paid_date,
                            }),
                          });
                      notify('ok', r.message);
                      setPayModal(null);
                      setSelectedPayrollIds([]);
                      loadData();
                    } catch (e: any) { notify('err', e.message); }
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-700 text-white font-black cursor-pointer"
                >
                  تأكيد الصرف
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: Edit Category / Payment Method */}
      {editingCat && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setEditingCat(null)}>
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-black text-base text-[#142840]">تعديل الاسم والترتيب</div>
            <div><label className="block font-bold mb-1">الاسم</label><input value={editingCat.name} onChange={(e) => setEditingCat({ ...editingCat, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
            <div><label className="block font-bold mb-1">الترتيب</label><input type="number" value={editingCat.sort_order} onChange={(e) => setEditingCat({ ...editingCat, sort_order: e.target.value })} className="w-full px-3 py-2 rounded-xl border" /></div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditingCat(null)} className="px-4 py-1.5 rounded-xl border font-bold cursor-pointer">إلغاء</button>
              <button
                onClick={async () => {
                  await apiFetch(`/api/accounting/categories/${editingCat.id}`, { method: 'PUT', body: JSON.stringify({ name: editingCat.name, sort_order: Number(editingCat.sort_order) || 0 }) });
                  setEditingCat(null);
                  loadData();
                }}
                className="px-4 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
