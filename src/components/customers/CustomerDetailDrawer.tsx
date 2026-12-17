// src/components/customers/CustomerDetailDrawer.tsx
import React, { useState, useEffect } from 'react';
import { 
  AuthProfile, 
  CustomerDetail, 
  CustomerDetailLeadItem, 
  CustomerDetailBookingItem 
} from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import {
  formatCustomerClassification,
  formatCustomerType,
  formatPipelineStage,
  formatOriginType,
  formatFollowUpType,
  formatBookingStatus,
  formatClosingAttributionStatus,
  formatCSStatus,
  formatCSCategory,
  formatPriority,
  formatServiceCode,
} from '../../lib/labels.ts';
import { normalizeWhatsApp } from '../../lib/phone.ts';
import { LeadDetailDrawer } from '../leads/LeadDetailDrawer.tsx';
import { BookingDetailDrawer } from '../bookings/BookingDetailDrawer.tsx';
import { CSTicketDetailDrawer } from '../cs/CSTicketDetailDrawer.tsx';
import { CreateCSTicketModal } from '../cs/CreateCSTicketModal.tsx';
import { EntityAuditTimeline } from '../audit/EntityAuditTimeline.tsx';
import { 
  X, 
  User, 
  Building2, 
  Phone, 
  Mail, 
  MapPin, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  Circle, 
  AlertCircle, 
  RefreshCw, 
  DollarSign, 
  FileText, 
  ExternalLink, 
  ChevronRight, 
  TrendingUp, 
  ShieldCheck, 
  Tag, 
  Headphones, 
  MessageSquare, 
  HelpCircle,
  Briefcase,
  Layers,
  ArrowUpRight,
  Info,
  Plus,
  Pencil,
  Save
} from 'lucide-react';

interface CustomerDetailDrawerProps {
  customerId: string;
  profile: AuthProfile;
  isOpen: boolean;
  onClose: () => void;
  onCustomerUpdated?: () => void;
}

type TabType = 'overview' | 'leads' | 'bookings' | 'payments' | 'timeline' | 'tickets';

