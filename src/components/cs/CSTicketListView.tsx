// src/components/cs/CSTicketListView.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { 
  AuthProfile, 
  CSTicketListItem, 
  CSTicketStatus, 
  MasterService,
  MasterUser,
} from '../../types.ts';
import { CreateCSTicketModal } from './CreateCSTicketModal.tsx';
import { CSTicketDetailDrawer } from './CSTicketDetailDrawer.tsx';
import { formatCSCategory, formatServiceCode, sortServices } from '../../lib/labels.ts';
import { 
  Headphones, 
  Search, 
  Filter, 
  RefreshCw, 
  Plus, 
  ChevronLeft, 
  ChevronRight, 
  Calendar, 
  Building2, 
  User, 
  AlertCircle, 
  CheckCircle2, 
  Clock, 
  MessageSquare,
  ArrowUpRight,
  ShieldCheck,
  UserCheck,
  Tag,
  AlertTriangle
} from 'lucide-react';

export interface CSInitialFilters {
  ticketId?: string;
  status?: string;
  category?: string;
  resetFilters?: boolean;
}

interface CSTicketListViewProps {
  profile: AuthProfile;
  initialStatus?: string | null;
  initialFilters?: CSInitialFilters | null;
  onClearInitialFilters?: () => void;
  onOpenCustomerDetail?: (customerId: string) => void;
}

const STATUS_CONFIG: Record<CSTicketStatus, { label: string; bg: string; text: string; border: string }> = {
  NEW: { label: 'Baru', bg: 'bg-blue-500/10', text: 'text-blue-700 dark:text-blue-400', border: 'border-blue-500/30' },
  ASSIGNED: { label: 'Ditugaskan', bg: 'bg-purple-500/10', text: 'text-purple-700 dark:text-purple-400', border: 'border-purple-500/30' },
  IN_PROGRESS: { label: 'Diproses', bg: 'bg-amber-500/10', text: 'text-amber-700 dark:text-amber-400', border: 'border-amber-500/30' },
  RESOLVED: { label: 'Selesai', bg: 'bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-400', border: 'border-emerald-500/30' },
  CLOSED: { label: 'Ditutup', bg: 'bg-slate-200/70 dark:bg-slate-700/40', text: 'text-slate-700 dark:text-slate-400', border: 'border-slate-300 dark:border-slate-600' },
};

const PRIORITY_CONFIG: Record<string, { label: string; bg: string; text: string; border: string }> = {
  URGENT: { label: 'Mendesak', bg: 'bg-rose-500/15', text: 'text-rose-700 dark:text-rose-400', border: 'border-rose-500/40' },
  HIGH: { label: 'Tinggi', bg: 'bg-orange-500/15', text: 'text-orange-700 dark:text-orange-400', border: 'border-orange-500/40' },
  MEDIUM: { label: 'Sedang', bg: 'bg-amber-500/15', text: 'text-amber-700 dark:text-amber-400', border: 'border-amber-500/40' },
  LOW: { label: 'Rendah', bg: 'bg-slate-200/60 dark:bg-slate-700/30', text: 'text-slate-700 dark:text-slate-400', border: 'border-slate-300 dark:border-slate-700' },
};

