// Central human-readable Indonesian formatters for all domain enums and codes.
// Keeps internal API/DB enum values intact while rendering clean UI copy.

const fallbackFormat = (val?: string | null): string => {
  if (!val) return '-';
  return val
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

export function formatOriginType(val?: string | null): string {
  switch (val) {
    case 'DIGITAL_MARKETING':
      return 'Digital Marketing';
    case 'MARKETING_SELF_SOURCED':
    case 'SELF_SOURCED':
      return 'Mandiri Marketing';
    case 'OTHER':
      return 'Lainnya';
    default:
      return fallbackFormat(val);
  }
}

export function formatPipelineStage(val?: string | null): string {
  switch (val) {
    case 'LEAD':
      return 'Lead';
    case 'PELUANG':
      return 'Peluang';
    case 'PENAWARAN':
      return 'Penawaran';
    case 'NEGOSIASI':
      return 'Negosiasi';
    case 'CLOSED_WON':
      return 'Closing Berhasil';
    case 'CLOSED_LOST':
      return 'Tidak Closing (Lost)';
    default:
      return fallbackFormat(val);
  }
}

export function formatClosingStatus(val?: string | null): string {
  switch (val) {
    case 'CLOSED_WON':
      return 'Closing Berhasil';
    case 'IN_PROGRESS':
      return 'Dalam Proses';
    case 'LEAD':
    case 'PELUANG':
    case 'PENAWARAN':
    case 'NEGOSIASI':
      return `Dalam Proses (${formatPipelineStage(val)})`;
    default:
      return fallbackFormat(val);
  }
}

export function formatClosingAttributionStatus(val?: string | null): string {
  switch (val) {
    case 'UNATTRIBUTED':
      return 'Belum Closing';
    case 'DIRECT':
      return 'Sesuai Lead Owner';
    case 'CORRECTED':
      return 'Dikoreksi Supervisor/Admin';
    case 'SPECIAL_PENDING':
      return 'Menunggu Persetujuan Khusus';
    case 'SPECIAL_APPROVED':
      return 'Atribusi Khusus Disetujui';
    case 'SPECIAL_REJECTED':
      return 'Atribusi Khusus Ditolak';
    default:
      return fallbackFormat(val);
  }
}

export function formatLeadRelationType(val?: string | null): string {
  switch (val) {
    case 'SAME_CUSTOMER':
      return 'Pelanggan Sama';
    case 'SAME_CUSTOMER_NAME':
      return 'Nama Pendaftar / Kontak Sama';
    case 'SAME_COMPANY':
      return 'Perusahaan Sama';
    case 'SHARED_OPPORTUNITY':
      return 'Peluang Transaksi Terkait';
    case 'MANUAL_LINK':
      return 'Tautan Manual Admin';
    case 'OTHER':
      return 'Lainnya';
    default:
      return fallbackFormat(val);
  }
}

export function formatSlaStatus(val?: string | null): string {
  switch (val) {
    case 'ON_TIME':
      return 'Tepat Waktu';
    case 'DUE_SOON':
      return 'Mendekati Batas';
    case 'BREACHED':
    case 'OVERDUE':
      return 'Melewati Batas';
    default:
      return fallbackFormat(val);
  }
}

export function formatCustomerType(val?: string | null): string {
  switch (val) {
    case 'INDIVIDUAL':
      return 'Perorangan';
    case 'CORPORATE':
      return 'Perusahaan';
    case 'GOVERNMENT':
      return 'Pemerintahan / BUMN';
    case 'EDUCATION':
      return 'Pendidikan / Yayasan';
    case 'AGENT':
      return 'Agen / Biro Perjalanan';
    default:
      return fallbackFormat(val);
  }
}

export function formatCustomerClassification(val?: string | null): string {
  switch (val) {
    case 'REPEAT':
      return 'Pelanggan Berulang';
    case 'NEW':
      return 'Pelanggan Baru';
    case 'NON_SALES':
      return 'Non-Sales';
    case 'PROSPECT':
      return 'Prospek';
    default:
      return fallbackFormat(val);
  }
}

export function formatBookingStatus(val?: string | null): string {
  switch (val) {
    case 'CONFIRMED':
      return 'Terkonfirmasi';
    case 'COMPLETED':
      return 'Selesai';
    case 'CANCELLED':
      return 'Dibatalkan';
    case 'DRAFT':
      return 'Draf';
    default:
      return fallbackFormat(val);
  }
}

export function formatInvoiceStatus(val?: string | null): string {
  switch (val) {
    case 'UNPAID':
      return 'Belum Dibayar';
    case 'PARTIAL':
      return 'Dibayar Sebagian';
    case 'PAID':
      return 'Lunas';
    default:
      return fallbackFormat(val);
  }
}

export function formatPaymentMethod(val?: string | null): string {
  switch (val) {
    case 'BANK_TRANSFER':
      return 'Transfer Bank';
    case 'GIRO':
      return 'Giro';
    case 'CASH':
      return 'Tunai';
    case 'OTHER':
      return 'Lainnya';
    default:
      return fallbackFormat(val);
  }
}

export function formatFollowUpType(val?: string | null): string {
  switch (val) {
    case 'WHATSAPP':
      return 'WhatsApp';
    case 'CALL':
      return 'Telepon';
    case 'EMAIL':
      return 'Email';
    case 'MEETING':
      return 'Pertemuan';
    case 'QUOTATION':
      return 'Penawaran (SPH)';
    case 'VISIT':
      return 'Kunjungan / Survei';
    case 'OTHER':
      return 'Lainnya';
    default:
      return fallbackFormat(val);
  }
}

export function formatPriority(val?: string | null): string {
  switch (val) {
    case 'LOW':
      return 'Rendah';
    case 'MEDIUM':
      return 'Sedang';
    case 'HIGH':
      return 'Tinggi';
    case 'URGENT':
      return 'Mendesak';
    default:
      return fallbackFormat(val);
  }
}

export function formatServiceCategory(val?: string | null): string {
  switch (val) {
    case 'SALES':
      return 'Komersial (Penjualan)';
    case 'NON_SALES_CS':
      return 'Operasional & Layanan Pelanggan';
    case 'SPECIAL':
      return 'Layanan Khusus';
    default:
      return fallbackFormat(val);
  }
}

export const SERVICE_SORT_ORDER = [
  'CW',
  'AJK',
  'HRC',
  'HILOG',
  'HAM',
  'AKAP',
  'HIBA_BANDARA',
  'KOMPLAIN',
  'KEHILANGAN',
  'LAIN_LAIN',
] as const;

export function sortServices<T extends { code?: string | null; name?: string | null }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const codeA = a.code ? String(a.code).toUpperCase() : '';
    const codeB = b.code ? String(b.code).toUpperCase() : '';
    const idxA = codeA ? SERVICE_SORT_ORDER.indexOf(codeA as (typeof SERVICE_SORT_ORDER)[number]) : -1;
    const idxB = codeB ? SERVICE_SORT_ORDER.indexOf(codeB as (typeof SERVICE_SORT_ORDER)[number]) : -1;
    const rankA = idxA === -1 ? Number.MAX_SAFE_INTEGER : idxA;
    const rankB = idxB === -1 ? Number.MAX_SAFE_INTEGER : idxB;
    if (rankA !== rankB) return rankA - rankB;
    return (a.name || a.code || '').localeCompare(b.name || b.code || '', 'id');
  });
}

