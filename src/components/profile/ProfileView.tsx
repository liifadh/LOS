// src/components/profile/ProfileView.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { AuthProfile, UserProfileData } from '../../types.ts';
import { formatRoleLabel } from '../../lib/labels.ts';
import {
  Camera,
  Trash2,
  MapPin,
  Briefcase,
  Building2,
  Globe,
  Calendar,
  Phone,
  Mail,
  ShieldCheck,
  User,
  Lock,
  CheckCircle2,
  AlertCircle,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  Save,
  RotateCcw,
  IdCard,
} from 'lucide-react';

export type ProfileSubTab = 'overview' | 'edit' | 'security';

interface ProfileViewProps {
  profile: AuthProfile;
  initialSubTab?: ProfileSubTab | null;
  onClearInitialSubTab?: () => void;
  onProfileUpdated: (updated: { name: string; avatarUrl: string | null }) => void;
}

const GENDER_LABELS: Record<string, string> = {
  MALE: 'Laki-laki',
  FEMALE: 'Perempuan',
  OTHER: 'Lainnya',
  PREFER_NOT_TO_SAY: 'Memilih tidak menyebutkan',
};

function formatDateIndonesian(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate.length === 10 ? `${isoOrDate}T00:00:00` : isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatJoinMonth(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function buildSafeSocialHref(platform: 'instagram' | 'linkedin' | 'twitter' | 'whatsapp', value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /^(javascript|data|vbscript):/i.test(trimmed)) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  }

  const handle = trimmed.replace(/^@+/, '');
  switch (platform) {
    case 'instagram':
      return `https://instagram.com/${encodeURIComponent(handle)}`;
    case 'twitter':
      return `https://x.com/${encodeURIComponent(handle)}`;
    case 'linkedin':
      return `https://linkedin.com/in/${encodeURIComponent(handle)}`;
    case 'whatsapp': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length < 8) return null;
      const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
      return `https://wa.me/${normalized}`;
    }
  }
}

