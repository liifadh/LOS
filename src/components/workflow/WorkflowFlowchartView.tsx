// src/components/workflow/WorkflowFlowchartView.tsx
import React, { useMemo, useState } from 'react';
import { AuthProfile, RoleId } from '../../types.ts';
import { formatRoleLabel } from '../../lib/labels.ts';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Headphones,
  History,
  Inbox,
  Layers,
  ReceiptText,
  Scale,
  ShieldCheck,
  Target,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type { NavTab } from '../Sidebar.tsx';

interface WorkflowFlowchartViewProps {
  profile: AuthProfile;
  onNavigateToTab?: (tab: NavTab) => void;
}

type RoleFilter = 'ALL' | RoleId;

interface RoleTaskDetail {
  roleId: RoleId;
  involvement: 'Utama' | 'Pengawasan' | 'Pendukung';
  duties: string[];
  restriction?: string;
}

interface FlowchartStep {
  id: string;
  stepNumber: string;
  isNonSales?: boolean;
  title: string;
  shortTitle: string;
  phaseLabel: string;
  leadRoleSummary: string;
  trigger: string;
  outcome: string;
  icon: React.ComponentType<{ className?: string }>;
  branchNote?: string;
  primaryRoles: RoleId[];
  businessRules: string[];
  systemFields: string[];
  roleTasks: RoleTaskDetail[];
  targetTab?: NavTab;
  targetTabLabel?: string;
}

const ROLE_OPTIONS: Array<{
  id: RoleFilter;
  label: string;
  shortDesc: string;
}> = [
  { id: 'ALL', label: 'Semua Peran', shortDesc: 'Tampilkan alur lengkap lintas seluruh divisi HIBA Group' },
  {
    id: 'ADMIN_LEADS',
    label: 'Admin Leads',
    shortDesc: 'Operator penerimaan lead komersial (Digital, Offline, Referral), verifikasi pelanggan, penautan relasi lead & penugasan ke Marketing spesialis (tidak mengubah pipeline/booking/CS)',
  },
  {
    id: 'MARKETING',
    label: 'Marketing',
    shortDesc: 'Eksekusi prospek mandiri (Self Sourced), tindak lanjut SLA, pipeline penawaran, negosiasi, pembuatan booking & pencatatan pembayaran awal',
  },
  {
    id: 'SUPERVISOR',
    label: 'Supervisor',
    shortDesc: 'Pengawasan SLA & tim, pengalihan lead, persetujuan atribusi khusus, koreksi Closing Owner, validasi Void booking & pantau tiket CS',
  },
  {
    id: 'CUSTOMER_SERVICE',
    label: 'Customer Service',
    shortDesc: 'Penanganan tiket layanan non-sales (AKAP, Hiba Bandara, Komplain & Kehilangan) serta pembaruan profil pelanggan cakupan CS',
  },
  {
    id: 'MANAGEMENT',
    label: 'Manajemen',
    shortDesc: 'Pemantauan strategis KPI komersial, Performa Marketing, conversion rate, revenue unik & log perubahan sistem (read-only)',
  },
  {
    id: 'MASTER_ADMIN',
    label: 'Master Admin',
    shortDesc: 'Super Admin sistem: kendali penuh akun & peran pengguna, Master Data, override Origin Type & atribusi, pembatalan booking, pengelolaan CS & audit menyeluruh',
  },
];

