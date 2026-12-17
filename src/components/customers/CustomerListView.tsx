// src/components/customers/CustomerListView.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  AuthProfile, 
  CustomerListItem 
} from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import { formatCustomerType, formatCustomerClassification } from '../../lib/labels.ts';
import { normalizeWhatsApp } from '../../lib/phone.ts';
import { CustomerDetailDrawer } from './CustomerDetailDrawer.tsx';
import { CreateCustomerModal } from './CreateCustomerModal.tsx';
import { 
  Users, 
  Search, 
  Filter, 
  RefreshCw, 
  UserPlus, 
  Building2, 
  Phone, 
  Mail, 
  Calendar, 
  ChevronLeft, 
  ChevronRight, 
  ExternalLink, 
  AlertCircle, 
  Shield, 
  TrendingUp, 
  Briefcase, 
  DollarSign, 
  Tag, 
  CheckCircle2, 
  Info,
  Layers
} from 'lucide-react';

export interface CustomerInitialFilters {
  customerId?: string;
  classification?: string;
  customerType?: string;
  resetFilters?: boolean;
}

interface CustomerListViewProps {
  profile: AuthProfile;
  initialCustomerId?: string | null;
  onClearInitialCustomerId?: () => void;
  initialFilters?: CustomerInitialFilters | null;
  onClearInitialFilters?: () => void;
}

