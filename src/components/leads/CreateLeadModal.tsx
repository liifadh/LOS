// src/components/leads/CreateLeadModal.tsx
import React, { useState, useEffect } from 'react';
import { 
  AuthProfile, 
  MasterService, 
  MasterLeadSource, 
  MasterUser, 
  LeadCustomerInfo,
  RelatedLeadSummary
} from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import {
  formatOriginType,
  formatServiceCode,
  formatLeadRelationType,
  sortServices,
  doesSpecialistMatchService,
} from '../../lib/labels.ts';
import { 
  X, 
  UserCheck, 
  AlertTriangle, 
  Building2, 
  Phone, 
  Mail, 
  Target, 
  CheckCircle, 
  Layers, 
  HelpCircle,
  Clock,
  Sparkles,
  Search
} from 'lucide-react';

interface CreateLeadModalProps {
  profile: AuthProfile;
  isOpen: boolean;
  onClose: () => void;
  onLeadCreated: (newLead: any) => void;
}

export const CreateLeadModal: React.FC<CreateLeadModalProps> = ({
  profile,
  isOpen,
  onClose,
  onLeadCreated,
}) => {
  const isMarketing = profile.roleId === 'MARKETING';
  const isAdminOrSupervisor = ['ADMIN_LEADS', 'SUPERVISOR', 'MASTER_ADMIN', 'MANAGEMENT'].includes(profile.roleId);
  const canManageRelations = (profile.permissions || []).includes('lead:manage_relations');

  // Form states
  const [whatsapp, setWhatsapp] = useState('');
  const [contactName, setContactName] = useState('');
  const [registeredName, setRegisteredName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [customerType, setCustomerType] = useState<'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT'>('INDIVIDUAL');
  
  // Existing customer check states
  const [checkingCustomer, setCheckingCustomer] = useState(false);
  const [existingCustomer, setExistingCustomer] = useState<LeadCustomerInfo | null>(null);
  const [customerNotice, setCustomerNotice] = useState<{ type: 'existing' | 'deleted' | 'new'; message: string } | null>(null);

  // Relation candidates states (never auto-merge; explicit confirmation)
  const [relationCandidates, setRelationCandidates] = useState<RelatedLeadSummary[]>([]);
  const [selectedRelatedLeadIds, setSelectedRelatedLeadIds] = useState<string[]>([]);

  // Master data
  const [servicesList, setServicesList] = useState<MasterService[]>([]);
  const [sourcesList, setSourcesList] = useState<MasterLeadSource[]>([]);
  const [marketersList, setMarketersList] = useState<MasterUser[]>([]);

  // Lead fields
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [selectedAssigneeId, setSelectedAssigneeId] = useState('');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [needDescription, setNeedDescription] = useState('');
  const [budget, setBudget] = useState('');
  const [serviceDate, setServiceDate] = useState('');

  // Submission & error
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Load master data & reset form state on open
  useEffect(() => {
    if (!isOpen) return;

    setWhatsapp('');
    setContactName('');
    setRegisteredName('');
    setCompanyName('');
    setEmail('');
    setCustomerType('INDIVIDUAL');
    setExistingCustomer(null);
    setCustomerNotice(null);
    setRelationCandidates([]);
    setSelectedRelatedLeadIds([]);
    setSelectedAssigneeId('');
    setPriority('MEDIUM');
    setNeedDescription('');
    setBudget('');
    setServiceDate('');
    setFormError(null);

    const loadMasterData = async () => {
      try {
        // 1. Services (exclude NON_SALES_CS, and exclude LAIN_LAIN unless authorized)
        const canSelectLainLain = (profile.permissions || []).includes('service:select_lain_lain');
        const srvRes = await fetchApi<{ data: MasterService[] }>('/api/master/services');
        const salesServices = sortServices(
          (srvRes.data || []).filter((s) => {
            if (s.category === 'NON_SALES_CS') return false;
            if (s.code === 'LAIN_LAIN' && !canSelectLainLain) return false;
            return true;
          })
        );
        setServicesList(salesServices);
        if (salesServices.length > 0) {
          const matchedSelfService = isMarketing
            ? salesServices.find((s) => doesSpecialistMatchService(profile, s.code))
            : undefined;
          setSelectedServiceId((matchedSelfService || salesServices[0]).id);
        }

        // 2. Sources (Marketing will only be allowed SELF_SOURCED)
        try {
          const srcRes = await fetchApi<{ data: MasterLeadSource[] }>('/api/master/lead-sources');
          const allSources = srcRes.data || [];
          if (isMarketing) {
            // Filter strictly to SELF_SOURCED for Marketing UI convenience (backend also enforces this)
            const selfSources = allSources.filter((s) => s.code === 'SELF_SOURCED');
            setSourcesList(selfSources);
            if (selfSources.length > 0) {
              setSelectedSourceId(selfSources[0].id);
            }
          } else {
            const companySources = allSources.filter(
              (s) => s.code !== 'SELF_SOURCED' && s.defaultOriginType !== 'MARKETING_SELF_SOURCED'
            );
            setSourcesList(companySources);
            if (companySources.length > 0) {
              setSelectedSourceId(companySources[0].id);
            }
          }
        } catch {
          // If CS or unauthorized
          setSourcesList([]);
        }

        // 3. Marketing users for assignment (Admin Leads / Supervisor / Master Admin only)
        if (isAdminOrSupervisor) {
          try {
            const mktRes = await fetchApi<{ data: MasterUser[] }>('/api/master/users/marketing');
            setMarketersList(mktRes.data || []);
          } catch {
            setMarketersList([]);
          }
        }
      } catch (err: any) {
        console.error('Error loading master data for lead creation:', err);
      }
    };

    loadMasterData();
  }, [isOpen, isMarketing, isAdminOrSupervisor, profile]);

  // Detect potential related leads without auto-merging (disabled for private Marketing self-sourced leads)
  useEffect(() => {
    if (!isOpen || isMarketing) {
      setRelationCandidates([]);
      setSelectedRelatedLeadIds([]);
      return;
    }
    const cleanContact = contactName.trim();
    const cleanReg = registeredName.trim();
    const cleanComp = companyName.trim();
    const cleanDigits = whatsapp.replace(/\D/g, '');
    const custId = existingCustomer?.id || '';
    if (!custId && cleanContact.length < 3 && cleanReg.length < 3 && cleanComp.length < 3 && cleanDigits.length < 8) {
      setRelationCandidates([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (custId) params.set('customerId', custId);
        if (cleanContact.length >= 3) params.set('contactName', cleanContact);
        if (cleanReg.length >= 3) params.set('registeredName', cleanReg);
        if (cleanComp.length >= 3) params.set('companyName', cleanComp);
        if (cleanDigits.length >= 8) params.set('phone', cleanDigits);
        const res = await fetchApi<{ data: RelatedLeadSummary[] }>(
          `/api/leads/relation-candidates?${params.toString()}`
        );
        setRelationCandidates(res.data || []);
      } catch {
        setRelationCandidates([]);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [isOpen, isMarketing, contactName, registeredName, companyName, whatsapp, existingCustomer?.id]);

  // Real-time or blur WhatsApp check
  const handleCheckWhatsApp = async (valToTest?: string) => {
    const num = (valToTest !== undefined ? valToTest : whatsapp).trim();
    if (num.length < 8) {
      setExistingCustomer(null);
      setCustomerNotice(null);
      return;
    }

    setCheckingCustomer(true);
    try {
      // Search customer by WhatsApp using existing customer list/search endpoint
      const res = await fetchApi<{ data: any[] }>(`/api/customers?search=${encodeURIComponent(num)}`);
      const matched = res.data?.find((c: any) => {
        const cleanA = (c.whatsapp || '').replace(/\D/g, '');
        const cleanB = num.replace(/\D/g, '');
        return cleanA.endsWith(cleanB) || cleanB.endsWith(cleanA);
      });

      if (matched) {
        setExistingCustomer(matched);
        setContactName(matched.contactName || '');
        setCompanyName(matched.companyName || '');
        setEmail(matched.email || '');
        setCustomerType(matched.customerType || 'INDIVIDUAL');
        setCustomerNotice({
          type: 'existing',
          message: `Pelanggan Terdaftar: ${matched.contactName} (${matched.companyName || 'Perorangan'}) — Lead baru tetap disimpan sebagai record terpisah`,
        });
      } else {
        setExistingCustomer(null);
        setCustomerNotice({
          type: 'new',
          message: 'Nomor WhatsApp baru. Pelanggan baru akan otomatis dibuatkan data master.',
        });
      }
    } catch (err) {
      console.warn('WhatsApp lookup fallback:', err);
    } finally {
      setCheckingCustomer(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!whatsapp.trim()) {
      setFormError('Nomor WhatsApp wajib diisi');
      return;
    }

    if (!existingCustomer && !contactName.trim()) {
      setFormError('Nama kontak pelanggan wajib diisi untuk pelanggan baru');
      return;
    }

    if (!selectedServiceId) {
      setFormError('Pilih layanan HIBA');
      return;
    }

    if (!selectedSourceId) {
      setFormError('Pilih sumber lead');
      return;
    }

    setSubmitting(true);

    try {
      let customerId = existingCustomer ? existingCustomer.id : null;

      // 1. If not an existing customer, call POST /api/customers
      if (!customerId) {
        const custRes = await fetchApi<{ data: any; isExisting: boolean; message: string }>('/api/customers', {
          method: 'POST',
          body: JSON.stringify({
            contactName: contactName.trim(),
            companyName: companyName.trim() || null,
            whatsapp: whatsapp.trim(),
            email: email.trim() || null,
            customerType,
          }),
        });

        customerId = custRes.data?.id;
      }

      if (!customerId) {
        throw new Error('Gagal mendapatkan atau membuat data pelanggan');
      }

      // 2. Prepare Lead Creation payload
      const leadPayload: any = {
        customerId,
        serviceId: selectedServiceId,
        sourceId: selectedSourceId,
        registeredName: registeredName.trim() || null,
        needDescription: needDescription.trim() || null,
        budget: budget ? String(budget) : null,
        priority,
        serviceDate: serviceDate || null,
      };

      // If Admin Leads and an assignee is selected, send it
      if (isAdminOrSupervisor && selectedAssigneeId) {
        leadPayload.assignedTo = selectedAssigneeId;
      }

      if (canManageRelations && selectedRelatedLeadIds.length > 0) {
        leadPayload.initialRelatedLeadIds = selectedRelatedLeadIds;
      }

      // Note: If Marketing, backend automatically enforces:
      // originType = 'MARKETING_SELF_SOURCED'
      // assignedTo = current logged-in user id

      const res = await fetchApi<{ data: any; message: string }>('/api/leads', {
        method: 'POST',
        body: JSON.stringify(leadPayload),
      });

      onLeadCreated(res.data);
      onClose();
    } catch (err: any) {
      if (err.code === 'CUSTOMER_DELETED') {
        setFormError('Pelanggan dengan nomor WhatsApp ini sedang dinonaktifkan atau dihapus. Silakan hubungi administrator untuk pemulihan.');
      } else if (err.code === 'FORBIDDEN_SOURCE_SELECTION') {
        setFormError('Peran Marketing hanya diizinkan memilih sumber Mandiri Marketing.');
      } else if (err.code === 'FORBIDDEN_SERVICE_LAIN_LAIN') {
        setFormError('Layanan Lain-lain dibatasi hanya untuk Admin Leads atau Master Admin.');
      } else if (err.code === 'FORBIDDEN_SERVICE_SELECTION') {
        setFormError('Layanan Customer Service (non-penjualan) tidak dapat didaftarkan sebagai lead penjualan.');
      } else {
        setFormError(err.message || 'Gagal membuat lead baru.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-2xl my-auto max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white/90 dark:bg-slate-900/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <Target className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white leading-tight truncate">
                {isMarketing ? 'Input Lead Mandiri (Data Pribadi)' : 'Buat & Alokasikan Lead Baru'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 sm:line-clamp-1">
                {isMarketing 
                  ? 'Bersifat pribadi: hanya terlihat oleh Anda, terpisah dari laporan publik, & masuk ke Performa Pribadi' 
                  : 'Registrasi prospek baru dengan atribusi sumber yang terverifikasi'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 flex-1 overflow-y-auto">
          {formError && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">{formError}</div>
            </div>
          )}

          {/* Section 1: Customer Identification */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              <span>1. Data Pelanggan / Kontak</span>
              <span className="text-[10px] text-blue-600 dark:text-blue-400 normal-case">Deteksi duplikasi otomatis</span>
            </div>

            {/* WhatsApp input with live check */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Nomor WhatsApp <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={whatsapp}
                  onChange={(e) => {
                    const val = e.target.value;
                    setWhatsapp(val);
                    const nextDigits = val.replace(/\D/g, '');
                    const existingDigits = (existingCustomer?.whatsapp || '').replace(/\D/g, '');
                    if (
                      existingCustomer &&
                      (!nextDigits || (!existingDigits.endsWith(nextDigits) && !nextDigits.endsWith(existingDigits)))
                    ) {
                      setExistingCustomer(null);
                      setCustomerNotice(null);
                    } else if (!existingCustomer && customerNotice) {
                      setCustomerNotice(null);
                    }
                  }}
                  onBlur={() => handleCheckWhatsApp()}
                  placeholder="Contoh: 08123456789 atau 628123456789"
                  required
                  className="w-full pl-9 pr-28 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
                <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <button
                  type="button"
                  onClick={() => handleCheckWhatsApp()}
                  disabled={checkingCustomer || whatsapp.length < 8}
                  className="absolute right-2 top-2 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition cursor-pointer"
                >
                  {checkingCustomer ? 'Mengecek...' : 'Cek Kontak'}
                </button>
              </div>

              {/* Customer lookup alert notification */}
              {customerNotice && (
                <div className={`mt-2 p-3 rounded-xl border text-xs flex flex-wrap items-start sm:items-center justify-between gap-2 ${
                  customerNotice.type === 'existing' 
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-800/80 text-blue-800 dark:text-blue-200' 
                    : 'bg-slate-50 dark:bg-slate-800/40 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}>
                  <div className="flex items-start sm:items-center gap-2 min-w-0">
                    {customerNotice.type === 'existing' ? (
                      <CheckCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5 sm:mt-0" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                    )}
                    <span className="break-words">{customerNotice.message}</span>
                  </div>
                  {existingCustomer && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 shrink-0">
                      Pelanggan Terdaftar
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Contact Name */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Kontak PIC <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Nama lengkap PIC"
                  required
                  disabled={!!existingCustomer}
                  className={`w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 ${
                    existingCustomer ? 'opacity-75 cursor-not-allowed bg-slate-50 dark:bg-slate-950/50' : ''
                  }`}
                />
              </div>

              {/* Company Name */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Perusahaan / Instansi (Opsional)
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="PT / CV / Yayasan / Perorangan"
                  disabled={!!existingCustomer}
                  className={`w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 ${
                    existingCustomer ? 'opacity-75 cursor-not-allowed bg-slate-50 dark:bg-slate-950/50' : ''
                  }`}
                />
              </div>

              {/* Email */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Email Pelanggan (Opsional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contoh@domain.com"
                  disabled={!!existingCustomer}
                  className={`w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 ${
                    existingCustomer ? 'opacity-75 cursor-not-allowed bg-slate-50 dark:bg-slate-950/50' : ''
                  }`}
                />
              </div>

              {/* Customer Type */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Tipe Segmen Pelanggan
                </label>
                <select
                  value={customerType}
                  onChange={(e) => setCustomerType(e.target.value as any)}
                  disabled={!!existingCustomer}
                  className={`w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 ${
                    existingCustomer ? 'opacity-75 cursor-not-allowed bg-slate-50 dark:bg-slate-950/50' : ''
                  }`}
                >
                  <option value="INDIVIDUAL">Perorangan / Rombongan</option>
                  <option value="CORPORATE">Perusahaan / B2B / PT</option>
                  <option value="GOVERNMENT">Pemerintahan / BUMN</option>
                  <option value="EDUCATION">Sekolah / Kampus / Yayasan</option>
                  <option value="AGENT">Agen / Biro Perjalanan</option>
                </select>
              </div>

              {/* Registered Name (Optional) */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Pendaftar / PIC Dokumen (Jika Berbeda)
                </label>
                <input
                  type="text"
                  value={registeredName}
                  onChange={(e) => setRegisteredName(e.target.value)}
                  placeholder="Isi jika nama yang dipakai saat inquiry/booking berbeda dari Nama Kontak"
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {!isMarketing && relationCandidates.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Terdeteksi Lead dengan Identitas / Perusahaan Serupa (Tidak Digabung Otomatis)</div>
                    <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                      Lead baru tetap tercatat terpisah dengan Lead Owner masing-masing.{' '}
                      {canManageRelations
                        ? 'Centang lead di bawah jika ingin menautkan relasi riwayat pelanggan sekarang:'
                        : 'Admin/Supervisor dapat menautkan relasi antar-lead melalui detail lead.'}
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {relationCandidates.map((cand) => {
                    const checked = selectedRelatedLeadIds.includes(cand.id);
                    return (
                      <label
                        key={cand.id}
                        className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-amber-200/80 dark:border-amber-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] cursor-pointer"
                      >
                        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                          {canManageRelations && (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedRelatedLeadIds((prev) =>
                                  e.target.checked ? [...prev, cand.id] : prev.filter((id) => id !== cand.id)
                                );
                              }}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 mt-0.5 sm:mt-0 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {cand.leadNumber || cand.id.slice(0, 8)}
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {cand.customerName}
                              </span>
                              {cand.matchReason && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[10px] font-semibold">
                                  {formatLeadRelationType(cand.matchReason)}
                                </span>
                              )}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400">
                              {cand.serviceName} • Lead Owner: <strong>{cand.assigneeName || 'Belum Ditugaskan'}</strong>
                              {cand.closingOwnerName ? ` • Closing Owner: ${cand.closingOwnerName}` : ''}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 shrink-0 pl-6 sm:pl-0">
                          {cand.isClosedWon ? `Rp ${Number(cand.bookedValue || 0).toLocaleString('id-ID')}` : 'Belum Closing'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Service, Source & Assignment */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              <span>2. Klasifikasi Layanan &amp; Otoritas Lead</span>
              <span className="text-[10px] text-blue-600 dark:text-blue-400 normal-case">Aturan akses peran aktif</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Service Selection */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Layanan HIBA <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <select
                  value={selectedServiceId}
                  onChange={(e) => setSelectedServiceId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                >
                  {servicesList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatServiceCode(s.code, s.name)}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {isMarketing ? 'Khusus layanan komersial penjualan HIBA Utama' : 'Master data layanan terverifikasi'}
                </p>
              </div>

              {/* Lead Source */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Sumber Lead <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <select
                  value={selectedSourceId}
                  onChange={(e) => setSelectedSourceId(e.target.value)}
                  required
                  disabled={isMarketing} // Locked for marketing
                  className={`w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 ${
                    isMarketing ? 'opacity-80 bg-slate-50 dark:bg-slate-950/70' : ''
                  }`}
                >
                  {sourcesList.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.name} ({formatOriginType(src.defaultOriginType)})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {isMarketing 
                    ? 'Terkunci ke Mandiri Marketing (data pribadi Anda, terpisah dari laporan perusahaan)' 
                    : 'Asal atribusi ditentukan otomatis dari master sumber'}
                </p>
              </div>

              {/* Assignment (Admin Leads only) */}
              {isAdminOrSupervisor ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Alokasikan Kepada Marketer (Opsional)
                  </label>
                  <select
                    value={selectedAssigneeId}
                    onChange={(e) => setSelectedAssigneeId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="">-- Biarkan Kosong (Belum Ditugaskan / Antrean) --</option>
                    {(() => {
                      const activeSvcCode = servicesList.find((s) => s.id === selectedServiceId)?.code;
                      return [...marketersList]
                        .sort((a, b) => {
                          const aMatch = doesSpecialistMatchService(a, activeSvcCode) ? 0 : 1;
                          const bMatch = doesSpecialistMatchService(b, activeSvcCode) ? 0 : 1;
                          return aMatch - bMatch || a.name.localeCompare(b.name, 'id');
                        })
                        .map((m) => {
                          const isMatch = doesSpecialistMatchService(m, activeSvcCode);
                          const divLabel = m.department || m.jobTitle;
                          return (
                            <option key={m.id} value={m.id}>
                              {m.name}
                              {divLabel ? ` — ${divLabel}` : ''}
                              {isMatch ? ' [Sesuai Layanan]' : ''}
                            </option>
                          );
                        });
                    })()}
                  </select>
                  {(() => {
                    const activeSvcCode = servicesList.find((s) => s.id === selectedServiceId)?.code;
                    const matchedMarketer = marketersList.find((m) => doesSpecialistMatchService(m, activeSvcCode));
                    if (matchedMarketer && selectedAssigneeId !== matchedMarketer.id) {
                      return (
                        <button
                          type="button"
                          onClick={() => setSelectedAssigneeId(matchedMarketer.id)}
                          className="mt-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer block"
                        >
                          Pilih PIC sesuai layanan: {matchedMarketer.name}
                        </button>
                      );
                    }
                    return (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Hanya marketer berstatus aktif yang dapat dipilih
                      </p>
                    );
                  })()}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Penugasan Marketer
                  </label>
                  <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{profile.name} (Anda)</span>
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                      Ditugaskan Otomatis
                    </span>
                  </div>
                </div>
              )}

              {/* Priority */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Tingkat Prioritas
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="LOW">Rendah</option>
                  <option value="MEDIUM">Sedang</option>
                  <option value="HIGH">Tinggi</option>
                  <option value="URGENT">Mendesak (VIP)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Commercial Needs & Details */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              <span>3. Kebutuhan Prospek &amp; Estimasi</span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 normal-case">Tahap awal: Lead</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Deskripsi Kebutuhan Pelanggan <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <textarea
                rows={3}
                value={needDescription}
                onChange={(e) => setNeedDescription(e.target.value)}
                placeholder="Rincian rute perjalanan, jenis armada bus/logistik yang dibutuhkan, jumlah unit, tanggal acara, dll."
                required
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Estimasi Budget / Anggaran (Rp)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100000"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="Contoh: 15000000"
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Rencana Tanggal Pemakaian / Layanan
                </label>
                <input
                  type="date"
                  value={serviceDate}
                  onChange={(e) => setServiceDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Batal
            </button>
            <button
              id="btn-submit-create-lead"
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 disabled:opacity-50 transition cursor-pointer"
            >
              {submitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Memproses...</span>
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  <span>Simpan &amp; Daftarkan Lead</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
