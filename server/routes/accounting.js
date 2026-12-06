import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_REVENUE_CATEGORIES,
  DEFAULT_RECEIPT_REASONS,
  numberToArabicWords,
  calculateDealCommission,
} from '../../shared/accountingHelpers.js';

const router = express.Router();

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

function ensureSeeded() {
  const ins = db.prepare('INSERT OR IGNORE INTO acc_categories (kind, name, is_active, is_system, sort_order) VALUES (?, ?, 1, 1, ?)');
  const catCount = db.prepare('SELECT COUNT(*) AS c FROM acc_categories').get()?.c || 0;
  if (catCount === 0) {
    DEFAULT_EXPENSE_CATEGORIES.forEach((n, i) => ins.run('expense', n, i + 1));
    DEFAULT_REVENUE_CATEGORIES.forEach((n, i) => ins.run('revenue', n, i + 1));
  }
  const rrCount = db.prepare(`SELECT COUNT(*) AS c FROM acc_categories WHERE kind = 'receipt_reason'`).get()?.c || 0;
  if (rrCount === 0) {
    DEFAULT_RECEIPT_REASONS.forEach((n, i) => ins.run('receipt_reason', n, i + 1));
  }
  const accCount = db.prepare('SELECT COUNT(*) AS c FROM acc_accounts').get()?.c || 0;
  if (accCount === 0) {
    db.prepare(`INSERT INTO acc_accounts (name, account_type, opening_balance, current_balance, is_active) VALUES ('الصندوق النقدي الرئيسي', 'cash', 0, 0, 1)`).run();
    db.prepare(`INSERT INTO acc_accounts (name, account_type, bank_name, opening_balance, current_balance, is_active) VALUES ('الحساب البنكي الرئيسي', 'bank', 'بنك الكويت الوطني', 0, 0, 1)`).run();
  }
}

function nextCode(prefix, table, col) {
  const count = (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get()?.c || 0) + 1;
  let candidate = `${prefix}-${String(count).padStart(4, '0')}`;
  while (db.prepare(`SELECT id FROM ${table} WHERE ${col} = ?`).get(candidate)) {
    candidate = `${prefix}-${Date.now().toString().slice(-6)}`;
  }
  return candidate;
}

router.get('/bootstrap', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض قسم الحسابات' });
  ensureSeeded();

  const { from = '', to = '' } = req.query || {};
  const inRange = (d) => {
    const dt = String(d || '').slice(0, 10);
    if (!dt) return true;
    if (from && dt < String(from)) return false;
    if (to && dt > String(to)) return false;
    return true;
  };

  const categories = db.prepare('SELECT * FROM acc_categories ORDER BY kind, sort_order, id').all();
  const accounts = db.prepare('SELECT * FROM acc_accounts ORDER BY id ASC').all();
  const transfers = db.prepare('SELECT * FROM acc_account_transfers ORDER BY id DESC LIMIT 100').all();
  const deals = db.prepare('SELECT * FROM acc_deals ORDER BY id DESC').all().map((d) => ({
    ...d,
    parties_json: parseJson(d.parties_json, []),
    attachments_json: parseJson(d.attachments_json, []),
  }));
  const revenues = db.prepare('SELECT * FROM acc_revenues ORDER BY id DESC').all();
  const expenses = db.prepare('SELECT * FROM acc_expenses ORDER BY id DESC').all();
  const receivables = db.prepare('SELECT * FROM acc_receivables ORDER BY id DESC').all();
  const vouchers = db.prepare('SELECT * FROM acc_vouchers ORDER BY id DESC').all();
  const employees = db.prepare('SELECT * FROM acc_employees ORDER BY id DESC').all().map((e) => ({
    ...e,
    salary_history_json: parseJson(e.salary_history_json, []),
  }));
  const payrollRuns = db.prepare('SELECT * FROM acc_payroll_runs ORDER BY month_key DESC, id ASC').all();
  const closings = db.prepare('SELECT * FROM acc_monthly_closings ORDER BY month_key DESC').all().map((c) => ({
    ...c,
    details_json: parseJson(c.details_json, {}),
  }));

  const rangeRevs = revenues.filter((r) => !r.is_cancelled && inRange(r.rev_date));
  const rangeExps = expenses.filter((e) => !e.is_cancelled && inRange(e.exp_date) && (!e.is_recurring || e.status !== 'due'));
  const totalRevenues = rangeRevs.reduce((s, r) => s + (Number(r.received_amount) || 0), 0);
  const totalExpenses = rangeExps.reduce((s, e) => s + (Number(e.paid_amount) || 0), 0);
  const netProfit = totalRevenues - totalExpenses;

  const villaDue = receivables.filter((r) => r.direction === 'receivable' && r.status !== 'settled').reduce((s, r) => s + (Number(r.remaining_amount) || 0), 0);
  const partnersDue = receivables.filter((r) => r.direction === 'payable' && ['office', 'broker'].includes(r.party_type) && r.status !== 'settled').reduce((s, r) => s + (Number(r.remaining_amount) || 0), 0);
  const payrollDue = payrollRuns.filter((p) => !['paid', 'stopped'].includes(p.status)).reduce((s, p) => s + (Number(p.remaining_amount) || 0), 0);
  const cashBalance = accounts.filter((a) => a.account_type === 'cash' && a.is_active).reduce((s, a) => s + (Number(a.current_balance) || 0), 0);
  const bankBalance = accounts.filter((a) => a.account_type === 'bank' && a.is_active).reduce((s, a) => s + (Number(a.current_balance) || 0), 0);

  const properties = db.prepare(`SELECT id, property_code, operation_type, property_type, governorate, area, asking_price, followup_status FROM properties WHERE COALESCE(is_deleted, 0) = 0 AND COALESCE(is_draft, 0) = 0 ORDER BY id DESC`).all();
  const offices = db.prepare(`SELECT id, office_name FROM cooperating_offices WHERE COALESCE(is_active, 1) = 1 ORDER BY office_name`).all();
  const brokers = db.prepare(`SELECT id, full_name, phone FROM external_brokers WHERE is_active = 1 ORDER BY full_name`).all();
  const staff = db.prepare(`SELECT id, full_name, job_title, phone FROM our_staff WHERE is_active = 1 ORDER BY full_name`).all();

  res.json({
    summary: {
      total_revenues: totalRevenues,
      total_expenses: totalExpenses,
      net_profit: netProfit,
      villa_commissions_due: villaDue,
      partners_due: partnersDue,
      salaries_due: payrollDue,
      cash_balance: cashBalance,
      bank_balance: bankBalance,
      total_balances: cashBalance + bankBalance,
    },
    categories,
    accounts,
    transfers,
    deals,
    revenues,
    expenses,
    receivables,
    vouchers,
    employees,
    payroll_runs: payrollRuns,
    closings,
    refs: { properties, offices, brokers, staff },
  });
});

