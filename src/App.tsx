// src/App.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { auth } from './lib/firebase.ts';
import { signOut, onAuthStateChanged, User } from 'firebase/auth';
import { AuthProfile, UserNotification } from './types.ts';
import { getAuthHeaders, setCustomDevToken, getCustomDevToken, fetchApi } from './lib/api.ts';
import { useTheme } from './lib/theme.ts';
import { LoginView } from './components/LoginView.tsx';
import { Sidebar, NavTab } from './components/Sidebar.tsx';
import { Topbar } from './components/Topbar.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { LeadListView, LeadInitialFilters } from './components/leads/LeadListView.tsx';
import { CustomerListView, CustomerInitialFilters } from './components/customers/CustomerListView.tsx';
import { BookingListView, BookingInitialFilters } from './components/bookings/BookingListView.tsx';
import { CSTicketListView, CSInitialFilters } from './components/cs/CSTicketListView.tsx';
import { MasterDataView } from './components/master/MasterDataView.tsx';
import { UserManagementView } from './components/users/UserManagementView.tsx';
import { ProfileView, ProfileSubTab } from './components/profile/ProfileView.tsx';
import { AuditLogView } from './components/audit/AuditLogView.tsx';
import { WorkflowFlowchartView } from './components/workflow/WorkflowFlowchartView.tsx';
import { MarketingPerformanceView } from './components/reports/MarketingPerformanceView.tsx';
import { MarketingPersonalPerformanceView } from './components/reports/MarketingPersonalPerformanceView.tsx';
import { AssistantWidget } from './components/ai/AssistantWidget.tsx';
import { 
  Building2, 
  Target, 
  Users, 
  ReceiptText, 
  Headphones, 
  Database,
  ArrowRight,
  ShieldCheck,
  ShieldAlert,
  Layers
} from 'lucide-react';

