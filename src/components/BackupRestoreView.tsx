import React, { useEffect, useState } from 'react';
import {
  DatabaseBackup, Download, RotateCcw, FileSpreadsheet, Clock, ShieldCheck,
  AlertTriangle, CheckCircle2, Trash2, Upload, Lock, Play, Info
} from 'lucide-react';
import { apiFetch, getToken } from '../api/client';
import { BACKUP_SECTIONS, EXCEL_EXPORT_SECTIONS, AUTO_BACKUP_SCHEDULES } from '../../shared/backupHelpers';

type TabKey = 'create' | 'saved' | 'restore' | 'excel' | 'auto';

const fmtBytes = (b: number) => {
  if (!b) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
};

export const BackupHomeAlert: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const [status, setStatus] = useState<any>(null);
  useEffect(() => {
    apiFetch('/api/backups/home-status').then(setStatus).catch(() => {});
  }, []);
  if (!status?.allowed) return null;

  const isFailed = status.last_status === 'failed';
  return (
    <div
      className={`mb-4 rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
        isFailed ? 'bg-red-50 border-red-200 text-red-900' : 'bg-[#142840]/5 border-[#D4AD58]/50 text-[#142840]'
      }`}
      dir="rtl"
    >
      <div className="flex items-center gap-2.5">
        <DatabaseBackup className={`w-5 h-5 ${isFailed ? 'text-red-600' : 'text-[#D4AD58]'}`} />
        <div>
          <div className="font-black">
            {isFailed
              ? 'تنبيه: فشل آخر نسخ احتياطي تلقائي'
              : status.last_run_at
                ? `آخر نسخة احتياطية ناجحة: ${status.last_backup_code || ''} (${new Date(status.last_run_at).toLocaleString('ar-KW')})`
                : 'النسخ الاحتياطي: لا توجد نسخ محفوظة بعد'}
          </div>
          {status.last_message && <div className="text-[11px] opacity-80">{status.last_message}</div>}
        </div>
      </div>
      <button onClick={onOpen} className="px-3.5 py-1.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
        إدارة النسخ الاحتياطي
      </button>
    </div>
  );
};