// Categories
router.post('/categories', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_expenses') && !hasPerm(req.user, 'acc_revenues')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة التصنيفات' });
  const { kind, name } = req.body || {};
  if (!['expense', 'revenue'].includes(kind) || !String(name || '').trim()) return res.status(400).json({ error: 'النوع والاسم مطلوبان' });
  try {
    const info = db.prepare('INSERT INTO acc_categories (kind, name, is_active, is_system, sort_order) VALUES (?, ?, 1, 0, 99)').run(kind, String(name).trim());
    res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تمت إضافة التصنيف' });
  } catch {
    res.status(409).json({ error: 'التصنيف موجود مسبقاً' });
  }
});

router.put('/categories/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_expenses') && !hasPerm(req.user, 'acc_revenues')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM acc_categories WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'التصنيف غير موجود' });
  db.prepare('UPDATE acc_categories SET name = ?, is_active = ? WHERE id = ?').run(
    String(req.body?.name ?? ex.name).trim(),
    req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : ex.is_active,
    id
  );
  res.json({ message: 'تم تحديث التصنيف' });
});

// Accounts & Transfers
router.post('/accounts', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الصناديق والحسابات' });
  const b = req.body || {};
  if (!String(b.name || '').trim()) return res.status(400).json({ error: 'اسم الحساب أو الصندوق مطلوب' });
  const ob = Number(b.opening_balance) || 0;
  const info = db.prepare(`
    INSERT INTO acc_accounts (name, account_type, bank_name, account_number, opening_balance, current_balance, is_active, notes)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(String(b.name).trim(), b.account_type === 'bank' ? 'bank' : 'cash', String(b.bank_name || ''), String(b.account_number || ''), ob, ob, String(b.notes || ''));
  logAudit(req.user.id, 'acc_account_created', 'acc_accounts', Number(info.lastInsertRowid), `إضافة حساب مالي: ${b.name}`);
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تمت إضافة الحساب المالي بنجاح' });
});

router.put('/accounts/:id/reconcile', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const actual = Number(req.body?.actual_balance);
  if (!Number.isFinite(actual)) return res.status(400).json({ error: 'أدخل الرصيد الفعلي الصحيح' });
  db.prepare(`UPDATE acc_accounts SET actual_balance = ?, last_reconciled_at = datetime('now') WHERE id = ?`).run(actual, id);
  logAudit(req.user.id, 'acc_account_reconciled', 'acc_accounts', id, `مطابقة رصيد الحساب #${id} بالرصيد الفعلي ${actual}`);
  res.json({ message: 'تمت مطابقة الرصيد بنجاح' });
});

