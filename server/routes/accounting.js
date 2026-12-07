import express from 'express';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_REVENUE_CATEGORIES,
  DEFAULT_PAYMENT_METHODS,
  getPaymentMethodMeta,
  numberToArabicWords,
} from '../../shared/accountingHelpers.js';

const router = express.Router();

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

function ensureSeeded() {
  const insCat = db.prepare('INSERT OR IGNORE INTO acc_categories (kind, name, is_active, is_system, sort_order) VALUES (?, ?, 1, 1, ?)');
  if ((db.prepare(`SELECT COUNT(*) AS c FROM acc_categories WHERE kind = 'expense'`).get()?.c || 0) === 0) {
    DEFAULT_EXPENSE_CATEGORIES.forEach((n, i) => insCat.run('expense', n, i + 1));
  }
  if ((db.prepare(`SELECT COUNT(*) AS c FROM acc_categories WHERE kind = 'revenue'`).get()?.c || 0) === 0) {
    DEFAULT_REVENUE_CATEGORIES.forEach((n, i) => insCat.run('revenue', n, i + 1));
  }
  if ((db.prepare(`SELECT COUNT(*) AS c FROM acc_categories WHERE kind = 'payment_method'`).get()?.c || 0) === 0) {
    DEFAULT_PAYMENT_METHODS.forEach((m, i) => insCat.run('payment_method', m.name, i + 1));
  }
  if ((db.prepare(`SELECT COUNT(*) AS c FROM acc_accounts WHERE account_type = 'cash'`).get()?.c || 0) === 0) {
    db.prepare(`INSERT INTO acc_accounts (name, account_type, opening_balance, current_balance, is_active) VALUES ('الصندوق النقدي', 'cash', 0, 0, 1)`).run();
  }
}

function nextCode(prefix, table, col) {
  const rows = db.prepare(`SELECT ${col} AS code FROM ${table} ORDER BY id DESC LIMIT 50`).all();
  let maxNum = 0;
  for (const r of rows) {
    const m = String(r.code || '').match(/(\d+)$/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  let candidate = `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
  while (db.prepare(`SELECT id FROM ${table} WHERE ${col} = ?`).get(candidate)) {
    maxNum++;
    candidate = `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
  }
  return candidate;
}

function recomputeAccountBalances() {
  const accounts = db.prepare('SELECT id, opening_balance FROM acc_accounts').all();
  const upd = db.prepare('UPDATE acc_accounts SET current_balance = ? WHERE id = ?');
  for (const acc of accounts) {
    const recSum = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS s FROM acc_vouchers
      WHERE account_id = ? AND voucher_type = 'receipt' AND COALESCE(is_cancelled, 0) = 0 AND COALESCE(is_collected, 1) = 1
    `).get(acc.id)?.s || 0;
    const paySum = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS s FROM acc_vouchers
      WHERE account_id = ? AND voucher_type = 'payment' AND COALESCE(is_cancelled, 0) = 0
    `).get(acc.id)?.s || 0;
    const bal = Math.round(((Number(acc.opening_balance) || 0) + Number(recSum) - Number(paySum)) * 1000) / 1000;
    upd.run(bal, acc.id);
  }
}

function resolveAccountId(paymentMethod, requestedAccountId) {
  const meta = getPaymentMethodMeta(paymentMethod);
  if (meta.target === 'cash') {
    const cashAcc = db.prepare(`SELECT id FROM acc_accounts WHERE account_type = 'cash' AND is_active = 1 ORDER BY id ASC LIMIT 1`).get();
    return cashAcc?.id || null;
  }
  if (requestedAccountId) {
    const acc = db.prepare(`SELECT id FROM acc_accounts WHERE id = ? AND account_type = 'bank' AND is_active = 1`).get(Number(requestedAccountId));
    if (acc) return acc.id;
  }
  const activeBanks = db.prepare(`SELECT id FROM acc_accounts WHERE account_type = 'bank' AND is_active = 1 ORDER BY id ASC`).all();
  if (activeBanks.length === 1) return activeBanks[0].id;
  return null;
}

