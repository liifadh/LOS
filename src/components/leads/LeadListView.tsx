// src/components/leads/LeadListView.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  AuthProfile, 
  LeadListItem, 
  MasterService, 
  MasterLeadSource, 
  MasterUser 
} from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import {
  formatOriginType,
  formatPipelineStage,
  formatSlaStatus,
  formatServiceCode,
  sortServices,
} from '../../lib/labels.ts';
import { 
  Search, 
  Filter, 
  RefreshCw, 
  Plus, 
  Eye, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Building2, 
  Phone, 
  ChevronLeft, 
  ChevronRight, 
  X, 
  SlidersHorizontal,
  Target,
  Sparkles,
  Layers,
  ArrowUpDown,
  DollarSign
} from 'lucide-react';
import { CreateLeadModal } from './CreateLeadModal.tsx';
import { LeadDetailDrawer } from './LeadDetailDrawer.tsx';

export interface LeadInitialFilters {
  leadId?: string;
  sourceId?: string;
  pipelineStage?: string;
  closingStatus?: string;
  assignedTo?: string;
  slaStatus?: string;
  followUpStatus?: string;
  resetFilters?: boolean;
}

interface LeadListViewProps {
  profile: AuthProfile;
  initialLeadId?: string | null;
  onClearInitialLeadId?: () => void;
  initialFilters?: LeadInitialFilters | null;
  onClearInitialFilters?: () => void;
}