router.post('/transfers', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'لا تملك صلاحية التحويل بين الحسابات' });
  const { from_account_id, to_account_id, amount, transfer_date, notes = '' } = req.body || {};
  const amt = Number(amount);
  if (!from_account_id || !to_account_id || Number(from_account_id) === Number(to_account_id) || !(amt > 0)) {
    return res.status(400).json({ error: 'يرجى تحديد حسابين مختلفين ومبلغ صحيح' });
  }
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(amt, Number(from_account_id));
    db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(amt, Number(to_account_id));
    const info = db.prepare(`INSERT INTO acc_account_transfers (from_account_id, to_account_id, amount, transfer_date, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(Number(from_account_id), Number(to_account_id), amt, transfer_date || new Date().toISOString().slice(0, 10), String(notes), req.user.id);
    db.exec('COMMIT;');
    logAudit(req.user.id, 'acc_transfer', 'acc_account_transfers', Number(info.lastInsertRowid), `تحويل داخلي بمبلغ ${amt} د.ك`);
    res.status(201).json({ message: 'تم التحويل الداخلي دون التأثير على الإيرادات أو المصروفات' });
  } catch (e) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: e.message });
  }
});

// Deals & Commission Distribution
router.post('/deals', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_deals')) return res.status(403).json({ error: 'لا تملك صلاحية تسجيل الصفقات والعمولات' });
  ensureSeeded();
  const b = req.body || {};
  const propId = b.property_id ? Number(b.property_id) : null;
  if (propId) {
    const dup = db.prepare('SELECT id, deal_code FROM acc_deals WHERE property_id = ?').get(propId);
    if (dup) return res.status(409).json({ error: `تم تسجيل صفقة مسبقاً لهذا العقار برقم ${dup.deal_code}` });
  }

  const calc = calculateDealCommission({
    dealValue: b.deal_value,
    commissionMode: b.commission_mode || 'percent',
    commissionRate: b.commission_rate ?? 1,
    fixedCommission: b.fixed_commission,
    villaShareMode: b.villa_share_mode || 'percent',
    villaShareValue: b.villa_share_value ?? 100,
    parties: b.parties || [],
  });
  if (calc.exceeds) return res.status(400).json({ error: 'إجمالي الحصص يتجاوز إجمالي العمولة' });
  if (!calc.is_balanced) return res.status(400).json({ error: `يجب توزيع كامل العمولة قبل الاعتماد (المتبقي: ${calc.unallocated_amount} د.ك)` });

  const dealCode = nextCode('DL', 'acc_deals', 'deal_code');
  const receivedAmt = Math.max(0, Number(b.received_amount) || 0);
  const remainingAmt = Math.max(0, calc.villa_share_amount - receivedAmt);
  const dealDate = b.deal_date || new Date().toISOString().slice(0, 10);

  db.exec('BEGIN TRANSACTION;');
  try {
    const info = db.prepare(`
      INSERT INTO acc_deals (
        deal_code, property_id, property_code, is_external_deal, property_type, operation_type, area, property_summary,
        deal_date, deal_value, commission_mode, commission_rate, total_commission,
        villa_share_mode, villa_share_value, villa_share_amount, parties_json,
        collected_by, received_amount, remaining_amount, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)
    `).run(
      dealCode, propId, String(b.property_code || ''), b.is_external_deal ? 1 : 0,
      String(b.property_type || ''), String(b.operation_type || 'sale'), String(b.area || ''), String(b.property_summary || ''),
      dealDate, Number(b.deal_value) || 0, b.commission_mode || 'percent', Number(b.commission_rate ?? 1), calc.total_commission,
      b.villa_share_mode || 'percent', Number(b.villa_share_value ?? 100), calc.villa_share_amount, JSON.stringify(calc.parties),
      String(b.collected_by || 'villa'), receivedAmt, remainingAmt, String(b.notes || ''), req.user.id
    );
    const dealId = Number(info.lastInsertRowid);

    // Only Villa's share counts as company revenue
    if (calc.villa_share_amount > 0) {
      const revCat = b.is_external_deal ? 'عمولات الصفقات الخارجية' : (calc.parties.length ? 'عمولات الصفقات المشتركة' : (b.operation_type === 'rent' ? 'عمولات تأجير العقارات' : (b.operation_type === 'exchange' ? 'عمولات البدل العقاري' : 'عمولات بيع العقارات')));
      const revCode = nextCode('REV', 'acc_revenues', 'rev_code');
      const revStatus = remainingAmt <= 0 ? 'received' : (receivedAmt > 0 ? 'partial' : 'due');
      db.prepare(`
        INSERT INTO acc_revenues (rev_code, category_name, deal_id, amount, received_amount, remaining_amount, status, rev_date, payer_name, account_id, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(revCode, revCat, dealId, calc.villa_share_amount, receivedAmt, remainingAmt, revStatus, dealDate, String(b.payer_name || 'صفقة عقارية'), b.account_id ? Number(b.account_id) : null, `حصة فيلا من الصفقة ${dealCode}`, req.user.id);

      if (receivedAmt > 0 && b.account_id) {
        db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(receivedAmt, Number(b.account_id));
      }
      if (remainingAmt > 0) {
        db.prepare(`INSERT INTO acc_receivables (rec_code, direction, party_type, party_name, deal_id, total_amount, paid_amount, remaining_amount, due_date, status, notes) VALUES (?, 'receivable', 'villa', 'عمولة مستحقة لشركة فيلا', ?, ?, ?, ?, ?, ?, ?)`)
          .run(nextCode('REC', 'acc_receivables', 'rec_code'), dealId, calc.villa_share_amount, receivedAmt, remainingAmt, dealDate, receivedAmt > 0 ? 'partial' : 'open', `متبقي عمولة الصفقة ${dealCode}`);
      }
    }

    // Participating offices / brokers payables
    for (const p of calc.parties) {
      if (p.amount <= 0) continue;
      const pPaid = Number(p.paid_amount) || 0;
      const pRem = Math.max(0, p.amount - pPaid);
      if (pRem > 0) {
        db.prepare(`INSERT INTO acc_receivables (rec_code, direction, party_type, party_id, party_name, deal_id, total_amount, paid_amount, remaining_amount, due_date, status, notes) VALUES (?, 'payable', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(nextCode('PAY', 'acc_receivables', 'rec_code'), p.party_type || 'broker', p.party_id ? Number(p.party_id) : null, String(p.party_name || 'طرف مشارك'), dealId, p.amount, pPaid, pRem, dealDate, pPaid > 0 ? 'partial' : 'open', `حصة عمولة من الصفقة ${dealCode}`);
      }
    }

    if (propId && b.update_property_status) {
      db.prepare(`UPDATE properties SET followup_status = ?, sold_price = ?, sold_date = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(b.operation_type === 'rent' ? 'rented' : 'sold', Number(b.deal_value) || null, dealDate, propId);
    }

    db.exec('COMMIT;');
    logAudit(req.user.id, 'acc_deal_created', 'acc_deals', dealId, `تسجيل صفقة ${dealCode} بقيمة ${b.deal_value} د.ك (حصة فيلا: ${calc.villa_share_amount})`);
    res.status(201).json({ id: dealId, deal_code: dealCode, villa_share_amount: calc.villa_share_amount, message: `تم تسجيل الصفقة ${dealCode} وتوزيع العمولات بنجاح` });
  } catch (e) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: e.message });
  }
});

// Revenues & Expenses
router.post('/revenues', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_revenues')) return res.status(403).json({ error: 'لا تملك صلاحية تسجيل الإيرادات' });
  const b = req.body || {};
  const amt = Number(b.amount) || 0;
  const rec = b.status === 'due' ? 0 : (b.status === 'partial' ? Math.min(amt, Number(b.received_amount) || 0) : amt);
  const rem = Math.max(0, amt - rec);
  const status = rem <= 0 ? 'received' : (rec > 0 ? 'partial' : 'due');
  const code = nextCode('REV', 'acc_revenues', 'rev_code');
  const info = db.prepare(`
    INSERT INTO acc_revenues (rev_code, category_name, amount, received_amount, remaining_amount, status, rev_date, payer_name, payment_method, account_id, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(code, String(b.category_name || 'إيرادات أخرى'), amt, rec, rem, status, b.rev_date || new Date().toISOString().slice(0, 10), String(b.payer_name || ''), String(b.payment_method || 'تحويل بنكي'), b.account_id ? Number(b.account_id) : null, String(b.notes || ''), req.user.id);
  if (rec > 0 && b.account_id) db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(rec, Number(b.account_id));
  logAudit(req.user.id, 'acc_revenue_created', 'acc_revenues', Number(info.lastInsertRowid), `تسجيل إيراد ${code}: ${amt} د.ك`);
  res.status(201).json({ id: Number(info.lastInsertRowid), rev_code: code, message: 'تم تسجيل الإيراد بنجاح' });
});

router.post('/expenses', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_expenses')) return res.status(403).json({ error: 'لا تملك صلاحية تسجيل المصروفات' });
  const b = req.body || {};
  const amt = Number(b.amount) || 0;
  const isRec = Boolean(b.is_recurring);
  const status = isRec && !b.confirm_paid_now ? 'due' : (b.status === 'due' ? 'due' : 'paid');
  const paid = status === 'paid' ? amt : 0;
  const rem = Math.max(0, amt - paid);
  const code = nextCode('EXP', 'acc_expenses', 'exp_code');
  const info = db.prepare(`
    INSERT INTO acc_expenses (exp_code, category_name, amount, paid_amount, remaining_amount, status, exp_date, beneficiary_name, payment_method, account_id, is_recurring, recurring_day, next_due_date, attachment_url, notes, created_by, created_by_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    code, String(b.category_name || 'مصروفات أخرى'), amt, paid, rem, status,
    b.exp_date || new Date().toISOString().slice(0, 10), String(b.beneficiary_name || ''), String(b.payment_method || 'نقدي'),
    b.account_id ? Number(b.account_id) : null, isRec ? 1 : 0, b.recurring_day ? Number(b.recurring_day) : 1,
    b.next_due_date || null, String(b.attachment_url || ''), String(b.notes || ''), req.user.id, req.user.full_name || ''
  );
  if (paid > 0 && b.account_id) db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(paid, Number(b.account_id));
  logAudit(req.user.id, 'acc_expense_created', 'acc_expenses', Number(info.lastInsertRowid), `تسجيل مصروف ${code}: ${amt} د.ك`);
  res.status(201).json({ id: Number(info.lastInsertRowid), exp_code: code, message: 'تم تسجيل المصروف بنجاح' });
});