router.get('/bootstrap', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض قسم الحسابات' });
  ensureSeeded();
  recomputeAccountBalances();

  const accounts = db.prepare('SELECT * FROM acc_accounts ORDER BY account_type ASC, id ASC').all().map((a) => {
    const totalReceipts = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS s FROM acc_vouchers WHERE account_id = ? AND voucher_type = 'receipt' AND COALESCE(is_cancelled, 0) = 0 AND COALESCE(is_collected, 1) = 1`).get(a.id)?.s || 0;
    const totalPayments = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS s FROM acc_vouchers WHERE account_id = ? AND voucher_type = 'payment' AND COALESCE(is_cancelled, 0) = 0`).get(a.id)?.s || 0;
    return { ...a, total_receipts: totalReceipts, total_payments: totalPayments };
  });

  const categories = db.prepare('SELECT * FROM acc_categories ORDER BY kind ASC, sort_order ASC, id ASC').all();
  const vouchers = db.prepare(`
    SELECT v.*, a.name AS account_name, a.account_type, a.bank_name, a.account_number
    FROM acc_vouchers v
    LEFT JOIN acc_accounts a ON a.id = v.account_id
    WHERE COALESCE(v.is_cancelled, 0) = 0
    ORDER BY v.voucher_date DESC, v.id DESC
  `).all();

  const employees = db.prepare('SELECT * FROM acc_employees ORDER BY employment_status ASC, id ASC').all();
  const payrollRuns = db.prepare(`
    SELECT p.*, COALESCE(NULLIF(p.employee_phone, ''), e.phone, '') AS phone
    FROM acc_payroll_runs p
    LEFT JOIN acc_employees e ON e.id = p.employee_id
    ORDER BY p.month_key DESC, p.id ASC
  `).all();

  const totalReceipts = vouchers.filter((v) => v.voucher_type === 'receipt' && (v.is_collected === undefined || v.is_collected === 1)).reduce((s, v) => s + Number(v.amount || 0), 0);
  const totalPayments = vouchers.filter((v) => v.voucher_type === 'payment').reduce((s, v) => s + Number(v.amount || 0), 0);
  const cashBalance = accounts.filter((a) => a.account_type === 'cash').reduce((s, a) => s + Number(a.current_balance || 0), 0);
  const bankBalance = accounts.filter((a) => a.account_type === 'bank').reduce((s, a) => s + Number(a.current_balance || 0), 0);

  res.json({
    accounts,
    categories,
    vouchers,
    employees,
    payroll_runs: payrollRuns,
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

// Vouchers (سندات الصرف وسندات القبض)
router.post('/vouchers', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_vouchers') && !hasPerm(req.user, 'acc_revenues') && !hasPerm(req.user, 'acc_expenses')) {
    return res.status(403).json({ error: 'لا تملك صلاحية إضافة السندات المالية' });
  }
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

  const meta = getPaymentMethodMeta(paymentMethod);
  const accId = resolveAccountId(paymentMethod, b.account_id);
  if (!accId) {
    return res.status(400).json({
      error: meta.target === 'cash'
        ? 'لا يوجد صندوق نقدي مفعل في إعدادات الحسابات'
        : 'يرجى اختيار الحساب البنكي أولاً (أو إضافة حساب بنكي في إعدادات الحسابات)',
    });
  }

  const isCollected = vType === 'receipt' && paymentMethod === 'شيك' && b.is_collected === false ? 0 : 1;
  const code = nextCode(vType === 'receipt' ? 'RV' : 'PV', 'acc_vouchers', 'voucher_code');
  const words = numberToArabicWords(amt);

  const info = db.prepare(`
    INSERT INTO acc_vouchers (voucher_code, voucher_type, voucher_date, party_name, amount, amount_words, reason, category_name, payment_method, reference_number, is_collected, account_id, notes, issuer_name, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(code, vType, vDate, partyName, amt, words, categoryName, categoryName, paymentMethod, refNum, isCollected, accId, notes, req.user.full_name || 'المسؤول', req.user.id);

  recomputeAccountBalances();
  logAudit(req.user.id, 'acc_voucher_created', 'acc_vouchers', Number(info.lastInsertRowid), `إصدار ${vType === 'receipt' ? 'سند قبض' : 'سند صرف'} (${code}) بمبلغ ${amt.toFixed(3)} د.ك`);
  res.status(201).json({ id: Number(info.lastInsertRowid), voucher_code: code, message: `تم حفظ ${vType === 'receipt' ? 'سند القبض' : 'سند الصرف'} ${code} بنجاح` });
});

router.put('/vouchers/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'لا تملك صلاحية تعديل السندات المالية' });
  const id = Number(req.params.id);
  const old = db.prepare('SELECT * FROM acc_vouchers WHERE id = ?').get(id);
  if (!old || old.is_cancelled) return res.status(404).json({ error: 'السند غير موجود' });

  const b = req.body || {};
  const vDate = b.voucher_date || old.voucher_date;
  const partyName = String(b.party_name ?? old.party_name).trim();
  const categoryName = String(b.category_name ?? b.reason ?? old.category_name).trim();
  const amt = b.amount !== undefined ? Number(b.amount) : Number(old.amount);
  const paymentMethod = String(b.payment_method ?? old.payment_method).trim();
  const refNum = String(b.reference_number ?? old.reference_number ?? '').trim();
  const notes = String(b.notes ?? old.notes ?? '').trim();
  const isCollected = b.is_collected !== undefined ? (b.is_collected ? 1 : 0) : (old.is_collected ?? 1);

  if (!partyName || !categoryName || !(amt > 0)) {
    return res.status(400).json({ error: 'يرجى استكمال الاسم والتصنيف والمبلغ الصحيح' });
  }
  const accId = resolveAccountId(paymentMethod, b.account_id ?? old.account_id);
  if (!accId) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي أو الصندوق' });

  db.prepare(`
    UPDATE acc_vouchers
    SET voucher_date = ?, party_name = ?, amount = ?, amount_words = ?, reason = ?, category_name = ?, payment_method = ?, reference_number = ?, is_collected = ?, account_id = ?, notes = ?
    WHERE id = ?
  `).run(vDate, partyName, amt, numberToArabicWords(amt), categoryName, categoryName, paymentMethod, refNum, isCollected, accId, notes, id);

  recomputeAccountBalances();
  logAudit(
    req.user.id,
    'acc_voucher_updated',
    'acc_vouchers',
    id,
    `تعديل السند ${old.voucher_code}`,
    JSON.stringify({ voucher_date: old.voucher_date, party_name: old.party_name, category_name: old.category_name, amount: old.amount, payment_method: old.payment_method, account_id: old.account_id }),
    JSON.stringify({ voucher_date: vDate, party_name: partyName, category_name: categoryName, amount: amt, payment_method: paymentMethod, account_id: accId })
  );
  res.json({ message: `تم تعديل السند ${old.voucher_code} وتحديث الأرصدة والتقارير تلقائياً` });
});

router.post('/vouchers/:id/collect', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_edit') && !hasPerm(req.user, 'acc_vouchers')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const old = db.prepare('SELECT * FROM acc_vouchers WHERE id = ?').get(id);
  if (!old || old.is_cancelled) return res.status(404).json({ error: 'السند غير موجود' });
  db.prepare('UPDATE acc_vouchers SET is_collected = 1 WHERE id = ?').run(id);
  recomputeAccountBalances();
  logAudit(req.user.id, 'acc_voucher_updated', 'acc_vouchers', id, `تأكيد تحصيل الشيك للسند ${old.voucher_code}`);
  res.json({ message: `تم تأكيد تحصيل السند ${old.voucher_code} وإضافته للرصيد المتاح` });
});

router.delete('/vouchers/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!isManagerOrDeputy(req.user)) {
    return res.status(403).json({ error: 'الحذف متاح بصلاحية المدير أو من ينوب عنه فقط' });
  }
  const id = Number(req.params.id);
  const old = db.prepare('SELECT * FROM acc_vouchers WHERE id = ?').get(id);
  if (!old || old.is_cancelled) return res.status(404).json({ error: 'السند غير موجود' });

  db.exec('BEGIN TRANSACTION;');
  try {
    if (old.payroll_run_id) {
      const pr = db.prepare('SELECT * FROM acc_payroll_runs WHERE id = ?').get(old.payroll_run_id);
      if (pr) {
        db.prepare(`UPDATE acc_payroll_runs SET paid_amount = 0, remaining_amount = net_due, status = 'pending', paid_date = NULL WHERE id = ?`).run(pr.id);
      }
    }
    db.prepare(`UPDATE acc_vouchers SET is_cancelled = 1, cancel_reason = ?, cancelled_by = ?, cancelled_at = datetime('now') WHERE id = ?`)
      .run(String(req.body?.reason || 'حذف سند من الإدارة'), req.user.id, id);
    db.exec('COMMIT;');
  } catch (e) {
    db.exec('ROLLBACK;');
    return res.status(400).json({ error: e.message });
  }

  recomputeAccountBalances();
  logAudit(req.user.id, 'acc_voucher_cancelled', 'acc_vouchers', id, `حذف السند ${old.voucher_code} وعكس أثره المالي`, JSON.stringify({ voucher_code: old.voucher_code, amount: old.amount, party_name: old.party_name }), '');
  res.json({ message: `تم حذف السند ${old.voucher_code} وعكس أثره المالي تلقائياً` });
});

// Categories & Payment Methods
router.post('/categories', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts') && !hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'غير مصرح' });
  const { kind, name, sort_order = 0 } = req.body || {};
  if (!['expense', 'revenue', 'payment_method'].includes(kind) || !String(name || '').trim()) {
    return res.status(400).json({ error: 'يرجى تحديد النوع والاسم بشكل صحيح' });
  }
  const info = db.prepare('INSERT INTO acc_categories (kind, name, is_active, is_system, sort_order) VALUES (?, ?, 1, 0, ?)').run(kind, String(name).trim(), Number(sort_order) || 0);
  logAudit(req.user.id, 'acc_category_created', 'acc_categories', Number(info.lastInsertRowid), `إضافة تصنيف/طريقة (${name})`);
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تمت الإضافة بنجاح' });
});

router.put('/categories/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts') && !hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM acc_categories WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'العنصر غير موجود' });
  const b = req.body || {};
  const newName = b.name !== undefined ? String(b.name).trim() : ex.name;
  const newActive = b.is_active !== undefined ? (b.is_active ? 1 : 0) : ex.is_active;
  const newOrder = b.sort_order !== undefined ? Number(b.sort_order) : ex.sort_order;
  db.prepare('UPDATE acc_categories SET name = ?, is_active = ?, sort_order = ? WHERE id = ?').run(newName, newActive, newOrder, id);
  logAudit(req.user.id, 'acc_category_updated', 'acc_categories', id, `تحديث (${ex.name} -> ${newName})`);
  res.json({ message: 'تم التحديث بنجاح' });
});

router.delete('/categories/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts') && !hasPerm(req.user, 'acc_edit')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM acc_categories WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'العنصر غير موجود' });
  const used = ex.kind === 'payment_method'
    ? db.prepare(`SELECT id FROM acc_vouchers WHERE payment_method = ? AND COALESCE(is_cancelled, 0) = 0 LIMIT 1`).get(ex.name)
    : db.prepare(`SELECT id FROM acc_vouchers WHERE category_name = ? AND COALESCE(is_cancelled, 0) = 0 LIMIT 1`).get(ex.name);
  if (used) {
    db.prepare('UPDATE acc_categories SET is_active = 0 WHERE id = ?').run(id);
    return res.json({ message: `تم تعطيل «${ex.name}» مع الحفاظ على السجلات المرتبطة به` });
  }
  db.prepare('DELETE FROM acc_categories WHERE id = ?').run(id);
  res.json({ message: `تم حذف «${ex.name}» بنجاح` });
});

// Bank Accounts & Cash Box
router.post('/accounts', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'غير مصرح' });
  const b = req.body || {};
  const accType = b.account_type === 'cash' ? 'cash' : 'bank';
  const name = String(b.name || '').trim();
  if (!name) return res.status(400).json({ error: 'يرجى إدخال اسم الحساب' });
  const opening = Number(b.opening_balance) || 0;
  const info = db.prepare(`
    INSERT INTO acc_accounts (name, account_type, bank_name, account_number, opening_balance, current_balance, is_active, notes)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(name, accType, String(b.bank_name || ''), String(b.account_number || ''), opening, opening, String(b.notes || ''));
  recomputeAccountBalances();
  logAudit(req.user.id, 'acc_account_created', 'acc_accounts', Number(info.lastInsertRowid), `إضافة حساب: ${name}`);
  res.status(201).json({ id: Number(info.lastInsertRowid), message: 'تمت إضافة الحساب البنكي بنجاح' });
});

router.put('/accounts/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_accounts')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM acc_accounts WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'الحساب غير موجود' });
  const b = req.body || {};
  db.prepare(`
    UPDATE acc_accounts
    SET name = ?, bank_name = ?, account_number = ?, opening_balance = ?, is_active = ?, notes = ?
    WHERE id = ?
  `).run(
    String(b.name ?? ex.name).trim(),
    String(b.bank_name ?? ex.bank_name),
    String(b.account_number ?? ex.account_number),
    b.opening_balance !== undefined ? Number(b.opening_balance) : Number(ex.opening_balance),
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : ex.is_active,
    String(b.notes ?? ex.notes),
    id
  );
  recomputeAccountBalances();
  logAudit(req.user.id, 'acc_account_updated', 'acc_accounts', id, `تحديث بيانات الحساب: ${ex.name}`);
  res.json({ message: 'تم تحديث بيانات الحساب وإعادة احتساب الرصيد' });
});

