import React, { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  Wallet, TrendingUp, TrendingDown, Handshake, Receipt, FileOutput,
  Landmark, Users, Lock, BarChart3, Plus, Printer, FileSpreadsheet,
  CheckCircle2, AlertTriangle, ArrowLeftRight, DollarSign, Trash2, Edit, Settings
} from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  calculateDealCommission,
  numberToArabicWords,
  DEFAULT_RECEIPT_REASONS,
  DEFAULT_EXPENSE_CATEGORIES,
} from '../../shared/accountingHelpers';
import { ReportPrintModal } from './ReportPrintModal';

type TabKey =
  | 'summary' | 'revenues' | 'expenses' | 'deals' | 'receipt_vouchers'
  | 'payment_vouchers' | 'receivables' | 'accounts' | 'payroll' | 'closing' | 'reports';

const TABS: { key: TabKey; label: string; perm: string }[] = [
  { key: 'summary', label: 'الملخص المالي', perm: 'acc_view' },
  { key: 'revenues', label: 'الإيرادات', perm: 'acc_revenues' },
  { key: 'expenses', label: 'المصروفات', perm: 'acc_expenses' },
  { key: 'deals', label: 'الصفقات والعمولات', perm: 'acc_deals' },
  { key: 'receipt_vouchers', label: 'سندات القبض', perm: 'acc_vouchers' },
  { key: 'payment_vouchers', label: 'سندات الصرف', perm: 'acc_vouchers' },
  { key: 'receivables', label: 'المستحقات المالية', perm: 'acc_receivables' },
  { key: 'accounts', label: 'الصندوق والحسابات البنكية', perm: 'acc_accounts' },
  { key: 'payroll', label: 'الموظفون والرواتب', perm: 'acc_payroll' },
  { key: 'closing', label: 'الإقفال الشهري', perm: 'acc_closing' },
  { key: 'reports', label: 'التقارير المالية', perm: 'acc_view' },
];

const fmtKwd = (n: any) => `${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} د.ك`;

