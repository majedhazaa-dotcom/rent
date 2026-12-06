import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { db } from '../db/database.js';
import { requireAuth, logAudit } from '../middleware/auth.js';
import { BACKUP_SECTIONS, EXCEL_EXPORT_SECTIONS, sanitizeRowForExport } from '../../shared/backupHelpers.js';

const router = express.Router();

const BACKUP_SECRET = process.env.BACKUP_SECRET || process.env.JWT_SECRET || 'villa-kuwait-brokerage-secret-2026';
const ENC_KEY = crypto.createHash('sha256').update(BACKUP_SECRET).digest();

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

function encryptPayload(plainObj) {
  const json = JSON.stringify(plainObj);
  const checksum = crypto.createHash('sha256').update(json).digest('hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const enc = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope = `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  return { encrypted_payload: envelope, checksum_sha256: checksum, size_bytes: Buffer.byteLength(json, 'utf8') };
}

function decryptAndVerifyPayload(encryptedPayload, expectedChecksum = null) {
  const parts = String(encryptedPayload || '').split(':');
  if (parts.length !== 3) throw new Error('تنسيق ملف النسخة الاحتياطية غير صالح أو تالف');
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  const actualChecksum = crypto.createHash('sha256').update(dec).digest('hex');
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error('فشل التحقق من سلامة النسخة (Checksum غير متطابق)');
  }
  const parsed = JSON.parse(dec);
  if (!parsed || parsed.schema_version !== 1 || !parsed.tables) {
    throw new Error('إصدار النسخة الاحتياطية غير متوافق');
  }
  return { data: parsed, checksum_sha256: actualChecksum };
}

const isInternalAuthorized = (req, res, next) => {
  if (req.user?.user_type === 'external' || req.user?.cooperating_office_id) {
    return res.status(403).json({ error: 'قسم النسخ الاحتياطي متاح للإدارة والمخولين الداخليين فقط' });
  }
  next();
};

const hasPerm = (user, key) => {
  if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
  return Boolean(user?.effective_permissions?.[key]);
};

function verifyAdminPassword(userId, password) {
  if (!password) return false;
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
  if (!row?.password_hash) return false;
  return bcrypt.compareSync(String(password), row.password_hash);
}

function collectSectionTables(sectionKeys) {
  const selected = new Set(sectionKeys);
  const tableNames = new Set();
  for (const s of BACKUP_SECTIONS) {
    if (selected.has(s.key)) {
      for (const t of s.tables) tableNames.add(t);
    }
  }
  const tables = {};
  const recordCounts = {};
  for (const tbl of tableNames) {
    try {
      const rows = db.prepare(`SELECT * FROM ${tbl}`).all();
      tables[tbl] = rows;
      recordCounts[tbl] = rows.length;
    } catch {
      tables[tbl] = [];
      recordCounts[tbl] = 0;
    }
  }
  return { tables, recordCounts };
}

function createBackupSnapshot({ user, sectionKeys, backupType, isPreRestore = false, notes = '', storageLocation = 'database' }) {
  const validKeys = sectionKeys.filter((k) => BACKUP_SECTIONS.some((s) => s.key === k));
  if (!validKeys.length) throw new Error('يرجى تحديد قسم واحد على الأقل للنسخ الاحتياطي');

  const { tables, recordCounts } = collectSectionTables(validKeys);
  const payload = {
    schema_version: 1,
    created_at: new Date().toISOString(),
    backup_type: backupType,
    sections: validKeys,
    tables,
  };
  const { encrypted_payload, checksum_sha256, size_bytes } = encryptPayload(payload);

  // Verify immediately before marking verified
  decryptAndVerifyPayload(encrypted_payload, checksum_sha256);

  const code = `BK-${Date.now().toString().slice(-8)}`;
  const info = db.prepare(`
    INSERT INTO system_backups (backup_code, backup_type, sections_json, record_counts_json, size_bytes, checksum_sha256, encrypted_payload, storage_location, status, is_pre_restore, notes, created_by, created_by_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?)
  `).run(
    code,
    backupType,
    JSON.stringify(validKeys),
    JSON.stringify(recordCounts),
    size_bytes,
    checksum_sha256,
    encrypted_payload,
    storageLocation,
    isPreRestore ? 1 : 0,
    String(notes || ''),
    user?.id || null,
    user?.full_name || 'النظام'
  );
  return { id: Number(info.lastInsertRowid), backup_code: code, size_bytes, record_counts: recordCounts, checksum_sha256 };
}