// Employees
router.post('/employees', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const b = req.body || {};
  const fullName = String(b.full_name || '').trim();
  if (!fullName) return res.status(400).json({ error: 'اسم الموظف مطلوب' });
  const code = nextCode('EMP', 'acc_employees', 'emp_code');
  const info = db.prepare(`
    INSERT INTO acc_employees (emp_code, full_name, phone, job_title, hire_date, base_salary, allowances, payment_method, employment_status, salary_eligibility, notes)
    VALUES (?, ?, ?, ?, ?, ?, 0, 'تحويل بنكي', ?, 'eligible', ?)
  `).run(
    code, fullName, String(b.phone || '').trim(), String(b.job_title || 'موظف'),
    b.hire_date || new Date().toISOString().slice(0, 10), Number(b.base_salary) || 0,
    b.employment_status === 'stopped' ? 'stopped' : 'active', String(b.notes || '')
  );
  logAudit(req.user.id, 'acc_employee_created', 'acc_employees', Number(info.lastInsertRowid), `إضافة موظف: ${fullName}`);
  res.status(201).json({ id: Number(info.lastInsertRowid), emp_code: code, message: 'تمت إضافة الموظف بنجاح' });
});

router.put('/employees/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT * FROM acc_employees WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'الموظف غير موجود' });
  const b = req.body || {};
  db.prepare(`
    UPDATE acc_employees
    SET full_name = ?, phone = ?, job_title = ?, hire_date = ?, base_salary = ?, employment_status = ?, notes = ?
    WHERE id = ?
  `).run(
    String(b.full_name ?? ex.full_name).trim(),
    String(b.phone ?? ex.phone ?? '').trim(),
    String(b.job_title ?? ex.job_title),
    String(b.hire_date ?? ex.hire_date),
    b.base_salary !== undefined ? Number(b.base_salary) : Number(ex.base_salary),
    b.employment_status || ex.employment_status,
    String(b.notes ?? ex.notes),
    id
  );
  logAudit(req.user.id, 'acc_employee_updated', 'acc_employees', id, `تحديث بيانات الموظف: ${ex.full_name}`);
  res.json({ message: 'تم تحديث بيانات الموظف مع الحفاظ على سجلات الرواتب السابقة' });
});