router.post('/expenses/:id/confirm-payment', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_expenses')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM acc_expenses WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'المصروف غير موجود' });
  const accId = Number(req.body?.account_id || ex.account_id);
  if (!accId) return res.status(400).json({ error: 'يرجى تحديد الصندوق أو الحساب البنكي للدفع' });
  db.prepare(`UPDATE acc_expenses SET paid_amount = amount, remaining_amount = 0, status = 'paid', account_id = ? WHERE id = ?`).run(accId, id);
  db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(ex.remaining_amount || ex.amount, accId);
  logAudit(req.user.id, 'acc_expense_paid', 'acc_expenses', id, `تأكيد دفع المصروف ${ex.exp_code}`);
  res.json({ message: 'تم تأكيد الدفع وتحديث الرصيد بنجاح' });
});

// Vouchers (Receipt & Payment)
function assertMonthOpen(dateStr) {
  const mk = String(dateStr || new Date().toISOString().slice(0, 10)).slice(0, 7);
  const cl = db.prepare('SELECT is_closed FROM acc_monthly_closings WHERE month_key = ?').get(mk);
  if (cl && cl.is_closed) {
    throw new Error(`الشهر المالي ${mk} مقفل — يجب إعادة فتح الشهر أولاً من مستخدم مخول`);
  }
}

