// src/components/bookings/BookingDetailDrawer.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { normalizeWhatsApp } from '../../lib/phone.ts';
import {
  formatBookingStatus,
  formatClosingAttributionStatus,
  formatCustomerClassification,
  formatInvoiceStatus,
  formatOriginType,
  formatPaymentMethod,
  formatServiceCode,
} from '../../lib/labels.ts';
import { AuthProfile, BookingDetail, MasterUser } from '../../types.ts';
import { EntityAuditTimeline } from '../audit/EntityAuditTimeline.tsx';
import { 
  X, 
  ReceiptText, 
  Building2, 
  User, 
  Calendar, 
  DollarSign, 
  FileText, 
  CheckCircle2, 
  AlertTriangle, 
  RefreshCw, 
  ExternalLink,
  Ban,
  ShieldAlert,
  Info,
  Clock,
  Truck,
  Hash,
  MessageSquare,
  Pencil,
  Save,
  Plus,
  CreditCard,
  RotateCcw,
  Award,
  Users
} from 'lucide-react';

interface BookingDetailDrawerProps {
  bookingId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onBookingUpdated?: () => void;
  onViewLead?: (leadId: string) => void;
  profile: AuthProfile;
}

export const BookingDetailDrawer: React.FC<BookingDetailDrawerProps> = ({
  bookingId,
  isOpen,
  onClose,
  onBookingUpdated,
  onViewLead,
  profile,
}) => {
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Void / Cancellation Modal State
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  // Edit Booking State
  const [isEditingBooking, setIsEditingBooking] = useState(false);
  const [savingBooking, setSavingBooking] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    bookedValue: '',
    serviceDate: '',
    serviceEndDate: '',
    invoiceNumber: '',
    invoiceDate: '',
    invoiceStatus: '',
    suratJalanNumber: '',
    notes: '',
  });

  // Status Transition State (COMPLETED / Reopen)
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Record Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMethod: 'BANK_TRANSFER' as 'BANK_TRANSFER' | 'GIRO' | 'CASH' | 'OTHER',
    referenceNumber: '',
    notes: '',
  });

  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Closing Attribution & Special Co-Contributor Modals
  const [marketersList, setMarketersList] = useState<MasterUser[]>([]);
  const [loadingMarketers, setLoadingMarketers] = useState(false);

  const [showAttributionModal, setShowAttributionModal] = useState(false);
  const [attrAction, setAttrAction] = useState<'CORRECT_OWNER' | 'APPROVE_SPECIAL' | 'REJECT_SPECIAL'>('CORRECT_OWNER');
  const [attrClosingOwnerId, setAttrClosingOwnerId] = useState('');
  const [attrCoContributorId, setAttrCoContributorId] = useState('');
  const [attrReason, setAttrReason] = useState('');
  const [savingAttr, setSavingAttr] = useState(false);
  const [attrError, setAttrError] = useState<string | null>(null);

  const [showRequestAttrModal, setShowRequestAttrModal] = useState(false);
  const [reqCoContributorId, setReqCoContributorId] = useState('');
  const [reqReason, setReqReason] = useState('');
  const [savingReqAttr, setSavingReqAttr] = useState(false);
  const [reqAttrError, setReqAttrError] = useState<string | null>(null);

  // RBAC permissions
  const perms = profile.permissions || [];
  const canVoidBooking = perms.includes('booking:void');
  const canUpdateBooking = perms.includes('booking:update');
  const canOverrideAttribution = perms.includes('booking:attribute_override');
  const isMarketing = profile.roleId === 'MARKETING';
  const isPrivateSelfSourced = booking?.originType === 'MARKETING_SELF_SOURCED';
  const canManagePrivateLifecycle = isMarketing && isPrivateSelfSourced;
  const canCancelThisBooking = canVoidBooking || canManagePrivateLifecycle;
  const canReopenThisBooking = canUpdateBooking && (canVoidBooking || canManagePrivateLifecycle);

  const toDateInput = (val: string | null | undefined) => {
    if (!val) return '';
    return String(val).slice(0, 10);
  };

  const syncEditFormFromBooking = (b: BookingDetail) => {
    setEditForm({
      bookedValue: String(b.bookedValue ?? ''),
      serviceDate: toDateInput(b.serviceDate),
      serviceEndDate: toDateInput(b.serviceEndDate),
      invoiceNumber: b.invoiceNumber || '',
      invoiceDate: toDateInput(b.invoiceDate),
      invoiceStatus: b.invoiceStatus || '',
      suratJalanNumber: b.suratJalanNumber || '',
      notes: b.notes || '',
    });
  };

  const loadBookingDetail = useCallback(async () => {
    if (!bookingId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi<{ data: BookingDetail }>(`/api/bookings/${bookingId}`);
      setBooking(res.data);
      syncEditFormFromBooking(res.data);
    } catch (err: any) {
      if (err.code === 'FORBIDDEN_BOOKING_SCOPE') {
        setError('Akses Dibatasi: Anda tidak memiliki izin untuk melihat dokumen booking ini (di luar lingkup penugasan Anda).');
      } else if (err.code === 'BOOKING_NOT_FOUND') {
        setError('Dokumen booking tidak ditemukan atau sudah dihapus.');
      } else {
        setError(err.message || 'Gagal memuat rincian dokumen booking.');
      }
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  const loadMarketers = useCallback(async () => {
    if (marketersList.length > 0) return;
    setLoadingMarketers(true);
    try {
      const res = await fetchApi<{ data: MasterUser[] }>('/api/master/users/marketing');
      setMarketersList(res.data || []);
    } catch (err) {
      console.error('Failed to load marketers for attribution:', err);
    } finally {
      setLoadingMarketers(false);
    }
  }, [marketersList.length]);

  useEffect(() => {
    if (isOpen && bookingId) {
      setIsEditingBooking(false);
      setEditError(null);
      setShowPaymentModal(false);
      setPaymentError(null);
      setShowAttributionModal(false);
      setAttrError(null);
      setShowRequestAttrModal(false);
      setReqAttrError(null);
      setActionNotice(null);
      loadBookingDetail();
    } else {
      setBooking(null);
      setError(null);
      setShowVoidModal(false);
      setCancellationReason('');
      setVoidError(null);
      setIsEditingBooking(false);
      setShowPaymentModal(false);
      setShowAttributionModal(false);
      setShowRequestAttrModal(false);
      setActionNotice(null);
    }
  }, [isOpen, bookingId, loadBookingDetail]);

  const openAttributionModal = (defaultAction: 'CORRECT_OWNER' | 'APPROVE_SPECIAL' | 'REJECT_SPECIAL') => {
    if (!booking) return;
    loadMarketers();
    setAttrAction(defaultAction);
    setAttrClosingOwnerId(booking.closingOwnerId || booking.assignedTo || '');
    setAttrCoContributorId(booking.coContributorId || '');
    setAttrReason('');
    setAttrError(null);
    setShowAttributionModal(true);
  };

  const openRequestAttrModal = () => {
    if (!booking) return;
    loadMarketers();
    setReqCoContributorId(booking.coContributorId || '');
    setReqReason('');
    setReqAttrError(null);
    setShowRequestAttrModal(true);
  };

  const handleSaveAttribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    if (!attrReason.trim()) {
      setAttrError('Alasan perubahan atau persetujuan atribusi wajib diisi untuk jejak audit.');
      return;
    }
    if (attrAction === 'APPROVE_SPECIAL' && !attrCoContributorId) {
      setAttrError('Pilih Marketing kontributor pendukung untuk menyetujui atribusi khusus.');
      return;
    }

    setSavingAttr(true);
    setAttrError(null);
    setActionNotice(null);
    try {
      await fetchApi(`/api/bookings/${booking.id}/attribution`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: attrAction,
          closingOwnerId: attrClosingOwnerId || undefined,
          coContributorId:
            attrAction === 'REJECT_SPECIAL'
              ? null
              : attrCoContributorId || null,
          reason: attrReason.trim(),
        }),
      });
      setShowAttributionModal(false);
      setActionNotice(
        attrAction === 'APPROVE_SPECIAL'
          ? 'Atribusi khusus multi-marketing disetujui. Revenue tetap tercatat penuh pada Closing Owner utama.'
          : attrAction === 'REJECT_SPECIAL'
          ? 'Pengajuan atribusi khusus ditolak.'
          : 'Atribusi Closing Owner berhasil dikoreksi dan dicatat di audit trail.'
      );
      await loadBookingDetail();
      onBookingUpdated?.();
    } catch (err: any) {
      setAttrError(err.message || 'Gagal memperbarui atribusi closing.');
    } finally {
      setSavingAttr(false);
    }
  };

  const handleRequestSpecialAttribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    if (!reqCoContributorId) {
      setReqAttrError('Pilih personel Marketing kontributor pendukung.');
      return;
    }
    if (!reqReason.trim()) {
      setReqAttrError('Jelaskan kontribusi kedua pihak pada peluang transaksi ini.');
      return;
    }

    setSavingReqAttr(true);
    setReqAttrError(null);
    setActionNotice(null);
    try {
      await fetchApi(`/api/bookings/${booking.id}/attribution/request`, {
        method: 'POST',
        body: JSON.stringify({
          coContributorId: reqCoContributorId,
          reason: reqReason.trim(),
        }),
      });
      setShowRequestAttrModal(false);
      setActionNotice('Pengajuan atribusi khusus terkirim untuk ditinjau Supervisor / Master Admin.');
      await loadBookingDetail();
      onBookingUpdated?.();
    } catch (err: any) {
      setReqAttrError(err.message || 'Gagal mengirim pengajuan atribusi khusus.');
    } finally {
      setSavingReqAttr(false);
    }
  };

  const handleSaveBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    setSavingBooking(true);
    setEditError(null);
    setActionNotice(null);

    try {
      const payload: Record<string, any> = {
        serviceDate: editForm.serviceDate || undefined,
        serviceEndDate: editForm.serviceEndDate || null,
        invoiceNumber: editForm.invoiceNumber.trim() || null,
        invoiceDate: editForm.invoiceDate || null,
        invoiceStatus: editForm.invoiceStatus || null,
        suratJalanNumber: editForm.suratJalanNumber.trim() || null,
        notes: editForm.notes.trim() || null,
        expectedUpdatedAt: booking.updatedAt,
      };
      if (!(isMarketing && booking.status !== 'CONFIRMED')) {
        payload.bookedValue = editForm.bookedValue;
      }

      await fetchApi(`/api/bookings/${booking.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      setIsEditingBooking(false);
      setActionNotice('Perubahan dokumen booking berhasil disimpan.');
      await loadBookingDetail();
      onBookingUpdated?.();
    } catch (err: any) {
      if (err.code === 'CONFLICT_STALE_DATA') {
        setIsEditingBooking(false);
        setEditError(err.message || 'Data booking telah diperbarui pengguna lain. Tampilan dimuat ulang dengan versi terbaru.');
        await loadBookingDetail();
        onBookingUpdated?.();
      } else {
        setEditError(err.message || 'Gagal memperbarui dokumen booking.');
      }
    } finally {
      setSavingBooking(false);
    }
  };

  const handleTransitionStatus = async (targetStatus: 'CONFIRMED' | 'COMPLETED') => {
    if (!booking) return;
    setUpdatingStatus(true);
    setActionNotice(null);
    setEditError(null);
    try {
      await fetchApi(`/api/bookings/${booking.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: targetStatus,
          expectedUpdatedAt: booking.updatedAt,
        }),
      });
      setActionNotice(
        targetStatus === 'COMPLETED'
          ? 'Booking berhasil ditandai selesai.'
          : 'Booking berhasil dibuka kembali menjadi Terkonfirmasi.'
      );
      await loadBookingDetail();
      onBookingUpdated?.();
    } catch (err: any) {
      if (err.code === 'CONFLICT_STALE_DATA') {
        setEditError(err.message || 'Data booking telah diperbarui pengguna lain. Tampilan dimuat ulang dengan versi terbaru.');
        await loadBookingDetail();
        onBookingUpdated?.();
      } else {
        setEditError(err.message || 'Gagal memperbarui status booking.');
      }
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    const numAmount = parseFloat(paymentForm.amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setPaymentError('Nominal pembayaran harus lebih besar dari 0.');
      return;
    }

    setSavingPayment(true);
    setPaymentError(null);
    setActionNotice(null);
    try {
      await fetchApi(`/api/bookings/${booking.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: numAmount,
          paymentDate: paymentForm.paymentDate,
          paymentMethod: paymentForm.paymentMethod,
          referenceNumber: paymentForm.referenceNumber.trim() || null,
          notes: paymentForm.notes.trim() || null,
        }),
      });
      setShowPaymentModal(false);
      setPaymentForm({
        amount: '',
        paymentDate: new Date().toISOString().split('T')[0],
        paymentMethod: 'BANK_TRANSFER',
        referenceNumber: '',
        notes: '',
      });
      setActionNotice('Pembayaran berhasil dicatat dan status tagihan diperbarui.');
      await loadBookingDetail();
      onBookingUpdated?.();
    } catch (err: any) {
      setPaymentError(err.message || 'Gagal mencatat pembayaran.');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleVoidBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;

    if (!cancellationReason.trim()) {
      setVoidError('Alasan pembatalan wajib diisi.');
      return;
    }

    setVoiding(true);
    setVoidError(null);
    try {
      await fetchApi(`/api/bookings/${booking.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancellationReason.trim() }),
      });

      setShowVoidModal(false);
      setCancellationReason('');
      await loadBookingDetail();
      if (onBookingUpdated) {
        onBookingUpdated();
      }
    } catch (err: any) {
      setVoidError(err.message || 'Gagal membatalkan booking.');
    } finally {
      setVoiding(false);
    }
  };

  const formatRupiah = (val: number | string | undefined | null) => {
    const num = Number(val || 0);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-50 dark:bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
              title="Tutup"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">Rincian Dokumen Booking</h2>
                {booking && (
                  <span className="font-mono text-xs px-2.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold shrink-0">
                    {booking.bookingNumber}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 sm:line-clamp-1">
                Data transaksi komersial terverifikasi dengan rujukan Prospek Lead
              </p>
            </div>
          </div>

          <button
            onClick={loadBookingDetail}
            disabled={loading}
            title="Segarkan"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Segarkan</span>
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
          {loading && !booking ? (
            <div className="flex flex-col items-center justify-center py-24 text-slate-500 dark:text-slate-400 space-y-3">
              <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs">Memuat rincian dokumen booking...</p>
            </div>
          ) : error ? (
            <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-3">
              <ShieldAlert className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Gagal Memuat Rincian</h3>
              <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">{error}</p>
              <button
                onClick={loadBookingDetail}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Coba Lagi
              </button>
            </div>
          ) : booking ? (
            <>
              {/* Action Notice / Error Banner */}
              {actionNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{actionNotice}</span>
                </div>
              )}

              {editError && !isEditingBooking && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Status and Classification Banner */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    booking.status === 'CONFIRMED' || booking.status === 'COMPLETED'
                      ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : booking.status === 'CANCELLED'
                      ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}>
                    {formatBookingStatus(booking.status)}
                  </span>

                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    booking.classification === 'REPEAT'
                      ? 'bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                      : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                  }`}>
                    {formatCustomerClassification(booking.classification)}
                  </span>

                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                    booking.invoiceStatus === 'PAID'
                      ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : booking.invoiceStatus === 'PARTIAL'
                      ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}>
                    {formatInvoiceStatus(booking.invoiceStatus || 'UNPAID')}
                  </span>
                </div>

                <div className="text-left sm:text-right">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Nilai Transaksi (Nilai Booking)</span>
                  <span className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 font-mono">
                    {formatRupiah(booking.bookedValue)}
                  </span>
                </div>
              </div>

              {/* Cancellation Alert if Cancelled */}
              {booking.status === 'CANCELLED' && (
                <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs space-y-2">
                  <div className="flex items-center gap-2 font-bold text-rose-700 dark:text-rose-300">
                    <Ban className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>DOKUMEN INI TELAH DIBATALKAN</span>
                  </div>
                  <div className="text-rose-800 dark:text-rose-200">
                    <span className="font-semibold">Alasan Pembatalan: </span>
                    <span>{booking.cancellationReason || 'Tidak ada catatan alasan pembatalan.'}</span>
                  </div>
                  <div className="text-[11px] text-rose-600 dark:text-rose-400">
                    Dibatalkan pada: {booking.cancelledAt ? new Date(booking.cancelledAt).toLocaleString('id-ID') : '-'}
                    {booking.cancellerName && ` oleh ${booking.cancellerName}`}
                  </div>
                  <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 pt-1 border-t border-rose-200 dark:border-rose-900/60">
                    * Catatan: Booking yang dibatalkan tidak diperhitungkan ke dalam akumulasi Nilai Booking dan tidak memicu status Closing Berhasil.
                  </p>
                </div>
              )}

              {/* 1. Customer & Lead Attribution Card */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <User className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Pelanggan &amp; Rujukan Prospek</span>
                  </div>
                  {onViewLead && booking.leadId && (!isMarketing || booking.assignedTo === profile.id || booking.originType === 'MARKETING_SELF_SOURCED') && (
                    <button
                      type="button"
                      onClick={() => onViewLead(booking.leadId)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-blue-600/20 text-blue-700 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-600 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
                    >
                      <span>Buka Lead{booking.leadNumber ? ` (${booking.leadNumber})` : ''}</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Nama Pelanggan (Kontak):</span>
                    <span className="font-bold text-slate-900 dark:text-white text-sm">{booking.customerName}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Perusahaan / Instansi:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {booking.customerCompany || '- (Perorangan)'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">WhatsApp:</span>
                    <a
                      href={`https://wa.me/${normalizeWhatsApp(booking.customerWhatsapp)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline font-mono"
                    >
                      <span>{booking.customerWhatsapp}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Email:</span>
                    <span className="text-slate-800 dark:text-slate-200 break-all">{booking.customerEmail || '-'}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Marketer yang Ditugaskan:</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {booking.assigneeName || 'Belum Dialokasikan'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Asal Atribusi:</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {formatOriginType(booking.originType)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 1b. Closing Attribution & Registered Identity Card */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Identitas Pendaftar &amp; Atribusi Closing</span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      booking.closingAttributionStatus === 'SPECIAL_PENDING'
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                        : booking.closingAttributionStatus === 'SPECIAL_APPROVED' || booking.closingAttributionStatus === 'CORRECTED'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700'
                        : booking.closingAttributionStatus === 'SPECIAL_REJECTED'
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-700'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    }`}
                  >
                    {formatClosingAttributionStatus(booking.closingAttributionStatus || 'DIRECT')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Nama Pendaftar (Dokumen):</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {booking.registeredName || booking.customerName || '-'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Lead Owner (Awal / Saat Ini):</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {booking.initialOwnerName && booking.initialOwnerName !== booking.assigneeName
                        ? `${booking.initialOwnerName} → ${booking.assigneeName || '-'}`
                        : booking.initialOwnerName || booking.assigneeName || '-'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Closing Owner Utama (Pemilik Revenue):</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                      {booking.closingOwnerName || booking.assigneeName || 'Belum Ditetapkan'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Kontributor Pendukung (Khusus):</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {booking.coContributorName || '- (Tidak ada)'}
                    </span>
                  </div>

                  {booking.attributionApprovedByName && (
                    <div className="sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400">
                      Ditinjau/Dikoreksi oleh{' '}
                      <strong className="text-slate-800 dark:text-slate-200">{booking.attributionApprovedByName}</strong>
                      {booking.attributionApprovedAt
                        ? ` pada ${new Date(booking.attributionApprovedAt).toLocaleString('id-ID')}`
                        : ''}
                    </div>
                  )}

                  {booking.attributionNotes && (
                    <div className="sm:col-span-2 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300">
                      <span className="font-semibold block text-slate-500 dark:text-slate-400 mb-0.5">Catatan / Alasan Atribusi:</span>
                      <span>{booking.attributionNotes}</span>
                    </div>
                  )}
                </div>

                {booking.status !== 'CANCELLED' && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    {isPrivateSelfSourced ? (
                      <span className="text-[11px] text-purple-700 dark:text-purple-300">
                        Booking dari Prospek Mandiri bersifat pribadi (100% Closing Owner Anda) — tidak masuk laporan publik maupun pengajuan atribusi lintas tim, dan dicatat khusus ke Performa Pribadi.
                      </span>
                    ) : canOverrideAttribution ? (
                      <>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Supervisor / Master Admin berwenang mengoreksi Closing Owner atau meninjau atribusi khusus.
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {booking.closingAttributionStatus === 'SPECIAL_PENDING' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openAttributionModal('APPROVE_SPECIAL')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition cursor-pointer"
                              >
                                Setujui Khusus
                              </button>
                              <button
                                type="button"
                                onClick={() => openAttributionModal('REJECT_SPECIAL')}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold transition cursor-pointer"
                              >
                                Tolak Khusus
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => openAttributionModal('CORRECT_OWNER')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/15 hover:bg-indigo-600 text-indigo-700 dark:text-indigo-300 hover:text-white border border-indigo-500/30 text-[11px] font-semibold transition cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Koreksi / Kelola Atribusi</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Closing Owner tidak dapat diubah sepihak oleh Marketing setelah transaksi tercatat.
                        </span>
                        <button
                          type="button"
                          onClick={openRequestAttrModal}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/15 hover:bg-amber-600 text-amber-700 dark:text-amber-300 hover:text-white border border-amber-500/30 text-[11px] font-semibold transition cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Ajukan Atribusi Khusus</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* 2. Service & Operational Details + Inline Edit Booking */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <Truck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>Layanan &amp; Jadwal Operasional</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-xs font-bold bg-indigo-50 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
                      {formatServiceCode(booking.serviceCode, booking.serviceName)}
                    </span>
                    {canUpdateBooking && booking.status !== 'CANCELLED' && !isEditingBooking && (
                      <button
                        type="button"
                        id="edit-booking-btn"
                        onClick={() => {
                          syncEditFormFromBooking(booking);
                          setEditError(null);
                          setActionNotice(null);
                          setIsEditingBooking(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 text-[11px] font-semibold transition cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit Booking</span>
                      </button>
                    )}
                  </div>
                </div>

                {isEditingBooking ? (
                  <form onSubmit={handleSaveBooking} className="space-y-4 text-xs">
                    {editError && (
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                        {editError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Nilai Booking (IDR)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          disabled={isMarketing && booking.status !== 'CONFIRMED'}
                          value={editForm.bookedValue}
                          onChange={(e) => setEditForm({ ...editForm, bookedValue: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 disabled:opacity-60"
                        />
                        {isMarketing && booking.status !== 'CONFIRMED' && (
                          <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                            Nilai booking hanya bisa diubah Marketing saat status Terkonfirmasi.
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Status Invoice
                        </label>
                        <select
                          value={editForm.invoiceStatus}
                          onChange={(e) => setEditForm({ ...editForm, invoiceStatus: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        >
                          <option value="">Otomatis / Belum Diset</option>
                          <option value="UNPAID">Belum Dibayar</option>
                          <option value="PARTIAL">Dibayar Sebagian</option>
                          <option value="PAID">Lunas</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Tanggal Mulai Layanan
                        </label>
                        <input
                          type="date"
                          required
                          value={editForm.serviceDate}
                          onChange={(e) => setEditForm({ ...editForm, serviceDate: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Tanggal Selesai Layanan
                        </label>
                        <input
                          type="date"
                          value={editForm.serviceEndDate}
                          onChange={(e) => setEditForm({ ...editForm, serviceEndDate: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Nomor Invoice
                        </label>
                        <input
                          type="text"
                          value={editForm.invoiceNumber}
                          onChange={(e) => setEditForm({ ...editForm, invoiceNumber: e.target.value })}
                          placeholder="Contoh: INV/2026/001"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Tanggal Invoice
                        </label>
                        <input
                          type="date"
                          value={editForm.invoiceDate}
                          onChange={(e) => setEditForm({ ...editForm, invoiceDate: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Nomor Surat Jalan
                        </label>
                        <input
                          type="text"
                          value={editForm.suratJalanNumber}
                          onChange={(e) => setEditForm({ ...editForm, suratJalanNumber: e.target.value })}
                          placeholder="Contoh: SJ/2026/001"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Catatan Khusus
                      </label>
                      <textarea
                        rows={3}
                        value={editForm.notes}
                        onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={savingBooking}
                        onClick={() => {
                          setIsEditingBooking(false);
                          setEditError(null);
                          syncEditFormFromBooking(booking);
                        }}
                        className="px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 font-semibold transition cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={savingBooking}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-sm transition disabled:opacity-50 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingBooking ? 'Menyimpan...' : 'Simpan Booking'}</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block mb-1">Tanggal Terbit Booking:</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {new Date(booking.bookingDate).toLocaleDateString('id-ID')}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block mb-1">Mulai Pemakaian:</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {new Date(booking.serviceDate).toLocaleDateString('id-ID')}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block mb-1">Selesai Pemakaian:</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {booking.serviceEndDate
                          ? new Date(booking.serviceEndDate).toLocaleDateString('id-ID')
                          : '-'}
                      </span>
                    </div>

                    {booking.invoiceNumber && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block mb-1">No. Invoice:</span>
                        <span className="font-mono text-slate-800 dark:text-slate-200">{booking.invoiceNumber}</span>
                      </div>
                    )}

                    {booking.invoiceDate && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block mb-1">Tgl Invoice:</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {new Date(booking.invoiceDate).toLocaleDateString('id-ID')}
                        </span>
                      </div>
                    )}

                    {booking.suratJalanNumber && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block mb-1">No. Surat Jalan:</span>
                        <span className="font-mono text-slate-800 dark:text-slate-200">{booking.suratJalanNumber}</span>
                      </div>
                    )}

                    <div className="sm:col-span-3">
                      <span className="text-slate-500 dark:text-slate-400 block mb-1">Catatan Khusus:</span>
                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {booking.notes || 'Tidak ada catatan tambahan untuk booking ini.'}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. FINANCIAL SUMMARY & PAYMENTS */}
              {(() => {
                const validValue = booking.status === 'CANCELLED' ? 0 : Number(booking.bookedValue || 0);
                const collectedValue = Number(booking.totalPaymentsCollected || 0);
                const remainingBalance = Math.max(0, validValue - collectedValue);

                return (
                  <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                        <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>Ringkasan Finansial &amp; Pembayaran</span>
                      </div>
                      {canUpdateBooking && booking.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          id="open-record-payment-btn"
                          onClick={() => {
                            setPaymentForm({
                              amount: remainingBalance > 0 ? String(remainingBalance) : '',
                              paymentDate: new Date().toISOString().split('T')[0],
                              paymentMethod: 'BANK_TRANSFER',
                              referenceNumber: '',
                              notes: '',
                            });
                            setPaymentError(null);
                            setShowPaymentModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Catat Pembayaran</span>
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-amber-900/80 dark:text-amber-200/90 leading-relaxed">
                      <span className="font-bold">Nilai Booking</span> adalah nilai komitmen kontrak transaksi, sedangkan <span className="font-bold">Pembayaran Diterima</span> adalah realisasi pembayaran yang tercatat di sistem.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      <div className="p-3 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Nilai Booking:</span>
                        <span className="text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                          {formatRupiah(validValue)}
                        </span>
                      </div>

                      <div className="p-3 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Pembayaran Diterima:</span>
                        <span className="text-sm sm:text-base font-bold text-blue-600 dark:text-blue-400 font-mono">
                          {formatRupiah(collectedValue)}
                        </span>
                      </div>

                      <div className="p-3 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Sisa Tagihan:</span>
                        <span className={`text-sm sm:text-base font-bold font-mono ${remainingBalance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}`}>
                          {formatRupiah(remainingBalance)}
                        </span>
                      </div>
                    </div>

                    {booking.payments && booking.payments.length > 0 ? (
                      <div className="pt-2">
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-2">
                          Daftar Riwayat Pembayaran ({booking.payments.length}):
                        </span>
                        <div className="space-y-1.5">
                          {booking.payments.map((p) => (
                            <div
                              key={p.id}
                              className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 text-slate-700 dark:text-slate-300"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {new Date(p.paymentDate).toLocaleDateString('id-ID')}
                                  </span>
                                  <span className="text-slate-400">•</span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                                    {formatPaymentMethod(p.paymentMethod)}
                                  </span>
                                  {p.referenceNumber && (
                                    <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 break-all">
                                      Ref: {p.referenceNumber}
                                    </span>
                                  )}
                                </div>
                                {(p.creatorName || p.notes) && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                                    {p.creatorName && <span>Dicatat oleh {p.creatorName}</span>}
                                    {p.creatorName && p.notes && <span> • </span>}
                                    {p.notes && <span>{p.notes}</span>}
                                  </div>
                                )}
                              </div>
                              <div className="sm:text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                {formatRupiah(p.amount)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                        Belum ada rekaman penerimaan pembayaran kas di sistem untuk dokumen ini.
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 4. Audit & Creation Metadata */}
              <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <div>
                  Dibuat oleh: <span className="text-slate-800 dark:text-slate-200 font-semibold">{booking.creatorName || 'Sistem'}</span>
                </div>
                <div>
                  Waktu Pembuatan: <span className="text-slate-800 dark:text-slate-200">{new Date(booking.createdAt).toLocaleString('id-ID')}</span>
                </div>
              </div>

              {/* 4b. RIWAYAT PERUBAHAN DATA */}
              <EntityAuditTimeline
                events={booking.auditTimeline || []}
                userNamesMap={(() => {
                  const map: Record<string, string> = {};
                  if (booking.assignedTo && booking.assigneeName) map[booking.assignedTo] = booking.assigneeName;
                  if (booking.initialOwnerId && booking.initialOwnerName) map[booking.initialOwnerId] = booking.initialOwnerName;
                  if (booking.closingOwnerId && booking.closingOwnerName) map[booking.closingOwnerId] = booking.closingOwnerName;
                  if (booking.coContributorId && booking.coContributorName) map[booking.coContributorId] = booking.coContributorName;
                  if (booking.attributionRequestedBy && booking.attributionRequestedByName) map[booking.attributionRequestedBy] = booking.attributionRequestedByName;
                  if (booking.attributionApprovedBy && booking.attributionApprovedByName) map[booking.attributionApprovedBy] = booking.attributionApprovedByName;
                  marketersList.forEach((m) => {
                    map[m.id] = m.name;
                  });
                  return map;
                })()}
                emptyText="Belum ada log perubahan atau pembayaran tambahan pada booking ini."
              />

              {/* 5. Status Completion & Void Actions */}
              {booking.status !== 'CANCELLED' && (
                <div className="pt-2 space-y-2.5">
                  {canUpdateBooking && booking.status === 'CONFIRMED' && (
                    <button
                      type="button"
                      id="mark-booking-completed-btn"
                      disabled={updatingStatus}
                      onClick={() => handleTransitionStatus('COMPLETED')}
                      className="w-full py-2.5 px-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>{updatingStatus ? 'Memproses...' : 'Tandai Booking Selesai'}</span>
                    </button>
                  )}

                  {canReopenThisBooking && booking.status === 'COMPLETED' && (
                    <button
                      type="button"
                      id="reopen-booking-btn"
                      disabled={updatingStatus}
                      onClick={() => handleTransitionStatus('CONFIRMED')}
                      className="w-full py-2.5 px-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                    >
                      <RotateCcw className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>{updatingStatus ? 'Memproses...' : 'Buka Kembali ke Status Terkonfirmasi'}</span>
                    </button>
                  )}

                  {canCancelThisBooking ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowVoidModal(true);
                        setCancellationReason('');
                        setVoidError(null);
                      }}
                      className="w-full py-2.5 px-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                    >
                      <Ban className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                      <span>{isPrivateSelfSourced ? 'Batalkan Booking Pribadi Ini' : 'Batalkan Dokumen Booking Ini'}</span>
                    </button>
                  ) : (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-[11px] flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        Hanya Supervisor atau Master Admin yang berwenang melakukan pembatalan booking penugasan perusahaan.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Record Payment Modal */}
        {showPaymentModal && (
          <div className="fixed inset-0 z-60 flex items-start sm:items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
            <div className="my-auto w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 shrink-0">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">Catat Pembayaran Booking</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">{booking?.bookingNumber}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {paymentError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                  {paymentError}
                </div>
              )}

              <form onSubmit={handleCreatePayment} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Nominal Pembayaran (IDR) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                    placeholder="Contoh: 5000000"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Tanggal Bayar <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={paymentForm.paymentDate}
                      onChange={(e) => setPaymentForm({ ...paymentForm, paymentDate: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Metode <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={paymentForm.paymentMethod}
                      onChange={(e) => setPaymentForm({ ...paymentForm, paymentMethod: e.target.value as any })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="BANK_TRANSFER">Transfer Bank</option>
                      <option value="GIRO">Giro</option>
                      <option value="CASH">Tunai</option>
                      <option value="OTHER">Lainnya</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Nomor Referensi / Bukti Transfer
                  </label>
                  <input
                    type="text"
                    value={paymentForm.referenceNumber}
                    onChange={(e) => setPaymentForm({ ...paymentForm, referenceNumber: e.target.value })}
                    placeholder="Opsional (contoh: TRF-BCA-98213)"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Catatan Pembayaran
                  </label>
                  <textarea
                    rows={2}
                    value={paymentForm.notes}
                    onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                    placeholder="Opsional (contoh: DP 30% atau Pelunasan tahap 2)"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPaymentModal(false)}
                    disabled={savingPayment}
                    className="px-3.5 py-1.5 rounded-lg font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingPayment}
                    className="px-4 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/20 transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingPayment ? 'Menyimpan...' : 'Simpan Pembayaran'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Void / Cancellation Modal */}
        {showVoidModal && (
          <div className="fixed inset-0 z-60 flex items-start sm:items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
            <div className="my-auto w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-xl bg-rose-600/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">Konfirmasi Pembatalan Booking</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">{booking?.bookingNumber}</p>
                </div>
              </div>

              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                Pembatalan booking akan menghapus nilai transaksi dari perhitungan Nilai Booking dan mengevaluasi ulang status penutupan prospek (<span className="font-semibold text-amber-600 dark:text-amber-400">Closing Berhasil</span>).
              </p>

              {voidError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                  {voidError}
                </div>
              )}

              <form onSubmit={handleVoidBooking} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Pembatalan (Wajib Diisi) <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={cancellationReason}
                    onChange={(e) => setCancellationReason(e.target.value)}
                    placeholder="Tuliskan alasan resmi pembatalan booking atau perubahan jadwal pelanggan..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-rose-500 placeholder:text-slate-600"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowVoidModal(false)}
                    disabled={voiding}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={voiding}
                    className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-md shadow-rose-600/20 transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    {voiding ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Memproses Pembatalan...</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        <span>Konfirmasi Pembatalan</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Attribution Correction / Approval Modal (Supervisor / Master Admin) */}
        {showAttributionModal && booking && (
          <div className="fixed inset-0 z-60 flex items-start sm:items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
            <div className="my-auto w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 shrink-0">
                    <Award className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">Kelola Atribusi Closing</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">{booking.bookingNumber}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAttributionModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {attrError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                  {attrError}
                </div>
              )}

              <form onSubmit={handleSaveAttribution} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Jenis Tindakan
                  </label>
                  <select
                    value={attrAction}
                    onChange={(e) => setAttrAction(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="CORRECT_OWNER">Koreksi Closing Owner Utama</option>
                    <option value="APPROVE_SPECIAL">Setujui Atribusi Khusus Multi-Marketing</option>
                    <option value="REJECT_SPECIAL">Tolak Pengajuan Atribusi Khusus</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Closing Owner Utama (100% Revenue) <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    disabled={loadingMarketers}
                    value={attrClosingOwnerId}
                    onChange={(e) => setAttrClosingOwnerId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">-- Pilih Marketing --</option>
                    {marketersList.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} {m.department ? `(${m.department})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {attrAction !== 'REJECT_SPECIAL' && (
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Kontributor Pendukung {attrAction === 'APPROVE_SPECIAL' && <span className="text-rose-500">*</span>}
                    </label>
                    <select
                      disabled={loadingMarketers}
                      value={attrCoContributorId}
                      onChange={(e) => setAttrCoContributorId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">-- Tidak Ada Kontributor Pendukung --</option>
                      {marketersList
                        .filter((m) => m.id !== attrClosingOwnerId)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} {m.department ? `(${m.department})` : ''}
                          </option>
                        ))}
                    </select>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Revenue tetap dihitung satu kali pada Closing Owner utama agar tidak terjadi perhitungan ganda.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Koreksi / Keputusan (Wajib untuk Audit Trail) <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={attrReason}
                    onChange={(e) => setAttrReason(e.target.value)}
                    placeholder="Contoh: Transaksi diproses penuh oleh Ageng pada Lead 2 meski nama pendaftar sama dengan inquiry awal Lead 1..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAttributionModal(false)}
                    disabled={savingAttr}
                    className="px-3.5 py-1.5 rounded-lg font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingAttr}
                    className="px-4 py-1.5 rounded-lg font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingAttr ? 'Menyimpan...' : 'Simpan Atribusi'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Special Attribution Request Modal (Marketing / Admin) */}
        {showRequestAttrModal && booking && (
          <div className="fixed inset-0 z-60 flex items-start sm:items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
            <div className="my-auto w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">Ajukan Atribusi Khusus</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">{booking.bookingNumber}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRequestAttrModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Pengajuan ini mencatat kontribusi rekan Marketing lain dan menunggu persetujuan Supervisor atau Master Admin tanpa mengubah Closing Owner utama secara sepihak.
              </p>

              {reqAttrError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                  {reqAttrError}
                </div>
              )}

              <form onSubmit={handleRequestSpecialAttribution} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Kontributor Pendukung (Marketing) <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    disabled={loadingMarketers}
                    value={reqCoContributorId}
                    onChange={(e) => setReqCoContributorId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="">-- Pilih Marketing Pendukung --</option>
                    {marketersList
                      .filter((m) => m.id !== (booking.closingOwnerId || booking.assignedTo))
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} {m.department ? `(${m.department})` : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Alasan / Rincian Kontribusi <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={reqReason}
                    onChange={(e) => setReqReason(e.target.value)}
                    placeholder="Jelaskan keterlibatan Marketing pendukung dalam proses negosiasi atau closing..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowRequestAttrModal(false)}
                    disabled={savingReqAttr}
                    className="px-3.5 py-1.5 rounded-lg font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingReqAttr}
                    className="px-4 py-1.5 rounded-lg font-semibold bg-amber-600 hover:bg-amber-500 text-white shadow-sm transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingReqAttr ? 'Mengirim...' : 'Kirim Pengajuan'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
