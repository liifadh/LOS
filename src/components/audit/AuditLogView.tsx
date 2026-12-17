// src/components/audit/AuditLogView.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { AuthProfile, AuditLogEntry } from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import {
  formatAuditAction,
  formatAuditEntity,
  formatRoleLabel,
  extractAuditDiffs,
} from '../../lib/labels.ts';
import {
  History,
  RefreshCw,
  Search,
  Filter,
  ArrowRight,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Eye,
  X,
  ShieldCheck,
  UserCheck,
  AlertCircle,
} from 'lucide-react';

interface AuditLogViewProps {
  profile: AuthProfile;
  onNavigateToEntity: (entityType: string, entityId: string) => void;
}

interface AuditApiResponse {
  data: AuditLogEntry[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    canViewAll: boolean;
    userNamesMap: Record<string, string>;
    actors: Array<{ id: string; name: string; roleId: string | null }>;
  };
}

export const AuditLogView: React.FC<AuditLogViewProps> = ({
  profile,
  onNavigateToEntity,
}) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Meta & lookup data
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [canViewAll, setCanViewAll] = useState(false);
  const [userNamesMap, setUserNamesMap] = useState<Record<string, string>>({});
  const [actors, setActors] = useState<Array<{ id: string; name: string; roleId: string | null }>>([]);

  // Filters
  const [scopeCategory, setScopeCategory] = useState<'DATA' | 'AUTH' | 'ALL'>('DATA');
  const [entityFilter, setEntityFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Detail modal
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntry | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('scopeCategory', scopeCategory);
      params.set('page', String(page));
      params.set('limit', '25');
      if (entityFilter) params.set('entity', entityFilter);
      if (actorFilter) params.set('userId', actorFilter);
      if (appliedSearch) params.set('search', appliedSearch);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);

      const res = await fetchApi<AuditApiResponse>(`/api/audit-logs?${params.toString()}`);
      setLogs(res.data || []);
      setTotal(res.meta?.total || 0);
      setTotalPages(res.meta?.totalPages || 1);
      setCanViewAll(Boolean(res.meta?.canViewAll));
      setUserNamesMap(res.meta?.userNamesMap || {});
      setActors(res.meta?.actors || []);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat riwayat log perubahan.');
    } finally {
      setLoading(false);
    }
  }, [scopeCategory, page, entityFilter, actorFilter, appliedSearch, startDate, endDate]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleResetFilters = () => {
    setScopeCategory('DATA');
    setEntityFilter('');
    setActorFilter('');
    setSearchInput('');
    setAppliedSearch('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const formatTimestamp = (ts: string) => {
    try {
      return new Date(ts).toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return ts;
    }
  };

  const getActionBadgeClass = (action: string) => {
    if (
      action.includes('CANCEL') ||
      action.includes('VOID') ||
      action.includes('DEACTIVATED') ||
      action.includes('FAILED') ||
      action.includes('DENIED')
    ) {
      return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
    }
    if (
      action.includes('CREATE') ||
      action.includes('ACTIVATED') ||
      action.includes('PAYMENT')
    ) {
      return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    }
    if (
      action.includes('ASSIGN') ||
      action.includes('OVERRIDE') ||
      action.includes('ROLE')
    ) {
      return 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800';
    }
    if (action.includes('LOGIN') || action.includes('PASSWORD')) {
      return 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    }
    return 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
  };

  const hasActiveFilter =
    scopeCategory !== 'DATA' ||
    Boolean(entityFilter) ||
    Boolean(actorFilter) ||
    Boolean(appliedSearch) ||
    Boolean(startDate) ||
    Boolean(endDate);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5">
            <History className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                Log Perubahan &amp; Aktivitas
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                {canViewAll ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Cakupan: Seluruh Sistem</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>
                      Cakupan:{' '}
                      {profile.roleId === 'CUSTOMER_SERVICE'
                        ? 'Tiket CS & Aktivitas Saya'
                        : 'Lead, Booking & Aktivitas Saya'}
                    </span>
                  </>
                )}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Catatan otomatis setiap perubahan data, perpindahan tahap pipeline, pengalihan penugasan, pembayaran, dan tiket layanan.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition disabled:opacity-50 cursor-pointer w-full sm:w-auto shrink-0 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Segarkan</span>
        </button>
      </div>

      {/* Filters Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col xl:flex-row gap-3">
          <form onSubmit={handleSearchSubmit} className="flex-1 flex gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari nama pengubah, nomor ID (HG-, BK-, CS-), nama pelanggan, atau nilai perubahan..."
                className="w-full h-10 sm:h-9 pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              className="h-10 sm:h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer shrink-0"
            >
              Cari
            </button>
          </form>

          {/* Category segmented toggle */}
          <div className="grid grid-cols-3 sm:inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 w-full sm:w-auto self-start xl:self-auto shrink-0">
            {[
              { id: 'DATA', label: 'Perubahan Data' },
              { id: 'AUTH', label: 'Keamanan & Akun' },
              { id: 'ALL', label: 'Semua Aktivitas' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setScopeCategory(tab.id as 'DATA' | 'AUTH' | 'ALL');
                  setPage(1);
                }}
                className={`px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition cursor-pointer whitespace-nowrap text-center ${
                  scopeCategory === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Modul / Objek Data
            </label>
            <select
              value={entityFilter}
              onChange={(e) => {
                setEntityFilter(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
            >
              <option value="">Semua Modul</option>
              <option value="leads">Prospek Lead</option>
              <option value="lead_relations">Relasi Antar-Lead</option>
              <option value="follow_ups">Tindak Lanjut</option>
              <option value="bookings">Booking &amp; Transaksi</option>
              <option value="payments">Pembayaran</option>
              <option value="customers">Pelanggan</option>
              <option value="cs_tickets">Tiket Customer Service</option>
              <option value="users">Pengguna &amp; Akun</option>
              {canViewAll && <option value="services">Master Layanan</option>}
            </select>
          </div>

          {canViewAll ? (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Diubah Oleh
              </label>
              <select
                value={actorFilter}
                onChange={(e) => {
                  setActorFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              >
                <option value="">Semua Pengguna</option>
                {actors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.roleId ? ` (${formatRoleLabel(a.roleId)})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-end">
              <div className="w-full h-10 sm:h-9 flex items-center px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 truncate">
                Diubah Oleh: Sesuai Cakupan Peran Anda
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Dari Tanggal
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <Filter className="w-3.5 h-3.5" />
            <span>
              Total: <strong className="text-slate-900 dark:text-white tabular-nums">{total}</strong> catatan aktivitas
            </span>
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Content */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 space-y-3">
            <div className="w-7 h-7 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs">Memuat riwayat perubahan data...</p>
          </div>
        ) : logs.length === 0 ? (
          <div className="py-20 px-6 text-center space-y-2">
            <History className="w-10 h-10 text-slate-400 mx-auto opacity-60" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Belum Ada Catatan Aktivitas yang Cocok
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Setiap perubahan data pada Lead, Booking, Pembayaran, Pelanggan, Tiket CS, maupun akun pengguna akan tercatat otomatis di sini.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {logs.map((entry) => {
                const diffs = extractAuditDiffs(entry.oldValue, entry.newValue, userNamesMap);
                const previewDiffs = diffs.slice(0, 2);
                const hasMoreDiffs = diffs.length > 2;
                const canNavigate = Boolean(entry.targetEntityType && entry.targetEntityId);

                return (
                  <div key={entry.id} className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatTimestamp(entry.timestamp)}
                        </div>
                        <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                          {entry.actorName}
                          {entry.actorRoleId && (
                            <span className="ml-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              ({formatRoleLabel(entry.actorRoleId)})
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-semibold border shrink-0 ${getActionBadgeClass(
                          entry.action
                        )}`}
                      >
                        {formatAuditAction(entry.action)}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                      <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 dark:text-slate-500">
                        {formatAuditEntity(entry.entity)}
                      </div>
                      {canNavigate ? (
                        <button
                          type="button"
                          onClick={() =>
                            onNavigateToEntity(entry.targetEntityType!, entry.targetEntityId!)
                          }
                          className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer break-words"
                        >
                          <span>{entry.entityLabel}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </button>
                      ) : (
                        <div className="font-semibold text-slate-800 dark:text-slate-200 break-words">
                          {entry.entityLabel}
                        </div>
                      )}
                      {entry.entitySublabel && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                          {entry.entitySublabel}
                        </div>
                      )}
                    </div>

                    {previewDiffs.length > 0 && (
                      <div className="space-y-1.5">
                        {previewDiffs.map((d) => (
                          <div
                            key={d.key}
                            className="flex flex-wrap items-center gap-1.5 text-[11px] leading-snug"
                          >
                            <span className="font-medium text-slate-500 dark:text-slate-400">
                              {d.label}:
                            </span>
                            {d.oldText !== undefined && d.newText !== undefined ? (
                              <>
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 line-through decoration-rose-400/60 break-words">
                                  {d.oldText}
                                </span>
                                <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold break-words">
                                  {d.newText}
                                </span>
                              </>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium break-words">
                                {d.newText ?? d.oldText ?? '-'}
                              </span>
                            )}
                          </div>
                        ))}
                        {hasMoreDiffs && (
                          <button
                            type="button"
                            onClick={() => setSelectedEntry(entry)}
                            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            +{diffs.length - 2} perubahan lainnya
                          </button>
                        )}
                      </div>
                    )}

                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry(entry)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Lihat Rincian</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-3.5 whitespace-nowrap">Waktu</th>
                    <th className="py-3.5 px-3.5 whitespace-nowrap">Diubah Oleh</th>
                    <th className="py-3.5 px-3.5 whitespace-nowrap">Jenis Aktivitas</th>
                    <th className="py-3.5 px-3.5 whitespace-nowrap">Modul &amp; Objek</th>
                    <th className="py-3.5 px-3.5">Ringkasan Perubahan</th>
                    <th className="py-3.5 px-3.5 text-right whitespace-nowrap sticky right-0 bg-slate-50 dark:bg-slate-950 z-10">Rincian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {logs.map((entry) => {
                    const diffs = extractAuditDiffs(entry.oldValue, entry.newValue, userNamesMap);
                    const previewDiffs = diffs.slice(0, 2);
                    const hasMoreDiffs = diffs.length > 2;
                    const canNavigate = Boolean(entry.targetEntityType && entry.targetEntityId);

                    return (
                      <tr
                        key={entry.id}
                        className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors align-top"
                      >
                        <td className="py-3.5 px-3.5 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatTimestamp(entry.timestamp)}
                        </td>

                        <td className="py-3.5 px-3.5 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {entry.actorName}
                          </div>
                          {entry.actorRoleId && (
                            <span className="inline-block mt-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              {formatRoleLabel(entry.actorRoleId)}
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${getActionBadgeClass(
                              entry.action
                            )}`}
                          >
                            {formatAuditAction(entry.action)}
                          </span>
                        </td>

                        <td className="py-3.5 px-3.5 min-w-[180px]">
                          <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 dark:text-slate-500 mb-0.5">
                            {formatAuditEntity(entry.entity)}
                          </div>
                          {canNavigate ? (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToEntity(entry.targetEntityType!, entry.targetEntityId!)
                              }
                              className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer"
                            >
                              <span>{entry.entityLabel}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </button>
                          ) : (
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {entry.entityLabel}
                            </span>
                          )}
                          {entry.entitySublabel && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[210px]">
                              {entry.entitySublabel}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-3.5 min-w-[220px] max-w-md">
                          {previewDiffs.length === 0 ? (
                            <span className="text-slate-400 dark:text-slate-500 italic text-[11px]">
                              Tercatat di log sistem
                            </span>
                          ) : (
                            <div className="space-y-1.5">
                              {previewDiffs.map((d) => (
                                <div
                                  key={d.key}
                                  className="flex flex-wrap items-center gap-1.5 text-[11px] leading-snug"
                                >
                                  <span className="font-medium text-slate-500 dark:text-slate-400">
                                    {d.label}:
                                  </span>
                                  {d.oldText !== undefined && d.newText !== undefined ? (
                                    <>
                                      <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 line-through decoration-rose-400/60 max-w-[160px] truncate">
                                        {d.oldText}
                                      </span>
                                      <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold max-w-[180px] truncate">
                                        {d.newText}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium max-w-[220px] truncate">
                                      {d.newText ?? d.oldText ?? '-'}
                                    </span>
                                  )}
                                </div>
                              ))}
                              {hasMoreDiffs && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedEntry(entry)}
                                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  +{diffs.length - 2} perubahan lainnya
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-3.5 text-right whitespace-nowrap sticky right-0 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/95 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">
                          <button
                            type="button"
                            onClick={() => setSelectedEntry(entry)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 dark:text-slate-400 text-center sm:text-left">
                Halaman <strong className="text-slate-900 dark:text-white">{page}</strong> dari{' '}
                <strong className="text-slate-900 dark:text-white">{totalPages}</strong> ({total} total catatan)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sebelumnya</span>
                  <span className="sm:hidden">Prev</span>
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <span className="hidden sm:inline">Berikutnya</span>
                  <span className="sm:hidden">Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Audit Detail Modal */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-xl my-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[85dvh]">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Rincian Perubahan Data
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatTimestamp(selectedEntry.timestamp)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Diubah Oleh</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {selectedEntry.actorName}
                  </span>
                  {selectedEntry.actorRoleId && (
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      {formatRoleLabel(selectedEntry.actorRoleId)}
                    </span>
                  )}
                </div>

                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Aksi</span>
                  <span
                    className={`inline-flex mt-0.5 items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getActionBadgeClass(
                      selectedEntry.action
                    )}`}
                  >
                    {formatAuditAction(selectedEntry.action)}
                  </span>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      {formatAuditEntity(selectedEntry.entity)}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white break-words">
                      {selectedEntry.entityLabel}
                    </span>
                    {selectedEntry.entitySublabel && (
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 break-words">
                        {selectedEntry.entitySublabel}
                      </span>
                    )}
                  </div>
                  {selectedEntry.targetEntityType && selectedEntry.targetEntityId && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetType = selectedEntry.targetEntityType!;
                        const targetId = selectedEntry.targetEntityId!;
                        setSelectedEntry(null);
                        onNavigateToEntity(targetType, targetId);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                    >
                      <span>Buka Data</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Perubahan Nilai (Sebelum → Sesudah)
                </h4>
                {(() => {
                  const diffs = extractAuditDiffs(
                    selectedEntry.oldValue,
                    selectedEntry.newValue,
                    userNamesMap
                  );
                  if (diffs.length === 0) {
                    return (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-center">
                        Tidak ada perbandingan kolom tambahan pada log ini.
                      </div>
                    );
                  }
                  return (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                      {diffs.map((d) => (
                        <div key={d.key} className="p-3 bg-white dark:bg-slate-900 space-y-1">
                          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            {d.label}
                          </div>
                          {d.oldText !== undefined && d.newText !== undefined ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                              <div className="p-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50">
                                <span className="text-[10px] font-semibold uppercase text-rose-600 dark:text-rose-400 block">
                                  Sebelum
                                </span>
                                <span className="text-slate-800 dark:text-slate-200 break-words">
                                  {d.oldText}
                                </span>
                              </div>
                              <div className="p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50">
                                <span className="text-[10px] font-semibold uppercase text-emerald-600 dark:text-emerald-400 block">
                                  Sesudah
                                </span>
                                <span className="text-slate-900 dark:text-white font-semibold break-words">
                                  {d.newText}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 break-words">
                              {d.newText ?? d.oldText ?? '-'}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
