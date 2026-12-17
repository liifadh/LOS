// src/components/Sidebar.tsx
import React, { useMemo, useState } from 'react';
import { AuthProfile } from '../types.ts';
import { formatRoleLabel, getPermissionMeta } from '../lib/labels.ts';
import {
  LayoutDashboard,
  Users,
  Target,
  ReceiptText,
  Headphones,
  Database,
  X,
  LogOut,
  ChevronRight,
  UserCog,
  UserCircle,
  History,
  Workflow,
  PanelLeftClose,
  Shield,
  CheckCircle2,
  Search,
  BarChart3,
} from 'lucide-react';

export type NavTab =
  | 'dashboard'
  | 'marketing_performance'
  | 'my_personal_performance'
  | 'leads'
  | 'customers'
  | 'bookings'
  | 'cs'
  | 'users'
  | 'master'
  | 'audit'
  | 'workflow'
  | 'profile';

interface SidebarProps {
  currentTab: NavTab;
  setCurrentTab: (tab: NavTab) => void;
  profile: AuthProfile;
  isOpen: boolean;
  onClose: () => void;
  onLogout: () => void;
  pendingUsersCount?: number;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  setCurrentTab,
  profile,
  isOpen,
  onClose,
  onLogout,
  pendingUsersCount = 0,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const permissions = profile.permissions || [];
  const [permissionsModalOpen, setPermissionsModalOpen] = useState(false);
  const [permSearch, setPermSearch] = useState('');