export const CSTicketListView: React.FC<CSTicketListViewProps> = ({ 
  profile, 
  initialStatus,
  initialFilters,
  onClearInitialFilters,
  onOpenCustomerDetail 
}) => {
  const [tickets, setTickets] = useState<CSTicketListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pagination & Filters State (lazy-initialized from initialFilters)
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [search, setSearch] = useState('');
  const [service, setService] = useState('');
  const [category, setCategory] = useState(() => initialFilters?.category || '');
  const [priority, setPriority] = useState('');
  const [status, setStatus] = useState(() => initialFilters?.status ?? initialStatus ?? '');
  const [assignedTo, setAssignedTo] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Master Data
  const [services, setServices] = useState<MasterService[]>([]);
  const [csOfficers, setCsOfficers] = useState<MasterUser[]>([]);

  // Modals & Drawers
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(() => initialFilters?.ticketId || null);

  const fetchSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Check Permissions
  const perms = profile.permissions || [];
  const canCreateTicket = perms.includes('cs:ticket_create');

  // Load Services & CS Officers
  useEffect(() => {
    async function loadMasterData() {
      try {
        const srvRes = await fetchApi<{ data: MasterService[] }>('/api/master/services');
        if (srvRes?.data) {
          // Whitelist only valid CS services
          const csAllowed = ['AKAP', 'HIBA_BANDARA', 'KOMPLAIN', 'KEHILANGAN'];
          setServices(sortServices(srvRes.data.filter(s => csAllowed.includes(s.code))));
        }
      } catch (err) {
        console.warn('Failed to load services for CS:', err);
      }

      try {
        const csRes = await fetchApi<{ data: MasterUser[] }>('/api/master/users/customer-service');
        if (csRes?.data) {
          setCsOfficers(csRes.data);
        }
      } catch (err) {
        console.warn('Failed to load CS officers list:', err);
      }
    }
    loadMasterData();
  }, []);

  // Fetch Tickets (cancels previous in-flight requests to prevent stale overwrites)
  const fetchTickets = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
      });

      if (search.trim()) params.append('search', search.trim());
      if (service && service !== 'ALL') params.append('service', service);
      if (category && category !== 'ALL') params.append('category', category);
      if (priority && priority !== 'ALL') params.append('priority', priority);
      if (status && status !== 'ALL') params.append('status', status);
      if (assignedTo && assignedTo !== 'ALL') params.append('assignedTo', assignedTo);
      if (startDate) params.append('startDate', startDate);
      if (endDate) params.append('endDate', endDate);

      const res = await fetchApi<{
        data: CSTicketListItem[];
        totalCount: number;
        totalPages: number;
        page: number;
      }>(`/api/cs/tickets?${params.toString()}`, { signal: controller.signal });

      if (seq !== fetchSeqRef.current) return;
      if (res) {
        setTickets(res.data || []);
        setTotalCount(res.totalCount || 0);
        setTotalPages(res.totalPages || 1);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== fetchSeqRef.current) return;
      setError(err.message || 'Gagal memuat daftar tiket Customer Service');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [page, limit, search, service, category, priority, status, assignedTo, startDate, endDate]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Update status filter if initialStatus changes without initialFilters
  useEffect(() => {
    if (!initialFilters && initialStatus !== undefined && initialStatus !== null && initialStatus !== status) {
      setStatus(initialStatus);
      setPage(1);
    }
  }, [initialStatus, initialFilters]);

  // Apply drill-down filters or direct ticket deep-link
  useEffect(() => {
    if (!initialFilters) return;
    setSearch('');
    setService('');
    setCategory(initialFilters.category || '');
    setPriority('');
    setStatus(initialFilters.status || '');
    setAssignedTo('');
    setStartDate('');
    setEndDate('');
    setPage(1);
    if (initialFilters.ticketId) {
      setSelectedTicketId(initialFilters.ticketId);
    }
    onClearInitialFilters?.();
  }, [initialFilters, onClearInitialFilters]);

  const handleClearFilters = () => {
    setSearch('');
    setService('');
    setCategory('');
    setPriority('');
    setStatus('');
    setAssignedTo('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const formatDate = (isoString?: string | null) => {
    if (!isoString) return '-';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const statusTabItems = [
    { key: '', label: 'Semua Tiket' },
    { key: 'NEW', label: 'Baru' },
    { key: 'ASSIGNED', label: 'Ditugaskan' },
    { key: 'IN_PROGRESS', label: 'Diproses' },
    { key: 'RESOLVED', label: 'Selesai' },
    { key: 'CLOSED', label: 'Ditutup' },
  ];

  const hasActiveFilters = Boolean(search || service || category || priority || status || assignedTo || startDate || endDate);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
            <Headphones className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                Tiket Customer Service
              </h1>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                  canCreateTicket
                    ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/60'
                    : 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800/60'
                }`}
              >
                {canCreateTicket ? 'Operasional Layanan CS' : 'Pengawasan (Baca-Saja)'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Pusat penanganan tiket keluhan, informasi, jadwal, dan layanan non-penjualan
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            id="refresh-cs-tickets-btn"
            onClick={fetchTickets}
            disabled={loading}
            className={`h-10 sm:h-9 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              canCreateTicket ? '' : 'w-full sm:w-auto'
            }`}
            title="Segarkan Data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>

          {canCreateTicket && (
            <button
              type="button"
              id="create-cs-ticket-btn"
              onClick={() => setShowCreateModal(true)}
              className="h-10 sm:h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap flex-1 sm:flex-none"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Tiket Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Status Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 -mx-1 px-1 border-b border-slate-200 dark:border-slate-800">
        {statusTabItems.map(tab => {
          const isActive = status === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              id={`cs-status-tab-${tab.key || 'all'}`}
              onClick={() => {
                setStatus(tab.key);
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition whitespace-nowrap cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400 border border-blue-500/30'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filter Control Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-12 gap-3">
          {/* Search Box */}
          <div className="relative sm:col-span-3 xl:col-span-5">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              id="search-cs-tickets-input"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari no. tiket, subjek, nama pelanggan, atau WA..."
              className="w-full h-10 sm:h-9 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-xs focus:outline-none focus:border-blue-500 transition"
            />
          </div>

          {/* Service Filter */}
          <div className="xl:col-span-3">
            <select
              id="filter-cs-service-select"
              aria-label="Filter layanan CS"
              value={service}
              onChange={(e) => {
                setService(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Layanan CS</option>
              {services.map(s => (
                <option key={s.id} value={s.code}>{formatServiceCode(s.code, s.name)}</option>
              ))}
            </select>
          </div>

          {/* Category Filter */}
          <div className="xl:col-span-2">
            <select
              id="filter-cs-category-select"
              aria-label="Filter kategori CS"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Kategori</option>
              <option value="KOMPLAIN">Komplain</option>
              <option value="KEHILANGAN">Kehilangan</option>
              <option value="INFORMASI">Informasi</option>
              <option value="JADWAL">Jadwal</option>
              <option value="LAINNYA">Lainnya</option>
            </select>
          </div>

          {/* Priority Filter */}
          <div className="xl:col-span-2">
            <select
              id="filter-cs-priority-select"
              aria-label="Filter prioritas CS"
              value={priority}
              onChange={(e) => {
                setPriority(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Prioritas</option>
              <option value="URGENT">Mendesak</option>
              <option value="HIGH">Tinggi</option>
              <option value="MEDIUM">Sedang</option>
              <option value="LOW">Rendah</option>
            </select>
          </div>
        </div>

        {/* Row 2: Assigned CS Agent + Date Range + Total & Reset */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 items-end">
          <div className="sm:col-span-2 xl:col-span-4 space-y-1">
            <label htmlFor="filter-cs-assigned-select" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Petugas CS
            </label>
            <select
              id="filter-cs-assigned-select"
              aria-label="Filter petugas CS"
              value={assignedTo}
              onChange={(e) => {
                setAssignedTo(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="">Semua Petugas CS</option>
              <option value="UNASSIGNED">Belum Ditugaskan</option>
              {csOfficers.map(agent => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}{agent.department ? ` (${agent.department})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="xl:col-span-3 space-y-1">
            <label htmlFor="filter-cs-start-date" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Dari Tanggal
            </label>
            <input
              type="date"
              id="filter-cs-start-date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500 transition"
              title="Dari Tanggal Buat"
            />
          </div>

          <div className="xl:col-span-3 space-y-1">
            <label htmlFor="filter-cs-end-date" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Sampai Tanggal
            </label>
            <input
              type="date"
              id="filter-cs-end-date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500 transition"
              title="Sampai Tanggal Buat"
            />
          </div>

          <div className="sm:col-span-2 xl:col-span-2 flex flex-wrap items-center justify-between xl:justify-end gap-2 sm:h-9">
            <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Total: <strong className="text-slate-900 dark:text-white font-semibold tabular-nums">{totalCount}</strong> tiket
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                id="clear-cs-filters-btn"
                onClick={handleClearFilters}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline transition cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Content Area */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchTickets}
            className="px-3 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 dark:bg-rose-900/50 dark:hover:bg-rose-800 text-rose-800 dark:text-rose-100 font-semibold text-xs transition cursor-pointer shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-16 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center space-y-3">
          <RefreshCw className="w-8 h-8 animate-spin text-blue-500" />
          <p className="text-xs text-slate-500 dark:text-slate-400">Memuat data tiket Customer Service...</p>
        </div>
      ) : tickets.length === 0 ? (
        <div className="p-16 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center text-center space-y-3">
          <Headphones className="w-12 h-12 text-slate-600" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Tidak Ada Tiket CS Ditemukan</h3>
            <p className="text-xs text-slate-500 max-w-sm">
              Belum ada tiket yang sesuai dengan filter pencarian Anda, atau belum ada tiket layanan pelanggan yang terdaftar.
            </p>
          </div>
          {canCreateTicket && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-lg transition flex items-center gap-2 cursor-pointer mt-2"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Tiket Baru</span>
            </button>
          )}
        </div>
      ) : (
        /* Mobile Cards + Desktop Table View */
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          {/* Mobile Card List (< md) */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {tickets.map((t) => {
              const statusInfo = STATUS_CONFIG[t.status] || {
                label: t.status,
                bg: 'bg-slate-700/40',
                text: 'text-slate-400',
                border: 'border-slate-600',
              };
              const priorityInfo = PRIORITY_CONFIG[t.priority] || {
                label: t.priority,
                bg: 'bg-slate-700/30',
                text: 'text-slate-400',
                border: 'border-slate-700',
              };

              return (
                <div
                  key={t.id}
                  onClick={() => setSelectedTicketId(t.id)}
                  className="p-4 space-y-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                          {t.ticketNumber}
                        </span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${priorityInfo.bg} ${priorityInfo.text} ${priorityInfo.border}`}>
                          {priorityInfo.label}
                        </span>
                      </div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white mt-1">
                        {t.subject}
                      </div>
                    </div>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${statusInfo.bg} ${statusInfo.text} ${statusInfo.border}`}>
                      {statusInfo.label}
                    </span>
                  </div>

                  {t.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {t.description}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-slate-800 dark:text-slate-200 font-medium truncate flex items-center gap-1">
                        <User className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{t.customerName}</span>
                      </div>
                      {t.customerCompany && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {t.customerCompany}
                        </div>
                      )}
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                        {t.customerWhatsapp}
                      </div>
                    </div>
                    <div className="flex flex-col items-start gap-1.5 min-w-0">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 truncate max-w-full">
                        {formatServiceCode(t.serviceCode, t.serviceName)}
                      </span>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Tag className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{formatCSCategory(t.category)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1 truncate">
                        <UserCheck className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                        <span className="truncate">{t.assignedToName || 'Belum Ditugaskan'}</span>
                      </div>
                      <div className="text-[10px] tabular-nums">{formatDate(t.createdAt)}</div>
                    </div>

                    <button
                      type="button"
                      id={`view-cs-ticket-mobile-${t.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTicketId(t.id);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-blue-600/10 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white border border-blue-500/20 text-xs font-semibold transition cursor-pointer shrink-0"
                    >
                      Detail
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop / Tablet Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="bg-slate-100/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="px-3.5 py-3">No. Tiket</th>
                  <th className="px-3.5 py-3">Pelanggan &amp; WA</th>
                  <th className="px-3.5 py-3">Layanan &amp; Kategori</th>
                  <th className="px-3.5 py-3">Subjek Keluhan</th>
                  <th className="px-3.5 py-3">Prioritas</th>
                  <th className="px-3.5 py-3">Status</th>
                  <th className="px-3.5 py-3">Petugas CS</th>
                  <th className="hidden xl:table-cell px-3.5 py-3">Dibuat / Diperbarui</th>
                  <th className="px-3.5 py-3 text-right sticky right-0 bg-slate-100 dark:bg-slate-800 z-10">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-normal">
                {tickets.map((t) => {
                  const statusInfo = STATUS_CONFIG[t.status] || {
                    label: t.status,
                    bg: 'bg-slate-700/40',
                    text: 'text-slate-400',
                    border: 'border-slate-600',
                  };
                  const priorityInfo = PRIORITY_CONFIG[t.priority] || {
                    label: t.priority,
                    bg: 'bg-slate-700/30',
                    text: 'text-slate-400',
                    border: 'border-slate-700',
                  };

                  return (
                    <tr 
                      key={t.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition group cursor-pointer"
                      onClick={() => setSelectedTicketId(t.id)}
                    >
                      {/* Ticket Number */}
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400 group-hover:text-blue-500 dark:group-hover:text-blue-300 transition tabular-nums">
                          {t.ticketNumber}
                        </span>
                      </td>

                      {/* Customer & WhatsApp */}
                      <td className="px-3.5 py-3.5">
                        <div className="space-y-1 min-w-[140px]">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                            <User className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>{t.customerName}</span>
                          </div>
                          {t.customerCompany && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                              <Building2 className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                              <span>{t.customerCompany}</span>
                            </div>
                          )}
                          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                            {t.customerWhatsapp}
                          </div>
                        </div>
                      </td>

                      {/* Service & Category */}
                      <td className="px-3.5 py-3.5">
                        <div className="flex flex-col items-start gap-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 whitespace-nowrap">
                            {formatServiceCode(t.serviceCode, t.serviceName)}
                          </span>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 whitespace-nowrap">
                            <Tag className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>{formatCSCategory(t.category)}</span>
                          </div>
                        </div>
                      </td>

                      {/* Subject & Description preview */}
                      <td className="px-3.5 py-3.5 max-w-[220px]">
                        <div className="space-y-0.5">
                          <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {t.subject}
                          </div>
                          {t.description && (
                            <div className="text-[11px] text-slate-500 line-clamp-1">
                              {t.description}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Priority */}
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${priorityInfo.bg} ${priorityInfo.text} ${priorityInfo.border}`}>
                          {priorityInfo.label}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusInfo.bg} ${statusInfo.text} ${statusInfo.border}`}>
                          {statusInfo.label}
                        </span>
                      </td>

                      {/* Assigned CS Agent */}
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        {t.assignedToName ? (
                          <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 text-xs">
                            <UserCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                            <span>{t.assignedToName}</span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 italic">
                            Belum Ditugaskan
                          </span>
                        )}
                      </td>

                      {/* Created At / Updated At */}
                      <td className="hidden xl:table-cell px-3.5 py-3.5 whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <div className="space-y-0.5">
                          <div>{formatDate(t.createdAt)}</div>
                          {t.updatedAt && t.updatedAt !== t.createdAt && (
                            <div className="text-[10px] text-slate-500">
                              Diperbarui: {formatDate(t.updatedAt)}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Action */}
                      <td className="px-3.5 py-3.5 whitespace-nowrap text-right sticky right-0 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/95 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">
                        <button
                          type="button"
                          id={`view-cs-ticket-${t.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTicketId(t.id);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-blue-600/10 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white border border-blue-500/20 text-xs font-medium transition cursor-pointer whitespace-nowrap"
                        >
                          Detail
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div>
              Menampilkan <strong className="text-slate-900 dark:text-white font-semibold tabular-nums">{tickets.length}</strong> dari <strong className="text-slate-900 dark:text-white font-semibold tabular-nums">{totalCount}</strong> tiket
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400 mr-1 tabular-nums">
                Halaman <strong className="text-slate-800 dark:text-slate-200">{page}</strong> / {totalPages}
              </span>
              <button
                type="button"
                id="prev-cs-page-btn"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-300 dark:border-slate-700 transition flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sebelumnya</span>
                <span className="sm:hidden">Prev</span>
              </button>
              <button
                type="button"
                id="next-cs-page-btn"
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-300 dark:border-slate-700 transition flex items-center gap-1 cursor-pointer"
              >
                <span className="hidden sm:inline">Berikutnya</span>
                <span className="sm:hidden">Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create CS Ticket Modal */}
      {showCreateModal && (
        <CreateCSTicketModal
          profile={profile}
          onClose={() => setShowCreateModal(false)}
          onSuccess={() => {
            setShowCreateModal(false);
            fetchTickets();
          }}
        />
      )}

      {/* CS Ticket Detail Drawer */}
      {selectedTicketId && (
        <CSTicketDetailDrawer
          ticketId={selectedTicketId}
          profile={profile}
          onClose={() => setSelectedTicketId(null)}
          onUpdated={() => {
            fetchTickets();
          }}
          onOpenCustomerDetail={onOpenCustomerDetail}
        />
      )}
    </div>
  );
};