export const LeadListView: React.FC<LeadListViewProps> = ({
  profile,
  initialLeadId,
  onClearInitialLeadId,
  initialFilters,
  onClearInitialFilters,
}) => {
  const isMarketing = profile.roleId === 'MARKETING';
  const perms = profile.permissions || [];
  const canViewAll = perms.includes('lead:view_all');
  const canCreateLead = perms.includes('lead:create_all_sources') || perms.includes('lead:create_self');

  // Data state
  const [leads, setLeads] = useState<LeadListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pagination state
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Filter states (lazy-initialized from initialFilters so first fetch uses exact drill-down filters)
  const [search, setSearch] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState(() => initialFilters?.sourceId || '');
  const [selectedOriginType, setSelectedOriginType] = useState<string>('');
  const [selectedAssigneeId, setSelectedAssigneeId] = useState(() => initialFilters?.assignedTo || '');
  const [selectedClosingStatus, setSelectedClosingStatus] = useState(() => initialFilters?.closingStatus || '');
  const [selectedPipelineStage, setSelectedPipelineStage] = useState(() => initialFilters?.pipelineStage || '');
  const [selectedSlaStatus, setSelectedSlaStatus] = useState(() => initialFilters?.slaStatus || '');
  const [selectedFollowUpStatus, setSelectedFollowUpStatus] = useState(() => initialFilters?.followUpStatus || '');

  // Master filters data
  const [servicesList, setServicesList] = useState<MasterService[]>([]);
  const [sourcesList, setSourcesList] = useState<MasterLeadSource[]>([]);
  const [marketersList, setMarketersList] = useState<MasterUser[]>([]);

  // Modals & Drawers state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [activeLeadId, setActiveLeadId] = useState<string | null>(() => initialLeadId || initialFilters?.leadId || null);
  const [isDetailOpen, setIsDetailOpen] = useState(() => Boolean(initialLeadId || initialFilters?.leadId));

  const fetchSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Deep-link open LeadDetailDrawer when navigated from Booking or Notification
  useEffect(() => {
    if (initialLeadId) {
      setActiveLeadId(initialLeadId);
      setIsDetailOpen(true);
      onClearInitialLeadId?.();
    }
  }, [initialLeadId, onClearInitialLeadId]);

  // Apply drill-down filters when navigated from Dashboard
  useEffect(() => {
    if (!initialFilters) return;
    setSearch('');
    setSelectedServiceId('');
    setSelectedOriginType('');
    setSelectedSourceId(initialFilters.sourceId || '');
    setSelectedAssigneeId(initialFilters.assignedTo || '');
    setSelectedClosingStatus(initialFilters.closingStatus || '');
    setSelectedPipelineStage(initialFilters.pipelineStage || '');
    setSelectedSlaStatus(initialFilters.slaStatus || '');
    setSelectedFollowUpStatus(initialFilters.followUpStatus || '');
    setPage(1);
    if (initialFilters.leadId) {
      setActiveLeadId(initialFilters.leadId);
      setIsDetailOpen(true);
    }
    onClearInitialFilters?.();
  }, [initialFilters, onClearInitialFilters]);

  // Load filter options on mount
  useEffect(() => {
    // 1. Services
    fetchApi<{ data: MasterService[] }>('/api/master/services')
      .then((res) => setServicesList(sortServices(res.data || [])))
      .catch(() => setServicesList([]));

    // 2. Sources (if user has access; hide SELF_SOURCED from non-Marketing public filters)
    fetchApi<{ data: MasterLeadSource[] }>('/api/master/lead-sources')
      .then((res) => {
        const list = res.data || [];
        setSourcesList(
          isMarketing
            ? list
            : list.filter((s) => s.code !== 'SELF_SOURCED' && s.defaultOriginType !== 'MARKETING_SELF_SOURCED')
        );
      })
      .catch(() => setSourcesList([]));

    // 3. Marketers (for roles that can view all leads)
    if (canViewAll) {
      fetchApi<{ data: MasterUser[] }>('/api/master/users/marketing')
        .then((res) => setMarketersList(res.data || []))
        .catch(() => setMarketersList([]));
    }
  }, [canViewAll, isMarketing]);

  // Fetch leads from API (cancels previous in-flight requests to avoid stale overwrites)
  const fetchLeads = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      params.append('page', page.toString());
      params.append('limit', limit.toString());

      if (search.trim()) params.append('search', search.trim());
      if (selectedServiceId) params.append('service_id', selectedServiceId);
      if (selectedSourceId) params.append('source_id', selectedSourceId);
      if (selectedOriginType) params.append('origin_type', selectedOriginType);
      if (selectedClosingStatus) params.append('closing_status', selectedClosingStatus);
      if (selectedPipelineStage) params.append('pipeline_stage', selectedPipelineStage);
      if (selectedSlaStatus) params.append('sla_status', selectedSlaStatus);
      if (selectedFollowUpStatus) params.append('follow_up_status', selectedFollowUpStatus);
      if (canViewAll && selectedAssigneeId) params.append('assigned_to', selectedAssigneeId);

      const res = await fetchApi<{
        data: LeadListItem[];
        page: number;
        limit: number;
        count: number;
        totalCount: number;
        totalPages: number;
      }>(`/api/leads?${params.toString()}`, { signal: controller.signal });

      if (seq !== fetchSeqRef.current) return;
      setLeads(res.data || []);
      setTotalCount(res.totalCount || 0);
      setTotalPages(res.totalPages || 1);
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== fetchSeqRef.current) return;
      console.error('Error fetching leads:', err);
      setError(err.message || 'Gagal memuat daftar lead.');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [
    page,
    limit,
    search,
    selectedServiceId,
    selectedSourceId,
    selectedOriginType,
    selectedClosingStatus,
    selectedPipelineStage,
    selectedSlaStatus,
    selectedFollowUpStatus,
    selectedAssigneeId,
    canViewAll,
  ]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Reset all filters
  const handleResetFilters = () => {
    setSearch('');
    setSelectedServiceId('');
    setSelectedSourceId('');
    setSelectedOriginType('');
    setSelectedAssigneeId('');
    setSelectedClosingStatus('');
    setSelectedPipelineStage('');
    setSelectedSlaStatus('');
    setSelectedFollowUpStatus('');
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search ||
    selectedServiceId ||
    selectedSourceId ||
    selectedOriginType ||
    selectedAssigneeId ||
    selectedClosingStatus ||
    selectedPipelineStage ||
    selectedSlaStatus ||
    selectedFollowUpStatus
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      {/* Page Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
            <Target className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                {isMarketing ? 'Manajemen Lead Saya' : 'Manajemen Lead'}
              </h1>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                  isMarketing
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                    : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60'
                }`}
              >
                {isMarketing ? 'Cakupan: Lead Milik Saya' : 'Cakupan: Seluruh Lead'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isMarketing
                ? 'Daftar prospek penugasan perusahaan maupun Prospek Mandiri pribadi yang hanya terlihat oleh Anda'
                : 'Pusat kontrol operasional seluruh prospek, atribusi sumber, dan pipeline'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => fetchLeads()}
            disabled={loading}
            className={`h-10 sm:h-9 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap ${
              canCreateLead ? '' : 'w-full sm:w-auto'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>

          {canCreateLead && (
            <button
              type="button"
              id="btn-open-create-lead-modal"
              onClick={() => setIsCreateOpen(true)}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{isMarketing ? 'Input Lead Mandiri' : 'Buat Lead Baru'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          {/* Search Input */}
          <div className="relative sm:col-span-2 lg:col-span-6">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari ID lead (HG-...), nama kontak, nama pendaftar, perusahaan, kebutuhan..."
              className="w-full h-10 sm:h-9 pl-9 pr-8 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setPage(1);
                }}
                aria-label="Hapus kata kunci"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter Layanan */}
          <div className="sm:col-span-1 lg:col-span-3">
            <select
              aria-label="Filter layanan"
              value={selectedServiceId}
              onChange={(e) => {
                setSelectedServiceId(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Layanan</option>
              {servicesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatServiceCode(s.code, s.name)}
                </option>
              ))}
            </select>
          </div>

          {/* Filter Status (Unified Lifecycle: Lead -> Closing) */}
          <div className="sm:col-span-1 lg:col-span-3">
            <select
              aria-label="Filter status lead"
              value={selectedClosingStatus === 'ACTIVE' || selectedClosingStatus === 'PROSPECTS' ? '' : selectedClosingStatus}
              onChange={(e) => {
                setSelectedClosingStatus(e.target.value);
                setSelectedPipelineStage('');
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Status</option>
              <option value="LEAD">Lead</option>
              <option value="PELUANG">Peluang</option>
              <option value="PENAWARAN">Penawaran</option>
              <option value="NEGOSIASI">Negosiasi</option>
              <option value="CLOSED_WON">Closing</option>
            </select>
          </div>
        </div>

        {/* Second Row of Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
          {/* Filter Origin Type */}
          <div className="lg:col-span-4">
            <select
              aria-label="Filter asal atribusi"
              value={selectedOriginType}
              onChange={(e) => {
                setSelectedOriginType(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Asal Atribusi</option>
              <option value="DIGITAL_MARKETING">Digital Marketing</option>
              {isMarketing && (
                <option value="MARKETING_SELF_SOURCED">Mandiri Marketing (Pribadi)</option>
              )}
              <option value="OTHER">Lainnya</option>
            </select>
          </div>

          {/* Filter Lead Source */}
          <div className="lg:col-span-4">
            <select
              aria-label="Filter sumber lead"
              value={selectedSourceId}
              onChange={(e) => {
                setSelectedSourceId(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Sumber Lead</option>
              {sourcesList.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.name}
                </option>
              ))}
            </select>
          </div>

          {/* Filter Assigned Marketer (if authorized) */}
          <div className="sm:col-span-2 lg:col-span-4">
            {canViewAll ? (
              <select
                aria-label="Filter marketer ditugaskan"
                value={selectedAssigneeId}
                onChange={(e) => {
                  setSelectedAssigneeId(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
              >
                <option value="">Semua Marketer</option>
                <option value="UNASSIGNED">Belum Ditugaskan</option>
                <option value="ASSIGNED">Sudah Ditugaskan</option>
                {marketersList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}{m.department ? ` (${m.department})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="w-full h-10 sm:h-9 px-3 flex items-center bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">
                  Cakupan: <span className="text-slate-900 dark:text-white font-medium">Hanya Lead Milik Saya</span>
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Summary & Active Drill-Down Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-500 dark:text-slate-400">
              Total terdata:{' '}
              <strong className="text-slate-900 dark:text-white font-semibold tabular-nums">
                {totalCount}
              </strong>{' '}
              lead
            </span>

            {(selectedClosingStatus === 'ACTIVE' || selectedClosingStatus === 'PROSPECTS') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedClosingStatus('');
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-medium cursor-pointer"
              >
                <span>
                  {selectedClosingStatus === 'PROSPECTS'
                    ? 'Prospek Terkualifikasi (Peluang, Penawaran, Negosiasi)'
                    : 'Lead Aktif (Belum Closing)'}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedPipelineStage && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPipelineStage('');
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-medium cursor-pointer"
              >
                <span>Tahap: {formatPipelineStage(selectedPipelineStage)}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedSlaStatus && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSlaStatus('');
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-medium cursor-pointer"
              >
                <span>
                  SLA Respon:{' '}
                  {selectedSlaStatus === 'PENDING_ON_TIME'
                    ? 'Normal (<= 2 Jam)'
                    : selectedSlaStatus === 'DUE_SOON'
                    ? 'Mendekati Batas (2 - 4 Jam)'
                    : selectedSlaStatus === 'OVERDUE'
                    ? 'Melewati Batas (> 4 Jam)'
                    : 'Tepat Waktu'}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedFollowUpStatus && (
              <button
                type="button"
                onClick={() => {
                  setSelectedFollowUpStatus('');
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-medium cursor-pointer"
              >
                <span>
                  Tindak Lanjut:{' '}
                  {selectedFollowUpStatus === 'DUE_TODAY' ? 'Jatuh Tempo Hari Ini' : 'Terlambat'}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline transition cursor-pointer whitespace-nowrap"
              title="Reset semua filter"
            >
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* Main Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        {loading && leads.length === 0 ? (
          <div className="p-16 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 space-y-3">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs">Memuat data manajemen lead...</p>
          </div>
        ) : error ? (
          <div className="p-12 text-center text-rose-700 dark:text-rose-300 space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" />
            <p className="text-sm font-semibold">{error}</p>
            <button
              type="button"
              onClick={() => fetchLeads()}
              className="px-4 py-2 rounded-xl bg-rose-100 dark:bg-rose-950 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-200 dark:hover:bg-rose-900 cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : leads.length === 0 ? (
          <div className="p-16 text-center text-slate-500 dark:text-slate-400 space-y-3">
            <Target className="w-10 h-10 text-slate-500 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-900 dark:text-white">Tidak ada data lead yang ditemukan</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {hasActiveFilters
                  ? 'Tidak ada lead yang cocok dengan kriteria filter saat ini. Coba ubah atau reset filter.'
                  : isMarketing
                  ? 'Anda belum memiliki lead yang ditugaskan. Anda dapat membuat lead mandiri melalui tombol Input Lead Mandiri.'
                  : 'Belum ada lead yang terdaftar di sistem.'}
              </p>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Bersihkan Filter
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/70">
              {leads.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    setActiveLeadId(item.id);
                    setIsDetailOpen(true);
                  }}
                  className="p-4 space-y-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                          {item.leadNumber || `${item.id.substring(0, 8)}...`}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          · {new Date(item.createdAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          {item.customerName}
                        </span>
                        {item.customer?.customerType === 'CORPORATE' && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                            B2B
                          </span>
                        )}
                        {item.relatedLeadIds && item.relatedLeadIds.length > 0 && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            {item.relatedLeadIds.length} Relasi
                          </span>
                        )}
                      </div>
                      {item.registeredName && item.registeredName !== item.customerName && (
                        <div className="text-[11px] text-blue-600 dark:text-blue-400 truncate">
                          Pendaftar: {item.registeredName}
                        </div>
                      )}
                      {item.customerCompany && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.customerCompany}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      {item.isClosedWon ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Closing</span>
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                            item.stage === 'NEGOSIASI'
                              ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                              : item.stage === 'PENAWARAN'
                              ? 'bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                              : item.stage === 'PELUANG'
                              ? 'bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {formatPipelineStage(item.stage)}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                          item.slaStatus === 'ON_TIME'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : item.slaStatus === 'DUE_SOON'
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                        }`}
                      >
                        {formatSlaStatus(item.slaStatus)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                      {formatServiceCode(item.serviceCode, item.serviceName)}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      {item.originType === 'MARKETING_SELF_SOURCED'
                        ? 'Mandiri · Pribadi (Rahasia)'
                        : item.sourceName}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {item.assigneeName || 'Belum Ditugaskan'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/70 text-[11px]">
                    <div className="flex items-center gap-3 min-w-0" onClick={(e) => e.stopPropagation()}>
                      <a
                        href={`https://wa.me/${item.customerWhatsapp.replace(/\D/g, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                      >
                        <Phone className="w-3 h-3 shrink-0" />
                        <span>{item.customerWhatsapp}</span>
                      </a>
                      {item.bookedValue > 0 && (
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          Rp {Number(item.bookedValue).toLocaleString('id-ID')}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveLeadId(item.id);
                        setIsDetailOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 shrink-0 ml-auto"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Detail</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop & Tablet Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-3 py-3 whitespace-nowrap">ID &amp; Tanggal</th>
                    <th className="px-3 py-3">Pelanggan &amp; Kontak</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Layanan</th>
                    <th className="px-2.5 py-3 whitespace-nowrap hidden xl:table-cell">Sumber &amp; Atribusi</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Ditugaskan Ke</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Status</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Respon SLA</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Nilai Booking</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap sticky right-0 bg-slate-50 dark:bg-slate-950/95 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                  {leads.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
                      onClick={() => {
                        setActiveLeadId(item.id);
                        setIsDetailOpen(true);
                      }}
                    >
                      {/* Lead ID & Date */}
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition">
                          {item.leadNumber || `${item.id.substring(0, 8)}...`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                          {new Date(item.createdAt).toLocaleDateString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                      </td>

                      {/* Customer, Company & WhatsApp */}
                      <td className="px-3 py-3.5">
                        <div className="space-y-1 min-w-[145px] max-w-[205px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {item.customerName}
                            </span>
                            {item.customer?.customerType === 'CORPORATE' && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 shrink-0">
                                B2B
                              </span>
                            )}
                            {item.relatedLeadIds && item.relatedLeadIds.length > 0 && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                                {item.relatedLeadIds.length} Relasi
                              </span>
                            )}
                          </div>
                          {item.registeredName && item.registeredName !== item.customerName && (
                            <div className="text-[11px] text-blue-600 dark:text-blue-400 truncate">
                              Pendaftar: {item.registeredName}
                            </div>
                          )}
                          {item.customerCompany && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {item.customerCompany}
                            </div>
                          )}
                          <div onClick={(e) => e.stopPropagation()}>
                            <a
                              href={`https://wa.me/${item.customerWhatsapp.replace(/\D/g, '')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                            >
                              <Phone className="w-3 h-3 shrink-0" />
                              <span>{item.customerWhatsapp}</span>
                            </a>
                          </div>
                        </div>
                      </td>

                      {/* Layanan */}
                      <td className="px-2.5 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          {formatServiceCode(item.serviceCode, item.serviceName)}
                        </span>
                      </td>

                      {/* Source & Origin Type */}
                      <td className="px-2.5 py-3.5 hidden xl:table-cell">
                        <div className="flex flex-col items-start gap-1.5">
                          <div className="text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap">
                            {item.sourceName}
                          </div>
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${
                              item.originType === 'DIGITAL_MARKETING'
                                ? 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800'
                                : item.originType === 'MARKETING_SELF_SOURCED'
                                ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {item.originType === 'MARKETING_SELF_SOURCED'
                              ? 'Mandiri · Pribadi (Rahasia)'
                              : formatOriginType(item.originType)}
                          </span>
                        </div>
                      </td>

                      {/* Assigned To */}
                      <td className="px-2.5 py-3.5 whitespace-nowrap">
                        {item.assigneeName ? (
                          <div className="space-y-1">
                            <span className="text-slate-800 dark:text-slate-200 font-medium block leading-snug">
                              {item.assigneeName}
                            </span>
                            {item.closingOwnerName && item.closingOwnerName !== item.assigneeName && (
                              <span className="block text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 leading-snug">
                                Closing: {item.closingOwnerName}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            Belum Ditugaskan
                          </span>
                        )}
                      </td>

                      {/* Unified Lead Status */}
                      <td className="px-2.5 py-3.5 whitespace-nowrap">
                        {item.isClosedWon ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span>Closing</span>
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                              item.stage === 'NEGOSIASI'
                                ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                : item.stage === 'PENAWARAN'
                                ? 'bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                                : item.stage === 'PELUANG'
                                ? 'bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {formatPipelineStage(item.stage)}
                          </span>
                        )}
                      </td>

                      {/* SLA Status */}
                      <td className="px-2.5 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
                            item.slaStatus === 'ON_TIME'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : item.slaStatus === 'DUE_SOON'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                          }`}
                        >
                          {formatSlaStatus(item.slaStatus)}
                        </span>
                      </td>

                      {/* Booked Value */}
                      <td className="px-3 py-3.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        {item.bookedValue > 0 ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Rp {Number(item.bookedValue).toLocaleString('id-ID')}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">Rp 0</span>
                        )}
                      </td>

                      {/* Action (Sticky Right) */}
                      <td
                        className="px-3 py-3.5 text-right whitespace-nowrap sticky right-0 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveLeadId(item.id);
                            setIsDetailOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1"
                          title="Lihat Detail & Tindak Lanjut"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Detail</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Pagination Footer */}
        {!loading && leads.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="tabular-nums">
              Menampilkan <span className="font-semibold text-slate-900 dark:text-white">{leads.length}</span> dari{' '}
              <span className="font-semibold text-slate-900 dark:text-white">{totalCount}</span> total data lead
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span>Baris:</span>
                <select
                  aria-label="Baris per halaman"
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-8 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none cursor-pointer"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                  title="Halaman Sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                  Halaman <strong className="text-slate-900 dark:text-white">{page}</strong> /{' '}
                  <strong className="text-slate-900 dark:text-white">{totalPages}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                  title="Halaman Berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create Lead Modal */}
      <CreateLeadModal
        profile={profile}
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onLeadCreated={() => {
          fetchLeads();
        }}
      />

      {/* Lead Detail Drawer */}
      {activeLeadId && (
        <LeadDetailDrawer
          leadId={activeLeadId}
          profile={profile}
          isOpen={isDetailOpen}
          onClose={() => {
            setIsDetailOpen(false);
            setActiveLeadId(null);
          }}
          onLeadUpdated={() => {
            fetchLeads();
          }}
          onOpenLead={(targetId) => {
            setActiveLeadId(targetId);
            setIsDetailOpen(true);
          }}
        />
      )}
    </div>
  );
};