router.get('/home-status', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_view')) return res.json({ allowed: false });
  const settings = db.prepare('SELECT * FROM backup_settings WHERE id = 1').get() || {};
  const lastBackup = db.prepare("SELECT backup_code, created_at, status, backup_type FROM system_backups WHERE status = 'verified' ORDER BY id DESC LIMIT 1").get();
  const total = db.prepare('SELECT COUNT(*) AS c FROM system_backups').get()?.c || 0;
  res.json({
    allowed: true,
    auto_enabled: Boolean(settings.auto_enabled),
    last_run_at: settings.last_run_at || lastBackup?.created_at || null,
    last_status: settings.last_status || (lastBackup ? 'success' : ''),
    last_message: settings.last_message || '',
    last_backup_code: settings.last_backup_code || lastBackup?.backup_code || '',
    total_backups: total,
  });
});

router.get('/', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض النسخ الاحتياطية' });
  const rows = db.prepare(`
    SELECT id, backup_code, backup_type, sections_json, record_counts_json, size_bytes, checksum_sha256,
           storage_location, status, is_pre_restore, notes, created_by, created_by_name, created_at
    FROM system_backups ORDER BY id DESC
  `).all().map((r) => ({
    ...r,
    sections_json: parseJson(r.sections_json, []),
    record_counts_json: parseJson(r.record_counts_json, {}),
  }));
  const settings = db.prepare('SELECT * FROM backup_settings WHERE id = 1').get() || {};
  res.json({
    backups: rows,
    auto_settings: settings,
    supabase_plan_info: {
      physical_pitr_enabled: false,
      note: 'خطة Supabase الحالية لا تتضمن PITR أو النسخ الفيزيائي التلقائي المجدول (يتطلب ترقية لخطة Pro + PITR). النسخ الاحتياطي التطبيقي المشفّر يعمل بالكامل ضمن الاشتراك الحالي دون تكاليف إضافية.',
    },
  });
});

router.post('/', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_create')) return res.status(403).json({ error: 'لا تملك صلاحية إنشاء نسخة احتياطية' });
  try {
    const b = req.body || {};
    const backupType = b.backup_type === 'partial' ? 'partial' : 'full';
    const sectionKeys = backupType === 'full'
      ? BACKUP_SECTIONS.map((s) => s.key)
      : (Array.isArray(b.sections) ? b.sections : []);
    const created = createBackupSnapshot({
      user: req.user,
      sectionKeys,
      backupType,
      notes: b.notes || '',
      storageLocation: b.storage_location || 'database',
    });
    logAudit(req.user.id, 'backup_created', 'system_backups', created.id, `إنشاء نسخة احتياطية ${backupType === 'full' ? 'كاملة' : 'جزئية'} (${created.backup_code})`, '', JSON.stringify({ sections: sectionKeys, size_bytes: created.size_bytes }));
    res.status(201).json({ ...created, message: `تم إنشاء النسخة الاحتياطية ${created.backup_code} والتحقق من سلامتها بنجاح` });
  } catch (e) {
    res.status(400).json({ error: e.message || 'فشل إنشاء النسخة الاحتياطية' });
  }
});

router.get('/:id/download', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_download')) return res.status(403).json({ error: 'لا تملك صلاحية تنزيل النسخ الاحتياطية' });
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM system_backups WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'النسخة غير موجودة' });
  logAudit(req.user.id, 'backup_downloaded', 'system_backups', id, `تنزيل النسخة الاحتياطية ${row.backup_code}`, '', '');
  const envelope = JSON.stringify({
    format: 'VILLA_ENCRYPTED_BACKUP_V1',
    backup_code: row.backup_code,
    backup_type: row.backup_type,
    checksum_sha256: row.checksum_sha256,
    created_at: row.created_at,
    payload: row.encrypted_payload,
  }, null, 2);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${row.backup_code}.vbackup"`);
  res.send(envelope);
});