// Payroll Monthly Runs
router.post('/payroll/generate', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const monthKey = String(req.body?.month_key || new Date().toISOString().slice(0, 7));
  const emps = db.prepare(`SELECT * FROM acc_employees WHERE employment_status = 'active'`).all();
  const ins = db.prepare(`
    INSERT OR IGNORE INTO acc_payroll_runs (month_key, employee_id, employee_name, employee_phone, base_salary, allowances, bonuses, deductions, net_due, paid_amount, remaining_amount, status, is_excluded, payment_method)
    VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, 'pending', 0, ?)
  `);
  let count = 0;
  for (const e of emps) {
    const base = Number(e.base_salary) || 0;
    const r = ins.run(monthKey, e.id, e.full_name, e.phone || '', base, base, base, e.payment_method || 'تحويل بنكي');
    if (r.changes > 0) count++;
  }
  logAudit(req.user.id, 'acc_payroll_generated', 'acc_payroll_runs', null, `تجهيز كشف رواتب شهر ${monthKey}`);
  res.status(201).json({ count, message: `تم تجهيز كشف رواتب ${monthKey} (${count} موظف مضاف)` });
});

router.post('/payroll/add-to-month', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const { month_key, employee_id } = req.body || {};
  const emp = db.prepare('SELECT * FROM acc_employees WHERE id = ?').get(Number(employee_id));
  if (!emp || !month_key) return res.status(400).json({ error: 'يرجى تحديد الشهر والموظف' });
  const existing = db.prepare('SELECT * FROM acc_payroll_runs WHERE month_key = ? AND employee_id = ?').get(String(month_key), emp.id);
  if (existing) {
    db.prepare('UPDATE acc_payroll_runs SET is_excluded = 0 WHERE id = ?').run(existing.id);
    return res.json({ message: `تمت إعادة إدراج ${emp.full_name} في كشف ${month_key}` });
  }
  const base = Number(emp.base_salary) || 0;
  db.prepare(`
    INSERT INTO acc_payroll_runs (month_key, employee_id, employee_name, employee_phone, base_salary, allowances, bonuses, deductions, net_due, paid_amount, remaining_amount, status, is_excluded, payment_method)
    VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, 'pending', 0, ?)
  `).run(String(month_key), emp.id, emp.full_name, emp.phone || '', base, base, base, emp.payment_method || 'تحويل بنكي');
  res.status(201).json({ message: `تمت إضافة ${emp.full_name} إلى كشف ${month_key}` });
});