router.post('/vouchers', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_vouchers')) return res.status(403).json({ error: 'لا تملك صلاحية إصدار السندات' });
  const b = req.body || {};
  const vDate = b.voucher_date || new Date().toISOString().slice(0, 10);
  try { assertMonthOpen(vDate); } catch (e) { return res.status(400).json({ error: e.message }); }
  const vType = b.voucher_type === 'payment' ? 'payment' : 'receipt';
  const amt = Number(b.amount);
  const accId = Number(b.account_id);
  const reason = String(b.reason || '').trim();
  if (!(amt > 0) || !accId || !String(b.party_name || '').trim() || !reason) {
    return res.status(400).json({ error: 'يرجى إدخال الاسم والمبلغ وسبب السند والحساب المالي' });
  }
  const acc = db.prepare('SELECT id, account_type FROM acc_accounts WHERE id = ?').get(accId);
  if (!acc) return res.status(404).json({ error: 'الحساب المالي غير موجود' });

  const code = nextCode(vType === 'receipt' ? 'RV' : 'PV', 'acc_vouchers', 'voucher_code');
  const words = numberToArabicWords(amt);
  const paymentMethod = String(b.payment_method || (acc.account_type === 'bank' ? 'بنكي' : 'نقدي'));
  const catName = String(b.category_name || reason);

  db.exec('BEGIN TRANSACTION;');
  try {
    if (b.receivable_id) {
      const rec = db.prepare('SELECT * FROM acc_receivables WHERE id = ?').get(Number(b.receivable_id));
      if (rec && (rec.status === 'settled' || Number(rec.remaining_amount) <= 0)) {
        db.exec('ROLLBACK;');
        return res.status(409).json({ error: 'هذا المستحق مسدد بالكامل مسبقاً ولا يمكن تكرار تحصيله أو صرفه' });
      }
    }

    const info = db.prepare(`
      INSERT INTO acc_vouchers (voucher_code, voucher_type, voucher_date, party_name, amount, amount_words, reason, category_name, payment_method, account_id, deal_id, receivable_id, notes, issuer_name, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code, vType, vDate, String(b.party_name).trim(),
      amt, words, reason, catName, paymentMethod,
      accId, b.deal_id ? Number(b.deal_id) : null, b.receivable_id ? Number(b.receivable_id) : null,
      String(b.notes || ''), req.user.full_name || 'المسؤول', req.user.id
    );

    if (vType === 'receipt') {
      db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(amt, accId);
    } else {
      db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(amt, accId);
    }

    if (b.receivable_id) {
      const rec = db.prepare('SELECT * FROM acc_receivables WHERE id = ?').get(Number(b.receivable_id));
      if (rec) {
        const newPaid = (Number(rec.paid_amount) || 0) + amt;
        const newRem = Math.max(0, (Number(rec.total_amount) || 0) - newPaid);
        db.prepare('UPDATE acc_receivables SET paid_amount = ?, remaining_amount = ?, status = ? WHERE id = ?')
          .run(newPaid, newRem, newRem <= 0 ? 'settled' : 'partial', rec.id);
      }
    } else if (!b.deal_id) {
      // سند مستقل غير مرتبط بمستحق أو صفقة: يُثبت في الإيرادات أو المصروفات مرة واحدة بدون تكرار
      if (vType === 'receipt' && reason !== 'تسوية مستحقات مالية') {
        db.prepare(`INSERT INTO acc_revenues (rev_code, category_name, amount, received_amount, remaining_amount, status, rev_date, payer_name, payment_method, account_id, notes, created_by, created_by_name) VALUES (?, ?, ?, ?, 0, 'received', ?, ?, ?, ?, ?, ?, ?)`)
          .run(nextCode('REV', 'acc_revenues', 'rev_code'), catName, amt, amt, vDate, String(b.party_name).trim(), paymentMethod, accId, `من سند قبض ${code}`, req.user.id, req.user.full_name || '');
      } else if (vType === 'payment' && reason !== 'تسوية مستحقات مالية') {
        db.prepare(`INSERT INTO acc_expenses (exp_code, category_name, amount, paid_amount, remaining_amount, status, exp_date, beneficiary_name, payment_method, account_id, notes, created_by, created_by_name) VALUES (?, ?, ?, ?, 0, 'paid', ?, ?, ?, ?, ?, ?, ?)`)
          .run(nextCode('EXP', 'acc_expenses', 'exp_code'), catName, amt, amt, vDate, String(b.party_name).trim(), paymentMethod, accId, `من سند صرف ${code}`, req.user.id, req.user.full_name || '');
      }
    }

    db.exec('COMMIT;');
    logAudit(req.user.id, 'acc_voucher_created', 'acc_vouchers', Number(info.lastInsertRowid), `إصدار ${vType === 'receipt' ? 'سند قبض' : 'سند صرف'} ${code} بمبلغ ${amt} د.ك`);
    res.status(201).json({ id: Number(info.lastInsertRowid), voucher_code: code, amount_words: words, message: `تم اعتماد السند ${code} وتحديث الأرصدة` });
  } catch (e) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: e.message });
  }
});

router.put('/vouchers/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل السندات المالية' });
  const id = Number(req.params.id);
  const old = db.prepare('SELECT * FROM acc_vouchers WHERE id = ?').get(id);
  if (!old) return res.status(404).json({ error: 'السند غير موجود' });
  if (old.is_cancelled) return res.status(400).json({ error: 'لا يمكن تعديل سند ملغى' });

  const b = req.body || {};
  const newDate = b.voucher_date || old.voucher_date;
  try {
    assertMonthOpen(old.voucher_date);
    assertMonthOpen(newDate);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }

  const newAmt = b.amount !== undefined ? Number(b.amount) : Number(old.amount);
  const newAccId = b.account_id !== undefined ? Number(b.account_id) : Number(old.account_id);
  const newParty = String(b.party_name ?? old.party_name).trim();
  const newReason = String(b.reason ?? old.reason).trim();
  const editReason = String(b.edit_reason || '').trim();
  if (!(newAmt > 0) || !newAccId || !newParty || !newReason) {
    return res.status(400).json({ error: 'يرجى استكمال الاسم والمبلغ وسبب السند والحساب المالي' });
  }
  if (!editReason) {
    return res.status(400).json({ error: 'يرجى كتابة سبب التعديل لحفظه في سجل العمليات' });
  }

  const newRecId = b.receivable_id !== undefined ? (b.receivable_id ? Number(b.receivable_id) : null) : old.receivable_id;
  const newCat = String(b.category_name ?? newReason);
  const newMethod = String(b.payment_method ?? old.payment_method);
  const newNotes = String(b.notes ?? old.notes);
  const newWords = numberToArabicWords(newAmt);
  const oldAmt = Number(old.amount) || 0;

  db.exec('BEGIN TRANSACTION;');
  try {
    // عكس الأثر القديم على الحساب
    if (old.voucher_type === 'receipt') {
      db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(oldAmt, old.account_id);
      db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(newAmt, newAccId);
    } else {
      db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(oldAmt, old.account_id);
      db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(newAmt, newAccId);
    }

    // تحديث المستحق المرتبط إن وجد
    if (old.receivable_id) {
      const oldRec = db.prepare('SELECT * FROM acc_receivables WHERE id = ?').get(old.receivable_id);
      if (oldRec) {
        const revPaid = Math.max(0, (Number(oldRec.paid_amount) || 0) - oldAmt);
        const revRem = Math.max(0, (Number(oldRec.total_amount) || 0) - revPaid);
        db.prepare('UPDATE acc_receivables SET paid_amount = ?, remaining_amount = ?, status = ? WHERE id = ?')
          .run(revPaid, revRem, revRem <= 0 ? 'settled' : (revPaid > 0 ? 'partial' : 'pending'), oldRec.id);
      }
    }
    if (newRecId) {
      const newRec = db.prepare('SELECT * FROM acc_receivables WHERE id = ?').get(newRecId);
      if (newRec) {
        const updPaid = (Number(newRec.paid_amount) || 0) + newAmt;
        const updRem = Math.max(0, (Number(newRec.total_amount) || 0) - updPaid);
        db.prepare('UPDATE acc_receivables SET paid_amount = ?, remaining_amount = ?, status = ? WHERE id = ?')
          .run(updPaid, updRem, updRem <= 0 ? 'settled' : 'partial', newRec.id);
      }
    }

    db.prepare(`
      UPDATE acc_vouchers
      SET voucher_date = ?, party_name = ?, amount = ?, amount_words = ?, reason = ?, category_name = ?, payment_method = ?, account_id = ?, receivable_id = ?, notes = ?
      WHERE id = ?
    `).run(newDate, newParty, newAmt, newWords, newReason, newCat, newMethod, newAccId, newRecId, newNotes, id);

    // تحديث الإيراد أو المصروف المرتبط بالسند المستقل إن وجد
    if (old.voucher_type === 'receipt') {
      db.prepare(`UPDATE acc_revenues SET amount = ?, received_amount = ?, rev_date = ?, payer_name = ?, category_name = ?, payment_method = ?, account_id = ? WHERE notes = ?`)
        .run(newAmt, newAmt, newDate, newParty, newCat, newMethod, newAccId, `من سند قبض ${old.voucher_code}`);
    } else {
      db.prepare(`UPDATE acc_expenses SET amount = ?, paid_amount = ?, exp_date = ?, beneficiary_name = ?, category_name = ?, payment_method = ?, account_id = ? WHERE notes = ?`)
        .run(newAmt, newAmt, newDate, newParty, newCat, newMethod, newAccId, `من سند صرف ${old.voucher_code}`);
    }

    db.exec('COMMIT;');
    logAudit(
      req.user.id,
      'acc_voucher_updated',
      'acc_vouchers',
      id,
      `تعديل السند ${old.voucher_code} — السبب: ${editReason}`,
      JSON.stringify({ amount: oldAmt, party_name: old.party_name, reason: old.reason, account_id: old.account_id, voucher_date: old.voucher_date }),
      JSON.stringify({ amount: newAmt, party_name: newParty, reason: newReason, account_id: newAccId, voucher_date: newDate, edit_reason: editReason })
    );
    res.json({ message: `تم تعديل السند ${old.voucher_code} وتحديث الأرصدة بنجاح` });
  } catch (e) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: e.message });
  }
});

// Employees & Payroll
router.post('/employees', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة الموظفين والرواتب' });
  const b = req.body || {};
  if (!String(b.full_name || '').trim()) return res.status(400).json({ error: 'اسم الموظف مطلوب' });
  const code = nextCode('EMP', 'acc_employees', 'emp_code');
  const info = db.prepare(`
    INSERT INTO acc_employees (emp_code, staff_id, full_name, job_title, hire_date, base_salary, allowances, payment_method, employment_status, salary_eligibility, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    code, b.staff_id ? Number(b.staff_id) : null, String(b.full_name).trim(), String(b.job_title || 'موظف'),
    b.hire_date || new Date().toISOString().slice(0, 10), Number(b.base_salary) || 0, Number(b.allowances) || 0,
    String(b.payment_method || 'تحويل بنكي'), String(b.employment_status || 'active'), String(b.salary_eligibility || 'eligible'), String(b.notes || '')
  );
  logAudit(req.user.id, 'acc_employee_added', 'acc_employees', Number(info.lastInsertRowid), `إضافة ملف راتب للموظف: ${b.full_name}`);
  res.status(201).json({ id: Number(info.lastInsertRowid), emp_code: code, message: 'تمت إضافة الموظف إلى سجل الرواتب' });
});

router.put('/employees/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM acc_employees WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'الموظف غير موجود' });
  const b = req.body || {};
  const hist = parseJson(ex.salary_history_json, []);
  if (b.base_salary !== undefined && Number(b.base_salary) !== Number(ex.base_salary)) {
    hist.unshift({ old_salary: ex.base_salary, new_salary: Number(b.base_salary), changed_at: new Date().toISOString(), by: req.user.full_name || '' });
  }
  db.prepare(`
    UPDATE acc_employees SET full_name = ?, job_title = ?, base_salary = ?, allowances = ?, payment_method = ?, employment_status = ?, salary_eligibility = ?, stop_from = ?, stop_to = ?, notes = ?, salary_history_json = ?
    WHERE id = ?
  `).run(
    String(b.full_name ?? ex.full_name).trim(), String(b.job_title ?? ex.job_title),
    b.base_salary !== undefined ? Number(b.base_salary) : ex.base_salary,
    b.allowances !== undefined ? Number(b.allowances) : ex.allowances,
    String(b.payment_method ?? ex.payment_method), String(b.employment_status ?? ex.employment_status),
    String(b.salary_eligibility ?? ex.salary_eligibility), b.stop_from ?? ex.stop_from, b.stop_to ?? ex.stop_to,
    String(b.notes ?? ex.notes), JSON.stringify(hist), id
  );
  res.json({ message: 'تم تحديث بيانات الموظف والراتب الأساسي مع حفظ السجل السابق' });
});

