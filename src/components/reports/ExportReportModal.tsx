// src/components/reports/ExportReportModal.tsx
import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Lock,
  ShieldCheck,
  X,
  AlertTriangle,
} from 'lucide-react';
import { fetchApi } from '../../lib/api.ts';
import {
  downloadExportFile,
  ExportFileFormat,
} from '../../lib/exportSpreadsheet.ts';
import {
  MarketingReportExportPayload,
  PersonalOriginScope,
  ReportExportDataset,
  ReportExportLeadStatus,
} from '../../types.ts';

interface ExportReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'GLOBAL' | 'PERSONAL';
  serviceId: string;
  serviceLabel: string;
  period: 'all' | 'year' | '3m' | '6m' | 'custom';
  year: string;
  startDate: string;
  endDate: string;
  periodLabel: string;
  originScope?: PersonalOriginScope;
  originScopeLabel?: string;
}

const LEAD_STATUS_OPTIONS: Array<{
  value: ReportExportLeadStatus;
  label: string;
  hint: string;
}> = [
  {
    value: 'ALL',
    label: 'Semua Status Lead',
    hint: 'Lead aktif, closing berhasil, hingga tidak closing',
  },
  {
    value: 'ACTIVE',
    label: 'Lead Aktif (Belum Closing)',
    hint: 'Lead masih berjalan di pipeline (Lead s/d Negosiasi)',
  },
  {
    value: 'LEAD',
    label: 'Lead (Inbound Awal)',
    hint: 'Lead baru masuk yang belum masuk tahap peluang',
  },
  {
    value: 'PELUANG',
    label: 'Peluang',
    hint: 'Prospek sudah terkualifikasi kebutuhan & jadwal',
  },
  {
    value: 'PENAWARAN',
    label: 'Penawaran (SPH)',
    hint: 'Sudah dikirimkan penawaran harga ke pelanggan',
  },
  {
    value: 'NEGOSIASI',
    label: 'Negosiasi',
    hint: 'Sedang negosiasi finalisasi harga / termin',
  },
  {
    value: 'CLOSED_WON',
    label: 'Closing Berhasil (Closed Won)',
    hint: 'Lead yang sudah menghasilkan transaksi booking aktif',
  },
  {
    value: 'CLOSED_LOST',
    label: 'Tidak Closing (Closed Lost)',
    hint: 'Prospek batal atau tidak berlanjut menjadi transaksi',
  },
];

const DATASET_OPTIONS: Array<{
  id: ReportExportDataset;
  title: string;
  description: string;
}> = [
  {
    id: 'summary',
    title: 'Ringkasan KPI, Tren & Peringkat',
    description: 'Angka ringkasan performa, distribusi status lead, tren bulanan, dan peringkat / perbandingan sumber.',
  },
  {
    id: 'leads',
    title: 'Daftar Leads Detail (dengan Status Lead)',
    description: 'Data prospek per baris lengkap beserta status tahap saat ini, SLA, sumber, penanggung jawab, dan alasan lost.',
  },
  {
    id: 'bookings',
    title: 'Data Booking & Pembayaran',
    description: 'Transaksi closing beserta nomor invoice, status pembayaran, nominal booking, terbayar, dan sisa tagihan.',
  },
];

