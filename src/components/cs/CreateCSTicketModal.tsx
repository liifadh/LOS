// src/components/cs/CreateCSTicketModal.tsx
import React, { useState, useEffect } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { 
  AuthProfile, 
  MasterService, 
  MasterUser,
  CSTicketPriority, 
  CSTicketCategory 
} from '../../types.ts';
import { formatServiceCode, sortServices, doesSpecialistMatchService } from '../../lib/labels.ts';
import { 
  X, 
  Headphones, 
  User, 
  Building2, 
  Phone, 
  Search, 
  Tag, 
  AlertCircle, 
  CheckCircle2, 
  RefreshCw, 
  ShieldAlert,
  UserCheck,
  FileText
} from 'lucide-react';

interface CreateCSTicketModalProps {
  profile: AuthProfile;
  initialCustomerId?: string;
  initialCustomerName?: string;
  onClose: () => void;
  onSuccess: (ticket: any) => void;
}

// Strictly allowed CS services
const CS_ALLOWED_SERVICES = ['AKAP', 'HIBA_BANDARA', 'KOMPLAIN', 'KEHILANGAN'];

export const CreateCSTicketModal: React.FC<CreateCSTicketModalProps> = ({
  profile,
  initialCustomerId,
  initialCustomerName,
  onClose,
  onSuccess,
}) => {
  // Master Data
  const [services, setServices] = useState<MasterService[]>([]);
  const [csOfficers, setCsOfficers] = useState<MasterUser[]>([]);
  const [loadingMaster, setLoadingMaster] = useState(true);

  // Customer State
  const [customerMode, setCustomerMode] = useState<'search' | 'create'>(initialCustomerId ? 'search' : 'search');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const [customerSearchResults, setCustomerSearchResults] = useState<any[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);

  // New Customer Fields (if create mode)
  const [newContactName, setNewContactName] = useState('');
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newWhatsApp, setNewWhatsApp] = useState('');
  const [newEmail, setNewEmail] = useState('');

  // Ticket Form Fields
  const [serviceId, setServiceId] = useState('');
  const [category, setCategory] = useState<CSTicketCategory>('KOMPLAIN');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<CSTicketPriority>('MEDIUM');
  const [assignedTo, setAssignedTo] = useState<string>('');

  // UI States
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Load Services & CS Officers
  useEffect(() => {
    async function loadData() {
      setLoadingMaster(true);
      let loadedServices: MasterService[] = [];
      try {
        const srvRes = await fetchApi<{ data: MasterService[] }>('/api/master/services');
        if (srvRes?.data) {
          // Strictly whitelist ONLY allowed CS services
          const filtered = sortServices(srvRes.data.filter(s => CS_ALLOWED_SERVICES.includes(s.code)));
          loadedServices = filtered;
          setServices(filtered);
          if (filtered.length > 0) {
            const selfMatchedService = profile.roleId === 'CUSTOMER_SERVICE'
              ? filtered.find((s) => doesSpecialistMatchService(profile, s.code))
              : undefined;
            const defaultSvc = selfMatchedService || filtered[0];
            setServiceId(defaultSvc.id);
            if (defaultSvc.code === 'KEHILANGAN') setCategory('KEHILANGAN');
          }
        }
      } catch (err) {
        console.warn('Failed to load services for CS ticket:', err);
      }

      try {
        const csRes = await fetchApi<{ data: MasterUser[] }>('/api/master/users/customer-service');
        if (csRes?.data) {
          setCsOfficers(csRes.data);
          // If current user is a CS officer, default assigned to themselves; otherwise match first service specialist
          if (profile.roleId === 'CUSTOMER_SERVICE') {
            const self = csRes.data.find(c => c.id === profile.id);
            if (self) setAssignedTo(self.id);
          } else if (loadedServices.length > 0) {
            const matchedOfficer = csRes.data.find((c) => doesSpecialistMatchService(c, loadedServices[0].code));
            if (matchedOfficer) setAssignedTo(matchedOfficer.id);
          }
        }
      } catch (err) {
        console.warn('Failed to load CS officers list:', err);
      } finally {
        setLoadingMaster(false);
      }
    }
    loadData();
  }, [profile]);

  // Handle Initial Customer
  useEffect(() => {
    if (initialCustomerId) {
      async function loadInitialCustomer() {
        try {
          const res = await fetchApi<{ data: any }>(`/api/customers/${initialCustomerId}`);
          if (res?.data) {
            setSelectedCustomer(res.data);
          }
        } catch (err) {
          console.warn('Could not load initial customer:', err);
          if (initialCustomerName) {
            setSelectedCustomer({ id: initialCustomerId, contactName: initialCustomerName, whatsapp: '-' });
          }
        }
      }
      loadInitialCustomer();
    }
  }, [initialCustomerId, initialCustomerName]);

  // Search Existing Customers
  const handleSearchCustomers = async (query: string) => {
    setCustomerSearchQuery(query);
    if (!query.trim() || query.trim().length < 2) {
      setCustomerSearchResults([]);
      return;
    }

    setSearchingCustomers(true);
    try {
      const res = await fetchApi<{ data: any[] }>(`/api/customers?search=${encodeURIComponent(query.trim())}&limit=5`);
      setCustomerSearchResults(res.data || []);
    } catch (err) {
      console.warn('Error searching customers:', err);
    } finally {
      setSearchingCustomers(false);
    }
  };

  const handleSelectCustomer = (cust: any) => {
    setSelectedCustomer(cust);
    setCustomerSearchResults([]);
    setCustomerSearchQuery('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    // Validate Customer
    let activeCustomerId = selectedCustomer?.id;

    if (!activeCustomerId) {
      if (customerMode === 'create') {
        if (!newContactName.trim()) {
          setFormError('Nama kontak pelanggan wajib diisi.');
          return;
        }
        if (!newWhatsApp.trim()) {
          setFormError('Nomor WhatsApp pelanggan wajib diisi.');
          return;
        }

        // Create or deduplicate customer via POST /api/customers
        try {
          setSubmitting(true);
          const custRes = await fetchApi<{ data: any; isExisting?: boolean }>('/api/customers', {
            method: 'POST',
            body: JSON.stringify({
              contactName: newContactName.trim(),
              companyName: newCompanyName.trim() || null,
              whatsapp: newWhatsApp.trim(),
              email: newEmail.trim() || null,
              customerType: newCompanyName.trim() ? 'CORPORATE' : 'INDIVIDUAL',
            }),
          });

          if (custRes?.data?.id) {
            activeCustomerId = custRes.data.id;
            setSelectedCustomer(custRes.data);
          } else {
            throw new Error('Gagal mendapatkan ID pelanggan dari sistem.');
          }
        } catch (err: any) {
          setSubmitting(false);
          setFormError(err.message || 'Gagal mendaftarkan pelanggan baru.');
          return;
        }
      } else {
        setFormError('Silakan pilih pelanggan terdaftar atau buat pelanggan baru.');
        return;
      }
    }

    // Validate Service
    if (!serviceId) {
      setFormError('Layanan CS wajib dipilih.');
      return;
    }

    const selectedServiceObj = services.find(s => s.id === serviceId);
    if (!selectedServiceObj || !CS_ALLOWED_SERVICES.includes(selectedServiceObj.code)) {
      setFormError('Layanan yang dipilih tidak valid untuk modul Customer Service.');
      return;
    }

    // Validate Subject & Description
    if (!subject.trim()) {
      setFormError('Subjek keluhan/laporan tiket wajib diisi.');
      return;
    }

    if (!description.trim()) {
      setFormError('Deskripsi detail tiket wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        customerId: activeCustomerId,
        serviceId,
        category,
        subject: subject.trim(),
        description: description.trim(),
        priority,
        assignedTo: assignedTo || null,
      };

      const res = await fetchApi<{ data: any }>('/api/cs/tickets', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res?.data) {
        onSuccess(res.data);
      } else {
        throw new Error('Gagal membuat tiket CS.');
      }
    } catch (err: any) {
      if (err.code === 'FORBIDDEN_CS_SERVICE') {
        setFormError('Layanan tidak diizinkan untuk CS. CS hanya melayani AKAP, Hiba Bandara, Komplain, dan Kehilangan.');
      } else if (err.code === 'FORBIDDEN_PERMISSION') {
        setFormError('Anda tidak memiliki hak akses untuk membuat tiket Customer Service.');
      } else {
        setFormError(err.message || 'Terjadi kesalahan saat menyimpan tiket Customer Service.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl my-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white/90 dark:bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">Buat Tiket Customer Service</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 sm:line-clamp-1">Penanganan tiket layanan pelanggan (AKAP, Bandara, Komplain, Kehilangan)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 text-xs">
          {formError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span className="font-semibold block">Gagal Menyimpan Tiket</span>
                <span>{formError}</span>
              </div>
            </div>
          )}

          {/* SECTION 1: PELANGGAN (CUSTOMER SELECTION / CREATION) */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Data Pelanggan</span>
              </span>

              {!selectedCustomer && (
                <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-300 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setCustomerMode('search')}
                    className={`px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] font-medium text-center transition cursor-pointer whitespace-nowrap ${
                      customerMode === 'search'
                        ? 'bg-blue-600 text-white shadow'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Cari Pelanggan
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerMode('create')}
                    className={`px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] font-medium text-center transition cursor-pointer whitespace-nowrap ${
                      customerMode === 'create'
                        ? 'bg-blue-600 text-white shadow'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    + Pelanggan Baru
                  </button>
                </div>
              )}
            </div>

            {selectedCustomer ? (
              /* Selected Customer Card */
              <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-800/40 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <span>{selectedCustomer.contactName || selectedCustomer.contact_name}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                      Terpilih
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-3 flex-wrap">
                    {(selectedCustomer.companyName || selectedCustomer.company_name) && (
                      <span className="flex items-center gap-1">
                        <Building2 className="w-3 h-3 text-slate-500" />
                        <span>{selectedCustomer.companyName || selectedCustomer.company_name}</span>
                      </span>
                    )}
                    <span className="flex items-center gap-1 font-mono text-emerald-600 dark:text-emerald-400">
                      <Phone className="w-3 h-3 text-emerald-500" />
                      <span>{selectedCustomer.whatsapp}</span>
                    </span>
                  </div>
                </div>

                {!initialCustomerId && (
                  <button
                    type="button"
                    onClick={() => setSelectedCustomer(null)}
                    className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] border border-slate-300 dark:border-slate-700 transition cursor-pointer"
                  >
                    Ganti
                  </button>
                )}
              </div>
            ) : customerMode === 'search' ? (
              /* Customer Search Input & Results */
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    id="cs-modal-customer-search"
                    value={customerSearchQuery}
                    onChange={(e) => handleSearchCustomers(e.target.value)}
                    placeholder="Ketik nama, nomor WhatsApp, atau perusahaan..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 text-xs focus:outline-none focus:border-blue-500 transition"
                  />
                  {searchingCustomers && (
                    <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin absolute right-3 top-2.5" />
                  )}
                </div>

                {customerSearchResults.length > 0 && (
                  <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-800 max-h-48 overflow-y-auto">
                    {customerSearchResults.map((c) => (
                      <div
                        key={c.id}
                        onClick={() => handleSelectCustomer(c)}
                        className="p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{c.contactName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                            {c.companyName && <span>{c.companyName} • </span>}
                            <span className="font-mono text-emerald-600 dark:text-emerald-400">{c.whatsapp}</span>
                          </div>
                        </div>
                        <span className="text-[11px] text-blue-600 dark:text-blue-400 font-semibold">Pilih</span>
                      </div>
                    ))}
                  </div>
                )}

                {customerSearchQuery.trim().length >= 2 && !searchingCustomers && customerSearchResults.length === 0 && (
                  <div className="p-3 text-center text-slate-500 dark:text-slate-400 text-[11px]">
                    Tidak ada pelanggan ditemukan. 
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerMode('create');
                        setNewWhatsApp(customerSearchQuery);
                      }}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-semibold ml-1 cursor-pointer"
                    >
                      Daftarkan sebagai Pelanggan Baru?
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* New Customer Form */
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                    Nama Kontak <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    id="new-customer-name"
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    placeholder="Nama lengkap pemohon"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                    Nomor WhatsApp <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    id="new-customer-wa"
                    value={newWhatsApp}
                    onChange={(e) => setNewWhatsApp(e.target.value)}
                    placeholder="0812xxxx / 62812xxxx"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-mono text-xs focus:outline-none focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Perusahaan (Opsional)</label>
                  <input
                    type="text"
                    id="new-customer-company"
                    value={newCompanyName}
                    onChange={(e) => setNewCompanyName(e.target.value)}
                    placeholder="Nama PT / Instansi jika ada"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Email (Opsional)</label>
                  <input
                    type="email"
                    id="new-customer-email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="email@domain.com"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* SECTION 2: SERVICE & CATEGORY */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1.5">
                Layanan CS <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <select
                id="cs-ticket-service-select"
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
                disabled={loadingMaster}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
                required
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatServiceCode(s.code, s.name)}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-500 mt-1">
                Khusus layanan CS: AKAP, Hiba Bandara, Komplain, Kehilangan.
              </p>
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1.5">
                Kategori Tiket <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <select
                id="cs-ticket-category-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as CSTicketCategory)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
                required
              >
                <option value="KOMPLAIN">Komplain</option>
                <option value="KEHILANGAN">Kehilangan</option>
                <option value="INFORMASI">Informasi</option>
                <option value="JADWAL">Jadwal</option>
                <option value="LAINNYA">Lainnya</option>
              </select>
            </div>
          </div>

          {/* SECTION 3: SUBJECT & DESCRIPTION */}
          <div className="space-y-4">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1.5">
                Subjek Tiket <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <input
                type="text"
                id="cs-ticket-subject-input"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Contoh: Barang tertinggal di Bus AKAP jurusan Jogja"
                className="w-full px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 text-xs focus:outline-none focus:border-blue-500 transition"
                required
              />
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1.5">
                Deskripsi Detail Laporan <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <textarea
                id="cs-ticket-description-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                placeholder="Jelaskan detail kronologi, no tiket bus/rute, ciri barang, atau keluhan layanan..."
                className="w-full px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 text-xs focus:outline-none focus:border-blue-500 transition resize-none"
                required
              />
            </div>
          </div>

          {/* SECTION 4: PRIORITY & ASSIGNMENT */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1.5">Prioritas Penanganan</label>
              <select
                id="cs-ticket-priority-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as CSTicketPriority)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="LOW">Rendah</option>
                <option value="MEDIUM">Sedang</option>
                <option value="HIGH">Tinggi</option>
                <option value="URGENT">Mendesak</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1.5">Tugaskan Kepada</label>
              <select
                id="cs-ticket-assigned-select"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="">Belum Ditugaskan</option>
                {(() => {
                  const activeSvcCode = services.find((s) => s.id === serviceId)?.code;
                  return [...csOfficers]
                    .sort((a, b) => {
                      const aMatch = doesSpecialistMatchService(a, activeSvcCode) ? 0 : 1;
                      const bMatch = doesSpecialistMatchService(b, activeSvcCode) ? 0 : 1;
                      return aMatch - bMatch || a.name.localeCompare(b.name, 'id');
                    })
                    .map((officer) => {
                      const isMatch = doesSpecialistMatchService(officer, activeSvcCode);
                      const divLabel = officer.department || officer.jobTitle;
                      return (
                        <option key={officer.id} value={officer.id}>
                          {officer.name}
                          {divLabel ? ` — ${divLabel}` : ''}
                          {isMatch ? ' [Sesuai Layanan]' : ''}
                        </option>
                      );
                    });
                })()}
              </select>
              {(() => {
                const activeSvcCode = services.find((s) => s.id === serviceId)?.code;
                const matchedOfficer = csOfficers.find((c) => doesSpecialistMatchService(c, activeSvcCode));
                if (matchedOfficer && assignedTo !== matchedOfficer.id) {
                  return (
                    <button
                      type="button"
                      onClick={() => setAssignedTo(matchedOfficer.id)}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline mt-1 inline-block cursor-pointer mr-3"
                    >
                      Pilih PIC sesuai layanan: {matchedOfficer.name}
                    </button>
                  );
                }
                return null;
              })()}
              {profile.roleId === 'CUSTOMER_SERVICE' && assignedTo !== profile.id && (
                <button
                  type="button"
                  onClick={() => setAssignedTo(profile.id)}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline mt-1 inline-block cursor-pointer"
                >
                  Tugaskan ke Saya
                </button>
              )}
            </div>
          </div>

          {/* Footer Action Buttons */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold border border-slate-300 dark:border-slate-700 transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              id="submit-cs-ticket-btn"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-lg shadow-blue-900/30 transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{submitting ? 'Menyimpan...' : 'Simpan Tiket CS'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