router.post('/payroll/generate', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'لا تملك صلاحية إنشاء كشف الرواتب' });
  const monthKey = String(req.body?.month_key || new Date().toISOString().slice(0, 7));
  const emps = db.prepare(`SELECT * FROM acc_employees WHERE employment_status = 'active'`).all();
  const ins = db.prepare(`
    INSERT OR IGNORE INTO acc_payroll_runs (month_key, employee_id, employee_name, base_salary, allowances, bonuses, deductions, net_due, paid_amount, remaining_amount, status, payment_method)
    VALUES (?, ?, ?, ?, ?, 0, 0, ?, 0, ?, ?, ?)
  `);
  let count = 0;
  for (const e of emps) {
    const isStopped = e.salary_eligibility === 'stopped_period';
    const isHeld = e.salary_eligibility === 'suspended_payout';
    const net = isStopped ? 0 : (Number(e.base_salary) || 0) + (Number(e.allowances) || 0);
    const st = isStopped ? 'stopped' : (isHeld ? 'held' : 'pending');
    const r = ins.run(monthKey, e.id, e.full_name, e.base_salary, e.allowances, net, net, st, e.payment_method);
    if (r.changes > 0) count++;
  }
  logAudit(req.user.id, 'acc_payroll_generated', 'acc_payroll_runs', null, `توليد كشف رواتب شهر ${monthKey} (${count} موظف)`);
  res.status(201).json({ message: `تم تجهيز كشف رواتب ${monthKey} (${count} سجل جديد)` });
});

router.put('/payroll/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM acc_payroll_runs WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'سجل الراتب غير موجود' });
  const b = req.body || {};

  const bonuses = b.bonuses !== undefined ? Number(b.bonuses) : Number(row.bonuses);
  const deductions = b.deductions !== undefined ? Number(b.deductions) : Number(row.deductions);
  const netDue = b.status === 'stopped' ? 0 : Math.max(0, Number(row.base_salary) + Number(row.allowances) + bonuses - deductions);

  let paidAmt = Number(row.paid_amount) || 0;
  let bankPaidAmt = Number(row.bank_paid_amount) || 0;
  let cashPaidAmt = Number(row.cash_paid_amount) || 0;
  let bankAccId = row.bank_account_id || null;
  let cashAccId = row.cash_account_id || null;
  let status = b.status || row.status;
  let paidDate = row.paid_date;

  const hasSplit = b.bank_amount !== undefined || b.cash_amount !== undefined;
  const bankPay = hasSplit ? Math.max(0, Number(b.bank_amount) || 0) : 0;
  const cashPay = hasSplit ? Math.max(0, Number(b.cash_amount) || 0) : 0;
  const singlePay = !hasSplit ? Math.max(0, Number(b.pay_amount) || 0) : 0;
  const totalPayNow = hasSplit ? (bankPay + cashPay) : singlePay;

  if (totalPayNow > 0) {
    const currentRem = Math.max(0, netDue - paidAmt);
    if (row.status === 'paid' || currentRem <= 0) {
      return res.status(409).json({ error: `تم صرف راتب ${row.employee_name} لشهر ${row.month_key} مسبقاً` });
    }
    if (totalPayNow > currentRem + 0.001) {
      return res.status(400).json({ error: 'المبلغ المدفوع يتجاوز المتبقي من صافي الراتب' });
    }
    if (hasSplit) {
      if (bankPay > 0 && !b.bank_account_id) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي للجزء البنكي' });
      if (cashPay > 0 && !b.cash_account_id) return res.status(400).json({ error: 'يرجى تحديد الصندوق النقدي للجزء النقدي' });
    } else if (!b.account_id) {
      return res.status(400).json({ error: 'يرجى تحديد الصندوق أو الحساب البنكي لصرف الراتب' });
    }

    paidDate = new Date().toISOString().slice(0, 10);
    const parts = hasSplit
      ? [
          ...(bankPay > 0 ? [{ amt: bankPay, accId: Number(b.bank_account_id), method: 'تحويل بنكي', isBank: true }] : []),
          ...(cashPay > 0 ? [{ amt: cashPay, accId: Number(b.cash_account_id), method: 'نقدي', isBank: false }] : []),
        ]
      : [{ amt: singlePay, accId: Number(b.account_id), method: b.payment_method || row.payment_method || 'تحويل بنكي', isBank: (b.payment_method || row.payment_method) !== 'نقدي' }];

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const p of parts) {
        db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(p.amt, p.accId);
        db.prepare(`INSERT INTO acc_expenses (exp_code, category_name, amount, paid_amount, remaining_amount, status, exp_date, beneficiary_name, payment_method, account_id, notes, created_by, created_by_name) VALUES (?, 'رواتب الموظفين', ?, ?, 0, 'paid', ?, ?, ?, ?, ?, ?, ?)`)
          .run(nextCode('EXP', 'acc_expenses', 'exp_code'), p.amt, p.amt, paidDate, row.employee_name, p.method, p.accId, `صرف راتب شهر ${row.month_key}`, req.user.id, req.user.full_name || '');
        db.prepare(`INSERT INTO acc_vouchers (voucher_code, voucher_type, voucher_date, party_name, amount, amount_words, reason, category_name, payment_method, account_id, notes, issuer_name, created_by) VALUES (?, 'payment', ?, ?, ?, ?, ?, 'رواتب الموظفين', ?, ?, ?, ?, ?)`)
          .run(nextCode('PV', 'acc_vouchers', 'voucher_code'), paidDate, row.employee_name, p.amt, numberToArabicWords(p.amt), `صرف راتب شهر ${row.month_key}`, p.method, p.accId, `سند صرف راتب تلقائي (${p.method})`, req.user.full_name || 'المسؤول', req.user.id);
        if (p.isBank) {
          bankPaidAmt += p.amt;
          bankAccId = p.accId;
        } else {
          cashPaidAmt += p.amt;
          cashAccId = p.accId;
        }
      }
      paidAmt += totalPayNow;
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      return res.status(400).json({ error: e.message });
    }
  }

  const rem = status === 'stopped' ? 0 : Math.max(0, netDue - paidAmt);
  if (status !== 'held' && status !== 'stopped') {
    status = rem <= 0 && netDue > 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'pending');
  }
  const finalMethod = bankPaidAmt > 0 && cashPaidAmt > 0 ? 'مختلط (بنكي + نقدي)' : (b.payment_method || row.payment_method);
  db.prepare(`UPDATE acc_payroll_runs SET bonuses = ?, deductions = ?, net_due = ?, paid_amount = ?, remaining_amount = ?, bank_paid_amount = ?, cash_paid_amount = ?, bank_account_id = ?, cash_account_id = ?, status = ?, paid_date = ?, payment_method = ?, notes = ? WHERE id = ?`)
    .run(bonuses, deductions, netDue, paidAmt, rem, bankPaidAmt, cashPaidAmt, bankAccId, cashAccId, status, paidDate, finalMethod, b.notes !== undefined ? String(b.notes) : row.notes, id);
  logAudit(req.user.id, totalPayNow > 0 ? 'acc_payroll_paid' : 'acc_payroll_updated', 'acc_payroll_runs', id, `تحديث/صرف راتب ${row.employee_name} (${row.month_key})`);
  res.json({ message: 'تم تحديث سجل الراتب بنجاح' });
});

