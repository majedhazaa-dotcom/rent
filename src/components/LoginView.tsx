import React, { useState } from 'react';
import { Lock, User, LogIn, ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { apiFetch, setToken } from '../api/client';

export const LoginView: React.FC<{ onSuccess: (user: any) => void }> = ({ onSuccess }) => {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password, ...(needs2fa ? { totp_code: totpCode } : {}) }),
      });
      if (res.requires_2fa) {
        setNeeds2fa(true);
        return;
      }
      if (!res.token || !res.user) {
        throw new Error('استجابة غير مكتملة من الخادم');
      }
      setToken(res.token);
      onSuccess(res.user);
    } catch (err: any) {
      setError(err.message || 'فشل تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-950 via-emerald-900 to-emerald-800 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-emerald-200/40">
        <div className="bg-emerald-900 p-7 text-white flex flex-col items-center text-center">
          <BrandLogo size="lg" light />
          <p className="text-emerald-100 text-xs mt-3">
            نظام إدارة العقارات والصفقات والعملاء المتكامل
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-7 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold p-3 rounded-xl">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1.5">اسم المستخدم</label>
            <div className="relative">
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-emerald-600 outline-none"
                required
              />
              <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1.5">كلمة المرور</label>
            <div className="relative">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-emerald-600 outline-none"
                required
              />
              <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
            </div>
          </div>

          {needs2fa && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-1.5">
              <label className="block text-xs font-bold text-amber-950">رمز التحقق بخطوتين (6 أرقام)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-center font-mono text-base tracking-widest"
                dir="ltr"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 shadow-md transition cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            {loading ? 'جاري التحقق...' : 'دخول إلى النظام'}
          </button>

          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-[11px] text-emerald-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              حسابات تجريبية لاختبار الصلاحيات:
            </div>
            <div className="flex justify-between">
              <span>المدير العام: <code className="font-bold">admin / admin123</code></span>
              {needs2fa && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-1.5">
              <label className="block text-xs font-bold text-amber-950">رمز التحقق بخطوتين (6 أرقام)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-center font-mono text-base tracking-widest"
                dir="ltr"
              />
            </div>
          )}

          <button
                type="button"
                onClick={() => { setUsername('admin'); setPassword('admin123'); }}
                className="text-emerald-700 font-bold underline cursor-pointer"
              >
                تعبئة
              </button>
            </div>
            <div className="flex justify-between">
              <span>موظف: <code className="font-bold">khaled / 123456</code></span>
              {needs2fa && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-1.5">
              <label className="block text-xs font-bold text-amber-950">رمز التحقق بخطوتين (6 أرقام)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-center font-mono text-base tracking-widest"
                dir="ltr"
              />
            </div>
          )}

          <button
                type="button"
                onClick={() => { setUsername('khaled'); setPassword('123456'); }}
                className="text-emerald-700 font-bold underline cursor-pointer"
              >
                تعبئة
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
