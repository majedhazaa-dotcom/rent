import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_REVENUE_CATEGORIES,
  numberToArabicWords,
  calculateDealCommission,
} from '../../shared/accountingHelpers.js';

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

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

async function ensureSeededSb(sb) {
  const { count: catCount } = await sb.from('acc_categories').select('*', { count: 'exact', head: true });
  if (!catCount) {
    const rows = [
      ...DEFAULT_EXPENSE_CATEGORIES.map((n, i) => ({ kind: 'expense', name: n, is_active: true, is_system: true, sort_order: i + 1 })),
      ...DEFAULT_REVENUE_CATEGORIES.map((n, i) => ({ kind: 'revenue', name: n, is_active: true, is_system: true, sort_order: i + 1 })),
    ];
    await sb.from('acc_categories').upsert(rows, { onConflict: 'kind,name', ignoreDuplicates: true });
  }
  const { count: accCount } = await sb.from('acc_accounts').select('*', { count: 'exact', head: true });
  if (!accCount) {
    await sb.from('acc_accounts').insert([
      { name: 'الصندوق النقدي الرئيسي', account_type: 'cash', opening_balance: 0, current_balance: 0, is_active: true },
      { name: 'الحساب البنكي الرئيسي', account_type: 'bank', bank_name: 'بنك الكويت الوطني', opening_balance: 0, current_balance: 0, is_active: true },
    ]);
  }
}

function genCode(prefix) {
  return `${prefix}-${Date.now().toString().slice(-7)}`;
}

