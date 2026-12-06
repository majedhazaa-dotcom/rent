import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { BACKUP_SECTIONS, EXCEL_EXPORT_SECTIONS, sanitizeRowForExport } from '../../shared/backupHelpers.js';

const BACKUP_SECRET = process.env.BACKUP_SECRET || process.env.JWT_SECRET || 'villa-kuwait-brokerage-secret-2026';
const ENC_KEY = crypto.createHash('sha256').update(BACKUP_SECRET).digest();

function encryptPayload(plainObj) {
  const json = JSON.stringify(plainObj);
  const checksum = crypto.createHash('sha256').update(json).digest('hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const enc = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted_payload: `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`,
    checksum_sha256: checksum,
    size_bytes: Buffer.byteLength(json, 'utf8'),
  };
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

async function verifyAdminPasswordSb(sb, userId, password) {
  if (!password) return false;
  const { data } = await sb.from('users').select('password_hash').eq('id', userId).maybeSingle();
  if (!data?.password_hash) return false;
  return bcrypt.compareSync(String(password), data.password_hash);
}

async function createBackupSnapshotSb(sb, { user, sectionKeys, backupType, isPreRestore = false, notes = '', storageLocation = 'database' }) {
  const validKeys = sectionKeys.filter((k) => BACKUP_SECTIONS.some((s) => s.key === k));
  if (!validKeys.length) throw new Error('يرجى تحديد قسم واحد على الأقل للنسخ الاحتياطي');

  const selected = new Set(validKeys);
  const tableNames = new Set();
  for (const s of BACKUP_SECTIONS) {
    if (selected.has(s.key)) {
      for (const t of s.tables) tableNames.add(t);
    }
  }

  const tables = {};
  const recordCounts = {};
  for (const tbl of tableNames) {
    const { data, error } = await sb.from(tbl).select('*');
    tables[tbl] = !error && Array.isArray(data) ? data : [];
    recordCounts[tbl] = tables[tbl].length;
  }

  const payload = {
    schema_version: 1,
    created_at: new Date().toISOString(),
    backup_type: backupType,
    sections: validKeys,
    tables,
  };
  const { encrypted_payload, checksum_sha256, size_bytes } = encryptPayload(payload);
  decryptAndVerifyPayload(encrypted_payload, checksum_sha256);

  const code = `BK-${Date.now().toString().slice(-8)}`;
  const { data, error } = await sb.from('system_backups').insert({
    backup_code: code,
    backup_type: backupType,
    sections_json: validKeys,
    record_counts_json: recordCounts,
    size_bytes,
    checksum_sha256,
    encrypted_payload,
    storage_location: storageLocation,
    status: 'verified',
    is_pre_restore: Boolean(isPreRestore),
    notes: String(notes || ''),
    created_by: user?.id || null,
    created_by_name: user?.full_name || 'النظام',
  }).select().single();
  if (error) throw new Error(error.message);
  return { id: data.id, backup_code: code, size_bytes, record_counts: recordCounts, checksum_sha256 };
}

export function registerBackupsRoutes(app, { requireAuth, getSupabase, logAudit }) {
  app.get('/api/backups/home-status', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_view')) return res.json({ allowed: false });
    const sb = getSupabase();
    const [{ data: settings }, { data: lastRows }, { count }] = await Promise.all([
      sb.from('backup_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('system_backups').select('backup_code, created_at, status, backup_type').eq('status', 'verified').order('id', { ascending: false }).limit(1),
      sb.from('system_backups').select('*', { count: 'exact', head: true }),
    ]);
    const lastBackup = lastRows?.[0];
    res.json({
      allowed: true,
      auto_enabled: Boolean(settings?.auto_enabled),
      last_run_at: settings?.last_run_at || lastBackup?.created_at || null,
      last_status: settings?.last_status || (lastBackup ? 'success' : ''),
      last_message: settings?.last_message || '',
      last_backup_code: settings?.last_backup_code || lastBackup?.backup_code || '',
      total_backups: count || 0,
    });
  });

  app.get('/api/backups', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_view')) return res.status(403).json({ error: 'لا تملك صلاحية عرض النسخ الاحتياطية' });
    const sb = getSupabase();
    const [{ data: backups }, { data: autoSettings }] = await Promise.all([
      sb.from('system_backups')
        .select('id, backup_code, backup_type, sections_json, record_counts_json, size_bytes, checksum_sha256, storage_location, status, is_pre_restore, notes, created_by, created_by_name, created_at')
        .order('id', { ascending: false }),
      sb.from('backup_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    res.json({
      backups: backups || [],
      auto_settings: autoSettings || {},
      supabase_plan_info: {
        physical_pitr_enabled: false,
        note: 'خطة Supabase الحالية لا تتضمن PITR أو النسخ الفيزيائي التلقائي المجدول (يتطلب ترقية لخطة Pro + PITR). النسخ الاحتياطي التطبيقي المشفّر يعمل بالكامل ضمن الاشتراك الحالي دون تكاليف إضافية.',
      },
    });
  });

  app.post('/api/backups', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_create')) return res.status(403).json({ error: 'لا تملك صلاحية إنشاء نسخة احتياطية' });
    try {
      const sb = getSupabase();
      const b = req.body || {};
      const backupType = b.backup_type === 'partial' ? 'partial' : 'full';
      const sectionKeys = backupType === 'full' ? BACKUP_SECTIONS.map((s) => s.key) : (Array.isArray(b.sections) ? b.sections : []);
      const created = await createBackupSnapshotSb(sb, {
        user: req.user,
        sectionKeys,
        backupType,
        notes: b.notes || '',
        storageLocation: b.storage_location || 'database',
      });
      await logAudit(req.user.id, 'backup_created', 'system_backups', created.id, `إنشاء نسخة احتياطية ${backupType === 'full' ? 'كاملة' : 'جزئية'} (${created.backup_code})`, '', JSON.stringify({ sections: sectionKeys, size_bytes: created.size_bytes }));
      res.status(201).json({ ...created, message: `تم إنشاء النسخة الاحتياطية ${created.backup_code} والتحقق من سلامتها بنجاح` });
    } catch (e) {
      res.status(400).json({ error: e.message || 'فشل إنشاء النسخة الاحتياطية' });
    }
  });

  app.get('/api/backups/:id/download', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_download')) return res.status(403).json({ error: 'لا تملك صلاحية تنزيل النسخ الاحتياطية' });
    const sb = getSupabase();
    const id = Number(req.params.id);
    const { data: row } = await sb.from('system_backups').select('*').eq('id', id).maybeSingle();
    if (!row) return res.status(404).json({ error: 'النسخة غير موجودة' });
    await logAudit(req.user.id, 'backup_downloaded', 'system_backups', id, `تنزيل النسخة الاحتياطية ${row.backup_code}`, '', '');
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

  app.post('/api/backups/verify', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_restore')) return res.status(403).json({ error: 'لا تملك صلاحية استعادة البيانات' });
    try {
      const sb = getSupabase();
      const { backup_id, external_file_content } = req.body || {};
      let encryptedPayload = '';
      let expectedChecksum = null;
      let backupCode = 'EXTERNAL';

      if (backup_id) {
        const { data: row } = await sb.from('system_backups').select('*').eq('id', Number(backup_id)).maybeSingle();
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
      res.json({ valid: true, backup_code: backupCode, backup_type: data.backup_type, created_at: data.created_at, sections: data.sections, record_counts: counts });
    } catch (e) {
      res.status(400).json({ valid: false, error: e.message || 'فشل التحقق من النسخة الاحتياطية' });
    }
  });

  app.post('/api/backups/restore', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_restore')) return res.status(403).json({ error: 'لا تملك صلاحية استعادة البيانات' });
    const sb = getSupabase();
    const { backup_id, external_file_content, sections, confirm_password, confirm_explicit } = req.body || {};
    if (!confirm_explicit) return res.status(400).json({ error: 'يرجى تأكيد عملية الاستعادة صراحة قبل التنفيذ' });
    if (!(await verifyAdminPasswordSb(sb, req.user.id, confirm_password))) {
      return res.status(403).json({ error: 'كلمة مرور المسؤول غير صحيحة — تم إلغاء الاستعادة' });
    }

    let preRestore = null;
    try {
      let encryptedPayload = '';
      let expectedChecksum = null;
      let sourceLabel = '';
      if (backup_id) {
        const { data: row } = await sb.from('system_backups').select('*').eq('id', Number(backup_id)).maybeSingle();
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

      preRestore = await createBackupSnapshotSb(sb, {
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

      for (const tbl of targetTables) {
        const rows = data.tables[tbl];
        if (!Array.isArray(rows) || rows.length === 0) continue;
        await sb.from(tbl).upsert(rows, { onConflict: tbl === 'system_settings' ? 'key' : 'id' });
      }

      await logAudit(req.user.id, 'backup_restored', 'system_backups', backup_id ? Number(backup_id) : null, `استعادة البيانات من ${sourceLabel}`, '', JSON.stringify({ pre_restore_code: preRestore.backup_code }));
      res.json({
        message: `تمت استعادة البيانات بنجاح. تم حفظ نسخة أمان للوضع السابق برقم ${preRestore.backup_code}`,
        pre_restore_code: preRestore.backup_code,
        restored_sections: targetSections,
      });
    } catch (e) {
      res.status(400).json({
        error: e.message || 'فشلت عملية الاستعادة',
        pre_restore_code: preRestore?.backup_code || null,
      });
    }
  });

  app.delete('/api/backups/:id', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_delete')) return res.status(403).json({ error: 'لا تملك صلاحية حذف النسخ الاحتياطية' });
    const sb = getSupabase();
    if (!(await verifyAdminPasswordSb(sb, req.user.id, req.body?.confirm_password))) {
      return res.status(403).json({ error: 'كلمة مرور المسؤول غير صحيحة' });
    }
    const id = Number(req.params.id);
    const { data: ex } = await sb.from('system_backups').select('id, backup_code').eq('id', id).maybeSingle();
    if (!ex) return res.status(404).json({ error: 'النسخة غير موجودة' });
    await sb.from('system_backups').delete().eq('id', id);
    await logAudit(req.user.id, 'backup_deleted', 'system_backups', id, `حذف النسخة الاحتياطية ${ex.backup_code} (دون المساس بالبيانات الأصلية)`, '', '');
    res.json({ message: `تم حذف النسخة ${ex.backup_code} فقط مع بقاء جميع البيانات الأصلية سليمة` });
  });

  app.put('/api/backups/auto-settings', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_auto_config')) return res.status(403).json({ error: 'لا تملك صلاحية إدارة النسخ التلقائي' });
    const sb = getSupabase();
    const b = req.body || {};
    await sb.from('backup_settings').upsert({
      id: 1,
      auto_enabled: Boolean(b.auto_enabled),
      schedule_type: String(b.schedule_type || 'daily'),
      custom_days: Math.max(1, Number(b.custom_days) || 7),
      max_backups: Math.max(1, Number(b.max_backups) || 10),
      retention_days: Math.max(1, Number(b.retention_days) || 30),
      storage_location: String(b.storage_location || 'database'),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });
    const { data: updated } = await sb.from('backup_settings').select('*').eq('id', 1).maybeSingle();
    await logAudit(req.user.id, 'backup_auto_settings_updated', 'backup_settings', 1, 'تحديث إعدادات النسخ الاحتياطي التلقائي', '', JSON.stringify(b));
    res.json({ message: 'تم حفظ إعدادات النسخ التلقائي بنجاح', auto_settings: updated });
  });

  app.post('/api/backups/auto-run', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_auto_config')) return res.status(403).json({ error: 'لا تملك صلاحية تشغيل النسخ التلقائي' });
    const sb = getSupabase();
    const { data: settings } = await sb.from('backup_settings').select('*').eq('id', 1).maybeSingle();
    try {
      const created = await createBackupSnapshotSb(sb, {
        user: req.user,
        sectionKeys: BACKUP_SECTIONS.map((s) => s.key),
        backupType: 'full',
        notes: 'نسخة تلقائية مجدولة',
        storageLocation: settings?.storage_location || 'database',
      });
      await sb.from('backup_settings').update({
        last_run_at: new Date().toISOString(),
        last_status: 'success',
        last_message: `تمت النسخة التلقائية ${created.backup_code} بنجاح`,
        last_backup_code: created.backup_code,
      }).eq('id', 1);
      await logAudit(req.user.id, 'backup_auto_executed', 'system_backups', created.id, `تشغيل النسخ التلقائي (${created.backup_code})`, '', '');
      res.json({ message: `تم تنفيذ النسخ التلقائي بنجاح (${created.backup_code})`, ...created });
    } catch (e) {
      await sb.from('backup_settings').update({
        last_run_at: new Date().toISOString(),
        last_status: 'failed',
        last_message: e.message || 'فشل النسخ التلقائي',
      }).eq('id', 1);
      res.status(500).json({ error: e.message || 'فشل النسخ التلقائي' });
    }
  });

  app.post('/api/backups/export-excel', requireAuth, isInternalAuthorized, async (req, res) => {
    if (!hasPerm(req.user, 'backup_export_excel')) return res.status(403).json({ error: 'لا تملك صلاحية تصدير البيانات إلى Excel' });
    try {
      const sb = getSupabase();
      const { sections = [], date_from = '', date_to = '', mode = 'single', columns_by_section = {} } = req.body || {};
      const selectedDefs = EXCEL_EXPORT_SECTIONS.filter((s) => sections.includes(s.key));
      if (!selectedDefs.length) return res.status(400).json({ error: 'يرجى تحديد قسم واحد على الأقل للتصدير' });

      const loadRows = async (def) => {
        const { data } = await sb.from(def.table).select('*');
        let rows = (data || []).map(sanitizeRowForExport);
        if (date_from || date_to) {
          rows = rows.filter((r) => {
            const d = String(r.created_at || r.date || '').slice(0, 10);
            if (!d) return true;
            if (date_from && d < date_from) return false;
            if (date_to && d > date_to) return false;
            return true;
          });
        }
        const chosenCols = Array.isArray(columns_by_section[def.key]) && columns_by_section[def.key].length ? columns_by_section[def.key] : null;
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
        for (const r of rows) ws.addRow(cols.map((c) => r[c] ?? ''));
      };

      await logAudit(req.user.id, 'backup_excel_exported', 'excel_export', null, `تصدير Excel للأقسام: ${selectedDefs.map((d) => d.label).join(', ')}`, '', JSON.stringify({ mode, date_from, date_to }));

      if (mode === 'separate') {
        const files = [];
        for (const def of selectedDefs) {
          const wb = new ExcelJS.Workbook();
          const { rows, chosenCols } = await loadRows(def);
          populateSheet(wb, def, rows, chosenCols);
          const buf = await wb.xlsx.writeBuffer();
          files.push({ filename: `villa-${def.key}.xlsx`, base64: Buffer.from(buf).toString('base64') });
        }
        return res.json({ mode: 'separate', files });
      }

      const wb = new ExcelJS.Workbook();
      for (const def of selectedDefs) {
        const { rows, chosenCols } = await loadRows(def);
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
}