export function formatServiceCode(code?: string | null, name?: string | null): string {
  switch (code) {
    case 'HIBA_BANDARA':
      return 'Hiba Bandara';
    case 'LAIN_LAIN':
      return 'Lain-lain';
    case 'CW':
      return 'Carter Wisata';
    case 'AJK':
      return 'Antar-Jemput Karyawan';
    case 'HRC':
      return 'Hibarent';
    case 'HILOG':
      return 'Hiba Logistik';
    case 'HAM':
      return 'Hibaindo Armada Motor';
    case 'AKAP':
      return 'AKAP';
    default:
      if (name && name.trim()) return name;
      return fallbackFormat(code);
  }
}

export function formatSourceCode(code?: string | null, name?: string | null): string {
  if (name && name.trim()) return name;
  switch (code) {
    case 'SELF_SOURCED':
    case 'MARKETING_SELF_SOURCED':
      return 'Mandiri Marketing';
    case 'GOOGLE_ADS':
      return 'Google Ads';
    case 'INSTAGRAM':
      return 'Instagram';
    case 'TIKTOK':
      return 'TikTok';
    case 'WEBSITE':
      return 'Website';
    case 'WHATSAPP_OFFICIAL':
      return 'WhatsApp Resmi';
    case 'REFERRAL':
      return 'Rujukan / Referensi';
    default:
      return fallbackFormat(code);
  }
}