router.post('/verify', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_restore')) return res.status(403).json({ error: 'لا تملك صلاحية استعادة البيانات' });
  try {
    const { backup_id, external_file_content } = req.body || {};
    let encryptedPayload = '';
    let expectedChecksum = null;
    let backupCode = 'EXTERNAL';

    if (backup_id) {
      const row = db.prepare('SELECT * FROM system_backups WHERE id = ?').get(Number(backup_id));
      if (!row) return res.status(404).json({ error: 'النسخة غير موجودة' });
      encryptedPayload = row.encrypted_payload;
      expectedChecksum = row.checksum_sha256;
      backupCode = row.backup_code;
    } else if (external_file_content) {
      const parsedFile = typeof external_file_content === 'string' ? JSON.parse(external_file_content) : external_file_content;
      if (parsedFile.format !== 'VILLA_ENCRYPTED_BACKUP_V1' || !parsedFile.payload) {
        return res.status(400).json({ error: 'تنسيق ملف النسخة الخارجية غير مدعوم' });
      }
      encryptedPayload = parsedFile.payload;
      expectedChecksum = parsedFile.checksum_sha256 || null;
      backupCode = parsedFile.backup_code || 'EXTERNAL';
    } else {
      return res.status(400).json({ error: 'يرجى تحديد نسخة محفوظة أو رفع ملف نسخة احتياطية' });
    }

    const { data } = decryptAndVerifyPayload(encryptedPayload, expectedChecksum);
    const counts = Object.fromEntries(Object.entries(data.tables).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
    res.json({
      valid: true,
      backup_code: backupCode,
      backup_type: data.backup_type,
      created_at: data.created_at,
      sections: data.sections,
      record_counts: counts,
    });
  } catch (e) {
    res.status(400).json({ valid: false, error: e.message || 'فشل التحقق من النسخة الاحتياطية' });
  }
});

router.post('/restore', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_restore')) return res.status(403).json({ error: 'لا تملك صلاحية استعادة البيانات' });
  const { backup_id, external_file_content, sections, confirm_password, confirm_explicit } = req.body || {};
  if (!confirm_explicit) return res.status(400).json({ error: 'يرجى تأكيد عملية الاستعادة صراحة قبل التنفيذ' });
  if (!verifyAdminPassword(req.user.id, confirm_password)) {
    return res.status(403).json({ error: 'كلمة مرور المسؤول غير صحيحة — تم إلغاء الاستعادة' });
  }

  let preRestore = null;
  try {
    let encryptedPayload = '';
    let expectedChecksum = null;
    let sourceLabel = '';

    if (backup_id) {
      const row = db.prepare('SELECT * FROM system_backups WHERE id = ?').get(Number(backup_id));
      if (!row) return res.status(404).json({ error: 'النسخة غير موجودة' });
      encryptedPayload = row.encrypted_payload;
      expectedChecksum = row.checksum_sha256;
      sourceLabel = row.backup_code;
    } else if (external_file_content) {
      const parsedFile = typeof external_file_content === 'string' ? JSON.parse(external_file_content) : external_file_content;
      encryptedPayload = parsedFile.payload;
      expectedChecksum = parsedFile.checksum_sha256 || null;
      sourceLabel = parsedFile.backup_code || 'EXTERNAL_FILE';
    } else {
      return res.status(400).json({ error: 'يرجى تحديد مصدر الاستعادة' });
    }

    const { data } = decryptAndVerifyPayload(encryptedPayload, expectedChecksum);
    const targetSections = Array.isArray(sections) && sections.length ? sections.filter((s) => data.sections.includes(s)) : data.sections;
    if (!targetSections.length) return res.status(400).json({ error: 'لا توجد أقسام متاحة للاستعادة' });

    // Create automatic safety backup of current state before restoring
    preRestore = createBackupSnapshot({
      user: req.user,
      sectionKeys: BACKUP_SECTIONS.map((s) => s.key),
      backupType: 'full',
      isPreRestore: true,
      notes: `نسخة أمان تلقائية قبل استعادة ${sourceLabel}`,
    });

    const targetTables = new Set();
    for (const s of BACKUP_SECTIONS) {
      if (targetSections.includes(s.key)) {
        for (const t of s.tables) targetTables.add(t);
      }
    }

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN TRANSACTION;');
    try {
      for (const tbl of targetTables) {
        const rows = data.tables[tbl];
        if (!Array.isArray(rows) || rows.length === 0) continue;
        const tableCols = db.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);
        if (!tableCols.length) continue;

        for (const row of rows) {
          const cols = Object.keys(row).filter((c) => tableCols.includes(c));
          if (!cols.length) continue;
          const placeholders = cols.map(() => '?').join(', ');
          const stmt = db.prepare(`INSERT OR REPLACE INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders})`);
          stmt.run(...cols.map((c) => row[c]));
        }
      }
      db.exec('COMMIT;');
      db.exec('PRAGMA foreign_keys = ON;');
    } catch (txErr) {
      db.exec('ROLLBACK;');
      db.exec('PRAGMA foreign_keys = ON;');
      throw txErr;
    }

    logAudit(req.user.id, 'backup_restored', 'system_backups', backup_id ? Number(backup_id) : null, `استعادة البيانات من ${sourceLabel} (أقسام: ${targetSections.join(', ')})`, '', JSON.stringify({ pre_restore_code: preRestore.backup_code }));
    res.json({
      message: `تمت استعادة البيانات بنجاح. تم حفظ نسخة أمان للوضع السابق برقم ${preRestore.backup_code}`,
      pre_restore_code: preRestore.backup_code,
      restored_sections: targetSections,
    });
  } catch (e) {
    res.status(400).json({
      error: e.message || 'فشلت عملية الاستعادة وتم التراجع للحفاظ على البيانات الحالية',
      pre_restore_code: preRestore?.backup_code || null,
    });
  }
});

