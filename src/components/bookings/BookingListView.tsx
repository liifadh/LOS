// src/components/bookings/BookingListView.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { formatBookingStatus, formatClosingAttributionStatus, formatServiceCode, sortServices } from '../../lib/labels.ts';
import { 
  AuthProfile, 
  BookingListItem, 
  MasterService 
} from '../../types.ts';
import { CreateBookingModal } from './CreateBookingModal.tsx';
import { BookingDetailDrawer } from './BookingDetailDrawer.tsx';
import { 
  ReceiptText, 
  Search, 
  Filter, 
  RefreshCw, 
  Plus, 
  ChevronLeft, 
  ChevronRight, 
  Calendar, 
  Building2, 
  User, 
  DollarSign, 
  ShieldCheck, 
  ShieldAlert, 
  AlertCircle, 
  ExternalLink,
  Ban,
  CheckCircle2,
  Clock,
  Layers,
  X
} from 'lucide-react';

export interface BookingInitialFilters {
  closingOwnerId?: string;
  attributionStatus?: string;
  resetFilters?: boolean;
}

interface BookingListViewProps {
  profile: AuthProfile;
  initialBookingId?: string | null;
  onClearInitialBookingId?: () => void;
  initialFilters?: BookingInitialFilters | null;
  onClearInitialFilters?: () => void;
  onOpenLeadDetail?: (leadId: string) => void;
}