export function formatCSStatus(val?: string | null): string {
  switch (val) {
    case 'NEW':
      return 'Baru';
    case 'ASSIGNED':
      return 'Ditugaskan';
    case 'IN_PROGRESS':
      return 'Diproses';
    case 'RESOLVED':
      return 'Terselesaikan';
    case 'CLOSED':
      return 'Ditutup';
    default:
      return fallbackFormat(val);
  }
}

export function formatCSCategory(val?: string | null): string {
  switch (val) {
    case 'KOMPLAIN':
      return 'Komplain';
    case 'KEHILANGAN':
      return 'Kehilangan';
    case 'LOST_ITEM':
      return 'Barang Hilang';
    case 'SCHEDULE_INQUIRY':
      return 'Informasi Jadwal';
    case 'INFORMASI':
      return 'Informasi';
    case 'JADWAL':
      return 'Jadwal';
    case 'GENERAL':
      return 'Umum';
    case 'LAINNYA':
      return 'Lainnya';
    default:
      return fallbackFormat(val);
  }
}

export function formatAuditAction(val?: string | null): string {
  switch (val) {
    case 'LOGIN_SUCCESS':
      return 'Masuk ke Sistem';
    case 'LOGIN_FAILED':
      return 'Gagal Masuk';
    case 'LOGOUT':
      return 'Keluar Sistem';
    case 'ACCESS_DENIED':
      return 'Akses Ditolak';
    case 'ROLE_CHANGE':
      return 'Peran Pengguna Diubah';
    case 'USER_ACTIVATED':
      return 'Akun Diaktifkan / Disetujui';
    case 'USER_DEACTIVATED':
      return 'Akun Dinonaktifkan / Ditolak';
    case 'UPDATE_PROFILE':
      return 'Profil Diperbarui';
    case 'CHANGE_PASSWORD':
      return 'Kata Sandi Diubah';
    case 'ADMIN_RESET_PASSWORD':
      return 'Kata Sandi Direset Admin';
    case 'TICKET_CREATED':
    case 'CREATE_CS_TICKET':
      return 'Tiket CS Dibuat';
    case 'TICKET_UPDATED':
    case 'UPDATE_CS_TICKET':
      return 'Tiket CS Diperbarui';
    case 'TICKET_ASSIGNED':
      return 'Tiket Ditugaskan';
    case 'STATUS_CHANGED':
    case 'UPDATE_STATUS':
      return 'Status Diubah';
    case 'TICKET_RESOLVED':
      return 'Tiket Terselesaikan';
    case 'TICKET_CLOSED':
      return 'Tiket Ditutup';
    case 'NOTE_ADDED':
    case 'COMMENT_ADDED':
    case 'CREATE_FOLLOW_UP':
      return 'Tindak Lanjut Dicatat';
    case 'LEAD_CREATED':
    case 'CREATE_LEAD':
      return 'Lead Baru Dibuat';
    case 'UPDATE_LEAD':
      return 'Data Lead Diperbarui';
    case 'LEAD_ASSIGNED':
    case 'ASSIGN_LEAD':
      return 'Lead Ditugaskan';
    case 'LEAD_REASSIGNED':
    case 'REASSIGN_LEAD':
      return 'Penugasan Lead Dialihkan';
    case 'STAGE_CHANGED':
    case 'PIPELINE_STAGE_CHANGE':
      return 'Tahap Pipeline Diubah';
    case 'OVERRIDE_LEAD_ATTRIBUTION':
      return 'Atribusi Lead Diubah';
    case 'LINK_RELATED_LEAD':
      return 'Relasi Antar-Lead Ditambahkan';
    case 'CONFIRM_RELATED_LEAD':
      return 'Relasi Antar-Lead Dikonfirmasi';
    case 'UNLINK_RELATED_LEAD':
      return 'Relasi Antar-Lead Diputuskan';
    case 'REQUEST_SPECIAL_ATTRIBUTION':
      return 'Pengajuan Atribusi Khusus';
    case 'CORRECT_CLOSING_ATTRIBUTION':
      return 'Koreksi Atribusi Closing';
    case 'APPROVE_SPECIAL_ATTRIBUTION':
      return 'Atribusi Khusus Disetujui';
    case 'REJECT_SPECIAL_ATTRIBUTION':
      return 'Atribusi Khusus Ditolak';
    case 'CREATE_CUSTOMER':
      return 'Pelanggan Baru Dibuat';
    case 'UPDATE_CUSTOMER':
      return 'Data Pelanggan Diperbarui';
    case 'BOOKING_CREATED':
    case 'CREATE_BOOKING':
      return 'Booking Baru Dibuat';
    case 'BOOKING_VOIDED':
    case 'CANCEL_BOOKING':
    case 'VOID_BOOKING':
      return 'Booking Dibatalkan';
    case 'UPDATE_BOOKING':
      return 'Booking Diperbarui';
    case 'PAYMENT_ADDED':
    case 'CREATE_PAYMENT':
      return 'Pembayaran Dicatat';
    case 'CREATE_MASTER_DATA':
      return 'Master Data Ditambahkan';
    case 'UPDATE_MASTER_DATA':
      return 'Master Data Diperbarui';
    default:
      return fallbackFormat(val);
  }
}

