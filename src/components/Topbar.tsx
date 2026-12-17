// src/components/Topbar.tsx
import React, { useState, useEffect, useRef } from 'react';
import { AuthProfile, UserNotification } from '../types.ts';
import { ThemeMode } from '../lib/theme.ts';
import { formatRoleLabel } from '../lib/labels.ts';
import {
  Menu,
  RefreshCw,
  LogOut,
  Shield,
  Check,
  CheckCheck,
  Bell,
  Clock,
  Sun,
  Moon,
  Monitor,
  Target,
  ReceiptText,
  Headphones,
  KeyRound,
  UserCheck,
  Users,
} from 'lucide-react';

interface TopbarProps {
  profile: AuthProfile;
  title: string;
  subtitle?: string;
  onOpenSidebar: () => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onLogout: () => void;
  pendingUsersCount?: number;
  notifications?: UserNotification[];
  unreadNotificationsCount?: number;
  notificationsLoading?: boolean;
  onRefreshNotifications?: () => void;
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onNotificationClick?: (notification: UserNotification) => void;
  onOpenUserManagement?: () => void;
  onOpenProfile?: () => void;
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
}

const THEME_OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'light', label: 'Tampilan Terang', icon: Sun },
  { mode: 'dark', label: 'Tampilan Gelap', icon: Moon },
  { mode: 'system', label: 'Ikuti Sistem', icon: Monitor },
];

function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (isNaN(date.getTime())) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

function getNotificationMeta(notif: UserNotification) {
  switch (notif.entityType) {
    case 'leads':
      return {
        icon: Target,
        cls: 'bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
      };
    case 'bookings':
      return {
        icon: ReceiptText,
        cls: 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
      };
    case 'cs_tickets':
      return {
        icon: Headphones,
        cls: 'bg-indigo-50 text-indigo-600 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
      };
    case 'users':
      return {
        icon: UserCheck,
        cls: 'bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
      };
    case 'profile':
      return {
        icon: KeyRound,
        cls: 'bg-purple-50 text-purple-600 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
      };
    case 'customers':
      return {
        icon: Users,
        cls: 'bg-cyan-50 text-cyan-600 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30',
      };
    default:
      return {
        icon: Bell,
        cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      };
  }
}

