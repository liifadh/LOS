// src/components/bookings/CreateBookingModal.tsx
import React, { useState, useEffect } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { formatServiceCode } from '../../lib/labels.ts';
import { AuthProfile, LeadListItem, MasterUser, OriginTypeCode } from '../../types.ts';
import { 
  X, 
  ReceiptText, 
  DollarSign, 
  Calendar, 
  FileText, 
  User, 
  Building2, 
  CheckCircle2, 
  AlertCircle,
  Truck,
  Hash,
  Award
} from 'lucide-react';

interface CreateBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (bookingId: string) => void;
  profile: AuthProfile;
  initialLeadId?: string;
  initialLead?: {
    id: string;
    customerName: string;
    registeredName?: string | null;
    customerCompany?: string | null;
    customerWhatsapp: string;
    serviceName: string;
    serviceCode: string;
    serviceDate?: string | null;
    budget?: string | null;
    assignedTo?: string | null;
    assigneeName?: string | null;
    originType?: OriginTypeCode;
  } | null;
}

export const CreateBookingModal: React.FC<CreateBookingModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  profile,
  initialLeadId,
  initialLead,
}) => {
  const perms = profile.permissions || [];
  const canOverrideAttribution = perms.includes('booking:attribute_override');

  const [loadingLeads, setLoadingLeads] = useState(false);
  const [availableLeads, setAvailableLeads] = useState<LeadListItem[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string>(initialLeadId || '');
  const [selectedLead, setSelectedLead] = useState<any>(initialLead || null);
  const isPrivateSelfSourced = selectedLead?.originType === 'MARKETING_SELF_SOURCED';
  const [marketersList, setMarketersList] = useState<MasterUser[]>([]);

  const [bookingDate, setBookingDate] = useState(new Date().toISOString().split('T')[0]);
  const [serviceDate, setServiceDate] = useState(
    initialLead?.serviceDate
      ? new Date(initialLead.serviceDate).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0]
  );
  const [serviceEndDate, setServiceEndDate] = useState('');
  const [registeredName, setRegisteredName] = useState(
    initialLead?.registeredName || initialLead?.customerName || ''
  );
  const [closingOwnerId, setClosingOwnerId] = useState(
    initialLead?.assignedTo || (profile.roleId === 'MARKETING' ? profile.id : '')
  );
  const [requestSpecialAttribution, setRequestSpecialAttribution] = useState(false);
  const [coContributorId, setCoContributorId] = useState('');
  const [attributionNotes, setAttributionNotes] = useState('');

  const [bookedValue, setBookedValue] = useState<string>(
    initialLead?.budget ? String(initialLead.budget) : ''
  );
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [suratJalanNumber, setSuratJalanNumber] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset and sync initial lead whenever modal opens
  useEffect(() => {
    if (!isOpen) return;

    const todayStr = new Date().toISOString().split('T')[0];
    setBookingDate(todayStr);
    setServiceEndDate('');
    setRequestSpecialAttribution(false);
    setCoContributorId('');
    setAttributionNotes('');
    setInvoiceNumber('');
    setInvoiceDate('');
    setSuratJalanNumber('');
    setNotes('');
    setError(null);

    if (initialLeadId) {
      setSelectedLeadId(initialLeadId);
    } else {
      setSelectedLeadId('');
      setSelectedLead(null);
    }

    if (initialLead) {
      setSelectedLead(initialLead);
      setRegisteredName(initialLead.registeredName || initialLead.customerName || '');
      setClosingOwnerId(
        initialLead.assignedTo || (profile.roleId === 'MARKETING' ? profile.id : '')
      );
      setServiceDate(
        initialLead.serviceDate
          ? new Date(initialLead.serviceDate).toISOString().split('T')[0]
          : todayStr
      );
      setBookedValue(initialLead.budget ? String(initialLead.budget) : '');
    } else {
      setRegisteredName('');
      setClosingOwnerId(profile.roleId === 'MARKETING' ? profile.id : '');
      setServiceDate(todayStr);
      setBookedValue('');
    }
  }, [isOpen, initialLeadId, initialLead, profile.id, profile.roleId]);

  // Load active marketers for attribution & co-contributor selection
  useEffect(() => {
    if (!isOpen) return;
    fetchApi<{ data: MasterUser[] }>('/api/master/users/marketing')
      .then((res) => setMarketersList(res.data || []))
      .catch(() => setMarketersList([]));
  }, [isOpen]);

  // Load available leads if no initialLead provided
  useEffect(() => {
    if (isOpen && !initialLeadId) {
      loadAccessibleLeads();
    }
  }, [isOpen, initialLeadId]);

  const loadAccessibleLeads = async () => {
    setLoadingLeads(true);
    try {
      const res = await fetchApi<{ data: LeadListItem[] }>('/api/leads?limit=50');
      const leadsList = res.data || [];
      setAvailableLeads(leadsList);
      if (leadsList.length > 0 && !initialLeadId) {
        const firstLead = leadsList[0];
        const todayStr = new Date().toISOString().split('T')[0];
        setSelectedLeadId(firstLead.id);
        setSelectedLead(firstLead);
        setRegisteredName(firstLead.registeredName || firstLead.customerName || '');
        setClosingOwnerId(
          firstLead.assignedTo || (profile.roleId === 'MARKETING' ? profile.id : '')
        );
        setServiceDate(
          firstLead.serviceDate
            ? new Date(firstLead.serviceDate).toISOString().split('T')[0]
            : todayStr
        );
        setBookedValue(firstLead.budget ? String(firstLead.budget) : '');
      }
    } catch (err: any) {
      console.error('Failed to load leads for booking:', err);
    } finally {
      setLoadingLeads(false);
    }
  };

  const handleLeadChange = (leadId: string) => {
    setSelectedLeadId(leadId);
    const found = availableLeads.find((l) => l.id === leadId);
    const todayStr = new Date().toISOString().split('T')[0];
    if (found) {
      setSelectedLead(found);
      if (found.originType === 'MARKETING_SELF_SOURCED') {
        setRequestSpecialAttribution(false);
        setCoContributorId('');
        setAttributionNotes('');
      }
      setRegisteredName(found.registeredName || found.customerName || '');
      setClosingOwnerId(found.assignedTo || (profile.roleId === 'MARKETING' ? profile.id : ''));
      setServiceDate(
        found.serviceDate ? new Date(found.serviceDate).toISOString().split('T')[0] : todayStr
      );
      setBookedValue(found.budget ? String(found.budget) : '');
    } else {
      setSelectedLead(null);
      setRegisteredName('');
      setClosingOwnerId(profile.roleId === 'MARKETING' ? profile.id : '');
      setServiceDate(todayStr);
      setBookedValue('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedLeadId) {
      setError('Pilih Prospek Lead yang valid untuk membuat booking.');
      return;
    }

    if (bookedValue.trim() === '') {
      setError('Nilai Booking wajib diisi (Rp 0 diperbolehkan).');
      return;
    }

    const numericValue = parseFloat(bookedValue);
    if (isNaN(numericValue)) {
      setError('Nilai Booking harus berupa angka yang valid.');
      return;
    }

    // STRICT VALIDATION: booked_value >= 0, Rp0 is valid, negative rejected
    if (numericValue < 0) {
      setError('Nilai Booking tidak boleh bernilai negatif.');
      return;
    }

    if (!serviceDate) {
      setError('Tanggal Mulai Pemakaian Layanan wajib diisi.');
      return;
    }

    if (
      !canOverrideAttribution &&
      selectedLead &&
      !selectedLead.assignedTo &&
      profile.roleId !== 'MARKETING'
    ) {
      setError('Lead belum memiliki Marketer (Lead Owner). Tugaskan Marketer pada lead terlebih dahulu sebelum membuat booking.');
      return;
    }

    const isOwnerOverridden =
      !isPrivateSelfSourced &&
      canOverrideAttribution &&
      Boolean(closingOwnerId) &&
      closingOwnerId !== (selectedLead?.assignedTo || '');

    if (!isPrivateSelfSourced && (isOwnerOverridden || (requestSpecialAttribution && coContributorId)) && !attributionNotes.trim()) {
      setError('Alasan penetapan / pengajuan atribusi wajib diisi untuk audit trail.');
      return;
    }

    if (!isPrivateSelfSourced && requestSpecialAttribution && !coContributorId) {
      setError('Pilih Marketing kontributor pendukung untuk pengajuan atribusi khusus.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, any> = {
        leadId: selectedLeadId,
        bookingDate: bookingDate || undefined,
        serviceDate,
        serviceEndDate: serviceEndDate || null,
        registeredName: registeredName.trim() || null,
        bookedValue: numericValue,
        invoiceNumber: invoiceNumber.trim() || null,
        invoiceDate: invoiceDate || null,
        suratJalanNumber: suratJalanNumber.trim() || null,
        notes: notes.trim() || null,
      };

      if (!isPrivateSelfSourced && canOverrideAttribution && closingOwnerId) {
        payload.closingOwnerId = closingOwnerId;
      }
      if (!isPrivateSelfSourced && requestSpecialAttribution && coContributorId) {
        payload.coContributorId = coContributorId;
        payload.attributionNotes = attributionNotes.trim();
      } else if (!isPrivateSelfSourced && attributionNotes.trim()) {
        payload.attributionNotes = attributionNotes.trim();
      }

      const res = await fetchApi<{ data: { id: string; bookingNumber: string } }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      onSuccess(res.data.id);
      onClose();
    } catch (err: any) {
      if (err.code === 'FORBIDDEN_LEAD_SCOPE') {
        setError('Akses Ditolak: Anda hanya dapat membuat booking untuk lead yang ditugaskan kepada Anda.');
      } else if (err.code === 'INVALID_BOOKED_VALUE') {
        setError('Nilai Booking tidak valid. Nilai harus berupa angka non-negatif (Rp 0 atau lebih).');
      } else {
        setError(err.message || 'Gagal membuat dokumen booking komersial.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
      <div className="relative w-full max-w-2xl my-auto max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-600 dark:text-blue-400 shrink-0">
              <ReceiptText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">Buat Dokumen Booking Baru</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 sm:line-clamp-1">
                Nomor Booking dibuat otomatis oleh sistem (Format: <span className="font-mono text-slate-700 dark:text-slate-300">BK-YYYY-XXXXXX</span>)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
            title="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 flex-1 overflow-y-auto">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">{error}</div>
            </div>
          )}

          {/* Lead Information Card */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Rujukan Prospek Lead (Sumber Transaksi)</span>
              </label>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">Wajib Terhubung ke Lead</span>
            </div>

            {initialLeadId && selectedLead ? (
              <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                    {selectedLead.customerName}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    {formatServiceCode(selectedLead.serviceCode, selectedLead.serviceName)}
                  </span>
                </div>
                <div className="text-slate-500 dark:text-slate-400 flex items-center gap-3 text-[11px]">
                  {selectedLead.customerCompany && (
                    <span className="flex items-center gap-1">
                      <Building2 className="w-3 h-3 text-slate-500" />
                      {selectedLead.customerCompany}
                    </span>
                  )}
                  <span>WA: {selectedLead.customerWhatsapp}</span>
                </div>
              </div>
            ) : (
              <div>
                {loadingLeads ? (
                  <div className="text-xs text-slate-500 dark:text-slate-400 py-2">Memuat daftar lead yang tersedia...</div>
                ) : (
                  <select
                    value={selectedLeadId}
                    onChange={(e) => handleLeadChange(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="">-- Pilih Prospek Lead --</option>
                    {availableLeads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.leadNumber ? `[${l.leadNumber}] ` : ''}{l.customerName} {l.customerCompany ? `(${l.customerCompany})` : ''} — {formatServiceCode(l.serviceCode, l.serviceName)}
                      </option>
                    ))}
                  </select>
                )}
                {selectedLead && (
                  <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    Layanan: <span className="text-slate-800 dark:text-slate-200 font-semibold">{formatServiceCode(selectedLead.serviceCode, selectedLead.serviceName)}</span> | Pelanggan: <span className="text-slate-800 dark:text-slate-200 font-semibold">{selectedLead.customerName}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Registered Name & Closing Attribution */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Nama Pendaftar &amp; Atribusi Closing</span>
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                100% revenue masuk ke 1 Closing Owner utama
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Nama Pendaftar pada Booking / Dokumen
                </label>
                <input
                  type="text"
                  value={registeredName}
                  onChange={(e) => setRegisteredName(e.target.value)}
                  placeholder="Nama pendaftar / pemesan pada dokumen"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                  Nama pendaftar tidak otomatis memindahkan kredit closing.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Closing Owner Utama
                </label>
                {!isPrivateSelfSourced && canOverrideAttribution ? (
                  <select
                    value={closingOwnerId}
                    onChange={(e) => setClosingOwnerId(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="">-- Pilih Marketing Closing Owner --</option>
                    {marketersList.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}{selectedLead?.assignedTo === m.id ? ' (Lead Owner)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-800 dark:text-slate-200 font-semibold">
                    {selectedLead?.assigneeName ||
                      (selectedLead?.assignedTo
                        ? marketersList.find((m) => m.id === selectedLead.assignedTo)?.name || 'Marketer Ditugaskan'
                        : profile.roleId === 'MARKETING'
                        ? profile.name
                        : 'Belum Ditugaskan (Tugaskan Marketer dulu)')}
                    <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                      {isPrivateSelfSourced
                        ? 'Data Pribadi (Prospek Mandiri — terkunci ke akun Anda)'
                        : 'Sesuai Lead Owner (hanya SPV/Admin yang dapat mengoreksi)'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {isPrivateSelfSourced ? (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-purple-700 dark:text-purple-300">
                Closing dari Prospek Mandiri tersimpan sebagai data pribadi Anda (tidak dibagikan ke laporan perusahaan dan tercatat penuh di Performa Pribadi).
              </div>
            ) : (
            <div className="pt-1 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requestSpecialAttribution}
                  onChange={(e) => {
                    setRequestSpecialAttribution(e.target.checked);
                    if (!e.target.checked) setCoContributorId('');
                  }}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="font-medium">
                  {canOverrideAttribution
                    ? 'Catat kontributor pendukung multi-marketing (Atribusi Khusus)'
                    : 'Ajukan Atribusi Khusus Multi-Marketing (Menunggu Persetujuan Supervisor/Admin)'}
                </span>
              </label>

              {(requestSpecialAttribution ||
                (canOverrideAttribution && Boolean(closingOwnerId) && closingOwnerId !== (selectedLead?.assignedTo || ''))) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {requestSpecialAttribution && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Kontributor Pendukung <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={coContributorId}
                        onChange={(e) => setCoContributorId(e.target.value)}
                        required={requestSpecialAttribution}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                      >
                        <option value="">-- Pilih Marketing Pendukung --</option>
                        {marketersList
                          .filter((m) => m.id !== closingOwnerId)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}

                  <div className={requestSpecialAttribution ? '' : 'sm:col-span-2'}>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Alasan Penetapan / Atribusi Khusus <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={attributionNotes}
                      onChange={(e) => setAttributionNotes(e.target.value)}
                      required
                      placeholder="Contoh: Kolaborasi survei lapangan atau koreksi pemilik closing"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}
            </div>
            )}
          </div>

          {/* Core Commercial Value (Booked Value) */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Nilai Booking</span>
                <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                Rp 0 diperbolehkan
              </span>
            </div>

            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500 dark:text-slate-400 text-xs font-bold">
                Rp
              </div>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={bookedValue}
                onChange={(e) => setBookedValue(e.target.value)}
                placeholder="Contoh: 15000000 (atau 0)"
                className="w-full pl-11 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 placeholder:text-slate-500 font-mono"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              * Nilai ini menjadi dasar akumulasi Nilai Booking dan secara otomatis menetapkan status <span className="font-semibold text-emerald-600 dark:text-emerald-400">Closing Berhasil</span> pada Prospek Lead. Nilai tidak boleh negatif.
            </p>
          </div>

          {/* Service & Operational Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Tanggal Booking</span>
              </label>
              <input
                type="date"
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Mulai Pemakaian Layanan</span>
                <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <input
                type="date"
                required
                value={serviceDate}
                onChange={(e) => setServiceDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>Selesai Pemakaian Layanan (Opsional)</span>
              </label>
              <input
                type="date"
                value={serviceEndDate}
                onChange={(e) => setServiceEndDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Operational Documents (Invoice & Surat Jalan) */}
          <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 space-y-3">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">Dokumen Operasional &amp; Penagihan (Opsional)</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">No. Invoice</label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="INV/2026/..."
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Tgl Invoice</label>
                <input
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">No. Surat Jalan / SPK</label>
                <input
                  type="text"
                  value={suratJalanNumber}
                  onChange={(e) => setSuratJalanNumber(e.target.value)}
                  placeholder="SJ/2026/..."
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Catatan Khusus / Rute &amp; Armada
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan tambahan spesifikasi bus, rute perjalanan, atau kesepakatan komersial..."
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 placeholder:text-slate-600"
            />
          </div>

          {/* Modal Footer */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-600/20 transition disabled:opacity-50 flex items-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Menerbitkan Booking...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Terbitkan Booking</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
