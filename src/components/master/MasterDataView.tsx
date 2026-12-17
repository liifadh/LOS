// src/components/master/MasterDataView.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { 
  AuthProfile, 
  MasterService, 
  MasterLeadSource, 
  MasterPipelineStage, 
  MasterUser
} from '../../types.ts';
import { ServicesTableView } from './ServicesTableView.tsx';
import { LeadSourcesTableView } from './LeadSourcesTableView.tsx';
import { PipelineStagesView } from './PipelineStagesView.tsx';
import { ActiveUsersTableView } from './ActiveUsersTableView.tsx';
import { CreateServiceModal } from './CreateServiceModal.tsx';
import { sortServices } from '../../lib/labels.ts';
import { 
  Database, 
  Building2, 
  Target, 
  GitCommit, 
  Users, 
  RefreshCw, 
  ShieldCheck, 
  Lock, 
  Plus,
  AlertCircle
} from 'lucide-react';

interface MasterDataViewProps {
  profile: AuthProfile;
}

type MasterSubTab = 'services' | 'lead-sources' | 'pipeline' | 'users';

export const MasterDataView: React.FC<MasterDataViewProps> = ({ profile }) => {
  const [activeTab, setActiveTab] = useState<MasterSubTab>('services');

  // Master Data State
  const [services, setServices] = useState<MasterService[]>([]);
  const [leadSources, setLeadSources] = useState<MasterLeadSource[]>([]);
  const [pipelineStages, setPipelineStages] = useState<MasterPipelineStage[]>([]);
  const [activeUsers, setActiveUsers] = useState<MasterUser[]>([]);

  // Loading States
  const [loadingServices, setLoadingServices] = useState(false);
  const [loadingSources, setLoadingSources] = useState(false);
  const [loadingStages, setLoadingStages] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Errors
  const [errorServices, setErrorServices] = useState<string | null>(null);
  const [errorSources, setErrorSources] = useState<string | null>(null);
  const [errorStages, setErrorStages] = useState<string | null>(null);
  const [errorUsers, setErrorUsers] = useState<string | null>(null);

  // Modals
  const [isCreateServiceOpen, setIsCreateServiceOpen] = useState(false);

  const isCS = profile.roleId === 'CUSTOMER_SERVICE';
  const isMarketing = profile.roleId === 'MARKETING';
  const canMutate = (profile.permissions || []).includes('master:mutate') || profile.roleId === 'MASTER_ADMIN';

  // 1. Fetch Services
  const fetchServices = useCallback(async () => {
    setLoadingServices(true);
    setErrorServices(null);
    try {
      const res = await fetchApi<{ data: MasterService[] }>('/api/master/services');
      setServices(sortServices(res.data || []));
    } catch (err: any) {
      setErrorServices(err.message || 'Gagal memuat master layanan');
    } finally {
      setLoadingServices(false);
    }
  }, []);

  // 2. Fetch Lead Sources (Skip for CS)
  const fetchLeadSources = useCallback(async () => {
    if (isCS) {
      setLeadSources([]);
      return;
    }
    setLoadingSources(true);
    setErrorSources(null);
    try {
      const res = await fetchApi<{ data: MasterLeadSource[] }>('/api/master/lead-sources');
      setLeadSources(res.data || []);
    } catch (err: any) {
      if (err.status !== 403) {
        setErrorSources(err.message || 'Gagal memuat master sumber lead');
      }
    } finally {
      setLoadingSources(false);
    }
  }, [isCS]);

  // 3. Fetch Pipeline Stages (Skip for CS)
  const fetchPipelineStages = useCallback(async () => {
    if (isCS) {
      setPipelineStages([]);
      return;
    }
    setLoadingStages(true);
    setErrorStages(null);
    try {
      const res = await fetchApi<{ data: MasterPipelineStage[] }>('/api/master/pipeline-stages');
      setPipelineStages(res.data || []);
    } catch (err: any) {
      if (err.status !== 403) {
        setErrorStages(err.message || 'Gagal memuat master tahapan pipeline');
      }
    } finally {
      setLoadingStages(false);
    }
  }, [isCS]);

  // 4. Fetch Active Users
  const fetchActiveUsers = useCallback(async () => {
    setLoadingUsers(true);
    setErrorUsers(null);
    try {
      // First try unified /api/master/users
      const res = await fetchApi<{ data: MasterUser[] }>('/api/master/users');
      setActiveUsers(res.data || []);
    } catch (err: any) {
      // Fallback based on role
      try {
        if (isCS) {
          const res = await fetchApi<{ data: MasterUser[] }>('/api/master/users/customer-service');
          setActiveUsers(res.data || []);
        } else if (isMarketing) {
          const res = await fetchApi<{ data: MasterUser[] }>('/api/master/users/marketing');
          setActiveUsers(res.data || []);
        } else {
          // Master Admin, Management, Supervisor, Admin Leads
          const [mkt, adm, cs] = await Promise.all([
            fetchApi<{ data: MasterUser[] }>('/api/master/users/marketing').catch(() => ({ data: [] })),
            fetchApi<{ data: MasterUser[] }>('/api/master/users/admin-leads').catch(() => ({ data: [] })),
            fetchApi<{ data: MasterUser[] }>('/api/master/users/customer-service').catch(() => ({ data: [] })),
          ]);
          const combined = [...(mkt.data || []), ...(adm.data || []), ...(cs.data || [])];
          // Deduplicate by ID
          const uniqueMap = new Map<string, MasterUser>();
          combined.forEach((u) => uniqueMap.set(u.id, u));
          setActiveUsers(Array.from(uniqueMap.values()));
        }
      } catch (fallbackErr: any) {
        setErrorUsers(fallbackErr.message || 'Gagal memuat master pengguna aktif');
      }
    } finally {
      setLoadingUsers(false);
    }
  }, [isCS, isMarketing]);

  // Initial Data Load
  useEffect(() => {
    fetchServices();
    fetchLeadSources();
    fetchPipelineStages();
    fetchActiveUsers();
  }, [fetchServices, fetchLeadSources, fetchPipelineStages, fetchActiveUsers]);

  // Refresh current view
  const handleRefreshAll = () => {
    fetchServices();
    fetchLeadSources();
    fetchPipelineStages();
    fetchActiveUsers();
  };

  const handleServiceCreated = (newService: MasterService) => {
    setServices((prev) => sortServices([...prev, newService]));
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Banner Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xs relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-blue-600/5 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <div className="p-2.5 rounded-xl bg-blue-600 text-white shadow-sm shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  Master Data &amp; Parameter Sistem
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 flex items-center gap-1 whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Referensi Resmi
                </span>
                {isMarketing && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 whitespace-nowrap">
                    Cakupan: Marketing
                  </span>
                )}
                {isCS && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 whitespace-nowrap">
                    Cakupan: Customer Service
                  </span>
                )}
                {!isMarketing && !isCS && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 whitespace-nowrap">
                    Cakupan: Akses Penuh
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl leading-relaxed">
                Katalog master resmi grup HIBA Utama. Seluruh referensi transaksi, tahapan pipeline, dan hak akses dikelola sesuai kebijakan perusahaan.
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleRefreshAll}
              className={`inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                canMutate ? '' : 'w-full sm:w-auto'
              }`}
              title="Perbarui data master"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Segarkan</span>
            </button>

            {canMutate && (
              <button
                type="button"
                onClick={() => setIsCreateServiceOpen(true)}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition shadow-sm cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Layanan</span>
              </button>
            )}
          </div>
        </div>

        {/* Tab Navigation Pill Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 mt-5 pt-4 border-t border-slate-200 dark:border-slate-800/80 -mx-1 px-1">
          <button
            type="button"
            onClick={() => setActiveTab('services')}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'services'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Layanan</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                activeTab === 'services' ? 'bg-blue-700 text-blue-100' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {services.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('lead-sources')}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'lead-sources'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <Target className="w-4 h-4" />
            <span>Sumber Lead</span>
            {isCS ? (
              <Lock className="w-3 h-3 text-slate-500" />
            ) : (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                  activeTab === 'lead-sources' ? 'bg-blue-700 text-blue-100' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                {leadSources.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pipeline')}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'pipeline'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <GitCommit className="w-4 h-4" />
            <span>Tahapan Pipeline</span>
            {isCS ? (
              <Lock className="w-3 h-3 text-slate-500" />
            ) : (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                  activeTab === 'pipeline' ? 'bg-blue-700 text-blue-100' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                {pipelineStages.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'users'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Pengguna Aktif</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                activeTab === 'users' ? 'bg-blue-700 text-blue-100' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {activeUsers.length}
            </span>
          </button>
        </div>
      </div>

      {/* Tab Content Rendering */}
      <div>
        {activeTab === 'services' && (
          <ServicesTableView
            services={services}
            loading={loadingServices}
            error={errorServices}
            profile={profile}
            onOpenCreateModal={() => setIsCreateServiceOpen(true)}
          />
        )}

        {activeTab === 'lead-sources' && (
          <LeadSourcesTableView
            sources={leadSources}
            loading={loadingSources}
            error={errorSources}
            profile={profile}
          />
        )}

        {activeTab === 'pipeline' && (
          <PipelineStagesView
            stages={pipelineStages}
            loading={loadingStages}
            error={errorStages}
            profile={profile}
          />
        )}

        {activeTab === 'users' && (
          <ActiveUsersTableView
            usersList={activeUsers}
            loading={loadingUsers}
            error={errorUsers}
            profile={profile}
          />
        )}
      </div>

      {/* Create Service Modal (Master Admin Only) */}
      <CreateServiceModal
        isOpen={isCreateServiceOpen}
        onClose={() => setIsCreateServiceOpen(false)}
        onSuccess={handleServiceCreated}
      />
    </div>
  );
};
