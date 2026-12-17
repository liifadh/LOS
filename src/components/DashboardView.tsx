// src/components/DashboardView.tsx
import React, { useEffect, useState } from 'react';
import { 
  AuthProfile, 
  ManagementDashboardData, 
  MarketingDashboardData, 
  AdminLeadsDashboardData, 
  CSDashboardData 
} from '../types.ts';
import { fetchApi } from '../lib/api.ts';
import { normalizeWhatsApp } from '../lib/phone.ts';
import { formatCSCategory, formatCSStatus, formatPipelineStage, formatRoleLabel } from '../lib/labels.ts';
import { 
  Target, 
  TrendingUp, 
  Users, 
  ReceiptText, 
  Clock, 
  AlertTriangle, 
  CheckCircle2, 
  Calendar, 
  RefreshCw, 
  ArrowUpRight, 
  Activity,
  Layers,
  HelpCircle,
  Headphones,
  CheckCircle,
  FileText,
  Lock,
  BarChart3
} from 'lucide-react';

interface DashboardViewProps {
  profile: AuthProfile;
  onNavigateToTab?: (tab: any, params?: any) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ profile, onNavigateToTab }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statsData, setStatsData] = useState<any>(null);

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(val || 0);
  };

  const loadStats = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchApi<{ role: string; data: any }>('/api/dashboard/stats');
      setStatsData(response.data);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat data statistik dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, [profile.roleId, profile.id]);

  if (loading) {
    return (
      <div className="space-y-7">
        <div className="flex items-center justify-between">
          <div className="space-y-2.5">
            <div className="h-6 w-48 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-4 w-72 bg-slate-100/80 dark:bg-slate-800/60 rounded animate-pulse" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200">
        <div className="flex items-center gap-3">
          <AlertTriangle className="w-6 h-6 text-rose-600 dark:text-rose-400" />
          <div className="text-base font-semibold">Gagal Memuat Dashboard</div>
        </div>
        <p className="mt-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>
        <button
          type="button"
          onClick={loadStats}
          className="mt-4 px-4 py-2 rounded-lg bg-rose-100 dark:bg-rose-900/60 hover:bg-rose-200 dark:hover:bg-rose-900 text-rose-800 dark:text-rose-100 text-xs font-semibold transition cursor-pointer"
        >
          Coba Muat Ulang
        </button>
      </div>
    );
  }

  // Render role-specific dashboard views
  const isExecutive = ['MANAGEMENT', 'SUPERVISOR', 'MASTER_ADMIN'].includes(profile.roleId);
  const isMarketing = profile.roleId === 'MARKETING';
  const isAdminLeads = profile.roleId === 'ADMIN_LEADS';
  const isCustomerService = profile.roleId === 'CUSTOMER_SERVICE';

  return (
    <div className="space-y-7">
      {/* Top Welcome Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Selamat Datang, {profile.name}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Ringkasan operasional dan komersial terkini berdasarkan peran <span className="text-blue-600 dark:text-blue-400 font-semibold">{formatRoleLabel(profile.roleId) || profile.roleName}</span>.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={loadStats}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 sm:h-9 px-3.5 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 border border-slate-300 dark:border-slate-700 transition cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Perbarui Data</span>
          </button>
        </div>
      </div>

      {/* 1. MANAGEMENT / SUPERVISOR / MASTER ADMIN VIEW */}
      {isExecutive && statsData && (
        <ManagementDashboardView
          data={statsData as ManagementDashboardData}
          formatRupiah={formatRupiah}
          onNavigateToTab={onNavigateToTab}
          isSupervisor={profile.roleId === 'SUPERVISOR'}
          canApproveAttribution={['SUPERVISOR', 'MASTER_ADMIN'].includes(profile.roleId)}
        />
      )}

      {/* 2. MARKETING VIEW */}
      {isMarketing && statsData && (
        <MarketingDashboardView data={statsData as MarketingDashboardData} formatRupiah={formatRupiah} onNavigateToTab={onNavigateToTab} />
      )}

      {/* 3. ADMIN LEADS VIEW */}
      {isAdminLeads && statsData && (
        <AdminLeadsDashboardView
          data={statsData as AdminLeadsDashboardData}
          onNavigateToTab={onNavigateToTab}
        />
      )}

      {/* 4. CUSTOMER SERVICE VIEW */}
      {isCustomerService && statsData && (
        <CSDashboardView data={statsData as CSDashboardData} onNavigateToTab={onNavigateToTab} />
      )}
    </div>
  );
};

// ==========================================
// SUB-VIEW: MANAGEMENT / SUPERVISOR
// ==========================================
interface ManagementProps {
  data: ManagementDashboardData;
  formatRupiah: (val: number) => string;
  onNavigateToTab?: (tab: any, params?: any) => void;
  isSupervisor?: boolean;
  canApproveAttribution?: boolean;
}

const handleCardKeyDown = (e: React.KeyboardEvent, action: () => void) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    action();
  }
};

