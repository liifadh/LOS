// src/components/master/PipelineStagesView.tsx
import React from 'react';
import { MasterPipelineStage, AuthProfile } from '../../types.ts';
import { formatPipelineStage } from '../../lib/labels.ts';
import { 
  GitCommit, 
  CheckCircle2, 
  ShieldAlert, 
  Lock, 
  ArrowRight, 
  AlertCircle, 
  Sparkles,
  Layers,
  FileCheck
} from 'lucide-react';

interface PipelineStagesViewProps {
  stages: MasterPipelineStage[];
  loading: boolean;
  error: string | null;
  profile: AuthProfile;
}

const STAGE_COLOR_MAP: Record<string, { bg: string; text: string; border: string; accent: string }> = {
  LEAD: {
    bg: 'bg-blue-500/10',
    text: 'text-blue-700 dark:text-blue-400',
    border: 'border-blue-500/30',
    accent: 'border-l-blue-500',
  },
  PELUANG: {
    bg: 'bg-indigo-500/10',
    text: 'text-indigo-700 dark:text-indigo-400',
    border: 'border-indigo-500/30',
    accent: 'border-l-indigo-500',
  },
  PENAWARAN: {
    bg: 'bg-amber-500/10',
    text: 'text-amber-700 dark:text-amber-400',
    border: 'border-amber-500/30',
    accent: 'border-l-amber-500',
  },
  NEGOSIASI: {
    bg: 'bg-purple-500/10',
    text: 'text-purple-700 dark:text-purple-400',
    border: 'border-purple-500/30',
    accent: 'border-l-purple-500',
  },
};