export const BackupRestoreView: React.FC<{ user: any }> = ({ user }) => {
  const [tab, setTab] = useState<TabKey>('create');
  const [backups, setBackups] = useState<any[]>([]);
  const [autoSettings, setAutoSettings] = useState<any>({
    auto_enabled: false, schedule_type: 'daily', custom_days: 7, max_backups: 10, retention_days: 30, storage_location: 'database',
  });
  const [planInfo, setPlanInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create tab state
  const [backupType, setBackupType] = useState<'full' | 'partial'>('full');
  const [selectedSections, setSelectedSections] = useState<string[]>(BACKUP_SECTIONS.map((s) => s.key));
  const [backupNotes, setBackupNotes] = useState('');

  // Restore tab state
  const [restoreSource, setRestoreSource] = useState<'saved' | 'file'>('saved');
  const [restoreBackupId, setRestoreBackupId] = useState<number | ''>('');
  const [externalFileContent, setExternalFileContent] = useState('');
  const [verifyResult, setVerifyResult] = useState<any>(null);
  const [restoreSections, setRestoreSections] = useState<string[]>([]);
  const [confirmExplicit, setConfirmExplicit] = useState(false);
  const [restorePassword, setRestorePassword] = useState('');

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deletePassword, setDeletePassword] = useState('');

  // Excel export state
  const [excelSections, setExcelSections] = useState<string[]>(['properties', 'client_requests']);
  const [excelMode, setExcelMode] = useState<'single' | 'separate'>('single');
  const [excelFrom, setExcelFrom] = useState('');
  const [excelTo, setExcelTo] = useState('');

  const hasPerm = (k: string) => {
    if (user?.is_primary_admin || user?.role === 'admin' || user?.job_role === 'super_admin') return true;
    return Boolean(user?.effective_permissions?.[k]);
  };

  const notify = (type: 'ok' | 'err', text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 6000);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/backups');
      setBackups(res.backups || []);
      if (res.auto_settings) setAutoSettings(res.auto_settings);
      setPlanInfo(res.supabase_plan_info || null);
      if ((res.backups || []).length && !restoreBackupId) {
        setRestoreBackupId(res.backups[0].id);
      }
    } catch (e: any) {
      notify('err', e.message || 'تعذر تحميل بيانات النسخ الاحتياطي');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const handleCreateBackup = async () => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/backups', {
        method: 'POST',
        body: JSON.stringify({
          backup_type: backupType,
          sections: backupType === 'full' ? BACKUP_SECTIONS.map((s) => s.key) : selectedSections,
          notes: backupNotes,
          storage_location: autoSettings.storage_location || 'database',
        }),
      });
      setBackupNotes('');
      notify('ok', res.message);
      await loadData();
      setTab('saved');
    } catch (e: any) {
      notify('err', e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (b: any) => {
    try {
      const token = getToken();
      const res = await fetch(`/api/backups/${b.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'تعذر تنزيل النسخة');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${b.backup_code}.vbackup`;
      a.click();
      URL.revokeObjectURL(url);
      notify('ok', `تم تنزيل النسخة المشفرة ${b.backup_code}`);
    } catch (e: any) {
      notify('err', e.message);
    }
  };

  const handleVerifyRestore = async () => {
    setBusy(true);
    setVerifyResult(null);
    try {
      const res = await apiFetch('/api/backups/verify', {
        method: 'POST',
        body: JSON.stringify(
          restoreSource === 'saved'
            ? { backup_id: Number(restoreBackupId) }
            : { external_file_content: externalFileContent }
        ),
      });
      setVerifyResult(res);
      setRestoreSections(res.sections || []);
      notify('ok', `النسخة ${res.backup_code} سليمة ومتوافقة وجاهزة للاستعادة`);
    } catch (e: any) {
      notify('err', e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteRestore = async () => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/backups/restore', {
        method: 'POST',
        body: JSON.stringify({
          ...(restoreSource === 'saved' ? { backup_id: Number(restoreBackupId) } : { external_file_content: externalFileContent }),
          sections: restoreSections,
          confirm_explicit: confirmExplicit,
          confirm_password: restorePassword,
        }),
      });
      setConfirmExplicit(false);
      setRestorePassword('');
      setVerifyResult(null);
      notify('ok', res.message);
      await loadData();
    } catch (e: any) {
      notify('err', e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBackup = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/backups/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ confirm_password: deletePassword }),
      });
      setDeleteTarget(null);
      setDeletePassword('');
      notify('ok', res.message);
      await loadData();
    } catch (e: any) {
      notify('err', e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = async () => {
    setBusy(true);
    try {
      const token = getToken();
      const res = await fetch('/api/backups/export-excel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          sections: excelSections,
          date_from: excelFrom,
          date_to: excelTo,
          mode: excelMode,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'فشل التصدير إلى Excel');
      }
      if (excelMode === 'separate') {
        const j = await res.json();
        for (const f of j.files || []) {
          const bin = atob(f.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = f.filename;
          a.click();
          URL.revokeObjectURL(url);
        }
        notify('ok', `تم تصدير ${(j.files || []).length} ملفات Excel بنجاح`);
      } else {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `villa-export-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        notify('ok', 'تم تصدير ملف Excel بنجاح');
      }
    } catch (e: any) {
      notify('err', e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAuto = async () => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/backups/auto-settings', {
        method: 'PUT',
        body: JSON.stringify(autoSettings),
      });
      setAutoSettings(res.auto_settings);
      notify('ok', res.message);
    } catch (e: any) {
      notify('err', e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRunAutoNow = async () => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/backups/auto-run', { method: 'POST' });
      notify('ok', res.message);
      await loadData();
    } catch (e: any) {
      notify('err', e.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm font-bold text-[#142840]">جاري تحميل مركز النسخ الاحتياطي واستعادة البيانات...</div>;
  }

  return (
    <div className="space-y-5" dir="rtl">
      <div className="bg-gradient-to-l from-[#142840] to-[#1D3557] text-white rounded-2xl p-5 border border-[#D4AD58]/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#F3D78D]">النسخ الاحتياطي واستعادة البيانات</h1>
          <p className="text-xs text-slate-300 mt-1">نسخ احتياطي مشفّر (AES-256-GCM)، التحقق من السلامة، استعادة آمنة، وتصدير XLSX</p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-[#F3D78D] text-xs font-bold border border-[#D4AD58]/40">
          <ShieldCheck className="w-4 h-4" /> محمي بتشفير وفحص سلامة SHA-256
        </span>
      </div>

      {planInfo && (
        <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs font-bold flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-700" />
          <span>{planInfo.note}</span>
        </div>
      )}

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
        {[
          { key: 'create', label: 'إنشاء نسخة احتياطية', icon: <DatabaseBackup className="w-4 h-4" /> },
          { key: 'saved', label: `النسخ الاحتياطية المحفوظة (${backups.length})`, icon: <ShieldCheck className="w-4 h-4" /> },
          { key: 'restore', label: 'استعادة البيانات', icon: <RotateCcw className="w-4 h-4" /> },
          { key: 'excel', label: 'التصدير إلى Excel', icon: <FileSpreadsheet className="w-4 h-4" /> },
          { key: 'auto', label: 'إعدادات النسخ التلقائي', icon: <Clock className="w-4 h-4" /> },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as TabKey)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer border ${
              tab === t.key ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-white text-[#142840] border-slate-200 hover:border-[#D4AD58]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Create Backup */}
      {tab === 'create' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
          {!hasPerm('backup_create') ? (
            <div className="p-4 rounded-xl bg-amber-50 text-amber-900 font-bold flex items-center gap-2"><Lock className="w-4 h-4" /> لا تملك صلاحية إنشاء نسخة احتياطية</div>
          ) : (
            <>
              <div className="flex gap-3">
                <button type="button" onClick={() => setBackupType('full')} className={`px-4 py-2 rounded-xl font-black border cursor-pointer ${backupType === 'full' ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 border-slate-200'}`}>
                  نسخة احتياطية كاملة (جميع الأقسام)
                </button>
                <button type="button" onClick={() => setBackupType('partial')} className={`px-4 py-2 rounded-xl font-black border cursor-pointer ${backupType === 'partial' ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 border-slate-200'}`}>
                  نسخة جزئية (أقسام محددة)
                </button>
              </div>

              {backupType === 'partial' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {BACKUP_SECTIONS.map((s) => {
                    const checked = selectedSections.includes(s.key);
                    return (
                      <label key={s.key} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => setSelectedSections(e.target.checked ? [...selectedSections, s.key] : selectedSections.filter((k) => k !== s.key))}
                        />
                        {s.label}
                      </label>
                    );
                  })}
                </div>
              )}

              <div>
                <label className="block font-bold text-[#142840] mb-1">ملاحظات النسخة (اختياري)</label>
                <input value={backupNotes} onChange={(e) => setBackupNotes(e.target.value)} placeholder="مثال: نسخة ما قبل تحديث الأسعار..." className="w-full px-3 py-2 rounded-xl border border-slate-200" />
              </div>

              <button disabled={busy} onClick={handleCreateBackup} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer disabled:opacity-50">
                <DatabaseBackup className="w-4 h-4" /> {busy ? 'جاري الإنشاء والتحقق...' : 'إنشاء نسخة احتياطية مشفّرة الآن'}
              </button>
            </>
          )}
        </div>
      )}

      {/* Tab 2: Saved Backups */}
      {tab === 'saved' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto text-xs">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-[#142840] text-[#F3D78D]">
                <th className="p-2.5">رقم النسخة</th>
                <th className="p-2.5">التاريخ والوقت</th>
                <th className="p-2.5">النوع</th>
                <th className="p-2.5">الأقسام المشمولة</th>
                <th className="p-2.5">الحجم</th>
                <th className="p-2.5">المنشئ</th>
                <th className="p-2.5">الحالة</th>
                <th className="p-2.5">الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              {backups.length === 0 ? (
                <tr><td colSpan={8} className="p-6 text-center text-slate-500 font-bold">لا توجد نسخ احتياطية محفوظة بعد</td></tr>
              ) : backups.map((b) => (
                <tr key={b.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="p-2.5 font-mono font-black text-[#142840]">
                    {b.backup_code}
                    {b.is_pre_restore ? <span className="mr-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">قبل الاستعادة</span> : null}
                  </td>
                  <td className="p-2.5">{new Date(b.created_at).toLocaleString('ar-KW')}</td>
                  <td className="p-2.5 font-bold">{b.backup_type === 'full' ? 'كاملة' : 'جزئية'}</td>
                  <td className="p-2.5 max-w-[220px] truncate" title={(b.sections_json || []).join(', ')}>{(b.sections_json || []).length} أقسام</td>
                  <td className="p-2.5">{fmtBytes(b.size_bytes)}</td>
                  <td className="p-2.5">{b.created_by_name || 'النظام'}</td>
                  <td className="p-2.5">
                    <span className={`px-2 py-0.5 rounded-full font-bold ${b.status === 'verified' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                      {b.status === 'verified' ? 'ناجحة وموثقة' : 'فاشلة'}
                    </span>
                  </td>
                  <td className="p-2.5 flex flex-wrap gap-1.5">
                    {hasPerm('backup_download') && (
                      <button onClick={() => handleDownload(b)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#142840] text-[#F3D78D] font-bold cursor-pointer">
                        <Download className="w-3.5 h-3.5" /> تنزيل
                      </button>
                    )}
                    {hasPerm('backup_restore') && (
                      <button onClick={() => { setRestoreSource('saved'); setRestoreBackupId(b.id); setVerifyResult(null); setTab('restore'); }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D4AD58] text-[#142840] font-bold cursor-pointer">
                        <RotateCcw className="w-3.5 h-3.5" /> استعادة
                      </button>
                    )}
                    {hasPerm('backup_delete') && (
                      <button onClick={() => setDeleteTarget(b)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-bold cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" /> حذف
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 3: Restore */}
      {tab === 'restore' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
          {!hasPerm('backup_restore') ? (
            <div className="p-4 rounded-xl bg-amber-50 text-amber-900 font-bold flex items-center gap-2"><Lock className="w-4 h-4" /> لا تملك صلاحية استعادة البيانات</div>
          ) : (
            <>
              <div className="flex gap-3">
                <button type="button" onClick={() => { setRestoreSource('saved'); setVerifyResult(null); }} className={`px-4 py-2 rounded-xl font-black border cursor-pointer ${restoreSource === 'saved' ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 border-slate-200'}`}>
                  من النسخ المحفوظة
                </button>
                <button type="button" onClick={() => { setRestoreSource('file'); setVerifyResult(null); }} className={`px-4 py-2 rounded-xl font-black border cursor-pointer ${restoreSource === 'file' ? 'bg-[#142840] text-[#F3D78D] border-[#D4AD58]' : 'bg-slate-50 border-slate-200'}`}>
                  رفع ملف خارجي (.vbackup)
                </button>
              </div>

              {restoreSource === 'saved' ? (
                <select value={restoreBackupId} onChange={(e) => { setRestoreBackupId(Number(e.target.value)); setVerifyResult(null); }} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold">
                  <option value="">اختر النسخة...</option>
                  {backups.map((b) => (
                    <option key={b.id} value={b.id}>{b.backup_code} — {new Date(b.created_at).toLocaleString('ar-KW')} ({b.backup_type === 'full' ? 'كاملة' : 'جزئية'})</option>
                  ))}
                </select>
              ) : (
                <label className="flex items-center gap-2 p-4 rounded-xl border-2 border-dashed border-[#D4AD58] bg-slate-50 cursor-pointer font-bold">
                  <Upload className="w-5 h-5 text-[#D4AD58]" />
                  <span>{externalFileContent ? 'تم تحميل الملف بنجاح — اضغط «فحص السلامة» للمتابعة' : 'اختر ملف النسخة المشفرة (.vbackup)'}</span>
                  <input
                    type="file"
                    accept=".vbackup,.json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const r = new FileReader();
                      r.onload = () => setExternalFileContent(String(r.result || ''));
                      r.readAsText(f);
                    }}
                  />
                </label>
              )}

              <button disabled={busy} onClick={handleVerifyRestore} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 text-white font-black cursor-pointer">
                <ShieldCheck className="w-4 h-4 text-[#D4AD58]" /> فحص سلامة وتوافق النسخة قبل الاستعادة
              </button>

              {verifyResult?.valid && (
                <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/60 space-y-3">
                  <div className="font-black text-emerald-900">النسخة {verifyResult.backup_code} موثقة وسليمة — اختر الأقسام المراد استعادتها:</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {(verifyResult.sections || []).map((sk: string) => {
                      const def = BACKUP_SECTIONS.find((s) => s.key === sk);
                      const checked = restoreSections.includes(sk);
                      return (
                        <label key={sk} className="flex items-center gap-2 p-2 rounded-lg bg-white border border-emerald-200 font-bold">
                          <input type="checkbox" checked={checked} onChange={(e) => setRestoreSections(e.target.checked ? [...restoreSections, sk] : restoreSections.filter((x) => x !== sk))} />
                          {def?.label || sk}
                        </label>
                      );
                    })}
                  </div>

                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                    سيتم إنشاء نسخة أمان تلقائية للبيانات الحالية قبل الاستعادة للتمكن من الرجوع إليها عند الحاجة.
                  </div>

                  <label className="flex items-center gap-2 font-black text-red-800">
                    <input type="checkbox" checked={confirmExplicit} onChange={(e) => setConfirmExplicit(e.target.checked)} />
                    أقرّ بموافقتي الصريحة على استعادة الأقسام المحددة
                  </label>

                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      type="password"
                      value={restorePassword}
                      onChange={(e) => setRestorePassword(e.target.value)}
                      placeholder="أدخل كلمة مرور المسؤول لتأكيد الهوية..."
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white min-w-[260px]"
                    />
                    <button disabled={busy || !confirmExplicit || !restorePassword} onClick={handleExecuteRestore} className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-red-700 text-white font-black cursor-pointer disabled:opacity-50">
                      <RotateCcw className="w-4 h-4" /> تنفيذ الاستعادة الآن
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab 4: Excel Export */}
      {tab === 'excel' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">
            ملاحظة: ملفات Excel (XLSX) مخصصة للاطلاع والتحليل فقط، ولا تُعد بديلاً عن النسخ الاحتياطية المشفرة القابلة للاستعادة. لا يتم تصدير كلمات المرور أو المفاتيح السرية.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {EXCEL_EXPORT_SECTIONS.map((s) => (
              <label key={s.key} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={excelSections.includes(s.key)}
                  onChange={(e) => setExcelSections(e.target.checked ? [...excelSections, s.key] : excelSections.filter((k) => k !== s.key))}
                />
                {s.label}
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold mb-1">من تاريخ</label>
              <input type="date" value={excelFrom} onChange={(e) => setExcelFrom(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <div>
              <label className="block font-bold mb-1">إلى تاريخ</label>
              <input type="date" value={excelTo} onChange={(e) => setExcelTo(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <div>
              <label className="block font-bold mb-1">طريقة التصدير</label>
              <select value={excelMode} onChange={(e) => setExcelMode(e.target.value as any)} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold">
                <option value="single">ملف Excel واحد (أوراق عمل منفصلة)</option>
                <option value="separate">ملف Excel مستقل لكل قسم</option>
              </select>
            </div>
          </div>

          {hasPerm('backup_export_excel') && (
            <button disabled={busy} onClick={handleExportExcel} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
              <FileSpreadsheet className="w-4 h-4" /> تصدير البيانات إلى Excel (XLSX)
            </button>
          )}
        </div>
      )}

      {/* Tab 5: Auto Backup */}
      {tab === 'auto' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
          <label className="flex items-center gap-2 font-black text-[#142840]">
            <input type="checkbox" checked={Boolean(autoSettings.auto_enabled)} onChange={(e) => setAutoSettings({ ...autoSettings, auto_enabled: e.target.checked })} />
            تفعيل النسخ الاحتياطي التلقائي المجدول
          </label>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-bold mb-1">الجدولة الزمنية</label>
              <select value={autoSettings.schedule_type} onChange={(e) => setAutoSettings({ ...autoSettings, schedule_type: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold">
                {AUTO_BACKUP_SCHEDULES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
            {autoSettings.schedule_type === 'custom' && (
              <div>
                <label className="block font-bold mb-1">كل (عدد الأيام)</label>
                <input type="number" min={1} value={autoSettings.custom_days} onChange={(e) => setAutoSettings({ ...autoSettings, custom_days: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
              </div>
            )}
            <div>
              <label className="block font-bold mb-1">الحد الأقصى للنسخ المحتفظ بها</label>
              <input type="number" min={1} value={autoSettings.max_backups} onChange={(e) => setAutoSettings({ ...autoSettings, max_backups: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <div>
              <label className="block font-bold mb-1">مدة الاحتفاظ (بالأيام)</label>
              <input type="number" min={1} value={autoSettings.retention_days} onChange={(e) => setAutoSettings({ ...autoSettings, retention_days: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <div>
              <label className="block font-bold mb-1">مكان التخزين الآمن</label>
              <select value={autoSettings.storage_location} onChange={(e) => setAutoSettings({ ...autoSettings, storage_location: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold">
                <option value="database">قاعدة البيانات المشفرة (داخلي محمي)</option>
                <option value="local_encrypted">تخزين محلي مشفر + قاعدة البيانات</option>
              </select>
            </div>
          </div>

          {hasPerm('backup_auto_config') && (
            <div className="flex flex-wrap gap-3">
              <button disabled={busy} onClick={handleSaveAuto} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] font-black cursor-pointer">
                <Clock className="w-4 h-4" /> حفظ إعدادات النسخ التلقائي
              </button>
              <button disabled={busy} onClick={handleRunAutoNow} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#142840] text-[#142840] font-black cursor-pointer">
                <Play className="w-4 h-4" /> تشغيل النسخ التلقائي الآن
              </button>
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl border border-red-200 p-5 w-full max-w-md space-y-3 text-xs">
            <div className="font-black text-base text-red-800">تأكيد حذف النسخة {deleteTarget.backup_code}</div>
            <p className="text-slate-600 font-bold">سيتم حذف ملف النسخة الاحتياطية فقط، ولن تتأثر أي بيانات أصلية في البرنامج.</p>
            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="أدخل كلمة مرور المسؤول لتأكيد الحذف..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => { setDeleteTarget(null); setDeletePassword(''); }} className="px-4 py-2 rounded-xl border border-slate-200 font-bold cursor-pointer">إلغاء</button>
              <button disabled={busy || !deletePassword} onClick={handleDeleteBackup} className="px-4 py-2 rounded-xl bg-red-700 text-white font-black cursor-pointer disabled:opacity-50">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