export function formatAuditEntity(entity?: string | null): string {
  switch (entity) {
    case 'leads':
      return 'Prospek Lead';
    case 'lead_relations':
      return 'Relasi Antar-Lead';
    case 'bookings':
      return 'Booking & Transaksi';
    case 'payments':
      return 'Pembayaran';
    case 'customers':
      return 'Pelanggan';
    case 'cs_tickets':
      return 'Tiket CS';
    case 'follow_ups':
      return 'Tindak Lanjut';
    case 'users':
      return 'Pengguna & Akun';
    case 'services':
      return 'Master Layanan';
    case 'permissions':
      return 'Hak Akses';
    default:
      return fallbackFormat(entity);
  }
}

const AUDIT_FIELD_LABELS: Record<string, string> = {
  stage: 'Tahap Pipeline',
  originType: 'Asal Atribusi',
  initialOwnerId: 'Lead Owner Awal',
  assignedTo: 'Penanggung Jawab',
  previousAssigneeId: 'Marketer Sebelumnya',
  newAssigneeId: 'Marketer Baru',
  closingOwnerId: 'Closing Owner Utama',
  previousClosingOwnerId: 'Closing Owner Sebelumnya',
  newClosingOwnerId: 'Closing Owner Baru',
  coContributorId: 'Kontributor Pendukung',
  closingAttributionStatus: 'Status Atribusi Closing',
  attributionNotes: 'Catatan Atribusi',
  registeredName: 'Nama Pendaftar',
  relatedLeadNumber: 'ID Lead Terkait',
  relationType: 'Jenis Relasi Lead',
  previousStatus: 'Status Sebelumnya',
  newStatus: 'Status Baru',
  status: 'Status',
  priority: 'Prioritas',
  bookedValue: 'Nilai Booking',
  amount: 'Nominal Pembayaran',
  paymentMethod: 'Metode Pembayaran',
  paymentDate: 'Tanggal Bayar',
  referenceNumber: 'Nomor Referensi',
  invoiceNumber: 'Nomor Invoice',
  invoiceDate: 'Tanggal Invoice',
  invoiceStatus: 'Status Tagihan',
  suratJalanNumber: 'Nomor Surat Jalan',
  serviceDate: 'Tanggal Layanan',
  serviceEndDate: 'Tanggal Selesai Layanan',
  bookingNumber: 'Nomor Booking',
  leadNumber: 'ID Lead',
  ticketNumber: 'Nomor Tiket',
  serviceCode: 'Layanan',
  category: 'Kategori',
  resolution: 'Catatan Solusi',
  reason: 'Alasan',
  notes: 'Catatan',
  nextAction: 'Rencana Berikutnya',
  activityType: 'Kanal Aktivitas',
  contactName: 'Nama Kontak',
  companyName: 'Perusahaan',
  whatsapp: 'WhatsApp',
  phone: 'Telepon',
  email: 'Email',
  address: 'Alamat',
  city: 'Kota',
  customerType: 'Tipe Pelanggan',
  industry: 'Sektor Industri',
  roleId: 'Peran',
  role: 'Peran',
  isActive: 'Status Aktif',
  registrationStatus: 'Status Pendaftaran',
  updatedFields: 'Kolom Diperbarui',
  mode: 'Jenis Tindakan',
  method: 'Metode Masuk',
  code: 'Kode',
  name: 'Nama',
  nik: 'NIK',
  targetNik: 'NIK Target',
  targetEmail: 'Email Target',
  subject: 'Subjek',
};