router.put('/payroll/:id', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM acc_payroll_runs WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'سجل الراتب غير موجود' });
  const b = req.body || {};

  if (b.is_excluded !== undefined) {
    if (row.status === 'paid' && b.is_excluded) return res.status(409).json({ error: 'لا يمكن استبعاد موظف تم صرف راتبه بالفعل' });
    db.prepare('UPDATE acc_payroll_runs SET is_excluded = ? WHERE id = ?').run(b.is_excluded ? 1 : 0, id);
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
    const accId = resolveAccountId(paymentMethod, b.account_id);
    if (!accId) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي أو الصندوق لصرف الراتب' });

    const paidDate = b.paid_date || new Date().toISOString().slice(0, 10);
    const pvCode = nextCode('PV', 'acc_vouchers', 'voucher_code');
    const refNum = String(b.reference_number || '').trim();

    db.exec('BEGIN TRANSACTION;');
    try {
      db.prepare(`
        INSERT INTO acc_vouchers (voucher_code, voucher_type, voucher_date, party_name, amount, amount_words, reason, category_name, payment_method, reference_number, is_collected, account_id, payroll_run_id, notes, issuer_name, created_by)
        VALUES (?, 'payment', ?, ?, ?, ?, ?, 'الرواتب', ?, ?, 1, ?, ?, ?, ?, ?)
      `).run(pvCode, paidDate, row.employee_name, netDue, numberToArabicWords(netDue), `صرف راتب شهر ${row.month_key}`, paymentMethod, refNum, accId, id, notes || `راتب شهر ${row.month_key}`, req.user.full_name || 'المسؤول', req.user.id);

      db.prepare(`
        UPDATE acc_payroll_runs
        SET base_salary = ?, bonuses = ?, deductions = ?, net_due = ?, paid_amount = ?, remaining_amount = 0, status = 'paid', paid_date = ?, payment_method = ?, account_id = ?, notes = ?
        WHERE id = ?
      `).run(baseSalary, bonuses, deductions, netDue, netDue, paidDate, paymentMethod, accId, notes, id);
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      return res.status(400).json({ error: e.message });
    }
    recomputeAccountBalances();
    logAudit(req.user.id, 'acc_payroll_paid', 'acc_payroll_runs', id, `صرف راتب ${row.employee_name} لشهر ${row.month_key} بمبلغ ${netDue.toFixed(3)} د.ك (${pvCode})`);
    return res.json({ message: `تم صرف راتب ${row.employee_name} وإصدار سند الصرف ${pvCode}` });
  }

  if (row.status === 'paid') {
    return res.status(409).json({ error: 'تم صرف هذا الراتب مسبقاً؛ لتعديله احذف سند الصرف المرتبط أولاً' });
  }
  db.prepare(`
    UPDATE acc_payroll_runs
    SET base_salary = ?, bonuses = ?, deductions = ?, net_due = ?, remaining_amount = ?, notes = ?
    WHERE id = ?
  `).run(baseSalary, bonuses, deductions, netDue, netDue, notes, id);
  logAudit(req.user.id, 'acc_payroll_updated', 'acc_payroll_runs', id, `تحديث راتب ${row.employee_name} (${row.month_key})`);
  res.json({ message: 'تم حفظ تعديلات الراتب بنجاح' });
});