export function registerAccountingRoutes(app, { requireAuth, getSupabase, logAudit }) {
  app.get('/api/accounting/bootstrap', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض قسم الحسابات' });
    const sb = getSupabase();
    await ensureSeededSb(sb);

    const { from = '', to = '' } = req.query || {};
    const inRange = (d) => {
      const dt = String(d || '').slice(0, 10);
      if (!dt) return true;
      if (from && dt < String(from)) return false;
      if (to && dt > String(to)) return false;
      return true;
    };

    const [
      { data: categories }, { data: accounts }, { data: transfers }, { data: deals },
      { data: revenues }, { data: expenses }, { data: receivables }, { data: vouchers },
      { data: employees }, { data: payrollRuns }, { data: closings },
      { data: properties }, { data: offices }, { data: brokers }, { data: staff },
    ] = await Promise.all([
      sb.from('acc_categories').select('*').order('kind').order('sort_order').order('id'),
      sb.from('acc_accounts').select('*').order('id'),
      sb.from('acc_account_transfers').select('*').order('id', { ascending: false }).limit(100),
      sb.from('acc_deals').select('*').order('id', { ascending: false }),
      sb.from('acc_revenues').select('*').order('id', { ascending: false }),
      sb.from('acc_expenses').select('*').order('id', { ascending: false }),
      sb.from('acc_receivables').select('*').order('id', { ascending: false }),
      sb.from('acc_vouchers').select('*').order('id', { ascending: false }),
      sb.from('acc_employees').select('*').order('id', { ascending: false }),
      sb.from('acc_payroll_runs').select('*').order('month_key', { ascending: false }).order('id'),
      sb.from('acc_monthly_closings').select('*').order('month_key', { ascending: false }),
      sb.from('properties').select('id, property_code, operation_type, property_type, governorate, area, asking_price, followup_status').eq('is_deleted', false).eq('is_draft', false).order('id', { ascending: false }),
      sb.from('cooperating_offices').select('id, office_name').eq('is_active', true).order('office_name'),
      sb.from('external_brokers').select('id, full_name, phone').eq('is_active', true).order('full_name'),
      sb.from('our_staff').select('id, full_name, job_title, phone').eq('is_active', true).order('full_name'),
    ]);

    const revList = revenues || [];
    const expList = expenses || [];
    const recList = receivables || [];
    const accList = accounts || [];
    const payList = payrollRuns || [];

    const totalRevenues = revList.filter((r) => !r.is_cancelled && inRange(r.rev_date)).reduce((s, r) => s + (Number(r.received_amount) || 0), 0);
    const totalExpenses = expList.filter((e) => !e.is_cancelled && inRange(e.exp_date) && (!e.is_recurring || e.status !== 'due')).reduce((s, e) => s + (Number(e.paid_amount) || 0), 0);
    const villaDue = recList.filter((r) => r.direction === 'receivable' && r.status !== 'settled').reduce((s, r) => s + (Number(r.remaining_amount) || 0), 0);
    const partnersDue = recList.filter((r) => r.direction === 'payable' && ['office', 'broker'].includes(r.party_type) && r.status !== 'settled').reduce((s, r) => s + (Number(r.remaining_amount) || 0), 0);
    const payrollDue = payList.filter((p) => !['paid', 'stopped'].includes(p.status)).reduce((s, p) => s + (Number(p.remaining_amount) || 0), 0);
    const cashBalance = accList.filter((a) => a.account_type === 'cash' && a.is_active).reduce((s, a) => s + (Number(a.current_balance) || 0), 0);
    const bankBalance = accList.filter((a) => a.account_type === 'bank' && a.is_active).reduce((s, a) => s + (Number(a.current_balance) || 0), 0);

    res.json({
      summary: {
        total_revenues: totalRevenues,
        total_expenses: totalExpenses,
        net_profit: totalRevenues - totalExpenses,
        villa_commissions_due: villaDue,
        partners_due: partnersDue,
        salaries_due: payrollDue,
        cash_balance: cashBalance,
        bank_balance: bankBalance,
        total_balances: cashBalance + bankBalance,
      },
      categories: categories || [],
      accounts: accList,
      transfers: transfers || [],
      deals: (deals || []).map((d) => ({ ...d, parties_json: parseJson(d.parties_json, []), attachments_json: parseJson(d.attachments_json, []) })),
      revenues: revList,
      expenses: expList,
      receivables: recList,
      vouchers: vouchers || [],
      employees: (employees || []).map((e) => ({ ...e, salary_history_json: parseJson(e.salary_history_json, []) })),
      payroll_runs: payList,
      closings: closings || [],
      refs: { properties: properties || [], offices: offices || [], brokers: brokers || [], staff: staff || [] },
    });
  });

  app.post('/api/accounting/categories', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_expenses') && !hasPerm(req.user, 'acc_revenues')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة التصنيفات' });
    const sb = getSupabase();
    const { kind, name } = req.body || {};
    if (!['expense', 'revenue'].includes(kind) || !String(name || '').trim()) return res.status(400).json({ error: 'النوع والاسم مطلوبان' });
    const { data, error } = await sb.from('acc_categories').insert({ kind, name: String(name).trim(), is_active: true, is_system: false, sort_order: 99 }).select('id').single();
    if (error) return res.status(409).json({ error: 'التصنيف موجود مسبقاً' });
    res.status(201).json({ id: data.id, message: 'تمت إضافة التصنيف' });
  });

  app.put('/api/accounting/categories/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_expenses') && !hasPerm(req.user, 'acc_revenues')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('acc_categories').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'التصنيف غير موجود' });
    await sb.from('acc_categories').update({
      name: String(req.body?.name ?? ex.name).trim(),
      is_active: req.body?.is_active !== undefined ? Boolean(req.body.is_active) : ex.is_active,
    }).eq('id', id);
    res.json({ message: 'تم تحديث التصنيف' });
  });

  app.post('/api/accounting/accounts', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الصناديق والحسابات' });
    const sb = getSupabase();
    const b = req.body || {};
    if (!String(b.name || '').trim()) return res.status(400).json({ error: 'اسم الحساب أو الصندوق مطلوب' });
    const ob = Number(b.opening_balance) || 0;
    const { data } = await sb.from('acc_accounts').insert({
      name: String(b.name).trim(), account_type: b.account_type === 'bank' ? 'bank' : 'cash',
      bank_name: String(b.bank_name || ''), account_number: String(b.account_number || ''),
      opening_balance: ob, current_balance: ob, is_active: true, notes: String(b.notes || ''),
    }).select('id').single();
    await logAudit(req.user.id, 'acc_account_created', 'acc_accounts', data.id, `إضافة حساب مالي: ${b.name}`);
    res.status(201).json({ id: data.id, message: 'تمت إضافة الحساب المالي بنجاح' });
  });

  app.put('/api/accounting/accounts/:id/reconcile', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const actual = Number(req.body?.actual_balance);
    if (!Number.isFinite(actual)) return res.status(400).json({ error: 'أدخل الرصيد الفعلي الصحيح' });
    await sb.from('acc_accounts').update({ actual_balance: actual, last_reconciled_at: new Date().toISOString() }).eq('id', id);
    await logAudit(req.user.id, 'acc_account_reconciled', 'acc_accounts', id, `مطابقة رصيد الحساب #${id} بالرصيد الفعلي ${actual}`);
    res.json({ message: 'تمت مطابقة الرصيد بنجاح' });
  });

  app.post('/api/accounting/transfers', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'لا تملك صلاحية التحويل بين الحسابات' });
    const sb = getSupabase();
    const { from_account_id, to_account_id, amount, transfer_date, notes = '' } = req.body || {};
    const amt = Number(amount);
    if (!from_account_id || !to_account_id || Number(from_account_id) === Number(to_account_id) || !(amt > 0)) {
      return res.status(400).json({ error: 'يرجى تحديد حسابين مختلفين ومبلغ صحيح' });
    }
    const [{ data: fromAcc }, { data: toAcc }] = await Promise.all([
      sb.from('acc_accounts').select('current_balance').eq('id', Number(from_account_id)).single(),
      sb.from('acc_accounts').select('current_balance').eq('id', Number(to_account_id)).single(),
    ]);
    await sb.from('acc_accounts').update({ current_balance: (Number(fromAcc.current_balance) || 0) - amt }).eq('id', Number(from_account_id));
    await sb.from('acc_accounts').update({ current_balance: (Number(toAcc.current_balance) || 0) + amt }).eq('id', Number(to_account_id));
    const { data } = await sb.from('acc_account_transfers').insert({
      from_account_id: Number(from_account_id), to_account_id: Number(to_account_id), amount: amt,
      transfer_date: transfer_date || new Date().toISOString().slice(0, 10), notes: String(notes), created_by: req.user.id,
    }).select('id').single();
    await logAudit(req.user.id, 'acc_transfer', 'acc_account_transfers', data.id, `تحويل داخلي بمبلغ ${amt} د.ك`);
    res.status(201).json({ message: 'تم التحويل الداخلي دون التأثير على الإيرادات أو المصروفات' });
  });

  app.post('/api/accounting/deals', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_deals')) return res.status(403).json({ error: 'لا تملك صلاحية تسجيل الصفقات والعمولات' });
    const sb = getSupabase();
    await ensureSeededSb(sb);
    const b = req.body || {};
    const propId = b.property_id ? Number(b.property_id) : null;
    if (propId) {
      const { data: dup } = await sb.from('acc_deals').select('id, deal_code').eq('property_id', propId).maybeSingle();
      if (dup) return res.status(409).json({ error: `تم تسجيل صفقة مسبقاً لهذا العقار برقم ${dup.deal_code}` });
    }
    const calc = calculateDealCommission({
      dealValue: b.deal_value, commissionMode: b.commission_mode || 'percent', commissionRate: b.commission_rate ?? 1,
      fixedCommission: b.fixed_commission, villaShareMode: b.villa_share_mode || 'percent', villaShareValue: b.villa_share_value ?? 100, parties: b.parties || [],
    });
    if (calc.exceeds) return res.status(400).json({ error: 'إجمالي الحصص يتجاوز إجمالي العمولة' });
    if (!calc.is_balanced) return res.status(400).json({ error: `يجب توزيع كامل العمولة قبل الاعتماد (المتبقي: ${calc.unallocated_amount} د.ك)` });

    const dealCode = genCode('DL');
    const receivedAmt = Math.max(0, Number(b.received_amount) || 0);
    const remainingAmt = Math.max(0, calc.villa_share_amount - receivedAmt);
    const dealDate = b.deal_date || new Date().toISOString().slice(0, 10);

    const { data: deal, error } = await sb.from('acc_deals').insert({
      deal_code: dealCode, property_id: propId, property_code: String(b.property_code || ''), is_external_deal: Boolean(b.is_external_deal),
      property_type: String(b.property_type || ''), operation_type: String(b.operation_type || 'sale'), area: String(b.area || ''),
      property_summary: String(b.property_summary || ''), deal_date: dealDate, deal_value: Number(b.deal_value) || 0,
      commission_mode: b.commission_mode || 'percent', commission_rate: Number(b.commission_rate ?? 1), total_commission: calc.total_commission,
      villa_share_mode: b.villa_share_mode || 'percent', villa_share_value: Number(b.villa_share_value ?? 100), villa_share_amount: calc.villa_share_amount,
      parties_json: calc.parties, collected_by: String(b.collected_by || 'villa'), received_amount: receivedAmt, remaining_amount: remainingAmt,
      status: 'confirmed', notes: String(b.notes || ''), created_by: req.user.id,
    }).select('id').single();
    if (error) return res.status(400).json({ error: error.message });

    if (calc.villa_share_amount > 0) {
      const revCat = b.is_external_deal ? 'عمولات الصفقات الخارجية' : (calc.parties.length ? 'عمولات الصفقات المشتركة' : (b.operation_type === 'rent' ? 'عمولات تأجير العقارات' : 'عمولات بيع العقارات'));
      const revStatus = remainingAmt <= 0 ? 'received' : (receivedAmt > 0 ? 'partial' : 'due');
      await sb.from('acc_revenues').insert({
        rev_code: genCode('REV'), category_name: revCat, deal_id: deal.id, amount: calc.villa_share_amount,
        received_amount: receivedAmt, remaining_amount: remainingAmt, status: revStatus, rev_date: dealDate,
        payer_name: String(b.payer_name || 'صفقة عقارية'), account_id: b.account_id ? Number(b.account_id) : null,
        notes: `حصة فيلا من الصفقة ${dealCode}`, created_by: req.user.id,
      });
      if (receivedAmt > 0 && b.account_id) {
        const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', Number(b.account_id)).single();
        await sb.from('acc_accounts').update({ current_balance: (Number(acc.current_balance) || 0) + receivedAmt }).eq('id', Number(b.account_id));
      }
      if (remainingAmt > 0) {
        await sb.from('acc_receivables').insert({
          rec_code: genCode('REC'), direction: 'receivable', party_type: 'villa', party_name: 'عمولة مستحقة لشركة فيلا',
          deal_id: deal.id, total_amount: calc.villa_share_amount, paid_amount: receivedAmt, remaining_amount: remainingAmt,
          due_date: dealDate, status: receivedAmt > 0 ? 'partial' : 'open', notes: `متبقي عمولة الصفقة ${dealCode}`,
        });
      }
    }

    for (const p of calc.parties) {
      if (p.amount <= 0) continue;
      const pPaid = Number(p.paid_amount) || 0;
      const pRem = Math.max(0, p.amount - pPaid);
      if (pRem > 0) {
        await sb.from('acc_receivables').insert({
          rec_code: genCode('PAY'), direction: 'payable', party_type: p.party_type || 'broker',
          party_id: p.party_id ? Number(p.party_id) : null, party_name: String(p.party_name || 'طرف مشارك'),
          deal_id: deal.id, total_amount: p.amount, paid_amount: pPaid, remaining_amount: pRem,
          due_date: dealDate, status: pPaid > 0 ? 'partial' : 'open', notes: `حصة عمولة من الصفقة ${dealCode}`,
        });
      }
    }

    if (propId && b.update_property_status) {
      await sb.from('properties').update({
        followup_status: b.operation_type === 'rent' ? 'rented' : 'sold',
        sold_price: Number(b.deal_value) || null, sold_date: dealDate, updated_at: new Date().toISOString(),
      }).eq('id', propId);
    }

    await logAudit(req.user.id, 'acc_deal_created', 'acc_deals', deal.id, `تسجيل صفقة ${dealCode} بقيمة ${b.deal_value} د.ك`);
    res.status(201).json({ id: deal.id, deal_code: dealCode, villa_share_amount: calc.villa_share_amount, message: `تم تسجيل الصفقة ${dealCode} وتوزيع العمولات بنجاح` });
  });

  app.post('/api/accounting/revenues', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_revenues')) return res.status(403).json({ error: 'لا تملك صلاحية تسجيل الإيرادات' });
    const sb = getSupabase();
    const b = req.body || {};
    const amt = Number(b.amount) || 0;
    const rec = b.status === 'due' ? 0 : (b.status === 'partial' ? Math.min(amt, Number(b.received_amount) || 0) : amt);
    const rem = Math.max(0, amt - rec);
    const code = genCode('REV');
    const { data } = await sb.from('acc_revenues').insert({
      rev_code: code, category_name: String(b.category_name || 'إيرادات أخرى'), amount: amt, received_amount: rec,
      remaining_amount: rem, status: rem <= 0 ? 'received' : (rec > 0 ? 'partial' : 'due'),
      rev_date: b.rev_date || new Date().toISOString().slice(0, 10), payer_name: String(b.payer_name || ''),
      payment_method: String(b.payment_method || 'تحويل بنكي'), account_id: b.account_id ? Number(b.account_id) : null,
      notes: String(b.notes || ''), created_by: req.user.id,
    }).select('id').single();
    if (rec > 0 && b.account_id) {
      const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', Number(b.account_id)).single();
      await sb.from('acc_accounts').update({ current_balance: (Number(acc.current_balance) || 0) + rec }).eq('id', Number(b.account_id));
    }
    await logAudit(req.user.id, 'acc_revenue_created', 'acc_revenues', data.id, `تسجيل إيراد ${code}: ${amt} د.ك`);
    res.status(201).json({ id: data.id, rev_code: code, message: 'تم تسجيل الإيراد بنجاح' });
  });

  app.post('/api/accounting/expenses', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_expenses')) return res.status(403).json({ error: 'لا تملك صلاحية تسجيل المصروفات' });
    const sb = getSupabase();
    const b = req.body || {};
    const amt = Number(b.amount) || 0;
    const isRec = Boolean(b.is_recurring);
    const status = isRec && !b.confirm_paid_now ? 'due' : (b.status === 'due' ? 'due' : 'paid');
    const paid = status === 'paid' ? amt : 0;
    const code = genCode('EXP');
    const { data } = await sb.from('acc_expenses').insert({
      exp_code: code, category_name: String(b.category_name || 'مصروفات أخرى'), amount: amt, paid_amount: paid,
      remaining_amount: Math.max(0, amt - paid), status, exp_date: b.exp_date || new Date().toISOString().slice(0, 10),
      beneficiary_name: String(b.beneficiary_name || ''), payment_method: String(b.payment_method || 'نقدي'),
      account_id: b.account_id ? Number(b.account_id) : null, is_recurring: isRec, recurring_day: b.recurring_day ? Number(b.recurring_day) : 1,
      next_due_date: b.next_due_date || null, attachment_url: String(b.attachment_url || ''), notes: String(b.notes || ''),
      created_by: req.user.id, created_by_name: req.user.full_name || '',
    }).select('id').single();
    if (paid > 0 && b.account_id) {
      const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', Number(b.account_id)).single();
      await sb.from('acc_accounts').update({ current_balance: (Number(acc.current_balance) || 0) - paid }).eq('id', Number(b.account_id));
    }
    await logAudit(req.user.id, 'acc_expense_created', 'acc_expenses', data.id, `تسجيل مصروف ${code}: ${amt} د.ك`);
    res.status(201).json({ id: data.id, exp_code: code, message: 'تم تسجيل المصروف بنجاح' });
  });

  app.post('/api/accounting/expenses/:id/confirm-payment', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_expenses')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('acc_expenses').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'المصروف غير موجود' });
    const accId = Number(req.body?.account_id || ex.account_id);
    if (!accId) return res.status(400).json({ error: 'يرجى تحديد الصندوق أو الحساب البنكي للدفع' });
    await sb.from('acc_expenses').update({ paid_amount: ex.amount, remaining_amount: 0, status: 'paid', account_id: accId }).eq('id', id);
    const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', accId).single();
    await sb.from('acc_accounts').update({ current_balance: (Number(acc.current_balance) || 0) - (Number(ex.remaining_amount) || Number(ex.amount)) }).eq('id', accId);
    await logAudit(req.user.id, 'acc_expense_paid', 'acc_expenses', id, `تأكيد دفع المصروف ${ex.exp_code}`);
    res.json({ message: 'تم تأكيد الدفع وتحديث الرصيد بنجاح' });
  });

  app.post('/api/accounting/vouchers', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_vouchers')) return res.status(403).json({ error: 'لا تملك صلاحية إصدار السندات' });
    const sb = getSupabase();
    const b = req.body || {};
    const vType = b.voucher_type === 'payment' ? 'payment' : 'receipt';
    const amt = Number(b.amount);
    const accId = Number(b.account_id);
    if (!(amt > 0) || !accId || !String(b.party_name || '').trim()) return res.status(400).json({ error: 'يرجى إدخال الاسم والمبلغ والحساب المالي' });
    const code = genCode(vType === 'receipt' ? 'RV' : 'PV');
    const words = numberToArabicWords(amt);
    const { data } = await sb.from('acc_vouchers').insert({
      voucher_code: code, voucher_type: vType, voucher_date: b.voucher_date || new Date().toISOString().slice(0, 10),
      party_name: String(b.party_name).trim(), amount: amt, amount_words: words, reason: String(b.reason || ''),
      category_name: String(b.category_name || ''), payment_method: String(b.payment_method || 'نقدي'),
      account_id: accId, deal_id: b.deal_id ? Number(b.deal_id) : null, receivable_id: b.receivable_id ? Number(b.receivable_id) : null,
      notes: String(b.notes || ''), issuer_name: req.user.full_name || 'المسؤول', created_by: req.user.id,
    }).select('id').single();

    const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', accId).single();
    const nextBal = vType === 'receipt' ? (Number(acc.current_balance) || 0) + amt : (Number(acc.current_balance) || 0) - amt;
    await sb.from('acc_accounts').update({ current_balance: nextBal }).eq('id', accId);

    if (b.receivable_id) {
      const { data: rec } = await sb.from('acc_receivables').select('*').eq('id', Number(b.receivable_id)).maybeSingle();
      if (rec) {
        const newPaid = (Number(rec.paid_amount) || 0) + amt;
        const newRem = Math.max(0, (Number(rec.total_amount) || 0) - newPaid);
        await sb.from('acc_receivables').update({ paid_amount: newPaid, remaining_amount: newRem, status: newRem <= 0 ? 'settled' : 'partial' }).eq('id', rec.id);
      }
    }

    await logAudit(req.user.id, 'acc_voucher_issued', 'acc_vouchers', data.id, `إصدار ${vType === 'receipt' ? 'سند قبض' : 'سند صرف'} ${code} بمبلغ ${amt} د.ك`);
    res.status(201).json({ id: data.id, voucher_code: code, amount_words: words, message: `تم اعتماد السند ${code} وتحديث الأرصدة` });
  });

  app.post('/api/accounting/employees', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الموظفين والرواتب' });
    const sb = getSupabase();
    const b = req.body || {};
    if (!String(b.full_name || '').trim()) return res.status(400).json({ error: 'اسم الموظف مطلوب' });
    const code = genCode('EMP');
    const { data } = await sb.from('acc_employees').insert({
      emp_code: code, staff_id: b.staff_id ? Number(b.staff_id) : null, full_name: String(b.full_name).trim(),
      job_title: String(b.job_title || 'موظف'), hire_date: b.hire_date || new Date().toISOString().slice(0, 10),
      base_salary: Number(b.base_salary) || 0, allowances: Number(b.allowances) || 0,
      payment_method: String(b.payment_method || 'تحويل بنكي'), employment_status: String(b.employment_status || 'active'),
      salary_eligibility: String(b.salary_eligibility || 'eligible'), notes: String(b.notes || ''),
    }).select('id').single();
    await logAudit(req.user.id, 'acc_employee_added', 'acc_employees', data.id, `إضافة ملف راتب للموظف: ${b.full_name}`);
    res.status(201).json({ id: data.id, emp_code: code, message: 'تمت إضافة الموظف إلى سجل الرواتب' });
  });

  app.put('/api/accounting/employees/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('acc_employees').select('*').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'الموظف غير موجود' });
    const b = req.body || {};
    const hist = parseJson(ex.salary_history_json, []);
    if (b.base_salary !== undefined && Number(b.base_salary) !== Number(ex.base_salary)) {
      hist.unshift({ old_salary: ex.base_salary, new_salary: Number(b.base_salary), changed_at: new Date().toISOString(), by: req.user.full_name || '' });
    }
    await sb.from('acc_employees').update({
      full_name: String(b.full_name ?? ex.full_name).trim(), job_title: String(b.job_title ?? ex.job_title),
      base_salary: b.base_salary !== undefined ? Number(b.base_salary) : ex.base_salary,
      allowances: b.allowances !== undefined ? Number(b.allowances) : ex.allowances,
      payment_method: String(b.payment_method ?? ex.payment_method), employment_status: String(b.employment_status ?? ex.employment_status),
      salary_eligibility: String(b.salary_eligibility ?? ex.salary_eligibility), stop_from: b.stop_from ?? ex.stop_from,
      stop_to: b.stop_to ?? ex.stop_to, notes: String(b.notes ?? ex.notes), salary_history_json: hist,
    }).eq('id', id);
    res.json({ message: 'تم تحديث بيانات الموظف والراتب الأساسي مع حفظ السجل السابق' });
  });

  app.post('/api/accounting/payroll/generate', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'لا تملك صلاحية إنشاء كشف الرواتب' });
    const sb = getSupabase();
    const monthKey = String(req.body?.month_key || new Date().toISOString().slice(0, 7));
    const { data: emps } = await sb.from('acc_employees').select('*').eq('employment_status', 'active');
    const rows = (emps || []).map((e) => {
      const isStopped = e.salary_eligibility === 'stopped_period';
      const isHeld = e.salary_eligibility === 'suspended_payout';
      const net = isStopped ? 0 : (Number(e.base_salary) || 0) + (Number(e.allowances) || 0);
      return {
        month_key: monthKey, employee_id: e.id, employee_name: e.full_name, base_salary: e.base_salary,
        allowances: e.allowances, bonuses: 0, deductions: 0, net_due: net, paid_amount: 0,
        remaining_amount: net, status: isStopped ? 'stopped' : (isHeld ? 'held' : 'pending'), payment_method: e.payment_method,
      };
    });
    if (rows.length) await sb.from('acc_payroll_runs').upsert(rows, { onConflict: 'month_key,employee_id', ignoreDuplicates: true });
    await logAudit(req.user.id, 'acc_payroll_generated', 'acc_payroll_runs', null, `توليد كشف رواتب شهر ${monthKey}`);
    res.status(201).json({ message: `تم تجهيز كشف رواتب ${monthKey}` });
  });

  app.put('/api/accounting/payroll/:id', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: row } = await sb.from('acc_payroll_runs').select('*').eq('id', id).maybeSingle();
    if (!row) return res.status(404).json({ error: 'سجل الراتب غير موجود' });
    const b = req.body || {};
    const bonuses = b.bonuses !== undefined ? Number(b.bonuses) : Number(row.bonuses);
    const deductions = b.deductions !== undefined ? Number(b.deductions) : Number(row.deductions);
    const netDue = b.status === 'stopped' ? 0 : Math.max(0, Number(row.base_salary) + Number(row.allowances) + bonuses - deductions);
    let paidAmt = Number(row.paid_amount);
    let status = b.status || row.status;
    let paidDate = row.paid_date;
    const payNow = Number(b.pay_amount) || 0;
    if (payNow > 0) {
      if (row.status === 'paid' || Number(row.remaining_amount) <= 0) {
        return res.status(409).json({ error: `تم صرف راتب ${row.employee_name} لشهر ${row.month_key} مسبقاً` });
      }
      if (!b.account_id) return res.status(400).json({ error: 'يرجى تحديد الصندوق أو الحساب البنكي لصرف الراتب' });
      paidAmt += payNow;
      paidDate = new Date().toISOString().slice(0, 10);
      const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', Number(b.account_id)).single();
      await sb.from('acc_accounts').update({ current_balance: (Number(acc.current_balance) || 0) - payNow }).eq('id', Number(b.account_id));
      await sb.from('acc_expenses').insert({
        exp_code: genCode('EXP'), category_name: 'رواتب الموظفين', amount: payNow, paid_amount: payNow,
        remaining_amount: 0, status: 'paid', exp_date: paidDate, beneficiary_name: row.employee_name,
        payment_method: b.payment_method || row.payment_method, account_id: Number(b.account_id),
        notes: `صرف راتب شهر ${row.month_key}`, created_by: req.user.id, created_by_name: req.user.full_name || '',
      });
      await sb.from('acc_vouchers').insert({
        voucher_code: genCode('PV'), voucher_type: 'payment', voucher_date: paidDate, party_name: row.employee_name,
        amount: payNow, amount_words: numberToArabicWords(payNow), reason: `صرف راتب شهر ${row.month_key}`,
        category_name: 'رواتب الموظفين', payment_method: b.payment_method || row.payment_method,
        account_id: Number(b.account_id), notes: 'سند صرف راتب تلقائي', issuer_name: req.user.full_name || 'المسؤول', created_by: req.user.id,
      });
    }
    const rem = status === 'stopped' ? 0 : Math.max(0, netDue - paidAmt);
    if (status !== 'held' && status !== 'stopped') status = rem <= 0 && netDue > 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'pending');
    await sb.from('acc_payroll_runs').update({
      bonuses, deductions, net_due: netDue, paid_amount: paidAmt, remaining_amount: rem,
      status, paid_date: paidDate, payment_method: b.payment_method || row.payment_method, notes: b.notes !== undefined ? String(b.notes) : row.notes,
    }).eq('id', id);
    await logAudit(req.user.id, 'acc_payroll_updated', 'acc_payroll_runs', id, `تحديث/صرف راتب ${row.employee_name} (${row.month_key})`);
    res.json({ message: 'تم تحديث سجل الراتب بنجاح' });
  });

  app.post('/api/accounting/payroll/bulk-pay', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
    const sb = getSupabase();
    const { ids = [], account_id } = req.body || {};
    const accId = Number(account_id);
    if (!accId || !Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'حدد الموظفين والحساب المالي' });
    let paidCount = 0;
    const today = new Date().toISOString().slice(0, 10);
    for (const rawId of ids) {
      const { data: row } = await sb.from('acc_payroll_runs').select('*').eq('id', Number(rawId)).maybeSingle();
      if (!row || row.status === 'paid' || row.status === 'stopped' || Number(row.remaining_amount) <= 0) continue;
      const amt = Number(row.remaining_amount);
      const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', accId).single();
      await sb.from('acc_accounts').update({ current_balance: (Number(acc.current_balance) || 0) - amt }).eq('id', accId);
      await sb.from('acc_expenses').insert({
        exp_code: genCode('EXP'), category_name: 'رواتب الموظفين', amount: amt, paid_amount: amt,
        remaining_amount: 0, status: 'paid', exp_date: today, beneficiary_name: row.employee_name,
        payment_method: row.payment_method, account_id: accId, notes: `صرف جماعي لراتب ${row.month_key}`,
        created_by: req.user.id, created_by_name: req.user.full_name || '',
      });
      await sb.from('acc_vouchers').insert({
        voucher_code: genCode('PV'), voucher_type: 'payment', voucher_date: today, party_name: row.employee_name,
        amount: amt, amount_words: numberToArabicWords(amt), reason: `صرف راتب شهر ${row.month_key}`,
        category_name: 'رواتب الموظفين', payment_method: row.payment_method, account_id: accId,
        notes: 'سند صرف راتب جماعي تلقائي', issuer_name: req.user.full_name || 'المسؤول', created_by: req.user.id,
      });
      await sb.from('acc_payroll_runs').update({ paid_amount: row.net_due, remaining_amount: 0, status: 'paid', paid_date: today }).eq('id', row.id);
      paidCount++;
    }
    await logAudit(req.user.id, 'acc_payroll_bulk_paid', 'acc_payroll_runs', null, `صرف رواتب جماعي (${paidCount} موظف)`);
    res.json({ paid_count: paidCount, message: `تم صرف ${paidCount} راتب وإصدار سندات الصرف تلقائياً` });
  });

  app.post('/api/accounting/cancel', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_cancel')) return res.status(403).json({ error: 'لا تملك صلاحية إلغاء العمليات المالية' });
    const sb = getSupabase();
    const { entity_type, id, reason = '' } = req.body || {};
    if (!['revenue', 'expense', 'voucher'].includes(entity_type) || !id || !String(reason).trim()) {
      return res.status(400).json({ error: 'يرجى تحديد العملية وسبب الإلغاء' });
    }
    const tbl = entity_type === 'revenue' ? 'acc_revenues' : (entity_type === 'expense' ? 'acc_expenses' : 'acc_vouchers');
    const { data: row } = await sb.from(tbl).select('*').eq('id', Number(id)).maybeSingle();
    if (!row) return res.status(404).json({ error: 'السجل غير موجود' });
    if (row.is_cancelled) return res.status(400).json({ error: 'العملية ملغاة مسبقاً' });

    await sb.from(tbl).update({ is_cancelled: true, cancel_reason: String(reason).trim(), cancelled_by: req.user.id, cancelled_at: new Date().toISOString() }).eq('id', row.id);
    if (row.account_id) {
      const { data: acc } = await sb.from('acc_accounts').select('current_balance').eq('id', Number(row.account_id)).single();
      let delta = 0;
      if (entity_type === 'revenue') delta = -Number(row.received_amount || 0);
      else if (entity_type === 'expense') delta = Number(row.paid_amount || 0);
      else delta = row.voucher_type === 'receipt' ? -Number(row.amount || 0) : Number(row.amount || 0);
      if (delta !== 0) await sb.from('acc_accounts').update({ current_balance: (Number(acc.current_balance) || 0) + delta }).eq('id', Number(row.account_id));
    }
    await logAudit(req.user.id, 'acc_operation_cancelled', tbl, row.id, `إلغاء محاسبي (${entity_type} #${row.id}): ${reason}`);
    res.json({ message: 'تم إلغاء العملية محاسبياً وعكس الأثر على الرصيد دون حذف السجل' });
  });

  app.post('/api/accounting/closings', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_closing')) return res.status(403).json({ error: 'لا تملك صلاحية الإقفال الشهري' });
    const sb = getSupabase();
    const monthKey = String(req.body?.month_key || new Date().toISOString().slice(0, 7));
    const [{ data: revs }, { data: exps }, { data: vchs }, { data: accs }, { data: pays }] = await Promise.all([
      sb.from('acc_revenues').select('received_amount, rev_date, is_cancelled'),
      sb.from('acc_expenses').select('paid_amount, exp_date, is_cancelled'),
      sb.from('acc_vouchers').select('amount, voucher_type, voucher_date, is_cancelled'),
      sb.from('acc_accounts').select('current_balance, account_type').eq('is_active', true),
      sb.from('acc_payroll_runs').select('paid_amount, remaining_amount').eq('month_key', monthKey),
    ]);
    const totalRevs = (revs || []).filter((r) => !r.is_cancelled && String(r.rev_date).startsWith(monthKey)).reduce((s, r) => s + (Number(r.received_amount) || 0), 0);
    const totalExps = (exps || []).filter((e) => !e.is_cancelled && String(e.exp_date).startsWith(monthKey)).reduce((s, e) => s + (Number(e.paid_amount) || 0), 0);
    const receipts = (vchs || []).filter((v) => !v.is_cancelled && v.voucher_type === 'receipt' && String(v.voucher_date).startsWith(monthKey)).reduce((s, v) => s + (Number(v.amount) || 0), 0);
    const payments = (vchs || []).filter((v) => !v.is_cancelled && v.voucher_type === 'payment' && String(v.voucher_date).startsWith(monthKey)).reduce((s, v) => s + (Number(v.amount) || 0), 0);
    const cashEnd = (accs || []).filter((a) => a.account_type === 'cash').reduce((s, a) => s + (Number(a.current_balance) || 0), 0);
    const bankEnd = (accs || []).filter((a) => a.account_type === 'bank').reduce((s, a) => s + (Number(a.current_balance) || 0), 0);
    const salPaid = (pays || []).reduce((s, p) => s + (Number(p.paid_amount) || 0), 0);
    const salDue = (pays || []).reduce((s, p) => s + (Number(p.remaining_amount) || 0), 0);
    const details = { cash_end: cashEnd, bank_end: bankEnd, receipts, payments, salaries_paid: salPaid, salaries_due: salDue };

    const { data: ex } = await sb.from('acc_monthly_closings').select('id, is_closed').eq('month_key', monthKey).maybeSingle();
    if (ex?.is_closed) return res.status(409).json({ error: `تم إقفال شهر ${monthKey} مسبقاً` });
    await sb.from('acc_monthly_closings').upsert({
      month_key: monthKey, is_closed: true, total_revenues: totalRevs, total_expenses: totalExps,
      net_profit: totalRevs - totalExps, total_balances: cashEnd + bankEnd, details_json: details,
      closed_by: req.user.id, closed_by_name: req.user.full_name || '', notes: String(req.body?.notes || ''),
      closed_at: new Date().toISOString(),
    }, { onConflict: 'month_key' });
    await logAudit(req.user.id, 'acc_month_closed', 'acc_monthly_closings', null, `إقفال مالي لشهر ${monthKey}`);
    res.status(201).json({ message: `تم الإقفال الشهري لشهر ${monthKey} وترحيل الأرصدة بنجاح` });
  });

  app.post('/api/accounting/closings/:monthKey/reopen', requireAuth, isInternalOnly, async (req, res) => {
    if (!hasPerm(req.user, 'acc_closing')) return res.status(403).json({ error: 'لا تملك صلاحية إعادة فتح الشهر المقفول' });
    const sb = getSupabase();
    const mk = String(req.params.monthKey);
    await sb.from('acc_monthly_closings').update({ is_closed: false, reopened_by: req.user.id, reopened_at: new Date().toISOString() }).eq('month_key', mk);
    await logAudit(req.user.id, 'acc_month_reopened', 'acc_monthly_closings', null, `إعادة فتح الشهر المالي ${mk}`);
    res.json({ message: `تمت إعادة فتح الشهر ${mk} للتعديل` });
  });
}