export const Topbar: React.FC<TopbarProps> = ({
  profile,
  title,
  subtitle,
  onOpenSidebar,
  onRefresh,
  isRefreshing,
  onLogout,
  pendingUsersCount = 0,
  notifications = [],
  unreadNotificationsCount = 0,
  notificationsLoading = false,
  onRefreshNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNotificationClick,
  onOpenUserManagement,
  onOpenProfile,
  themeMode,
  onChangeTheme,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement | null>(null);

  const isMasterAdmin = (profile.permissions || []).includes('system:admin');
  const badgeCount =
    unreadNotificationsCount > 0
      ? unreadNotificationsCount
      : isMasterAdmin && pendingUsersCount > 0
      ? pendingUsersCount
      : 0;

  const visibleNotifications =
    notifFilter === 'unread'
      ? notifications.filter((n) => !n.isRead)
      : notifications;

  // Close open popovers when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const activeThemeLabel =
    themeMode === 'light'
      ? 'Tampilan: Terang'
      : themeMode === 'dark'
      ? 'Tampilan: Gelap'
      : 'Tampilan: Ikuti Sistem';

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/90 px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 transition-colors">
      {/* Left: Mobile hamburger & title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          aria-label="Buka Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h1 className="text-sm sm:text-lg font-bold text-slate-900 dark:text-white leading-tight truncate">
            {title}
          </h1>
          <p className="text-[11px] text-blue-600 dark:text-blue-400 font-medium sm:hidden truncate mt-0.5">
            {formatRoleLabel(profile.roleId) || profile.roleName}
          </p>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block truncate">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      {/* Right: Actions, Notifications, Role Badge, Theme Switcher & User Profile */}
      <div ref={actionsRef} className="flex items-center gap-1 sm:gap-2.5 shrink-0">
        {/* Refresh button */}
        <button
          id="btn-topbar-refresh"
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="Segarkan Data Terbaru"
          className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-blue-600 dark:text-blue-400' : ''}`} />
        </button>

        {/* Per-Account Notification Center (Available to all roles) */}
        <div className="relative">
          <button
            id="btn-topbar-notifications"
            type="button"
            onClick={() => {
              const nextOpen = !notifOpen;
              setNotifOpen(nextOpen);
              setThemeMenuOpen(false);
              if (nextOpen) {
                onRefreshNotifications?.();
              }
            }}
            title="Notifikasi Akun"
            aria-label="Notifikasi Akun"
            aria-expanded={notifOpen}
            className="relative p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <Bell className={`w-4 h-4 ${badgeCount > 0 ? 'text-blue-600 dark:text-blue-400' : ''}`} />
            {badgeCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow">
                {badgeCount > 99 ? '99+' : badgeCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="fixed inset-x-3 top-16 mt-1.5 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-96 max-h-[calc(100dvh-5rem)] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden z-50">
              {/* Popover Header */}
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Notifikasi Akun</span>
                  {unreadNotificationsCount > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30">
                      {unreadNotificationsCount} Baru
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {unreadNotificationsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onMarkAllNotificationsRead?.()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition cursor-pointer"
                      title="Tandai semua sudah dibaca"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Baca Semua</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRefreshNotifications?.()}
                    disabled={notificationsLoading}
                    title="Muat ulang notifikasi"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${notificationsLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center gap-1.5 bg-slate-50/70 dark:bg-slate-950/40">
                <button
                  type="button"
                  onClick={() => setNotifFilter('all')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    notifFilter === 'all'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Semua ({notifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setNotifFilter('unread')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    notifFilter === 'unread'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Belum Dibaca ({unreadNotificationsCount})
                </button>
              </div>

              {/* Master Admin Pending Users Alert Banner */}
              {isMasterAdmin && pendingUsersCount > 0 && (
                <div className="px-3 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      onOpenUserManagement?.();
                    }}
                    className="w-full text-left flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-500/10 dark:hover:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 transition cursor-pointer"
                  >
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      Ada <span className="font-bold text-amber-700 dark:text-amber-300">{pendingUsersCount}</span> pendaftaran akun menunggu konfirmasi di <strong>Manajemen Pengguna</strong>.
                    </div>
                  </button>
                </div>
              )}

              {/* Notifications List */}
              <div className="flex-1 sm:max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
                {visibleNotifications.length === 0 ? (
                  <div className="px-4 py-8 text-center space-y-1.5">
                    <Bell className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {notifFilter === 'unread'
                        ? 'Semua notifikasi sudah dibaca.'
                        : 'Belum ada notifikasi untuk akun ini.'}
                    </p>
                  </div>
                ) : (
                  visibleNotifications.map((notif) => {
                    const meta = getNotificationMeta(notif);
                    const Icon = meta.icon;
                    return (
                      <div
                        key={notif.id}
                        className={`group p-2.5 transition flex items-start gap-2 ${
                          notif.isRead
                            ? 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            : 'bg-blue-50/50 dark:bg-blue-950/25 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            onNotificationClick?.(notif);
                          }}
                          className="flex-1 min-w-0 flex items-start gap-3 p-1 rounded-xl text-left cursor-pointer"
                        >
                          <div className={`p-2 rounded-xl border shrink-0 ${meta.cls}`}>
                            <Icon className="w-3.5 h-3.5" />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                {notif.title}
                              </span>
                              <span className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                                {formatRelativeTime(notif.createdAt)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed mt-0.5">
                              {notif.message}
                            </p>
                          </div>
                        </button>

                        {!notif.isRead && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onMarkNotificationRead?.(notif.id);
                            }}
                            title="Tandai sudah dibaca"
                            aria-label="Tandai sudah dibaca"
                            className="mt-2 p-1 rounded-full hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer shrink-0"
                          >
                            <span className="block w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Active Role Badge */}
        <div className="hidden sm:flex items-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 whitespace-nowrap max-w-[200px] lg:max-w-none">
          <Shield className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="hidden md:inline">Peran:</span>
          <span className="font-semibold text-slate-900 dark:text-white truncate">{formatRoleLabel(profile.roleId) || profile.roleName}</span>
        </div>

        {/* Icon-Only Theme Switcher (Positioned between Role and User Account) */}
        <div className="relative">
          <button
            id="btn-topbar-theme"
            type="button"
            onClick={() => {
              setThemeMenuOpen((prev) => !prev);
              setNotifOpen(false);
            }}
            title={activeThemeLabel}
            aria-label={activeThemeLabel}
            aria-expanded={themeMenuOpen}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition cursor-pointer"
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

        {/* User avatar & profile shortcut */}
        <button
          id="btn-topbar-profile"
          type="button"
          onClick={() => onOpenProfile?.()}
          title="Buka Profil Saya"
          className="hidden sm:flex items-center gap-2 pl-2.5 pr-2 py-1 rounded-xl border-l border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition cursor-pointer max-w-[200px] xl:max-w-[240px]"
        >
          <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-600/30 border border-blue-200 dark:border-blue-500/40 overflow-hidden text-blue-700 dark:text-blue-300 font-bold text-xs flex items-center justify-center shrink-0">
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
          <div className="text-left min-w-0 hidden md:block">
            <div className="text-xs font-semibold text-slate-900 dark:text-white leading-none truncate">
              {profile.name}
            </div>
            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 leading-none mt-1 truncate">
              NIK: {profile.nik}
            </div>
          </div>
        </button>

        {/* Logout button */}
        <button
          id="btn-topbar-logout"
          type="button"
          onClick={onLogout}
          title="Keluar dari Aplikasi"
          className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
