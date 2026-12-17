// src/components/master/ActiveUsersTableView.tsx
import React, { useState, useMemo } from 'react';
import { MasterUser, AuthProfile } from '../../types.ts';
import {
  Search,
  CheckCircle2,
  IdCard,
  Mail,
  Phone,
  AlertCircle,
  Briefcase,
  Headphones,
} from 'lucide-react';

interface ActiveUsersTableViewProps {
  usersList: MasterUser[];
  loading: boolean;
  error: string | null;
  profile: AuthProfile;
}

const ROLE_CONFIG: Record<
  string,
  { label: string; cls: string }
> = {
  MASTER_ADMIN: {
    label: 'Master Admin',
    cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/10 dark:text-purple-400 dark:border-purple-500/30',
  },
  MANAGEMENT: {
    label: 'Manajemen',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/30',
  },
  SUPERVISOR: {
    label: 'Supervisor',
    cls: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/10 dark:text-teal-400 dark:border-teal-500/30',
  },
  ADMIN_LEADS: {
    label: 'Admin Leads',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/30',
  },
  MARKETING: {
    label: 'Marketing',
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/30',
  },
  CUSTOMER_SERVICE: {
    label: 'Customer Service',
    cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-400 dark:border-indigo-500/30',
  },
};

export const ActiveUsersTableView: React.FC<ActiveUsersTableViewProps> = ({
  usersList,
  loading,
  error,
  profile,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  const filteredUsers = useMemo(() => {
    return usersList.filter((u) => {
      const q = search.toLowerCase();
      const matchesSearch =
        u.name.toLowerCase().includes(q) ||
        u.nik.toLowerCase().includes(q) ||
        (u.email && u.email.toLowerCase().includes(q)) ||
        (u.department && u.department.toLowerCase().includes(q)) ||
        (u.jobTitle && u.jobTitle.toLowerCase().includes(q)) ||
        (u.phone && u.phone.includes(search));
      const matchesRole = roleFilter === 'ALL' || u.roleId === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [usersList, search, roleFilter]);

  // Derive unique roles available in the current user's scope
  const availableRoles = useMemo(() => {
    const rolesSet = new Set<string>();
    usersList.forEach((u) => rolesSet.add(u.roleId));
    return Array.from(rolesSet);
  }, [usersList]);

  return (
    <div className="space-y-4">
      {/* Scope Banner based on role */}
      {profile.roleId === 'MARKETING' && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
          <Briefcase className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-amber-900 dark:text-amber-100">
              Cakupan Pengguna Marketing Terkunci
            </div>
            <div className="mt-0.5 text-amber-700 dark:text-amber-300/90 leading-relaxed">
              Sesuai kebijakan akses peran, Anda hanya dapat melihat daftar rekan personil aktif di divisi Sales &amp; Marketing untuk keperluan kolaborasi prospek.
            </div>
          </div>
        </div>
      )}

      {profile.roleId === 'CUSTOMER_SERVICE' && (
        <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 flex items-start gap-3 text-xs text-indigo-800 dark:text-indigo-200">
          <Headphones className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-indigo-900 dark:text-indigo-100">
              Cakupan Pengguna Customer Service Terkunci
            </div>
            <div className="mt-0.5 text-indigo-700 dark:text-indigo-300/90 leading-relaxed">
              Sesuai kebijakan akses peran, Anda hanya dapat melihat personil aktif Customer Service untuk keperluan eskalasi dan penugasan tiket operasional.
            </div>
          </div>
        </div>
      )}

      {/* Control Bar: Search and Role Filter */}
      <div className="bg-white dark:bg-slate-900/90 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3 items-center">
          <div className={availableRoles.length > 1 ? 'xl:col-span-6 relative' : 'xl:col-span-9 relative'}>
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama pengguna, NIK, atau telepon..."
              className="w-full h-10 sm:h-9 pl-9 pr-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>

          {availableRoles.length > 1 && (
            <div className="xl:col-span-3">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 transition cursor-pointer"
              >
                <option value="ALL">Semua Peran ({availableRoles.length})</option>
                {availableRoles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_CONFIG[role]?.label || role}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2 xl:col-span-3 flex xl:justify-end text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            <span>
              Pengguna Aktif: <span className="font-semibold text-slate-900 dark:text-white tabular-nums">{filteredUsers.length}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Users Table / Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
          {loading ? (
            <div className="py-8 text-center text-slate-500">Memuat data master pengguna aktif...</div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-8 text-center text-slate-500 px-4">
              {search || roleFilter !== 'ALL'
                ? 'Tidak ada pengguna yang cocok dengan filter pencarian.'
                : 'Tidak ada data pengguna aktif tersedia.'}
            </div>
          ) : (
            filteredUsers.map((usr) => {
              const roleCfg = ROLE_CONFIG[usr.roleId] || {
                label: usr.roleId,
                cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
              };
              const initial = usr.name ? usr.name.charAt(0).toUpperCase() : 'U';

              return (
                <div key={usr.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700/80 flex items-center justify-center text-xs font-bold text-slate-800 dark:text-slate-200 shrink-0">
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">{usr.name}</div>
                        {(usr.department || usr.jobTitle) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {usr.department || usr.jobTitle}
                          </div>
                        )}
                      </div>
                    </div>
                    {usr.isActive ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20 shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Aktif</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300 dark:border-slate-700 shrink-0">
                        Nonaktif
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    <div className="flex items-center gap-1.5">
                      <IdCard className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{usr.nik}</span>
                    </div>
                    {usr.email && (
                      <div className="flex items-center gap-1.5 break-all text-slate-500 dark:text-slate-400">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{usr.email}</span>
                      </div>
                    )}
                    {usr.phone && (
                      <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{usr.phone}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${roleCfg.cls}`}>
                      {roleCfg.label}
                    </span>
                  </div>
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
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Nama Pengguna</th>
                <th className="py-3 px-4">NIK</th>
                <th className="py-3 px-4">Peran</th>
                <th className="py-3 px-4">No. Telepon / Kontak</th>
                <th className="py-3 px-4 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Memuat data master pengguna aktif...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    {search || roleFilter !== 'ALL'
                      ? 'Tidak ada pengguna yang cocok dengan filter pencarian.'
                      : 'Tidak ada data pengguna aktif tersedia.'}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((usr, idx) => {
                  const roleCfg = ROLE_CONFIG[usr.roleId] || {
                    label: usr.roleId,
                    cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
                  };

                  const initial = usr.name ? usr.name.charAt(0).toUpperCase() : 'U';

                  return (
                    <tr key={usr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                      <td className="py-3 px-4 text-center text-slate-500 font-mono tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700/80 flex items-center justify-center text-xs font-bold text-slate-800 dark:text-slate-200 shrink-0">
                            {initial}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{usr.name}</div>
                            {(usr.department || usr.jobTitle) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {usr.department || usr.jobTitle}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                          <IdCard className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span>{usr.nik}</span>
                        </div>
                        {usr.email && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[200px]">
                            {usr.email}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${roleCfg.cls}`}
                        >
                          {roleCfg.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {usr.phone ? (
                          <span className="flex items-center gap-1.5 text-[11px] font-mono">
                            <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span>{usr.phone}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600 italic">-</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {usr.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Aktif</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300 dark:border-slate-700">
                            Nonaktif
                          </span>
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
    </div>
  );
};
