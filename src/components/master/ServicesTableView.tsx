// src/components/master/ServicesTableView.tsx
import React, { useState, useMemo } from 'react';
import { MasterService, AuthProfile } from '../../types.ts';
import { formatServiceCategory, formatServiceCode, sortServices } from '../../lib/labels.ts';
import { 
  Building2, 
  Search, 
  Filter, 
  Plus, 
  CheckCircle2, 
  ShieldCheck, 
  Briefcase, 
  Headphones, 
  Layers, 
  AlertCircle 
} from 'lucide-react';

interface ServicesTableViewProps {
  services: MasterService[];
  loading: boolean;
  error: string | null;
  profile: AuthProfile;
  onOpenCreateModal?: () => void;
}

const CATEGORY_MAP: Record<string, { label: string; bg: string; text: string; border: string; scope: string }> = {
  SALES: {
    label: 'Komersial (Penjualan)',
    bg: 'bg-emerald-500/10',
    text: 'text-emerald-700 dark:text-emerald-400',
    border: 'border-emerald-500/30',
    scope: 'Divisi Sales & Marketing',
  },
  NON_SALES_CS: {
    label: 'Operasional & Layanan Pelanggan',
    bg: 'bg-indigo-500/10',
    text: 'text-indigo-700 dark:text-indigo-400',
    border: 'border-indigo-500/30',
    scope: 'Divisi Customer Service',
  },
  SPECIAL: {
    label: 'Layanan Khusus',
    bg: 'bg-purple-500/10',
    text: 'text-purple-700 dark:text-purple-400',
    border: 'border-purple-500/30',
    scope: 'Master Admin / Pengawasan',
  },
};

