// src/components/master/LeadSourcesTableView.tsx
import React, { useState, useMemo } from 'react';
import { MasterLeadSource, AuthProfile } from '../../types.ts';
import { 
  Target, 
  Search, 
  CheckCircle2, 
  ShieldAlert, 
  Lock, 
  UserCheck, 
  Globe, 
  Share2, 
  AlertCircle 
} from 'lucide-react';

interface LeadSourcesTableViewProps {
  sources: MasterLeadSource[];
  loading: boolean;
  error: string | null;
  profile: AuthProfile;
}

const ORIGIN_TYPE_CONFIG: Record<
  string, 
  { label: string; bg: string; text: string; border: string; desc: string; icon: any }
> = {
  DIGITAL_MARKETING: {
    label: 'Digital Marketing',
    bg: 'bg-blue-500/10',
    text: 'text-blue-700 dark:text-blue-400',
    border: 'border-blue-500/30',
    desc: 'Prospek digital pusat — atribusi otomatis terkunci dan hanya dapat diubah oleh Master Admin.',
    icon: Globe,
  },
  MARKETING_SELF_SOURCED: {
    label: 'Mandiri Marketing',
    bg: 'bg-amber-500/10',
    text: 'text-amber-700 dark:text-amber-400',
    border: 'border-amber-500/30',
    desc: 'Prospek mandiri tim marketing — otomatis teratribusi langsung kepada pembuat lead.',
    icon: UserCheck,
  },
  OTHER: {
    label: 'Lainnya / Rujukan',
    bg: 'bg-slate-100 dark:bg-slate-700/30',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-300 dark:border-slate-600',
    desc: 'Kanal offline, mitra korporat, atau rujukan rekanan.',
    icon: Share2,
  },
};

export const LeadSourcesTableView: React.FC<LeadSourcesTableViewProps> = ({
  sources,
  loading,
  error,
  profile,
}) => {
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<string>('ALL');

  const isCS = profile.roleId === 'CUSTOMER_SERVICE';

  const filteredSources = useMemo(() => {
    return sources.filter((s) => {
      const matchesSearch = 
        s.code.toLowerCase().includes(search.toLowerCase()) ||
        s.name.toLowerCase().includes(search.toLowerCase());
      const matchesOrigin = originFilter === 'ALL' || s.defaultOriginType === originFilter;
      return matchesSearch && matchesOrigin;
    });
  }, [sources, search, originFilter]);

  if (isCS) {
    return (
      <div className="p-8 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/80 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-600 dark:text-rose-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900 dark:text-white">Akses Master Sumber Lead Dibatasi</h3>
        <p className="text-xs text-rose-700 dark:text-rose-300 max-w-lg mx-auto leading-relaxed">
          Peran Customer Service tidak berwenang mengelola atau melihat konfigurasi Sumber Lead Komersial sesuai kebijakan akses PT Hiba Utama.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Informational Guidance Banner */}
      <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 flex items-start gap-3 text-xs text-blue-800 dark:text-blue-200">
        <Target className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-blue-900 dark:text-blue-100">Integritas Atribusi Sumber Lead</div>
          <div className="mt-0.5 text-blue-700 dark:text-blue-300/90 leading-relaxed">
            Setiap kanal perolehan lead terikat dengan tipe atribusi bawaan yang mengatur hak atribusi komisi dan penugasan. Lead digital dari tim pusat dikunci otomatis guna mencegah konflik klaim prospek.
          </div>
        </div>
      </div>

      {/* Control Bar: Search and Origin Type Filter */}
      <div className="bg-white dark:bg-slate-900/90 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3 items-center">
          <div className="xl:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode atau nama kanal sumber lead..."
              className="w-full h-10 sm:h-9 pl-9 pr-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>

          <div className="xl:col-span-4">
            <select
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value)}
              className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="ALL">Semua Tipe Atribusi</option>
              <option value="DIGITAL_MARKETING">Digital Marketing</option>
              <option value="MARKETING_SELF_SOURCED">Mandiri Marketing</option>
              <option value="OTHER">Lainnya / Rujukan</option>
            </select>
          </div>

          <div className="sm:col-span-2 xl:col-span-2 flex xl:justify-end text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            <span>
              Total: <span className="font-semibold text-slate-900 dark:text-white tabular-nums">{filteredSources.length}</span> kanal
            </span>
          </div>
        </div>
      </div>

      {/* Error display */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Lead Sources Table / Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
          {loading ? (
            <div className="py-8 text-center text-slate-500">Memuat data master sumber lead...</div>
          ) : filteredSources.length === 0 ? (
            <div className="py-8 text-center text-slate-500 px-4">
              {search || originFilter !== 'ALL'
                ? 'Tidak ada sumber lead yang cocok dengan filter.'
                : 'Tidak ada data sumber lead master tersedia.'}
            </div>
          ) : (
            filteredSources.map((src, idx) => {
              const originCfg = ORIGIN_TYPE_CONFIG[src.defaultOriginType] || {
                label: src.defaultOriginType,
                bg: 'bg-slate-100 dark:bg-slate-800',
                text: 'text-slate-700 dark:text-slate-300',
                border: 'border-slate-300 dark:border-slate-700',
                desc: 'Standar perolehan lead.',
                icon: Target,
              };
              const OriginIcon = originCfg.icon;

              return (
                <div key={src.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums">#{idx + 1}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 font-mono font-bold text-amber-700 dark:text-amber-300 text-[11px]">
                          {src.code.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white mt-1">{src.name}</div>
                    </div>
                    {src.isActive ? (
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
                  <div>
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${originCfg.bg} ${originCfg.text} ${originCfg.border}`}>
                      <OriginIcon className="w-3 h-3" />
                      <span>{originCfg.label}</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {originCfg.desc}
                  </p>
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
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Kode Kanal</th>
                <th className="py-3 px-4">Nama Sumber Lead</th>
                <th className="py-3 px-4">Tipe Atribusi Bawaan</th>
                <th className="py-3 px-4">Aturan Bisnis &amp; Atribusi</th>
                <th className="py-3 px-4 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Memuat data master sumber lead...
                  </td>
                </tr>
              ) : filteredSources.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    {search || originFilter !== 'ALL'
                      ? 'Tidak ada sumber lead yang cocok dengan filter.'
                      : 'Tidak ada data sumber lead master tersedia.'}
                  </td>
                </tr>
              ) : (
                filteredSources.map((src, idx) => {
                  const originCfg = ORIGIN_TYPE_CONFIG[src.defaultOriginType] || {
                    label: src.defaultOriginType,
                    bg: 'bg-slate-100 dark:bg-slate-800',
                    text: 'text-slate-700 dark:text-slate-300',
                    border: 'border-slate-300 dark:border-slate-700',
                    desc: 'Standar perolehan lead.',
                    icon: Target,
                  };
                  const OriginIcon = originCfg.icon;

                  return (
                    <tr key={src.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                      <td className="py-3.5 px-4 text-center text-slate-500 font-mono tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white tracking-wider whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 text-amber-700 dark:text-amber-300 text-[11px]">
                          {src.code.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {src.name}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${originCfg.bg} ${originCfg.text} ${originCfg.border}`}
                        >
                          <OriginIcon className="w-3 h-3" />
                          <span>{originCfg.label}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 leading-relaxed">
                        {originCfg.desc}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {src.isActive ? (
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