export const CustomerDetailDrawer: React.FC<CustomerDetailDrawerProps> = ({
  customerId,
  profile,
  isOpen,
  onClose,
  onCustomerUpdated,
}) => {
  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('overview');

  const perms = profile.permissions || [];
  const isCS = profile.roleId === 'CUSTOMER_SERVICE' || (profile as any).role === 'CUSTOMER_SERVICE';
  const canAccessCS = perms.includes('cs:manage') || perms.includes('cs:ticket_create');
  const canCreateCSTicket = perms.includes('cs:ticket_create') || perms.includes('cs:manage');
  const canUpdateCustomer = perms.includes('customer:update');

  useEffect(() => {
    if (isCS && activeTab !== 'overview' && activeTab !== 'tickets') {
      setActiveTab('overview');
    } else if (!canAccessCS && activeTab === 'tickets') {
      setActiveTab('overview');
    }
  }, [isCS, canAccessCS, activeTab]);

  // Nested Lead Detail modal integration (reusing Phase 5E drawer)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  // Phase 5G Booking Detail modal integration
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  // Nested CS Ticket Detail modal integration
  const [selectedCSTicketId, setSelectedCSTicketId] = useState<string | null>(null);
  const [showCreateCSTicketModal, setShowCreateCSTicketModal] = useState(false);

  // Edit Customer State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    contactName: '',
    companyName: '',
    whatsapp: '',
    phone: '',
    email: '',
    customerType: 'INDIVIDUAL' as 'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT',
    city: '',
    industry: '',
    address: '',
    notes: '',
  });

  const syncEditFormFromCustomer = (c: CustomerDetail) => {
    setEditForm({
      contactName: c.contact_name || c.contactName || '',
      companyName: c.company_name || c.companyName || '',
      whatsapp: c.whatsapp || '',
      phone: c.phone || '',
      email: c.email || '',
      customerType: (c.customer_type || c.customerType || 'INDIVIDUAL') as any,
      city: c.city || '',
      industry: c.industry || '',
      address: c.address || '',
      notes: c.notes || '',
    });
  };

  const fetchCustomerDetail = async () => {
    if (!customerId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi<{ data: CustomerDetail }>(`/api/customers/${customerId}`);
      setCustomer(res.data);
      syncEditFormFromCustomer(res.data);
    } catch (err: any) {
      if (err.code === 'CUSTOMER_OUT_OF_SCOPE') {
        setError('Pelanggan ini berada di luar cakupan akses akun Anda.');
      } else {
        setError(err.message || 'Gagal memuat profil pelanggan.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    if (!editForm.contactName.trim()) {
      setEditError('Nama kontak wajib diisi.');
      return;
    }
    if (!editForm.whatsapp.trim()) {
      setEditError('Nomor WhatsApp wajib diisi.');
      return;
    }

    setSavingProfile(true);
    setEditError(null);
    setEditSuccess(null);
    try {
      await fetchApi(`/api/customers/${customer.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          contactName: editForm.contactName.trim(),
          companyName: editForm.companyName.trim() || null,
          whatsapp: editForm.whatsapp.trim(),
          phone: editForm.phone.trim() || null,
          email: editForm.email.trim() || null,
          customerType: editForm.customerType,
          city: editForm.city.trim() || null,
          industry: editForm.industry.trim() || null,
          address: editForm.address.trim() || null,
          notes: editForm.notes.trim() || null,
          expectedUpdatedAt: customer.updatedAt || customer.updated_at,
        }),
      });
      setIsEditingProfile(false);
      setEditSuccess('Profil pelanggan berhasil diperbarui.');
      await fetchCustomerDetail();
      onCustomerUpdated?.();
    } catch (err: any) {
      if (err.code === 'CONFLICT_STALE_DATA') {
        setIsEditingProfile(false);
        setEditError(err.message || 'Data pelanggan telah diperbarui oleh pengguna lain. Tampilan dimuat ulang dengan versi terbaru.');
        await fetchCustomerDetail();
        onCustomerUpdated?.();
      } else {
        setEditError(err.message || 'Gagal memperbarui data pelanggan.');
      }
    } finally {
      setSavingProfile(false);
    }
  };

  useEffect(() => {
    if (isOpen && customerId) {
      setIsEditingProfile(false);
      setEditError(null);
      setEditSuccess(null);
      fetchCustomerDetail();
    }
  }, [isOpen, customerId]);

  if (!isOpen) return null;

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
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return dateStr;
    }
  };

  // Calculations for KPI cards
  const leads = customer?.leads || [];
  const bookings = customer?.bookings || [];
  const validBookings = bookings.filter((b) => b.status !== 'CANCELLED');
  const validBookingCount = validBookings.length;
  const totalBookedValue = validBookings.reduce((sum, b) => {
    const val = typeof b.booked_value === 'string' ? parseFloat(b.booked_value) : b.booked_value;
    return sum + (isNaN(val) ? 0 : val);
  }, 0);

  const isClosedWon = validBookingCount > 0;
  const classification =
    customer?.classification ||
    (validBookingCount > 1
      ? 'REPEAT'
      : validBookingCount === 1
      ? 'NEW'
      : (customer?.csTickets?.length || 0) > 0 && leads.length === 0
      ? 'NON_SALES'
      : 'PROSPECT');
  const normalizedPhone = normalizeWhatsApp(customer?.whatsapp);
  const waUrl = normalizedPhone ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(`Halo Bapak/Ibu ${customer?.contact_name || customer?.contactName || ''}, salam dari HIBA Utama.`)}` : '#';

  // Build unified chronological timeline
  interface TimelineItem {
    id: string;
    timestamp: string;
    type: 'CUSTOMER_CREATED' | 'LEAD_CREATED' | 'FOLLOW_UP' | 'BOOKING_CREATED' | 'CS_TICKET';
    title: string;
    description: string;
    author?: string;
    badge?: string;
    meta?: any;
  }

  const timelineItems: TimelineItem[] = [];
  if (customer) {
    if (customer.created_at || customer.createdAt) {
      timelineItems.push({
        id: `cust-created-${customer.id}`,
        timestamp: customer.created_at || customer.createdAt || '',
        type: 'CUSTOMER_CREATED',
        title: 'Pelanggan Terdaftar di HIBA LOS',
        description: `Profil pelanggan dibuat dengan tipe ${formatCustomerType(customer.customer_type || customer.customerType || 'INDIVIDUAL')}`,
        badge: 'Registrasi',
      });
    }

    leads.forEach((l) => {
      timelineItems.push({
        id: `lead-${l.id}`,
        timestamp: l.created_at,
        type: 'LEAD_CREATED',
        title: `Lead Masuk: ${formatServiceCode(null, l.service_name)}`,
        description: `Sumber: ${l.source_name} • Tahap: ${formatPipelineStage(l.stage)} • Marketer: ${l.assigned_to_name || 'Belum ditugaskan'}`,
        author: l.assigned_to_name || undefined,
        badge: formatPipelineStage(l.stage),
        meta: { leadId: l.id },
      });
    });

    (customer.followUps || []).forEach((f) => {
      timelineItems.push({
        id: `followup-${f.id}`,
        timestamp: f.created_at,
        type: 'FOLLOW_UP',
        title: `Tindak Lanjut: ${formatFollowUpType(f.activity_type)}`,
        description: f.note + (f.result ? ` (Hasil: ${f.result})` : ''),
        author: f.author_name,
        badge: formatFollowUpType(f.activity_type),
      });
    });

    bookings.forEach((b) => {
      timelineItems.push({
        id: `booking-${b.id}`,
        timestamp: b.created_at || b.booking_date,
        type: 'BOOKING_CREATED',
        title: `Booking ${b.booking_number}: ${b.service_name}`,
        description: `Status: ${formatBookingStatus(b.status)} • Nilai: ${formatCurrency(b.booked_value)} • Tgl Layanan: ${formatDate(b.service_date)}`,
        badge: formatBookingStatus(b.status),
      });
    });

    (customer.csTickets || []).forEach((t) => {
      timelineItems.push({
        id: `cs-${t.id}`,
        timestamp: t.created_at,
        type: 'CS_TICKET',
        title: `Tiket CS #${t.ticket_number}: ${t.subject}`,
        description: `Kategori: ${formatCSCategory(t.category)} • Layanan: ${t.service_name} • Status: ${formatCSStatus(t.status)}`,
        badge: formatCSStatus(t.status),
      });
    });
  }

  // Sort descending (newest first)
  timelineItems.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-50 dark:bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
        <div 
          id="customer-detail-drawer"
          className="fixed inset-y-0 right-0 z-50 w-full max-w-3xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-200 animate-in slide-in-from-right duration-300"
        >
          {/* Top Bar Header */}
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-sm shrink-0">
                {(customer?.contact_name || customer?.contactName || 'C').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate max-w-full">
                    {customer?.contact_name || customer?.contactName || 'Detail Pelanggan'}
                  </h2>
                  {/* Customer Classification Badge */}
                  {!isCS && (
                    <span
                      id="customer-classification-badge"
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide border shrink-0 ${
                        classification === 'REPEAT'
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                          : classification === 'NEW'
                          ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'
                          : classification === 'NON_SALES'
                          ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30'
                          : 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/30'
                      }`}
                    >
                      {formatCustomerClassification(classification)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[200px] sm:max-w-none">{customer?.company_name || customer?.companyName || 'Perorangan'}</span>
                  {(customer?.customer_type || customer?.customerType) && (
                    <>
                      <span className="text-slate-600">•</span>
                      <span>{formatCustomerType(customer?.customer_type || customer?.customerType)}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                id="refresh-customer-btn"
                onClick={fetchCustomerDetail}
                disabled={loading}
                title="Muat Ulang Profil"
                className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                id="close-customer-drawer-btn"
                onClick={onClose}
                className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Quick Contact & Action Ribbon */}
          {customer && (
            <div className="px-4 sm:px-6 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-700 dark:text-slate-300 min-w-0">
                <div className="flex items-center gap-1.5 font-mono">
                  <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{customer.whatsapp}</span>
                </div>
                {customer.email && (
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="break-all">{customer.email}</span>
                  </div>
                )}
                {customer.city && (
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>{customer.city}</span>
                  </div>
                )}
              </div>

              {/* Direct WhatsApp Action Button */}
              {normalizedPhone && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  id="customer-whatsapp-link-btn"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs flex items-center gap-1.5 shadow-sm shadow-emerald-600/20 transition cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Hubungi via WhatsApp</span>
                  <ExternalLink className="w-3 h-3 ml-0.5 opacity-80" />
                </a>
              )}
            </div>
          )}

          {/* KPI Summary Cards */}
          {customer && !isCS && (
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-white dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 shrink-0">
              <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
                  <span className="text-[11px] font-medium">Total Lead</span>
                  <Tag className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-white">{leads.length}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Riwayat minat / inquiry</div>
              </div>

              <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
                  <span className="text-[11px] font-medium">Booking Valid</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{validBookingCount}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Booking aktif tidak dibatalkan</div>
              </div>

              <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
                  <span className="text-[11px] font-medium">Total Nilai Booking</span>
                  <DollarSign className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="text-sm sm:text-base font-bold text-amber-700 dark:text-amber-300 truncate">
                  {formatCurrency(totalBookedValue)}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Nilai komitmen armada</div>
              </div>

              <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
                  <span className="text-[11px] font-medium">Status Closing</span>
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                      isClosedWon
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                        : 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-700/50 dark:text-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {isClosedWon ? 'Closing Berhasil' : 'Dalam Proses'}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">Berdasarkan booking aktif</div>
              </div>
            </div>
          )}

          {/* Navigation Tabs */}
          <div className="px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-1 overflow-x-auto text-xs font-semibold shrink-0">
            <button
              type="button"
              id="customer-tab-overview"
              onClick={() => setActiveTab('overview')}
              className={`px-3.5 py-3 border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                activeTab === 'overview'
                  ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/5'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <User className="w-4 h-4" />
              <span>Identitas</span>
            </button>
            {!isCS && (
              <>
                <button
                  type="button"
                  id="customer-tab-leads"
                  onClick={() => setActiveTab('leads')}
                  className={`px-3.5 py-3 border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'leads'
                      ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/5'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Tag className="w-4 h-4" />
                  <span>Riwayat Lead ({leads.length})</span>
                </button>
                <button
                  type="button"
                  id="customer-tab-bookings"
                  onClick={() => setActiveTab('bookings')}
                  className={`px-3.5 py-3 border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'bookings'
                      ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/5'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Briefcase className="w-4 h-4" />
                  <span>Riwayat Booking ({bookings.length})</span>
                </button>
                <button
                  type="button"
                  id="customer-tab-payments"
                  onClick={() => setActiveTab('payments')}
                  className={`px-3.5 py-3 border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'payments'
                      ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/5'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <DollarSign className="w-4 h-4" />
                  <span>Ringkasan Pembayaran</span>
                </button>
                <button
                  type="button"
                  id="customer-tab-timeline"
                  onClick={() => setActiveTab('timeline')}
                  className={`px-3.5 py-3 border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'timeline'
                      ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/5'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span>Timeline ({timelineItems.length})</span>
                </button>
              </>
            )}
            {canAccessCS && (
              <button
                type="button"
                id="customer-tab-cs-tickets"
                onClick={() => setActiveTab('tickets')}
                className={`px-3.5 py-3 border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                  activeTab === 'tickets'
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/5'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Headphones className="w-4 h-4" />
                <span>Tiket CS ({(customer?.csTickets || []).length})</span>
              </button>
            )}
          </div>

          {/* Drawer Body Content */}
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 sm:space-y-6">
            {loading && (
              <div className="p-12 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 space-y-3">
                <RefreshCw className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
                <p className="text-xs">Memuat data profil pelanggan dari database...</p>
              </div>
            )}

            {error && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-rose-800 dark:text-rose-200">Gagal Mengakses Pelanggan</p>
                  <p>{error}</p>
                </div>
              </div>
            )}

            {!loading && !error && customer && (
              <>
                {/* TAB 1: OVERVIEW & IDENTITAS LENGKAP */}
                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    {/* Classification Explanatory Card (Hidden for CS) */}
                    {!isCS && (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-300 dark:border-slate-700 flex items-start gap-3">
                        <Info className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                        <div className="text-xs space-y-1">
                          <p className="font-semibold text-slate-800 dark:text-slate-200">
                            Klasifikasi Pelanggan: <span className="text-blue-600 dark:text-blue-400">{formatCustomerClassification(classification)}</span>
                          </p>
                          <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                            {classification === 'REPEAT'
                              ? 'Pelanggan telah memiliki lebih dari 1 booking valid yang terkonfirmasi di sistem HIBA Group.'
                              : classification === 'NEW'
                              ? 'Pelanggan telah memiliki tepat 1 booking valid terkonfirmasi di sistem HIBA Group.'
                              : classification === 'NON_SALES'
                              ? 'Pelanggan tercatat pada layanan non-sales/CS (AKAP, Hiba Bandara, Komplain, Kehilangan, atau Lain-lain) dan belum memiliki prospek layanan komersial.'
                              : 'Pelanggan belum memiliki riwayat booking valid (prospek pemesanan layanan komersial).'}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            *Status Non-Sales, Prospek, Pelanggan Baru, dan Pelanggan Berulang dihitung otomatis. Jika pelanggan Non-Sales memesan layanan komersial, statusnya otomatis berubah menjadi Prospek/Pelanggan tanpa mengganggu riwayat tiket sebelumnya.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Identitas Detail Grid / Edit Form */}
                    <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2">
                          <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <span>Data Identitas Pelanggan</span>
                        </h3>
                        {canUpdateCustomer && !isEditingProfile && (
                          <button
                            type="button"
                            id="edit-customer-profile-btn"
                            onClick={() => {
                              syncEditFormFromCustomer(customer);
                              setEditError(null);
                              setEditSuccess(null);
                              setIsEditingProfile(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 text-xs font-semibold transition cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit Profil</span>
                          </button>
                        )}
                      </div>

                      {editSuccess && (
                        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>{editSuccess}</span>
                        </div>
                      )}

                      {editError && (
                        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{editError}</span>
                        </div>
                      )}

                      {isEditingProfile ? (
                        <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Nama Kontak <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                value={editForm.contactName}
                                onChange={(e) => setEditForm({ ...editForm, contactName: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Nama Perusahaan / Instansi
                              </label>
                              <input
                                type="text"
                                value={editForm.companyName}
                                onChange={(e) => setEditForm({ ...editForm, companyName: e.target.value })}
                                placeholder="Kosongkan jika perorangan"
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                WhatsApp <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                value={editForm.whatsapp}
                                onChange={(e) => setEditForm({ ...editForm, whatsapp: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Nomor Telepon Lain
                              </label>
                              <input
                                type="text"
                                value={editForm.phone}
                                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Alamat Email
                              </label>
                              <input
                                type="email"
                                value={editForm.email}
                                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Tipe Pelanggan
                              </label>
                              <select
                                value={editForm.customerType}
                                onChange={(e) => setEditForm({ ...editForm, customerType: e.target.value as any })}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                              >
                                <option value="INDIVIDUAL">Perorangan</option>
                                <option value="CORPORATE">Perusahaan / B2B</option>
                                <option value="GOVERNMENT">Pemerintahan / BUMN</option>
                                <option value="EDUCATION">Sekolah / Kampus / Yayasan</option>
                                <option value="AGENT">Agen / Biro Perjalanan</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Kota / Domisili
                              </label>
                              <input
                                type="text"
                                value={editForm.city}
                                onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Sektor / Industri
                              </label>
                              <input
                                type="text"
                                value={editForm.industry}
                                onChange={(e) => setEditForm({ ...editForm, industry: e.target.value })}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Alamat Lengkap
                            </label>
                            <textarea
                              rows={2}
                              value={editForm.address}
                              onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Catatan Khusus
                            </label>
                            <textarea
                              rows={2}
                              value={editForm.notes}
                              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                            <button
                              type="button"
                              disabled={savingProfile}
                              onClick={() => {
                                setIsEditingProfile(false);
                                setEditError(null);
                                syncEditFormFromCustomer(customer);
                              }}
                              className="px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 font-semibold transition cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="submit"
                              disabled={savingProfile}
                              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-sm transition disabled:opacity-50 cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{savingProfile ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Nama Kontak</span>
                              <span className="font-semibold text-slate-900 dark:text-white text-sm">
                                {customer.contact_name || customer.contactName}
                              </span>
                            </div>

                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Nama Perusahaan</span>
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {customer.company_name || customer.companyName || '- (Perorangan)'}
                              </span>
                            </div>

                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">WhatsApp</span>
                              <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                                {customer.whatsapp}
                              </span>
                            </div>

                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Nomor Telepon Lain</span>
                              <span className="font-mono text-slate-700 dark:text-slate-300">
                                {customer.phone || '-'}
                              </span>
                            </div>

                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Alamat Email</span>
                              <span className="text-slate-700 dark:text-slate-300 break-all">
                                {customer.email || '-'}
                              </span>
                            </div>

                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Tipe Pelanggan</span>
                              <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                                (customer.customer_type || customer.customerType) === 'CORPORATE'
                                  ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20'
                                  : 'bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300'
                              }`}>
                                {formatCustomerType(customer.customer_type || customer.customerType || 'INDIVIDUAL')}
                              </span>
                            </div>

                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Kota / Domisili</span>
                              <span className="text-slate-700 dark:text-slate-300">
                                {customer.city || '-'}
                              </span>
                            </div>

                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Sektor / Industri</span>
                              <span className="text-slate-700 dark:text-slate-300">
                                {customer.industry || '-'}
                              </span>
                            </div>
                          </div>

                          {customer.address && (
                            <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 text-xs">
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Alamat Lengkap</span>
                              <p className="text-slate-700 dark:text-slate-300">{customer.address}</p>
                            </div>
                          )}

                          {customer.notes && (
                            <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 text-xs">
                              <span className="text-slate-500 dark:text-slate-400 block text-[11px] mb-1">Catatan Khusus</span>
                              <p className="text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                                {customer.notes}
                              </p>
                            </div>
                          )}

                          <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-4 text-[11px] text-slate-500">
                            <div>
                              <span>Terdaftar Pada: </span>
                              <span className="text-slate-500 dark:text-slate-400">{formatDate(customer.created_at || customer.createdAt)}</span>
                            </div>
                            <div>
                              <span>Terakhir Diperbarui: </span>
                              <span className="text-slate-500 dark:text-slate-400">{formatDate(customer.updated_at || customer.updatedAt)}</span>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <EntityAuditTimeline
                      events={customer.auditTimeline || []}
                      title="Riwayat Perubahan Profil Pelanggan"
                      emptyText="Belum ada perubahan data profil pelanggan."
                    />
                  </div>
                )}

                {/* TAB 2: RIWAYAT LEAD (LEAD HISTORY) */}
                {!isCS && activeTab === 'leads' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Riwayat Lead Pelanggan</h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Daftar lead yang terhubung dengan pelanggan ini (sesuai hak akses Anda)
                        </p>
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg shrink-0">
                        {leads.length} Lead
                      </span>
                    </div>

                    {leads.length === 0 ? (
                      <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                        <Tag className="w-8 h-8 text-slate-600 mx-auto" />
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Belum Ada Riwayat Lead</p>
                        <p className="text-[11px] text-slate-500">
                          Belum ada data prospek atau lead aktif yang terdaftar untuk pelanggan ini dalam cakupan akses Anda.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {leads.map((lead) => {
                          const leadClosedWon = lead.is_closed_won || lead.closing_status === 'CLOSED_WON';
                          return (
                            <div
                              key={lead.id}
                              className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 hover:border-blue-500/40 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                            >
                              <div className="space-y-1.5 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  {(lead.leadNumber || lead.lead_number) && (
                                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-800 dark:text-slate-200">
                                      {lead.leadNumber || lead.lead_number}
                                    </span>
                                  )}
                                  <span className="text-xs font-bold text-slate-900 dark:text-white">{lead.service_name}</span>
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                                    Tahap: {formatPipelineStage(lead.stage)}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                      leadClosedWon
                                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                        : 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-700/50 dark:text-slate-300 dark:border-slate-600'
                                    }`}
                                  >
                                    {leadClosedWon ? 'Closing Berhasil' : 'Dalam Proses'}
                                  </span>
                                  {(lead.related_lead_count || 0) > 0 && (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                                      {lead.related_lead_count} Relasi
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                                  <span>Sumber: <strong className="text-slate-700 dark:text-slate-300">{lead.source_name}</strong></span>
                                  <span>•</span>
                                  <span>Lead Owner: <strong className="text-slate-700 dark:text-slate-300">{lead.initial_owner_name || lead.assigned_to_name || '-'}</strong></span>
                                  <span>•</span>
                                  <span>Closing Owner: <strong className={lead.closing_owner_name ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}>{lead.closing_owner_name || 'Kosong'}</strong></span>
                                  {lead.registered_name && (
                                    <>
                                      <span>•</span>
                                      <span>Pendaftar: <strong className="text-indigo-600 dark:text-indigo-400">{lead.registered_name}</strong></span>
                                    </>
                                  )}
                                </div>
                                {lead.need_description && (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 italic">
                                    "{lead.need_description}"
                                  </p>
                                )}
                                <div className="text-[10px] text-slate-500">
                                  Masuk: {formatDate(lead.created_at)}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => setSelectedLeadId(lead.id)}
                                className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-700 dark:text-blue-300 hover:text-slate-900 dark:hover:text-white border border-blue-500/30 text-xs font-medium transition flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                              >
                                <span>Detail Lead</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: RIWAYAT BOOKING (BOOKING HISTORY) */}
                {!isCS && activeTab === 'bookings' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Riwayat Pemesanan (Booking)</h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Booking valid: <span className="text-emerald-600 dark:text-emerald-400 font-semibold">status aktif (tidak dibatalkan)</span>.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-xs shrink-0">
                        <span className="text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                          Total: {bookings.length} ({validBookingCount} Valid)
                        </span>
                      </div>
                    </div>

                    {bookings.length === 0 ? (
                      <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                        <Briefcase className="w-8 h-8 text-slate-600 mx-auto" />
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Belum Ada Riwayat Booking</p>
                        <p className="text-[11px] text-slate-500">
                          Pelanggan ini belum memiliki pemesanan atau booking armada yang terdaftar.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {bookings.map((booking) => {
                          const isCancelled = booking.status === 'CANCELLED';
                          return (
                            <div
                              key={booking.id}
                              onClick={() => setSelectedBookingId(booking.id)}
                              className={`p-4 rounded-xl border transition space-y-2.5 cursor-pointer hover:border-slate-400 dark:hover:border-slate-600 ${
                                isCancelled
                                  ? 'bg-rose-50/70 dark:bg-rose-950/10 border-rose-200 dark:border-rose-900/30 opacity-75'
                                  : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-white hover:text-blue-400 transition">
                                    {booking.booking_number}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                      booking.status === 'COMPLETED'
                                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                        : booking.status === 'CONFIRMED'
                                        ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'
                                        : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                    }`}
                                  >
                                    {formatBookingStatus(booking.status)}
                                  </span>
                                  {!isCancelled && (
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 px-1.5 py-0.5 rounded border border-emerald-500/20">
                                      Booking Valid
                                    </span>
                                  )}
                                  {booking.closing_attribution_status && booking.closing_attribution_status !== 'DIRECT' && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                                      {formatClosingAttributionStatus(booking.closing_attribution_status)}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 sm:gap-3">
                                  <div className="text-xs font-bold text-amber-600 dark:text-amber-400 font-mono">
                                    {formatCurrency(booking.booked_value)}
                                  </div>
                                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white">
                                    Detail
                                  </span>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                <div>
                                  <span>Layanan: </span>
                                  <span className="text-slate-700 dark:text-slate-300 font-medium">{booking.service_name}</span>
                                </div>
                                <div>
                                  <span>Tgl Pemesanan: </span>
                                  <span className="text-slate-700 dark:text-slate-300">{formatDate(booking.booking_date)}</span>
                                </div>
                                <div>
                                  <span>Tgl Layanan: </span>
                                  <span className="text-slate-700 dark:text-slate-300">{formatDate(booking.service_date)}</span>
                                </div>
                                <div>
                                  <span>Closing Owner: </span>
                                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{booking.closing_owner_name || '-'}</span>
                                </div>
                                {booking.registered_name && (
                                  <div>
                                    <span>Pendaftar: </span>
                                    <span className="text-indigo-600 dark:text-indigo-400 font-medium">{booking.registered_name}</span>
                                  </div>
                                )}
                                {booking.co_contributor_name && (
                                  <div>
                                    <span>Pendukung: </span>
                                    <span className="text-slate-700 dark:text-slate-300 font-medium">{booking.co_contributor_name}</span>
                                  </div>
                                )}
                              </div>

                              {isCancelled && booking.cancellation_reason && (
                                <div className="p-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-900/50 rounded-lg text-[11px] text-rose-700 dark:text-rose-300 flex items-start gap-1.5">
                                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                                  <span>Alasan Pembatalan: {booking.cancellation_reason}</span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 4: RINGKASAN PEMBAYARAN (PAYMENT SUMMARY) */}
                {!isCS && activeTab === 'payments' && (() => {
                  const totalCollected = Number(customer.totalPaymentsCollected || 0);
                  const remainingBalance = Math.max(0, totalBookedValue - totalCollected);
                  return (
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Ringkasan Nilai &amp; Pembayaran</h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Akumulasi komitmen transaksi dan pembayaran yang tercatat pada seluruh booking valid pelanggan ini
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">Total Nilai Booking</span>
                          <div className="text-lg font-bold text-amber-700 dark:text-amber-300 font-mono">
                            {formatCurrency(totalBookedValue)}
                          </div>
                          <p className="text-[10px] text-slate-500">
                            Dari {validBookingCount} booking valid
                          </p>
                        </div>

                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">Pembayaran Diterima</span>
                          <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                            {formatCurrency(totalCollected)}
                          </div>
                          <p className="text-[10px] text-slate-500">
                            Total kas tercatat di sistem
                          </p>
                        </div>

                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">Sisa Tagihan</span>
                          <div className={`text-lg font-bold font-mono ${remainingBalance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}`}>
                            {formatCurrency(remainingBalance)}
                          </div>
                          <p className="text-[10px] text-slate-500">
                            {remainingBalance === 0 && totalBookedValue > 0
                              ? 'Seluruh booking lunas'
                              : remainingBalance > 0
                              ? 'Belum lunas / menunggu pelunasan'
                              : 'Belum ada tagihan'}
                          </p>
                        </div>
                      </div>

                      {validBookings.length > 0 && (
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                              Kelola Pembayaran Per Booking
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Klik booking untuk mencatat atau melihat rincian setoran
                            </span>
                          </div>
                          <div className="space-y-2">
                            {validBookings.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => setSelectedBookingId(b.id)}
                                className="w-full p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-500/40 transition flex flex-wrap items-center justify-between gap-2 text-xs cursor-pointer text-left"
                              >
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                  <span className="font-mono font-bold text-slate-900 dark:text-white">{b.booking_number}</span>
                                  <span className="text-slate-500 dark:text-slate-400 truncate">{b.service_name}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 ml-auto">
                                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                                    {formatCurrency(b.booked_value)}
                                  </span>
                                  <ChevronRight className="w-4 h-4 text-slate-400" />
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Financial Integrity Note */}
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-700/60 text-xs space-y-2">
                        <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                          <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <span>Integritas Data Keuangan HIBA LOS</span>
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-slate-500 dark:text-slate-400 text-[11px] leading-relaxed">
                          <li>
                            <strong>Nilai Booking ≠ Pembayaran Diterima:</strong> Nilai Booking mencerminkan total komitmen kontrak armada pada saat booking diterbitkan.
                          </li>
                          <li>
                            <strong>Status Closing:</strong> Ditentukan oleh keberadaan minimal satu booking aktif (tidak dibatalkan).
                          </li>
                          <li>
                            <strong>Klasifikasi Pelanggan:</strong>{' '}
                            {classification === 'REPEAT'
                              ? 'Pelanggan Berulang (>1 booking valid)'
                              : classification === 'NEW'
                              ? 'Pelanggan Baru (1 booking valid)'
                              : classification === 'NON_SALES'
                              ? 'Non-Sales (khusus layanan operasional/CS atau non-komersial)'
                              : 'Prospek (belum memiliki booking valid)'}.
                          </li>
                        </ul>
                      </div>
                    </div>
                  );
                })()}

                {/* TAB 5: TIMELINE PELANGGAN (CUSTOMER TIMELINE) */}
                {!isCS && activeTab === 'timeline' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Kronologis Aktivitas Pelanggan</h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Jejak riwayat interaksi, lead, tindak lanjut, pemesanan, dan layanan pelanggan
                        </p>
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg shrink-0">
                        {timelineItems.length} Aktivitas
                      </span>
                    </div>

                    {timelineItems.length === 0 ? (
                      <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                        <Clock className="w-8 h-8 text-slate-600 mx-auto" />
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Belum Ada Aktivitas Terjadwal</p>
                      </div>
                    ) : (
                      <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-800">
                        {timelineItems.map((item) => (
                          <div key={item.id} className="relative group">
                            {/* Dot Icon */}
                            <div className={`absolute -left-6 top-1 w-5 h-5 rounded-full border-2 border-slate-900 flex items-center justify-center ${
                              item.type === 'CUSTOMER_CREATED'
                                ? 'bg-blue-500'
                                : item.type === 'LEAD_CREATED'
                                ? 'bg-amber-500'
                                : item.type === 'BOOKING_CREATED'
                                ? 'bg-emerald-500'
                                : item.type === 'CS_TICKET'
                                ? 'bg-rose-500'
                                : 'bg-indigo-500'
                            }`}>
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            </div>

                            {/* Card Item */}
                            <div 
                              onClick={() => {
                                if (item.type === 'CS_TICKET' && canAccessCS) {
                                  setSelectedCSTicketId(item.id.replace('cs-', ''));
                                } else if (item.type === 'LEAD_CREATED') {
                                  setSelectedLeadId(item.id.replace('lead-', ''));
                                } else if (item.type === 'BOOKING_CREATED') {
                                  setSelectedBookingId(item.id.replace('booking-', ''));
                                }
                              }}
                              className={`p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 group-hover:border-slate-600 transition space-y-1 ${
                                (item.type === 'CS_TICKET' && canAccessCS) || item.type === 'LEAD_CREATED' || item.type === 'BOOKING_CREATED' ? 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/70' : ''
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-xs font-bold text-slate-900 dark:text-white break-words">{item.title}</span>
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0 font-mono">
                                  {formatDate(item.timestamp)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-700 dark:text-slate-300 break-words">{item.description}</p>
                              <div className="flex items-center gap-2 pt-1">
                                {item.badge && (
                                  <span className="px-2 py-0.5 rounded text-[9px] font-semibold bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300">
                                    {item.badge}
                                  </span>
                                )}
                                {item.author && (
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                    Oleh: <strong className="text-slate-700 dark:text-slate-300">{item.author}</strong>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 6: CUSTOMER SERVICE TICKETS */}
                {canAccessCS && activeTab === 'tickets' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <Headphones className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>Daftar Tiket Customer Service</span>
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Layanan penanganan non-sales (AKAP, Bandara, Komplain, Kehilangan)
                        </p>
                      </div>
                      {canCreateCSTicket && (
                        <button
                          type="button"
                          id="create-customer-cs-ticket-btn"
                          onClick={() => setShowCreateCSTicketModal(true)}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Buat Tiket CS</span>
                        </button>
                      )}
                    </div>

                    {(!customer.csTickets || customer.csTickets.length === 0) ? (
                      <div className="p-10 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                        <Headphones className="w-10 h-10 text-slate-600 mx-auto" />
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Belum Ada Tiket Customer Service</p>
                          <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                            Pelanggan ini belum pernah melaporkan keluhan atau memiliki tiket layanan non-sales.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {customer.csTickets.map((t) => (
                          <div
                            key={t.id}
                            onClick={() => setSelectedCSTicketId(t.id)}
                            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 hover:border-blue-500/40 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition cursor-pointer space-y-2 group"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-blue-600 dark:text-blue-400 text-xs group-hover:text-blue-300">
                                  {t.ticket_number}
                                </span>
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-600">
                                  {t.service_name || 'Layanan CS'}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                                  {formatCSStatus(t.status)}
                                </span>
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                  {formatDate(t.created_at)}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-0.5">
                              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 break-words">{t.subject}</h4>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                <span>Kategori: <strong className="text-slate-700 dark:text-slate-300">{formatCSCategory(t.category)}</strong></span>
                                <span>Prioritas: <strong className="text-slate-700 dark:text-slate-300">{formatPriority(t.priority)}</strong></span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Integration: Nested Lead Detail Drawer from Phase 5E */}
      {selectedLeadId && (
        <LeadDetailDrawer
          leadId={selectedLeadId}
          profile={profile}
          isOpen={Boolean(selectedLeadId)}
          onClose={() => setSelectedLeadId(null)}
          onLeadUpdated={fetchCustomerDetail}
        />
      )}

      {/* Integration: Nested Booking Detail Drawer for Phase 5G */}
      {selectedBookingId && (
        <BookingDetailDrawer
          bookingId={selectedBookingId}
          isOpen={Boolean(selectedBookingId)}
          onClose={() => setSelectedBookingId(null)}
          onBookingUpdated={fetchCustomerDetail}
          onViewLead={(leadId) => {
            setSelectedBookingId(null);
            setSelectedLeadId(leadId);
          }}
          profile={profile}
        />
      )}

      {/* Integration: Nested CS Ticket Detail Drawer for Phase 5H */}
      {selectedCSTicketId && (
        <CSTicketDetailDrawer
          ticketId={selectedCSTicketId}
          profile={profile}
          onClose={() => setSelectedCSTicketId(null)}
          onUpdated={fetchCustomerDetail}
        />
      )}

      {/* Integration: Create CS Ticket for this customer */}
      {showCreateCSTicketModal && (
        <CreateCSTicketModal
          profile={profile}
          initialCustomerId={customer?.id}
          initialCustomerName={customer?.contact_name || customer?.contactName}
          onClose={() => setShowCreateCSTicketModal(false)}
          onSuccess={() => {
            setShowCreateCSTicketModal(false);
            fetchCustomerDetail();
          }}
        />
      )}
    </>
  );
};