export default function App() {
  const { themeMode, setThemeMode } = useTheme();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hiba_los_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const handleToggleSidebarCollapse = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('hiba_los_sidebar_collapsed', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const [currentTab, setCurrentTab] = useState<NavTab>('dashboard');
  const [csInitialStatus, setCsInitialStatus] = useState<string | null>(null);
  const [pendingLeadId, setPendingLeadId] = useState<string | null>(null);
  const [pendingBookingId, setPendingBookingId] = useState<string | null>(null);
  const [pendingCustomerId, setPendingCustomerId] = useState<string | null>(null);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [pendingProfileSubTab, setPendingProfileSubTab] = useState<ProfileSubTab | null>(null);
  const [pendingLeadFilters, setPendingLeadFilters] = useState<LeadInitialFilters | null>(null);
  const [pendingCustomerFilters, setPendingCustomerFilters] = useState<CustomerInitialFilters | null>(null);
  const [pendingBookingFilters, setPendingBookingFilters] = useState<BookingInitialFilters | null>(null);
  const [pendingCsFilters, setPendingCsFilters] = useState<CSInitialFilters | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [reportRefreshSignal, setReportRefreshSignal] = useState(0);
  const [pendingUsersCount, setPendingUsersCount] = useState(0);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [navigationNotice, setNavigationNotice] = useState<string | null>(null);

  const clearPendingLeadId = useCallback(() => setPendingLeadId(null), []);
  const clearPendingBookingId = useCallback(() => setPendingBookingId(null), []);
  const clearPendingCustomerId = useCallback(() => setPendingCustomerId(null), []);
  const clearPendingUserId = useCallback(() => setPendingUserId(null), []);
  const clearPendingProfileSubTab = useCallback(() => setPendingProfileSubTab(null), []);
  const clearPendingLeadFilters = useCallback(() => setPendingLeadFilters(null), []);
  const clearPendingCustomerFilters = useCallback(() => setPendingCustomerFilters(null), []);
  const clearPendingBookingFilters = useCallback(() => setPendingBookingFilters(null), []);
  const clearPendingCsFilters = useCallback(() => setPendingCsFilters(null), []);

  const fetchNotifications = useCallback(async (userProfile: AuthProfile | null) => {
    if (!userProfile) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      setPendingUsersCount(0);
      return;
    }
    setNotificationsLoading(true);
    try {
      const res = await fetchApi<{
        data?: UserNotification[];
        unreadCount?: number;
        pendingUsersCount?: number;
      }>('/api/notifications');
      setNotifications(res.data || []);
      setUnreadNotificationsCount(typeof res.unreadCount === 'number' ? res.unreadCount : 0);
      if ((userProfile.permissions || []).includes('system:admin')) {
        setPendingUsersCount(typeof res.pendingUsersCount === 'number' ? res.pendingUsersCount : 0);
      } else {
        setPendingUsersCount(0);
      }
    } catch {
      // Keep existing notifications on transient error
    } finally {
      setNotificationsLoading(false);
    }
  }, []);

  // Fetch current user profile and permissions from backend /api/auth/me
  const fetchUserProfile = useCallback(
    async (options?: { silentOnMissingAuth?: boolean }) => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/auth/me', {
          headers,
          credentials: 'same-origin',
        });

        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          if (!options?.silentOnMissingAuth) {
            setAuthError('Respons otentikasi server tidak valid (bukan JSON). Silakan muat ulang halaman dan coba lagi.');
          }
          setProfile(null);
          return;
        }

        if (res.ok) {
          const data = await res.json();
          setProfile(data.user);
          setAuthError(null);
          fetchNotifications(data.user);
        } else {
          const errData = await res.json().catch(() => ({}));
          if (
            options?.silentOnMissingAuth &&
            (res.status === 401 || errData.code === 'AUTH_TOKEN_MISSING' || errData.code === 'AUTH_INVALID_TOKEN')
          ) {
            // Preserve any explicit login/registration error already displayed in LoginView
          } else if (errData.code === 'ACCOUNT_PENDING_APPROVAL') {
            setAuthError('Akun Anda sedang menunggu konfirmasi dan penetapan peran oleh Master Admin.');
          } else if (errData.code === 'ACCOUNT_REJECTED') {
            setAuthError('Pendaftaran akun Anda ditolak oleh Master Admin.');
          } else if (errData.code === 'USER_INACTIVE' || errData.code === 'AUTH_USER_INACTIVE') {
            setAuthError('Akses ditolak: Akun Anda dinonaktifkan oleh administrator.');
          } else if (errData.code === 'USER_NOT_FOUND' || errData.code === 'AUTH_USER_NOT_FOUND') {
            setAuthError('Akun Anda belum terdaftar di sistem HIBA LOS. Silakan lakukan registrasi terlebih dahulu.');
          } else {
            setAuthError(errData.error || 'Gagal memverifikasi identitas pengguna.');
          }
          setProfile(null);
        }
      } catch (err: any) {
        if (!options?.silentOnMissingAuth) {
          setAuthError(err.message || 'Terjadi kesalahan saat menghubungkan ke server.');
        }
        setProfile(null);
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [fetchNotifications]
  );

  // Listen to Firebase auth changes, in-memory tokens, and HttpOnly session cookie
  useEffect(() => {
    const devToken = getCustomDevToken();
    if (devToken) {
      fetchUserProfile();
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await fetchUserProfile();
      } else {
        await fetchUserProfile({ silentOnMissingAuth: true });
      }
    });

    return () => unsubscribe();
  }, [fetchUserProfile]);

  // Poll notifications periodically & refresh on tab focus when signed in
  useEffect(() => {
    if (!profile) return;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchNotifications(profile);
      }
    }, 30000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchNotifications(profile);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [profile, fetchNotifications]);

  const handleMarkNotificationRead = useCallback(async (notifId: string) => {
    let wasUnread = false;
    setNotifications((prev) =>
      prev.map((n) => {
        if (n.id === notifId && !n.isRead) {
          wasUnread = true;
          return { ...n, isRead: true, readAt: new Date().toISOString() };
        }
        return n;
      })
    );
    if (wasUnread) {
      setUnreadNotificationsCount((c) => Math.max(0, c - 1));
    }
    try {
      await fetchApi(`/api/notifications/${notifId}/read`, { method: 'PATCH' });
    } catch {
      // Reload on mismatch
      fetchNotifications(profile);
    }
  }, [fetchNotifications, profile]);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) =>
      prev.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: new Date().toISOString() }))
    );
    setUnreadNotificationsCount(0);
    try {
      await fetchApi('/api/notifications/read-all', { method: 'POST' });
    } catch {
      fetchNotifications(profile);
    }
  }, [fetchNotifications, profile]);

  const handleNotificationClick = useCallback(
    (notif: UserNotification) => {
      if (!notif.isRead) {
        handleMarkNotificationRead(notif.id);
      }
      setNavigationNotice(null);
      const perms = profile?.permissions || [];

      if (notif.entityType === 'leads') {
        if (!perms.includes('lead:view_all') && !perms.includes('lead:view_assigned')) {
          setNavigationNotice('Peran Anda saat ini tidak memiliki akses ke modul Lead untuk membuka notifikasi tersebut.');
          return;
        }
        setPendingLeadFilters(null);
        if (notif.entityId) setPendingLeadId(notif.entityId);
        setCurrentTab('leads');
      } else if (notif.entityType === 'bookings') {
        if (!perms.includes('booking:view_all') && !perms.includes('booking:view_own')) {
          setNavigationNotice('Peran Anda saat ini tidak memiliki akses ke modul Booking untuk membuka notifikasi tersebut.');
          return;
        }
        setPendingBookingFilters(null);
        if (notif.entityId) setPendingBookingId(notif.entityId);
        setCurrentTab('bookings');
      } else if (notif.entityType === 'cs_tickets') {
        if (
          !perms.includes('cs:manage') &&
          !perms.includes('cs:ticket_create') &&
          !perms.includes('cs:view')
        ) {
          setNavigationNotice('Peran Anda saat ini tidak memiliki akses ke modul Customer Service untuk membuka tiket tersebut.');
          return;
        }
        setCsInitialStatus(null);
        setPendingCsFilters({
          ticketId: notif.entityId || undefined,
          resetFilters: true,
        });
        setCurrentTab('cs');
      } else if (notif.entityType === 'customers') {
        if (
          !perms.includes('customer:view_all') &&
          !perms.includes('customer:view_assigned_scope') &&
          !perms.includes('customer:view_cs_scope')
        ) {
          setNavigationNotice('Peran Anda saat ini tidak memiliki akses ke modul Pelanggan.');
          return;
        }
        setPendingCustomerFilters(null);
        if (notif.entityId) setPendingCustomerId(notif.entityId);
        setCurrentTab('customers');
      } else if (notif.entityType === 'users') {
        if (!perms.includes('system:admin')) {
          setNavigationNotice('Hanya Master Admin yang dapat membuka Manajemen Pengguna.');
          return;
        }
        if (notif.entityId) setPendingUserId(notif.entityId);
        setCurrentTab('users');
      } else if (notif.entityType === 'profile') {
        setPendingProfileSubTab(notif.type === 'PASSWORD_CHANGED' ? 'security' : 'overview');
        setCurrentTab('profile');
      }
    },
    [handleMarkNotificationRead, profile]
  );

  const handleLogout = async () => {
    setCustomDevToken(null);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
    } catch {
      // Ignore network errors during logout cookie cleanup
    }
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign out error:', err);
    }
    setFirebaseUser(null);
    setProfile(null);
    setPendingUsersCount(0);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setAuthError(null);
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    setReportRefreshSignal((n) => n + 1);
    fetchUserProfile();
  };

  // 1. Loading State Screen
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4 transition-colors">
        <div className="w-16 h-16 rounded-2xl bg-white dark:bg-white/95 border border-slate-200 dark:border-slate-700/80 p-2 flex items-center justify-center shadow-lg animate-pulse mb-4">
          <img
            src="/assets/aistudio/icon_-_2000x2000_72f288ac.png"
            alt="Logo HIBA LOS"
            className="w-full h-full object-contain"
          />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">HIBA LOS</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Memverifikasi identitas dan hak akses pengguna...</p>
        <div className="mt-6 flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-blue-500 animate-ping" />
          <span className="text-xs text-slate-500">Memuat sesi aplikasi...</span>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated / Login View
  if (!profile) {
    return (
      <LoginView
        onLoginSuccess={fetchUserProfile}
        authError={authError}
        setAuthError={setAuthError}
        themeMode={themeMode}
        onChangeTheme={setThemeMode}
      />
    );
  }

  // 3. Main Application Shell (Sidebar + Topbar + Content)
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex transition-colors overflow-x-clip">
      {/* Responsive Sidebar with Role-Based Navigation */}
      <Sidebar
        currentTab={currentTab}
        setCurrentTab={(tab) => {
          setNavigationNotice(null);
          setCsInitialStatus(null);
          setPendingLeadFilters(null);
          setPendingCustomerFilters(null);
          setPendingBookingFilters(null);
          setPendingCsFilters(null);
          setCurrentTab(tab);
        }}
        profile={profile}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        pendingUsersCount={pendingUsersCount}
        isCollapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
      />

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-300 ease-in-out ${
          sidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-72'
        }`}
      >
        {/* Topbar */}
        <Topbar
          profile={profile}
          title={
            currentTab === 'dashboard' ? 'Dashboard Utama' :
            currentTab === 'marketing_performance' ? 'Laporan Performa Marketing' :
            currentTab === 'my_personal_performance' ? 'Performa Pribadi Marketing' :
            currentTab === 'leads' ? (profile.roleId === 'MARKETING' ? 'Lead Saya' : 'Manajemen Lead') :
            currentTab === 'customers' ? (profile.roleId === 'MARKETING' ? 'Pelanggan Saya' : 'Pelanggan') :
            currentTab === 'bookings' ? (profile.roleId === 'MARKETING' ? 'Booking Saya' : 'Booking & Transaksi') :
            currentTab === 'cs' ? 'Customer Service' :
            currentTab === 'users' ? 'Manajemen Pengguna' :
            currentTab === 'audit' ? 'Log Perubahan' :
            currentTab === 'workflow' ? 'Alur Kerja & Peran' :
            currentTab === 'profile' ? 'Profil Saya' :
            'Master Data Sistem'
          }
          subtitle={
            currentTab === 'dashboard' ? 'Ringkasan performa dan metrik komersial real-time' :
            currentTab === 'marketing_performance' ? 'Tren bulanan, peringkat marketing, dan analisis pasar HIBA LOS' :
            currentTab === 'my_personal_performance' ? 'Laporan Lead Digital & prospek mandiri milik Anda (terpisah per sumber)' :
            currentTab === 'users' ? 'Konfirmasi pendaftaran akun baru dan daftar pengguna terdaftar' :
            currentTab === 'audit' ? 'Riwayat aktivitas dan jejak perubahan data sistem' :
            currentTab === 'workflow' ? 'Flowchart alur lead dari awal hingga akhir dan rincian tugas tiap peran' :
            currentTab === 'profile' ? 'Kelola foto profil, sampul, biodata, dan keamanan akun Anda' :
            'Modul operasional terintegrasi HIBA LOS'
          }
          onOpenSidebar={() => setSidebarOpen(true)}
          onRefresh={handleRefresh}
          isRefreshing={isRefreshing}
          onLogout={handleLogout}
          pendingUsersCount={pendingUsersCount}
          notifications={notifications}
          unreadNotificationsCount={unreadNotificationsCount}
          notificationsLoading={notificationsLoading}
          onRefreshNotifications={() => fetchNotifications(profile)}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onNotificationClick={handleNotificationClick}
          onOpenUserManagement={() => {
            const pendingNotif = notifications.find(
              (n) => n.entityType === 'users' && n.entityId
            );
            if (pendingNotif?.entityId) {
              setPendingUserId(pendingNotif.entityId);
            }
            setCurrentTab('users');
          }}
          onOpenProfile={() => {
            setPendingProfileSubTab('overview');
            setCurrentTab('profile');
          }}
          themeMode={themeMode}
          onChangeTheme={setThemeMode}
        />

        {/* View Routing */}
        <main className="flex-1 overflow-y-auto pb-24">
          {navigationNotice && (
            <div className="px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-5 max-w-7xl mx-auto">
              <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-3">
                <span>{navigationNotice}</span>
                <button
                  type="button"
                  onClick={() => setNavigationNotice(null)}
                  className="text-xs font-semibold underline hover:no-underline cursor-pointer shrink-0"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}
          {currentTab === 'dashboard' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              <DashboardView 
                profile={profile} 
                onNavigateToTab={(tab, params) => {
                  setCurrentTab(tab);
                  if (tab === 'cs') {
                    setCsInitialStatus(params?.status ?? null);
                    setPendingCsFilters({
                      status: params?.status ?? '',
                      category: params?.category ?? '',
                      ticketId: params?.ticketId,
                      resetFilters: true,
                    });
                  } else if (tab === 'customers') {
                    if (params?.customerId) {
                      setPendingCustomerId(params.customerId);
                    }
                    setPendingCustomerFilters({
                      customerId: params?.customerId,
                      classification: params?.classification,
                      customerType: params?.customerType,
                      resetFilters: true,
                    });
                  } else if (tab === 'leads') {
                    if (params?.leadId) {
                      setPendingLeadId(params.leadId);
                    }
                    setPendingLeadFilters({
                      leadId: params?.leadId,
                      sourceId: params?.sourceId,
                      pipelineStage: params?.pipelineStage,
                      closingStatus: params?.closingStatus,
                      assignedTo: params?.assignedTo,
                      slaStatus: params?.slaStatus,
                      followUpStatus: params?.followUpStatus,
                      resetFilters: true,
                    });
                  } else if (tab === 'bookings') {
                    setPendingBookingFilters({
                      closingOwnerId: params?.closingOwnerId,
                      attributionStatus: params?.attributionStatus,
                      resetFilters: true,
                    });
                  }
                }} 
              />
            </div>
          )}

          {currentTab === 'marketing_performance' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              {!(profile.permissions || []).includes('report:view_kpi') ||
              !['MASTER_ADMIN', 'SUPERVISOR', 'MANAGEMENT'].includes(profile.roleId) ? (
                <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Dibatasi</h3>
                  <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                    Laporan Performa Marketing hanya dapat diakses oleh Master Admin, Supervisor, dan Manajemen.
                  </p>
                  <button
                    onClick={() => setCurrentTab('dashboard')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Kembali ke Dashboard
                  </button>
                </div>
              ) : (
                <MarketingPerformanceView
                  profile={profile}
                  refreshSignal={reportRefreshSignal}
                />
              )}
            </div>
          )}

          {currentTab === 'my_personal_performance' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              {profile.roleId !== 'MARKETING' ? (
                <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Dibatasi</h3>
                  <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                    Halaman Performa Pribadi bersifat rahasia dan hanya tersedia untuk masing-masing akun Marketing.
                  </p>
                  <button
                    onClick={() => setCurrentTab('dashboard')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Kembali ke Dashboard
                  </button>
                </div>
              ) : (
                <MarketingPersonalPerformanceView
                  profile={profile}
                  refreshSignal={reportRefreshSignal}
                  onNavigateToLeads={() => {
                    setPendingLeadFilters({ resetFilters: true });
                    setCurrentTab('leads');
                  }}
                  onOpenLead={(leadId) => {
                    setPendingLeadFilters(null);
                    setPendingLeadId(leadId);
                    setCurrentTab('leads');
                  }}
                  onOpenBooking={(bookingId) => {
                    setPendingBookingFilters(null);
                    setPendingBookingId(bookingId);
                    setCurrentTab('bookings');
                  }}
                />
              )}
            </div>
          )}

          {currentTab === 'leads' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              {!(profile.permissions || []).includes('lead:view_all') &&
              !(profile.permissions || []).includes('lead:view_assigned') ? (
                <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Dibatasi</h3>
                  <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                    Peran Anda tidak memiliki hak akses ke modul Manajemen Lead Komersial.
                  </p>
                  <button
                    onClick={() => setCurrentTab('dashboard')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Kembali ke Dashboard
                  </button>
                </div>
              ) : (
                <LeadListView
                  profile={profile}
                  initialLeadId={pendingLeadId}
                  onClearInitialLeadId={clearPendingLeadId}
                  initialFilters={pendingLeadFilters}
                  onClearInitialFilters={clearPendingLeadFilters}
                />
              )}
            </div>
          )}

          {currentTab === 'customers' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              <CustomerListView
                profile={profile}
                initialCustomerId={pendingCustomerId}
                onClearInitialCustomerId={clearPendingCustomerId}
                initialFilters={pendingCustomerFilters}
                onClearInitialFilters={clearPendingCustomerFilters}
              />
            </div>
          )}

          {currentTab === 'bookings' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              {!(profile.permissions || []).includes('booking:view_all') &&
              !(profile.permissions || []).includes('booking:view_own') ? (
                <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Dibatasi</h3>
                  <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                    Peran Anda tidak memiliki hak akses ke modul Booking &amp; Transaksi Komersial.
                  </p>
                  <button
                    onClick={() => setCurrentTab('dashboard')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Kembali ke Dashboard
                  </button>
                </div>
              ) : (
                <BookingListView
                  profile={profile}
                  initialBookingId={pendingBookingId}
                  onClearInitialBookingId={clearPendingBookingId}
                  initialFilters={pendingBookingFilters}
                  onClearInitialFilters={clearPendingBookingFilters}
                  onOpenLeadDetail={(leadId) => {
                    setPendingLeadId(leadId);
                    setCurrentTab('leads');
                  }}
                />
              )}
            </div>
          )}

          {currentTab === 'cs' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              {!(profile.permissions || []).includes('cs:manage') &&
              !(profile.permissions || []).includes('cs:ticket_create') &&
              !(profile.permissions || []).includes('cs:view') ? (
                <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Dibatasi</h3>
                  <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                    Peran Anda tidak memiliki hak akses ke modul Customer Service.
                  </p>
                  <button
                    onClick={() => setCurrentTab('dashboard')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Kembali ke Dashboard
                  </button>
                </div>
              ) : (
                <CSTicketListView
                  profile={profile}
                  initialStatus={csInitialStatus}
                  initialFilters={pendingCsFilters}
                  onClearInitialFilters={clearPendingCsFilters}
                  onOpenCustomerDetail={(customerId) => {
                    setPendingCustomerId(customerId);
                    setCurrentTab('customers');
                  }}
                />
              )}
            </div>
          )}

          {currentTab === 'users' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              {!(profile.permissions || []).includes('system:admin') ? (
                <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Dibatasi</h3>
                  <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                    Hanya Master Admin yang memiliki hak akses ke halaman Manajemen Pengguna.
                  </p>
                  <button
                    onClick={() => setCurrentTab('dashboard')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Kembali ke Dashboard
                  </button>
                </div>
              ) : (
                <UserManagementView
                  currentUserId={profile.id}
                  initialUserId={pendingUserId}
                  onClearInitialUserId={clearPendingUserId}
                  onPendingCountChange={setPendingUsersCount}
                />
              )}
            </div>
          )}

          {currentTab === 'master' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              {!(profile.permissions || []).includes('master:read_all') &&
              !(profile.permissions || []).includes('master:read_marketing') &&
              !(profile.permissions || []).includes('master:read_cs') ? (
                <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Dibatasi</h3>
                  <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
                    Peran Anda tidak memiliki hak akses ke modul Master Data &amp; Konfigurasi Sistem.
                  </p>
                  <button
                    onClick={() => setCurrentTab('dashboard')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Kembali ke Dashboard
                  </button>
                </div>
              ) : (
                <MasterDataView profile={profile} />
              )}
            </div>
          )}
          {currentTab === 'audit' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              <AuditLogView
                profile={profile}
                onNavigateToEntity={(entityType, entityId) => {
                  const perms = profile.permissions || [];
                  setNavigationNotice(null);
                  if (entityType === 'leads') {
                    if (!perms.includes('lead:view_all') && !perms.includes('lead:view_assigned')) {
                      setNavigationNotice('Peran Anda tidak memiliki akses ke modul Lead.');
                      return;
                    }
                    setPendingLeadFilters(null);
                    setPendingLeadId(entityId);
                    setCurrentTab('leads');
                  } else if (entityType === 'bookings') {
                    if (!perms.includes('booking:view_all') && !perms.includes('booking:view_own')) {
                      setNavigationNotice('Peran Anda tidak memiliki akses ke modul Booking.');
                      return;
                    }
                    setPendingBookingFilters(null);
                    setPendingBookingId(entityId);
                    setCurrentTab('bookings');
                  } else if (entityType === 'cs_tickets') {
                    if (!perms.includes('cs:manage') && !perms.includes('cs:ticket_create') && !perms.includes('cs:view')) {
                      setNavigationNotice('Peran Anda tidak memiliki akses ke modul Customer Service.');
                      return;
                    }
                    setCsInitialStatus(null);
                    setPendingCsFilters({ ticketId: entityId, resetFilters: true });
                    setCurrentTab('cs');
                  } else if (entityType === 'customers') {
                    if (!perms.includes('customer:view_all') && !perms.includes('customer:view_assigned_scope') && !perms.includes('customer:view_cs_scope')) {
                      setNavigationNotice('Peran Anda tidak memiliki akses ke modul Pelanggan.');
                      return;
                    }
                    setPendingCustomerFilters(null);
                    setPendingCustomerId(entityId);
                    setCurrentTab('customers');
                  } else if (entityType === 'users') {
                    if (!perms.includes('system:admin')) {
                      setNavigationNotice('Hanya Master Admin yang dapat membuka Manajemen Pengguna.');
                      return;
                    }
                    setPendingUserId(entityId);
                    setCurrentTab('users');
                  } else if (entityType === 'profile') {
                    setPendingProfileSubTab('overview');
                    setCurrentTab('profile');
                  } else if (entityType === 'master') {
                    setCurrentTab('master');
                  }
                }}
              />
            </div>
          )}
          {currentTab === 'workflow' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              <WorkflowFlowchartView
                profile={profile}
                onNavigateToTab={(tab) => {
                  setNavigationNotice(null);
                  setCurrentTab(tab);
                }}
              />
            </div>
          )}
          {currentTab === 'profile' && (
            <div className="px-3.5 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
              <ProfileView
                profile={profile}
                initialSubTab={pendingProfileSubTab}
                onClearInitialSubTab={clearPendingProfileSubTab}
                onProfileUpdated={(updated) =>
                  setProfile((prev) =>
                    prev
                      ? { ...prev, name: updated.name, avatarUrl: updated.avatarUrl }
                      : prev
                  )
                }
              />
            </div>
          )}
        </main>
      </div>

      {/* Role-Aware Floating AI Assistant */}
      <AssistantWidget profile={profile} />
    </div>
  );
}