  const groupedPermissions = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    const groups = new Map<string, Array<{ code: string; label: string }>>();
    for (const code of permissions) {
      const meta = getPermissionMeta(code);
      if (
        q &&
        !meta.label.toLowerCase().includes(q) &&
        !meta.code.toLowerCase().includes(q) &&
        !meta.group.toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = groups.get(meta.group) || [];
      list.push({ code: meta.code, label: meta.label });
      groups.set(meta.group, list);
    }
    return Array.from(groups.entries());
  }, [permissions, permSearch]);

  const canViewMarketingReport =
    permissions.includes('report:view_kpi') &&
    ['MASTER_ADMIN', 'SUPERVISOR', 'MANAGEMENT'].includes(profile.roleId);
  const canViewPersonalPerformance = profile.roleId === 'MARKETING';

  const navItems = [
    {
      id: 'dashboard' as NavTab,
      label: 'Dashboard',
      icon: LayoutDashboard,
      description: 'Ringkasan & Metrik',
      visible: true,
      badge: 0,
    },
    {
      id: 'marketing_performance' as NavTab,
      label: 'Performa Marketing',
      icon: BarChart3,
      description: 'Peringkat & Analisis Pasar',
      visible: canViewMarketingReport,
      badge: 0,
    },
    {
      id: 'my_personal_performance' as NavTab,
      label: 'Performa Pribadi',
      icon: BarChart3,
      description: 'Lead Digital & Lead Mandiri',
      visible: canViewPersonalPerformance,
      badge: 0,
    },
    {
      id: 'leads' as NavTab,
      label: profile.roleId === 'MARKETING' ? 'Lead Saya' : 'Manajemen Lead',
      icon: Target,
      description: 'Pipeline & Kualifikasi',
      visible:
        permissions.includes('lead:view_all') || permissions.includes('lead:view_assigned'),
      badge: 0,
    },
    {
      id: 'customers' as NavTab,
      label: profile.roleId === 'MARKETING' ? 'Pelanggan Saya' : 'Pelanggan',
      icon: Users,
      description: 'Master Data & Riwayat',
      visible:
        permissions.includes('customer:view_all') ||
        permissions.includes('customer:view_assigned_scope') ||
        permissions.includes('customer:view_cs_scope'),
      badge: 0,
    },
    {
      id: 'bookings' as NavTab,
      label: profile.roleId === 'MARKETING' ? 'Booking Saya' : 'Booking & Transaksi',
      icon: ReceiptText,
      description: 'Komersial & Closing',
      visible:
        permissions.includes('booking:view_all') || permissions.includes('booking:view_own'),
      badge: 0,
    },
    {
      id: 'cs' as NavTab,
      label: 'Customer Service',
      icon: Headphones,
      description: 'Tiket & Aduan Layanan',
      visible:
        permissions.includes('cs:manage') ||
        permissions.includes('cs:ticket_create') ||
        permissions.includes('cs:view'),
      badge: 0,
    },
    {
      id: 'users' as NavTab,
      label: 'Manajemen Pengguna',
      icon: UserCog,
      description: 'Konfirmasi & Peran Akun',
      visible: permissions.includes('system:admin'),
      badge: pendingUsersCount,
    },
    {
      id: 'master' as NavTab,
      label: 'Master Data',
      icon: Database,
      description: 'Layanan & Sumber Lead',
      visible:
        permissions.includes('master:read_all') ||
        permissions.includes('master:read_marketing') ||
        permissions.includes('master:read_cs'),
      badge: 0,
    },
    {
      id: 'audit' as NavTab,
      label: 'Log Perubahan',
      icon: History,
      description: 'Riwayat Perubahan Data',
      visible: true,
      badge: 0,
    },
    {
      id: 'workflow' as NavTab,
      label: 'Alur Kerja & Peran',
      icon: Workflow,
      description: 'Flowchart Lead & Tugas',
      visible: true,
      badge: 0,
    },
    {
      id: 'profile' as NavTab,
      label: 'Profil Saya',
      icon: UserCircle,
      description: 'Kelengkapan Data & Foto',
      visible: true,
      badge: 0,
    },
  ];

  const visibleItems = navItems.filter((item) => item.visible);

  const getRoleColor = (roleId: string) => {
    switch (roleId) {
      case 'MASTER_ADMIN':
        return 'bg-purple-50 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800';
      case 'MANAGEMENT':
        return 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
      case 'SUPERVISOR':
        return 'bg-teal-50 dark:bg-teal-950/80 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800';
      case 'ADMIN_LEADS':
        return 'bg-blue-50 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
      case 'MARKETING':
        return 'bg-amber-50 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      case 'CUSTOMER_SERVICE':
        return 'bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
      default:
        return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
  };

  return (
    <>
      {/* Mobile backdrop overlay */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/50 dark:bg-slate-950/80 backdrop-blur-sm z-40 lg:hidden"
        />
      )}

      {/* Sidebar container */}
      <aside
        className={`fixed top-0 left-0 bottom-0 w-72 ${
          isCollapsed ? 'lg:w-[72px]' : 'lg:w-72'
        } bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-50 flex flex-col transition-all duration-300 ease-in-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Header Branding */}
        <div
          className={`h-16 border-b border-slate-200 dark:border-slate-800/80 flex items-center gap-2 shrink-0 ${
            isCollapsed ? 'px-4 justify-between lg:justify-center lg:px-0' : 'px-4 justify-between'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {isCollapsed && onToggleCollapse ? (
              <button
                id="btn-sidebar-logo-expand"
                type="button"
                onClick={onToggleCollapse}
                title="Klik logo untuk memperluas bar navigasi"
                aria-label="Perluas Bar Navigasi"
                className="w-10 h-10 rounded-xl bg-white dark:bg-white/95 border border-slate-200 dark:border-slate-700/80 p-1.5 flex items-center justify-center shadow-sm shrink-0 lg:cursor-pointer lg:hover:ring-2 lg:hover:ring-blue-500/40 lg:hover:scale-105 transition"
              >
                <img
                  src="/assets/aistudio/icon_-_2000x2000_72f288ac.png"
                  alt="Logo HIBA LOS"
                  className="w-full h-full object-contain"
                />
              </button>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-white/95 border border-slate-200 dark:border-slate-700/80 p-1.5 flex items-center justify-center shadow-sm shrink-0">
                <img
                  src="/assets/aistudio/icon_-_2000x2000_72f288ac.png"
                  alt="Logo HIBA LOS"
                  className="w-full h-full object-contain"
                />
              </div>
            )}
            <div className={`min-w-0 ${isCollapsed ? 'lg:hidden' : ''}`}>
              <div className="font-bold text-slate-900 dark:text-white tracking-tight text-base leading-tight truncate">
                HIBA LOS
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                PT Hiba Utama
              </div>
            </div>
          </div>

          <div className={`flex items-center gap-1 shrink-0 ${isCollapsed ? 'lg:hidden' : ''}`}>
            {onToggleCollapse && !isCollapsed && (
              <button
                id="btn-sidebar-toggle-collapse"
                type="button"
                onClick={onToggleCollapse}
                title="Perkecil Bar Navigasi"
                aria-label="Perkecil Bar Navigasi"
                aria-expanded={true}
                className="hidden lg:inline-flex items-center justify-center p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/70 transition cursor-pointer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Menu"
              className="lg:hidden p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Compact User Role & Readable Permissions Trigger */}
        <div
          className={`shrink-0 ${
            isCollapsed
              ? 'px-3 pt-2.5 pb-1.5 lg:px-0 lg:pt-3 lg:pb-2 lg:flex lg:justify-center'
              : 'px-4 pt-3 pb-1.5'
          }`}
        >
          <div
            className={`px-3 py-2 rounded-xl bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 ${
              isCollapsed ? 'lg:hidden' : ''
            }`}
          >
            <span
              className={`text-xs font-semibold truncate ${
                profile.roleId === 'MASTER_ADMIN'
                  ? 'text-purple-700 dark:text-purple-300'
                  : profile.roleId === 'MANAGEMENT'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : profile.roleId === 'SUPERVISOR'
                  ? 'text-teal-700 dark:text-teal-300'
                  : profile.roleId === 'ADMIN_LEADS'
                  ? 'text-blue-700 dark:text-blue-300'
                  : profile.roleId === 'MARKETING'
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-indigo-700 dark:text-indigo-300'
              }`}
            >
              {formatRoleLabel(profile.roleId) || profile.roleName}
            </span>
            <button
              id="btn-sidebar-permissions"
              type="button"
              onClick={() => {
                setPermSearch('');
                setPermissionsModalOpen(true);
              }}
              title="Klik untuk melihat daftar lengkap hak akses"
              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{permissions.length} Hak Akses</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          {isCollapsed && (
            <button
              type="button"
              onClick={() => {
                setPermSearch('');
                setPermissionsModalOpen(true);
              }}
              title={`${formatRoleLabel(profile.roleId) || profile.roleName} · ${permissions.length} Hak Akses (Klik untuk lihat)`}
              aria-label="Lihat Daftar Hak Akses"
              className={`hidden lg:inline-flex items-center justify-center w-10 h-10 rounded-xl border transition hover:scale-105 cursor-pointer ${getRoleColor(
                profile.roleId
              )}`}
            >
              <Shield className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Section */}
        <div
          className={`flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            isCollapsed ? 'px-3 py-1 space-y-1 lg:px-0 lg:py-1.5 lg:space-y-1' : 'px-4 py-1 space-y-0.5'
          }`}
        >
          <div
            className={`px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 ${
              isCollapsed ? 'lg:hidden' : ''
            }`}
          >
            Navigasi Utama
          </div>
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                id={`nav-item-${item.id}`}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => {
                  setCurrentTab(item.id);
                  onClose();
                }}
                className={`relative flex items-center rounded-xl text-sm font-medium transition-all group cursor-pointer ${
                  isCollapsed
                    ? 'w-full justify-between px-3 py-2.5 lg:w-10 lg:h-10 lg:mx-auto lg:justify-center lg:px-0 lg:py-0'
                    : 'w-full justify-between px-3 py-2.5 lg:py-2'
                } ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className={`flex items-center gap-3 min-w-0 ${isCollapsed ? 'lg:gap-0' : ''}`}>
                  <Icon
                    className={`w-[18px] h-[18px] lg:w-4 lg:h-4 shrink-0 transition-colors ${
                      isActive
                        ? 'text-white'
                        : 'text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white'
                    }`}
                  />
                  <span className={`truncate ${isCollapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                </div>
                <div className={`flex items-center gap-1.5 shrink-0 ${isCollapsed ? 'lg:hidden' : ''}`}>
                  {item.badge > 0 && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold ${
                        isActive
                          ? 'bg-white text-blue-600'
                          : 'bg-amber-500 text-slate-950'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  <ChevronRight
                    className={`w-3.5 h-3.5 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all ${
                      isActive ? 'opacity-100 translate-x-0' : ''
                    }`}
                  />
                </div>
                {isCollapsed && item.badge > 0 && (
                  <span
                    className={`hidden lg:inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold absolute -top-0.5 -right-0.5 ring-2 ring-white dark:ring-slate-900 ${
                      isActive
                        ? 'bg-white text-blue-600'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Footer info & logout */}
        <div
          className={`border-t border-slate-200 dark:border-slate-800/80 space-y-2 shrink-0 ${
            isCollapsed ? 'p-3 lg:px-0 lg:py-3 lg:flex lg:flex-col lg:items-center' : 'px-4 py-3'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setCurrentTab('profile');
              onClose();
            }}
            title={`${profile.name} — Buka Halaman Profil Saya`}
            className={`flex items-center gap-3 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition text-left cursor-pointer ${
              isCollapsed
                ? 'w-full px-2 py-1.5 lg:w-10 lg:h-10 lg:p-0 lg:justify-center'
                : 'w-full px-2 py-1.5'
            }`}
          >
            <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center font-bold text-xs text-blue-600 dark:text-blue-400 shrink-0">
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : profile.name ? (
                profile.name.slice(0, 2).toUpperCase()
              ) : (
                'HU'
              )}
            </div>
            <div className={`min-w-0 flex-1 ${isCollapsed ? 'lg:hidden' : ''}`}>
              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {profile.name}
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                NIK: {profile.nik}
              </div>
            </div>
          </button>

          <button
            id="btn-sidebar-logout"
            type="button"
            onClick={onLogout}
            title="Keluar Sistem"
            aria-label="Keluar Sistem"
            className={`flex items-center justify-center gap-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-900/40 transition cursor-pointer ${
              isCollapsed ? 'w-full py-2 px-3 lg:w-10 lg:h-10 lg:p-0' : 'w-full py-2 px-3'
            }`}
          >
            <LogOut className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
            <span className={isCollapsed ? 'lg:hidden' : ''}>Keluar Sistem</span>
          </button>
        </div>
      </aside>

      {/* Readable Permissions Modal */}
      {permissionsModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl my-auto max-h-[calc(100dvh-1.5rem)] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  Daftar Hak Akses Peran
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {formatRoleLabel(profile.roleId) || profile.roleName} · {permissions.length} Hak Akses Aktif
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPermissionsModalOpen(false)}
                aria-label="Tutup daftar hak akses"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800/80 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={permSearch}
                  onChange={(e) => setPermSearch(e.target.value)}
                  placeholder="Cari nama hak akses atau modul..."
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {groupedPermissions.length === 0 ? (
                <p className="text-xs text-center text-slate-500 dark:text-slate-400 py-6">
                  Tidak ada hak akses yang sesuai dengan pencarian.
                </p>
              ) : (
                groupedPermissions.map(([groupName, items]) => (
                  <div key={groupName} className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {groupName} ({items.length})
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-950/40">
                      {items.map((item) => (
                        <div
                          key={item.code}
                          className="px-3 py-2 flex items-start sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <span className="font-medium text-slate-800 dark:text-slate-200 break-words">
                              {item.label}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 shrink-0 hidden sm:inline">
                            {item.code}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setPermissionsModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