router.post('/payroll/bulk-pay', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const { ids = [], account_id, pay_all_ready = false, month_key, payment_method } = req.body || {};
  const accId = Number(account_id);
  if (!accId) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي أو الصندوق لصرف الرواتب' });
  let targetIds = Array.isArray(ids) ? ids.map(Number).filter(Boolean) : [];
  if (pay_all_ready && month_key) {
    targetIds = db.prepare(`SELECT id FROM acc_payroll_runs WHERE month_key = ? AND status IN ('pending', 'partial') AND remaining_amount > 0`).all(String(month_key)).map((r) => r.id);
  }
  if (!targetIds.length) return res.status(400).json({ error: 'لا توجد رواتب جاهزة للصرف' });
  const acc = db.prepare('SELECT id, account_type FROM acc_accounts WHERE id = ?').get(accId);
  const methodLabel = payment_method || (acc?.account_type === 'cash' ? 'نقدي' : 'تحويل بنكي');
  let paidCount = 0;
  const today = new Date().toISOString().slice(0, 10);
  db.exec('BEGIN TRANSACTION;');
  try {
    for (const rawId of targetIds) {
      const row = db.prepare('SELECT * FROM acc_payroll_runs WHERE id = ?').get(Number(rawId));
      if (!row || row.status === 'paid' || row.status === 'stopped' || row.status === 'held' || Number(row.remaining_amount) <= 0) continue;
      const amt = Number(row.remaining_amount);
      db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(amt, accId);
      db.prepare(`INSERT INTO acc_expenses (exp_code, category_name, amount, paid_amount, remaining_amount, status, exp_date, beneficiary_name, payment_method, account_id, notes, created_by, created_by_name) VALUES (?, 'رواتب الموظفين', ?, ?, 0, 'paid', ?, ?, ?, ?, ?, ?, ?)`)
        .run(nextCode('EXP', 'acc_expenses', 'exp_code'), amt, amt, today, row.employee_name, methodLabel, accId, `صرف جماعي لراتب ${row.month_key}`, req.user.id, req.user.full_name || '');
      db.prepare(`INSERT INTO acc_vouchers (voucher_code, voucher_type, voucher_date, party_name, amount, amount_words, reason, category_name, payment_method, account_id, notes, issuer_name, created_by) VALUES (?, 'payment', ?, ?, ?, ?, ?, 'رواتب الموظفين', ?, ?, ?, ?, ?)`)
        .run(nextCode('PV', 'acc_vouchers', 'voucher_code'), today, row.employee_name, amt, numberToArabicWords(amt), `صرف راتب شهر ${row.month_key}`, methodLabel, accId, 'سند صرف راتب جماعي تلقائي', req.user.full_name || 'المسؤول', req.user.id);
      const isBank = acc?.account_type !== 'cash';
      db.prepare(`UPDATE acc_payroll_runs SET paid_amount = net_due, remaining_amount = 0, bank_paid_amount = bank_paid_amount + ?, cash_paid_amount = cash_paid_amount + ?, bank_account_id = COALESCE(bank_account_id, ?), cash_account_id = COALESCE(cash_account_id, ?), status = 'paid', paid_date = ?, payment_method = ? WHERE id = ?`)
        .run(isBank ? amt : 0, isBank ? 0 : amt, isBank ? accId : null, isBank ? null : accId, today, methodLabel, row.id);
      paidCount++;
    }
    db.exec('COMMIT;');
    logAudit(req.user.id, 'acc_payroll_bulk_paid', 'acc_payroll_runs', null, `صرف رواتب جماعي (${paidCount} موظف)`);
    res.json({ paid_count: paidCount, message: `تم صرف ${paidCount} راتب وإصدار سندات الصرف تلقائياً` });
  } catch (e) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: e.message });
  }
});

