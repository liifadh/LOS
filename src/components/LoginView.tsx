// src/components/LoginView.tsx
import React, { useState, useEffect, useRef } from 'react';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { signInWithPopup, signOut } from 'firebase/auth';
import { setSessionToken } from '../lib/api.ts';
import { ThemeMode } from '../lib/theme.ts';
import {
  AlertCircle,
  Mail,
  Lock,
  User,
  Phone,
  Eye,
  EyeOff,
  CheckCircle2,
  Clock,
  Sun,
  Moon,
  Monitor,
  Check,
} from 'lucide-react';

interface LoginViewProps {
  onLoginSuccess: () => void;
  authError: string | null;
  setAuthError: (err: string | null) => void;
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
}

type AuthMode = 'login' | 'register';

const THEME_OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'light', label: 'Tampilan Terang', icon: Sun },
  { mode: 'dark', label: 'Tampilan Gelap', icon: Moon },
  { mode: 'system', label: 'Ikuti Sistem', icon: Monitor },
];

export const LoginView: React.FC<LoginViewProps> = ({
  onLoginSuccess,
  authError,
  setAuthError,
  themeMode,
  onChangeTheme,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const activeThemeLabel =
    themeMode === 'light'
      ? 'Tampilan: Terang'
      : themeMode === 'dark'
      ? 'Tampilan: Gelap'
      : 'Tampilan: Ikuti Sistem';

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Registration form state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [registrationSuccess, setRegistrationSuccess] = useState<{
    name: string;
    email: string;
    viaGoogle?: boolean;
  } | null>(null);
  const [unregisteredGoogleHint, setUnregisteredGoogleHint] = useState(false);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setAuthError(null);
    setRegistrationSuccess(null);
    setUnregisteredGoogleHint(false);
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  // Standard Email + Password Login
  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!loginEmail.trim() || !loginPassword) {
      setAuthError('Email dan kata sandi wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data.error || 'Gagal masuk. Periksa kembali email dan kata sandi Anda.');
        return;
      }

      if (data.token || data.user) {
        setSessionToken(data.token || null);
        onLoginSuccess();
      } else {
        setAuthError('Respons otentikasi tidak valid.');
      }
    } catch {
      setAuthError('Tidak dapat terhubung ke server. Coba lagi beberapa saat.');
    } finally {
      setSubmitting(false);
    }
  };

  // Google OAuth via Firebase -> exchange ID token for HIBA session cookie/token
  const handleGoogleLogin = async () => {
    setSubmitting(true);
    setAuthError(null);
    setUnregisteredGoogleHint(false);
    try {
      setSessionToken(null);
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => {});

      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();

      const res = await fetch('/api/auth/google', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Authorization': `Bearer ${idToken}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      });

      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await res.json().catch(() => ({}))
        : null;

      if (!res.ok || !data) {
        await signOut(auth).catch(() => {});
        if (data?.code === 'USER_NOT_FOUND') {
          setUnregisteredGoogleHint(true);
        }
        setAuthError(
          data?.error || 'Gagal memverifikasi sesi login Google di server. Silakan coba lagi.'
        );
        return;
      }

      if (data.token || data.user) {
        setSessionToken(data.token || null);
      }
      onLoginSuccess();
    } catch (err: any) {
      await signOut(auth).catch(() => {});
      if (err.code === 'auth/popup-blocked') {
        setAuthError('Popup Google Sign-in diblokir oleh browser. Izinkan popup atau gunakan login email dan kata sandi.');
      } else if (err.code === 'auth/popup-closed-by-user') {
        setAuthError('Jendela login Google ditutup sebelum selesai.');
      } else {
        setAuthError(err.message || 'Gagal melakukan otentikasi dengan Google.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // One-click Registration via Google Sign-In (always PENDING Master Admin confirmation)
  const handleGoogleRegister = async () => {
    setSubmitting(true);
    setAuthError(null);
    setUnregisteredGoogleHint(false);
    setRegistrationSuccess(null);
    setMode('register');
    try {
      setSessionToken(null);
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => {});

      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();

      const res = await fetch('/api/auth/register-google', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Authorization': `Bearer ${idToken}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      });

      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await res.json().catch(() => ({}))
        : null;

      if (!res.ok || !data) {
        await signOut(auth).catch(() => {});
        setAuthError(
          data?.error || 'Gagal memproses pendaftaran dengan akun Google. Silakan coba lagi.'
        );
        return;
      }

      if (data.alreadyRegistered) {
        setSessionToken(data.token || null);
        onLoginSuccess();
        return;
      }

      await signOut(auth).catch(() => {});
      setAuthError(null);
      setRegistrationSuccess({
        name: data.data?.name || credential.user.displayName || 'Pengguna Google',
        email: data.data?.email || credential.user.email || '',
        viaGoogle: true,
      });
    } catch (err: any) {
      await signOut(auth).catch(() => {});
      if (err.code === 'auth/popup-blocked') {
        setAuthError('Popup Google diblokir oleh browser. Izinkan popup atau gunakan formulir pendaftaran manual di bawah.');
      } else if (err.code === 'auth/popup-closed-by-user') {
        setAuthError('Jendela pendaftaran Google ditutup sebelum selesai.');
      } else {
        setAuthError(err.message || 'Gagal melakukan pendaftaran dengan akun Google.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Standard Registration (always pending Master Admin confirmation & role assignment)
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!regName.trim() || regName.trim().length < 2) {
      setAuthError('Nama lengkap wajib diisi (minimal 2 karakter).');
      return;
    }
    if (!regEmail.trim()) {
      setAuthError('Alamat email wajib diisi.');
      return;
    }
    if (!regPhone.trim() || regPhone.trim().length < 8) {
      setAuthError('Nomor telepon / WhatsApp wajib diisi dengan benar.');
      return;
    }
    if (regPassword.length < 8) {
      setAuthError('Kata sandi minimal harus 8 karakter.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setAuthError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName.trim(),
          email: regEmail.trim(),
          phone: regPhone.trim(),
          password: regPassword,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data.error || 'Gagal mengirim pendaftaran akun.');
        return;
      }

      setRegistrationSuccess({
        name: data.data?.name || regName.trim(),
        email: data.data?.email || regEmail.trim(),
      });
      setRegName('');
      setRegEmail('');
      setRegPhone('');
      setRegPassword('');
      setRegConfirmPassword('');
    } catch {
      setAuthError('Tidak dapat terhubung ke server. Coba lagi beberapa saat.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 flex flex-col justify-center py-14 sm:py-10 px-3.5 sm:px-6 lg:px-8 relative overflow-x-clip transition-colors">
      {/* Subtle background glow (clipped so it never creates extra scroll height) */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl" />
      </div>

      {/* Top-Right Theme Switcher */}
      <div ref={themeMenuRef} className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
        <button
          id="btn-login-theme"
          type="button"
          onClick={() => setThemeMenuOpen((prev) => !prev)}
          title={activeThemeLabel}
          aria-label={activeThemeLabel}
          aria-expanded={themeMenuOpen}
          className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-md text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-sm transition cursor-pointer"
        >
          {themeMode === 'light' ? (
            <Sun className="w-4 h-4 text-amber-500" />
          ) : themeMode === 'dark' ? (
            <Moon className="w-4 h-4 text-blue-400" />
          ) : (
            <Monitor className="w-4 h-4" />
          )}
        </button>

        {themeMenuOpen && (
          <div className="absolute right-0 mt-2 w-44 max-w-[calc(100vw-1.5rem)] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl dark:shadow-2xl py-1.5 z-50">
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const isSelected = themeMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => {
                    onChangeTheme(opt.mode);
                    setThemeMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 text-xs text-left transition cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50 dark:bg-blue-600/20 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-3.5 h-3.5 ${
                        opt.mode === 'light'
                          ? 'text-amber-500'
                          : opt.mode === 'dark'
                          ? 'text-blue-500 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <span>{opt.label}</span>
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center relative z-10">
        <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white dark:bg-white/95 border border-slate-200 dark:border-slate-700/80 p-2 shadow-lg mb-3.5 sm:mb-4">
          <img
            src="/assets/aistudio/icon_-_2000x2000_72f288ac.png"
            alt="Logo HIBA LOS"
            className="w-full h-full object-contain"
          />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          HIBA LOS
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Sistem Manajemen Prospek &amp; Layanan Pelanggan
        </p>
      </div>

      <div className="mt-5 sm:mt-7 sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <div className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-md p-5 sm:p-8 shadow-2xl border border-slate-200 dark:border-slate-800 rounded-2xl">
          {/* Login / Register Mode Switcher */}
          <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                mode === 'login'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-2.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                mode === 'register'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Registrasi
            </button>
          </div>

          {/* Error Banner */}
          {authError && !registrationSuccess && (
            <div className="mb-5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 p-3.5 text-xs text-rose-800 dark:text-rose-200 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">{authError}</div>
              </div>
              {unregisteredGoogleHint && mode === 'login' && (
                <div className="pl-6 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleGoogleRegister}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer disabled:opacity-50"
                  >
                    Daftar dengan Akun Google
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => switchMode('register')}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-700 hover:bg-rose-100/70 dark:hover:bg-rose-900/40 transition cursor-pointer disabled:opacity-50"
                  >
                    Isi Formulir Manual
                  </button>
                </div>
              )}
            </div>
          )}

          {/* LOGIN FORM */}
          {mode === 'login' && (
            <div className="space-y-5">
              <form onSubmit={handleEmailLogin} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="nama@perusahaan.com"
                      className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Masukkan kata sandi"
                      className="w-full pl-10 pr-10 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  id="btn-login-submit"
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-xl text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 transition shadow-md shadow-blue-600/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submitting ? 'Memverifikasi...' : 'Masuk'}
                </button>
              </form>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white dark:bg-slate-900 px-3 text-slate-500">atau</span>
                </div>
              </div>

              <button
                id="btn-login-google"
                type="button"
                disabled={submitting}
                onClick={handleGoogleLogin}
                className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl text-sm font-semibold text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 dark:border-transparent transition shadow-sm dark:shadow-md active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span>Masuk dengan Akun Google</span>
              </button>

              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                Belum punya akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-semibold cursor-pointer"
                >
                  Daftar di sini
                </button>
              </p>
            </div>
          )}

          {/* REGISTRATION FORM */}
          {mode === 'register' && (
            <div>
              {registrationSuccess ? (
                <div className="text-center py-4 space-y-4">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Pendaftaran Berhasil Dikirim</h2>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      Data pendaftaran atas nama <span className="font-semibold text-slate-900 dark:text-white">{registrationSuccess.name}</span> ({registrationSuccess.email}) telah tersimpan.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-left flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="leading-relaxed">
                      Akun Anda berstatus <strong>Menunggu Konfirmasi</strong>. Silakan tunggu konfirmasi dari Master Admin untuk penetapan peran sebelum dapat masuk ke aplikasi.
                      {registrationSuccess.viaGoogle && (
                        <span className="block mt-1">
                          Setelah disetujui, Anda dapat langsung masuk melalui tombol <strong>Masuk dengan Akun Google</strong>.
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 transition cursor-pointer"
                  >
                    Kembali ke Halaman Masuk
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <button
                      id="btn-register-google"
                      type="button"
                      disabled={submitting}
                      onClick={handleGoogleRegister}
                      className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl text-sm font-semibold text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 dark:border-transparent transition shadow-sm dark:shadow-md active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                        />
                      </svg>
                      <span>{submitting ? 'Memproses Akun Google...' : 'Daftar dengan Akun Google'}</span>
                    </button>
                    <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                      Cara tercepat tanpa perlu membuat kata sandi baru.
                    </p>
                  </div>

                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white dark:bg-slate-900 px-3 text-slate-500">atau daftar manual</span>
                    </div>
                  </div>

                <form onSubmit={handleRegister} className="space-y-4">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Nama Lengkap
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-name"
                        type="text"
                        autoComplete="name"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Masukkan nama lengkap Anda"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="nama@perusahaan.com"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Nomor Telepon / WhatsApp
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-phone"
                        type="tel"
                        autoComplete="tel"
                        required
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="0812xxxxxxxx"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Kata Sandi
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Minimal 8 karakter"
                        className="w-full pl-10 pr-10 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-confirm-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Konfirmasi Kata Sandi
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="Ulangi kata sandi"
                        className="w-full pl-10 pr-10 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi kata sandi' : 'Lihat konfirmasi kata sandi'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    Setelah mendaftar, akun Anda harus dikonfirmasi terlebih dahulu oleh <strong className="text-slate-800 dark:text-slate-200">Master Admin</strong> untuk diberikan peran sebelum dapat mengakses aplikasi.
                  </div>

                  <button
                    id="btn-register-submit"
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 px-4 rounded-xl text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 transition shadow-md shadow-blue-600/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {submitting ? 'Mengirim Pendaftaran...' : 'Daftar Akun'}
                  </button>

                  <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                    Sudah punya akun?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-semibold cursor-pointer"
                    >
                      Masuk di sini
                    </button>
                  </p>
                </form>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
