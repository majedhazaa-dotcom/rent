import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_REVENUE_CATEGORIES,
  DEFAULT_PAYMENT_METHODS,
  getPaymentMethodMeta,
  numberToArabicWords,
} from '../../shared/accountingHelpers.js';

const isInternalOnly = (req, res, next) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'قسم الحسابات متاح للإدارة والمخولين الداخليين فقط' });
  }
  next();
};

const hasPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
  return Boolean(user?.effective_permissions?.[key]);
};

const isManagerOrDeputy = (user) =>
  Boolean(user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin' || user?.effective_permissions?.acc_cancel);

async function ensureSeededSb(sb) {
  const { count: expCount } = await sb.from('acc_categories').select('*', { count: 'exact', head: true }).eq('kind', 'expense');
  if (!expCount) {
    await sb.from('acc_categories').upsert(
      DEFAULT_EXPENSE_CATEGORIES.map((n, i) => ({ kind: 'expense', name: n, is_active: true, is_system: true, sort_order: i + 1 })),
      { onConflict: 'kind,name', ignoreDuplicates: true }
    );
  }
  const { count: revCount } = await sb.from('acc_categories').select('*', { count: 'exact', head: true }).eq('kind', 'revenue');
  if (!revCount) {
    await sb.from('acc_categories').upsert(
      DEFAULT_REVENUE_CATEGORIES.map((n, i) => ({ kind: 'revenue', name: n, is_active: true, is_system: true, sort_order: i + 1 })),
      { onConflict: 'kind,name', ignoreDuplicates: true }
    );
  }
  const { count: cashCount } = await sb.from('acc_accounts').select('*', { count: 'exact', head: true }).eq('account_type', 'cash');
  if (!cashCount) {
    await sb.from('acc_accounts').insert([{ name: 'الصندوق النقدي', account_type: 'cash', opening_balance: 0, current_balance: 0, is_active: true }]);
  }
}

function genCode(prefix) {
  return `${prefix}-${Date.now().toString().slice(-6)}`;
}

async function recomputeAccountBalancesSb(sb) {
  const [{ data: accounts }, { data: vouchers }] = await Promise.all([
    sb.from('acc_accounts').select('id, opening_balance'),
    sb.from('acc_vouchers').select('account_id, voucher_type, amount, is_cancelled, is_collected'),
  ]);
  for (const acc of (accounts || [])) {
    let recSum = 0;
    let paySum = 0;
    for (const v of (vouchers || [])) {
      if (v.account_id !== acc.id || v.is_cancelled) continue;
      if (v.voucher_type === 'receipt' && v.is_collected !== false) recSum += Number(v.amount) || 0;
      if (v.voucher_type === 'payment') paySum += Number(v.amount) || 0;
    }
    const bal = Math.round(((Number(acc.opening_balance) || 0) + recSum - paySum) * 1000) / 1000;
    await sb.from('acc_accounts').update({ current_balance: bal }).eq('id', acc.id);
  }
}

async function resolveAccountIdSb(sb, paymentMethod, requestedAccountId) {
  const meta = getPaymentMethodMeta(paymentMethod);
  if (meta.target === 'cash') {
    const { data: cashAcc } = await sb.from('acc_accounts').select('id').eq('account_type', 'cash').eq('is_active', true).order('id', { ascending: true }).limit(1).maybeSingle();
    return cashAcc?.id || null;
  }
  if (requestedAccountId) {
    const { data: acc } = await sb.from('acc_accounts').select('id').eq('id', Number(requestedAccountId)).eq('account_type', 'bank').eq('is_active', true).maybeSingle();
    if (acc) return acc.id;
  }
  const { data: banks } = await sb.from('acc_accounts').select('id').eq('account_type', 'bank').eq('is_active', true).order('id', { ascending: true });
  if (banks && banks.length === 1) return banks[0].id;
  return null;
}

export function registerAccountingRoutes(app, { requireAuth, getSupabase, logAudit }) {
  app.get('/api/accounting/bootstrap', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض قسم الحسابات' });
    const sb = getSupabase();
    await ensureSeededSb(sb);
    await recomputeAccountBalancesSb(sb);

    const [{ data: accounts }, { data: categories }, { data: vouchers }, { data: employees }, { data: payrollRuns }] = await Promise.all([
      sb.from('acc_accounts').select('*').order('account_type', { ascending: true }).order('id', { ascending: true }),
      sb.from('acc_categories').select('*').order('kind', { ascending: true }).order('sort_order', { ascending: true }).order('id', { ascending: true }),
      sb.from('acc_vouchers').select('*').or('is_cancelled.is.null,is_cancelled.eq.false').order('voucher_date', { ascending: false }).order('id', { ascending: false }),
      sb.from('acc_employees').select('*').order('employment_status', { ascending: true }).order('id', { ascending: true }),
      sb.from('acc_payroll_runs').select('*').order('month_key', { ascending: false }).order('id', { ascending: true }),
    ]);

    const accMap = new Map((accounts || []).map((a) => [a.id, a]));
    const enrichedVouchers = (vouchers || []).map((v) => {
      const a = accMap.get(v.account_id);
      return { ...v, account_name: a?.name || '', account_type: a?.account_type || '', bank_name: a?.bank_name || '', account_number: a?.account_number || '' };
    });
    const enrichedAccounts = (accounts || []).map((a) => {
      const totalReceipts = enrichedVouchers.filter((v) => v.account_id === a.id && v.voucher_type === 'receipt' && v.is_collected !== false).reduce((s, v) => s + Number(v.amount || 0), 0);
      const totalPayments = enrichedVouchers.filter((v) => v.account_id === a.id && v.voucher_type === 'payment').reduce((s, v) => s + Number(v.amount || 0), 0);
      return { ...a, total_receipts: totalReceipts, total_payments: totalPayments };
    });

    const empMap = new Map((employees || []).map((e) => [e.id, e]));
    const enrichedPayroll = (payrollRuns || []).map((p) => ({ ...p, phone: p.employee_phone || empMap.get(p.employee_id)?.phone || '' }));

    const totalReceipts = enrichedVouchers.filter((v) => v.voucher_type === 'receipt' && v.is_collected !== false).reduce((s, v) => s + Number(v.amount || 0), 0);
    const totalPayments = enrichedVouchers.filter((v) => v.voucher_type === 'payment').reduce((s, v) => s + Number(v.amount || 0), 0);
    const cashBalance = enrichedAccounts.filter((a) => a.account_type === 'cash').reduce((s, a) => s + Number(a.current_balance || 0), 0);
    const bankBalance = enrichedAccounts.filter((a) => a.account_type === 'bank').reduce((s, a) => s + Number(a.current_balance || 0), 0);

    res.json({
      accounts: enrichedAccounts,
      categories: categories || [],
      vouchers: enrichedVouchers,
      employees: employees || [],
      payroll_runs: enrichedPayroll,
      summary: {
        total_receipts: totalReceipts,
        total_payments: totalPayments,
        net_profit: totalReceipts - totalPayments,
        cash_balance: cashBalance,
        bank_balance: bankBalance,
        total_balances: cashBalance + bankBalance,
      },
    });
  });

  app.post('/api/accounting/vouchers', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_vouchers') && !hasPerm(req.user, 'acc_revenues') && !hasPerm(req.user, 'acc_expenses')) {
      return res.status(403).json({ error: 'لا تملك صلاحية إضافة السندات المالية' });
    }
    const sb = getSupabase();
    const b = req.body || {};
    const vType = b.voucher_type === 'payment' ? 'payment' : 'receipt';
    const vDate = b.voucher_date || new Date().toISOString().slice(0, 10);
    const partyName = String(b.party_name || '').trim();
    const categoryName = String(b.category_name || b.reason || '').trim();
    const amt = Number(b.amount);
    const paymentMethod = String(b.payment_method || 'نقدي').trim();
    const refNum = String(b.reference_number || '').trim();
    const notes = String(b.notes || '').trim();

    if (!partyName || !categoryName || !(amt > 0)) {
      return res.status(400).json({ error: 'يرجى إدخال الاسم والتصنيف والمبلغ الصحيح بالدينار الكويتي' });
    }
    const accId = await resolveAccountIdSb(sb, paymentMethod, b.account_id);
    if (!accId) return res.status(400).json({ error: 'يرجى اختيار الحساب البنكي أو الصندوق النقدي' });

    const isCollected = vType === 'receipt' && paymentMethod === 'شيك' && b.is_collected === false ? false : true;
    const code = genCode(vType === 'receipt' ? 'RV' : 'PV');
    const { data, error } = await sb.from('acc_vouchers').insert({
      voucher_code: code, voucher_type: vType, voucher_date: vDate, party_name: partyName, amount: amt,
      amount_words: numberToArabicWords(amt), reason: categoryName, category_name: categoryName,
      payment_method: paymentMethod, reference_number: refNum, is_collected: isCollected,
      account_id: accId, notes, issuer_name: req.user.full_name || 'المسؤول', created_by: req.user.id,
    }).select('id').single();
    if (error) return res.status(400).json({ error: error.message });

    await recomputeAccountBalancesSb(sb);
    await logAudit(req.user.id, 'acc_voucher_created', 'acc_vouchers', data.id, `إصدار ${vType === 'receipt' ? 'سند قبض' : 'سند صرف'} (${code}) بمبلغ ${amt.toFixed(3)} د.ك`);
    res.status(201).json({ id: data.id, voucher_code: code, message: `تم حفظ ${vType === 'receipt' ? 'سند القبض' : 'سند الصرف'} ${code} بنجاح` });
  });

  app.put('/api/accounting/vouchers/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل السندات المالية' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: old } = await sb.from('acc_vouchers').select('*').eq('id', id).maybeSingle();
    if (!old || old.is_cancelled) return res.status(404).json({ error: 'السند غير موجود' });

    const b = req.body || {};
    const vDate = b.voucher_date || old.voucher_date;
    const partyName = String(b.party_name ?? old.party_name).trim();
    const categoryName = String(b.category_name ?? b.reason ?? old.category_name).trim();
    const amt = b.amount !== undefined ? Number(b.amount) : Number(old.amount);
    const paymentMethod = String(b.payment_method ?? old.payment_method).trim();
    const refNum = String(b.reference_number ?? old.reference_number ?? '').trim();
    const notes = String(b.notes ?? old.notes ?? '').trim();
    const isCollected = b.is_collected !== undefined ? Boolean(b.is_collected) : (old.is_collected !== false);

    if (!partyName || !categoryName || !(amt > 0)) return res.status(400).json({ error: 'يرجى استكمال الاسم والتصنيف والمبلغ الصحيح' });
    const accId = await resolveAccountIdSb(sb, paymentMethod, b.account_id ?? old.account_id);
    if (!accId) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي أو الصندوق' });

    await sb.from('acc_vouchers').update({
      voucher_date: vDate, party_name: partyName, amount: amt, amount_words: numberToArabicWords(amt),
      reason: categoryName, category_name: categoryName, payment_method: paymentMethod,
      reference_number: refNum, is_collected: isCollected, account_id: accId, notes,
    }).eq('id', id);

    await recomputeAccountBalancesSb(sb);
    await logAudit(req.user.id, 'acc_voucher_updated', 'acc_vouchers', id, `تعديل السند ${old.voucher_code}`, JSON.stringify(old), JSON.stringify({ voucher_date: vDate, party_name: partyName, category_name: categoryName, amount: amt }));
    res.json({ message: `تم تعديل السند ${old.voucher_code} وتحديث الأرصدة والتقارير تلقائياً` });
  });

  app.post('/api/accounting/vouchers/:id/collect', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_edit') && !hasPerm(req.user, 'acc_vouchers')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: old } = await sb.from('acc_vouchers').select('*').eq('id', id).maybeSingle();
    if (!old || old.is_cancelled) return res.status(404).json({ error: 'السند غير موجود' });
    await sb.from('acc_vouchers').update({ is_collected: true }).eq('id', id);
    await recomputeAccountBalancesSb(sb);
    await logAudit(req.user.id, 'acc_voucher_updated', 'acc_vouchers', id, `تأكيد تحصيل الشيك للسند ${old.voucher_code}`);
    res.json({ message: `تم تأكيد تحصيل السند ${old.voucher_code} وإضافته للرصيد المتاح` });
  });

  app.delete('/api/accounting/vouchers/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!isManagerOrDeputy(req.user)) return res.status(403).json({ error: 'الحذف متاح بصلاحية المدير أو من ينوب عنه فقط' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: old } = await sb.from('acc_vouchers').select('*').eq('id', id).maybeSingle();
    if (!old || old.is_cancelled) return res.status(404).json({ error: 'السند غير موجود' });

    if (old.payroll_run_id) {
      const { data: pr } = await sb.from('acc_payroll_runs').select('net_due').eq('id', old.payroll_run_id).maybeSingle();
      if (pr) await sb.from('acc_payroll_runs').update({ paid_amount: 0, remaining_amount: pr.net_due, status: 'pending', paid_date: null }).eq('id', old.payroll_run_id);
    }
    await sb.from('acc_vouchers').update({ is_cancelled: true, cancel_reason: String(req.body?.reason || 'حذف سند من الإدارة'), cancelled_by: req.user.id, cancelled_at: new Date().toISOString() }).eq('id', id);
    await recomputeAccountBalancesSb(sb);
    await logAudit(req.user.id, 'acc_voucher_cancelled', 'acc_vouchers', id, `حذف السند ${old.voucher_code} وعكس أثره المالي`, JSON.stringify(old), '');
    res.json({ message: `تم حذف السند ${old.voucher_code} وعكس أثره المالي تلقائياً` });
  });

  app.post('/api/accounting/categories', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts') && !hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const { kind, name, sort_order = 0 } = req.body || {};
    if (!['expense', 'revenue', 'payment_method'].includes(kind) || !String(name || '').trim()) return res.status(400).json({ error: 'يرجى تحديد النوع والاسم بشكل صحيح' });
    const { data, error } = await sb.from('acc_categories').insert({ kind, name: String(name).trim(), is_active: true, is_system: false, sort_order: Number(sort_order) || 0 }).select('id').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json({ id: data.id, message: 'تمت الإضافة بنجاح' });
  });

  app.put('/api/accounting/categories/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts') && !hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('acc_categories').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'العنصر غير موجود' });
    const b = req.body || {};
    await sb.from('acc_categories').update({
      name: b.name !== undefined ? String(b.name).trim() : ex.name,
      is_active: b.is_active !== undefined ? Boolean(b.is_active) : ex.is_active,
      sort_order: b.sort_order !== undefined ? Number(b.sort_order) : ex.sort_order,
    }).eq('id', id);
    res.json({ message: 'تم التحديث بنجاح' });
  });

  app.delete('/api/accounting/categories/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts') && !hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('acc_categories').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'العنصر غير موجود' });
    const col = ex.kind === 'payment_method' ? 'payment_method' : 'category_name';
    const { data: used } = await sb.from('acc_vouchers').select('id').eq(col, ex.name).limit(1);
    if (used && used.length) {
      await sb.from('acc_categories').update({ is_active: false }).eq('id', id);
      return res.json({ message: `تم تعطيل «${ex.name}» مع الحفاظ على السجلات المرتبطة به` });
    }
    await sb.from('acc_categories').delete().eq('id', id);
    res.json({ message: `تم حذف «${ex.name}» بنجاح` });
  });

  app.post('/api/accounting/accounts', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return res.status(400).json({ error: 'يرجى إدخال اسم الحساب' });
    const opening = Number(b.opening_balance) || 0;
    const { data } = await sb.from('acc_accounts').insert({
      name, account_type: b.account_type === 'cash' ? 'cash' : 'bank', bank_name: String(b.bank_name || ''),
      account_number: String(b.account_number || ''), opening_balance: opening, current_balance: opening, is_active: true, notes: String(b.notes || ''),
    }).select('id').single();
    await recomputeAccountBalancesSb(sb);
    res.status(201).json({ id: data.id, message: 'تمت إضافة الحساب البنكي بنجاح' });
  });

  app.put('/api/accounting/accounts/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('acc_accounts').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'الحساب غير موجود' });
    const b = req.body || {};
    await sb.from('acc_accounts').update({
      name: String(b.name ?? ex.name).trim(), bank_name: String(b.bank_name ?? ex.bank_name),
      account_number: String(b.account_number ?? ex.account_number),
      opening_balance: b.opening_balance !== undefined ? Number(b.opening_balance) : Number(ex.opening_balance),
      is_active: b.is_active !== undefined ? Boolean(b.is_active) : ex.is_active,
      notes: String(b.notes ?? ex.notes),
    }).eq('id', id);
    await recomputeAccountBalancesSb(sb);
    res.json({ message: 'تم تحديث بيانات الحساب وإعادة احتساب الرصيد' });
  });

  app.post('/api/accounting/employees', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const b = req.body || {};
    const fullName = String(b.full_name || '').trim();
    if (!fullName) return res.status(400).json({ error: 'اسم الموظف مطلوب' });
    const code = genCode('EMP');
    const { data } = await sb.from('acc_employees').insert({
      emp_code: code, full_name: fullName, phone: String(b.phone || '').trim(), job_title: String(b.job_title || 'موظف'),
      hire_date: b.hire_date || new Date().toISOString().slice(0, 10), base_salary: Number(b.base_salary) || 0, allowances: 0,
      payment_method: 'تحويل بنكي', employment_status: b.employment_status === 'stopped' ? 'stopped' : 'active', salary_eligibility: 'eligible', notes: String(b.notes || ''),
    }).select('id').single();
    res.status(201).json({ id: data.id, emp_code: code, message: 'تمت إضافة الموظف بنجاح' });
  });

  app.put('/api/accounting/employees/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('acc_employees').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'الموظف غير موجود' });
    const b = req.body || {};
    await sb.from('acc_employees').update({
      full_name: String(b.full_name ?? ex.full_name).trim(), phone: String(b.phone ?? ex.phone ?? '').trim(),
      job_title: String(b.job_title ?? ex.job_title), hire_date: String(b.hire_date ?? ex.hire_date),
      base_salary: b.base_salary !== undefined ? Number(b.base_salary) : Number(ex.base_salary),
      employment_status: b.employment_status || ex.employment_status, notes: String(b.notes ?? ex.notes),
    }).eq('id', id);
    res.json({ message: 'تم تحديث بيانات الموظف مع الحفاظ على سجلات الرواتب السابقة' });
  });

  app.post('/api/accounting/payroll/generate', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const monthKey = String(req.body?.month_key || new Date().toISOString().slice(0, 7));
    const { data: emps } = await sb.from('acc_employees').select('*').eq('employment_status', 'active');
    const rows = (emps || []).map((e) => {
      const base = Number(e.base_salary) || 0;
      return {
        month_key: monthKey, employee_id: e.id, employee_name: e.full_name, employee_phone: e.phone || '',
        base_salary: base, allowances: 0, bonuses: 0, deductions: 0, net_due: base, paid_amount: 0, remaining_amount: base,
        status: 'pending', is_excluded: false, payment_method: e.payment_method || 'تحويل بنكي',
      };
    });
    if (rows.length) await sb.from('acc_payroll_runs').upsert(rows, { onConflict: 'month_key,employee_id', ignoreDuplicates: true });
    res.status(201).json({ message: `تم تجهيز كشف رواتب ${monthKey}` });
  });

  app.post('/api/accounting/payroll/add-to-month', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const { month_key, employee_id } = req.body || {};
    const { data: emp } = await sb.from('acc_employees').select('*').eq('id', Number(employee_id)).maybeSingle();
    if (!emp || !month_key) return res.status(400).json({ error: 'يرجى تحديد الشهر والموظف' });
    const { data: existing } = await sb.from('acc_payroll_runs').select('*').eq('month_key', String(month_key)).eq('employee_id', emp.id).maybeSingle();
    if (existing) {
      await sb.from('acc_payroll_runs').update({ is_excluded: false }).eq('id', existing.id);
      return res.json({ message: `تمت إعادة إدراج ${emp.full_name} في كشف ${month_key}` });
    }
    const base = Number(emp.base_salary) || 0;
    await sb.from('acc_payroll_runs').insert({
      month_key: String(month_key), employee_id: emp.id, employee_name: emp.full_name, employee_phone: emp.phone || '',
      base_salary: base, allowances: 0, bonuses: 0, deductions: 0, net_due: base, paid_amount: 0, remaining_amount: base,
      status: 'pending', is_excluded: false, payment_method: emp.payment_method || 'تحويل بنكي',
    });
    res.status(201).json({ message: `تمت إضافة ${emp.full_name} إلى كشف ${month_key}` });
  });

  app.put('/api/accounting/payroll/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: row } = await sb.from('acc_payroll_runs').select('*').eq('id', id).maybeSingle();
    if (!row) return res.status(404).json({ error: 'سجل الراتب غير موجود' });
    const b = req.body || {};

    if (b.is_excluded !== undefined) {
      if (row.status === 'paid' && b.is_excluded) return res.status(409).json({ error: 'لا يمكن استبعاد موظف تم صرف راتبه بالفعل' });
      await sb.from('acc_payroll_runs').update({ is_excluded: Boolean(b.is_excluded) }).eq('id', id);
      return res.json({ message: b.is_excluded ? `تم استبعاد ${row.employee_name} من كشف هذا الشهر` : `تمت إعادة ${row.employee_name} إلى كشف الشهر` });
    }

    const baseSalary = b.base_salary !== undefined ? Math.max(0, Number(b.base_salary) || 0) : Number(row.base_salary);
    const bonuses = b.bonuses !== undefined ? Math.max(0, Number(b.bonuses) || 0) : Number(row.bonuses);
    const deductions = b.deductions !== undefined ? Math.max(0, Number(b.deductions) || 0) : Number(row.deductions);
    const netDue = Math.max(0, baseSalary + bonuses - deductions);
    const notes = b.notes !== undefined ? String(b.notes) : row.notes;

    if (b.pay_now) {
      if (row.status === 'paid') return res.status(409).json({ error: `تم صرف راتب ${row.employee_name} لشهر ${row.month_key} مسبقاً` });
      const paymentMethod = String(b.payment_method || row.payment_method || 'تحويل بنكي');
      const accId = await resolveAccountIdSb(sb, paymentMethod, b.account_id);
      if (!accId) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي أو الصندوق لصرف الراتب' });

      const paidDate = b.paid_date || new Date().toISOString().slice(0, 10);
      const pvCode = genCode('PV');
      await sb.from('acc_vouchers').insert({
        voucher_code: pvCode, voucher_type: 'payment', voucher_date: paidDate, party_name: row.employee_name,
        amount: netDue, amount_words: numberToArabicWords(netDue), reason: `صرف راتب شهر ${row.month_key}`,
        category_name: 'الرواتب', payment_method: paymentMethod, reference_number: String(b.reference_number || ''),
        is_collected: true, account_id: accId, payroll_run_id: id, notes: notes || `راتب شهر ${row.month_key}`,
        issuer_name: req.user.full_name || 'المسؤول', created_by: req.user.id,
      });
      await sb.from('acc_payroll_runs').update({
        base_salary: baseSalary, bonuses, deductions, net_due: netDue, paid_amount: netDue, remaining_amount: 0,
        status: 'paid', paid_date: paidDate, payment_method: paymentMethod, account_id: accId, notes,
      }).eq('id', id);
      await recomputeAccountBalancesSb(sb);
      await logAudit(req.user.id, 'acc_payroll_paid', 'acc_payroll_runs', id, `صرف راتب ${row.employee_name} لشهر ${row.month_key}`);
      return res.json({ message: `تم صرف راتب ${row.employee_name} وإصدار سند الصرف ${pvCode}` });
    }

    if (row.status === 'paid') return res.status(409).json({ error: 'تم صرف هذا الراتب مسبقاً؛ لتعديله احذف سند الصرف المرتبط أولاً' });
    await sb.from('acc_payroll_runs').update({ base_salary: baseSalary, bonuses, deductions, net_due: netDue, remaining_amount: netDue, notes }).eq('id', id);
    res.json({ message: 'تم حفظ تعديلات الراتب بنجاح' });
  });

  app.post('/api/accounting/payroll/bulk-pay', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const { ids = [], pay_all = false, month_key, payment_method = 'تحويل بنكي', account_id, reference_number = '', paid_date } = req.body || {};
    const accId = await resolveAccountIdSb(sb, payment_method, account_id);
    if (!accId) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي أو الصندوق لصرف الرواتب' });

    let query = sb.from('acc_payroll_runs').select('*').eq('is_excluded', false).neq('status', 'paid').gt('net_due', 0);
    if (pay_all && month_key) query = query.eq('month_key', String(month_key));
    else if (Array.isArray(ids) && ids.length) query = query.in('id', ids.map(Number).filter(Boolean));
    else return res.status(400).json({ error: 'يرجى تحديد الموظفين' });

    const { data: targetRows } = await query;
    if (!targetRows?.length) return res.status(400).json({ error: 'لا توجد رواتب غير مصروفة محددة للصرف' });

    const dateStr = paid_date || new Date().toISOString().slice(0, 10);
    let paidCount = 0;
    for (const row of targetRows) {
      const amt = Number(row.net_due) || 0;
      const pvCode = genCode('PV');
      await sb.from('acc_vouchers').insert({
        voucher_code: pvCode, voucher_type: 'payment', voucher_date: dateStr, party_name: row.employee_name,
        amount: amt, amount_words: numberToArabicWords(amt), reason: `صرف راتب شهر ${row.month_key}`,
        category_name: 'الرواتب', payment_method, reference_number: String(reference_number || ''),
        is_collected: true, account_id: accId, payroll_run_id: row.id, notes: `صرف جماعي لراتب ${row.month_key}`,
        issuer_name: req.user.full_name || 'المسؤول', created_by: req.user.id,
      });
      await sb.from('acc_payroll_runs').update({ paid_amount: amt, remaining_amount: 0, status: 'paid', paid_date: dateStr, payment_method, account_id: accId }).eq('id', row.id);
      paidCount++;
    }
    await recomputeAccountBalancesSb(sb);
    await logAudit(req.user.id, 'acc_payroll_bulk_paid', 'acc_payroll_runs', null, `صرف رواتب جماعي (${paidCount} موظف)`);
    res.json({ paid_count: paidCount, message: `تم صرف ${paidCount} راتب وإصدار سندات الصرف تلقائياً` });
  });
}