const FLOWCHART_STEPS: FlowchartStep[] = [
  {
    id: 'intake',
    stepNumber: '01',
    title: 'Lead Masuk & Identifikasi Pelanggan',
    shortTitle: 'Masuk & Klasifikasi',
    phaseLabel: 'Gerbang Masuk',
    leadRoleSummary: 'Admin Leads · Marketing · Customer Service',
    trigger: 'Pelanggan menghubungi via Website, Instagram, TikTok, Facebook, YouTube, Google, WhatsApp Resmi, Referral, Partner, Offline, atau prospek mandiri Marketing.',
    outcome: 'Terbentuk identitas Pelanggan + Record Lead komersial unik (ID HG-YYYY-XXXXXX) oleh Admin Leads/Marketing, atau masuk Jalur Non-Sales (Tiket CS) oleh Customer Service bila bukan permintaan penjualan.',
    icon: Inbox,
    branchNote: 'Pemilahan Jalur: Layanan Komersial (CW, AJK, HRC, HILOG, HAM) & Lain-lain masuk ke Jalur Sales (Tahap 02–06) · Layanan Non-Sales (AKAP, Hiba Bandara, Komplain, Kehilangan) masuk ke Jalur Non-Sales (Customer Service).',
    primaryRoles: ['ADMIN_LEADS', 'MARKETING', 'CUSTOMER_SERVICE', 'MASTER_ADMIN'],
    businessRules: [
      'Identitas Pelanggan dipisahkan dari record Lead sehingga satu pelanggan dapat memiliki banyak lead dari waktu atau layanan berbeda tanpa saling menimpa.',
      'Sistem tidak boleh menggabungkan atau menganggap sama dua lead hanya karena nama pendaftarnya kebetulan sama.',
      'Asal atribusi (Digital Marketing vs Mandiri Marketing vs Lainnya) ditentukan otomatis dari sumber lead dan dikunci sejak awal; koreksi Origin Type hanya dapat dilakukan Master Admin.',
    ],
    systemFields: ['ID Lead (HG-YYYY-XXXXXX)', 'Identitas Pelanggan', 'Sumber Lead & Origin Type', 'Kategori Layanan'],
    targetTab: 'leads',
    targetTabLabel: 'Buka Modul Lead',
    roleTasks: [
      {
        roleId: 'ADMIN_LEADS',
        involvement: 'Utama',
        duties: [
          'Mencatat lead komersial masuk dari seluruh kanal (Website, Sosial Media, WhatsApp Resmi, Google, Offline, Referral, Partner).',
          'Memverifikasi nomor WhatsApp dan profil pelanggan untuk membedakan pelanggan baru vs pelanggan lama.',
          'Menentukan jenis layanan komersial atau kategori khusus Lain-lain jika kebutuhan belum final.',
        ],
        restriction: 'Tidak mengakses modul Tiket CS — bila ada permintaan non-sales (AKAP, Hiba Bandara, Komplain, Kehilangan), diteruskan ke Customer Service.',
      },
      {
        roleId: 'MARKETING',
        involvement: 'Utama',
        duties: [
          'Dapat menginput lead Prospek Mandiri (Self Sourced) dari jaringan pribadi langsung ke daftar dan laporan Performa Pribadi miliknya sendiri.',
        ],
        restriction: 'Lead Prospek Mandiri bersifat rahasia pribadi (tidak terlihat oleh Master Admin, Supervisor, Manajemen, maupun Marketing lain) dan tidak boleh berasal dari kanal Digital Marketing resmi atau layanan Lain-lain.',
      },
      {
        roleId: 'CUSTOMER_SERVICE',
        involvement: 'Utama',
        duties: [
          'Menerima permintaan atau aduan non-sales (AKAP, Hiba Bandara, Komplain, Kehilangan) dan mencatatnya langsung sebagai Tiket CS beserta profil pelanggan cakupan CS.',
        ],
        restriction: 'Tidak mengakses modul Lead komersial maupun sumber Digital Marketing.',
      },
      {
        roleId: 'MASTER_ADMIN',
        involvement: 'Pendukung',
        duties: [
          'Mengatur daftar master layanan dan sumber lead serta menjadi satu-satunya peran yang berwenang mengoreksi Origin Type bila terjadi kesalahan input awal.',
        ],
      },
    ],
  },
  {
    id: 'relation_assign',
    stepNumber: '02',
    title: 'Penautan Relasi Lead & Penugasan Spesialis',
    shortTitle: 'Relasi & Penugasan',
    phaseLabel: 'Kualifikasi & Distribusi',
    leadRoleSummary: 'Admin Leads · Supervisor · Master Admin',
    trigger: 'Lead komersial telah tercatat dan perlu ditautkan dengan riwayat terkait (jika ada) serta didistribusikan ke Marketing yang berwenang.',
    outcome: 'Lead Owner awal terkunci, relasi antar-lead terkonfirmasi (jika ditemukan kemiripan), dan arloji SLA respon pertama mulai berjalan.',
    icon: GitBranch,
    branchNote: 'Spesialisasi Komersial: Carter Wisata & AJK · Hibarent · Hiba Logistik · Hibaindo Armada Motor',
    primaryRoles: ['ADMIN_LEADS', 'SUPERVISOR', 'MASTER_ADMIN'],
    businessRules: [
      'Jika pelanggan pernah bertanya sebelumnya (misal Lead 1 hanya tanya harga oleh Marketing A, lalu masuk Lead 2 oleh Marketing B), keduanya ditautkan lewat Relasi Lead tanpa menghapus pemilik awal masing-masing.',
      'Initial Owner (Lead Owner pertama) tetap dipertahankan secara historis di setiap record lead.',
      'Lead Mandiri Marketing (Self Sourced) bersifat privat milik Marketing pembuatnya: tidak terlihat oleh peran lain, tidak ikut relasi antar-lead perusahaan, dan tidak dialihkan lewat alur penugasan standar.',
      'SLA Respon Pertama dihitung sejak penugasan: Tepat Waktu (≤ 2 jam), Mendekati Batas (> 2–4 jam), Melewati Batas (> 4 jam).',
    ],
    systemFields: ['Lead Owner (Initial & Assignee)', 'Related Lead IDs', 'Jenis & Status Relasi', 'Arloji SLA'],
    targetTab: 'leads',
    targetTabLabel: 'Lihat Daftar Lead',
    roleTasks: [
      {
        roleId: 'ADMIN_LEADS',
        involvement: 'Utama',
        duties: [
          'Memeriksa kandidat relasi lead berdasarkan kemiripan nomor WhatsApp, nama pendaftar, atau perusahaan.',
          'Menautkan dan mengonfirmasi relasi antar-lead agar riwayat komunikasi tetap terhubung namun kepemilikan terpisah.',
          'Menugaskan lead komersial ke Marketing spesialis yang sesuai dengan jenis layanannya.',
        ],
      },
      {
        roleId: 'SUPERVISOR',
        involvement: 'Pengawasan',
        duties: [
          'Memantau antrean lead belum tertugaskan dan indikator SLA tim.',
          'Mengalihkan penugasan (Reassign) lead non-Self Sourced ke Marketing lain bila diperlukan dengan mencantumkan alasan wajib.',
        ],
      },
      {
        roleId: 'MARKETING',
        involvement: 'Pendukung',
        duties: [
          'Menerima notifikasi penugasan baru dan segera meninjau konteks riwayat serta relasi lead sebelum menghubungi pelanggan.',
        ],
        restriction: 'Tidak dapat menautkan, memutus, atau mengalihkan kepemilikan lead ke Marketing lain.',
      },
      {
        roleId: 'MASTER_ADMIN',
        involvement: 'Pengawasan',
        duties: [
          'Mengawasi seluruh penugasan lintas divisi dan berhak melakukan intervensi relasi maupun distribusi kapan saja.',
        ],
      },
    ],
  },
  {
    id: 'pipeline_followup',
    stepNumber: '03',
    title: 'Tindak Lanjut & Pergerakan Pipeline',
    shortTitle: 'Pipeline & Follow-Up',
    phaseLabel: 'Negosiasi Komersial',
    leadRoleSummary: 'Marketing · Supervisor',
    trigger: 'Marketing menerima tugas lead dan memulai komunikasi penawaran harga hingga negosiasi final.',
    outcome: 'Tahap bergerak dari Lead → Peluang → Penawaran → Negosiasi dengan riwayat komunikasi lengkap, atau berhenti di inquiry tanpa closing.',
    icon: Target,
    branchNote: '4 Tahap Pipeline: Lead (Inbound awal) → Peluang (Kebutuhan terverifikasi) → Penawaran (SPH/Proposal terkirim) → Negosiasi (Finalisasi tarif & armada)',
    primaryRoles: ['MARKETING', 'SUPERVISOR', 'MASTER_ADMIN'],
    businessRules: [
      'Respon pertama atau perpindahan dari tahap Lead otomatis menutup target SLA respon awal.',
      'Setiap interaksi (WhatsApp, Telepon, Email, Pertemuan, SPH, Kunjungan) wajib dicatat sebagai log Follow-Up beserta Next Action dan tenggat waktu.',
      'Lead yang hanya berhenti pada tahap tanya harga tetap disimpan permanen sebagai histori atas nama Lead Owner tersebut (tidak dihapus dan tidak ditimpa).',
    ],
    systemFields: ['Tahap Pipeline', 'Log Follow-Up & Kanal', 'First Response Timestamp', 'Next Action & Due Date'],
    targetTab: 'leads',
    targetTabLabel: 'Pantau Pipeline',
    roleTasks: [
      {
        roleId: 'MARKETING',
        involvement: 'Utama',
        duties: [
          'Melakukan kontak pertama sebelum melewati batas SLA 2 jam.',
          'Mencatat seluruh log komunikasi, pengiriman SPH/penawaran, serta menjadwalkan tindak lanjut berikutnya.',
          'Memperbarui tahap pipeline (Peluang → Penawaran → Negosiasi) sesuai perkembangan nyata pelanggan.',
        ],
        restriction: 'Hanya dapat melihat dan memperbarui lead yang memang ditugaskan kepadanya.',
      },
      {
        roleId: 'SUPERVISOR',
        involvement: 'Pengawasan',
        duties: [
          'Memantau daftar follow-up jatuh tempo hari ini dan yang sudah terlambat (Overdue) per anggota tim.',
          'Melakukan eskalasi atau pembinaan jika peluang bernilai besar mandek terlalu lama di satu tahap.',
        ],
        restriction: 'Bersifat pemantauan dan pembinaan — tidak mengubah tahap pipeline atau mencatat follow-up secara langsung.',
      },
      {
        roleId: 'ADMIN_LEADS',
        involvement: 'Pendukung',
        duties: [
          'Memantau progres keseluruhan secara baca-saja tanpa mengubah tahap pipeline maupun follow-up Marketing.',
        ],
      },
      {
        roleId: 'MANAGEMENT',
        involvement: 'Pengawasan',
        duties: [
          'Melihat distribusi tahap pipeline di dashboard untuk proyeksi omzet jangka pendek.',
        ],
      },
      {
        roleId: 'MASTER_ADMIN',
        involvement: 'Pendukung',
        duties: [
          'Memiliki akses penuh lintas seluruh lead apabila diperlukan pembaruan pipeline atau tindak lanjut operasional.',
        ],
      },
    ],
  },
  {
    id: 'closing_attribution',
    stepNumber: '04',
    title: 'Closing Transaksi & Atribusi Kepemilikan',
    shortTitle: 'Booking & Closing',
    phaseLabel: 'Konversi Transaksi',
    leadRoleSummary: 'Marketing · Supervisor · Master Admin',
    trigger: 'Pelanggan menyepakati penawaran, melakukan pemesanan armada/logistik, dan transaksi dicatat sebagai Booking.',
    outcome: 'Terbit Nomor Booking unik (Transaction ID) dengan penetapan 1 Closing Owner utama dan status atribusi yang dapat diaudit.',
    icon: ReceiptText,
    branchNote: 'Cabang Hasil: Tidak Closing (Lead Owner tercatat, Closing Owner kosong, Revenue Rp 0) vs Closing Berhasil (Terbit Transaction ID & Closing Owner)',
    primaryRoles: ['MARKETING', 'SUPERVISOR', 'MASTER_ADMIN'],
    businessRules: [
      'Closing diberikan kepada Marketing yang benar-benar menangani peluang transaksi hingga terjadi booking — bukan otomatis kepada penanya awal.',
      'Nama Pendaftar (Registered Name) pada dokumen booking boleh sama dengan lead lain tanpa memindahkan hak closing ke pemilik lead lama.',
      'Satu transaksi hanya memiliki 1 Closing Owner utama (default: Sesuai Lead Owner). Revenue tidak pernah dibagi otomatis atau dihitung ganda pada lead berelasi.',
      'Jika ada kontribusi lintas marketing, harus melalui Pengajuan Atribusi Khusus yang disetujui Supervisor atau Master Admin.',
    ],
    systemFields: ['Transaction ID (No. Booking)', 'Registered Name', 'Closing Owner Utama', 'Status Atribusi & Catatan'],
    targetTab: 'bookings',
    targetTabLabel: 'Buka Booking & Transaksi',
    roleTasks: [
      {
        roleId: 'MARKETING',
        involvement: 'Utama',
        duties: [
          'Membuat data Booking dari lead yang berhasil ditutup, mengisi Registered Name, tanggal layanan, nilai transaksi, nomor invoice, dan surat jalan.',
          'Mengajukan Permintaan Atribusi Khusus (disertai alasan & nama ko-kontributor) khusus untuk lead penugasan perusahaan jika ada keterlibatan marketing lain.',
        ],
        restriction: 'Dilarang mengubah Closing Owner secara sepihak setelah transaksi tercatat. Closing dari Prospek Mandiri tetap bersifat pribadi di menu Performa Pribadi dan tidak diajukan ke atribusi lintas tim.',
      },
      {
        roleId: 'SUPERVISOR',
        involvement: 'Utama',
        duties: [
          'Menyetujui atau menolak pengajuan Atribusi Khusus dari tim Marketing.',
          'Melakukan koreksi Closing Owner secara resmi (status Dikoreksi Supervisor / Master Admin) disertai catatan alasan wajib.',
        ],
        restriction: 'Tidak membuat transaksi booking baru; wewenangnya berfokus pada validasi dan koreksi atribusi.',
      },
      {
        roleId: 'MASTER_ADMIN',
        involvement: 'Utama',
        duties: [
          'Memiliki hak penuh membuat booking serta melakukan koreksi atribusi maupun persetujuan kasus khusus jika terjadi sengketa lintas tim.',
        ],
      },
      {
        roleId: 'ADMIN_LEADS',
        involvement: 'Pendukung',
        duties: [
          'Dapat melihat daftar Booking & Transaksi secara baca-saja untuk mencocokkan riwayat pelanggan.',
        ],
        restriction: 'Tidak dapat membuat booking, mengubah nominal, ataupun mengoreksi atribusi.',
      },
      {
        roleId: 'MANAGEMENT',
        involvement: 'Pengawasan',
        duties: [
          'Memantau antrean pengajuan atribusi yang masih menunggu persetujuan agar laporan KPI bulanan tetap bersih.',
        ],
      },
    ],
  },
  {
    id: 'payment_void',
    stepNumber: '05',
    title: 'Pencatatan Pembayaran, Dokumen & Pembatalan',
    shortTitle: 'Pembayaran & Void',
    phaseLabel: 'Realisasi & Finansial',
    leadRoleSummary: 'Marketing · Supervisor · Master Admin',
    trigger: 'Pelanggan membayar uang muka/pelunasan, atau transaksi dibatalkan sebelum layanan berjalan.',
    outcome: 'Status tagihan terperbarui (Belum Dibayar → Dibayar Sebagian → Lunas) dan klasifikasi Pelanggan Baru vs Berulang terkunci.',
    icon: Wallet,
    branchNote: 'Transaksi dibatalkan (Void) oleh Supervisor / Master Admin mengubah status menjadi Dibatalkan dengan alasan wajib dan otomatis dikeluarkan dari total revenue.',
    primaryRoles: ['MARKETING', 'SUPERVISOR', 'MASTER_ADMIN'],
    businessRules: [
      'Setiap termin pembayaran (Transfer Bank, Giro, Tunai) dicatat terpisah dengan tanggal, nominal, dan nomor referensi.',
      'Sistem secara otomatis menghitung total terbayar, sisa tagihan, dan memutakhirkan status invoice.',
      'Marketing hanya dapat mengubah nominal booking saat status masih Terkonfirmasi (Confirmed); membuka kembali status Selesai atau Void wajib lewat Supervisor / Master Admin.',
      'Klasifikasi Pelanggan Baru vs Pelanggan Berulang dihitung dinamis berdasarkan jumlah booking sah sebelumnya milik pelanggan tersebut.',
    ],
    systemFields: ['Riwayat Pembayaran', 'Status Invoice', 'No. Invoice & Surat Jalan', 'Klasifikasi Baru / Berulang'],
    targetTab: 'bookings',
    targetTabLabel: 'Cek Transaksi',
    roleTasks: [
      {
        roleId: 'MARKETING',
        involvement: 'Utama',
        duties: [
          'Menginput pembayaran masuk dari pelanggan pada booking miliknya, melengkapi nomor invoice serta surat jalan, dan menandai booking Selesai saat layanan tuntas.',
        ],
        restriction: 'Tidak dapat membatalkan (Void) booking maupun membuka kembali booking yang sudah berstatus Selesai.',
      },
      {
        roleId: 'SUPERVISOR',
        involvement: 'Pengawasan',
        duties: [
          'Meninjau permohonan pembatalan dan mengeksekusi Void Booking disertai alasan pembatalan wajib.',
          'Membuka kembali status booking Selesai ke Terkonfirmasi bila ada koreksi resmi yang sah.',
        ],
        restriction: 'Tidak menginput termin pembayaran atau memperbarui dokumen invoice secara langsung.',
      },
      {
        roleId: 'MASTER_ADMIN',
        involvement: 'Utama',
        duties: [
          'Berwenang mencatat pembayaran, memperbarui data transaksi, membuka kembali booking selesai, maupun membatalkan booking lintas seluruh unit layanan.',
        ],
      },
    ],
  },
  {
    id: 'reporting_audit',
    stepNumber: '06',
    title: 'Pelaporan KPI, Audit Trail & Tata Kelola Sistem',
    shortTitle: 'KPI & Jejak Audit',
    phaseLabel: 'Final & Audit',
    leadRoleSummary: 'Manajemen · Supervisor · Master Admin',
    trigger: 'Seluruh aktivitas lead, booking, atribusi, pembayaran, tiket CS, dan administrasi user terekam secara otomatis.',
    outcome: 'Laporan Performa Marketing akurat tanpa hitungan ganda dari jalur Sales, disertai jejak audit & histori pelanggan menyeluruh lintas jalur Sales maupun Non-Sales.',
    icon: TrendingUp,
    branchNote: 'Rumus KPI Sales: Conversion Rate = (Total Closing / Total Leads) × 100% · Revenue = Total Transaksi Sah Unik per Closing Owner (Tiket Non-Sales tidak dihitung sebagai omzet)',
    primaryRoles: ['MANAGEMENT', 'SUPERVISOR', 'MASTER_ADMIN', 'ADMIN_LEADS'],
    businessRules: [
      'Perhitungan revenue selalu mengambil nilai unik berdasarkan Transaction ID dan dikreditkan ke Closing Owner — bukan Lead Owner awal.',
      'Laporan Performa Marketing dapat dipantau terpisah per jenis layanan Hiba khusus oleh Manajemen, Supervisor, dan Master Admin (khusus lead penugasan perusahaan).',
      'Lead Prospek Mandiri (Self Sourced) beserta seluruh closing turunannya dipisahkan sepenuhnya dari data publik dan hanya muncul di menu Performa Pribadi milik masing-masing Marketing.',
      'Aktivitas Jalur Non-Sales (Tiket CS) masuk ke Log Perubahan dan memperkaya histori profil Pelanggan tunggal tanpa menambah angka Leads atau Revenue Marketing.',
      'Setiap perubahan sensitif (pengalihan lead, koreksi atribusi, perubahan status, reset password, perubahan peran) wajib tercatat di Log Perubahan lengkap dengan nilai lama, nilai baru, aktor, dan alasan.',
    ],
    systemFields: ['Performa Marketing per Layanan', 'Conversion Rate & Revenue', 'Log Perubahan (Audit Trail)', 'Histori Pelanggan Lintas Jalur'],
    targetTab: 'audit',
    targetTabLabel: 'Buka Log Perubahan',
    roleTasks: [
      {
        roleId: 'MANAGEMENT',
        involvement: 'Utama',
        duties: [
          'Mengevaluasi Dashboard KPI & laporan Performa Marketing (Total Leads, Total Closing, Conversion Rate, Revenue, Average Deal Value per Marketing & per layanan, serta Pelanggan Baru vs Berulang).',
          'Meninjau tren sumber lead paling efektif dan riwayat Log Perubahan global.',
        ],
        restriction: 'Akses bersifat pemantauan strategis (read-only) untuk menjaga independensi data operasional.',
      },
      {
        roleId: 'SUPERVISOR',
        involvement: 'Utama',
        duties: [
          'Memantau performa tim di Dashboard & Performa Marketing, tindak lanjut terlambat, serta meninjau Log Perubahan global untuk memastikan tidak ada sengketa atribusi.',
        ],
      },
      {
        roleId: 'MASTER_ADMIN',
        involvement: 'Utama',
        duties: [
          'Menyetujui atau menolak pendaftaran akun baru (Email & Google), menetapkan peran & divisi, mereset kata sandi, mengelola Master Data, memantau Performa Marketing perusahaan, dan mengaudit log sistem publik.',
        ],
        restriction: 'Lead dan closing Prospek Mandiri milik Marketing terpisah sebagai data pribadi tiap Marketing sehingga tidak tampil di laporan maupun audit publik.',
      },
      {
        roleId: 'ADMIN_LEADS',
        involvement: 'Pendukung',
        duties: [
          'Memantau metrik penerimaan/distribusi di Dashboard Admin Leads dan meninjau Log Perubahan global terkait intake serta relasi lead.',
        ],
        restriction: 'Tidak mengakses laporan Performa Marketing maupun pengelolaan akun pengguna.',
      },
    ],
  },
  {
    id: 'cs_post_sale',
    stepNumber: 'Non-Sales',
    isNonSales: true,
    title: 'Alur Layanan Non-Sales & Purna Jual (Customer Service)',
    shortTitle: 'Tiket Customer Service',
    phaseLabel: 'Jalur Non-Sales (Terpisah dari Sales)',
    leadRoleSummary: 'Customer Service · Supervisor · Master Admin',
    trigger: 'Pelanggan dari Tahap 01 menghubungi terkait AKAP, Hiba Bandara, pertanyaan jadwal/informasi non-sewa, pengaduan layanan, atau laporan barang tertinggal/hilang.',
    outcome: 'Tiket CS diproses berurutan (Baru → Ditugaskan → Diproses → Terselesaikan → Ditutup), memperkaya histori pelanggan tunggal & Log Perubahan tanpa masuk hitungan omzet Sales.',
    icon: Headphones,
    branchNote: 'Alur Non-Sales: Masuk Non-Sales → Buat Tiket (Baru) → Tugaskan Spesialis (AKAP / Bandara / Komplain & Kehilangan) → Diproses → Terselesaikan (Solusi) → Ditutup',
    primaryRoles: ['CUSTOMER_SERVICE', 'SUPERVISOR', 'MASTER_ADMIN'],
    businessRules: [
      'Jalur Non-Sales bercabang langsung dari Tahap 01 dan sepenuhnya terpisah dari tahapan Sales (tidak melewati pipeline SPH/Negosiasi, tidak memiliki Closing Owner, dan tidak menambah Revenue Marketing).',
      'Tiket CS ditangani per spesialisasi layanan: 1 CS untuk AKAP, 1 CS untuk Hiba Bandara, dan 1 CS untuk Komplain & Kehilangan.',
      'Semua tiket CS tetap tertaut ke profil Pelanggan tunggal yang sama dengan riwayat komersial, sehingga kualitas layanan purna jual terlihat utuh.',
      'Tiket yang diselesaikan wajib mencantumkan catatan solusi resmi sebelum status diubah menjadi Ditutup, dan seluruh riwayatnya terekam di Log Perubahan (Tahap 06).',
    ],
    systemFields: ['Nomor Tiket CS', 'Layanan (AKAP / Bandara / Komplain / Kehilangan)', 'Status Tiket (Baru → Ditutup)', 'Catatan Solusi'],
    targetTab: 'cs',
    targetTabLabel: 'Buka Customer Service',
    roleTasks: [
      {
        roleId: 'CUSTOMER_SERVICE',
        involvement: 'Utama',
        duties: [
          'Menerima permintaan non-sales langsung pada gerbang masuk dan membuat Tiket CS (status Baru) yang tertaut ke profil Pelanggan.',
          'Memperbarui progres penanganan dari Ditugaskan → Diproses → Terselesaikan → Ditutup dengan dokumentasi solusi.',
        ],
        restriction: 'Fokus pada layanan non-sales dan tiket CS; tidak mengakses pipeline penawaran atau transaksi komersial Marketing.',
      },
      {
        roleId: 'SUPERVISOR',
        involvement: 'Pengawasan',
        duties: [
          'Memantau volume tiket baru, tiket berprioritas mendesak, dan kepatuhan penyelesaian layanan dalam mode baca-saja.',
        ],
      },
      {
        roleId: 'MASTER_ADMIN',
        involvement: 'Utama',
        duties: [
          'Memiliki akses penuh pembuatan, penugasan, dan pengelolaan tiket lintas divisi CS jika diperlukan eskalasi.',
        ],
      },
    ],
  },
];