const PROFILE_FIELD_NAME_ID: Record<string, string> = {
  name: 'Nama Lengkap',
  username: 'Username',
  phone: 'Telepon',
  bio: 'Bio',
  jobTitle: 'Jabatan',
  department: 'Divisi / Departemen',
  location: 'Lokasi',
  website: 'Website',
  dateOfBirth: 'Tanggal Lahir',
  gender: 'Jenis Kelamin',
  socialLinks: 'Media Sosial',
  avatarUrl: 'Foto Profil',
  coverUrl: 'Foto Sampul',
};

export interface AuditDiffItem {
  key: string;
  label: string;
  oldText?: string;
  newText?: string;
}

export function formatAuditFieldValue(
  key: string,
  val: unknown,
  userNamesMap?: Record<string, string>
): string {
  if (val === null || val === undefined || val === '') return '-';

  if (Array.isArray(val)) {
    if (key === 'updatedFields') {
      return val.map((item) => PROFILE_FIELD_NAME_ID[String(item)] || fallbackFormat(String(item))).join(', ');
    }
    return val.map((v) => String(v)).join(', ');
  }

  if (typeof val === 'boolean') {
    if (key === 'isActive') return val ? 'Aktif' : 'Nonaktif';
    return val ? 'Ya' : 'Tidak';
  }

  const str = String(val);

  if (
    key === 'assignedTo' ||
    key === 'previousAssigneeId' ||
    key === 'newAssigneeId' ||
    key === 'initialOwnerId' ||
    key === 'closingOwnerId' ||
    key === 'previousClosingOwnerId' ||
    key === 'newClosingOwnerId' ||
    key === 'coContributorId'
  ) {
    if (userNamesMap && userNamesMap[str]) return userNamesMap[str];
    return str;
  }

  switch (key) {
    case 'stage':
      return formatPipelineStage(str);
    case 'originType':
      return formatOriginType(str);
    case 'closingAttributionStatus':
      return formatClosingAttributionStatus(str);
    case 'relationType':
      return formatLeadRelationType(str);
    case 'priority':
      return formatPriority(str);
    case 'paymentMethod':
      return formatPaymentMethod(str);
    case 'invoiceStatus':
      return formatInvoiceStatus(str);
    case 'activityType':
      return formatFollowUpType(str);
    case 'customerType':
      return formatCustomerType(str);
    case 'serviceCode':
      return formatServiceCode(str);
    case 'roleId':
    case 'role':
      return formatRoleLabel(str);
    case 'status':
      if (['DRAFT', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(str)) {
        return formatBookingStatus(str);
      }
      if (['NEW', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(str)) {
        return formatCSStatus(str);
      }
      if (['SUGGESTED', 'CONFIRMED', 'REJECTED'].includes(str)) {
        return str === 'REJECTED' ? 'Diputuskan' : str === 'CONFIRMED' ? 'Terkonfirmasi' : 'Terdeteksi';
      }
      return fallbackFormat(str);
    case 'registrationStatus':
      if (str === 'PENDING') return 'Menunggu Konfirmasi';
      if (str === 'APPROVED') return 'Disetujui';
      if (str === 'REJECTED') return 'Ditolak';
      return fallbackFormat(str);
    case 'category':
      if (['SALES', 'NON_SALES_CS', 'SPECIAL'].includes(str)) return formatServiceCategory(str);
      return formatCSCategory(str);
    case 'bookedValue':
    case 'amount': {
      const n = Number(val);
      if (!Number.isNaN(n)) {
        return `Rp ${n.toLocaleString('id-ID')}`;
      }
      return str;
    }
    case 'mode':
      if (str === 'UPDATED') return 'Diperbarui';
      if (str === 'INITIAL_SET') return 'Pembuatan Awal';
      if (str === 'RESET') return 'Reset oleh Admin';
      return fallbackFormat(str);
    case 'method':
      if (str === 'NIK_PASSWORD') return 'NIK & Kata Sandi';
      if (str === 'PASSWORD') return 'Email & Kata Sandi';
      if (str === 'GOOGLE') return 'Akun Google';
      return fallbackFormat(str);
    default:
      return str;
  }
}

const SKIP_DIFF_KEYS = new Set([
  'leadId',
  'relatedLeadId',
  'bookingId',
  'customerId',
  'requiredPermission',
  'userPermissions',
]);

export function extractAuditDiffs(
  oldValue?: Record<string, any> | null,
  newValue?: Record<string, any> | null,
  userNamesMap?: Record<string, string>
): AuditDiffItem[] {
  const keys = new Set<string>();
  if (oldValue && typeof oldValue === 'object') {
    Object.keys(oldValue).forEach((k) => {
      if (!SKIP_DIFF_KEYS.has(k)) keys.add(k);
    });
  }
  if (newValue && typeof newValue === 'object') {
    Object.keys(newValue).forEach((k) => {
      if (!SKIP_DIFF_KEYS.has(k)) keys.add(k);
    });
  }

  const items: AuditDiffItem[] = [];
  for (const key of keys) {
    const hasOld = oldValue && Object.prototype.hasOwnProperty.call(oldValue, key);
    const hasNew = newValue && Object.prototype.hasOwnProperty.call(newValue, key);
    const rawOld = hasOld ? oldValue![key] : undefined;
    const rawNew = hasNew ? newValue![key] : undefined;

    // Skip unchanged fields when both old and new are provided
    if (hasOld && hasNew && JSON.stringify(rawOld ?? null) === JSON.stringify(rawNew ?? null)) {
      continue;
    }

    const label = AUDIT_FIELD_LABELS[key] || fallbackFormat(key);
    items.push({
      key,
      label,
      oldText: hasOld ? formatAuditFieldValue(key, rawOld, userNamesMap) : undefined,
      newText: hasNew ? formatAuditFieldValue(key, rawNew, userNamesMap) : undefined,
    });
  }

  return items;
}

export function formatRoleLabel(roleId?: string | null): string {
  switch (roleId) {
    case 'MASTER_ADMIN':
      return 'Master Admin';
    case 'MANAGEMENT':
      return 'Manajemen';
    case 'SUPERVISOR':
      return 'Supervisor';
    case 'ADMIN_LEADS':
      return 'Admin Leads';
    case 'MARKETING':
      return 'Marketing';
    case 'CUSTOMER_SERVICE':
      return 'Customer Service';
    default:
      return fallbackFormat(roleId);
  }
}

export const SERVICE_DIVISION_BY_CODE: Record<string, string> = {
  CW: 'Carter Wisata & Antar-Jemput Karyawan',
  AJK: 'Carter Wisata & Antar-Jemput Karyawan',
  HRC: 'Hibarent',
  HILOG: 'Hiba Logistik',
  HAM: 'Hibaindo Armada Motor',
  AKAP: 'AKAP',
  HIBA_BANDARA: 'Hiba Bandara',
  KOMPLAIN: 'Komplain & Kehilangan',
  KEHILANGAN: 'Komplain & Kehilangan',
};

export function getServiceDivisionForCode(code?: string | null): string | null {
  if (!code) return null;
  return SERVICE_DIVISION_BY_CODE[String(code).toUpperCase()] || null;
}

export function doesSpecialistMatchService(
  specialist: { department?: string | null; jobTitle?: string | null },
  serviceCode?: string | null
): boolean {
  const targetDivision = getServiceDivisionForCode(serviceCode);
  if (!targetDivision) return false;
  const dept = (specialist.department || '').trim().toLowerCase();
  const title = (specialist.jobTitle || '').trim().toLowerCase();
  const target = targetDivision.toLowerCase();
  if (dept && (dept === target || dept.includes(target) || target.includes(dept))) {
    return true;
  }
  if (!title) return false;
  switch (String(serviceCode).toUpperCase()) {
    case 'CW':
    case 'AJK':
      return title.includes('carter wisata') || title.includes('ajk') || title.includes('antar-jemput');
    case 'HRC':
      return title.includes('hibarent');
    case 'HILOG':
      return title.includes('logistik') || title.includes('hilog');
    case 'HAM':
      return title.includes('hibaindo') || title.includes('motor') || title.includes('ham');
    case 'AKAP':
      return title.includes('akap');
    case 'HIBA_BANDARA':
      return title.includes('bandara');
    case 'KOMPLAIN':
    case 'KEHILANGAN':
      return title.includes('komplain') || title.includes('kehilangan');
    default:
      return false;
  }
}

export interface PermissionMeta {
  code: string;
  label: string;
  group: string;
}

const PERMISSION_META_MAP: Record<string, { label: string; group: string }> = {
  'lead:create_all_sources': { label: 'Buat Lead dari Semua Sumber', group: 'Lead & Relasi' },
  'lead:create_self': { label: 'Buat Lead Mandiri (Self Sourced)', group: 'Lead & Relasi' },
  'lead:modify_origin_type': { label: 'Ubah Asal Atribusi Lead', group: 'Lead & Relasi' },
  'lead:view_all': { label: 'Lihat Semua Lead Lintas Tim', group: 'Lead & Relasi' },
  'lead:view_assigned': { label: 'Lihat Lead yang Ditugaskan Saja', group: 'Lead & Relasi' },
  'lead:assign': { label: 'Tugaskan & Alihkan Lead ke Marketing', group: 'Lead & Relasi' },
  'lead:stage_update': { label: 'Ubah Tahap Pipeline Lead', group: 'Lead & Relasi' },
  'lead:follow_up_create': { label: 'Catat Aktivitas Tindak Lanjut (Follow-Up)', group: 'Lead & Relasi' },
  'lead:manage_relations': { label: 'Tautkan & Konfirmasi Relasi Antar-Lead', group: 'Lead & Relasi' },
  'service:select_lain_lain': { label: 'Pilih Layanan Khusus (Lain-lain)', group: 'Lead & Relasi' },

  'customer:view_all': { label: 'Lihat Semua Data Pelanggan', group: 'Pelanggan' },
  'customer:view_assigned_scope': { label: 'Lihat Pelanggan dalam Cakupan Tugas', group: 'Pelanggan' },
  'customer:view_cs_scope': { label: 'Lihat Pelanggan dalam Cakupan CS', group: 'Pelanggan' },
  'customer:create': { label: 'Tambah Data Pelanggan Baru', group: 'Pelanggan' },
  'customer:update': { label: 'Perbarui Data Pelanggan', group: 'Pelanggan' },

  'booking:create': { label: 'Buat Transaksi Booking Baru', group: 'Booking & Atribusi' },
  'booking:view_all': { label: 'Lihat Semua Transaksi Booking', group: 'Booking & Atribusi' },
  'booking:view_own': { label: 'Lihat Booking Milik Sendiri', group: 'Booking & Atribusi' },
  'booking:update': { label: 'Perbarui Dokumen & Pembayaran Booking', group: 'Booking & Atribusi' },
  'booking:void': { label: 'Batalkan (Void) Transaksi Booking', group: 'Booking & Atribusi' },
  'booking:attribute_override': { label: 'Koreksi & Setujui Atribusi Closing', group: 'Booking & Atribusi' },

  'cs:ticket_create': { label: 'Buat Tiket Customer Service', group: 'Customer Service' },
  'cs:manage': { label: 'Kelola & Selesaikan Tiket CS', group: 'Customer Service' },
  'cs:view': { label: 'Pantau Tiket Customer Service (Baca)', group: 'Customer Service' },

  'report:view_kpi': { label: 'Lihat Dashboard KPI & Performa', group: 'Laporan, Master & Sistem' },
  'master:read_all': { label: 'Lihat Semua Master Data', group: 'Laporan, Master & Sistem' },
  'master:read_marketing': { label: 'Lihat Master Data Layanan Komersial', group: 'Laporan, Master & Sistem' },
  'master:read_cs': { label: 'Lihat Master Data Layanan CS', group: 'Laporan, Master & Sistem' },
  'master:mutate': { label: 'Tambah & Ubah Master Data', group: 'Laporan, Master & Sistem' },
  'system:admin': { label: 'Kelola Pengguna, Peran & Audit Sistem', group: 'Laporan, Master & Sistem' },
};

export function getPermissionMeta(code: string): PermissionMeta {
  const matched = PERMISSION_META_MAP[code];
  if (matched) {
    return { code, label: matched.label, group: matched.group };
  }
  return {
    code,
    label: fallbackFormat(code.replace(/:/g, ' - ')),
    group: 'Lainnya',
  };
}