export const CustomerListView: React.FC<CustomerListViewProps> = ({
  profile,
  initialCustomerId,
  onClearInitialCustomerId,
  initialFilters,
  onClearInitialFilters,
}) => {
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters and Pagination (lazy-initialized from initialFilters)
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [customerType, setCustomerType] = useState<string>(() => initialFilters?.customerType || 'ALL');
  const [classification, setClassification] = useState<string>(() => initialFilters?.classification || 'ALL');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Drawer and Modal States
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    () => initialCustomerId || initialFilters?.customerId || null
  );
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const fetchSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Deep-link open CustomerDetailDrawer when navigated from CS Ticket or Dashboard Queue
  useEffect(() => {
    if (initialCustomerId) {
      setSelectedCustomerId(initialCustomerId);
      onClearInitialCustomerId?.();
    }
  }, [initialCustomerId, onClearInitialCustomerId]);

  // Apply drill-down filters when navigated from Dashboard
  useEffect(() => {
    if (!initialFilters) return;
    setSearch('');
    setAppliedSearch('');
    setCustomerType(initialFilters.customerType || 'ALL');
    setClassification(initialFilters.classification || 'ALL');
    setPage(1);
    if (initialFilters.customerId) {
      setSelectedCustomerId(initialFilters.customerId);
    }
    onClearInitialFilters?.();
  }, [initialFilters, onClearInitialFilters]);

  // Scope label based on user role and permissions
  const isCS = profile.roleId === 'CUSTOMER_SERVICE' || (profile as any).role === 'CUSTOMER_SERVICE';
  const canCreateCustomer = (profile.permissions || []).includes('customer:create');

  const getScopeDescription = () => {
    if (profile.roleId === 'MARKETING' || (profile as any).role === 'MARKETING') {
      return {
        badge: 'Cakupan: Penugasan Marketing',
        color: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
        description: 'Menampilkan pelanggan yang Anda daftarkan atau yang memiliki lead dan booking dalam penugasan Anda.',
      };
    }
    if (isCS) {
      return {
        badge: 'Cakupan: Tiket Layanan Pelanggan',
        color: 'border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300',
        description: 'Menampilkan pelanggan yang Anda daftarkan atau yang memiliki tiket penanganan keluhan dan layanan purna jual.',
      };
    }
    return {
      badge: 'Cakupan: Seluruh Grup HIBA',
      color: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
      description: 'Menampilkan seluruh basis data pelanggan di seluruh unit bisnis HIBA Group.',
    };
  };

  const scopeInfo = getScopeDescription();

  const fetchCustomers = useCallback(async () => {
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
      if (appliedSearch.trim()) params.append('search', appliedSearch.trim());
      if (customerType && customerType !== 'ALL') params.append('customer_type', customerType);
      if (!isCS && classification && classification !== 'ALL') params.append('classification', classification);

      const res = await fetchApi<{
        data: CustomerListItem[];
        totalPages: number;
        totalCount: number;
      }>(`/api/customers?${params.toString()}`, { signal: controller.signal });

      if (seq !== fetchSeqRef.current) return;
      setCustomers(res.data || []);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.totalCount || 0);
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== fetchSeqRef.current) return;
      setError(err.message || 'Gagal memuat daftar pelanggan.');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [page, limit, appliedSearch, customerType, classification, isCS]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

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

  const handleResetFilters = () => {
    setSearch('');
    setAppliedSearch('');
    setCustomerType('ALL');
    setClassification('ALL');
    setPage(1);
  };

  const formatCurrency = (val: string | number | null | undefined) => {
    if (val === null || val === undefined || val === '') return 'Rp 0';
    const num = typeof val === 'string' ? parseFloat(val) : val;
    if (isNaN(num)) return 'Rp 0';
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);
  };

  const formatDate = (dateStr: string | null | undefined) => {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  const hasActiveFilters = Boolean(appliedSearch || search || customerType !== 'ALL' || (!isCS && classification !== 'ALL'));

  return (
    <div id="customer-intelligence-page" className="space-y-6">
      {/* Page Title & Scope Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                {profile.roleId === 'MARKETING' ? 'Pelanggan Saya' : 'Basis Data Pelanggan'}
              </h1>
              <span
                id="customer-scope-indicator"
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${scopeInfo.color}`}
              >
                {scopeInfo.badge}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {scopeInfo.description}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            id="refresh-customers-btn"
            onClick={fetchCustomers}
            disabled={loading}
            className={`h-10 sm:h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              canCreateCustomer ? '' : 'w-full sm:w-auto'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>

          {canCreateCustomer && (
            <button
              type="button"
              id="open-create-customer-modal-btn"
              onClick={() => setIsCreateModalOpen(true)}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Tambah Pelanggan</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
          {/* Search Input */}
          <form
            onSubmit={handleSearchSubmit}
            className={`relative ${isCS ? 'sm:col-span-2 lg:col-span-8' : 'sm:col-span-2 lg:col-span-6'}`}
          >
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              id="customer-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, perusahaan, WhatsApp, atau email..."
              className="w-full h-10 sm:h-9 pl-9 pr-16 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
            />
            <button
              type="submit"
              id="submit-customer-search-btn"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 sm:h-6 px-2.5 rounded-lg bg-blue-600/15 hover:bg-blue-600 text-blue-700 dark:text-blue-300 hover:text-white text-[11px] font-semibold transition cursor-pointer"
            >
              Cari
            </button>
          </form>

          {/* Tipe Filter */}
          <div className={isCS ? 'sm:col-span-2 lg:col-span-4' : 'sm:col-span-1 lg:col-span-3'}>
            <select
              id="filter-customer-type-select"
              aria-label="Filter tipe pelanggan"
              value={customerType}
              onChange={(e) => {
                setCustomerType(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="ALL">Semua Tipe Pelanggan</option>
              <option value="INDIVIDUAL">Perorangan</option>
              <option value="CORPORATE">Perusahaan (PT / B2B)</option>
              <option value="GOVERNMENT">Pemerintahan / BUMN</option>
              <option value="EDUCATION">Sekolah / Kampus / Yayasan</option>
              <option value="AGENT">Agen / Biro Perjalanan</option>
            </select>
          </div>

          {/* Classification Status Filter */}
          {!isCS && (
            <div className="sm:col-span-1 lg:col-span-3">
              <select
                id="filter-customer-classification-select"
                aria-label="Filter status pelanggan"
                value={classification}
                onChange={(e) => {
                  setClassification(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 sm:h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition cursor-pointer"
              >
                <option value="ALL">Semua Status Pelanggan</option>
                <option value="NEW">Pelanggan Baru</option>
                <option value="REPEAT">Pelanggan Berulang</option>
                <option value="PROSPECT">Prospek</option>
                <option value="NON_SALES">Non-Sales</option>
              </select>
            </div>
          )}
        </div>

        {/* Clean Toolbar Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <span>
              Total terdata:{' '}
              <strong className="text-slate-900 dark:text-white font-semibold tabular-nums">
                {totalCount}
              </strong>{' '}
              pelanggan
            </span>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              id="reset-customer-filters-btn"
              onClick={handleResetFilters}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline transition cursor-pointer whitespace-nowrap"
            >
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* Main Customer Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {error ? (
          <div className="p-8 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">Gagal Memuat Data Pelanggan</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{error}</p>
            <button
              type="button"
              onClick={fetchCustomers}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-medium transition cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : loading ? (
          <div className="p-12 text-center space-y-3">
            <RefreshCw className="w-8 h-8 animate-spin text-blue-500 mx-auto" />
            <p className="text-xs text-slate-500 dark:text-slate-400">Memuat daftar pelanggan dan riwayat transaksi...</p>
          </div>
        ) : customers.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Users className="w-10 h-10 text-slate-500 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Tidak Ada Pelanggan Ditemukan</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {hasActiveFilters
                ? 'Tidak ada data pelanggan yang sesuai dengan filter pencarian saat ini.'
                : 'Belum ada data pelanggan yang terdaftar dalam cakupan akses akun Anda.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium transition cursor-pointer"
                >
                  Reset Pencarian
                </button>
              ) : canCreateCustomer ? (
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Tambah Pelanggan Pertama</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/70">
              {customers.map((cust) => {
                const normalizedWA = normalizeWhatsApp(cust.whatsapp);
                const waLink = normalizedWA ? `https://wa.me/${normalizedWA}` : '#';

                return (
                  <div
                    key={cust.id}
                    onClick={() => setSelectedCustomerId(cust.id)}
                    className="p-4 space-y-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs border border-blue-500/20 shrink-0">
                          {cust.contactName.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {cust.contactName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {cust.companyName || 'Perorangan'}{cust.city ? ` · ${cust.city}` : ''}
                          </div>
                        </div>
                      </div>
                      {!isCS && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                            cust.classification === 'REPEAT'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : cust.classification === 'NEW'
                              ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'
                              : cust.classification === 'NON_SALES'
                              ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30'
                              : 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/30'
                          }`}
                        >
                          {formatCustomerClassification(cust.classification || 'PROSPECT')}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          cust.customerType === 'CORPORATE'
                            ? 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {formatCustomerType(cust.customerType)}
                      </span>
                      <a
                        href={waLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                      >
                        <Phone className="w-3 h-3 shrink-0" />
                        <span>{cust.whatsapp}</span>
                        <ExternalLink className="w-2.5 h-2.5 opacity-70 shrink-0" />
                      </a>
                      {cust.email && (
                        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 truncate max-w-full">
                          <Mail className="w-3 h-3 shrink-0" />
                          <span className="truncate">{cust.email}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/70 text-[11px]">
                      {!isCS ? (
                        <div className="flex flex-wrap items-center gap-3 tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400">
                            Lead: <strong className="text-slate-800 dark:text-slate-200">{cust.leadCount}</strong>
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            Booking: <strong className="text-emerald-600 dark:text-emerald-400">{cust.bookingCount}</strong>
                          </span>
                          <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                            {formatCurrency(cust.bookedValue)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          Aktivitas: {formatDate(cust.latestActivity)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCustomerId(cust.id);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white font-semibold text-xs transition cursor-pointer shrink-0 ml-auto"
                      >
                        Detail
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop & Tablet Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 text-[11px] uppercase tracking-wider font-semibold">
                    <th className="py-3 px-3">Pelanggan</th>
                    <th className="py-3 px-3">Perusahaan &amp; Tipe</th>
                    <th className="py-3 px-3">Kontak (WA &amp; Email)</th>
                    {!isCS && <th className="py-3 px-2.5 text-center whitespace-nowrap">Lead</th>}
                    {!isCS && <th className="py-3 px-2.5 text-center whitespace-nowrap">Booking</th>}
                    {!isCS && <th className="py-3 px-3 text-right whitespace-nowrap">Nilai Booking</th>}
                    <th className="py-3 px-3 whitespace-nowrap hidden xl:table-cell">Aktivitas</th>
                    {!isCS && <th className="py-3 px-2.5 text-center whitespace-nowrap">Status</th>}
                    <th className="py-3 px-3 text-right whitespace-nowrap sticky right-0 bg-slate-50 dark:bg-slate-950/95 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
                  {customers.map((cust) => {
                    const normalizedWA = normalizeWhatsApp(cust.whatsapp);
                    const waLink = normalizedWA ? `https://wa.me/${normalizedWA}` : '#';

                    return (
                      <tr
                        key={cust.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition group cursor-pointer"
                        onClick={() => setSelectedCustomerId(cust.id)}
                      >
                        {/* Customer Name & City */}
                        <td className="py-3.5 px-3">
                          <div className="flex items-center gap-2.5 min-w-[130px]">
                            <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs border border-blue-500/20 shrink-0">
                              {cust.contactName.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-semibold text-slate-900 dark:text-white truncate max-w-[150px]">
                                {cust.contactName}
                              </div>
                              {cust.city && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[150px]">
                                  {cust.city}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Perusahaan & Tipe */}
                        <td className="py-3.5 px-3">
                          <div className="flex flex-col items-start gap-1.5 min-w-[125px] max-w-[175px]">
                            {cust.companyName ? (
                              <div className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200 font-medium w-full">
                                <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate">{cust.companyName}</span>
                              </div>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500 italic text-[11px]">Perorangan</span>
                            )}
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                cust.customerType === 'CORPORATE'
                                  ? 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {formatCustomerType(cust.customerType)}
                            </span>
                          </div>
                        </td>

                        {/* Kontak: WhatsApp & Email */}
                        <td className="py-3.5 px-3" onClick={(e) => e.stopPropagation()}>
                          <div className="space-y-1 min-w-[130px] max-w-[180px]">
                            <a
                              href={waLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Buka Chat WhatsApp"
                              className="inline-flex items-center gap-1 font-mono text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                            >
                              <Phone className="w-3 h-3 shrink-0" />
                              <span>{cust.whatsapp}</span>
                              <ExternalLink className="w-2.5 h-2.5 opacity-70 shrink-0" />
                            </a>
                            {cust.email && (
                              <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                                <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{cust.email}</span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Total Lead */}
                        {!isCS && (
                          <td className="py-3.5 px-2.5 text-center font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                            {cust.leadCount}
                          </td>
                        )}

                        {/* Valid Booking Count */}
                        {!isCS && (
                          <td className="py-3.5 px-2.5 text-center font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {cust.bookingCount}
                          </td>
                        )}

                        {/* Booked Value */}
                        {!isCS && (
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap">
                            {formatCurrency(cust.bookedValue)}
                          </td>
                        )}

                        {/* Last Activity */}
                        <td className="py-3.5 px-3 text-slate-500 dark:text-slate-400 text-[11px] whitespace-nowrap tabular-nums hidden xl:table-cell">
                          {formatDate(cust.latestActivity)}
                        </td>

                        {/* Classification Status */}
                        {!isCS && (
                          <td className="py-3.5 px-2.5 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                cust.classification === 'REPEAT'
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                  : cust.classification === 'NEW'
                                  ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'
                                  : cust.classification === 'NON_SALES'
                                  ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30'
                                  : 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/30'
                              }`}
                            >
                              {formatCustomerClassification(cust.classification || 'PROSPECT')}
                            </span>
                          </td>
                        )}

                        {/* Action (Sticky Right) */}
                        <td
                          className="py-3.5 px-3 text-right whitespace-nowrap sticky right-0 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            id={`detail-customer-${cust.id}-btn`}
                            onClick={() => setSelectedCustomerId(cust.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white font-semibold text-xs transition cursor-pointer"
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

        {/* Pagination Bar */}
        {!loading && !error && customers.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="tabular-nums">
              Menampilkan <span className="font-semibold text-slate-800 dark:text-slate-200">{(page - 1) * limit + 1}</span>–
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {Math.min(page * limit, totalCount)}
              </span>{' '}
              dari <span className="font-semibold text-slate-800 dark:text-slate-200">{totalCount}</span> pelanggan
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                id="prev-page-customer-btn"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <span className="px-2 font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                Halaman {page} / {totalPages}
              </span>

              <button
                type="button"
                id="next-page-customer-btn"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Customer Detail Drawer */}
      {selectedCustomerId && (
        <CustomerDetailDrawer
          customerId={selectedCustomerId}
          profile={profile}
          isOpen={Boolean(selectedCustomerId)}
          onClose={() => setSelectedCustomerId(null)}
          onCustomerUpdated={fetchCustomers}
        />
      )}

      {/* Create Customer Modal */}
      {isCreateModalOpen && (
        <CreateCustomerModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onCustomerCreated={(newCust) => {
            fetchCustomers();
            if (newCust && newCust.id) {
              setSelectedCustomerId(newCust.id);
            }
          }}
          profile={profile}
        />
      )}
    </div>
  );
};
