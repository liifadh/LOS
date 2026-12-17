// src/components/users/UserManagementView.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { RoleId } from '../../types.ts';
import {
  Users,
  Clock,
  CheckCircle2,
  XCircle,
  UserCheck,
  UserX,
  Mail,
  Phone,
  RefreshCw,
  AlertCircle,
  ShieldCheck,
  Save,
  Power,
  RotateCcw,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  X,
  IdCard,
} from 'lucide-react';

interface RegisteredUserRow {
  id: string;
  nik: string;
  name: string;
  email: string | null;
  phone: string | null;
  roleId: RoleId | null;
  roleName: string | null;
  registrationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  isActive: boolean;
  jobTitle?: string | null;
  department?: string | null;
  createdAt: string;
}

interface UserManagementViewProps {
  currentUserId?: string;
  initialUserId?: string | null;
  onClearInitialUserId?: () => void;
  onPendingCountChange?: (count: number) => void;
}

const ASSIGNABLE_ROLES: Array<{ id: RoleId; label: string }> = [
  { id: 'MARKETING', label: 'Marketing' },
  { id: 'ADMIN_LEADS', label: 'Admin Leads' },
  { id: 'CUSTOMER_SERVICE', label: 'Customer Service' },
  { id: 'SUPERVISOR', label: 'Supervisor' },
  { id: 'MANAGEMENT', label: 'Manajemen' },
  { id: 'MASTER_ADMIN', label: 'Master Admin' },
];