// Accounting Reversal / Cancellation (never hard-deletes approved operations)
router.post('/cancel', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_cancel')) return res.status(403).json({ error: 'لا تملك صلاحية إلغاء العمليات المالية' });
  const { entity_type, id, reason = '' } = req.body || {};
  if (!['revenue', 'expense', 'voucher'].includes(entity_type) || !id || !String(reason).trim()) {
    return res.status(400).json({ error: 'يرجى تحديد العملية وسبب الإلغاء' });
  }
  const tbl = entity_type === 'revenue' ? 'acc_revenues' : (entity_type === 'expense' ? 'acc_expenses' : 'acc_vouchers');
  const row = db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(Number(id));
  if (!row) return res.status(404).json({ error: 'السجل غير موجود' });
  if (row.is_cancelled) return res.status(400).json({ error: 'العملية ملغاة مسبقاً' });

  const dateCol = entity_type === 'revenue' ? row.rev_date : (entity_type === 'expense' ? row.exp_date : row.voucher_date);
  try { assertMonthOpen(dateCol); } catch (e) { return res.status(400).json({ error: e.message }); }

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(`UPDATE ${tbl} SET is_cancelled = 1, cancel_reason = ?, cancelled_by = ?, cancelled_at = datetime('now') WHERE id = ?`)
      .run(String(reason).trim(), req.user.id, row.id);
    if (row.account_id) {
      if (entity_type === 'revenue' && Number(row.received_amount) > 0) {
        db.prepare('UPDATE acc_accounts SET current_balance = current_balance - ? WHERE id = ?').run(Number(row.received_amount), Number(row.account_id));
      } else if (entity_type === 'expense' && Number(row.paid_amount) > 0) {
        db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(Number(row.paid_amount), Number(row.account_id));
      } else if (entity_type === 'voucher') {
        const delta = row.voucher_type === 'receipt' ? -Number(row.amount) : Number(row.amount);
        db.prepare('UPDATE acc_accounts SET current_balance = current_balance + ? WHERE id = ?').run(delta, Number(row.account_id));
      }
    }
    db.exec('COMMIT;');
    logAudit(req.user.id, 'acc_operation_cancelled', tbl, row.id, `إلغاء محاسبي (${entity_type} #${row.id}): ${reason}`);
    res.json({ message: 'تم إلغاء العملية محاسبياً وعكس الأثر على الرصيد دون حذف السجل' });
  } catch (e) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: e.message });
  }
});

// Monthly Closing & Reopen
router.post('/closings', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_closing')) return res.status(403).json({ error: 'لا تملك صلاحية الإقفال الشهري' });
  const monthKey = String(req.body?.month_key || new Date().toISOString().slice(0, 7));
  const revs = db.prepare(`SELECT COALESCE(SUM(received_amount), 0) AS s FROM acc_revenues WHERE COALESCE(is_cancelled,0)=0 AND substr(rev_date, 1, 7) = ?`).get(monthKey)?.s || 0;
  const exps = db.prepare(`SELECT COALESCE(SUM(paid_amount), 0) AS s FROM acc_expenses WHERE COALESCE(is_cancelled,0)=0 AND substr(exp_date, 1, 7) = ?`).get(monthKey)?.s || 0;
  const receipts = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS s FROM acc_vouchers WHERE COALESCE(is_cancelled,0)=0 AND voucher_type='receipt' AND substr(voucher_date, 1, 7) = ?`).get(monthKey)?.s || 0;
  const payments = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS s FROM acc_vouchers WHERE COALESCE(is_cancelled,0)=0 AND voucher_type='payment' AND substr(voucher_date, 1, 7) = ?`).get(monthKey)?.s || 0;
  const cashEnd = db.prepare(`SELECT COALESCE(SUM(current_balance), 0) AS s FROM acc_accounts WHERE is_active = 1 AND account_type = 'cash'`).get()?.s || 0;
  const bankEnd = db.prepare(`SELECT COALESCE(SUM(current_balance), 0) AS s FROM acc_accounts WHERE is_active = 1 AND account_type = 'bank'`).get()?.s || 0;
  const salPaid = db.prepare(`SELECT COALESCE(SUM(paid_amount), 0) AS s FROM acc_payroll_runs WHERE month_key = ?`).get(monthKey)?.s || 0;
  const salDue = db.prepare(`SELECT COALESCE(SUM(remaining_amount), 0) AS s FROM acc_payroll_runs WHERE month_key = ?`).get(monthKey)?.s || 0;
  const bals = cashEnd + bankEnd;
  const details = { cash_end: cashEnd, bank_end: bankEnd, receipts, payments, salaries_paid: salPaid, salaries_due: salDue };

  const ex = db.prepare('SELECT id, is_closed FROM acc_monthly_closings WHERE month_key = ?').get(monthKey);
  if (ex && ex.is_closed) return res.status(409).json({ error: `تم إقفال شهر ${monthKey} مسبقاً` });
  if (ex) {
    db.prepare(`UPDATE acc_monthly_closings SET is_closed = 1, total_revenues = ?, total_expenses = ?, net_profit = ?, total_balances = ?, details_json = ?, closed_by = ?, closed_by_name = ?, notes = ?, closed_at = datetime('now') WHERE id = ?`)
      .run(revs, exps, revs - exps, bals, JSON.stringify(details), req.user.id, req.user.full_name || '', String(req.body?.notes || ''), ex.id);
  } else {
    db.prepare(`INSERT INTO acc_monthly_closings (month_key, is_closed, total_revenues, total_expenses, net_profit, total_balances, details_json, closed_by, closed_by_name, notes) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(monthKey, revs, exps, revs - exps, bals, JSON.stringify(details), req.user.id, req.user.full_name || '', String(req.body?.notes || ''));
  }
  logAudit(req.user.id, 'acc_month_closed', 'acc_monthly_closings', null, `إقفال مالي لشهر ${monthKey}`);
  res.status(201).json({ message: `تم الإقفال الشهري لشهر ${monthKey} وترحيل الأرصدة بنجاح` });
});

router.post('/closings/:monthKey/reopen', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_closing')) return res.status(403).json({ error: 'لا تملك صلاحية إعادة فتح الشهر المقفول' });
  const mk = String(req.params.monthKey);
  const ex = db.prepare('SELECT id FROM acc_monthly_closings WHERE month_key = ?').get(mk);
  if (!ex) return res.status(404).json({ error: 'سجل الإقفال غير موجود' });
  db.prepare(`UPDATE acc_monthly_closings SET is_closed = 0, reopened_by = ?, reopened_at = datetime('now') WHERE id = ?`).run(req.user.id, ex.id);
  logAudit(req.user.id, 'acc_month_reopened', 'acc_monthly_closings', ex.id, `إعادة فتح الشهر المالي ${mk}`);
  res.json({ message: `تمت إعادة فتح الشهر ${mk} للتعديل` });
});

export default router;