export const ServicesTableView: React.FC<ServicesTableViewProps> = ({
  services,
  loading,
  error,
  profile,
  onOpenCreateModal,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  const canMutate = (profile.permissions || []).includes('master:mutate') || profile.roleId === 'MASTER_ADMIN';

  const filteredServices = useMemo(() => {
    return sortServices(
      services.filter((s) => {
        const matchesSearch = 
          s.code.toLowerCase().includes(search.toLowerCase()) ||
          s.name.toLowerCase().includes(search.toLowerCase());
        const matchesCategory = categoryFilter === 'ALL' || s.category === categoryFilter;
        return matchesSearch && matchesCategory;
      })
    );
  }, [services, search, categoryFilter]);

  return (
    <div className="space-y-4">
      {/* Scope Banner based on role */}
      {profile.roleId === 'MARKETING' && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
          <Briefcase className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-amber-900 dark:text-amber-100">Cakupan Data Marketing</div>
            <div className="mt-0.5 text-amber-700 dark:text-amber-300/90 leading-relaxed">
              Berdasarkan kebijakan akses sistem, Anda hanya dapat melihat 5 layanan komersial resmi HIBA Utama (CW, AJK, HRC, HILOG, HAM). Layanan operasional CS dan kategori khusus tidak disertakan.
            </div>
          </div>
        </div>
      )}

      {profile.roleId === 'CUSTOMER_SERVICE' && (
        <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 flex items-start gap-3 text-xs text-indigo-800 dark:text-indigo-200">
          <Headphones className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-indigo-900 dark:text-indigo-100">Cakupan Data Customer Service</div>
            <div className="mt-0.5 text-indigo-700 dark:text-indigo-300/90 leading-relaxed">
              Sesuai kebijakan akses peran, Anda hanya dapat mengakses 4 layanan operasional non-penjualan (AKAP, Hiba Bandara, Komplain, Kehilangan) yang menjadi domain layanan aduan pelanggan.
            </div>
          </div>
        </div>
      )}

      {/* Control Bar: Search, Category Filter, and Add Button */}
      <div className="bg-white dark:bg-slate-900/90 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3 items-center">
          <div className={canMutate && onOpenCreateModal ? 'sm:col-span-2 xl:col-span-6 relative' : 'xl:col-span-8 relative'}>
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode atau nama layanan..."
              className="w-full h-10 sm:h-9 pl-9 pr-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>

          <div className="xl:col-span-4">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full h-10 sm:h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 transition cursor-pointer"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="SALES">Komersial (Penjualan)</option>
              <option value="NON_SALES_CS">Operasional &amp; Layanan Pelanggan</option>
              <option value="SPECIAL">Layanan Khusus</option>
            </select>
          </div>

          {canMutate && onOpenCreateModal && (
            <div className="xl:col-span-2 flex xl:justify-end">
              <button
                type="button"
                onClick={onOpenCreateModal}
                className="w-full xl:w-auto inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold transition shadow-sm cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Layanan</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Services Table / Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
          {loading ? (
            <div className="py-8 text-center text-slate-500">Memuat data master layanan...</div>
          ) : filteredServices.length === 0 ? (
            <div className="py-8 text-center text-slate-500 px-4">
              {search || categoryFilter !== 'ALL'
                ? 'Tidak ada layanan yang cocok dengan filter pencarian.'
                : 'Tidak ada data layanan master tersedia.'}
            </div>
          ) : (
            filteredServices.map((srv, idx) => {
              const catCfg = CATEGORY_MAP[srv.category] || {
                label: formatServiceCategory(srv.category),
                bg: 'bg-slate-100 dark:bg-slate-800',
                text: 'text-slate-700 dark:text-slate-300',
                border: 'border-slate-300 dark:border-slate-700',
                scope: 'Umum',
              };

              return (
                <div key={srv.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums">#{idx + 1}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 font-mono font-bold text-blue-700 dark:text-blue-300 text-[11px]">
                          {srv.code.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white mt-1">
                        {formatServiceCode(srv.code, srv.name)}
                      </div>
                    </div>
                    {srv.isActive ? (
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
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${catCfg.bg} ${catCfg.text} ${catCfg.border}`}>
                      {catCfg.label}
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {srv.category === 'SALES' && <Briefcase className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                      {srv.category === 'NON_SALES_CS' && <Headphones className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                      {srv.category === 'SPECIAL' && <ShieldCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />}
                      <span>{catCfg.scope}</span>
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
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Kode Layanan</th>
                <th className="py-3 px-4">Nama Layanan</th>
                <th className="py-3 px-4">Kategori</th>
                <th className="py-3 px-4">Otorisasi &amp; Cakupan Unit</th>
                <th className="py-3 px-4 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Memuat data master layanan...
                  </td>
                </tr>
              ) : filteredServices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    {search || categoryFilter !== 'ALL'
                      ? 'Tidak ada layanan yang cocok dengan filter pencarian.'
                      : 'Tidak ada data layanan master tersedia.'}
                  </td>
                </tr>
              ) : (
                filteredServices.map((srv, idx) => {
                  const catCfg = CATEGORY_MAP[srv.category] || {
                    label: formatServiceCategory(srv.category),
                    bg: 'bg-slate-100 dark:bg-slate-800',
                    text: 'text-slate-700 dark:text-slate-300',
                    border: 'border-slate-300 dark:border-slate-700',
                    scope: 'Umum',
                  };

                  return (
                    <tr key={srv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                      <td className="py-3.5 px-4 text-center text-slate-500 font-mono tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white tracking-wider whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 text-blue-700 dark:text-blue-300 text-[11px]">
                          {srv.code.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {formatServiceCode(srv.code, srv.name)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${catCfg.bg} ${catCfg.text} ${catCfg.border}`}
                        >
                          {catCfg.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-1.5">
                          {srv.category === 'SALES' && <Briefcase className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                          {srv.category === 'NON_SALES_CS' && <Headphones className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                          {srv.category === 'SPECIAL' && <ShieldCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />}
                          <span>{catCfg.scope}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {srv.isActive ? (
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