const ManagementDashboardView: React.FC<ManagementProps> = ({
  data,
  formatRupiah,
  onNavigateToTab,
  isSupervisor,
  canApproveAttribution,
}) => {
  return (
    <div className="space-y-8">
      {/* Pending Special Attribution Alert */}
      {canApproveAttribution && (data.pendingAttributionCount || 0) > 0 && (
        <button
          type="button"
          onClick={() => onNavigateToTab?.('bookings', { attributionStatus: 'SPECIAL_PENDING' })}
          className="w-full text-left p-4 sm:p-5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 hover:border-amber-400 dark:hover:border-amber-600 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 transition cursor-pointer group"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-100">
                {data.pendingAttributionCount} Booking Menunggu Persetujuan Atribusi Khusus
              </div>
              <div className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                Terdapat pengajuan kolaborasi multi-marketing yang memerlukan peninjauan Supervisor atau Master Admin.
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/70 text-amber-800 dark:text-amber-100 text-xs font-semibold shrink-0 self-start sm:self-center group-hover:underline">
            <span>Tinjau Booking</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </button>
      )}
      {/* KPI Cards Row 1: Leads & Closing */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
        {/* Total Lead */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateToTab?.('leads', { resetFilters: true })}
          onKeyDown={(e) => handleCardKeyDown(e, () => onNavigateToTab?.('leads', { resetFilters: true }))}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk melihat seluruh lead masuk"
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Total Lead Masuk</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-blue-600 dark:text-blue-400 transition" />
                <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {data.totalLeads?.toLocaleString('id-ID') || 0}
            </div>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigateToTab?.('leads', { closingStatus: 'ACTIVE' });
              }}
              className="text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer text-left tabular-nums"
              title="Filter khusus lead aktif dalam pipeline"
            >
              {data.activeLeads || 0} lead aktif dalam pipeline
            </button>
          </div>
        </div>

        {/* Prospek */}
        <button
          type="button"
          onClick={() => onNavigateToTab?.('leads', { closingStatus: 'PROSPECTS' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk melihat lead tahap Peluang, Penawaran, & Negosiasi"
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Prospek Terkualifikasi</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-amber-600 dark:text-amber-400 transition" />
                <Activity className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {data.prospects?.toLocaleString('id-ID') || 0}
            </div>
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            Tahap Peluang, Penawaran, &amp; Negosiasi
          </div>
        </button>

        {/* Closing (Closed Won) */}
        <button
          type="button"
          onClick={() => onNavigateToTab?.('leads', { closingStatus: 'CLOSED_WON' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk melihat lead yang berhasil closing"
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Closing Berhasil</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-emerald-600 dark:text-emerald-400 transition" />
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {data.closedWon?.toLocaleString('id-ID') || 0}
            </div>
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            Dihitung dari booking aktif (tidak dibatalkan)
          </div>
        </button>

        {/* Conversion Rate */}
        <button
          type="button"
          onClick={() => onNavigateToTab?.('leads', { closingStatus: 'CLOSED_WON' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk meninjau lead penyumbang konversi closing"
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Rasio Konversi</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-teal-600 dark:text-teal-400 transition" />
                <TrendingUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {data.conversionRate || 0}%
            </div>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Rasio Closing terhadap Total Lead
          </div>
        </button>
      </div>

      {/* Commercial Revenue & Customer Classification Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6">
        {/* Booked Value */}
        <button
          type="button"
          onClick={() => onNavigateToTab?.('bookings', { resetFilters: true })}
          className="text-left xl:col-span-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600/70 rounded-xl p-5 sm:p-6 shadow-xs flex flex-col justify-between h-full cursor-pointer transition group"
          title="Klik untuk membuka daftar transaksi booking"
        >
          <div>
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Total Nilai Booking</span>
              <ReceiptText className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>
            <div className="mt-4 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums break-words">
              {formatRupiah(data.totalBookedValue)}
            </div>
            <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Akumulasi nilai transaksi unik berstatus aktif (tidak dihitung ganda pada lead berelasi).
            </p>
          </div>
          <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between text-xs text-slate-500 dark:text-slate-400 w-full gap-2">
            <span className="tabular-nums">Rata-rata Deal: <strong className="text-slate-800 dark:text-slate-200">{formatRupiah(data.averageDealValue || 0)}</strong></span>
            <span className="text-blue-600 dark:text-blue-400 group-hover:underline flex items-center gap-1 font-medium shrink-0">
              <span>Kelola Transaksi</span>
              <ArrowUpRight className="w-3 h-3" />
            </span>
          </div>
        </button>

        {/* Customer Classification: NEW vs REPEAT */}
        <div className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs flex flex-col justify-between h-full">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Klasifikasi Pelanggan Transaksional</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Dihitung otomatis dari riwayat transaksi valid pelanggan</p>
            </div>
            {onNavigateToTab ? (
              <button
                type="button"
                onClick={() => onNavigateToTab('customers', { resetFilters: true })}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                title="Lihat seluruh daftar pelanggan"
              >
                <Users className="w-4 h-4" />
                <span className="hidden sm:inline">Semua Pelanggan</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            ) : (
              <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mt-1">
            <button
              type="button"
              onClick={() => onNavigateToTab?.('customers', { classification: 'NEW' })}
              className="text-left p-5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 cursor-pointer transition group flex flex-col justify-between h-full"
              title="Klik untuk melihat daftar pelanggan baru (tepat 1 transaksi booking valid)"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400">Pelanggan Baru (Akuisisi Baru)</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-blue-500/50 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition shrink-0" />
              </div>
              <div className="mt-2.5 text-3xl font-black text-slate-900 dark:text-white tabular-nums">
                {data.newCustomers?.toLocaleString('id-ID') || 0}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Memiliki tepat 1 transaksi booking valid
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToTab?.('customers', { classification: 'REPEAT' })}
              className="text-left p-5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600/70 cursor-pointer transition group flex flex-col justify-between h-full"
              title="Klik untuk melihat daftar pelanggan berulang (> 1 transaksi booking valid)"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Pelanggan Berulang (Pelanggan Setia)</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500/50 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition shrink-0" />
              </div>
              <div className="mt-2.5 text-3xl font-black text-slate-900 dark:text-white tabular-nums">
                {data.repeatCustomers?.toLocaleString('id-ID') || 0}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Memiliki &gt; 1 transaksi booking valid
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Pipeline Breakdown & Lead Sources */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6">
        {/* Pipeline Summary */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Distribusi Pipeline Tahapan Lead</h3>
            {onNavigateToTab ? (
              <button
                type="button"
                onClick={() => onNavigateToTab('leads', { resetFilters: true })}
                className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer shrink-0"
                title="Lihat semua tahapan lead"
              >
                <Layers className="w-4 h-4" />
              </button>
            ) : (
              <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            )}
          </div>
          <div className="space-y-2">
            {data.pipelineSummary?.map((ps) => {
              const maxCount = Math.max(...(data.pipelineSummary.map((p) => p.count) || [1]), 1);
              const pct = Math.round((ps.count / (data.totalLeads || 1)) * 100);
              return (
                <button
                  key={ps.code}
                  type="button"
                  onClick={() => onNavigateToTab?.('leads', { pipelineStage: ps.code })}
                  className="w-full text-left space-y-2 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer group"
                  title={`Klik untuk memfilter lead pada tahap ${ps.name || formatPipelineStage(ps.code)}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5">
                      <span>{ps.name || formatPipelineStage(ps.code)}</span>
                      <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                      {ps.count} Lead ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 group-hover:bg-blue-500 rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(100, Math.max(4, (ps.count / maxCount) * 100))}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Lead Source Summary */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Sumber Akuisisi Lead Terbanyak</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Atribusi</span>
          </div>
          <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
            {data.sourceSummary?.slice(0, 6).map((src) => (
              <button
                key={src.sourceId || src.source_name}
                type="button"
                onClick={() =>
                  onNavigateToTab?.('leads', src.sourceId ? { sourceId: src.sourceId } : { resetFilters: true })
                }
                className="w-full flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 hover:border-blue-400 dark:hover:border-blue-600/70 hover:bg-slate-100/80 dark:hover:bg-slate-900 text-xs transition cursor-pointer group"
                title={`Klik untuk melihat daftar lead dari sumber ${src.source_name}`}
              >
                <span className="font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5 min-w-0">
                  <span className="truncate">{src.source_name}</span>
                  <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </span>
                <span className="px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold border border-blue-200 dark:border-blue-800/60 tabular-nums whitespace-nowrap shrink-0">
                  {src.count} Lead
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Marketing Performance & Closing Attribution Table */}
      {data.marketingPerformance && data.marketingPerformance.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Laporan Performa &amp; Atribusi Closing Marketing</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Revenue &amp; closing dihitung 1x per transaksi unik berdasarkan Closing Owner (tidak dihitung ganda pada lead berelasi).
              </p>
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
              {data.marketingPerformance.length} Marketing Aktif
            </span>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden space-y-2.5">
            {data.marketingPerformance.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onNavigateToTab?.('bookings', { closingOwnerId: m.id })}
                className="w-full text-left p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 transition cursor-pointer space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {m.name}
                    </div>
                    {(m.department || m.jobTitle) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {m.department || m.jobTitle}
                      </div>
                    )}
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px]">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Lead / Closing</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {m.totalLeads} / <span className="text-emerald-600 dark:text-emerald-400">{m.totalClosing}</span> ({m.conversionRate}%)
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500 dark:text-slate-400">Revenue</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {formatRupiah(m.totalRevenue)}
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 pr-2.5 font-semibold">Marketing</th>
                  <th className="py-3 px-2.5 font-semibold text-right whitespace-nowrap">Total Lead</th>
                  <th className="py-3 px-2.5 font-semibold text-right whitespace-nowrap">Total Closing</th>
                  <th className="py-3 px-2.5 font-semibold text-right whitespace-nowrap">Konversi</th>
                  <th className="py-3 px-2.5 font-semibold text-right whitespace-nowrap">Revenue</th>
                  <th className="py-3 pl-2.5 font-semibold text-right whitespace-nowrap">Rata-rata Deal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {data.marketingPerformance.map((m) => (
                  <tr
                    key={m.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigateToTab?.('bookings', { closingOwnerId: m.id })}
                    onKeyDown={(e) => handleCardKeyDown(e, () => onNavigateToTab?.('bookings', { closingOwnerId: m.id }))}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition group"
                    title={`Klik untuk melihat transaksi closing atas nama ${m.name}`}
                  >
                    <td className="py-3 pr-2.5 font-medium text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{m.name}</span>
                        <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                      {(m.department || m.jobTitle) && (
                        <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                          {m.department || m.jobTitle}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {m.totalLeads}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {m.totalClosing}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {m.conversionRate}%
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatRupiah(m.totalRevenue)}
                    </td>
                    <td className="py-3 pl-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatRupiah(m.averageDealValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Supervisor Operational Oversight Panel */}
      {isSupervisor && data.operationalOversight && (
        <div className="space-y-6 pt-2">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Pengawasan Operasional &amp; SLA Tim Sales</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pantauan lead belum teralokasi, keterlambatan tindak lanjut, dan distribusi beban tim marketing
                </p>
              </div>
              {onNavigateToTab && (
                <button
                  type="button"
                  onClick={() => onNavigateToTab('leads', { resetFilters: true })}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap self-start sm:self-center"
                >
                  <span>Kelola Alokasi Lead</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
              <button
                type="button"
                onClick={() => onNavigateToTab?.('leads', { assignedTo: 'UNASSIGNED' })}
                className="text-left p-5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 hover:border-amber-400 dark:hover:border-amber-600 transition cursor-pointer group flex flex-col justify-between h-full"
                title="Klik untuk membuka lead yang belum ditugaskan"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">Lead Belum Ditugaskan</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-amber-600/60 group-hover:text-amber-600 dark:group-hover:text-amber-300 transition shrink-0" />
                  </div>
                  <div className="mt-2.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {data.operationalOversight.unassignedLeads}
                  </div>
                </div>
                <div className="text-[11px] text-amber-700/80 dark:text-amber-300/80 mt-2.5">Siap dialokasikan ke sales</div>
              </button>

              <div
                role="button"
                tabIndex={0}
                onClick={() => onNavigateToTab?.('leads', { slaStatus: 'OVERDUE' })}
                onKeyDown={(e) => handleCardKeyDown(e, () => onNavigateToTab?.('leads', { slaStatus: 'OVERDUE' }))}
                className="text-left p-5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 hover:border-rose-400 dark:hover:border-rose-600 transition cursor-pointer group flex flex-col justify-between h-full"
                title="Klik untuk membuka lead dengan batas waktu respon terlewat (> 4 Jam)"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">Batas Waktu Respon Terlewat (&gt; 4 Jam)</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-rose-600/60 group-hover:text-rose-600 dark:group-hover:text-rose-300 transition shrink-0" />
                  </div>
                  <div className="mt-2.5 text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                    {data.operationalOversight.slaMonitoring.breached}
                  </div>
                </div>
                <div className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-2.5 flex flex-wrap items-center gap-1 tabular-nums">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigateToTab?.('leads', { slaStatus: 'DUE_SOON' });
                    }}
                    className="hover:underline cursor-pointer"
                  >
                    Mendekati Batas: {data.operationalOversight.slaMonitoring.warning}
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigateToTab?.('leads', { slaStatus: 'PENDING_ON_TIME' });
                    }}
                    className="hover:underline cursor-pointer"
                  >
                    Normal: {data.operationalOversight.slaMonitoring.ok}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigateToTab?.('leads', { followUpStatus: 'DUE_TODAY' })}
                className="text-left p-5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 hover:border-blue-400 dark:hover:border-blue-600 transition cursor-pointer group flex flex-col justify-between h-full"
                title="Klik untuk membuka lead dengan tindak lanjut jatuh tempo hari ini"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">Tindak Lanjut Jatuh Tempo Hari Ini</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-blue-600/60 group-hover:text-blue-600 dark:group-hover:text-blue-300 transition shrink-0" />
                  </div>
                  <div className="mt-2.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {data.operationalOversight.followUpDueToday}
                  </div>
                </div>
                <div className="text-[11px] text-blue-700/80 dark:text-blue-300/80 mt-2.5">Jadwal tindak lanjut hari ini</div>
              </button>

              <button
                type="button"
                onClick={() => onNavigateToTab?.('leads', { followUpStatus: 'OVERDUE' })}
                className="text-left p-5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 hover:border-rose-400 dark:hover:border-rose-600 transition cursor-pointer group flex flex-col justify-between h-full"
                title="Klik untuk membuka lead dengan tindak lanjut terlambat"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">Tindak Lanjut Terlambat</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-rose-600/60 group-hover:text-rose-600 dark:group-hover:text-rose-300 transition shrink-0" />
                  </div>
                  <div className="mt-2.5 text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                    {data.operationalOversight.followUpOverdue}
                  </div>
                </div>
                <div className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-2.5">Melewati tanggal jatuh tempo</div>
              </button>
            </div>

            {/* Team Workload Table */}
            <div className="pt-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                Distribusi Beban Tim Marketing Aktif
              </h4>
              {data.operationalOversight.teamWorkload && data.operationalOversight.teamWorkload.length > 0 ? (
                <>
                  <div className="md:hidden space-y-2.5">
                    {data.operationalOversight.teamWorkload.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => onNavigateToTab?.('leads', { assignedTo: member.id })}
                        className="w-full text-left p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-blue-400 transition cursor-pointer space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{member.name}</div>
                            {(member.department || member.jobTitle) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {member.department || member.jobTitle}
                              </div>
                            )}
                          </div>
                          <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        </div>
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px] tabular-nums">
                          <div>
                            <div className="text-slate-500 dark:text-slate-400">Aktif</div>
                            <div className="font-mono font-semibold text-slate-900 dark:text-white">{member.activeLeads}</div>
                          </div>
                          <div>
                            <div className="text-slate-500 dark:text-slate-400">Closing</div>
                            <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">{member.closedWon}</div>
                          </div>
                          <div className="text-right">
                            <div className="text-slate-500 dark:text-slate-400">Terlambat</div>
                            <div className={`font-mono font-semibold ${member.overdueFollowUps > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                              {member.overdueFollowUps}
                            </div>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <th className="py-3 pr-3 font-semibold">Nama Marketing</th>
                          <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Lead Aktif</th>
                          <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Closing Berhasil</th>
                          <th className="py-3 pl-3 font-semibold text-right whitespace-nowrap">Tindak Lanjut Terlambat</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                        {data.operationalOversight.teamWorkload.map((member) => (
                          <tr
                            key={member.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => onNavigateToTab?.('leads', { assignedTo: member.id })}
                            onKeyDown={(e) => handleCardKeyDown(e, () => onNavigateToTab?.('leads', { assignedTo: member.id }))}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition group"
                            title={`Klik untuk melihat lead yang ditangani oleh ${member.name}`}
                          >
                            <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                              <span className="inline-flex items-center gap-1.5">
                                <span>{member.name}</span>
                                <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                              </span>
                              {(member.department || member.jobTitle) && (
                                <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                                  {member.department || member.jobTitle}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{member.activeLeads}</td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{member.closedWon}</td>
                            <td className="py-3 pl-3 text-right font-mono tabular-nums">
                              <span className={member.overdueFollowUps > 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                                {member.overdueFollowUps}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada pengguna Marketing aktif terdaftar.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// SUB-VIEW: MARKETING
// ==========================================
interface MarketingProps {
  data: MarketingDashboardData;
  formatRupiah: (val: number) => string;
  onNavigateToTab?: (tab: any, params?: any) => void;
}

const MarketingDashboardView: React.FC<MarketingProps> = ({ data, formatRupiah, onNavigateToTab }) => {
  return (
    <div className="space-y-7">
      {/* Quick Alerts for Follow-up SLA */}
      {(data.followUpOverdue > 0 || data.followUpDueToday > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <button
            type="button"
            onClick={() => onNavigateToTab?.('leads', { followUpStatus: 'DUE_TODAY' })}
            className="text-left p-5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 hover:border-amber-400 dark:hover:border-amber-600 flex items-center justify-between gap-3 cursor-pointer transition group"
            title="Klik untuk membuka lead dengan tindak lanjut jatuh tempo hari ini"
          >
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1">
                  <span>Tindak Lanjut Jatuh Tempo Hari Ini</span>
                  <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-xs text-amber-700/80 dark:text-amber-300/80 mt-0.5">Perlu tindak lanjut komunikasi segera</div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-100 font-bold text-sm tabular-nums shrink-0">
              {data.followUpDueToday}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateToTab?.('leads', { followUpStatus: 'OVERDUE' })}
            className="text-left p-5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 hover:border-rose-400 dark:hover:border-rose-600 flex items-center justify-between gap-3 cursor-pointer transition group"
            title="Klik untuk membuka lead dengan tindak lanjut terlambat"
          >
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-1">
                  <span>Tindak Lanjut Terlambat</span>
                  <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-xs text-rose-700/80 dark:text-rose-300/80 mt-0.5">Melewati jadwal tanpa penyelesaian</div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-100 font-bold text-sm tabular-nums shrink-0">
              {data.followUpOverdue}
            </span>
          </button>
        </div>
      )}

      {/* KPI Cards: Assigned Company Leads Performance */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Kinerja Lead Penugasan Perusahaan
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Tidak termasuk Prospek Mandiri pribadi
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {/* Assigned Leads */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => onNavigateToTab?.('leads', { resetFilters: true })}
            onKeyDown={(e) => handleCardKeyDown(e, () => onNavigateToTab?.('leads', { resetFilters: true }))}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
            title="Klik untuk melihat seluruh lead yang ditugaskan kepada Anda"
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Lead Penugasan</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-blue-600 dark:text-blue-400 transition" />
                  <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                </div>
              </div>
              <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {data.myAssignedLeads || 0}
              </div>
            </div>
            <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateToTab?.('leads', { closingStatus: 'ACTIVE' });
                }}
                className="text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer text-left tabular-nums"
                title="Filter lead aktif saya"
              >
                {data.myActiveLeads || 0} aktif dalam prospek penugasan
              </button>
            </div>
          </div>

          {/* Closing Penugasan */}
          <button
            type="button"
            onClick={() => onNavigateToTab?.('bookings', { resetFilters: true })}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
            title="Klik untuk melihat daftar transaksi closing penugasan Anda"
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Closing Penugasan</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-emerald-600 dark:text-emerald-400 transition" />
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
              </div>
              <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {data.myClosedWon || 0}
              </div>
            </div>
            <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
              Transaksi valid dari lead penugasan
            </div>
          </button>

          {/* Conversion Rate Penugasan */}
          <button
            type="button"
            onClick={() => onNavigateToTab?.('leads', { closingStatus: 'CLOSED_WON' })}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
            title="Klik untuk meninjau lead closing Anda"
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Tingkat Konversi</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-teal-600 dark:text-teal-400 transition" />
                  <TrendingUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                </div>
              </div>
              <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {data.conversionRate || 0}%
              </div>
            </div>
            <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
              Closing Penugasan / Total Lead Penugasan
            </div>
          </button>
        </div>
      </div>

      {/* KPI Row 2: Revenue & Average Deal Value */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {/* Booked Value Penugasan */}
        <button
          type="button"
          onClick={() => onNavigateToTab?.('bookings', { resetFilters: true })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk membuka daftar booking Anda"
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Revenue Closing Penugasan</span>
              <ReceiptText className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>
            <div className="mt-3 text-xl sm:text-2xl lg:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums break-words">
              {formatRupiah(data.myBookedValue)}
            </div>
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 w-full">
            <span>Dihitung 1x per transaksi unik sesuai Closing Owner</span>
            {onNavigateToTab && (
              <span className="text-blue-600 dark:text-blue-400 text-[11px] inline-flex items-center gap-0.5 group-hover:underline whitespace-nowrap font-medium shrink-0">
                <span>Lihat Booking</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            )}
          </div>
        </button>

        {/* Average Deal Value Penugasan */}
        <button
          type="button"
          onClick={() => onNavigateToTab?.('bookings', { resetFilters: true })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk membuka daftar booking Anda"
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Rata-rata Nilai Deal (Penugasan)</span>
              <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            </div>
            <div className="mt-3 text-xl sm:text-2xl lg:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums break-words">
              {formatRupiah(data.myAverageDealValue || 0)}
            </div>
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            Total Revenue Penugasan / Jumlah Closing Penugasan
          </div>
        </button>
      </div>

      {/* Private Self-Sourced Leads Summary */}
      {data.personalSelfSourced && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-700 dark:text-purple-400">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Prospek Mandiri Pribadi (Terpisah dari Data Publik)</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hanya terlihat oleh Anda. Lead mandiri dan closing turunannya tidak muncul di Master Admin maupun laporan perusahaan.
              </p>
            </div>
            {onNavigateToTab && (
              <button
                type="button"
                onClick={() => onNavigateToTab('my_personal_performance')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Buka Performa Pribadi</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-y-4 sm:gap-x-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="lg:pr-4 lg:border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Lead Mandiri</div>
              <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {data.personalSelfSourced.totalLeads}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {data.personalSelfSourced.activeLeads} aktif
              </div>
            </div>

            <div className="lg:pr-4 lg:border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Closing Mandiri</div>
              <div className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {data.personalSelfSourced.closedWon}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Transaksi pribadi</div>
            </div>

            <div className="lg:pr-4 lg:border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Konversi Mandiri</div>
              <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {data.personalSelfSourced.conversionRate}%
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Closing / Total</div>
            </div>

            <div className="lg:pr-4 lg:border-r border-slate-200 dark:border-slate-800 col-span-2 lg:col-span-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Nominal Closing</div>
              <div className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums break-words">
                {formatRupiah(data.personalSelfSourced.bookedValue)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Revenue pribadi</div>
            </div>

            <div className="col-span-2 lg:col-span-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Rata-rata Deal</div>
              <div className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums break-words">
                {formatRupiah(data.personalSelfSourced.averageDealValue)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Per transaksi mandiri</div>
            </div>
          </div>
        </div>
      )}

      {/* Personal Pipeline Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Pipeline Penugasan Perusahaan</h3>
          {onNavigateToTab && (
            <button
              type="button"
              onClick={() => onNavigateToTab('leads', { resetFilters: true })}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>Semua Lead Saya</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-5">
          {data.pipelineSummary?.map((ps) => (
            <button
              key={ps.code}
              type="button"
              onClick={() => onNavigateToTab?.('leads', { pipelineStage: ps.code })}
              className="text-left p-3.5 sm:p-5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 transition cursor-pointer group flex flex-col justify-between h-full"
              title={`Klik untuk membuka lead tahap ${ps.name || formatPipelineStage(ps.code)}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {ps.name || formatPipelineStage(ps.code)}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-blue-600 dark:text-blue-400 transition shrink-0" />
              </div>
              <div className="mt-2.5 text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{ps.count}</div>
              <div className="mt-1.5 text-[10px] text-slate-500 uppercase tracking-wider tabular-nums">Tahap {ps.stageOrder}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

// ==========================================
// SUB-VIEW: ADMIN LEADS
// ==========================================
interface AdminLeadsProps {
  data: AdminLeadsDashboardData;
  onNavigateToTab?: (tab: any, params?: any) => void;
}

const AdminLeadsDashboardView: React.FC<AdminLeadsProps> = ({ data, onNavigateToTab }) => {
  return (
    <div className="space-y-7">
      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <button
          type="button"
          onClick={() => onNavigateToTab?.('leads', { resetFilters: true })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk membuka seluruh lead di sistem"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Semua Lead Sistem</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-blue-600 dark:text-blue-400 transition shrink-0" />
            </div>
            <div className="mt-3 text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">{data.totalLeads || 0}</div>
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">Total volume masuk</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToTab?.('leads', { assignedTo: 'UNASSIGNED' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk memfilter lead yang belum ditugaskan"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">Belum Ditugaskan</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-amber-600 dark:text-amber-400 transition shrink-0" />
            </div>
            <div className="mt-3 text-3xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">{data.unassignedLeads || 0}</div>
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">Menunggu kualifikasi &amp; alokasi sales</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToTab?.('leads', { assignedTo: 'ASSIGNED' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600/70 rounded-xl p-5 sm:p-6 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full"
          title="Klik untuk memfilter lead yang sudah ditugaskan ke marketing"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">Sudah Ditugaskan</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-blue-600 dark:text-blue-400 transition shrink-0" />
            </div>
            <div className="mt-3 text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">{data.assignedLeads || 0}</div>
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">Sedang ditangani oleh tim marketing</div>
        </button>
      </div>

      {/* SLA Monitoring Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-xs">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-5 flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <span>Pantauan Kecepatan Respon Awal</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <button
            type="button"
            onClick={() => onNavigateToTab?.('leads', { slaStatus: 'PENDING_ON_TIME' })}
            className="text-left p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 hover:border-emerald-400 dark:hover:border-emerald-600 transition cursor-pointer group flex flex-col justify-between h-full"
            title="Klik untuk membuka lead dengan respon normal (<= 2 jam)"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Respon Normal (&le; 2 Jam)</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600/50 group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition shrink-0" />
              </div>
              <div className="mt-2.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{data.slaMonitoring?.ok || 0} Lead</div>
            </div>
            <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-2.5">Dalam standar respon optimal</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateToTab?.('leads', { slaStatus: 'DUE_SOON' })}
            className="text-left p-5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 hover:border-amber-400 dark:hover:border-amber-600 transition cursor-pointer group flex flex-col justify-between h-full"
            title="Klik untuk membuka lead dengan peringatan respon (2 - 4 jam)"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">Peringatan Respon (2 - 4 Jam)</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-amber-600/50 group-hover:text-amber-600 dark:group-hover:text-amber-300 transition shrink-0" />
              </div>
              <div className="mt-2.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{data.slaMonitoring?.warning || 0} Lead</div>
            </div>
            <div className="text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-2.5">Perlu segera dihubungi tim sales</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateToTab?.('leads', { slaStatus: 'OVERDUE' })}
            className="text-left p-5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 hover:border-rose-400 dark:hover:border-rose-600 transition cursor-pointer group flex flex-col justify-between h-full"
            title="Klik untuk membuka lead dengan respon melewati batas (> 4 jam)"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">Respon Melewati Batas (&gt; 4 Jam)</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-rose-600/50 group-hover:text-rose-600 dark:group-hover:text-rose-300 transition shrink-0" />
              </div>
              <div className="mt-2.5 text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">{data.slaMonitoring?.breached || 0} Lead</div>
            </div>
            <div className="text-[11px] text-rose-700/80 dark:text-rose-400/80 mt-2.5">Terjadi keterlambatan respon</div>
          </button>
        </div>
      </div>

      {/* Recent Unassigned Leads List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Antrean Lead Baru yang Belum Ditugaskan</h3>
          {onNavigateToTab ? (
            <button
              type="button"
              onClick={() => onNavigateToTab('leads', { assignedTo: 'UNASSIGNED' })}
              className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400 font-medium hover:underline cursor-pointer whitespace-nowrap"
            >
              <span>Prioritas Alokasi</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span className="text-xs text-amber-600 dark:text-amber-400 font-medium whitespace-nowrap">Prioritas Alokasi</span>
          )}
        </div>
        {data.recentUnassigned && data.recentUnassigned.length > 0 ? (
          <>
            <div className="md:hidden space-y-2.5">
              {data.recentUnassigned.map((lead) => (
                <div
                  key={lead.id}
                  onClick={() => {
                    if (lead.customerId) {
                      onNavigateToTab?.('customers', { customerId: lead.customerId });
                    }
                  }}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-blue-400 transition cursor-pointer space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {lead.leadNumber && (
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
                            {lead.leadNumber}
                          </span>
                        )}
                        <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {lead.customerName}
                        </span>
                      </div>
                      {lead.customerCompany && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{lead.customerCompany}</div>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums shrink-0">
                      {new Date(lead.createdAt).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">{lead.serviceName}</div>
                  {lead.needDescription && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">{lead.needDescription}</p>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px]">
                    <a
                      href={`https://wa.me/${normalizeWhatsApp(lead.customerWhatsapp)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="font-mono text-emerald-600 dark:text-emerald-400 hover:underline tabular-nums"
                    >
                      {lead.customerWhatsapp}
                    </a>
                    <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400">
                      <span>Detail</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 pr-3 font-semibold">Pelanggan</th>
                    <th className="py-3 px-3 font-semibold">Layanan</th>
                    <th className="py-3 px-3 font-semibold">Kebutuhan</th>
                    <th className="py-3 px-3 font-semibold">WhatsApp</th>
                    <th className="py-3 px-3 font-semibold">Waktu Masuk</th>
                    <th className="py-3 pl-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                  {data.recentUnassigned.map((lead) => (
                    <tr
                      key={lead.id}
                      onClick={() => {
                        if (lead.customerId) {
                          onNavigateToTab?.('customers', { customerId: lead.customerId });
                        }
                      }}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors group"
                      title="Klik untuk membuka detail pelanggan"
                    >
                      <td className="py-3.5 pr-3 font-medium text-slate-900 dark:text-white">
                        <div className="flex items-center gap-1.5">
                          {lead.leadNumber && (
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
                              {lead.leadNumber}
                            </span>
                          )}
                          <span className="group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                            {lead.customerName}
                          </span>
                        </div>
                        {lead.customerCompany && <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{lead.customerCompany}</div>}
                      </td>
                      <td className="py-3.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">{lead.serviceName}</td>
                      <td className="py-3.5 px-3 text-slate-700 dark:text-slate-300 max-w-xs truncate">{lead.needDescription}</td>
                      <td className="py-3.5 px-3 font-mono tabular-nums text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        <a
                          href={`https://wa.me/${normalizeWhatsApp(lead.customerWhatsapp)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline"
                        >
                          {lead.customerWhatsapp}
                        </a>
                      </td>
                      <td className="py-3.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {new Date(lead.createdAt).toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3.5 pl-3 text-right">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 group-hover:underline whitespace-nowrap">
                          <span>Detail</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="py-8 text-center text-xs text-slate-500">
            Tidak ada lead yang tertunda penugasan saat ini. Semua lead telah teralokasi dengan baik.
          </div>
        )}
      </div>
    </div>
  );
};

// ==========================================
// SUB-VIEW: CUSTOMER SERVICE
// ==========================================
interface CSProps {
  data: CSDashboardData;
  onNavigateToTab?: (tab: any, params?: any) => void;
}

const CSDashboardView: React.FC<CSProps> = ({ data, onNavigateToTab }) => {
  return (
    <div className="space-y-7">
      {/* Ticket Status Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4">
        <button
          type="button"
          onClick={() => onNavigateToTab?.('cs', { status: '' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl p-4 sm:p-5 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full min-w-0"
          title="Klik untuk melihat seluruh tiket CS"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Tiket</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300 transition shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">{data.totalTickets || 0}</div>
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">Seluruh tiket layanan CS</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToTab?.('cs', { status: 'NEW' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/50 rounded-xl p-4 sm:p-5 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full min-w-0"
          title="Klik untuk melihat tiket baru"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">Tiket Baru</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-blue-500/40 group-hover:text-blue-500 transition shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl sm:text-3xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">{data.newTickets || 0}</div>
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">Menunggu penanganan</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToTab?.('cs', { status: 'ASSIGNED' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-purple-500/50 rounded-xl p-4 sm:p-5 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full min-w-0"
          title="Klik untuk melihat tiket yang sudah ditugaskan"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400">Ditugaskan</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-purple-500/40 group-hover:text-purple-500 transition shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl sm:text-3xl font-extrabold text-purple-600 dark:text-purple-400 tabular-nums">{data.assignedTickets || 0}</div>
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">Sudah dialokasikan ke petugas</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToTab?.('cs', { status: 'IN_PROGRESS' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500/50 rounded-xl p-4 sm:p-5 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full min-w-0"
          title="Klik untuk melihat tiket yang sedang diproses"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">Dalam Proses</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-amber-500/40 group-hover:text-amber-500 transition shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">{data.inProgressTickets || 0}</div>
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">Sedang ditindaklanjuti</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToTab?.('cs', { status: 'RESOLVED' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 rounded-xl p-4 sm:p-5 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full min-w-0"
          title="Klik untuk melihat tiket yang sudah terselesaikan"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Terselesaikan</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500/40 group-hover:text-emerald-500 transition shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">{data.resolvedTickets || 0}</div>
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">Solusi telah disampaikan</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToTab?.('cs', { status: 'CLOSED' })}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-500 rounded-xl p-4 sm:p-5 shadow-xs cursor-pointer transition group flex flex-col justify-between h-full min-w-0"
          title="Klik untuk melihat tiket yang telah ditutup"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Selesai / Ditutup</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300 transition shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl sm:text-3xl font-extrabold text-slate-700 dark:text-slate-300 tabular-nums">{data.closedTickets || 0}</div>
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">Kasus selesai</div>
        </button>
      </div>

      {/* Service Scope Notice */}
      <div className="p-4 sm:p-5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 flex items-start gap-3.5">
        <Headphones className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <span className="font-semibold text-slate-900 dark:text-white">Cakupan Layanan Customer Service:</span> Khusus melayani tiket layanan non-sales meliputi{' '}
          <span className="text-blue-700 dark:text-blue-300 font-medium">AKAP</span>,{' '}
          <span className="text-blue-700 dark:text-blue-300 font-medium">Hiba Bandara</span>,{' '}
          <span className="text-blue-700 dark:text-blue-300 font-medium">Komplain</span>, dan{' '}
          <span className="text-blue-700 dark:text-blue-300 font-medium">Kehilangan</span>. Layanan penjualan komersial dikelola terpisah oleh tim Sales/Marketing.
        </div>
      </div>

      {/* Category Breakdown & Recent Tickets */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6">
        <div className="xl:col-span-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Distribusi Kategori Tiket CS</h3>
            {onNavigateToTab && (
              <button
                type="button"
                onClick={() => onNavigateToTab('cs', { status: '' })}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>Semua</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="space-y-3">
            {data.categorySummary && data.categorySummary.length > 0 ? (
              data.categorySummary.map((cat) => (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => onNavigateToTab?.('cs', { category: cat.category })}
                  className="w-full flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 hover:border-blue-400 dark:hover:border-blue-600/70 text-xs transition cursor-pointer group"
                  title={`Klik untuk melihat tiket kategori ${formatCSCategory(cat.category)}`}
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5 min-w-0">
                    <span className="truncate">{formatCSCategory(cat.category)}</span>
                    <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold tabular-nums whitespace-nowrap shrink-0">
                    {cat.count} Kasus
                  </span>
                </button>
              ))
            ) : (
              <div className="text-xs text-slate-500 py-4 text-center">Belum ada data kategori</div>
            )}
          </div>
        </div>

        <div className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Tiket Masuk Terbaru</h3>
            {onNavigateToTab && (
              <button
                type="button"
                onClick={() => onNavigateToTab('cs', { status: '' })}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>Kelola Semua Tiket</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>
          {data.recentTickets && data.recentTickets.length > 0 ? (
            <>
              <div className="md:hidden space-y-2.5">
                {data.recentTickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onNavigateToTab?.('cs', { ticketId: t.id })}
                    className="w-full text-left p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-blue-400 transition cursor-pointer space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                        {t.ticketNumber}
                      </span>
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        t.status === 'NEW' ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800' :
                        t.status === 'ASSIGNED' ? 'bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800' :
                        t.status === 'IN_PROGRESS' ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800' :
                        t.status === 'RESOLVED' ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' :
                        'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
                      }`}>
                        {formatCSStatus(t.status)}
                      </span>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">{t.customerName}</div>
                      {t.customerCompany && <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.customerCompany}</div>}
                    </div>
                    <div className="text-[11px] text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">{formatCSCategory(t.category)}</span> — {t.subject}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(t.createdAt).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </button>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-3 pr-3 font-semibold">No. Tiket</th>
                      <th className="py-3 px-3 font-semibold">Pelanggan</th>
                      <th className="py-3 px-3 font-semibold">Kategori / Subjek</th>
                      <th className="py-3 px-3 font-semibold">Status</th>
                      <th className="py-3 pl-3 font-semibold">Waktu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                    {data.recentTickets.map((t) => (
                      <tr
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onNavigateToTab?.('cs', { ticketId: t.id })}
                        onKeyDown={(e) => handleCardKeyDown(e, () => onNavigateToTab?.('cs', { ticketId: t.id }))}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition group"
                        title={`Klik untuk membuka detail tiket ${t.ticketNumber}`}
                      >
                        <td className="py-3 pr-3 font-mono font-bold text-blue-600 dark:text-blue-400 group-hover:underline tabular-nums whitespace-nowrap">
                          {t.ticketNumber}
                        </td>
                        <td className="py-3 px-3 text-slate-900 dark:text-white">
                          <div>{t.customerName}</div>
                          {t.customerCompany && <div className="text-[10px] text-slate-500 dark:text-slate-400">{t.customerCompany}</div>}
                        </td>
                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{formatCSCategory(t.category)}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-xs">{t.subject}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            t.status === 'NEW' ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800' :
                            t.status === 'ASSIGNED' ? 'bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800' :
                            t.status === 'IN_PROGRESS' ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800' :
                            t.status === 'RESOLVED' ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' :
                            'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
                          }`}>
                            {formatCSStatus(t.status)}
                          </span>
                        </td>
                        <td className="py-3 pl-3 text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          {new Date(t.createdAt).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              Belum ada tiket pengaduan masuk.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