const ROLE_BADGE: Record<string, { label: string; cls: string }> = {
  MASTER_ADMIN: {
    label: 'Master Admin',
    cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
  },
  MANAGEMENT: {
    label: 'Manajemen',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  SUPERVISOR: {
    label: 'Supervisor',
    cls: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30',
  },
  ADMIN_LEADS: {
    label: 'Admin Leads',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  },
  MARKETING: {
    label: 'Marketing',
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  CUSTOMER_SERVICE: {
    label: 'Customer Service',
    cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  },
};

export const UserManagementView: React.FC<UserManagementViewProps> = ({
  currentUserId,
  initialUserId,
  onClearInitialUserId,
  onPendingCountChange,
}) => {
  const [users, setUsers] = useState<RegisteredUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<Record<string, RoleId | ''>>({});
  const [editRoles, setEditRoles] = useState<Record<string, RoleId | ''>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [highlightedUserId, setHighlightedUserId] = useState<string | null>(() => initialUserId || null);

  // Admin password reset modal state
  const [passwordTarget, setPasswordTarget] = useState<RegisteredUserRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi<{ data: RegisteredUserRow[] }>('/api/admin/users');
      const list = res.data || [];
      setUsers(list);
      const nextEditRoles: Record<string, RoleId | ''> = {};
      for (const u of list) {
        if (u.registrationStatus !== 'PENDING') {
          nextEditRoles[u.id] = u.roleId || '';
        }
      }
      setEditRoles(nextEditRoles);
      const pendingCount = list.filter((u) => u.registrationStatus === 'PENDING').length;
      onPendingCountChange?.(pendingCount);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat data pengguna terdaftar.');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (initialUserId) {
      setHighlightedUserId(initialUserId);
      loadUsers();
      onClearInitialUserId?.();
    }
  }, [initialUserId, loadUsers, onClearInitialUserId]);

  useEffect(() => {
    if (!highlightedUserId || loading) return;
    const timer = window.setTimeout(() => {
      const targetEl = document.getElementById(`user-item-${highlightedUserId}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [highlightedUserId, loading, users.length]);

  const pendingUsers = users.filter((u) => u.registrationStatus === 'PENDING');
  const processedUsers = users.filter((u) => u.registrationStatus !== 'PENDING');

  const handleApprove = async (user: RegisteredUserRow) => {
    const roleId = selectedRoles[user.id];
    if (!roleId) {
      setFeedback({ type: 'error', message: `Pilih peran terlebih dahulu untuk ${user.name}.` });
      return;
    }

    setProcessingId(user.id);
    setFeedback(null);
    try {
      const res = await fetchApi<{ message: string }>(`/api/admin/users/${user.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ roleId }),
      });
      setFeedback({ type: 'success', message: res.message || `Akun ${user.name} berhasil dikonfirmasi.` });
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Gagal mengonfirmasi pendaftaran.' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (user: RegisteredUserRow) => {
    setProcessingId(user.id);
    setFeedback(null);
    try {
      const res = await fetchApi<{ message: string }>(`/api/admin/users/${user.id}/reject`, {
        method: 'POST',
      });
      setFeedback({ type: 'success', message: res.message || `Pendaftaran ${user.name} ditolak.` });
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Gagal menolak pendaftaran.' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleSaveRole = async (user: RegisteredUserRow) => {
    const nextRole = editRoles[user.id];
    if (!nextRole) {
      setFeedback({ type: 'error', message: `Pilih peran terlebih dahulu untuk ${user.name}.` });
      return;
    }

    setProcessingId(user.id);
    setFeedback(null);
    try {
      const res = await fetchApi<{ message: string }>(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ roleId: nextRole }),
      });
      setFeedback({ type: 'success', message: res.message || `Peran ${user.name} berhasil diperbarui.` });
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Gagal memperbarui peran pengguna.' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleToggleActive = async (user: RegisteredUserRow) => {
    setProcessingId(user.id);
    setFeedback(null);
    try {
      const res = await fetchApi<{ message: string }>(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      setFeedback({
        type: 'success',
        message:
          res.message ||
          (user.isActive ? `Akun ${user.name} dinonaktifkan.` : `Akun ${user.name} diaktifkan kembali.`),
      });
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Gagal mengubah status akun.' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleReapproveRejected = async (user: RegisteredUserRow) => {
    const chosenRole = editRoles[user.id];
    if (!chosenRole) {
      setFeedback({
        type: 'error',
        message: `Pilih peran terlebih dahulu sebelum mengonfirmasi ulang ${user.name}.`,
      });
      return;
    }

    setProcessingId(user.id);
    setFeedback(null);
    try {
      const res = await fetchApi<{ message: string }>(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          roleId: chosenRole,
          isActive: true,
          registrationStatus: 'APPROVED',
        }),
      });
      setFeedback({
        type: 'success',
        message: res.message || `Akun ${user.name} berhasil dikonfirmasi ulang.`,
      });
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Gagal mengonfirmasi ulang akun.' });
    } finally {
      setProcessingId(null);
    }
  };

  const openPasswordModal = (user: RegisteredUserRow) => {
    setPasswordTarget(user);
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordError(null);
  };

  const closePasswordModal = () => {
    if (savingPassword) return;
    setPasswordTarget(null);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError(null);
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    setPasswordError(null);

    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError('Kata sandi baru minimal 8 karakter (maksimal 128 karakter).');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetchApi<{ message: string }>(
        `/api/admin/users/${passwordTarget.id}/password`,
        {
          method: 'PUT',
          body: JSON.stringify({ newPassword }),
        }
      );
      setFeedback({
        type: 'success',
        message: res.message || `Kata sandi untuk ${passwordTarget.name} berhasil diperbarui.`,
      });
      setPasswordTarget(null);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPasswordError(err.message || 'Gagal memperbarui kata sandi anggota.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="p-2.5 rounded-xl bg-purple-100 dark:bg-purple-600/20 border border-purple-200 dark:border-purple-500/30 text-purple-700 dark:text-purple-300 shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                Manajemen Pengguna
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-900/40 dark:text-purple-300 dark:border-purple-700/50 whitespace-nowrap">
                <ShieldCheck className="w-3.5 h-3.5" />
                Khusus Master Admin
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Konfirmasi pendaftaran akun baru, ubah peran pengguna, dan kelola status aktif/nonaktif seluruh akun.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadUsers}
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold transition w-full sm:w-auto cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Segarkan</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-xl text-xs flex items-center gap-2.5 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-200 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Section 1: Pending Confirmation */}
      <div className="bg-white dark:bg-slate-900 border border-amber-300/70 dark:border-amber-500/30 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-4 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-500/20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Pendaftaran Menunggu Konfirmasi
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Pilih peran lalu klik Konfirmasi agar pengguna dapat masuk ke aplikasi.
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 shrink-0 tabular-nums whitespace-nowrap">
            {pendingUsers.length} Menunggu
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat data pendaftar...</div>
        ) : pendingUsers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Tidak ada pendaftaran baru yang menunggu konfirmasi.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {pendingUsers.map((pu) => {
              const isBusy = processingId === pu.id;
              const chosenRole = selectedRoles[pu.id] || '';
              const isHighlighted = highlightedUserId === pu.id;
              return (
                <div
                  key={pu.id}
                  id={`user-item-${pu.id}`}
                  className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition ${
                    isHighlighted
                      ? 'bg-blue-50/90 dark:bg-blue-950/40 ring-2 ring-inset ring-blue-500/70'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/25'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">{pu.name}</span>
                      {isHighlighted && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-600 text-white whitespace-nowrap">
                          Dari Notifikasi
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 whitespace-nowrap">
                        Menunggu Konfirmasi
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                        <IdCard className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                        NIK: {pu.nik}
                      </span>
                      {pu.email && (
                        <span className="flex items-center gap-1.5 break-all">
                          <Mail className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          {pu.email}
                        </span>
                      )}
                      {pu.phone && (
                        <span className="flex items-center gap-1.5 tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          {pu.phone}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Mendaftar: {new Date(pu.createdAt).toLocaleString('id-ID')}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0 w-full lg:w-auto">
                    <select
                      aria-label={`Pilih peran untuk ${pu.name}`}
                      value={chosenRole}
                      disabled={isBusy}
                      onChange={(e) =>
                        setSelectedRoles((prev) => ({
                          ...prev,
                          [pu.id]: e.target.value as RoleId | '',
                        }))
                      }
                      className="w-full sm:w-auto h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-hidden focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">-- Pilih Peran --</option>
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy || !chosenRole}
                        onClick={() => handleApprove(pu)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Memproses...' : 'Konfirmasi'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReject(pu)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 dark:text-rose-300 dark:border-rose-800/60 text-xs font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 2: All Processed Registered Users */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Daftar Pengguna Terdaftar</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Kelola peran dan status aktif seluruh akun yang telah dikonfirmasi maupun ditolak.
            </p>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">{processedUsers.length} Akun</span>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/60">
          {loading ? (
            <div className="py-8 text-center text-xs text-slate-500">Memuat daftar pengguna...</div>
          ) : processedUsers.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">Belum ada pengguna terdaftar lainnya.</div>
          ) : (
            processedUsers.map((usr) => {
              const badge = usr.roleId ? ROLE_BADGE[usr.roleId] : null;
              const isSelf = currentUserId === usr.id;
              const isBusy = processingId === usr.id;
              const draftRole = editRoles[usr.id] ?? (usr.roleId || '');
              const roleChanged = usr.registrationStatus === 'APPROVED' && draftRole !== (usr.roleId || '');
              const isHighlighted = highlightedUserId === usr.id;

              return (
                <div
                  key={usr.id}
                  id={`user-item-mobile-${usr.id}`}
                  className={`p-4 space-y-3 transition ${
                    isHighlighted ? 'bg-blue-50/90 dark:bg-blue-950/40 ring-2 ring-inset ring-blue-500/70' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">{usr.name}</span>
                        {isHighlighted && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-blue-600 text-white whitespace-nowrap">
                            Dari Notifikasi
                          </span>
                        )}
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 whitespace-nowrap">
                            Anda
                          </span>
                        )}
                      </div>
                      {(usr.department || usr.jobTitle) && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {usr.department || usr.jobTitle}
                        </div>
                      )}
                    </div>
                    <div className="shrink-0">
                      {usr.registrationStatus === 'REJECTED' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20">
                          <XCircle className="w-3 h-3" />
                          Ditolak
                        </span>
                      ) : usr.isActive ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20">
                          <CheckCircle2 className="w-3 h-3" />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                          Nonaktif
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                      <IdCard className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span>NIK: {usr.nik}</span>
                    </div>
                    {usr.email && (
                      <div className="flex items-center gap-1.5 break-all text-slate-500 dark:text-slate-400">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{usr.email}</span>
                      </div>
                    )}
                    {usr.phone && (
                      <div className="flex items-center gap-1.5 tabular-nums text-slate-500 dark:text-slate-400">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{usr.phone}</span>
                      </div>
                    )}
                  </div>

                  {isSelf ? (
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/60">
                      {badge ? (
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500 italic">Belum ditetapkan</span>
                      )}
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">Akun aktif Anda</span>
                    </div>
                  ) : (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Ubah peran untuk ${usr.name}`}
                          value={draftRole}
                          disabled={isBusy}
                          onChange={(e) =>
                            setEditRoles((prev) => ({
                              ...prev,
                              [usr.id]: e.target.value as RoleId | '',
                            }))
                          }
                          className="flex-1 h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-hidden focus:border-blue-500 cursor-pointer disabled:opacity-50"
                        >
                          {usr.registrationStatus === 'REJECTED' && (
                            <option value="">-- Pilih Peran --</option>
                          )}
                          {ASSIGNABLE_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        {roleChanged && (
                          <button
                            type="button"
                            disabled={isBusy || !draftRole}
                            onClick={() => handleSaveRole(usr)}
                            className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition disabled:opacity-40 cursor-pointer shrink-0"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>Simpan</span>
                          </button>
                        )}
                      </div>

                      {usr.registrationStatus === 'REJECTED' ? (
                        <button
                          type="button"
                          disabled={isBusy || !draftRole}
                          onClick={() => handleReapproveRejected(usr)}
                          className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Memproses...' : 'Konfirmasi Ulang'}</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openPasswordModal(usr)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700 text-xs font-semibold transition disabled:opacity-40 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Ubah Sandi</span>
                          </button>
                          {usr.isActive ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleActive(usr)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-300 dark:border-rose-800/60 text-xs font-semibold transition disabled:opacity-40 cursor-pointer"
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Memproses...' : 'Nonaktifkan'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleActive(usr)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 dark:text-emerald-300 dark:border-emerald-800/60 text-xs font-semibold transition disabled:opacity-40 cursor-pointer"
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Memproses...' : 'Aktifkan'}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-3">Nama</th>
                <th className="py-3 px-3">NIK</th>
                <th className="hidden lg:table-cell py-3 px-3">Telepon</th>
                <th className="py-3 px-3">Peran</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-right sticky right-0 bg-slate-50 dark:bg-slate-950 z-10">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Memuat daftar pengguna...
                  </td>
                </tr>
              ) : processedUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Belum ada pengguna terdaftar lainnya.
                  </td>
                </tr>
              ) : (
                processedUsers.map((usr) => {
                  const badge = usr.roleId ? ROLE_BADGE[usr.roleId] : null;
                  const isSelf = currentUserId === usr.id;
                  const isBusy = processingId === usr.id;
                  const draftRole = editRoles[usr.id] ?? (usr.roleId || '');
                  const roleChanged = usr.registrationStatus === 'APPROVED' && draftRole !== (usr.roleId || '');

                  const isHighlighted = highlightedUserId === usr.id;

                  return (
                    <tr
                      key={usr.id}
                      id={`user-item-${usr.id}`}
                      className={`group transition ${
                        isHighlighted
                          ? 'bg-blue-50/90 dark:bg-blue-950/40 ring-2 ring-inset ring-blue-500/70'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <td className="py-3 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{usr.name}</span>
                          {isHighlighted && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-blue-600 text-white whitespace-nowrap">
                              Dari Notifikasi
                            </span>
                          )}
                          {isSelf && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 whitespace-nowrap">
                              Anda
                            </span>
                          )}
                        </div>
                        {(usr.department || usr.jobTitle) && (
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            {usr.department || usr.jobTitle}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">{usr.nik}</div>
                        {usr.email && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[180px]">
                            {usr.email}
                          </div>
                        )}
                      </td>
                      <td className="hidden lg:table-cell py-3 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {usr.phone || '-'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {isSelf ? (
                          badge ? (
                            <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${badge.cls} whitespace-nowrap`}>
                              {badge.label}
                            </span>
                          ) : (
                            <span className="text-slate-500 italic">Belum ditetapkan</span>
                          )
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <select
                              aria-label={`Ubah peran untuk ${usr.name}`}
                              value={draftRole}
                              disabled={isBusy}
                              onChange={(e) =>
                                setEditRoles((prev) => ({
                                  ...prev,
                                  [usr.id]: e.target.value as RoleId | '',
                                }))
                              }
                              className="h-8 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-[11px] text-slate-800 dark:text-slate-200 focus:outline-hidden focus:border-blue-500 cursor-pointer disabled:opacity-50"
                            >
                              {usr.registrationStatus === 'REJECTED' && (
                                <option value="">-- Pilih Peran --</option>
                              )}
                              {ASSIGNABLE_ROLES.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.label}
                                </option>
                              ))}
                            </select>

                            {roleChanged && (
                              <button
                                type="button"
                                disabled={isBusy || !draftRole}
                                onClick={() => handleSaveRole(usr)}
                                title="Simpan perubahan peran"
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition disabled:opacity-40 cursor-pointer whitespace-nowrap"
                              >
                                <Save className="w-3 h-3" />
                                <span>Simpan</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {usr.registrationStatus === 'REJECTED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20">
                            <XCircle className="w-3 h-3" />
                            Ditolak
                          </span>
                        ) : usr.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                            Nonaktif
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap sticky right-0 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/95 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">
                        {isSelf ? (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                            Akun aktif Anda
                          </span>
                        ) : usr.registrationStatus === 'REJECTED' ? (
                          <button
                            type="button"
                            disabled={isBusy || !draftRole}
                            onClick={() => handleReapproveRejected(usr)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{isBusy ? 'Memproses...' : 'Konfirmasi Ulang'}</span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openPasswordModal(usr)}
                              title={`Ubah kata sandi untuk ${usr.name}`}
                              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700 text-[11px] font-semibold transition disabled:opacity-40 cursor-pointer whitespace-nowrap"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Ubah Sandi</span>
                            </button>

                            {usr.isActive ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleActive(usr)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-300 dark:border-rose-800/60 text-[11px] font-semibold transition disabled:opacity-40 cursor-pointer whitespace-nowrap"
                              >
                                <Power className="w-3 h-3" />
                                <span>{isBusy ? 'Memproses...' : 'Nonaktifkan'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleActive(usr)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 dark:text-emerald-300 dark:border-emerald-800/60 text-[11px] font-semibold transition disabled:opacity-40 cursor-pointer whitespace-nowrap"
                              >
                                <Power className="w-3 h-3" />
                                <span>{isBusy ? 'Memproses...' : 'Aktifkan'}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Reset / Set Password for Member */}
      {passwordTarget && (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-password-title"
        >
          <div className="w-full max-w-md my-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem)]">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-purple-100 dark:bg-purple-600/20 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-500/30 shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 id="modal-reset-password-title" className="text-sm font-bold text-slate-900 dark:text-white">
                    Ubah Kata Sandi Anggota
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tetapkan kata sandi baru untuk akun anggota ini
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closePasswordModal}
                disabled={savingPassword}
                aria-label="Tutup modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleResetPasswordSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">{passwordTarget.name}</div>
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                  NIK: {passwordTarget.nik}
                  {passwordTarget.email ? ` · ${passwordTarget.email}` : ''}
                </div>
              </div>

              {passwordError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span>{passwordError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-member-new-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Kata Sandi Baru
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-member-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-member-confirm-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Konfirmasi Kata Sandi Baru
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-member-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi baru"
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi kata sandi' : 'Lihat konfirmasi kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closePasswordModal}
                  disabled={savingPassword}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingPassword ? 'Menyimpan...' : 'Simpan Kata Sandi'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