router.delete('/:id', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_delete')) return res.status(403).json({ error: 'لا تملك صلاحية حذف النسخ الاحتياطية' });
  const { confirm_password } = req.body || {};
  if (!verifyAdminPassword(req.user.id, confirm_password)) {
    return res.status(403).json({ error: 'كلمة مرور المسؤول غير صحيحة' });
  }
  const id = Number(req.params.id);
  const ex = db.prepare('SELECT id, backup_code FROM system_backups WHERE id = ?').get(id);
  if (!ex) return res.status(404).json({ error: 'النسخة غير موجودة' });
  db.prepare('DELETE FROM system_backups WHERE id = ?').run(id);
  logAudit(req.user.id, 'backup_deleted', 'system_backups', id, `حذف النسخة الاحتياطية ${ex.backup_code} (دون المساس بالبيانات الأصلية)`, '', '');
  res.json({ message: `تم حذف النسخة ${ex.backup_code} فقط مع بقاء جميع البيانات الأصلية سليمة` });
});

router.put('/auto-settings', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_auto_config')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة النسخ التلقائي' });
  const b = req.body || {};
  const old = db.prepare('SELECT * FROM backup_settings WHERE id = 1').get();
  db.prepare(`
    UPDATE backup_settings
    SET auto_enabled = ?, schedule_type = ?, custom_days = ?, max_backups = ?, retention_days = ?, storage_location = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(
    b.auto_enabled ? 1 : 0,
    String(b.schedule_type || 'daily'),
    Math.max(1, Number(b.custom_days) || 7),
    Math.max(1, Number(b.max_backups) || 10),
    Math.max(1, Number(b.retention_days) || 30),
    String(b.storage_location || 'database'),
  );
  logAudit(req.user.id, 'backup_auto_settings_updated', 'backup_settings', 1, 'تحديث إعدادات النسخ الاحتياطي التلقائي', JSON.stringify(old), JSON.stringify(b));
  res.json({ message: 'تم حفظ إعدادات النسخ التلقائي بنجاح', auto_settings: db.prepare('SELECT * FROM backup_settings WHERE id = 1').get() });
});

router.post('/auto-run', requireAuth, isInternalAuthorized, (req, res) => {
  if (!hasPerm(req.user, 'backup_auto_config')) return res.status(403).json({ error: 'لا تملك صلاحية تشغيل النسخ التلقائي' });
  const settings = db.prepare('SELECT * FROM backup_settings WHERE id = 1').get() || {};
  try {
    const created = createBackupSnapshot({
      user: req.user,
      sectionKeys: BACKUP_SECTIONS.map((s) => s.key),
      backupType: 'full',
      notes: 'نسخة تلقائية مجدولة',
      storageLocation: settings.storage_location || 'database',
    });
    const maxB = Math.max(1, Number(settings.max_backups) || 10);
    const oldIds = db.prepare('SELECT id FROM system_backups WHERE is_pre_restore = 0 ORDER BY id DESC LIMIT -1 OFFSET ?').all(maxB).map((r) => r.id);
    if (oldIds.length) {
      db.prepare(`DELETE FROM system_backups WHERE id IN (${oldIds.map(() => '?').join(',')})`).run(...oldIds);
    }
    db.prepare(`UPDATE backup_settings SET last_run_at = datetime('now'), last_status = 'success', last_message = ?, last_backup_code = ? WHERE id = 1`)
      .run(`تمت النسخة التلقائية ${created.backup_code} بنجاح`, created.backup_code);
    logAudit(req.user.id, 'backup_auto_executed', 'system_backups', created.id, `تشغيل النسخ التلقائي (${created.backup_code})`, '', '');
    res.json({ message: `تم تنفيذ النسخ التلقائي بنجاح (${created.backup_code})`, ...created });
  } catch (e) {
    db.prepare(`UPDATE backup_settings SET last_run_at = datetime('now'), last_status = 'failed', last_message = ? WHERE id = 1`).run(e.message || 'فشل النسخ التلقائي');
    res.status(500).json({ error: e.message || 'فشل النسخ التلقائي' });
  }
});

router.post('/export-excel', requireAuth, isInternalAuthorized, async (req, res) => {
  if (!hasPerm(req.user, 'backup_export_excel')) return res.status(403).json({ error: 'لا تملك صلاحية تصدير البيانات إلى Excel' });
  try {
    const { sections = [], date_from = '', date_to = '', mode = 'single', columns_by_section = {} } = req.body || {};
    const selectedDefs = EXCEL_EXPORT_SECTIONS.filter((s) => sections.includes(s.key));
    if (!selectedDefs.length) return res.status(400).json({ error: 'يرجى تحديد قسم واحد على الأقل للتصدير' });

    const loadRows = (def) => {
      let rows = db.prepare(`SELECT * FROM ${def.table}`).all().map(sanitizeRowForExport);
      if (date_from || date_to) {
        rows = rows.filter((r) => {
          const d = String(r.created_at || r.date || '').slice(0, 10);
          if (!d) return true;
          if (date_from && d < date_from) return false;
          if (date_to && d > date_to) return false;
          return true;
        });
      }
      const chosenCols = Array.isArray(columns_by_section[def.key]) && columns_by_section[def.key].length
        ? columns_by_section[def.key]
        : null;
      return { rows, chosenCols };
    };

    const populateSheet = (wb, def, rows, chosenCols) => {
      const ws = wb.addWorksheet(def.label.slice(0, 31), { views: [{ rightToLeft: true }] });
      if (!rows.length) {
        ws.addRow(['لا توجد بيانات في الفترة المحددة']);
        return;
      }
      const cols = chosenCols ? chosenCols.filter((c) => Object.prototype.hasOwnProperty.call(rows[0], c)) : Object.keys(rows[0]);
      ws.addRow(cols);
      ws.getRow(1).font = { bold: true, color: { argb: 'FFF3D78D' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF142840' } };
      for (const r of rows) {
        ws.addRow(cols.map((c) => r[c] ?? ''));
      }
    };

    logAudit(req.user.id, 'backup_excel_exported', 'excel_export', null, `تصدير Excel للأقسام: ${selectedDefs.map((d) => d.label).join(', ')}`, '', JSON.stringify({ mode, date_from, date_to }));

    if (mode === 'separate') {
      const files = [];
      for (const def of selectedDefs) {
        const wb = new ExcelJS.Workbook();
        const { rows, chosenCols } = loadRows(def);
        populateSheet(wb, def, rows, chosenCols);
        const buf = await wb.xlsx.writeBuffer();
        files.push({ filename: `villa-${def.key}.xlsx`, base64: Buffer.from(buf).toString('base64') });
      }
      return res.json({ mode: 'separate', files });
    }

    const wb = new ExcelJS.Workbook();
    for (const def of selectedDefs) {
      const { rows, chosenCols } = loadRows(def);
      populateSheet(wb, def, rows, chosenCols);
    }
    const buf = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="villa-export-${Date.now()}.xlsx"`);
    res.send(Buffer.from(buf));
  } catch (e) {
    res.status(500).json({ error: e.message || 'فشل التصدير إلى Excel' });
  }
});

export default router;