const LEAD_PIPELINE_STAGES = [
  'Lead (Inbound)',
  'Peluang',
  'Penawaran (SPH)',
  'Negosiasi',
  'Booking (Closing)',
];

const CS_TICKET_STAGES = [
  'Baru',
  'Ditugaskan',
  'Diproses',
  'Terselesaikan',
  'Ditutup',
];

const ROLE_SUMMARY_MATRIX: Array<{
  roleId: RoleId;
  focus: string;
  keyModules: string;
  coreTasks: string[];
  guardrails: string[];
}> = [
  {
    roleId: 'ADMIN_LEADS',
    focus: 'Operator Penerimaan & Distribusi Lead Komersial',
    keyModules: 'Dashboard, Manajemen Lead, Pelanggan, Booking (Baca), Master Data (Baca), Log Perubahan (Global)',
    coreTasks: [
      'Menerima & mencatat semua sumber lead komersial masuk (Digital, Offline, Referral, Partner) termasuk kategori khusus Lain-lain',
      'Memverifikasi identitas pelanggan & menautkan relasi antar-lead terkait',
      'Mendistribusikan lead ke Marketing spesialis layanan yang tepat',
    ],
    guardrails: [
      'Tidak membuat booking/closing, tidak mencatat pembayaran, & tidak membatalkan transaksi',
      'Tidak mengubah tahap pipeline negosiasi maupun log follow-up milik Marketing',
      'Tidak mengakses modul Customer Service, Performa Marketing, Manajemen Pengguna, atau mengubah Master Data',
    ],
  },
  {
    roleId: 'MARKETING',
    focus: 'Konversi Penjualan & Laporan Performa Pribadi',
    keyModules: 'Dashboard, Performa Pribadi, Lead Saya, Pelanggan Saya, Booking Saya, Master Data (Cakupan Sales), Log Perubahan (Terkait)',
    coreTasks: [
      'Membuat lead Prospek Mandiri (Self Sourced) pribadi & memantau hasil closing pribadinya di halaman Performa Pribadi',
      'Mencatat follow-up, merespon sebelum batas SLA, & menggerakkan tahap pipeline hingga negosiasi',
      'Membuat Booking atas closing nyata, mencatat termin pembayaran, invoice/surat jalan, & menandai Selesai',
    ],
    guardrails: [
      'Lead & closing Prospek Mandiri bersifat pribadi (hanya terlihat oleh pembuatnya dan tidak masuk laporan perusahaan); untuk lead penugasan perusahaan tetap tidak bisa memilih sumber Digital Marketing atau Lain-lain',
      'Tidak dapat mengubah Closing Owner sendiri pada lead penugasan (wajib diajukan ke Supervisor / Master Admin) maupun melakukan Void atau membuka kembali booking Selesai non-mandiri',
    ],
  },
  {
    roleId: 'SUPERVISOR',
    focus: 'Pengawasan SLA, Penugasan Tim, Atribusi & Void',
    keyModules: 'Dashboard, Performa Marketing, Lead, Pelanggan, Booking, CS (Pantau), Master Data (Baca), Log Perubahan',
    coreTasks: [
      'Memantau SLA respon awal, beban kerja tim & follow-up yang terlambat',
      'Mengalihkan penugasan lead (Reassign) & mengelola relasi lead dengan alasan audit wajib',
      'Menyetujui atribusi khusus, mengoreksi Closing Owner, membuka kembali booking Selesai & memvalidasi Void Booking',
    ],
    guardrails: [
      'Tidak membuat lead/follow-up baru, tidak membuat booking/pembayaran baru, & hanya memantau CS dalam mode baca-saja',
      'Tidak mengelola pendaftaran akun pengguna, tidak mengubah Origin Type lead, & tidak mengubah Master Data sistem',
    ],
  },
  {
    roleId: 'CUSTOMER_SERVICE',
    focus: 'Layanan Non-Sales & Purna Jual',
    keyModules: 'Dashboard, Customer Service, Pelanggan (Cakupan CS), Master Data (Cakupan CS), Log Perubahan (Terkait)',
    coreTasks: [
      'Membuat & menangani tiket AKAP, Hiba Bandara, serta Komplain & Kehilangan',
      'Menghubungkan laporan aduan ke profil Pelanggan tunggal yang ada',
      'Menyelesaikan tiket secara bertahap (Baru → Ditutup) dengan dokumentasi solusi',
    ],
    guardrails: [
      'Tidak mengakses modul Lead komersial, pipeline penawaran, Performa Marketing, maupun nominal transaksi Booking Marketing',
    ],
  },
  {
    roleId: 'MANAGEMENT',
    focus: 'Pemantauan KPI & Kinerja Komersial',
    keyModules: 'Dashboard KPI, Performa Marketing, Lead / Pelanggan / Booking (Pantau), Master Data (Baca), Log Perubahan',
    coreTasks: [
      'Memonitor Conversion Rate, Total Closing, Revenue & Average Deal Value per Marketing maupun per layanan Hiba',
      'Mengevaluasi efektivitas sumber lead & rasio Pelanggan Baru vs Berulang',
      'Memeriksa riwayat aktivitas dan kepatuhan atribusi transaksi di Log Perubahan',
    ],
    guardrails: [
      'Akses pemantauan strategis penuh (read-only) tanpa melakukan perubahan data operasional harian maupun membuka modul CS/Pengguna',
    ],
  },
  {
    roleId: 'MASTER_ADMIN',
    focus: 'Super Admin Sistem: Kendali Penuh Data Perusahaan, Master Data & Audit',
    keyModules: 'Seluruh Modul Perusahaan (Lead, Pelanggan, Booking, CS, Performa Marketing, Pengguna, Master Data, Log Perubahan)',
    coreTasks: [
      'Menyetujui/menolak akun pendaftar baru (Email & Google), menetapkan peran, divisi layanan & reset kata sandi',
      'Mengelola Master Layanan, Sumber Lead, dan Tahapan Pipeline',
      'Berwenang penuh melakukan override Origin Type, koreksi atribusi, Void booking perusahaan, pengelolaan CS & audit log sistem publik',
    ],
    guardrails: [
      'Data Prospek Mandiri & closing pribadi Marketing terisolasi secara sistem dan tidak dapat dilihat atau dimasukkan ke laporan perusahaan. Seluruh tindakan override tetap terekam di Log Perubahan (tidak dapat menonaktifkan/menurunkan akun sendiri atau Master Admin terakhir)',
    ],
  },
];