export const PipelineStagesView: React.FC<PipelineStagesViewProps> = ({
  stages,
  loading,
  error,
  profile,
}) => {
  const isCS = profile.roleId === 'CUSTOMER_SERVICE';

  if (isCS) {
    return (
      <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/80 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Master Pipeline Dibatasi</h3>
        <p className="text-xs text-rose-700 dark:text-rose-300 max-w-lg mx-auto leading-relaxed">
          Peran Customer Service tidak mengelola alur Pipeline Penjualan Komersial sesuai batasan kewenangan sistem HIBA LOS.
        </p>
      </div>
    );
  }

  // Ensure stages are sorted by stageOrder
  const sortedStages = [...stages].sort((a, b) => a.stageOrder - b.stageOrder);

  return (
    <div className="space-y-6">
      {/* Derived Transaction State Guard Notice */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-500/30 shadow-xs space-y-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
              <span>Aturan Sistem: Status Closing Otomatis</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 whitespace-nowrap">
                TERKUNCI OTOMATIS
              </span>
            </h4>
            <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
              Status <span className="text-emerald-700 dark:text-emerald-300 font-bold">Closing Berhasil</span>{' '}
              <span className="font-semibold text-slate-900 dark:text-white">bukan merupakan tahapan manual yang dapat dibuat atau diubah langsung</span>.
              Status tersebut terbentuk secara otomatis hanya saat{' '}
              <span className="text-amber-800 dark:text-amber-200 font-medium">Surat Konfirmasi Booking komersial diterbitkan dan tervalidasi</span> di modul Booking.
            </p>
          </div>
        </div>

        {/* Visual Workflow Path */}
        <div className="pt-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
            Alur Pergerakan Pipeline Komersial
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
            {sortedStages.map((stg) => (
              <div
                key={stg.id}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-between h-full"
              >
                <div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400 mb-1">
                    <span>Tahap {stg.stageOrder}</span>
                    <span className="font-semibold text-blue-600 dark:text-blue-400">{formatPipelineStage(stg.code)}</span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{stg.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                    {stg.description}
                  </div>
                </div>
                <div className="mt-3 flex items-center text-[10px] text-slate-500 font-medium">
                  <span>Tahap Manual</span>
                  <ArrowRight className="w-3 h-3 ml-auto text-slate-600" />
                </div>
              </div>
            ))}

            {/* Closing Berhasil Box */}
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 flex flex-col justify-between h-full relative overflow-hidden sm:col-span-2 lg:col-span-1">
              <div className="absolute top-0 right-0 px-2 py-0.5 rounded-bl-lg bg-emerald-200 dark:bg-emerald-700/60 text-[9px] font-bold text-emerald-800 dark:text-emerald-200">
                OTOMATIS
              </div>
              <div>
                <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 mb-1 flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>Closing Transaksi</span>
                </div>
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">Closing Berhasil</div>
                <div className="text-[11px] text-emerald-700/80 dark:text-emerald-200/80 mt-1 leading-relaxed">
                  Otomatis terkonversi saat Booking terbit &amp; sah.
                </div>
              </div>
              <div className="mt-3 flex items-center text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                <FileCheck className="w-3.5 h-3.5 mr-1" />
                <span>Otomatis via Modul Booking</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Pipeline Stages Table / Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
            <GitCommit className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Daftar Master Tahapan Pipeline</span>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Total: <span className="font-semibold text-slate-900 dark:text-white">{sortedStages.length}</span> tahapan standar
          </span>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
          {loading ? (
            <div className="py-8 text-center text-slate-500">Memuat data master tahapan pipeline...</div>
          ) : sortedStages.length === 0 ? (
            <div className="py-8 text-center text-slate-500">Tidak ada data tahapan pipeline tersedia.</div>
          ) : (
            sortedStages.map((stg) => {
              const colorCfg = STAGE_COLOR_MAP[stg.code] || {
                bg: 'bg-slate-100 dark:bg-slate-800',
                text: 'text-slate-700 dark:text-slate-300',
                border: 'border-slate-300 dark:border-slate-700',
                accent: 'border-l-slate-700',
              };
              return (
                <div key={stg.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold font-mono text-xs shrink-0">
                        {stg.stageOrder}
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 dark:text-white">{stg.name}</div>
                        <span className={`inline-block mt-0.5 px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${colorCfg.bg} ${colorCfg.text} ${colorCfg.border}`}>
                          {formatPipelineStage(stg.code)}
                        </span>
                      </div>
                    </div>
                    {stg.isActive ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Aktif</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300 dark:border-slate-700 shrink-0">
                        Nonaktif
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{stg.description}</p>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Transisi:{' '}
                    <span className="text-slate-700 dark:text-slate-300 font-medium">
                      {stg.stageOrder === 1 && 'Input baru oleh Admin Leads / Marketing'}
                      {stg.stageOrder === 2 && 'Setelah verifikasi kebutuhan armada & jadwal'}
                      {stg.stageOrder === 3 && 'Pengiriman penawaran komersial resmi'}
                      {stg.stageOrder === 4 && 'Finalisasi syarat pembayaran & booking'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4 w-16 text-center">Urutan</th>
                <th className="py-3 px-4">Kode Tahap</th>
                <th className="py-3 px-4">Nama Tahapan</th>
                <th className="py-3 px-4">Deskripsi Alur Operasional</th>
                <th className="py-3 px-4">Mekanisme Transisi</th>
                <th className="py-3 px-4 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Memuat data master tahapan pipeline...
                  </td>
                </tr>
              ) : sortedStages.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Tidak ada data tahapan pipeline tersedia.
                  </td>
                </tr>
              ) : (
                sortedStages.map((stg) => {
                  const colorCfg = STAGE_COLOR_MAP[stg.code] || {
                    bg: 'bg-slate-100 dark:bg-slate-800',
                    text: 'text-slate-700 dark:text-slate-300',
                    border: 'border-slate-300 dark:border-slate-700',
                    accent: 'border-l-slate-700',
                  };

                  return (
                    <tr key={stg.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                      <td className="py-3.5 px-4 text-center">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold font-mono text-xs">
                          {stg.stageOrder}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white tracking-wider whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] border ${colorCfg.bg} ${colorCfg.text} ${colorCfg.border}`}
                        >
                          {formatPipelineStage(stg.code)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                        {stg.name}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 max-w-md leading-relaxed">
                        {stg.description}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400">
                        <span className="text-[11px] text-slate-700 dark:text-slate-300">
                          {stg.stageOrder === 1 && 'Input baru oleh Admin Leads / Marketing'}
                          {stg.stageOrder === 2 && 'Setelah verifikasi kebutuhan armada & jadwal'}
                          {stg.stageOrder === 3 && 'Pengiriman penawaran komersial resmi'}
                          {stg.stageOrder === 4 && 'Finalisasi syarat pembayaran & booking'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {stg.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Aktif</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300 dark:border-slate-700">
                            Nonaktif
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