export const BookingListView: React.FC<BookingListViewProps> = ({
  profile,
  initialBookingId,
  onClearInitialBookingId,
  initialFilters,
  onClearInitialFilters,
  onOpenLeadDetail,
}) => {
  const [bookings, setBookings] = useState<BookingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pagination & Filters State
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [status, setStatus] = useState('');
  const [closingOwnerId, setClosingOwnerId] = useState(() => initialFilters?.closingOwnerId || '');
  const [attributionStatus, setAttributionStatus] = useState(() => initialFilters?.attributionStatus || '');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Master Data
  const [services, setServices] = useState<MasterService[]>([]);

  // Modals & Drawers
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(() => initialBookingId || null);
  const [showDetailDrawer, setShowDetailDrawer] = useState(() => Boolean(initialBookingId));

  const fetchSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const permissions = profile.permissions || [];
  const canCreate = permissions.includes('booking:create');
  const isMarketing = profile.roleId === 'MARKETING';

  // Load Master Services for Filter
  useEffect(() => {
    const loadServices = async () => {
      try {
        const res = await fetchApi<{ data: MasterService[] }>('/api/master/services');
        setServices(sortServices(res.data || []));
      } catch (err) {
        console.error('Failed to load services for filter:', err);
      }
    };
    loadServices();
  }, []);

  // Fetch Bookings from API (cancels previous in-flight requests to prevent stale overwrites)
  const fetchBookings = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.append('page', String(page));
      params.append('limit', String(limit));

      if (appliedSearch.trim()) params.append('search', appliedSearch.trim());
      if (serviceId) params.append('service_id', serviceId);
      if (status) params.append('status', status);
      if (closingOwnerId) params.append('closing_owner_id', closingOwnerId);
      if (attributionStatus) params.append('attribution_status', attributionStatus);
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);

      const res = await fetchApi<{
        data: BookingListItem[];
        totalCount: number;
        totalPages: number;
      }>(`/api/bookings?${params.toString()}`, { signal: controller.signal });

      if (seq !== fetchSeqRef.current) return;
      setBookings(res.data || []);
      setTotalCount(res.totalCount || 0);
      setTotalPages(res.totalPages || 1);
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== fetchSeqRef.current) return;
      if (err.code === 'FORBIDDEN_BOOKING_VIEW') {
        setError('Akses Dibatasi: Anda tidak memiliki hak akses untuk melihat data booking komersial.');
      } else {
        setError(err.message || 'Gagal memuat daftar dokumen booking.');
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [page, limit, appliedSearch, serviceId, status, closingOwnerId, attributionStatus, startDate, endDate]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  useEffect(() => {
    if (initialBookingId) {
      setSelectedBookingId(initialBookingId);
      setShowDetailDrawer(true);
      onClearInitialBookingId?.();
    }
  }, [initialBookingId, onClearInitialBookingId]);

  useEffect(() => {
    if (!initialFilters) return;
    if (initialFilters.resetFilters) {
      setSearch('');
      setAppliedSearch('');
      setServiceId('');
      setStatus('');
      setStartDate('');
      setEndDate('');
    }
    setClosingOwnerId(initialFilters.closingOwnerId || '');
    setAttributionStatus(initialFilters.attributionStatus || '');
    setPage(1);
    onClearInitialFilters?.();
  }, [initialFilters, onClearInitialFilters]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(search);
  };

  const handleResetFilter = () => {
    setSearch('');
    setAppliedSearch('');
    setServiceId('');
    setStatus('');
    setClosingOwnerId('');
    setAttributionStatus('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const formatRupiah = (val: number | string | undefined | null) => {
    const num = Number(val || 0);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);
  };

  const openBookingDetail = (bookingId: string) => {
    setSelectedBookingId(bookingId);
    setShowDetailDrawer(true);
  };

  const hasActiveFilters = Boolean(
    appliedSearch || search || serviceId || status || closingOwnerId || attributionStatus || startDate || endDate
  );

  return (
    <div className="space-y-6">
      {/* 1. Header Bar with Scope Context & Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
            <ReceiptText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                {isMarketing ? 'Manajemen Booking Saya' : 'Booking & Transaksi Komersial'}
              </h1>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap inline-flex items-center gap-1 ${
                  isMarketing
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                    : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                <span>{isMarketing ? 'Lingkup: Booking Saya' : 'Lingkup: Seluruh Grup HIBA'}</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isMarketing
                ? 'Daftar dokumen booking dari lead penugasan perusahaan maupun Prospek Mandiri pribadi Anda'
                : 'Pencatatan real order komersial, verifikasi closing kontrak, dan bukti valid revenue'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={fetchBookings}
            disabled={loading}
            className={`h-10 sm:h-9 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap ${
              canCreate ? '' : 'w-full sm:w-auto'
            }`}
            title="Segarkan Data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Booking Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Search & Filter Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3.5">
        <form onSubmit={handleSearchSubmit} className="space-y-3">
          {/* Row 1: Search, Service, Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <div className="relative sm:col-span-2 lg:col-span-6">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nomor booking, nama pelanggan, nama pendaftar, perusahaan, atau catatan..."
                className="w-full h-10 sm:h-9 pl-9 pr-4 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 transition"
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-3">
              <select
                aria-label="Filter layanan booking"
                value={serviceId}
                onChange={(e) => {
                  setServiceId(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
              >
                <option value="">Semua Layanan</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatServiceCode(s.code, s.name)}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-1 lg:col-span-3">
              <select
                aria-label="Filter status booking"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
              >
                <option value="">Semua Status</option>
                <option value="CONFIRMED">Terkonfirmasi</option>
                <option value="COMPLETED">Selesai</option>
                <option value="CANCELLED">Dibatalkan</option>
                <option value="DRAFT">Draf</option>
              </select>
            </div>
          </div>

          {/* Row 2: Attribution Filter + Date Range + Submit/Reset + Total Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 items-end">
            <div className="sm:col-span-2 xl:col-span-3">
              <label htmlFor="booking-attribution-filter" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Status Atribusi
              </label>
              <select
                id="booking-attribution-filter"
                aria-label="Filter status atribusi closing"
                value={attributionStatus}
                onChange={(e) => {
                  setAttributionStatus(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
              >
                <option value="">Semua Status Atribusi</option>
                <option value="DIRECT">Langsung (Lead Owner)</option>
                <option value="CORRECTED">Dikoreksi Admin/Supervisor</option>
                <option value="SPECIAL_PENDING">Menunggu Persetujuan Khusus</option>
                <option value="SPECIAL_APPROVED">Atribusi Khusus Disetujui</option>
                <option value="SPECIAL_REJECTED">Atribusi Khusus Ditolak</option>
              </select>
            </div>

            <div className="sm:col-span-1 xl:col-span-2">
              <label htmlFor="booking-start-date" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Dari Tanggal
              </label>
              <input
                id="booking-start-date"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition"
                title="Tanggal Booking Dari"
              />
            </div>

            <div className="sm:col-span-1 xl:col-span-2">
              <label htmlFor="booking-end-date" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Sampai Tanggal
              </label>
              <input
                id="booking-end-date"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition"
                title="Tanggal Booking Sampai"
              />
            </div>

            <div className="sm:col-span-2 xl:col-span-5 flex flex-wrap items-center justify-between xl:justify-end gap-2.5 pt-1 xl:pt-0">
              {closingOwnerId && (
                <button
                  type="button"
                  onClick={() => {
                    setClosingOwnerId('');
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold cursor-pointer"
                >
                  <span>Filter Closing Owner</span>
                  <X className="w-3 h-3" />
                </button>
              )}

              <span className="text-xs text-slate-500 dark:text-slate-400">
                Total terdata:{' '}
                <strong className="text-slate-900 dark:text-white font-semibold tabular-nums">
                  {totalCount}
                </strong>{' '}
                dokumen
              </span>

              <div className="flex items-center gap-2 ml-auto sm:ml-0">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilter}
                    className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 transition cursor-pointer whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition cursor-pointer whitespace-nowrap"
                >
                  Terapkan
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* 3. Table of Bookings */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-16 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500 dark:text-slate-400">Memuat data dokumen booking...</p>
          </div>
        ) : error ? (
          <div className="p-12 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" />
            <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>
            <button
              type="button"
              onClick={fetchBookings}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : bookings.length === 0 ? (
          <div className="p-16 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 mx-auto">
              <ReceiptText className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Tidak Ada Dokumen Booking</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1">
                {hasActiveFilters
                  ? 'Tidak ada data booking yang sesuai dengan kriteria filter pencarian.'
                  : 'Belum ada dokumen booking transaksi yang tercatat dalam sistem.'}
              </p>
            </div>
            {canCreate && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Booking Baru</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/80">
              {bookings.map((b) => {
                const isCancelled = b.status === 'CANCELLED';
                const isClosedWon = !isCancelled;

                return (
                  <div
                    key={b.id}
                    onClick={() => openBookingDetail(b.id)}
                    className="p-4 space-y-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                            {b.bookingNumber}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            · {new Date(b.bookingDate).toLocaleDateString('id-ID')}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                          {b.customerName}
                        </div>
                        {b.registeredName && b.registeredName !== b.customerName && (
                          <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                            Pendaftar: {b.registeredName}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {b.customerCompany || 'Perorangan'} · {b.customerWhatsapp}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 shrink-0 ${
                          b.status === 'CONFIRMED' || b.status === 'COMPLETED'
                            ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : b.status === 'CANCELLED'
                            ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {b.status === 'CANCELLED' && <Ban className="w-2.5 h-2.5" />}
                        {b.status === 'CONFIRMED' && <CheckCircle2 className="w-2.5 h-2.5" />}
                        <span>{formatBookingStatus(b.status)}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                        {formatServiceCode(b.serviceCode, b.serviceName)}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        Owner: <strong className="text-slate-900 dark:text-white">{b.closingOwnerName || b.assigneeName || '-'}</strong>
                      </span>
                      {b.originType === 'MARKETING_SELF_SOURCED' && (
                        <span className="text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                          Mandiri · Pribadi
                        </span>
                      )}
                      {b.originType !== 'MARKETING_SELF_SOURCED' && b.closingAttributionStatus && b.closingAttributionStatus !== 'DIRECT' && (
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold border ${
                            b.closingAttributionStatus === 'SPECIAL_PENDING'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : b.closingAttributionStatus === 'SPECIAL_REJECTED'
                              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                              : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                          }`}
                        >
                          {formatClosingAttributionStatus(b.closingAttributionStatus)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/70">
                      <div className="space-y-0.5">
                        <div
                          className={`font-mono tabular-nums font-bold text-xs ${
                            isCancelled ? 'text-slate-400 dark:text-slate-500 line-through' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {formatRupiah(b.bookedValue)}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Pemakaian: {new Date(b.serviceDate).toLocaleDateString('id-ID')}
                          {b.serviceEndDate ? ` – ${new Date(b.serviceEndDate).toLocaleDateString('id-ID')}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 ml-auto" onClick={(e) => e.stopPropagation()}>
                        {onOpenLeadDetail && (
                          <button
                            type="button"
                            onClick={() => onOpenLeadDetail(b.leadId)}
                            className="px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{b.leadNumber || 'Lead'}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openBookingDetail(b.id)}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white text-xs font-semibold transition cursor-pointer"
                        >
                          Detail
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop & Tablet Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold tracking-wider uppercase text-[11px]">
                    <th className="py-3 px-3 whitespace-nowrap">No. Booking</th>
                    <th className="py-3 px-2.5 whitespace-nowrap hidden xl:table-cell">Rujukan Lead</th>
                    <th className="py-3 px-3">Pelanggan &amp; Perusahaan</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Layanan</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Status</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Closing Lead</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Nilai Booking</th>
                    <th className="py-3 px-2.5 whitespace-nowrap hidden lg:table-cell">Tgl Pemakaian</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap sticky right-0 bg-slate-50 dark:bg-slate-950/95 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {bookings.map((b) => {
                    const isCancelled = b.status === 'CANCELLED';
                    const isClosedWon = !isCancelled;

                    return (
                      <tr
                        key={b.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors group cursor-pointer"
                        onClick={() => openBookingDetail(b.id)}
                      >
                        {/* Booking Number */}
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                            {b.bookingNumber}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-1">
                            {new Date(b.bookingDate).toLocaleDateString('id-ID')}
                          </div>
                        </td>

                        {/* Lead ID / Ref */}
                        <td className="py-3.5 px-2.5 whitespace-nowrap hidden xl:table-cell">
                          {onOpenLeadDetail ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenLeadDetail(b.leadId);
                              }}
                              className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              title="Buka Lead Terkait"
                            >
                              <span>{b.leadNumber || `${b.leadId.substring(0, 8)}...`}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          ) : (
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              {b.leadNumber || `${b.leadId.substring(0, 8)}...`}
                            </span>
                          )}
                        </td>

                        {/* Customer & Company */}
                        <td className="py-3.5 px-3">
                          <div className="space-y-1 min-w-[140px] max-w-[205px]">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {b.customerName}
                            </div>
                            {b.registeredName && b.registeredName !== b.customerName && (
                              <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium truncate">
                                Pendaftar: {b.registeredName}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                              {b.customerCompany || <span className="text-slate-400 dark:text-slate-500 italic">Perorangan</span>}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              {b.customerWhatsapp}
                            </div>
                          </div>
                        </td>

                        {/* Service */}
                        <td className="py-3.5 px-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                            {formatServiceCode(b.serviceCode, b.serviceName)}
                          </span>
                        </td>

                        {/* Booking Status */}
                        <td className="py-3.5 px-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 ${
                              b.status === 'CONFIRMED' || b.status === 'COMPLETED'
                                ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : b.status === 'CANCELLED'
                                ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {b.status === 'CANCELLED' && <Ban className="w-2.5 h-2.5" />}
                            {b.status === 'CONFIRMED' && <CheckCircle2 className="w-2.5 h-2.5" />}
                            <span>{formatBookingStatus(b.status)}</span>
                          </span>
                        </td>

                        {/* Derived Closing Status & Attribution */}
                        <td className="py-3.5 px-2.5 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1.5">
                            {isClosedWon ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/80">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                <span>Closing Berhasil</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                Dibatalkan
                              </span>
                            )}
                            <div className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                              Owner:{' '}
                              <strong className="text-slate-900 dark:text-white">
                                {b.closingOwnerName || b.assigneeName || '-'}
                              </strong>
                            </div>
                            {b.originType === 'MARKETING_SELF_SOURCED' && (
                              <span className="text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                                Mandiri · Pribadi (Rahasia)
                              </span>
                            )}
                            {b.originType !== 'MARKETING_SELF_SOURCED' && b.closingAttributionStatus && b.closingAttributionStatus !== 'DIRECT' && (
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold border ${
                                  b.closingAttributionStatus === 'SPECIAL_PENDING'
                                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                    : b.closingAttributionStatus === 'SPECIAL_REJECTED'
                                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                    : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                }`}
                              >
                                {formatClosingAttributionStatus(b.closingAttributionStatus)}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Booked Value */}
                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          <span
                            className={`font-mono tabular-nums font-bold text-xs ${
                              isCancelled ? 'text-slate-400 dark:text-slate-500 line-through' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {formatRupiah(b.bookedValue)}
                          </span>
                        </td>

                        {/* Service Date */}
                        <td className="py-3.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums hidden lg:table-cell">
                          <div className="space-y-0.5">
                            <div>{new Date(b.serviceDate).toLocaleDateString('id-ID')}</div>
                            {b.serviceEndDate && (
                              <div className="text-[10px] text-slate-500">
                                s/d {new Date(b.serviceEndDate).toLocaleDateString('id-ID')}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Actions (Sticky Right) */}
                        <td
                          className="py-3.5 px-3 text-right whitespace-nowrap sticky right-0 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openBookingDetail(b.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white text-xs font-semibold transition cursor-pointer"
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
          </>
        )}

        {/* Pagination Controls */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="tabular-nums">
            Menampilkan <span className="text-slate-900 dark:text-white font-bold">{bookings.length}</span> dari{' '}
            <span className="text-slate-900 dark:text-white font-bold">{totalCount}</span> total dokumen booking
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 transition cursor-pointer"
              title="Halaman Sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <span className="px-3 py-1 font-medium text-slate-700 dark:text-slate-300 tabular-nums">
              Halaman <strong className="text-slate-900 dark:text-white">{page}</strong> /{' '}
              <strong className="text-slate-900 dark:text-white">{totalPages}</strong>
            </span>

            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 transition cursor-pointer"
              title="Halaman Berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Create Booking Modal */}
      {showCreateModal && (
        <CreateBookingModal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          onSuccess={() => {
            fetchBookings();
          }}
          profile={profile}
        />
      )}

      {/* Booking Detail Drawer */}
      {showDetailDrawer && selectedBookingId && (
        <BookingDetailDrawer
          bookingId={selectedBookingId}
          isOpen={showDetailDrawer}
          onClose={() => {
            setShowDetailDrawer(false);
            setSelectedBookingId(null);
          }}
          onBookingUpdated={() => {
            fetchBookings();
          }}
          onViewLead={(leadId) => {
            if (onOpenLeadDetail) {
              onOpenLeadDetail(leadId);
            }
          }}
          profile={profile}
        />
      )}
    </div>
  );
};
