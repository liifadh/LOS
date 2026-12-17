// src/components/customers/CreateCustomerModal.tsx
import React, { useState } from 'react';
import { AuthProfile, CustomerListItem } from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import { normalizeWhatsApp } from '../../lib/phone.ts';
import { 
  X, 
  UserPlus, 
  Building2, 
  Phone, 
  Mail, 
  MapPin, 
  FileText, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  AlertTriangle 
} from 'lucide-react';

interface CreateCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCustomerCreated: (customer: CustomerListItem) => void;
  profile: AuthProfile;
}

export const CreateCustomerModal: React.FC<CreateCustomerModalProps> = ({
  isOpen,
  onClose,
  onCustomerCreated,
  profile,
}) => {
  const [contactName, setContactName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [customerType, setCustomerType] = useState<'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT'>('INDIVIDUAL');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [industry, setIndustry] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [existingNotice, setExistingNotice] = useState<{
    customer: any;
    message: string;
  } | null>(null);

  if (!isOpen) return null;

  const normalizedPhone = normalizeWhatsApp(whatsapp);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setExistingNotice(null);

    if (!contactName.trim()) {
      setErrorMessage('Nama kontak wajib diisi.');
      return;
    }

    if (!whatsapp.trim()) {
      setErrorMessage('Nomor WhatsApp wajib diisi.');
      return;
    }

    if (!normalizedPhone || normalizedPhone.length < 9) {
      setErrorMessage('Format nomor WhatsApp tidak valid. Masukkan nomor yang valid (contoh: 081234567890).');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        contactName: contactName.trim(),
        companyName: companyName.trim() || null,
        whatsapp: normalizedPhone,
        email: email.trim() || null,
        customerType,
        city: city.trim() || null,
        address: address.trim() || null,
        industry: industry.trim() || null,
        notes: notes.trim() || null,
      };

      const res = await fetchApi<{
        data: any;
        isExisting?: boolean;
        message?: string;
      }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.isExisting) {
        setExistingNotice({
          customer: res.data,
          message: res.message || `Pelanggan dengan nomor WhatsApp ${normalizedPhone} sudah terdaftar di sistem.`,
        });
        onCustomerCreated(res.data);
      } else if (res.data) {
        onCustomerCreated(res.data);
        onClose();
      }
    } catch (err: any) {
      if (err.code === 'CUSTOMER_DELETED') {
        setErrorMessage('Pelanggan dengan nomor WhatsApp ini ada di sistem tetapi berstatus dinonaktifkan atau dihapus.');
      } else if (err.code === 'DUPLICATE_WHATSAPP') {
        setErrorMessage(err.error || 'Nomor WhatsApp ini sudah digunakan oleh pelanggan lain.');
      } else {
        setErrorMessage(err.message || 'Gagal menyimpan data pelanggan. Silakan coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
      <div 
        id="create-customer-modal"
        className="w-full max-w-2xl my-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">Tambah Pelanggan Baru</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 sm:line-clamp-1">Pendaftaran pelanggan ke basis data terpusat HIBA LOS</p>
            </div>
          </div>
          <button
            type="button"
            id="close-create-customer-btn"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-start gap-2.5 text-xs">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {existingNotice && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>Pelanggan Sudah Terdaftar</span>
              </div>
              <p>{existingNotice.message}</p>
              <div className="p-2.5 bg-white/90 dark:bg-slate-900/80 rounded-lg border border-amber-800/40 text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">{existingNotice.customer?.contactName || existingNotice.customer?.contact_name}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {existingNotice.customer?.companyName || existingNotice.customer?.company_name || 'Perorangan'} • WA: {existingNotice.customer?.whatsapp}
                </p>
              </div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300/80">
                Sistem mendeteksi nomor WhatsApp yang sama dan secara otomatis menghubungkan data tanpa membuat duplikasi.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Contact Name */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Nama Kontak <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <input
                type="text"
                id="customer-name-input"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {/* Company Name */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Perusahaan / Instansi
              </label>
              <input
                type="text"
                id="customer-company-input"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Contoh: PT Sumber Rejeki (opsional)"
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {/* WhatsApp */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Nomor WhatsApp <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  id="customer-whatsapp-input"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono"
                />
                <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              </div>
              {normalizedPhone && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono mt-1">
                  Format ternormalisasi: {normalizedPhone}
                </p>
              )}
            </div>

            {/* Email */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Email
              </label>
              <div className="relative">
                <input
                  type="email"
                  id="customer-email-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="budi@example.com"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              </div>
            </div>

            {/* Customer Type */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Tipe Pelanggan <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <select
                id="customer-type-select"
                value={customerType}
                onChange={(e) => setCustomerType(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500"
              >
                <option value="INDIVIDUAL">Perorangan</option>
                <option value="CORPORATE">Perusahaan (PT / B2B)</option>
                <option value="GOVERNMENT">Pemerintahan / BUMN</option>
                <option value="EDUCATION">Sekolah / Kampus / Yayasan</option>
                <option value="AGENT">Agen / Biro Perjalanan</option>
              </select>
            </div>

            {/* City */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Kota Domisili
              </label>
              <input
                type="text"
                id="customer-city-input"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Contoh: Jakarta Timur"
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Address */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Alamat Lengkap
            </label>
            <input
              type="text"
              id="customer-address-input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Jl. Raya Otista No. 123, Jatinegara"
              className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Catatan Khusus
            </label>
            <textarea
              id="customer-notes-input"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Informasi preferensi, referensi, atau catatan relevan..."
              className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Modal Footer */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              id="cancel-create-customer-btn"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Batal
            </button>
            <button
              type="submit"
              id="submit-create-customer-btn"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-600/20 transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Simpan Pelanggan</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