export const WorkflowFlowchartView: React.FC<WorkflowFlowchartViewProps> = ({
  profile,
  onNavigateToTab,
}) => {
  const [selectedRole, setSelectedRole] = useState<RoleFilter>('ALL');
  const [activeStepId, setActiveStepId] = useState<string>('intake');

  const stepMap = useMemo(() => {
    const map = new Map<string, FlowchartStep>();
    for (const step of FLOWCHART_STEPS) {
      map.set(step.id, step);
    }
    return map;
  }, []);

  const activeStepIndex = useMemo(
    () => Math.max(0, FLOWCHART_STEPS.findIndex((s) => s.id === activeStepId)),
    [activeStepId]
  );

  const activeStep = FLOWCHART_STEPS[activeStepIndex] || FLOWCHART_STEPS[0];

  const selectedRoleOption = useMemo(
    () => ROLE_OPTIONS.find((r) => r.id === selectedRole) || ROLE_OPTIONS[0],
    [selectedRole]
  );

  const canNavigateToTab = (tab?: NavTab): boolean => {
    if (!tab || !onNavigateToTab) return false;
    const perms = profile.permissions || [];
    if (tab === 'leads') return perms.includes('lead:view_all') || perms.includes('lead:view_assigned');
    if (tab === 'bookings') return perms.includes('booking:view_all') || perms.includes('booking:view_own');
    if (tab === 'cs') return perms.includes('cs:manage') || perms.includes('cs:ticket_create') || perms.includes('cs:view');
    if (tab === 'customers') return perms.includes('customer:view_all') || perms.includes('customer:view_assigned_scope') || perms.includes('customer:view_cs_scope');
    if (tab === 'audit' || tab === 'dashboard') return true;
    return false;
  };

  const getRoleMatchInStep = (step: FlowchartStep, role: RoleFilter): RoleTaskDetail | undefined => {
    if (role === 'ALL') return undefined;
    return step.roleTasks.find((t) => t.roleId === role);
  };

  const isFirstStep = activeStepIndex <= 0;
  const isLastStep = activeStepIndex >= FLOWCHART_STEPS.length - 1;

  const handleSelectPrevStep = () => {
    if (isFirstStep) return;
    setActiveStepId(FLOWCHART_STEPS[activeStepIndex - 1].id);
  };

  const handleSelectNextStep = () => {
    if (isLastStep) return;
    setActiveStepId(FLOWCHART_STEPS[activeStepIndex + 1].id);
  };

  const getStepBadgeText = (step: FlowchartStep) =>
    step.isNonSales ? 'Jalur Non-Sales' : `Tahap ${step.stepNumber}`;

  const renderDiagramNode = (step: FlowchartStep, laneTag?: string) => {
    const Icon = step.icon;
    const isSelected = activeStepId === step.id;
    const roleMatch = getRoleMatchInStep(step, selectedRole);
    const isDimmed = selectedRole !== 'ALL' && !roleMatch;
    const isNonSales = Boolean(step.isNonSales);

    return (
      <button
        type="button"
        onClick={() => setActiveStepId(step.id)}
        aria-current={isSelected ? 'step' : undefined}
        className={`w-full h-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 focus-visible:outline-2 ${
          isNonSales ? 'focus-visible:outline-teal-600' : 'focus-visible:outline-blue-600'
        } ${
          isSelected
            ? isNonSales
              ? 'bg-teal-50/90 dark:bg-teal-950/45 border-teal-600 dark:border-teal-400 ring-2 ring-teal-500/25 shadow-xs'
              : 'bg-blue-50/90 dark:bg-blue-950/45 border-blue-600 dark:border-blue-500 ring-2 ring-blue-500/25 shadow-xs'
            : isDimmed
            ? 'bg-slate-50/60 dark:bg-slate-950/40 border-slate-200/70 dark:border-slate-800/60 opacity-45 hover:opacity-85'
            : isNonSales
            ? 'bg-teal-50/35 dark:bg-teal-950/20 border-teal-200 dark:border-teal-900/70 hover:border-teal-400 dark:hover:border-teal-700 hover:bg-teal-50/60 dark:hover:bg-teal-950/35'
            : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-slate-600 hover:bg-white dark:hover:bg-slate-900'
        }`}
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-xs font-bold tabular-nums tracking-tight ${
                isSelected
                  ? isNonSales
                    ? 'text-teal-700 dark:text-teal-300'
                    : 'text-blue-700 dark:text-blue-300'
                  : isNonSales
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {getStepBadgeText(step)}
            </span>
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
                isSelected
                  ? isNonSales
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-blue-600 text-white border-blue-600'
                  : isNonSales
                  ? 'bg-white dark:bg-slate-900 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {laneTag || step.phaseLabel}
            </div>
            <div className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white leading-snug">
              {step.shortTitle}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1">
          <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
            {step.leadRoleSummary}
          </div>
          {roleMatch && (
            <div
              className={`text-[11px] font-semibold ${
                isNonSales ? 'text-teal-700 dark:text-teal-300' : 'text-blue-700 dark:text-blue-300'
              }`}
            >
              Peran {roleMatch.involvement}
            </div>
          )}
        </div>
      </button>
    );
  };

  const renderNonSalesDiagramLane = (step: FlowchartStep) => {
    const Icon = step.icon;
    const isSelected = activeStepId === step.id;
    const roleMatch = getRoleMatchInStep(step, selectedRole);
    const isDimmed = selectedRole !== 'ALL' && !roleMatch;

    return (
      <button
        type="button"
        onClick={() => setActiveStepId(step.id)}
        aria-current={isSelected ? 'step' : undefined}
        className={`w-full h-full text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-3 focus-visible:outline-2 focus-visible:outline-teal-600 ${
          isSelected
            ? 'bg-teal-50/90 dark:bg-teal-950/45 border-teal-600 dark:border-teal-400 ring-2 ring-teal-500/25 shadow-xs'
            : isDimmed
            ? 'bg-slate-50/60 dark:bg-slate-950/40 border-slate-200/70 dark:border-slate-800/60 opacity-45 hover:opacity-85'
            : 'bg-teal-50/35 dark:bg-teal-950/20 border-teal-200 dark:border-teal-900/70 hover:border-teal-400 dark:hover:border-teal-700 hover:bg-teal-50/60 dark:hover:bg-teal-950/35'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold tracking-tight text-teal-700 dark:text-teal-300">
              Jalur Non-Sales · Customer Service
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400" aria-hidden="true">·</span>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Terpisah dari Tahap Sales (AKAP · Hiba Bandara · Komplain &amp; Kehilangan)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">{step.leadRoleSummary}</span>
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
                isSelected
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-white dark:bg-slate-900 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </div>
          </div>
        </div>

        {/* Visual Step-by-Step Non-Sales Diagram Flow */}
        <div className="grid grid-cols-[1fr_20px_1fr_20px_1fr_20px_1fr] items-center gap-1.5 pt-1">
          <div className="space-y-0.5">
            <div className="text-[11px] font-bold text-slate-900 dark:text-white tabular-nums">1. Terima Non-Sales</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              AKAP, Bandara, Komplain, atau Kehilangan
            </div>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-teal-500 dark:text-teal-400 mx-auto shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="text-[11px] font-bold text-slate-900 dark:text-white tabular-nums">2. Buat Tiket (Baru)</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              Catat &amp; tautkan ke profil Pelanggan
            </div>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-teal-500 dark:text-teal-400 mx-auto shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="text-[11px] font-bold text-slate-900 dark:text-white tabular-nums">3. Proses Spesialis</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              Ditugaskan → Diproses tim CS divisi
            </div>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-teal-500 dark:text-teal-400 mx-auto shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="text-[11px] font-bold text-slate-900 dark:text-white tabular-nums">4. Solusi &amp; Ditutup</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              Terselesaikan wajib solusi → Ditutup
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-teal-200/70 dark:border-teal-900/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-600 dark:text-slate-400">
            Tidak dihitung sebagai Leads, Closing Owner, atau Revenue Sales · Hanya memperkaya Histori Pelanggan &amp; Log Perubahan
          </span>
          {roleMatch && (
            <span className="font-semibold text-teal-700 dark:text-teal-300 shrink-0">
              Peran {roleMatch.involvement}
            </span>
          )}
        </div>
      </button>
    );
  };

  const intakeStep = stepMap.get('intake')!;
  const relationStep = stepMap.get('relation_assign')!;
  const pipelineStep = stepMap.get('pipeline_followup')!;
  const closingStep = stepMap.get('closing_attribution')!;
  const paymentStep = stepMap.get('payment_void')!;
  const csStep = stepMap.get('cs_post_sale')!;
  const auditStep = stepMap.get('reporting_audit')!;
  const salesSteps = useMemo(() => FLOWCHART_STEPS.filter((s) => !s.isNonSales), []);

  return (
    <div className="space-y-6">
      {/* Page Header & Context */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1.5 min-w-0 flex-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Panduan Operasional HIBA LOS</span>
            <span aria-hidden="true">·</span>
            <span>
              Peran Anda:{' '}
              <strong className="text-slate-800 dark:text-slate-200 font-semibold">
                {formatRoleLabel(profile.roleId)}
              </strong>
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight text-balance">
            Alur Kerja &amp; Tanggung Jawab Peran
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Peta visual perjalanan permintaan pelanggan dari gerbang masuk, pemisahan tegas antara Jalur Sales (Tahap 01–06)
            dan Jalur Non-Sales Customer Service, hingga pelaporan KPI dan audit sistem.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
          <span>6 Tahap Sales</span>
          <span aria-hidden="true">·</span>
          <span>1 Jalur Non-Sales (CS)</span>
          <span aria-hidden="true">·</span>
          <span>6 Peran Terhubung</span>
        </div>
      </section>

      {/* Interactive Role Filter Toolbar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Sorot Tahapan Berdasarkan Peran
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pilih peran untuk menyaring sorotan pada diagram alur dan melihat batas wewenangnya di tiap tahap.
            </p>
          </div>
          {selectedRole !== profile.roleId && (
            <button
              type="button"
              onClick={() => setSelectedRole(profile.roleId)}
              className="self-start sm:self-auto px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              Fokus ke Peran Saya ({formatRoleLabel(profile.roleId)})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
          {ROLE_OPTIONS.map((opt) => {
            const isSelected = selectedRole === opt.id;
            const isMyRole = opt.id === profile.roleId;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedRole(opt.id)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}{isMyRole ? ' (Anda)' : ''}
              </button>
            );
          })}
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-300 pt-0.5">
          <span className="font-semibold text-slate-900 dark:text-white">{selectedRoleOption.label}:</span>{' '}
          {selectedRoleOption.shortDesc}
        </div>
      </section>

      {/* FULL-WIDTH VISUAL FLOWCHART CANVAS */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Diagram Alur Proses HIBA LOS (Jalur Sales Tahap 01–06 &amp; Jalur Non-Sales)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ikuti alur dari kiri ke kanan. Klik kotak jalur Sales atau jalur Non-Sales mana saja untuk membuka aturan bisnis dan rincian tugas perannya.
            </p>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap shrink-0">
            Fokus Aktif:{' '}
            <strong className={activeStep.isNonSales ? 'text-teal-600 dark:text-teal-400' : 'text-blue-600 dark:text-blue-400'}>
              {getStepBadgeText(activeStep)} — {activeStep.shortTitle}
            </strong>
          </div>
        </div>

        {/* DESKTOP / TABLET HORIZONTAL BRANCHING FLOWCHART */}
        <div className="hidden lg:block overflow-x-auto pb-1">
          <div className="min-w-[940px] space-y-4">
            {/* Lane Legend Header */}
            <div className="grid grid-cols-12 gap-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <div className="col-span-2">1. Gerbang Masuk</div>
              <div className="col-span-8 flex items-center justify-between">
                <span>2. Pemrosesan Utama — Jalur Sales (Tahap 02–05) &amp; Jalur Non-Sales (Customer Service)</span>
                <span className="text-slate-400 dark:text-slate-500">Klik kotak tahap untuk detail</span>
              </div>
              <div className="col-span-2">3. Evaluasi &amp; Audit (Tahap 06)</div>
            </div>

            {/* Swimlane Diagram Grid: 6 Columns Connected Left-to-Right */}
            <div className="grid grid-cols-[minmax(136px,1fr)_36px_minmax(136px,1fr)_36px_minmax(136px,1fr)_36px_minmax(136px,1fr)_36px_minmax(136px,1fr)_36px_minmax(146px,1fr)] items-stretch gap-y-2.5">
              {/* ROW 1: Main Commercial Sales Track (01 -> 02 -> 03 -> 04 -> 05 -> 06) */}
              <div>{renderDiagramNode(intakeStep, 'Gerbang Masuk')}</div>

              <div className="flex flex-col items-center justify-center text-blue-500 dark:text-blue-400" aria-hidden="true">
                <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 mb-0.5">Sales</span>
                <ArrowRight className="w-4 h-4" />
              </div>

              <div>{renderDiagramNode(relationStep, 'Jalur Komersial')}</div>

              <div className="flex items-center justify-center text-slate-400 dark:text-slate-500" aria-hidden="true">
                <ArrowRight className="w-4 h-4" />
              </div>

              <div>{renderDiagramNode(pipelineStep, 'Negosiasi')}</div>

              <div className="flex flex-col items-center justify-center text-emerald-600 dark:text-emerald-400" aria-hidden="true">
                <span className="text-[10px] font-semibold mb-0.5">Deal</span>
                <ArrowRight className="w-4 h-4" />
              </div>

              <div>{renderDiagramNode(closingStep, 'Konversi')}</div>

              <div className="flex items-center justify-center text-slate-400 dark:text-slate-500" aria-hidden="true">
                <ArrowRight className="w-4 h-4" />
              </div>

              <div>{renderDiagramNode(paymentStep, 'Realisasi')}</div>

              <div className="flex flex-col items-center justify-center text-blue-600 dark:text-blue-400" aria-hidden="true">
                <span className="text-[10px] font-semibold mb-0.5">KPI</span>
                <ArrowRight className="w-4 h-4" />
              </div>

              {/* Stage 06 spans all 3 rows as the unified KPI & Audit collector */}
              <div className="row-span-3">{renderDiagramNode(auditStep, 'Final & Audit')}</div>

              {/* ROW 2: Commercial Exceptions (under Stages 03-05) while Stage 01 branches down to Non-Sales */}
              <div className="flex flex-col items-center justify-center" aria-hidden="true">
                <div className="w-px flex-1 bg-teal-300 dark:bg-teal-800" />
                <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-300 py-0.5">Non-Sales</span>
                <div className="w-px flex-1 bg-teal-300 dark:bg-teal-800" />
              </div>

              <div className="col-span-3" />

              <div className="col-span-5 grid grid-cols-2 gap-2.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-300 dark:border-slate-700 text-[11px] leading-snug">
                <div className="text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">Tidak Closing (dari 03): </span>
                  Tersimpan sbg histori inquiry · Closing Owner kosong · Revenue Rp 0.
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-amber-700 dark:text-amber-300">Batal / Void (dari 05): </span>
                  Wajib alasan Supervisor / Master Admin · Otomatis keluar dari revenue.
                </div>
              </div>

              <div className="flex items-center justify-center text-slate-400 dark:text-slate-500" aria-hidden="true">
                <ArrowRight className="w-4 h-4" />
              </div>

              {/* ROW 3: Non-Sales Customer Service Track (01 -> Jalur Non-Sales -> Log & Histori di Tahap 06) */}
              <div className="flex items-start justify-end pr-0" aria-hidden="true">
                <div className="w-1/2 h-1/2 border-l border-b border-teal-400 dark:border-teal-700 rounded-bl-lg" />
              </div>

              <div className="flex items-center justify-center text-teal-600 dark:text-teal-400" aria-hidden="true">
                <ArrowRight className="w-4 h-4" />
              </div>

              <div className="col-span-7">{renderNonSalesDiagramLane(csStep)}</div>

              <div className="flex flex-col items-center justify-center text-teal-600 dark:text-teal-400" aria-hidden="true">
                <span className="text-[10px] font-semibold mb-0.5">Log</span>
                <ArrowRight className="w-4 h-4" />
              </div>
            </div>
          </div>
        </div>

        {/* MOBILE / SMALL TABLET VERTICAL FLOWCHART */}
        <div className="lg:hidden space-y-4">
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Alur Jalur Sales / Komersial (Tahap 01 – 06)
            </div>
            {salesSteps.map((step, index) => {
              const isLast = index === salesSteps.length - 1;
              const branchHint =
                step.id === 'intake'
                  ? 'Layanan Komersial lanjut ke Tahap 02 · Layanan Non-Sales bercabang ke Jalur Non-Sales (CS) di bawah'
                  : step.id === 'pipeline_followup'
                  ? 'Jika Deal lanjut ke Tahap 04 · Jika tanya harga saja berhenti dengan Revenue Rp 0'
                  : step.id === 'payment_void'
                  ? 'Data transaksi sah & Void tercatat di evaluasi KPI Tahap 06'
                  : undefined;

              return (
                <React.Fragment key={step.id}>
                  {renderDiagramNode(step)}
                  {!isLast && (
                    <div className="flex flex-col items-center py-1 text-center" aria-hidden="true">
                      <ArrowDown className="w-4 h-4 text-slate-400 dark:text-slate-600" />
                      {branchHint && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 px-3 mt-0.5">
                          {branchHint}
                        </span>
                      )}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          <div className="pt-4 border-t border-dashed border-teal-300 dark:border-teal-800 space-y-2.5">
            <div className="space-y-0.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                Cabang Terpisah dari Tahap 01 · Jalur Non-Sales (CS)
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Bukan bagian dari tahapan Sales: Masuk (AKAP / Bandara / Komplain / Kehilangan) → Tiket Baru → Ditugaskan → Diproses → Terselesaikan → Ditutup → Histori Pelanggan &amp; Log Perubahan.
              </p>
            </div>
            {renderDiagramNode(csStep, 'Jalur Non-Sales (Customer Service)')}
          </div>
        </div>

        {/* Penjelasan Perbandingan Alur Sales vs Diagram Alur Non-Sales */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <button
            type="button"
            onClick={() => setActiveStepId('pipeline_followup')}
            className="text-left py-1.5 group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                Penjelasan Jalur Sales / Komersial (Tahap 01 → 06)
              </span>
              <span className="text-[11px] text-blue-600 dark:text-blue-400 whitespace-nowrap">Lihat Tahap 03 →</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              {LEAD_PIPELINE_STAGES.map((stageName, idx) => (
                <React.Fragment key={stageName}>
                  <span
                    className={`font-medium ${
                      idx === LEAD_PIPELINE_STAGES.length - 1
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {stageName}
                  </span>
                  {idx < LEAD_PIPELINE_STAGES.length - 1 && (
                    <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                  )}
                </React.Fragment>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Khusus layanan sewa/logistik (CW, AJK, Hibarent, Logistik, Armada Motor). Seluruh proses dari penugasan hingga booking dan pembayaran dihitung ke KPI Marketing (Leads, Closing Owner, Conversion Rate, dan Revenue).
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveStepId('cs_post_sale')}
            className="text-left py-1.5 lg:pl-5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-teal-800 dark:text-teal-300 group-hover:text-teal-600 dark:group-hover:text-teal-200 transition-colors">
                Penjelasan Diagram Alur Non-Sales (Tiket Customer Service)
              </span>
              <span className="text-[11px] text-teal-700 dark:text-teal-300 whitespace-nowrap">Lihat Rincian Non-Sales →</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              {CS_TICKET_STAGES.map((stageName, idx) => (
                <React.Fragment key={stageName}>
                  <span
                    className={`font-medium ${
                      idx === CS_TICKET_STAGES.length - 1
                        ? 'text-teal-700 dark:text-teal-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {stageName}
                  </span>
                  {idx < CS_TICKET_STAGES.length - 1 && (
                    <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                  )}
                </React.Fragment>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Bercabang langsung dari Tahap 01 untuk AKAP, Hiba Bandara, Komplain, dan Barang Hilang. Jalur ini tidak masuk penawaran harga, tidak memiliki Closing Owner, dan tidak menambah Revenue Sales—namun tetap tercatat ke profil Pelanggan tunggal &amp; Log Perubahan (Tahap 06).
            </p>
          </button>
        </div>
      </section>

      {/* SYNCHRONIZED SELECTED STAGE DETAIL INSPECTOR */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1 min-w-0">
            <div
              className={`flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums ${
                activeStep.isNonSales ? 'text-teal-700 dark:text-teal-300' : 'text-blue-600 dark:text-blue-400'
              }`}
            >
              <span>{activeStep.isNonSales ? 'Rincian Jalur Non-Sales' : `Rincian Tahap ${activeStep.stepNumber}`}</span>
              <span aria-hidden="true">·</span>
              <span>{activeStep.phaseLabel}</span>
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
              {activeStep.title}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isFirstStep}
              onClick={handleSelectPrevStep}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold text-slate-700 dark:text-slate-200 transition whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              disabled={isLastStep}
              onClick={handleSelectNextStep}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold text-slate-700 dark:text-slate-200 transition whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
            >
              <span>Berikutnya</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {canNavigateToTab(activeStep.targetTab) && activeStep.targetTab && (
              <button
                type="button"
                onClick={() => onNavigateToTab?.(activeStep.targetTab!)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer"
              >
                <span>{activeStep.targetTabLabel || 'Buka Modul'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Trigger, Outcome, Business Rules & Fields */}
          <div className="lg:col-span-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">Pemicu Masuk</div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{activeStep.trigger}</p>
              </div>
              <div className="space-y-1 pt-2 sm:pt-0 lg:pt-2 border-t sm:border-t-0 lg:border-t border-slate-200/80 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-white">
                  {activeStep.isNonSales ? 'Keluaran Jalur' : 'Keluaran Tahap'}
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{activeStep.outcome}</p>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                Aturan Bisnis &amp; Pengendalian Sistem
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {activeStep.businessRules.map((rule, rIdx) => (
                  <li key={rIdx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Data Tercatat: </span>
              {activeStep.systemFields.join(' · ')}
            </div>
          </div>

          {/* Right Column: Role Tasks Breakdown */}
          <div className="lg:col-span-7 lg:pl-6 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 space-y-3">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              {activeStep.isNonSales
                ? 'Tugas Masing-Masing Peran pada Jalur Non-Sales'
                : `Tugas Masing-Masing Peran pada Tahap ${activeStep.stepNumber}`}
            </h4>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {activeStep.roleTasks.map((task) => {
                const isHighlighted = selectedRole === 'ALL' || selectedRole === task.roleId;
                return (
                  <div
                    key={task.roleId}
                    className={`py-3 first:pt-1 last:pb-1 space-y-1.5 transition-opacity ${
                      isHighlighted ? 'opacity-100' : 'opacity-40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {formatRoleLabel(task.roleId)}
                        {task.roleId === profile.roleId ? ' (Peran Anda)' : ''}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Peran {task.involvement}
                      </span>
                    </div>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
                      {task.duties.map((duty, dIdx) => (
                        <li key={dIdx}>{duty}</li>
                      ))}
                    </ul>
                    {task.restriction && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1.5 pt-0.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{task.restriction}</span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Pembagian Spesialis Layanan + Studi Kasus Atribusi Closing */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Pembagian Divisi Layanan */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Distribusi Spesialis Layanan</span>
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Pemisahan Tim Berdasarkan Jenis Layanan
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Admin Leads menugaskan lead komersial ke Marketing spesialis layanan; sementara tiket layanan non-sales dicatat dan ditangani langsung oleh tim Customer Service.
            </p>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">Carter Wisata &amp; Antar-Jemput Karyawan</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Jalur Komersial (Pipeline Lead → Booking)</div>
              </div>
              <span className="font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">Marketing Divisi CW &amp; AJK</span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">Hibarent</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Jalur Komersial (Pipeline Lead → Booking)</div>
              </div>
              <span className="font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">Marketing Hibarent</span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">Hiba Logistik</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Jalur Komersial (Pipeline Lead → Booking)</div>
              </div>
              <span className="font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">Marketing Logistik</span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">Hibaindo Armada Motor</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Jalur Komersial (Pipeline Lead → Booking)</div>
              </div>
              <span className="font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">Marketing Terkait</span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">Lain-lain (Kategori Khusus)</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Kebutuhan belum final sebelum diarahkan ke layanan inti</div>
              </div>
              <span className="font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">Admin Leads / Master Admin</span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">AKAP · Hiba Bandara · Komplain &amp; Kehilangan</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Jalur Non-Sales (Tiket Customer Service)</div>
              </div>
              <span className="font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">Tim Customer Service</span>
            </div>
          </div>
        </div>

        {/* Studi Kasus Atribusi Closing & Relasi Lead */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Scale className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Simulasi Aturan Atribusi &amp; Anti-Duplikasi Revenue</span>
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Contoh Kasus: Nama Pendaftar Sama, Pemilik Lead &amp; Closing Tetap Terpisah
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Jika pelanggan menanyakan harga lewat Marketing pertama tanpa tindak lanjut, lalu melakukan transaksi lewat Marketing kedua dengan nama pendaftar yang sama, sistem memperlakukan keduanya sebagai dua record terhubung namun atribusi closing tetap adil.
            </p>
          </div>

          <div className="overflow-x-auto border-y border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3.5 font-semibold">Parameter Sistem</th>
                  <th className="py-2.5 px-3.5 font-semibold">Lead 1 (Inquiry Awal)</th>
                  <th className="py-2.5 pl-3.5 font-semibold">Lead 2 (Sumber Transaksi)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                <tr>
                  <td className="py-2.5 pr-3.5 font-medium text-slate-700 dark:text-slate-300">Lead Owner</td>
                  <td className="py-2.5 px-3.5 text-slate-900 dark:text-white font-semibold">Marketing A (Penanya Harga)</td>
                  <td className="py-2.5 pl-3.5 text-slate-900 dark:text-white font-semibold">Marketing B (Negosiasi s.d. Deal)</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3.5 font-medium text-slate-700 dark:text-slate-300">Aktivitas &amp; Status</td>
                  <td className="py-2.5 px-3.5 text-slate-600 dark:text-slate-400">Tanya harga, tidak lanjut · Tidak Closing</td>
                  <td className="py-2.5 pl-3.5 text-emerald-700 dark:text-emerald-400 font-semibold">Follow-up s.d. Booking · Closing Berhasil</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3.5 font-medium text-slate-700 dark:text-slate-300">Closing Owner</td>
                  <td className="py-2.5 px-3.5 text-slate-500 dark:text-slate-400">Kosong (tidak menerima kredit)</td>
                  <td className="py-2.5 pl-3.5 text-slate-900 dark:text-white font-semibold">Marketing B</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3.5 font-medium text-slate-700 dark:text-slate-300">Revenue Dihitung</td>
                  <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">Rp 0</td>
                  <td className="py-2.5 pl-3.5 font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">Rp 20.000.000 (1x per Transaction ID)</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3.5 font-medium text-slate-700 dark:text-slate-300">Relasi Antar-Lead</td>
                  <td className="py-2.5 px-3.5 text-slate-600 dark:text-slate-400">Terhubung ke Lead 2 (dikonfirmasi Admin Leads / Supervisor)</td>
                  <td className="py-2.5 pl-3.5 text-slate-600 dark:text-slate-400">Terhubung ke Lead 1 (jejak historis utuh)</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Conversion Rate = Total Closing / Total Leads × 100%</span>
            <span aria-hidden="true">·</span>
            <span>Perubahan Closing Owner hanya sah via Supervisor atau Master Admin dan tercatat di Log Perubahan.</span>
          </div>
        </div>
      </section>

      {/* Section 3: Matriks Lengkap 6 Peran & Batasan Hak Akses */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-0.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Matriks Tanggung Jawab &amp; Batasan Hak Akses Semua Peran
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ringkasan peran operasional, cakupan modul, tugas utama, dan pemisahan wewenang agar tidak terjadi tumpang tindih.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Berlaku di seluruh unit HIBA Group</span>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 pr-4 font-semibold">Peran</th>
                <th className="py-3 px-4 font-semibold">Fokus &amp; Modul</th>
                <th className="py-3 px-4 font-semibold">Tugas Utama Sepanjang Alur</th>
                <th className="py-3 pl-4 font-semibold">Batasan Wewenang</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 align-top">
              {ROLE_SUMMARY_MATRIX.map((row) => {
                const isSelected = selectedRole === row.roleId;
                const isMe = profile.roleId === row.roleId;
                return (
                  <tr
                    key={row.roleId}
                    className={
                      isSelected
                        ? 'bg-blue-50/50 dark:bg-blue-950/25'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    }
                  >
                    <td className="py-3.5 pr-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedRole(row.roleId)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                          {formatRoleLabel(row.roleId)}
                        </div>
                        {isMe && (
                          <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 mt-0.5">
                            Peran Anda
                          </div>
                        )}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 max-w-[220px]">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">{row.focus}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.keyModules}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <ul className="space-y-1 text-slate-700 dark:text-slate-300 list-disc pl-4">
                        {row.coreTasks.map((t, idx) => (
                          <li key={idx}>{t}</li>
                        ))}
                      </ul>
                    </td>
                    <td className="py-3.5 pl-4">
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc pl-4">
                        {row.guardrails.map((g, idx) => (
                          <li key={idx}>{g}</li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile & Tablet Stacked Cards */}
        <div className="lg:hidden divide-y divide-slate-200 dark:divide-slate-800">
          {ROLE_SUMMARY_MATRIX.map((row) => {
            const isMe = profile.roleId === row.roleId;
            return (
              <div key={row.roleId} className="py-4 first:pt-1 last:pb-1 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRole(row.roleId)}
                    className="font-bold text-sm text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer text-left"
                  >
                    {formatRoleLabel(row.roleId)}{isMe ? ' (Peran Anda)' : ''}
                  </button>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{row.focus}</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Modul: <span className="text-slate-700 dark:text-slate-300 font-medium">{row.keyModules}</span>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">Tugas Utama:</div>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-4">
                    {row.coreTasks.map((t, idx) => (
                      <li key={idx}>{t}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">Batasan Wewenang:</div>
                  <ul className="space-y-1 text-slate-500 dark:text-slate-400 list-disc pl-4">
                    {row.guardrails.map((g, idx) => (
                      <li key={idx}>{g}</li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom quick action links */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Ingin memeriksa implementasi aktivitas terbaru secara langsung?
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {canNavigateToTab('dashboard') && (
              <button
                type="button"
                onClick={() => onNavigateToTab?.('dashboard')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold transition whitespace-nowrap cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Kembali ke Dashboard</span>
              </button>
            )}
            {canNavigateToTab('audit') && (
              <button
                type="button"
                onClick={() => onNavigateToTab?.('audit')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-semibold transition whitespace-nowrap cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>Lihat Log Perubahan</span>
              </button>
            )}
            {canNavigateToTab('leads') && (
              <button
                type="button"
                onClick={() => onNavigateToTab?.('leads')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition whitespace-nowrap cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Buka Modul Lead</span>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