function buildSafeWebsiteHref(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resizes and compresses a user-selected image file in-browser via Canvas.
 * Avatar: center-cropped square up to 400x400 JPEG.
 * Cover: center-cropped 3:1 banner up to 1200x400 JPEG.
 */
function compressImageFile(
  file: File,
  targetWidth: number,
  targetHeight: number,
  quality = 0.85
): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Format gambar harus JPG, PNG, atau WebP.'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Ukuran file maksimal 10 MB sebelum dikompresi.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser tidak mendukung pemrosesan gambar.'));
          return;
        }

        // Cover-fit center crop
        const srcRatio = img.width / img.height;
        const dstRatio = targetWidth / targetHeight;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;

        if (srcRatio > dstRatio) {
          sw = img.height * dstRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / dstRatio;
          sy = (img.height - sh) / 2;
        }

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  initialSubTab,
  onClearInitialSubTab,
  onProfileUpdated,
}) => {
  const [data, setData] = useState<UserProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ProfileSubTab>(() => initialSubTab || 'overview');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Media upload states
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  // Edit profile form state
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formBio, setFormBio] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formWebsite, setFormWebsite] = useState('');
  const [formDateOfBirth, setFormDateOfBirth] = useState('');
  const [formGender, setFormGender] = useState('');
  const [formInstagram, setFormInstagram] = useState('');
  const [formLinkedin, setFormLinkedin] = useState('');
  const [formTwitter, setFormTwitter] = useState('');
  const [formWhatsapp, setFormWhatsapp] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Security form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const hydrateForm = useCallback((p: UserProfileData) => {
    setFormName(p.name || '');
    setFormUsername(p.username || '');
    setFormBio(p.bio || '');
    setFormPhone(p.phone || '');
    setFormJobTitle(p.jobTitle || '');
    setFormDepartment(p.department || '');
    setFormLocation(p.location || '');
    setFormWebsite(p.website || '');
    setFormDateOfBirth(p.dateOfBirth || '');
    setFormGender(p.gender || '');
    setFormInstagram(p.socialLinks?.instagram || '');
    setFormLinkedin(p.socialLinks?.linkedin || '');
    setFormTwitter(p.socialLinks?.twitter || '');
    setFormWhatsapp(p.socialLinks?.whatsapp || '');
  }, []);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchApi<{ data: UserProfileData }>('/api/profile');
      if (res?.data) {
        setData(res.data);
        hydrateForm(res.data);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memuat data profil.' });
    } finally {
      setLoading(false);
    }
  }, [hydrateForm]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (!initialSubTab) return;
    setActiveTab(initialSubTab);
    onClearInitialSubTab?.();
    if (initialSubTab === 'security') {
      const timer = window.setTimeout(() => {
        document.getElementById('profile-security-section')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [initialSubTab, onClearInitialSubTab]);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFeedback(null);
    setUploadingAvatar(true);
    try {
      const compressed = await compressImageFile(file, 400, 400, 0.86);
      const res = await fetchApi<{ data: UserProfileData; message?: string }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: compressed }),
      });
      if (res?.data) {
        setData(res.data);
        onProfileUpdated({ name: res.data.name, avatarUrl: res.data.avatarUrl });
        setFeedback({ type: 'success', text: 'Foto profil berhasil diperbarui.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal mengunggah foto profil.' });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setFeedback(null);
    setUploadingAvatar(true);
    try {
      const res = await fetchApi<{ data: UserProfileData }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: null }),
      });
      if (res?.data) {
        setData(res.data);
        onProfileUpdated({ name: res.data.name, avatarUrl: null });
        setFeedback({ type: 'success', text: 'Foto profil telah dihapus.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal menghapus foto profil.' });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFeedback(null);
    setUploadingCover(true);
    try {
      const compressed = await compressImageFile(file, 1200, 400, 0.84);
      const res = await fetchApi<{ data: UserProfileData }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ coverUrl: compressed }),
      });
      if (res?.data) {
        setData(res.data);
        setFeedback({ type: 'success', text: 'Foto sampul berhasil diperbarui.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal mengunggah foto sampul.' });
    } finally {
      setUploadingCover(false);
    }
  };

  const handleRemoveCover = async () => {
    setFeedback(null);
    setUploadingCover(true);
    try {
      const res = await fetchApi<{ data: UserProfileData }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ coverUrl: null }),
      });
      if (res?.data) {
        setData(res.data);
        setFeedback({ type: 'success', text: 'Foto sampul telah dihapus.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal menghapus foto sampul.' });
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingProfile(true);

    try {
      const payload = {
        name: formName.trim(),
        username: formUsername.trim() || null,
        bio: formBio.trim() || null,
        phone: formPhone.trim() || null,
        jobTitle: formJobTitle.trim() || null,
        department: formDepartment.trim() || null,
        location: formLocation.trim() || null,
        website: formWebsite.trim() || null,
        dateOfBirth: formDateOfBirth || null,
        gender: formGender || null,
        socialLinks: {
          instagram: formInstagram.trim() || undefined,
          linkedin: formLinkedin.trim() || undefined,
          twitter: formTwitter.trim() || undefined,
          whatsapp: formWhatsapp.trim() || undefined,
        },
      };

      const res = await fetchApi<{ data: UserProfileData; message?: string }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      if (res?.data) {
        setData(res.data);
        hydrateForm(res.data);
        onProfileUpdated({ name: res.data.name, avatarUrl: res.data.avatarUrl });
        setFeedback({ type: 'success', text: res.message || 'Data profil berhasil disimpan.' });
        setActiveTab('overview');
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal menyimpan perubahan profil.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (newPassword.length < 8) {
      setFeedback({ type: 'error', text: 'Kata sandi baru minimal harus 8 karakter.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'Konfirmasi kata sandi baru tidak cocok.' });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetchApi<{ message?: string }>('/api/profile/password', {
        method: 'PUT',
        body: JSON.stringify({
          currentPassword: data?.hasPassword ? currentPassword : '',
          newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'success', text: res.message || 'Kata sandi berhasil diperbarui.' });
      loadProfile();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memperbarui kata sandi.' });
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 animate-pulse">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="h-52 bg-slate-100 dark:bg-slate-800/80" />
          <div className="p-6 pt-16 space-y-3">
            <div className="h-6 w-48 bg-slate-100 dark:bg-slate-800 rounded" />
            <div className="h-4 w-72 bg-slate-100 dark:bg-slate-800/70 rounded" />
            <div className="h-4 w-96 bg-slate-100/70 dark:bg-slate-800/50 rounded" />
          </div>
        </div>
      </div>
    );
  }

  const current = data;
  const displayName = current?.name || profile.name;
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || 'HU';

  // Compute real profile completion checklist
  const completionChecks = [
    { label: 'Foto Profil', done: Boolean(current?.avatarUrl) },
    { label: 'Foto Sampul', done: Boolean(current?.coverUrl) },
    { label: 'Username', done: Boolean(current?.username) },
    { label: 'Bio', done: Boolean(current?.bio) },
    { label: 'Nomor Telepon', done: Boolean(current?.phone) },
    { label: 'Jabatan / Divisi', done: Boolean(current?.jobTitle || current?.department) },
    { label: 'Lokasi', done: Boolean(current?.location) },
    { label: 'Tanggal Lahir', done: Boolean(current?.dateOfBirth) },
  ];
  const completedCount = completionChecks.filter((c) => c.done).length;
  const completionPct = Math.round((completedCount / completionChecks.length) * 100);
  const missingFields = completionChecks.filter((c) => !c.done).map((c) => c.label);

  const safeWebsite = buildSafeWebsiteHref(current?.website);
  const socialEntries = [
    {
      key: 'instagram' as const,
      label: 'Instagram',
      value: current?.socialLinks?.instagram,
    },
    {
      key: 'linkedin' as const,
      label: 'LinkedIn',
      value: current?.socialLinks?.linkedin,
    },
    {
      key: 'twitter' as const,
      label: 'X / Twitter',
      value: current?.socialLinks?.twitter,
    },
    {
      key: 'whatsapp' as const,
      label: 'WhatsApp',
      value: current?.socialLinks?.whatsapp,
    },
  ].filter((item) => Boolean(item.value));

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Hidden file inputs */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleAvatarFileChange}
        className="hidden"
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleCoverFileChange}
        className="hidden"
      />

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Hero Profile Header Card (Social-Media Standard) */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Cover Banner */}
        <div className="relative h-48 sm:h-60 w-full bg-slate-50 dark:bg-slate-950 overflow-hidden">
          {current?.coverUrl ? (
            <img
              src={current.coverUrl}
              alt={`Foto sampul ${displayName}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-slate-200 via-blue-100 to-slate-100 dark:from-slate-900 dark:via-blue-950/70 dark:to-slate-950 relative">
              <div
                className="absolute inset-0 opacity-30 dark:opacity-20"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 20% 35%, rgba(59,130,246,0.45), transparent 55%), radial-gradient(circle at 80% 70%, rgba(14,165,233,0.3), transparent 50%)',
                }}
              />
            </div>
          )}

          {/* Subtle bottom contrast scrim */}
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/25 via-black/5 dark:from-slate-900/90 dark:via-slate-900/30 to-transparent pointer-events-none" />

          {/* Cover Actions */}
          <div className="absolute top-3 right-3 sm:top-4 sm:right-4 flex items-center gap-2">
            <button
              type="button"
              disabled={uploadingCover}
              onClick={() => coverInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-slate-950/80 hover:bg-slate-900 text-white text-[11px] sm:text-xs font-medium border border-slate-700/80 backdrop-blur-sm transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
              <span>{uploadingCover ? 'Mengunggah...' : 'Ganti Foto Sampul'}</span>
            </button>
            {current?.coverUrl && (
              <button
                type="button"
                disabled={uploadingCover}
                onClick={handleRemoveCover}
                title="Hapus Foto Sampul"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-2 rounded-lg bg-slate-950/80 hover:bg-rose-950/90 text-slate-200 hover:text-rose-300 text-xs font-medium border border-slate-700/80 backdrop-blur-sm transition cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Profile Avatar + Identity Info */}
        <div className="px-4 sm:px-6 pb-5 sm:pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-16 relative z-10">
            {/* Avatar container */}
            <div className="flex items-end gap-3 sm:gap-4 flex-wrap">
              <div className="relative shrink-0">
                <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-full ring-4 ring-white dark:ring-slate-900 bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center shadow-xl">
                  {current?.avatarUrl ? (
                    <img
                      src={current.avatarUrl}
                      alt={`Foto profil ${displayName}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-2xl sm:text-3xl font-bold text-blue-700 dark:text-blue-300 select-none">
                      {initials}
                    </span>
                  )}
                </div>

                {/* Upload avatar button */}
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  title="Ganti Foto Profil"
                  aria-label="Ganti Foto Profil"
                  className="absolute bottom-0.5 right-0.5 sm:bottom-1 sm:right-1 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-blue-600 hover:bg-blue-500 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-lg transition cursor-pointer disabled:opacity-60"
                >
                  <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
              </div>

              {current?.avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={handleRemoveAvatar}
                  className="mb-1 text-xs text-slate-500 dark:text-slate-400 hover:text-rose-400 transition cursor-pointer"
                >
                  Hapus foto
                </button>
              )}
            </div>

            {/* Primary CTA */}
            <div className="flex items-center gap-2 sm:pb-1 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'edit' ? 'overview' : 'edit')}
                className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{activeTab === 'edit' ? 'Lihat Ringkasan Profil' : 'Edit Profil'}</span>
              </button>
            </div>
          </div>

          {/* Name, Handle, Unboxed Metadata */}
          <div className="mt-4 space-y-3">
            <div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">{displayName}</h2>
                {current?.username && (
                  <span className="text-sm text-slate-500 dark:text-slate-400 font-medium">@{current.username}</span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="text-blue-600 dark:text-blue-400 font-semibold">{formatRoleLabel(current?.roleId || profile.roleId) || current?.roleName || profile.roleName}</span>
                {current?.jobTitle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-800 dark:text-slate-200">{current.jobTitle}</span>
                  </>
                )}
                {current?.department && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{current.department}</span>
                  </>
                )}
                {current?.location && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-500" />
                      {current.location}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Bergabung {formatJoinMonth(current?.createdAt)}</span>
              </div>
            </div>

            {/* Bio */}
            {current?.bio ? (
              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed max-w-3xl whitespace-pre-line">
                {current.bio}
              </p>
            ) : (
              <p className="text-xs text-slate-500 italic">
                Belum ada bio singkat. Tambahkan deskripsi diri agar rekan tim lebih mudah mengenal Anda.
              </p>
            )}

            {/* Website & Social Quick Links */}
            {(safeWebsite || socialEntries.length > 0) && (
              <div className="pt-1 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                {safeWebsite && (
                  <a
                    href={safeWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:text-blue-300 transition"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span className="truncate max-w-[220px]">
                      {safeWebsite.replace(/^https?:\/\//i, '')}
                    </span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                )}
                {socialEntries.map((item) => {
                  const href = buildSafeSocialHref(item.key, item.value!);
                  if (!href) return null;
                  return (
                    <a
                      key={item.key}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition"
                    >
                      <span className="text-slate-500">{item.label}:</span>
                      <span className="font-medium">{item.value}</span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>

          {/* Profile Completion Bar */}
          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex-1 max-w-md space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Kelengkapan Profil</span>
                <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                  {completionPct}% ({completedCount}/{completionChecks.length})
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
              {missingFields.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Belum diisi: {missingFields.slice(0, 4).join(', ')}
                  {missingFields.length > 4 ? ` +${missingFields.length - 4} lainnya` : ''}
                </p>
              )}
            </div>

            {/* Segmented Profile Tabs */}
            <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto items-center gap-1 p-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium text-center transition cursor-pointer truncate ${
                  activeTab === 'overview'
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Tentang Saya
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('edit')}
                className={`px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium text-center transition cursor-pointer truncate ${
                  activeTab === 'edit'
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Edit Profil
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('security')}
                className={`px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium text-center transition cursor-pointer truncate ${
                  activeTab === 'security'
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Keamanan Akun
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* TAB 1: OVERVIEW (TENTANG SAYA) */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
          {/* Informasi Pribadi */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Informasi Pribadi</h3>
              <button
                type="button"
                onClick={() => setActiveTab('edit')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:text-blue-300 font-medium cursor-pointer"
              >
                Ubah
              </button>
            </div>

            <dl className="divide-y divide-slate-200 dark:divide-slate-800/70 text-sm">
              <div className="py-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <User className="w-3.5 h-3.5 text-slate-500" />
                  Nama Lengkap
                </dt>
                <dd className="text-xs font-medium text-slate-900 dark:text-white sm:text-right break-words">{displayName}</dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Username</dt>
                <dd className="text-xs font-medium text-slate-800 dark:text-slate-200 sm:text-right break-words">
                  {current?.username ? `@${current.username}` : 'Belum diatur'}
                </dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  Tanggal Lahir
                </dt>
                <dd className="text-xs font-medium text-slate-800 dark:text-slate-200 sm:text-right tabular-nums">
                  {formatDateIndonesian(current?.dateOfBirth)}
                </dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Jenis Kelamin</dt>
                <dd className="text-xs font-medium text-slate-800 dark:text-slate-200 sm:text-right">
                  {current?.gender ? GENDER_LABELS[current.gender] || current.gender : 'Belum diatur'}
                </dd>
              </div>
              <div className="py-3 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <MapPin className="w-3.5 h-3.5 text-slate-500" />
                  Lokasi / Kota
                </dt>
                <dd className="text-xs font-medium text-slate-800 dark:text-slate-200 sm:text-right break-words">
                  {current?.location || 'Belum diatur'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Pekerjaan, Kontak & Peran */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Pekerjaan, Kontak &amp; Akun</h3>
            </div>

            <dl className="divide-y divide-slate-200 dark:divide-slate-800/70 text-sm">
              <div className="py-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <IdCard className="w-3.5 h-3.5 text-slate-500" />
                  Nomor Induk Karyawan (NIK)
                </dt>
                <dd className="text-xs font-mono font-semibold text-slate-900 dark:text-white sm:text-right">{current?.nik || profile.nik}</dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <Mail className="w-3.5 h-3.5 text-slate-500" />
                  Email (Opsional)
                </dt>
                <dd className="text-xs font-medium text-slate-900 dark:text-white sm:text-right break-all">{current?.email || profile.email || 'Tidak dicantumkan'}</dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <Phone className="w-3.5 h-3.5 text-slate-500" />
                  Telepon / WhatsApp
                </dt>
                <dd className="text-xs font-medium text-slate-800 dark:text-slate-200 sm:text-right tabular-nums">
                  {current?.phone || 'Belum diatur'}
                </dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <Briefcase className="w-3.5 h-3.5 text-slate-500" />
                  Jabatan
                </dt>
                <dd className="text-xs font-medium text-slate-800 dark:text-slate-200 sm:text-right break-words">
                  {current?.jobTitle || 'Belum diatur'}
                </dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  Divisi / Departemen
                </dt>
                <dd className="text-xs font-medium text-slate-800 dark:text-slate-200 sm:text-right break-words">
                  {current?.department || 'Belum diatur'}
                </dd>
              </div>
              <div className="py-3 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                  Peran &amp; Hak Akses
                </dt>
                <dd className="text-xs font-medium text-blue-700 dark:text-blue-300 sm:text-right break-words">
                  {formatRoleLabel(current?.roleId || profile.roleId) || current?.roleName || profile.roleName} ({current?.permissionsCount ?? profile.permissions.length} izin)
                </dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      {/* TAB 2: EDIT PROFIL */}
      {activeTab === 'edit' && (
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Edit Kelengkapan Profil</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Perbarui informasi diri, pekerjaan, dan tautan sosial media Anda.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => current && hydrateForm(current)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {savingProfile ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </div>

          {/* Identitas & Bio */}
          <div className="space-y-4">
            <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Identitas Utama</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Nama lengkap Anda"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Username</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm">@</span>
                  <input
                    type="text"
                    maxLength={30}
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value.replace(/\s+/g, '').toLowerCase())}
                    placeholder="nama.pengguna"
                    className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <p className="text-[11px] text-slate-500">Huruf kecil, angka, titik, atau garis bawah (3–30 karakter).</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Bio / Tentang Saya</label>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">{formBio.length}/300</span>
              </div>
              <textarea
                rows={3}
                maxLength={300}
                value={formBio}
                onChange={(e) => setFormBio(e.target.value)}
                placeholder="Ceritakan singkat tentang peran, pengalaman, atau hal yang Anda kerjakan..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none"
              />
            </div>
          </div>

          {/* Data Pribadi & Pekerjaan */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 space-y-4">
            <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Detail Pribadi &amp; Pekerjaan</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Nomor Telepon / WhatsApp</label>
                <input
                  type="tel"
                  maxLength={30}
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Lokasi / Kota</label>
                <input
                  type="text"
                  maxLength={100}
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  placeholder="Contoh: Jakarta Selatan, Indonesia"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Jabatan / Posisi</label>
                <input
                  type="text"
                  maxLength={80}
                  value={formJobTitle}
                  onChange={(e) => setFormJobTitle(e.target.value)}
                  placeholder="Contoh: Senior Marketing Executive"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Divisi / Departemen</label>
                <input
                  type="text"
                  maxLength={80}
                  value={formDepartment}
                  onChange={(e) => setFormDepartment(e.target.value)}
                  placeholder="Contoh: Commercial & Transport"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Tanggal Lahir</label>
                <input
                  type="date"
                  value={formDateOfBirth}
                  onChange={(e) => setFormDateOfBirth(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Jenis Kelamin</label>
                <select
                  value={formGender}
                  onChange={(e) => setFormGender(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="">Pilih jenis kelamin</option>
                  <option value="MALE">Laki-laki</option>
                  <option value="FEMALE">Perempuan</option>
                  <option value="OTHER">Lainnya</option>
                  <option value="PREFER_NOT_TO_SAY">Memilih tidak menyebutkan</option>
                </select>
              </div>
            </div>
          </div>

          {/* Website & Media Sosial */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 space-y-4">
            <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Website &amp; Sosial Media</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Website / Portofolio</label>
                <input
                  type="text"
                  maxLength={200}
                  value={formWebsite}
                  onChange={(e) => setFormWebsite(e.target.value)}
                  placeholder="https://contohwebsite.com"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Instagram</label>
                <input
                  type="text"
                  maxLength={120}
                  value={formInstagram}
                  onChange={(e) => setFormInstagram(e.target.value)}
                  placeholder="@username atau URL profil"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">LinkedIn</label>
                <input
                  type="text"
                  maxLength={120}
                  value={formLinkedin}
                  onChange={(e) => setFormLinkedin(e.target.value)}
                  placeholder="username atau URL LinkedIn"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">X / Twitter</label>
                <input
                  type="text"
                  maxLength={120}
                  value={formTwitter}
                  onChange={(e) => setFormTwitter(e.target.value)}
                  placeholder="@username"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">WhatsApp Publik</label>
                <input
                  type="text"
                  maxLength={30}
                  value={formWhatsapp}
                  onChange={(e) => setFormWhatsapp(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {savingProfile ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: KEAMANAN AKUN */}
      {activeTab === 'security' && (
        <div id="profile-security-section" className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
          {/* Status Metode Login */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Status Autentikasi</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Metode masuk yang aktif pada akun Anda saat ini.
              </p>
            </div>

            <dl className="divide-y divide-slate-200 dark:divide-slate-800/70 text-xs">
              <div className="py-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-slate-500 dark:text-slate-400 shrink-0">NIK Terdaftar</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white sm:text-right">{current?.nik || profile.nik}</dd>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-slate-500 dark:text-slate-400 shrink-0">Login NIK &amp; Kata Sandi</dt>
                <dd className={current?.hasPassword ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400 font-medium'}>
                  {current?.hasPassword ? 'Aktif' : 'Belum diatur'}
                </dd>
              </div>
              <div className="py-3 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                <dt className="text-slate-500 dark:text-slate-400 shrink-0">Terakhir Diperbarui</dt>
                <dd className="text-slate-700 dark:text-slate-300 tabular-nums">{formatDateIndonesian(current?.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          {/* Ubah / Buat Kata Sandi */}
          <form
            onSubmit={handleSavePassword}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4"
          >
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                {current?.hasPassword ? 'Ubah Kata Sandi' : 'Buat Kata Sandi Akun'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {current?.hasPassword
                  ? 'Masukkan kata sandi saat ini untuk menggantinya dengan yang baru.'
                  : 'Tambahkan kata sandi untuk login menggunakan NIK Anda.'}
              </p>
            </div>

            {current?.hasPassword && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Kata Sandi Saat Ini</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Masukkan kata sandi saat ini"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Kata Sandi Baru</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Konfirmasi Kata Sandi Baru</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi kata sandi baru"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={savingPassword}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
            >
              {savingPassword
                ? 'Menyimpan...'
                : current?.hasPassword
                ? 'Perbarui Kata Sandi'
                : 'Simpan Kata Sandi'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