export const AccountingView: React.FC<{
  user: any;
  companySettings?: Record<string, string>;
  initialDealProperty?: any | null;
  onClearInitialDeal?: () => void;
}> = ({ user, companySettings = {}, initialDealProperty = null, onClearInitialDeal }) => {
  const [tab, setTab] = useState<TabKey>(initialDealProperty ? 'deals' : 'summary');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Period filter
  const [periodMode, setPeriodMode] = useState<'all' | 'today' | 'month' | 'year' | 'custom'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Forms
  const [revForm, setRevForm] = useState({ category_name: 'عمولات بيع العقارات', amount: '', status: 'received', received_amount: '', rev_date: new Date().toISOString().slice(0, 10), payer_name: '', payment_method: 'تحويل بنكي', account_id: '', notes: '' });
  const [expForm, setExpForm] = useState({ category_name: 'إيجار المكتب', amount: '', status: 'paid', exp_date: new Date().toISOString().slice(0, 10), beneficiary_name: '', payment_method: 'نقدي', account_id: '', is_recurring: false, recurring_day: 1, confirm_paid_now: false, attachment_url: '', notes: '' });
  const [newCatName, setNewCatName] = useState('');

  // Deal form
  const [dealMode, setDealMode] = useState<'registered' | 'external'>(initialDealProperty ? 'registered' : 'registered');
  const [dealForm, setDealForm] = useState<any>({
    property_id: initialDealProperty?.id || '',
    property_code: initialDealProperty?.property_code || '',
    property_type: initialDealProperty?.property_type || 'villa',
    operation_type: initialDealProperty?.operation_type || 'sale',
    area: initialDealProperty?.area || '',
    property_summary: initialDealProperty ? `${initialDealProperty.governorate || ''} / ${initialDealProperty.area || ''}` : '',
    deal_date: new Date().toISOString().slice(0, 10),
    deal_value: initialDealProperty?.asking_price || '',
    commission_mode: 'percent',
    commission_rate: 1,
    fixed_commission: '',
    villa_share_mode: 'percent',
    villa_share_value: 100,
    parties: [] as any[],
    received_amount: '',
    account_id: '',
    update_property_status: true,
    notes: '',
  });

  // Voucher form
  const [vForm, setVForm] = useState({ voucher_date: new Date().toISOString().slice(0, 10), party_name: '', amount: '', reason: '', category_name: '', payment_method: 'نقدي', account_id: '', receivable_id: '', notes: '' });
  const [showReasonMgr, setShowReasonMgr] = useState(false);
  const [newReasonText, setNewReasonText] = useState('');
  const [editVoucher, setEditVoucher] = useState<any | null>(null);

  // Account & transfer forms
  const [accForm, setAccForm] = useState({ name: '', account_type: 'cash', bank_name: '', account_number: '', opening_balance: '0', notes: '' });
  const [trForm, setTrForm] = useState({ from_account_id: '', to_account_id: '', amount: '', transfer_date: new Date().toISOString().slice(0, 10), notes: '' });

  // Payroll & Employees
  const [empForm, setEmpForm] = useState({ staff_id: '', full_name: '', job_title: 'موظف', hire_date: new Date().toISOString().slice(0, 10), base_salary: '', allowances: '0', payment_method: 'تحويل بنكي', salary_eligibility: 'eligible', notes: '' });
  const [payrollMonth, setPayrollMonth] = useState(new Date().toISOString().slice(0, 7));
  const [payrollAccount, setPayrollAccount] = useState('');
  const [selectedPayrollIds, setSelectedPayrollIds] = useState<number[]>([]);
  const [payrollModal, setPayrollModal] = useState<any | null>(null);
  const [reportKind, setReportKind] = useState<string>('pnl');

  // Closing & Reports
  const [closingMonth, setClosingMonth] = useState(new Date().toISOString().slice(0, 7));
  const [closingNotes, setClosingNotes] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [showPrint, setShowPrint] = useState(false);

  const isAdmin = user?.role === 'admin' || user?.is_primary_admin || user?.job_role === 'super_admin';
  const pMap = user?.effective_permissions || {};
  const can = (k: string) => isAdmin || Boolean(pMap[k]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 5000);
  };

  const loadData = async (f = dateFrom, t = dateTo) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (f) qs.set('from', f);
      if (t) qs.set('to', t);
      const res = await apiFetch(`/api/accounting/bootstrap?${qs.toString()}`);
      setData(res);
      const defAcc = res.accounts?.[0]?.id ? String(res.accounts[0].id) : '';
      const defBankAcc = res.accounts?.find((a: any) => a.account_type === 'bank')?.id ? String(res.accounts.find((a: any) => a.account_type === 'bank').id) : defAcc;
      const defCashAcc = res.accounts?.find((a: any) => a.account_type === 'cash')?.id ? String(res.accounts.find((a: any) => a.account_type === 'cash').id) : defAcc;
      if (defAcc) {
        setRevForm((p) => ({ ...p, account_id: p.account_id || defAcc }));
        setExpForm((p) => ({ ...p, account_id: p.account_id || defAcc }));
        setDealForm((p: any) => ({ ...p, account_id: p.account_id || defAcc }));
        setVForm((p) => ({ ...p, account_id: p.account_id || (p.payment_method === 'بنكي' ? defBankAcc : defCashAcc) }));
        setPayrollAccount((p) => p || defBankAcc);
      }
    } catch (e: any) {
      notify('err', e.message || 'تعذر تحميل البيانات المالية');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const applyPeriod = (mode: typeof periodMode) => {
    setPeriodMode(mode);
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (mode === 'today') { setDateFrom(today); setDateTo(today); loadData(today, today); }
    else if (mode === 'month') { const f = `${today.slice(0, 7)}-01`; setDateFrom(f); setDateTo(today); loadData(f, today); }
    else if (mode === 'year') { const f = `${today.slice(0, 4)}-01-01`; setDateFrom(f); setDateTo(today); loadData(f, today); }
    else if (mode === 'all') { setDateFrom(''); setDateTo(''); loadData('', ''); }
  };

  const dealCalc = useMemo(() => calculateDealCommission({
    dealValue: dealForm.deal_value,
    commissionMode: dealForm.commission_mode,
    commissionRate: dealForm.commission_rate,
    fixedCommission: dealForm.fixed_commission,
    villaShareMode: dealForm.villa_share_mode,
    villaShareValue: dealForm.villa_share_value,
    parties: dealForm.parties,
  }), [dealForm]);

  const printVoucher = (v: any) => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    const isRec = v.voucher_type === 'receipt';
    win.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><title>${v.voucher_code}</title>
      <style>body{font-family:'Cairo',Tahoma,sans-serif;padding:24px;color:#142840}.box{border:2px solid #142840;border-radius:12px;padding:20px}.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #D4AD58;padding-bottom:10px;margin-bottom:16px}.row{margin:8px 0;font-size:14px}.sig{display:flex;justify-content:space-between;margin-top:40px;padding-top:12px;border-top:1px dashed #ccc}</style>
      </head><body><div class="box">
      <div class="hdr"><div><img src="${companySettings.company_logo || '/villa-logo.png'}" style="height:44px"/><div style="font-weight:900;font-size:18px">${companySettings.company_name || 'فيلا لأعمال السمسرة'}</div></div>
      <div style="text-align:left"><div style="font-weight:900;font-size:18px">${isRec ? 'سند قبض' : 'سند صرف'}</div><div>رقم: ${v.voucher_code}</div><div>التاريخ: ${v.voucher_date}</div></div></div>
      <div class="row"><strong>${isRec ? 'استلمنا من السيد / السادة:' : 'يصرف إلى السيد / السادة:'}</strong> ${v.party_name}</div>
      <div class="row"><strong>المبلغ:</strong> ${fmtKwd(v.amount)} (${v.amount_words || numberToArabicWords(v.amount)})</div>
      <div class="row"><strong>وذلك عن:</strong> ${v.reason || '—'}</div>
      <div class="row"><strong>طريقة الدفع:</strong> ${v.payment_method}</div>
      <div class="row"><strong>ملاحظات:</strong> ${v.notes || '—'}</div>
      <div class="sig"><div>مصدر السند: ${v.issuer_name || ''}</div><div>التوقيع: ________________</div></div>
      </div><script>window.onload=()=>window.print();</script></body></html>`);
    win.document.close();
  };

  const handleExportExcel = async () => {
    if (!data) return;
    const wb = new ExcelJS.Workbook();
    const s1 = wb.addWorksheet('الملخص المالي', { views: [{ rightToLeft: true }] });
    s1.addRow(['البند', 'المبلغ (د.ك)']);
    s1.addRow(['إجمالي الإيرادات', data.summary.total_revenues]);
    s1.addRow(['إجمالي المصروفات', data.summary.total_expenses]);
    s1.addRow(['صافي الأرباح والخسائر', data.summary.net_profit]);
    s1.addRow(['إجمالي الأرصدة المالية', data.summary.total_balances]);
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `villa-accounting-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
  };

  if (loading || !data) {
    return <div className="p-8 text-center text-sm font-bold text-[#142840]">جاري تحميل النظام المحاسبي...</div>;
  }

  const s = data.summary || {};
  const expCats = (data.categories || []).filter((c: any) => c.kind === 'expense');
  const revCats = (data.categories || []).filter((c: any) => c.kind === 'revenue');
  const dueRecurring = (data.expenses || []).filter((e: any) => e.is_recurring && e.status !== 'paid');
  const openReceivables = (data.receivables || []).filter((r: any) => r.status !== 'settled');

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* Header */}
      <div className="bg-gradient-to-l from-[#142840] to-[#1D3557] text-white rounded-2xl p-5 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#F3D78D] flex items-center gap-2"><Wallet className="w-5 h-5" /> النظام المالي والحسابات</h1>
          <p className="text-slate-300 mt-1">الإيرادات، المصروفات، الصفقات وتوزيع العمولات، سندات القبض والصرف، الصناديق والبنوك، والرواتب</p>
        </div>
        {can('acc_print_export') && (
          <div className="flex gap-2">
            <button onClick={() => setShowPrint(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 text-[#F3D78D] font-bold cursor-pointer"><Printer className="w-4 h-4" /> طباعة A4</button>
            <button onClick={handleExportExcel} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer"><FileSpreadsheet className="w-4 h-4" /> تصدير Excel</button>
          </div>
        )}
      </div>

      {msg && (
        <div className={`p-3 rounded-xl border font-bold flex items-center gap-2 ${msg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {msg.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {TABS.filter((t) => can(t.perm) || can('acc_view')).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 py-2 rounded-xl font-black border cursor-pointer ${tab === t.key ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-white text-[#142840] border-slate-200'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Financial Summary */}
      {tab === 'summary' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
            <span className="font-black text-[#142840]">الفترة المالية:</span>
            {([['all', 'الكل'], ['today', 'اليوم'], ['month', 'هذا الشهر'], ['year', 'هذه السنة'], ['custom', 'فترة مخصصة']] as const).map(([k, lbl]) => (
              <button key={k} onClick={() => applyPeriod(k)} className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${periodMode === k ? 'bg-[#142840] text-[#F3D78D]' : 'bg-slate-50'}`}>{lbl}</button>
            ))}
            {periodMode === 'custom' && (
              <>
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="px-2 py-1 border rounded-lg" />
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="px-2 py-1 border rounded-lg" />
                <button onClick={() => loadData(dateFrom, dateTo)} className="px-3 py-1 rounded-lg bg-[#D4AD58] text-[#142840] font-black cursor-pointer">تطبيق</button>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { lbl: 'إجمالي الإيرادات', val: fmtKwd(s.total_revenues), target: 'revenues' as TabKey, cls: 'text-emerald-700' },
              { lbl: 'إجمالي المصروفات', val: fmtKwd(s.total_expenses), target: 'expenses' as TabKey, cls: 'text-red-700' },
              { lbl: 'صافي الأرباح والخسائر', val: fmtKwd(s.net_profit), target: 'reports' as TabKey, cls: s.net_profit >= 0 ? 'text-[#142840]' : 'text-red-700' },
              { lbl: 'العمولات المستحقة للمكتب', val: fmtKwd(s.villa_commissions_due), target: 'receivables' as TabKey, cls: 'text-amber-700' },
              { lbl: 'مستحقات المكاتب والوسطاء', val: fmtKwd(s.partners_due), target: 'receivables' as TabKey, cls: 'text-amber-800' },
              { lbl: 'الرواتب المستحقة', val: fmtKwd(s.salaries_due), target: 'payroll' as TabKey, cls: 'text-[#142840]' },
              { lbl: 'رصيد الصندوق', val: fmtKwd(s.cash_balance), target: 'accounts' as TabKey, cls: 'text-[#142840]' },
              { lbl: 'رصيد الحسابات البنكية', val: fmtKwd(s.bank_balance), target: 'accounts' as TabKey, cls: 'text-[#142840]' },
              { lbl: 'إجمالي الأرصدة المالية', val: fmtKwd(s.total_balances), target: 'accounts' as TabKey, cls: 'text-emerald-800' },
            ].map((c) => (
              <button key={c.lbl} onClick={() => setTab(c.target)} className="bg-white rounded-2xl border border-slate-200 hover:border-[#D4AD58] p-4 text-right transition cursor-pointer">
                <div className={`text-xl font-black ${c.cls}`}>{c.val}</div>
                <div className="font-bold text-slate-600 mt-1">{c.lbl}</div>
              </button>
            ))}
          </div>

          {(dueRecurring.length > 0 || openReceivables.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border border-amber-200 p-4 space-y-2">
                <div className="font-black text-amber-900">تنبيه: مصروفات متكررة بانتظار تأكيد الدفع ({dueRecurring.length})</div>
                {dueRecurring.slice(0, 4).map((e: any) => (
                  <div key={e.id} className="flex justify-between items-center p-2 bg-amber-50 rounded-xl">
                    <span>{e.category_name} — {fmtKwd(e.amount)}</span>
                    <button onClick={() => setTab('expenses')} className="px-2.5 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer">تأكيد</button>
                  </div>
                ))}
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <div className="font-black text-[#142840]">مستحقات مالية مفتوحة ({openReceivables.length})</div>
                {openReceivables.slice(0, 4).map((r: any) => (
                  <div key={r.id} className="flex justify-between items-center p-2 bg-slate-50 rounded-xl">
                    <span>{r.party_name} ({r.direction === 'receivable' ? 'للمكتب' : 'على المكتب'})</span>
                    <span className="font-black">{fmtKwd(r.remaining_amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Revenues */}
      {tab === 'revenues' && (
        <div className="space-y-4">
          {can('acc_revenues') && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="font-black text-[#142840]">تسجيل إيراد جديد</div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                <select value={revForm.category_name} onChange={(e) => setRevForm({ ...revForm, category_name: e.target.value })} className="px-3 py-2 rounded-xl border">
                  {revCats.filter((c: any) => c.is_active).map((c: any) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
                <input type="number" value={revForm.amount} onChange={(e) => setRevForm({ ...revForm, amount: e.target.value })} placeholder="المبلغ (د.ك)" className="px-3 py-2 rounded-xl border" />
                <select value={revForm.status} onChange={(e) => setRevForm({ ...revForm, status: e.target.value })} className="px-3 py-2 rounded-xl border">
                  <option value="received">مستلم بالكامل</option>
                  <option value="partial">مستلم جزئياً</option>
                  <option value="due">مستحق (غير مستلم)</option>
                </select>
                {revForm.status === 'partial' && <input type="number" value={revForm.received_amount} onChange={(e) => setRevForm({ ...revForm, received_amount: e.target.value })} placeholder="المبلغ المستلم..." className="px-3 py-2 rounded-xl border" />}
                <input value={revForm.payer_name} onChange={(e) => setRevForm({ ...revForm, payer_name: e.target.value })} placeholder="اسم الدافع..." className="px-3 py-2 rounded-xl border" />
                <input type="date" value={revForm.rev_date} onChange={(e) => setRevForm({ ...revForm, rev_date: e.target.value })} className="px-3 py-2 rounded-xl border" />
                <select value={revForm.account_id} onChange={(e) => setRevForm({ ...revForm, account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                  {data.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button onClick={async () => { try { const r = await apiFetch('/api/accounting/revenues', { method: 'POST', body: JSON.stringify(revForm) }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ الإيراد</button>
              </div>
              <div className="flex gap-2 pt-2 border-t">
                <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="إضافة تصنيف إيراد جديد..." className="px-3 py-1.5 rounded-xl border" />
                <button onClick={async () => { if (!newCatName.trim()) return; await apiFetch('/api/accounting/categories', { method: 'POST', body: JSON.stringify({ kind: 'revenue', name: newCatName }) }); setNewCatName(''); loadData(); }} className="px-3 py-1.5 rounded-xl border font-bold cursor-pointer">إضافة تصنيف</button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2.5">الرقم</th><th className="p-2.5">التصنيف</th><th className="p-2.5">الدافع</th><th className="p-2.5">المبلغ</th><th className="p-2.5">المستلم</th><th className="p-2.5">المتبقي</th><th className="p-2.5">التاريخ</th></tr></thead>
              <tbody>
                {(data.revenues || []).map((r: any) => (
                  <tr key={r.id} className="border-b">
                    <td className="p-2.5 font-mono font-bold">{r.rev_code}</td>
                    <td className="p-2.5">{r.category_name}</td>
                    <td className="p-2.5">{r.payer_name || '—'}</td>
                    <td className="p-2.5 font-bold">{fmtKwd(r.amount)}</td>
                    <td className="p-2.5 text-emerald-700 font-bold">{fmtKwd(r.received_amount)}</td>
                    <td className="p-2.5 text-amber-700 font-bold">{fmtKwd(r.remaining_amount)}</td>
                    <td className="p-2.5">{r.rev_date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Expenses */}
      {tab === 'expenses' && (
        <div className="space-y-4">
          {can('acc_expenses') && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="font-black text-[#142840]">تسجيل مصروف</div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                <select value={expForm.category_name} onChange={(e) => setExpForm({ ...expForm, category_name: e.target.value })} className="px-3 py-2 rounded-xl border">
                  {expCats.filter((c: any) => c.is_active).map((c: any) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
                <input type="number" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} placeholder="المبلغ (د.ك)" className="px-3 py-2 rounded-xl border" />
                <input value={expForm.beneficiary_name} onChange={(e) => setExpForm({ ...expForm, beneficiary_name: e.target.value })} placeholder="اسم المستفيد..." className="px-3 py-2 rounded-xl border" />
                <input type="date" value={expForm.exp_date} onChange={(e) => setExpForm({ ...expForm, exp_date: e.target.value })} className="px-3 py-2 rounded-xl border" />
                <select value={expForm.payment_method} onChange={(e) => setExpForm({ ...expForm, payment_method: e.target.value })} className="px-3 py-2 rounded-xl border">
                  <option value="نقدي">نقدي</option>
                  <option value="تحويل بنكي">تحويل بنكي</option>
                  <option value="كي نت">كي نت</option>
                  <option value="شيك">شيك</option>
                </select>
                <select value={expForm.account_id} onChange={(e) => setExpForm({ ...expForm, account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                  {data.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={expForm.is_recurring} onChange={(e) => setExpForm({ ...expForm, is_recurring: e.target.checked })} /> مصروف متكرر شهرياً</label>
                <button onClick={async () => { try { const r = await apiFetch('/api/accounting/expenses', { method: 'POST', body: JSON.stringify(expForm) }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">حفظ المصروف</button>
              </div>
              <div className="flex gap-2 pt-2 border-t">
                <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="إضافة تصنيف مصروف جديد..." className="px-3 py-1.5 rounded-xl border" />
                <button onClick={async () => { if (!newCatName.trim()) return; await apiFetch('/api/accounting/categories', { method: 'POST', body: JSON.stringify({ kind: 'expense', name: newCatName }) }); setNewCatName(''); loadData(); }} className="px-3 py-1.5 rounded-xl border font-bold cursor-pointer">إضافة تصنيف</button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2.5">الرقم</th><th className="p-2.5">التصنيف</th><th className="p-2.5">المستفيد</th><th className="p-2.5">المبلغ</th><th className="p-2.5">الحالة</th><th className="p-2.5">التاريخ</th><th className="p-2.5">إجراء</th></tr></thead>
              <tbody>
                {(data.expenses || []).map((e: any) => (
                  <tr key={e.id} className="border-b">
                    <td className="p-2.5 font-mono font-bold">{e.exp_code}</td>
                    <td className="p-2.5">{e.category_name} {e.is_recurring ? <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px]">متكرر</span> : null}</td>
                    <td className="p-2.5">{e.beneficiary_name || '—'}</td>
                    <td className="p-2.5 font-bold">{fmtKwd(e.amount)}</td>
                    <td className="p-2.5">{e.status === 'paid' ? 'مدفوع' : 'مستحق للدفع'}</td>
                    <td className="p-2.5">{e.exp_date}</td>
                    <td className="p-2.5 flex gap-1">
                      {e.status !== 'paid' && !e.is_cancelled && can('acc_expenses') && (
                        <button onClick={async () => { await apiFetch(`/api/accounting/expenses/${e.id}/confirm-payment`, { method: 'POST', body: JSON.stringify({ account_id: expForm.account_id }) }); loadData(); }} className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer">تأكيد الدفع</button>
                      )}
                      {!e.is_cancelled && can('acc_cancel') && (
                        <button onClick={async () => { const reason = window.prompt('سبب الإلغاء المحاسبي:'); if (!reason) return; await apiFetch('/api/accounting/cancel', { method: 'POST', body: JSON.stringify({ entity_type: 'expense', id: e.id, reason }) }); loadData(); }} className="px-2 py-1 rounded-lg border border-red-200 text-red-700 font-bold cursor-pointer">إلغاء</button>
                      )}
                      {e.is_cancelled ? <span className="text-red-600 font-bold">ملغى</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Deals & Commission Distribution */}
      {tab === 'deals' && (
        <div className="space-y-4">
          {can('acc_deals') && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="font-black text-[#142840]">تسجيل صفقة عقارية وتوزيع العمولات</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setDealMode('registered')} className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${dealMode === 'registered' ? 'bg-[#142840] text-[#F3D78D]' : ''}`}>عقار مسجل</button>
                  <button type="button" onClick={() => { setDealMode('external'); setDealForm({ ...dealForm, property_id: '', property_code: '', is_external_deal: true }); }} className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${dealMode === 'external' ? 'bg-[#142840] text-[#F3D78D]' : ''}`}>صفقة خارجية</button>
                  {onClearInitialDeal && initialDealProperty && <button onClick={onClearInitialDeal} className="text-red-600 font-bold">إلغاء ربط العقار</button>}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                {dealMode === 'registered' ? (
                  <select
                    value={dealForm.property_id}
                    onChange={(e) => {
                      const p = (data.refs?.properties || []).find((x: any) => String(x.id) === e.target.value);
                      if (p) setDealForm({ ...dealForm, property_id: p.id, property_code: p.property_code, property_type: p.property_type, operation_type: p.operation_type, area: p.area, deal_value: p.asking_price || dealForm.deal_value, is_external_deal: false });
                    }}
                    className="px-3 py-2 rounded-xl border md:col-span-2"
                  >
                    <option value="">اختر العقار المسجل...</option>
                    {(data.refs?.properties || []).map((p: any) => (
                      <option key={p.id} value={p.id}>{p.property_code} — {p.governorate}/{p.area} ({fmtKwd(p.asking_price)})</option>
                    ))}
                  </select>
                ) : (
                  <input value={dealForm.area} onChange={(e) => setDealForm({ ...dealForm, area: e.target.value, is_external_deal: true })} placeholder="المنطقة / تفاصيل العقار الخارجي..." className="px-3 py-2 rounded-xl border md:col-span-2" />
                )}

                <input type="number" value={dealForm.deal_value} onChange={(e) => setDealForm({ ...dealForm, deal_value: e.target.value })} placeholder="قيمة الصفقة (د.ك)" className="px-3 py-2 rounded-xl border" />
                <input type="date" value={dealForm.deal_date} onChange={(e) => setDealForm({ ...dealForm, deal_date: e.target.value })} className="px-3 py-2 rounded-xl border" />

                <select value={dealForm.commission_mode} onChange={(e) => setDealForm({ ...dealForm, commission_mode: e.target.value })} className="px-3 py-2 rounded-xl border">
                  <option value="percent">نسبة عمولة (%)</option>
                  <option value="fixed">مبلغ عمولة مقطوع (د.ك)</option>
                </select>
                {dealForm.commission_mode === 'percent' ? (
                  <input type="number" step="0.1" value={dealForm.commission_rate} onChange={(e) => setDealForm({ ...dealForm, commission_rate: e.target.value })} placeholder="نسبة العمولة % (الافتراضي 1%)" className="px-3 py-2 rounded-xl border" />
                ) : (
                  <input type="number" value={dealForm.fixed_commission} onChange={(e) => setDealForm({ ...dealForm, fixed_commission: e.target.value })} placeholder="مبلغ العمولة المقطوع" className="px-3 py-2 rounded-xl border" />
                )}

                <select value={dealForm.villa_share_mode} onChange={(e) => setDealForm({ ...dealForm, villa_share_mode: e.target.value })} className="px-3 py-2 rounded-xl border">
                  <option value="percent">حصة فيلا (%)</option>
                  <option value="fixed">حصة فيلا (مبلغ د.ك)</option>
                </select>
                <input type="number" value={dealForm.villa_share_value} onChange={(e) => setDealForm({ ...dealForm, villa_share_value: e.target.value })} placeholder="حصة شركة فيلا" className="px-3 py-2 rounded-xl border" />
              </div>

              {/* Participating Parties */}
              <div className="p-3 rounded-xl bg-slate-50 border space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-black text-[#142840]">الأطراف المشاركة (مكاتب / وسطاء)</span>
                  <button type="button" onClick={() => setDealForm({ ...dealForm, parties: [...dealForm.parties, { party_type: 'office', party_id: '', party_name: '', share_mode: 'percent', share_value: 0 }] })} className="px-3 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer">+ إضافة طرف</button>
                </div>
                {dealForm.parties.map((pt: any, idx: number) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-5 gap-2 items-center">
                    <select value={pt.party_type} onChange={(e) => { const n = [...dealForm.parties]; n[idx].party_type = e.target.value; setDealForm({ ...dealForm, parties: n }); }} className="px-2 py-1.5 rounded-lg border bg-white">
                      <option value="office">مكتب متعاون</option>
                      <option value="broker">وسيط خارجي</option>
                    </select>
                    <input value={pt.party_name} onChange={(e) => { const n = [...dealForm.parties]; n[idx].party_name = e.target.value; setDealForm({ ...dealForm, parties: n }); }} placeholder="اسم المكتب / الوسيط..." className="px-2 py-1.5 rounded-lg border bg-white" />
                    <select value={pt.share_mode} onChange={(e) => { const n = [...dealForm.parties]; n[idx].share_mode = e.target.value; setDealForm({ ...dealForm, parties: n }); }} className="px-2 py-1.5 rounded-lg border bg-white">
                      <option value="percent">نسبة %</option>
                      <option value="fixed">مبلغ مقطوع</option>
                    </select>
                    <input type="number" value={pt.share_value} onChange={(e) => { const n = [...dealForm.parties]; n[idx].share_value = Number(e.target.value); setDealForm({ ...dealForm, parties: n }); }} placeholder="الحصة" className="px-2 py-1.5 rounded-lg border bg-white" />
                    <button type="button" onClick={() => setDealForm({ ...dealForm, parties: dealForm.parties.filter((_: any, i: number) => i !== idx) })} className="text-red-600 font-bold cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-4 pt-2 font-black">
                  <span>إجمالي العمولة: {fmtKwd(dealCalc.total_commission)}</span>
                  <span className="text-emerald-700">حصة شركة فيلا (الإيراد): {fmtKwd(dealCalc.villa_share_amount)}</span>
                  <span className={dealCalc.is_balanced ? 'text-emerald-700' : 'text-red-700'}>المتبقي للتوزيع: {fmtKwd(dealCalc.unallocated_amount)}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 items-center">
                <input type="number" value={dealForm.received_amount} onChange={(e) => setDealForm({ ...dealForm, received_amount: e.target.value })} placeholder="المبلغ المستلم حالياً لحساب فيلا..." className="px-3 py-2 rounded-xl border" />
                <select value={dealForm.account_id} onChange={(e) => setDealForm({ ...dealForm, account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                  {data.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button disabled={!dealCalc.is_balanced} onClick={async () => { try { const r = await apiFetch('/api/accounting/deals', { method: 'POST', body: JSON.stringify({ ...dealForm, is_external_deal: dealMode === 'external' }) }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-5 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer disabled:opacity-50">اعتماد الصفقة وتوزيع العمولات</button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2.5">رقم الصفقة</th><th className="p-2.5">العقار / المنطقة</th><th className="p-2.5">قيمة الصفقة</th><th className="p-2.5">إجمالي العمولة</th><th className="p-2.5">حصة فيلا</th><th className="p-2.5">التاريخ</th></tr></thead>
              <tbody>
                {(data.deals || []).map((d: any) => (
                  <tr key={d.id} className="border-b">
                    <td className="p-2.5 font-mono font-bold">{d.deal_code}</td>
                    <td className="p-2.5">{d.property_code || 'صفقة خارجية'} — {d.area}</td>
                    <td className="p-2.5">{fmtKwd(d.deal_value)}</td>
                    <td className="p-2.5 font-bold">{fmtKwd(d.total_commission)}</td>
                    <td className="p-2.5 text-emerald-700 font-black">{fmtKwd(d.villa_share_amount)}</td>
                    <td className="p-2.5">{d.deal_date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5 & 6: Receipt & Payment Vouchers */}
      {(tab === 'receipt_vouchers' || tab === 'payment_vouchers') && (() => {
        const isReceipt = tab === 'receipt_vouchers';
        const reasonKind = isReceipt ? 'receipt_reason' : 'expense';
        const reasonCats = (data.categories || []).filter((c: any) => c.kind === reasonKind);
        const activeReasonNames = reasonCats.filter((c: any) => c.is_active !== 0 && c.is_active !== false).map((c: any) => c.name);
        const fallbackReasons = isReceipt ? DEFAULT_RECEIPT_REASONS : DEFAULT_EXPENSE_CATEGORIES;
        const reasonOptions = activeReasonNames.length ? activeReasonNames : fallbackReasons;
        const filteredAccounts = (data.accounts || []).filter((a: any) =>
          vForm.payment_method === 'بنكي' ? a.account_type === 'bank' : a.account_type === 'cash'
        );
        const accountChoices = filteredAccounts.length ? filteredAccounts : (data.accounts || []);

        return (
        <div className="space-y-4">
          {can('acc_vouchers') && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-[#142840]">{isReceipt ? 'إصدار سند قبض' : 'إصدار سند صرف'}</span>
                <button type="button" onClick={() => setShowReasonMgr(!showReasonMgr)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-slate-200 text-xs font-bold hover:border-[#D4AD58] cursor-pointer">
                  <Settings className="w-3.5 h-3.5" /> إدارة أسباب {isReceipt ? 'القبض' : 'الصرف'}
                </button>
              </div>

              {showReasonMgr && (
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
                  <div className="flex gap-2">
                    <input value={newReasonText} onChange={(e) => setNewReasonText(e.target.value)} placeholder={`إضافة سبب ${isReceipt ? 'قبض' : 'صرف'} جديد...`} className="px-3 py-1.5 rounded-xl border flex-1 bg-white" />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!newReasonText.trim()) return;
                        try {
                          await apiFetch('/api/accounting/categories', { method: 'POST', body: JSON.stringify({ kind: reasonKind, name: newReasonText.trim() }) });
                          setNewReasonText('');
                          notify('ok', 'تمت إضافة السبب بنجاح');
                          loadData();
                        } catch (e: any) { notify('err', e.message); }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"
                    >
                      إضافة
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {reasonCats.map((c: any) => {
                      const active = c.is_active !== 0 && c.is_active !== false;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/accounting/categories/${c.id}`, { method: 'PUT', body: JSON.stringify({ is_active: !active }) });
                              loadData();
                            } catch (e: any) { notify('err', e.message); }
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${active ? 'bg-white border-emerald-300 text-emerald-800' : 'bg-slate-200 text-slate-500 line-through'}`}
                          title="اضغط للتفعيل أو التعطيل"
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                <input value={vForm.party_name} onChange={(e) => setVForm({ ...vForm, party_name: e.target.value })} placeholder={isReceipt ? 'اسم الدافع / الجهة...' : 'اسم المستفيد / الجهة...'} className="px-3 py-2 rounded-xl border" />
                <input type="number" step="0.001" min="0" value={vForm.amount} onChange={(e) => setVForm({ ...vForm, amount: e.target.value })} placeholder="المبلغ (د.ك)" className="px-3 py-2 rounded-xl border" />
                <select value={vForm.reason} onChange={(e) => setVForm({ ...vForm, reason: e.target.value, category_name: e.target.value })} className="px-3 py-2 rounded-xl border">
                  <option value="">{isReceipt ? 'اختر سبب القبض *' : 'اختر سبب الصرف *'}</option>
                  {reasonOptions.map((r: string) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input type="date" value={vForm.voucher_date} onChange={(e) => setVForm({ ...vForm, voucher_date: e.target.value })} className="px-3 py-2 rounded-xl border" />
                <select
                  value={vForm.payment_method}
                  onChange={(e) => {
                    const pm = e.target.value;
                    const firstMatch = (data.accounts || []).find((a: any) => pm === 'بنكي' ? a.account_type === 'bank' : a.account_type === 'cash');
                    setVForm({ ...vForm, payment_method: pm, account_id: firstMatch ? String(firstMatch.id) : vForm.account_id });
                  }}
                  className="px-3 py-2 rounded-xl border font-bold"
                >
                  <option value="نقدي">طريقة الدفع: نقدي (صندوق)</option>
                  <option value="بنكي">طريقة الدفع: بنكي (حساب بنكي)</option>
                </select>
                <select value={vForm.account_id} onChange={(e) => setVForm({ ...vForm, account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                  {accountChoices.map((a: any) => <option key={a.id} value={a.id}>{a.name} ({fmtKwd(a.current_balance)})</option>)}
                </select>
                <select
                  value={vForm.receivable_id}
                  onChange={(e) => {
                    const recId = e.target.value;
                    const rec = openReceivables.find((x: any) => String(x.id) === recId);
                    setVForm({
                      ...vForm,
                      receivable_id: recId,
                      ...(rec ? { party_name: vForm.party_name || rec.party_name, amount: vForm.amount || String(rec.remaining_amount), reason: vForm.reason || 'تسوية مستحقات مالية' } : {}),
                    });
                  }}
                  className="px-3 py-2 rounded-xl border"
                >
                  <option value="">ربط بمستحق مالي (اختياري)</option>
                  {openReceivables.map((r: any) => <option key={r.id} value={r.id}>{r.rec_code} — {r.party_name} ({fmtKwd(r.remaining_amount)})</option>)}
                </select>
                <button
                  onClick={async () => {
                    try {
                      const r = await apiFetch('/api/accounting/vouchers', {
                        method: 'POST',
                        body: JSON.stringify({ ...vForm, voucher_type: isReceipt ? 'receipt' : 'payment' }),
                      });
                      notify('ok', r.message);
                      setVForm((p) => ({ ...p, party_name: '', amount: '', reason: '', category_name: '', receivable_id: '', notes: '' }));
                      loadData();
                    } catch (e: any) { notify('err', e.message); }
                  }}
                  className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
                >
                  اعتماد السند
                </button>
              </div>
              {vForm.amount && <div className="text-slate-600 font-bold">التفقيط: {numberToArabicWords(vForm.amount)}</div>}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2.5">رقم السند</th><th className="p-2.5">الطرف</th><th className="p-2.5">المبلغ</th><th className="p-2.5">السبب</th><th className="p-2.5">الطريقة</th><th className="p-2.5">التاريخ</th><th className="p-2.5">إجراءات</th></tr></thead>
              <tbody>
                {(data.vouchers || []).filter((v: any) => v.voucher_type === (isReceipt ? 'receipt' : 'payment')).map((v: any) => (
                  <tr key={v.id} className={`border-b ${v.is_cancelled ? 'opacity-50 bg-red-50/40' : ''}`}>
                    <td className="p-2.5 font-mono font-bold">{v.voucher_code}</td>
                    <td className="p-2.5">{v.party_name}</td>
                    <td className="p-2.5 font-black">{fmtKwd(v.amount)}</td>
                    <td className="p-2.5">{v.reason || '—'}</td>
                    <td className="p-2.5">{v.payment_method || 'نقدي'}</td>
                    <td className="p-2.5">{v.voucher_date}</td>
                    <td className="p-2.5 flex flex-wrap gap-1">
                      <button onClick={() => printVoucher(v)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"><Printer className="w-3.5 h-3.5" /> طباعة / PDF</button>
                      {can('acc_edit') && !v.is_cancelled && (
                        <button
                          onClick={() => setEditVoucher({ ...v, amount: String(v.amount), account_id: String(v.account_id || ''), receivable_id: v.receivable_id ? String(v.receivable_id) : '', edit_reason: '' })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 font-bold cursor-pointer hover:border-[#D4AD58]"
                        >
                          <Edit className="w-3.5 h-3.5" /> تعديل
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        );
      })()}

      {/* Tab 7: Receivables */}
      {tab === 'receivables' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex justify-between items-center">
            <span className="font-black text-[#142840]">كشف المستحقات المالية والذمم</span>
            <input value={partyFilter} onChange={(e) => setPartyFilter(e.target.value)} placeholder="كشف حساب حسب الطرف المالي..." className="px-3 py-1.5 rounded-xl border" />
          </div>
          <table className="w-full text-right border-collapse">
            <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2.5">الرمز</th><th className="p-2.5">الاتجاه</th><th className="p-2.5">الطرف</th><th className="p-2.5">الإجمالي</th><th className="p-2.5">المدفوع</th><th className="p-2.5">المتبقي</th><th className="p-2.5">تسوية</th></tr></thead>
            <tbody>
              {(data.receivables || []).filter((r: any) => !partyFilter || String(r.party_name).includes(partyFilter)).map((r: any) => (
                <tr key={r.id} className="border-b">
                  <td className="p-2.5 font-mono font-bold">{r.rec_code}</td>
                  <td className="p-2.5">{r.direction === 'receivable' ? 'لشركة فيلا' : 'التزام على فيلا'}</td>
                  <td className="p-2.5 font-bold">{r.party_name}</td>
                  <td className="p-2.5">{fmtKwd(r.total_amount)}</td>
                  <td className="p-2.5 text-emerald-700">{fmtKwd(r.paid_amount)}</td>
                  <td className="p-2.5 text-red-700 font-black">{fmtKwd(r.remaining_amount)}</td>
                  <td className="p-2.5">
                    {r.status !== 'settled' && (
                      <button onClick={() => { setVForm({ ...vForm, party_name: r.party_name, amount: String(r.remaining_amount), receivable_id: String(r.id), reason: r.notes || r.rec_code }); setTab(r.direction === 'receivable' ? 'receipt_vouchers' : 'payment_vouchers'); }} className="px-2.5 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer">
                        إصدار سند
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 8: Cash & Bank Accounts */}
      {tab === 'accounts' && (
        <div className="space-y-4">
          {can('acc_accounts') && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border p-4 space-y-2">
                <div className="font-black text-[#142840]">إضافة صندوق نقدي أو حساب بنكي</div>
                <input value={accForm.name} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} placeholder="اسم الصندوق / الحساب..." className="w-full px-3 py-2 rounded-xl border" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={accForm.account_type} onChange={(e) => setAccForm({ ...accForm, account_type: e.target.value })} className="px-3 py-2 rounded-xl border">
                    <option value="cash">صندوق نقدي</option>
                    <option value="bank">حساب بنكي</option>
                  </select>
                  <input type="number" value={accForm.opening_balance} onChange={(e) => setAccForm({ ...accForm, opening_balance: e.target.value })} placeholder="الرصيد الافتتاحي" className="px-3 py-2 rounded-xl border" />
                </div>
                <button onClick={async () => { const r = await apiFetch('/api/accounting/accounts', { method: 'POST', body: JSON.stringify(accForm) }); setAccForm({ name: '', account_type: 'cash', bank_name: '', account_number: '', opening_balance: '0', notes: '' }); notify('ok', r.message); loadData(); }} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">إضافة الحساب</button>
              </div>

              <div className="bg-white rounded-2xl border p-4 space-y-2">
                <div className="font-black text-[#142840]">تحويل داخلي بين الحسابات (لا يؤثر على الأرباح)</div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={trForm.from_account_id} onChange={(e) => setTrForm({ ...trForm, from_account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                    <option value="">من حساب...</option>
                    {data.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <select value={trForm.to_account_id} onChange={(e) => setTrForm({ ...trForm, to_account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                    <option value="">إلى حساب...</option>
                    {data.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
                <input type="number" value={trForm.amount} onChange={(e) => setTrForm({ ...trForm, amount: e.target.value })} placeholder="المبلغ (د.ك)" className="w-full px-3 py-2 rounded-xl border" />
                <button onClick={async () => { try { const r = await apiFetch('/api/accounting/transfers', { method: 'POST', body: JSON.stringify(trForm) }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">تنفيذ التحويل</button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {data.accounts.map((a: any) => (
              <div key={a.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <div className="font-black text-[#142840]">{a.name} ({a.account_type === 'cash' ? 'صندوق' : 'بنك'})</div>
                <div className="text-lg font-black text-emerald-700">{fmtKwd(a.current_balance)}</div>
                <div className="text-slate-500">افتتاحي: {fmtKwd(a.opening_balance)} | فعلي مطابق: {a.actual_balance !== null && a.actual_balance !== undefined ? fmtKwd(a.actual_balance) : '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 9: Employees & Monthly Payroll */}
      {tab === 'payroll' && (() => {
        const PAYROLL_STATUS_MAP: Record<string, { label: string; cls: string }> = {
          pending: { label: 'جاهز للدفع', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
          paid: { label: 'مدفوع', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
          unpaid: { label: 'غير مدفوع', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
          partial: { label: 'مدفوع جزئياً', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
          held: { label: 'معلق', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
          stopped: { label: 'غير مستحق', cls: 'bg-red-50 text-red-700 border-red-200' },
        };
        const monthRuns = (data.payroll_runs || []).filter((p: any) => p.month_key === payrollMonth);
        const readyRunsCount = monthRuns.filter((p: any) => (p.status === 'pending' || p.status === 'partial') && Number(p.remaining_amount) > 0).length;

        return (
        <div className="space-y-4">
          {can('acc_payroll') && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="font-black text-[#142840]">إضافة موظف يدوياً إلى سجل الرواتب (مستقل عن المصادر العقارية)</div>
              <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
                <input value={empForm.full_name} onChange={(e) => setEmpForm({ ...empForm, full_name: e.target.value })} placeholder="اسم الموظف *" className="px-3 py-2 rounded-xl border" />
                <input value={empForm.job_title} onChange={(e) => setEmpForm({ ...empForm, job_title: e.target.value })} placeholder="المسمى الوظيفي..." className="px-3 py-2 rounded-xl border" />
                <input type="number" step="0.001" min="0" value={empForm.base_salary} onChange={(e) => setEmpForm({ ...empForm, base_salary: e.target.value })} placeholder="الراتب الأساسي (د.ك)" className="px-3 py-2 rounded-xl border" />
                <select value={empForm.salary_eligibility} onChange={(e) => setEmpForm({ ...empForm, salary_eligibility: e.target.value })} className="px-2.5 py-2 rounded-xl border">
                  <option value="eligible">مستحق للراتب</option>
                  <option value="suspended_payout">معلق الصرف</option>
                  <option value="stopped_period">غير مستحق (موقوف)</option>
                </select>
                <input value={empForm.notes} onChange={(e) => setEmpForm({ ...empForm, notes: e.target.value })} placeholder="ملاحظات..." className="px-3 py-2 rounded-xl border" />
                <button
                  onClick={async () => {
                    try {
                      const r = await apiFetch('/api/accounting/employees', { method: 'POST', body: JSON.stringify(empForm) });
                      notify('ok', r.message);
                      setEmpForm({ staff_id: '', full_name: '', job_title: 'موظف', hire_date: new Date().toISOString().slice(0, 10), base_salary: '', allowances: '0', payment_method: 'تحويل بنكي', salary_eligibility: 'eligible', notes: '' });
                      loadData();
                    } catch (e: any) { notify('err', e.message); }
                  }}
                  className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
                >
                  إضافة موظف
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t">
                <span className="font-black">كشف الرواتب الشهري:</span>
                <input type="month" value={payrollMonth} onChange={(e) => setPayrollMonth(e.target.value)} className="px-3 py-1.5 rounded-xl border" />
                <select value={payrollAccount} onChange={(e) => setPayrollAccount(e.target.value)} className="px-3 py-1.5 rounded-xl border">
                  {data.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name} ({a.account_type === 'bank' ? 'بنكي' : 'نقدي'})</option>)}
                </select>
                <button onClick={async () => { try { const r = await apiFetch('/api/accounting/payroll/generate', { method: 'POST', body: JSON.stringify({ month_key: payrollMonth }) }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-4 py-1.5 rounded-xl bg-[#D4AD58] text-[#142840] font-black cursor-pointer">إنشاء كشف الشهر بضغطة واحدة</button>
                {readyRunsCount > 0 && (
                  <button
                    onClick={async () => {
                      if (!window.confirm(`صرف رواتب جميع الموظفين الجاهزين (${readyRunsCount} موظف) لشهر ${payrollMonth}؟`)) return;
                      try {
                        const r = await apiFetch('/api/accounting/payroll/bulk-pay', { method: 'POST', body: JSON.stringify({ pay_all_ready: true, month_key: payrollMonth, account_id: payrollAccount }) });
                        setSelectedPayrollIds([]);
                        notify('ok', r.message);
                        loadData();
                      } catch (e: any) { notify('err', e.message); }
                    }}
                    className="px-4 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
                  >
                    صرف جميع الجاهزين ({readyRunsCount})
                  </button>
                )}
                {selectedPayrollIds.length > 0 && (
                  <button onClick={async () => { try { const r = await apiFetch('/api/accounting/payroll/bulk-pay', { method: 'POST', body: JSON.stringify({ ids: selectedPayrollIds, account_id: payrollAccount }) }); setSelectedPayrollIds([]); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-4 py-1.5 rounded-xl bg-emerald-700 text-white font-black cursor-pointer">دفع المحدد ({selectedPayrollIds.length}) دفعة واحدة</button>
                )}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2.5 w-8"></th><th className="p-2.5">الشهر</th><th className="p-2.5">الموظف</th><th className="p-2.5">الأساسي</th><th className="p-2.5">إضافي / خصم</th><th className="p-2.5">الصافي المستحق</th><th className="p-2.5">المدفوع</th><th className="p-2.5">المتبقي</th><th className="p-2.5">الحالة</th><th className="p-2.5">إجراء</th></tr></thead>
              <tbody>
                {monthRuns.map((p: any) => {
                  const st = PAYROLL_STATUS_MAP[p.status] || { label: p.status, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
                  const defBank = (data.accounts || []).find((a: any) => a.account_type === 'bank')?.id || data.accounts?.[0]?.id || '';
                  const defCash = (data.accounts || []).find((a: any) => a.account_type === 'cash')?.id || data.accounts?.[0]?.id || '';
                  return (
                  <tr key={p.id} className="border-b">
                    <td className="p-2.5"><input type="checkbox" disabled={p.status === 'paid' || p.status === 'stopped' || p.status === 'held'} checked={selectedPayrollIds.includes(p.id)} onChange={(e) => setSelectedPayrollIds(e.target.checked ? [...selectedPayrollIds, p.id] : selectedPayrollIds.filter((x) => x !== p.id))} /></td>
                    <td className="p-2.5">{p.month_key}</td>
                    <td className="p-2.5 font-bold">{p.employee_name}</td>
                    <td className="p-2.5">{fmtKwd(p.base_salary)}</td>
                    <td className="p-2.5 text-xs">+{fmtKwd(p.bonuses)} / -{fmtKwd(p.deductions)}</td>
                    <td className="p-2.5 font-black">{fmtKwd(p.net_due)}</td>
                    <td className="p-2.5 text-emerald-700">{fmtKwd(p.paid_amount)}</td>
                    <td className="p-2.5 text-red-700 font-bold">{fmtKwd(p.remaining_amount)}</td>
                    <td className="p-2.5"><span className={`px-2 py-0.5 rounded-full border text-xs font-bold ${st.cls}`}>{st.label}</span></td>
                    <td className="p-2.5 flex flex-wrap gap-1">
                      {can('acc_payroll') && (
                        <button
                          onClick={() => setPayrollModal({
                            ...p,
                            bonuses: String(p.bonuses || 0),
                            deductions: String(p.deductions || 0),
                            pay_mode: 'bank',
                            bank_amount: String(p.remaining_amount || 0),
                            cash_amount: '0',
                            bank_account_id: String(defBank),
                            cash_account_id: String(defCash),
                            notes: p.notes || '',
                          })}
                          className="px-2.5 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer"
                        >
                          صرف / تعديل
                        </button>
                      )}
                      {p.remaining_amount > 0 && can('acc_payroll') && (
                        <>
                          <button onClick={async () => { try { const r = await apiFetch(`/api/accounting/payroll/${p.id}`, { method: 'PUT', body: JSON.stringify({ pay_amount: p.remaining_amount, account_id: payrollAccount }) }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer">دفع كامل</button>
                          <button onClick={async () => { try { await apiFetch(`/api/accounting/payroll/${p.id}`, { method: 'PUT', body: JSON.stringify({ status: 'held' }) }); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-2 py-1 rounded-lg border font-bold cursor-pointer">تعليق</button>
                          <button onClick={async () => { try { await apiFetch(`/api/accounting/payroll/${p.id}`, { method: 'PUT', body: JSON.stringify({ status: 'stopped' }) }); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-2 py-1 rounded-lg border text-red-700 font-bold cursor-pointer">إيقاف</button>
                        </>
                      )}
                      {(p.status === 'stopped' || p.status === 'held') && can('acc_payroll') && (
                        <button onClick={async () => { try { await apiFetch(`/api/accounting/payroll/${p.id}`, { method: 'PUT', body: JSON.stringify({ status: 'pending' }) }); loadData(); } catch (e: any) { notify('err', e.message); } }} className="px-2 py-1 rounded-lg bg-sky-700 text-white font-bold cursor-pointer">إعادة تنشيط</button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        );
      })()}

      {/* Tab 10: Monthly Closing */}
      {tab === 'closing' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
          {can('acc_closing') && (
            <div className="flex flex-wrap gap-2 items-center">
              <input type="month" value={closingMonth} onChange={(e) => setClosingMonth(e.target.value)} className="px-3 py-2 rounded-xl border" />
              <input value={closingNotes} onChange={(e) => setClosingNotes(e.target.value)} placeholder="ملاحظات الإقفال..." className="px-3 py-2 rounded-xl border flex-1" />
              <button onClick={async () => { try { const r = await apiFetch('/api/accounting/closings', { method: 'POST', body: JSON.stringify({ month_key: closingMonth, notes: closingNotes }) }); notify('ok', r.message); loadData(); } catch (e: any) { notify('err', e.message); } }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"><Lock className="w-4 h-4" /> إقفال الشهر المالي</button>
            </div>
          )}
          <table className="w-full text-right border-collapse">
            <thead><tr className="bg-[#142840] text-[#F3D78D]"><th className="p-2.5">الشهر</th><th className="p-2.5">الإيرادات</th><th className="p-2.5">المصروفات</th><th className="p-2.5">صافي الربح</th><th className="p-2.5">الأرصدة</th><th className="p-2.5">الحالة</th><th className="p-2.5">إجراء</th></tr></thead>
            <tbody>
              {(data.closings || []).map((c: any) => (
                <tr key={c.id} className="border-b">
                  <td className="p-2.5 font-black">{c.month_key}</td>
                  <td className="p-2.5 text-emerald-700">{fmtKwd(c.total_revenues)}</td>
                  <td className="p-2.5 text-red-700">{fmtKwd(c.total_expenses)}</td>
                  <td className="p-2.5 font-black">{fmtKwd(c.net_profit)}</td>
                  <td className="p-2.5">{fmtKwd(c.total_balances)}</td>
                  <td className="p-2.5 font-bold">{c.is_closed === false || c.is_closed === 0 ? 'مفتوح للتعديل' : 'مقفل'}</td>
                  <td className="p-2.5">
                    {(c.is_closed === true || c.is_closed === 1 || c.is_closed === undefined) && can('acc_closing') && (
                      <button onClick={async () => { const r = await apiFetch(`/api/accounting/closings/${c.month_key}/reopen`, { method: 'POST' }); notify('ok', r.message); loadData(); }} className="px-2.5 py-1 rounded-lg border border-amber-300 text-amber-900 font-bold cursor-pointer">إعادة فتح</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 11: Financial Reports (All 12 Reports) */}
      {tab === 'reports' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-black text-base text-[#142840]">التقارير المالية (12 تقريراً)</div>
            <select value={reportKind} onChange={(e) => setReportKind(e.target.value)} className="px-3 py-2 rounded-xl border font-bold">
              {[
                ['pnl', 'تقرير الأرباح والخسائر'],
                ['revenues', 'تقرير الإيرادات'],
                ['expenses', 'تقرير المصروفات'],
                ['deals', 'تقرير الصفقات والعمولات'],
                ['villa_receivables', 'تقرير مستحقات المكتب'],
                ['partner_payables', 'تقرير مستحقات المكاتب والوسطاء'],
                ['payroll', 'تقرير الرواتب'],
                ['cash_ledger', 'تقرير حركة الصندوق'],
                ['bank_ledger', 'تقرير حركة الحسابات البنكية'],
                ['vouchers', 'تقرير سندات القبض والصرف'],
                ['monthly_closing', 'تقرير الإقفال الشهري'],
                ['annual', 'التقرير المالي السنوي'],
              ].map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200"><div className="font-bold">إجمالي الإيرادات</div><div className="text-xl font-black text-emerald-800">{fmtKwd(s.total_revenues)}</div></div>
            <div className="p-4 rounded-xl bg-red-50 border border-red-200"><div className="font-bold">إجمالي المصروفات</div><div className="text-xl font-black text-red-800">{fmtKwd(s.total_expenses)}</div></div>
            <div className="p-4 rounded-xl bg-[#142840] text-[#F3D78D]"><div className="font-bold">صافي الربح / الخسارة</div><div className="text-xl font-black">{fmtKwd(s.net_profit)}</div></div>
          </div>
        </div>
      )}

      <ReportPrintModal
        open={showPrint}
        onClose={() => setShowPrint(false)}
        title="التقرير المالي — قسم الحسابات"
        columns={[
          { key: 'item', label: 'البند المالي', type: 'text' },
          { key: 'amount', label: 'المبلغ (د.ك)', type: 'number' },
        ]}
        rows={[
          { item: 'إجمالي الإيرادات', amount: s.total_revenues || 0 },
          { item: 'إجمالي المصروفات', amount: s.total_expenses || 0 },
          { item: 'صافي الأرباح والخسائر', amount: s.net_profit || 0 },
          { item: 'العمولات المستحقة للمكتب', amount: s.villa_commissions_due || 0 },
          { item: 'مستحقات المكاتب والوسطاء', amount: s.partners_due || 0 },
          { item: 'الرواتب المستحقة', amount: s.salaries_due || 0 },
          { item: 'إجمالي الأرصدة المالية', amount: s.total_balances || 0 },
        ]}
        filterSummary={`الفترة: ${dateFrom || 'البداية'} إلى ${dateTo || 'الآن'}`}
        companySettings={companySettings}
      />

      {/* Modal: Edit Voucher */}
      {editVoucher && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setEditVoucher(null)}>
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-black text-[#142840] text-base">تعديل السند ({editVoucher.voucher_code})</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <input value={editVoucher.party_name} onChange={(e) => setEditVoucher({ ...editVoucher, party_name: e.target.value })} placeholder="الطرف..." className="px-3 py-2 rounded-xl border" />
              <input type="number" step="0.001" min="0" value={editVoucher.amount} onChange={(e) => setEditVoucher({ ...editVoucher, amount: e.target.value })} placeholder="المبلغ (د.ك)" className="px-3 py-2 rounded-xl border" />
              <input value={editVoucher.reason} onChange={(e) => setEditVoucher({ ...editVoucher, reason: e.target.value })} placeholder="السبب..." className="px-3 py-2 rounded-xl border" />
              <input type="date" value={editVoucher.voucher_date} onChange={(e) => setEditVoucher({ ...editVoucher, voucher_date: e.target.value })} className="px-3 py-2 rounded-xl border" />
              <select value={editVoucher.payment_method} onChange={(e) => setEditVoucher({ ...editVoucher, payment_method: e.target.value })} className="px-3 py-2 rounded-xl border">
                <option value="نقدي">نقدي</option>
                <option value="بنكي">بنكي</option>
              </select>
              <select value={editVoucher.account_id} onChange={(e) => setEditVoucher({ ...editVoucher, account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                {(data.accounts || []).map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <input value={editVoucher.edit_reason} onChange={(e) => setEditVoucher({ ...editVoucher, edit_reason: e.target.value })} placeholder="سبب التعديل (إلزامي لسجل العمليات) *" className="w-full px-3 py-2 rounded-xl border" />
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setEditVoucher(null)} className="px-4 py-2 rounded-xl border font-bold cursor-pointer">إلغاء</button>
              <button
                onClick={async () => {
                  try {
                    const r = await apiFetch(`/api/accounting/vouchers/${editVoucher.id}`, {
                      method: 'PUT',
                      body: JSON.stringify(editVoucher),
                    });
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
      )}

      {/* Modal: Payroll Edit & Split Payment */}
      {payrollModal && (() => {
        const netPreview = Math.max(0, (Number(payrollModal.base_salary) || 0) + (Number(payrollModal.allowances) || 0) + (Number(payrollModal.bonuses) || 0) - (Number(payrollModal.deductions) || 0));
        const remPreview = Math.max(0, netPreview - (Number(payrollModal.paid_amount) || 0));
        const bankAccs = (data.accounts || []).filter((a: any) => a.account_type === 'bank');
        const cashAccs = (data.accounts || []).filter((a: any) => a.account_type === 'cash');
        return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setPayrollModal(null)}>
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-black text-[#142840] text-base">إدارة وصرف راتب: {payrollModal.employee_name} ({payrollModal.month_key})</div>
            <div className="grid grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-xl text-xs">
              <div>الراتب الأساسي: <b>{fmtKwd(payrollModal.base_salary)}</b></div>
              <div>الصافي المستحق: <b className="text-[#142840]">{fmtKwd(netPreview)}</b></div>
              <div>المدفوع سابقاً: <b className="text-emerald-700">{fmtKwd(payrollModal.paid_amount)}</b></div>
              <div>المتبقي للدفع: <b className="text-red-700">{fmtKwd(remPreview)}</b></div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold mb-1">المكافآت / الإضافي (د.ك)</label>
                <input type="number" step="0.001" min="0" value={payrollModal.bonuses} onChange={(e) => setPayrollModal({ ...payrollModal, bonuses: e.target.value })} className="w-full px-3 py-2 rounded-xl border" />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">الخصومات (د.ك)</label>
                <input type="number" step="0.001" min="0" value={payrollModal.deductions} onChange={(e) => setPayrollModal({ ...payrollModal, deductions: e.target.value })} className="w-full px-3 py-2 rounded-xl border" />
              </div>
            </div>

            {remPreview > 0 && (
              <div className="border-t pt-3 space-y-2.5">
                <div className="font-bold text-xs text-[#142840]">طريقة الصرف:</div>
                <select value={payrollModal.pay_mode} onChange={(e) => setPayrollModal({ ...payrollModal, pay_mode: e.target.value })} className="w-full px-3 py-2 rounded-xl border font-bold">
                  <option value="bank">صرف بنكي فقط</option>
                  <option value="cash">صرف نقدي فقط</option>
                  <option value="split">صرف مقسم (جزء بنكي + جزء نقدي)</option>
                  <option value="none">حفظ التعديلات فقط دون صرف الآن</option>
                </select>
                {(payrollModal.pay_mode === 'bank' || payrollModal.pay_mode === 'split') && (
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" step="0.001" min="0" value={payrollModal.bank_amount} onChange={(e) => setPayrollModal({ ...payrollModal, bank_amount: e.target.value })} placeholder="المبلغ البنكي (د.ك)" className="px-3 py-2 rounded-xl border" />
                    <select value={payrollModal.bank_account_id} onChange={(e) => setPayrollModal({ ...payrollModal, bank_account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                      {(bankAccs.length ? bankAccs : data.accounts).map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                )}
                {(payrollModal.pay_mode === 'cash' || payrollModal.pay_mode === 'split') && (
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" step="0.001" min="0" value={payrollModal.cash_amount} onChange={(e) => setPayrollModal({ ...payrollModal, cash_amount: e.target.value })} placeholder="المبلغ النقدي (د.ك)" className="px-3 py-2 rounded-xl border" />
                    <select value={payrollModal.cash_account_id} onChange={(e) => setPayrollModal({ ...payrollModal, cash_account_id: e.target.value })} className="px-3 py-2 rounded-xl border">
                      {(cashAccs.length ? cashAccs : data.accounts).map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setPayrollModal(null)} className="px-4 py-2 rounded-xl border font-bold cursor-pointer">إلغاء</button>
              <button
                onClick={async () => {
                  try {
                    const payload: any = {
                      bonuses: Number(payrollModal.bonuses) || 0,
                      deductions: Number(payrollModal.deductions) || 0,
                      notes: payrollModal.notes,
                    };
                    if (remPreview > 0 && payrollModal.pay_mode !== 'none') {
                      if (payrollModal.pay_mode === 'bank') {
                        payload.bank_amount = Number(payrollModal.bank_amount) || 0;
                        payload.cash_amount = 0;
                        payload.bank_account_id = Number(payrollModal.bank_account_id);
                      } else if (payrollModal.pay_mode === 'cash') {
                        payload.bank_amount = 0;
                        payload.cash_amount = Number(payrollModal.cash_amount) || 0;
                        payload.cash_account_id = Number(payrollModal.cash_account_id);
                      } else if (payrollModal.pay_mode === 'split') {
                        payload.bank_amount = Number(payrollModal.bank_amount) || 0;
                        payload.cash_amount = Number(payrollModal.cash_amount) || 0;
                        payload.bank_account_id = Number(payrollModal.bank_account_id);
                        payload.cash_account_id = Number(payrollModal.cash_account_id);
                      }
                    }
                    const r = await apiFetch(`/api/accounting/payroll/${payrollModal.id}`, {
                      method: 'PUT',
                      body: JSON.stringify(payload),
                    });
                    notify('ok', r.message);
                    setPayrollModal(null);
                    loadData();
                  } catch (e: any) { notify('err', e.message); }
                }}
                className="px-4 py-2 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer"
              >
                حفظ وتنفيذ
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
};