export const ExportReportModal: React.FC<ExportReportModalProps> = ({
  isOpen,
  onClose,
  mode,
  serviceId,
  serviceLabel,
  period,
  year,
  startDate,
  endDate,
  periodLabel,
  originScope = 'ALL',
  originScopeLabel,
}) => {
  const [format, setFormat] = useState<ExportFileFormat>('excel');
  const [selectedDatasets, setSelectedDatasets] = useState<ReportExportDataset[]>([
    'summary',
    'leads',
    'bookings',
  ]);
  const [leadStatus, setLeadStatus] = useState<ReportExportLeadStatus>('ALL');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccessMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, exporting, onClose]);

  if (!isOpen) return null;

  const toggleDataset = (id: ReportExportDataset) => {
    setError(null);
    setSuccessMsg(null);
    setSelectedDatasets((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllDatasets = () => {
    setError(null);
    setSuccessMsg(null);
    setSelectedDatasets(['summary', 'leads', 'bookings']);
  };

  const includesLeads = selectedDatasets.includes('leads');
  const selectedStatusMeta =
    LEAD_STATUS_OPTIONS.find((opt) => opt.value === leadStatus) || LEAD_STATUS_OPTIONS[0];

  const handleExport = async () => {
    if (selectedDatasets.length === 0) {
      setError('Pilih minimal satu jenis data yang ingin diekspor.');
      return;
    }

    setExporting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const params = new URLSearchParams();
      params.set('serviceId', serviceId);
      params.set('period', period);
      params.set('year', year);
      if (period === 'custom') {
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
      }
      if (mode === 'PERSONAL') {
        params.set('originScope', originScope);
      }
      params.set('leadStatus', leadStatus);
      params.set('includeSets', selectedDatasets.join(','));

      const endpoint =
        mode === 'PERSONAL'
          ? `/api/reports/my-personal-performance/export-data?${params.toString()}`
          : `/api/reports/marketing-performance/export-data?${params.toString()}`;

      const payload = await fetchApi<MarketingReportExportPayload>(endpoint);
      const result = downloadExportFile(payload, selectedDatasets, format);

      setSuccessMsg(
        `File ${result.filename} berhasil diunduh (${result.totalRows.toLocaleString('id-ID')} baris data${
          format === 'excel' ? ` dalam ${result.sheetCount} sheet` : ''
        }).`
      );
    } catch (err: any) {
      setError(err?.message || 'Gagal menyiapkan file ekspor. Silakan coba lagi.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-report-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0 space-y-1">
            <h3
              id="export-report-modal-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight"
            >
              Ekspor Data ke Excel / CSV
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'PERSONAL'
                ? 'Unduh laporan performa pribadi & daftar prospek Anda.'
                : 'Unduh laporan performa tim, daftar leads, dan transaksi booking.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Tutup dialog ekspor"
            className="p-2 -mr-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
          {/* Active Page Filter Context */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <Filter className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Filter Laporan Aktif yang Diterapkan</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
              <div className="truncate">
                <span className="text-slate-500">Layanan:</span>{' '}
                <strong className="text-slate-800 dark:text-slate-200">{serviceLabel}</strong>
              </div>
              <div className="truncate">
                <span className="text-slate-500">Periode:</span>{' '}
                <strong className="text-slate-800 dark:text-slate-200">{periodLabel}</strong>
              </div>
              {mode === 'PERSONAL' && originScopeLabel && (
                <div className="sm:col-span-2 truncate">
                  <span className="text-slate-500">Sumber Lead:</span>{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{originScopeLabel}</strong>
                </div>
              )}
            </div>
          </div>

          {/* 1. File Format */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
              1. Pilih Format File
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setFormat('excel')}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left transition cursor-pointer ${
                  format === 'excel'
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500 ring-1 ring-emerald-500/30'
                    : 'bg-white dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    format === 'excel'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Excel (.xls)
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Multi-sheet rapi, angka siap dihitung rumus Excel.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFormat('csv')}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left transition cursor-pointer ${
                  format === 'csv'
                    ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-500 ring-1 ring-blue-500/30'
                    : 'bg-white dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    format === 'csv'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    CSV (.csv)
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Teks datar UTF-8, ringan untuk diimpor ke sistem lain.
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* 2. Dataset Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                2. Pilih Data yang Ingin Diekspor
              </label>
              {selectedDatasets.length < DATASET_OPTIONS.length && (
                <button
                  type="button"
                  onClick={selectAllDatasets}
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Pilih Semua
                </button>
              )}
            </div>

            <div className="space-y-2">
              {DATASET_OPTIONS.map((opt) => {
                const checked = selectedDatasets.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleDataset(opt.id)}
                    aria-pressed={checked}
                    className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition cursor-pointer ${
                      checked
                        ? 'bg-blue-50/50 dark:bg-blue-950/25 border-blue-500/80'
                        : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                        checked
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        {opt.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        {opt.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Additional Lead Status Filter */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <label
                htmlFor="export-lead-status-select"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                3. Filter Tambahan Status Lead
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {includesLeads
                  ? 'Menyaring baris pada Daftar Leads'
                  : 'Aktifkan Daftar Leads untuk memakai filter ini'}
              </span>
            </div>

            <select
              id="export-lead-status-select"
              value={leadStatus}
              disabled={!includesLeads}
              onChange={(e) => {
                setLeadStatus(e.target.value as ReportExportLeadStatus);
                setSuccessMsg(null);
              }}
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {LEAD_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {selectedStatusMeta.hint}.
            </p>
          </div>

          {/* Privacy Guarantee Notice */}
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
            {mode === 'PERSONAL' ? (
              <Lock className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            )}
            <span>
              {mode === 'PERSONAL'
                ? 'Ekspor pribadi hanya memuat Lead Digital yang ditugaskan kepada Anda dan Lead Pribadi (Prospek Mandiri) milik Anda sendiri.'
                : 'Demi menjaga privasi tim, data Prospek Mandiri pribadi masing-masing marketing tidak disertakan dalam ekspor laporan perusahaan.'}
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs text-rose-700 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-xs text-emerald-800 dark:text-emerald-200">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="w-full sm:w-auto h-10 sm:h-9 px-4 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || selectedDatasets.length === 0}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {exporting
                ? 'Menyiapkan data...'
                : format === 'excel'
                ? 'Unduh Excel (.xls)'
                : 'Unduh CSV (.csv)'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