router.post('/payroll/bulk-pay', requireAuth, isInternalOnly, (req, res) => {
  if (!hasPerm(req.user, 'acc_payroll')) return res.status(403).json({ error: 'غير مصرح' });
  const { ids = [], pay_all = false, month_key, payment_method = 'تحويل بنكي', account_id, reference_number = '', paid_date } = req.body || {};
  const accId = resolveAccountId(payment_method, account_id);
  if (!accId) return res.status(400).json({ error: 'يرجى تحديد الحساب البنكي أو الصندوق لصرف الرواتب' });

  let targetRows = [];
  if (pay_all && month_key) {
    targetRows = db.prepare(`SELECT * FROM acc_payroll_runs WHERE month_key = ? AND COALESCE(is_excluded, 0) = 0 AND status != 'paid' AND net_due > 0`).all(String(month_key));
  } else {
    const idList = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
    if (idList.length) {
      targetRows = db.prepare(`SELECT * FROM acc_payroll_runs WHERE id IN (${idList.map(() => '?').join(',')}) AND COALESCE(is_excluded, 0) = 0 AND status != 'paid' AND net_due > 0`).all(...idList);
    }
  }
  if (!targetRows.length) return res.status(400).json({ error: 'لا توجد رواتب غير مصروفة محددة للصرف' });

  const dateStr = paid_date || new Date().toISOString().slice(0, 10);
  let paidCount = 0;
  db.exec('BEGIN TRANSACTION;');
  try {
    for (const row of targetRows) {
      const amt = Number(row.net_due) || 0;
      if (amt <= 0) continue;
      const pvCode = nextCode('PV', 'acc_vouchers', 'voucher_code');
      db.prepare(`
        INSERT INTO acc_vouchers (voucher_code, voucher_type, voucher_date, party_name, amount, amount_words, reason, category_name, payment_method, reference_number, is_collected, account_id, payroll_run_id, notes, issuer_name, created_by)
        VALUES (?, 'payment', ?, ?, ?, ?, ?, 'الرواتب', ?, ?, 1, ?, ?, ?, ?, ?)
      `).run(pvCode, dateStr, row.employee_name, amt, numberToArabicWords(amt), `صرف راتب شهر ${row.month_key}`, payment_method, String(reference_number || ''), accId, row.id, `صرف جماعي لراتب ${row.month_key}`, req.user.full_name || 'المسؤول', req.user.id);
      db.prepare(`
        UPDATE acc_payroll_runs
        SET paid_amount = ?, remaining_amount = 0, status = 'paid', paid_date = ?, payment_method = ?, account_id = ?
        WHERE id = ?
      `).run(amt, dateStr, payment_method, accId, row.id);
      paidCount++;
    }
    db.exec('COMMIT;');
  } catch (e) {
    db.exec('ROLLBACK;');
    return res.status(400).json({ error: e.message });
  }

  recomputeAccountBalances();
  logAudit(req.user.id, 'acc_payroll_bulk_paid', 'acc_payroll_runs', null, `صرف رواتب جماعي (${paidCount} موظف)`);
  res.json({ paid_count: paidCount, message: `تم صرف ${paidCount} راتب وإصدار سندات الصرف تلقائياً` });
});

export default router;
