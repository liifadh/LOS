// src/components/leads/LeadDetailDrawer.tsx
import React, { useState, useEffect } from 'react';
import { 
  AuthProfile, 
  LeadDetail, 
  LeadListItem,
  PipelineStageCode, 
  MasterUser, 
  LeadFollowUp 
} from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import { normalizeWhatsApp } from '../../lib/phone.ts';
import {
  formatOriginType,
  formatPipelineStage,
  formatSlaStatus,
  formatCustomerType,
  formatServiceCode,
  formatPriority,
  formatBookingStatus,
  formatFollowUpType,
  formatClosingAttributionStatus,
  formatLeadRelationType,
  doesSpecialistMatchService,
} from '../../lib/labels.ts';
import { CreateBookingModal } from '../bookings/CreateBookingModal.tsx';
import { BookingDetailDrawer } from '../bookings/BookingDetailDrawer.tsx';
import { MessageDraftHelper } from '../ai/MessageDraftHelper.tsx';
import { EntityAuditTimeline } from '../audit/EntityAuditTimeline.tsx';
import { 
  X, 
  Building2, 
  Phone, 
  Mail, 
  MapPin, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  Circle, 
  ArrowRight, 
  AlertCircle, 
  User, 
  UserCheck, 
  RefreshCw, 
  DollarSign, 
  FileText, 
  MessageSquare, 
  Send, 
  HelpCircle,
  ShieldAlert,
  ChevronRight,
  TrendingUp,
  Tag,
  AlertTriangle,
  History,
  Plus,
  Sparkles,
  Link2,
  Unlink,
  Search,
  Award
} from 'lucide-react';

interface LeadDetailDrawerProps {
  leadId: string;
  profile: AuthProfile;
  isOpen: boolean;
  onClose: () => void;
  onLeadUpdated: () => void;
  onOpenLead?: (targetLeadId: string) => void;
}

const PIPELINE_STEPS: Array<{ code: PipelineStageCode; label: string; desc: string }> = [
  { code: 'LEAD', label: '1. Lead', desc: 'Kontak awal masuk' },
  { code: 'PELUANG', label: '2. Peluang', desc: 'Kebutuhan teridentifikasi' },
  { code: 'PENAWARAN', label: '3. Penawaran', desc: 'Proposal / SPH dikirim' },
  { code: 'NEGOSIASI', label: '4. Negosiasi', desc: 'Finalisasi harga & armada' },
];

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({
  leadId,
  profile,
  isOpen,
  onClose,
  onLeadUpdated,
  onOpenLead,
}) => {
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Stage update state
  const [updatingStage, setUpdatingStage] = useState(false);
  const [stageToConfirm, setStageToConfirm] = useState<PipelineStageCode | null>(null);
  const [stageError, setStageError] = useState<string | null>(null);

  // Assignment state
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [marketersList, setMarketersList] = useState<MasterUser[]>([]);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Lead Relations state
  const [linkingRelationId, setLinkingRelationId] = useState<string | null>(null);
  const [relationNotice, setRelationNotice] = useState<string | null>(null);
  const [relationError, setRelationError] = useState<string | null>(null);
  const [showManualLinkModal, setShowManualLinkModal] = useState(false);
  const [manualSearchQuery, setManualSearchQuery] = useState('');
  const [manualSearchResults, setManualSearchResults] = useState<LeadListItem[]>([]);
  const [manualSearchLoading, setManualSearchLoading] = useState(false);
  const [selectedManualTargetId, setSelectedManualTargetId] = useState('');
  const [manualRelationType, setManualRelationType] = useState('MANUAL_LINK');
  const [manualRelationReason, setManualRelationReason] = useState('');
  const [unlinkTarget, setUnlinkTarget] = useState<{ id: string; leadNumber: string } | null>(null);
  const [unlinkReason, setUnlinkReason] = useState('');
  const [unlinking, setUnlinking] = useState(false);

  // Follow-up state
  const [followUps, setFollowUps] = useState<LeadFollowUp[]>([]);
  const [activityType, setActivityType] = useState<any>('WHATSAPP');
  const [note, setNote] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [result, setResult] = useState('');
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);

  // Booking Modal & Drawer states
  const [showCreateBookingModal, setShowCreateBookingModal] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [showBookingDetailDrawer, setShowBookingDetailDrawer] = useState(false);

  // AI Draft Helper state
  const [showAiDraftHelper, setShowAiDraftHelper] = useState(false);
  const aiDraftSectionRef = React.useRef<HTMLDivElement | null>(null);
  const followUpNoteRef = React.useRef<HTMLTextAreaElement | null>(null);

  // Permissions (strictly aligned with backend authorization)
  const perms = profile.permissions || [];
  const isMarketing = profile.roleId === 'MARKETING';
  const canAssign = perms.includes('lead:assign');
  const canUpdateStage = perms.includes('lead:stage_update');
  const canCreateFollowUp = perms.includes('lead:follow_up_create');
  const canManageRelations = perms.includes('lead:manage_relations');
  const canCreateBooking = perms.includes('booking:create') &&
    (!isMarketing || lead?.assignedTo === profile.id || lead?.createdBy === profile.id);

  const loadLeadData = async () => {
    if (!leadId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi<{ data: LeadDetail }>(`/api/leads/${leadId}`);
      setLead(res.data);
      setFollowUps(res.data.followUps || []);
    } catch (err: any) {
      console.error('Failed to load lead detail:', err);
      if (err.code === 'FORBIDDEN_LEAD_RESOURCE') {
        setError('Akses Dibatasi: Lead ini sudah dialihkan ke marketer lain atau berada di luar cakupan akses Anda.');
      } else if (err.code === 'LEAD_NOT_FOUND') {
        setError('Data lead tidak ditemukan atau sudah dihapus.');
      } else {
        setError(err.message || 'Gagal memuat detail lead.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && leadId) {
      setStageToConfirm(null);
      setStageError(null);
      setShowAssignModal(false);
      setAssignError(null);
      setFollowUpError(null);
      setRelationNotice(null);
      setRelationError(null);
      setShowManualLinkModal(false);
      setUnlinkTarget(null);
      setShowAiDraftHelper(false);
      setShowCreateBookingModal(false);
      setShowBookingDetailDrawer(false);
      setSelectedBookingId(null);
      loadLeadData();
    }
  }, [isOpen, leadId]);

  // Search leads for manual linking
  useEffect(() => {
    if (!showManualLinkModal || !lead) return;
    const timer = window.setTimeout(async () => {
      setManualSearchLoading(true);
      try {
        const params = new URLSearchParams({ limit: '15' });
        if (manualSearchQuery.trim()) params.set('search', manualSearchQuery.trim());
        const res = await fetchApi<{ data: LeadListItem[] }>(`/api/leads?${params.toString()}`);
        const existingLinked = new Set((lead.relatedLeads || []).map((r) => r.id));
        setManualSearchResults(
          (res.data || []).filter((item) => item.id !== lead.id && !existingLinked.has(item.id))
        );
      } catch {
        setManualSearchResults([]);
      } finally {
        setManualSearchLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [showManualLinkModal, manualSearchQuery, lead]);

  // Load marketers if can assign
  useEffect(() => {
    if (showAssignModal && marketersList.length === 0) {
      fetchApi<{ data: MasterUser[] }>('/api/master/users/marketing')
        .then((res) => setMarketersList(res.data || []))
        .catch((err) => console.error('Failed to fetch marketers:', err));
    }
  }, [showAssignModal, marketersList.length]);

  useEffect(() => {
    if (showAssignModal && lead && !lead.assignedTo && !selectedAssigneeId && marketersList.length > 0) {
      const leadSvcCode = lead.service?.code || lead.serviceCode;
      const matched = marketersList.find((m) => doesSpecialistMatchService(m, leadSvcCode));
      if (matched) {
        setSelectedAssigneeId(matched.id);
      }
    }
  }, [showAssignModal, lead, selectedAssigneeId, marketersList]);

  // Handle stage transition
  const handleConfirmStageChange = async () => {
    if (!stageToConfirm || !lead || !canUpdateStage) return;
    setUpdatingStage(true);
    setStageError(null);
    try {
      await fetchApi(`/api/leads/${lead.id}/stage`, {
        method: 'PATCH',
        body: JSON.stringify({
          stage: stageToConfirm,
          expectedUpdatedAt: lead.updatedAt,
        }),
      });
      setStageToConfirm(null);
      await loadLeadData();
      onLeadUpdated();
    } catch (err: any) {
      if (err.code === 'CONFLICT_STALE_DATA') {
        setStageToConfirm(null);
        setStageError(err.message || 'Data lead baru saja diperbarui oleh pengguna lain. Tampilan dimuat ulang dengan versi terbaru.');
        await loadLeadData();
        onLeadUpdated();
      } else {
        setStageError(err.message || 'Gagal memperbarui tahapan pipeline.');
      }
    } finally {
      setUpdatingStage(false);
    }
  };

  // Handle assignment
  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssigneeId || !lead) return;
    setAssigning(true);
    setAssignError(null);

    try {
      await fetchApi(`/api/leads/${lead.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          assigneeId: selectedAssigneeId,
          reason: reassignReason.trim() || 'Penugasan melalui Manajemen Lead UI',
          expectedUpdatedAt: lead.updatedAt,
        }),
      });
      setShowAssignModal(false);
      setReassignReason('');
      await loadLeadData();
      onLeadUpdated();
    } catch (err: any) {
      if (err.code === 'CONFLICT_STALE_DATA') {
        setAssignError(err.message || 'Data lead baru saja diubah pengguna lain. Data terbaru telah dimuat ulang—silakan tinjau sebelum menugaskan ulang.');
        await loadLeadData();
        onLeadUpdated();
      } else {
        setAssignError(err.message || 'Gagal mengalokasikan lead.');
      }
    } finally {
      setAssigning(false);
    }
  };

  // Handle linking candidate or manual lead relation
  const handleLinkRelation = async (
    targetLeadId: string,
    relationType = 'MANUAL_LINK',
    reason?: string
  ) => {
    if (!lead || !canManageRelations) return;
    setLinkingRelationId(targetLeadId);
    setRelationError(null);
    setRelationNotice(null);
    try {
      const res = await fetchApi<{ message: string }>(`/api/leads/${lead.id}/relations`, {
        method: 'POST',
        body: JSON.stringify({
          relatedLeadId: targetLeadId,
          relationType,
          reason: reason?.trim() || 'Dikonfirmasi melalui Detail Lead',
        }),
      });
      setRelationNotice(res.message || 'Relasi antar-lead berhasil dikonfirmasi.');
      setShowManualLinkModal(false);
      setSelectedManualTargetId('');
      setManualRelationReason('');
      await loadLeadData();
      onLeadUpdated();
    } catch (err: any) {
      setRelationError(err.message || 'Gagal menghubungkan relasi antar-lead.');
    } finally {
      setLinkingRelationId(null);
    }
  };

  // Handle unlinking relation
  const handleConfirmUnlink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead || !unlinkTarget || !canManageRelations) return;
    setUnlinking(true);
    setRelationError(null);
    setRelationNotice(null);
    try {
      await fetchApi(`/api/leads/${lead.id}/relations/${unlinkTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({
          reason: unlinkReason.trim() || 'Relasi diputuskan melalui Detail Lead',
        }),
      });
      setUnlinkTarget(null);
      setUnlinkReason('');
      setRelationNotice('Relasi antar-lead berhasil diputuskan.');
      await loadLeadData();
      onLeadUpdated();
    } catch (err: any) {
      setRelationError(err.message || 'Gagal memutuskan relasi antar-lead.');
    } finally {
      setUnlinking(false);
    }
  };

  // Handle new follow-up
  const handleAddFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim() || !lead) {
      setFollowUpError('Catatan tindak lanjut wajib diisi');
      return;
    }

    setSavingFollowUp(true);
    setFollowUpError(null);

    try {
      await fetchApi(`/api/leads/${lead.id}/follow-ups`, {
        method: 'POST',
        body: JSON.stringify({
          activityType,
          note: note.trim(),
          nextAction: nextAction.trim() || null,
          dueDate: dueDate || null,
          result: result.trim() || null,
        }),
      });

      // Reset form
      setNote('');
      setNextAction('');
      setDueDate('');
      setResult('');
      await loadLeadData();
      onLeadUpdated();
    } catch (err: any) {
      setFollowUpError(err.message || 'Gagal menyimpan catatan tindak lanjut.');
    } finally {
      setSavingFollowUp(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-50 dark:bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
              title="Tutup"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">Detail Informasi Prospek Lead</h2>
                {lead && (
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 shrink-0">
                    {lead.leadNumber || `${lead.id.substring(0, 8)}...`}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 sm:line-clamp-1">
                Pusat data terintegrasi Prospek, Pipeline, Kontak, dan Aktivitas Tindak Lanjut
              </p>
            </div>
          </div>

          <button
            onClick={loadLeadData}
            disabled={loading}
            title="Segarkan"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Segarkan</span>
          </button>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
          {loading && !lead ? (
            <div className="flex flex-col items-center justify-center py-24 text-slate-500 dark:text-slate-400 space-y-3">
              <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs">Memuat detail data lead...</p>
            </div>
          ) : error ? (
            <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-3">
              <div className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                <span>Terjadi Kendala Memuat Data</span>
              </div>
              <p>{error}</p>
              <button
                onClick={loadLeadData}
                className="px-3 py-1.5 bg-rose-100 dark:bg-rose-900/60 hover:bg-rose-200 dark:hover:bg-rose-800 rounded-lg text-rose-800 dark:text-white font-medium cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : lead ? (
            <>
              {/* TOP STATUS CARDS */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Closing Status & Booked Value */}
                <div className={`p-4 rounded-xl border flex flex-col justify-between ${
                  lead.isClosedWon 
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200' 
                    : 'bg-slate-50 dark:bg-slate-800/40 border-slate-300 dark:border-slate-700/80 text-slate-700 dark:text-slate-300'
                }`}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400">Status Closing</span>
                    {lead.isClosedWon ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40">
                        Closing Berhasil
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                        Belum Closing
                      </span>
                    )}
                  </div>
                  <div className="mt-2">
                    <div className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                      Rp {Number(lead.bookedValue || 0).toLocaleString('id-ID')}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {lead.validBookingCount > 0 
                        ? `${lead.validBookingCount} Booking Valid Terkonfirmasi` 
                        : 'Belum ada transaksi booking valid'}
                    </p>
                  </div>
                </div>

                {/* Response SLA Status */}
                <div className="p-4 rounded-xl border bg-slate-50 dark:bg-slate-800/40 border-slate-300 dark:border-slate-700/80 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400">Status Kecepatan Respon</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${
                      lead.slaStatus === 'ON_TIME'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                        : lead.slaStatus === 'DUE_SOON'
                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                        : 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40'
                    }`}>
                      {formatSlaStatus(lead.slaStatus)}
                    </span>
                  </div>
                  <div className="mt-2">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {lead.firstResponseAt 
                        ? `Respon Awal: ${new Date(lead.firstResponseAt).toLocaleString('id-ID')}` 
                        : 'Belum Direspon'}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Umur Lead: {lead.ageHours || 0} Jam ({lead.ageMinutes || 0} Menit)
                    </p>
                  </div>
                </div>

                {/* Attribution & Origin */}
                <div className="p-4 rounded-xl border bg-slate-50 dark:bg-slate-800/40 border-slate-300 dark:border-slate-700/80 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400">Asal Atribusi</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${
                      lead.originType === 'DIGITAL_MARKETING'
                        ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                        : lead.originType === 'MARKETING_SELF_SOURCED'
                        ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40'
                        : 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-700 dark:text-slate-300 dark:border-slate-600'
                    }`}>
                      {formatOriginType(lead.originType)}
                    </span>
                  </div>
                  <div className="mt-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {lead.source?.name || lead.sourceName}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Dibuat oleh: {lead.creator?.name || lead.creatorName || '-'}
                    </p>
                  </div>
                </div>
              </div>

              {/* 1. PIPELINE STAGES PROGRESSION (LEAD -> PELUANG -> PENAWARAN -> NEGOSIASI) */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-start sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Tahapan Pipeline Penjualan
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {canUpdateStage
                        ? 'Tahap resmi 4 langkah. Status Closing Berhasil terbentuk otomatis setelah booking terbit dan tidak dipilih manual.'
                        : 'Mode baca — perubahan tahapan pipeline hanya dapat dilakukan oleh Marketing yang menangani atau Master Admin.'}
                    </p>
                  </div>
                  <div className="text-left sm:text-right shrink-0 space-y-1">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Tahap Saat Ini:</span>
                    <span className="inline-flex items-center text-xs font-bold text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800">
                      {formatPipelineStage(lead.stage)}
                    </span>
                  </div>
                </div>

                {stageError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                    {stageError}
                  </div>
                )}

                {/* Interactive Visual Stepper */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                  {PIPELINE_STEPS.map((step, idx) => {
                    const isCurrent = lead.stage === step.code;
                    const stageIndexMap: Record<string, number> = { LEAD: 0, PELUANG: 1, PENAWARAN: 2, NEGOSIASI: 3 };
                    const currentIdx = stageIndexMap[lead.stage] ?? 0;
                    const isPassed = currentIdx > idx;
                    const isStageInteractive = canUpdateStage && !lead.isClosedWon && !updatingStage;

                    return (
                      <button
                        key={step.code}
                        type="button"
                        onClick={() => {
                          if (canUpdateStage && !lead.isClosedWon && step.code !== lead.stage) {
                            setStageError(null);
                            setStageToConfirm(step.code);
                          }
                        }}
                        disabled={!isStageInteractive}
                        className={`p-3 rounded-xl border text-left transition relative ${
                          isStageInteractive ? 'cursor-pointer' : 'cursor-default'
                        } ${
                          isCurrent
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 shadow-md shadow-blue-500/10 ring-1 ring-blue-500'
                            : isPassed
                            ? `bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 ${isStageInteractive ? 'hover:border-slate-500' : ''}`
                            : `bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 ${isStageInteractive ? 'hover:border-slate-300 dark:hover:border-slate-700' : ''}`
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className={`text-[11px] font-bold ${isCurrent ? 'text-blue-700 dark:text-blue-300' : 'text-slate-700 dark:text-slate-300'}`}>
                            {step.label}
                          </span>
                          {isPassed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : isCurrent ? (
                            <Circle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 fill-blue-400" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-slate-600" />
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1">{step.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Confirm Stage Transition Modal Dialog */}
                {stageToConfirm && (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-800/80 text-amber-800 dark:text-amber-200 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in duration-150">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <div>
                        <span className="font-bold">Konfirmasi Pembaruan Tahap:</span> Ubah tahapan dari{' '}
                        <span className="font-semibold underline">{formatPipelineStage(lead.stage)}</span> ke{' '}
                        <span className="font-bold text-slate-900 dark:text-white underline">{formatPipelineStage(stageToConfirm)}</span>?
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => setStageToConfirm(null)}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      >
                        Batal
                      </button>
                      <button
                        onClick={handleConfirmStageChange}
                        disabled={updatingStage}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 font-bold text-white shadow"
                      >
                        {updatingStage ? 'Menyimpan...' : 'Ya, Ubah Tahap'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. CUSTOMER & CONTACT INFORMATION */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <User className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Profil Kontak Pelanggan</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShowAiDraftHelper((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-600 hover:text-white transition cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{showAiDraftHelper ? 'Tutup Draf AI' : 'Buat Draf Pesan AI'}</span>
                    </button>
                    {lead.customer?.whatsapp && (
                      <a
                        href={`https://wa.me/${normalizeWhatsApp(lead.customer.whatsapp)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-600/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600 hover:text-slate-900 dark:hover:text-white transition whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Chat WhatsApp ({lead.customer.whatsapp})</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Nama Kontak:</span>
                    <span className="font-semibold text-slate-900 dark:text-white text-sm">
                      {lead.customer?.contactName || lead.customerName}
                    </span>
                    {lead.registeredName && (
                      <div className="mt-1 text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                        Nama Pendaftar Dokumen: <span className="font-semibold">{lead.registeredName}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Perusahaan / Instansi:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {lead.customer?.companyName || lead.customerCompany || '- (Perorangan)'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Email:</span>
                    <span className="text-slate-700 dark:text-slate-300 font-mono break-all">
                      {lead.customer?.email || lead.customerEmail || '-'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Segmen / Tipe:</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                      {formatCustomerType(lead.customer?.customerType || 'INDIVIDUAL')}
                    </span>
                  </div>

                  {lead.customer?.address && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 dark:text-slate-400 block mb-1">Alamat Domisili:</span>
                      <span className="text-slate-700 dark:text-slate-300">
                        {lead.customer.address} {lead.customer.city ? `, ${lead.customer.city}` : ''}
                      </span>
                    </div>
                  )}
                </div>

                <div ref={aiDraftSectionRef}>
                  <MessageDraftHelper
                    targetType="lead"
                    targetId={lead.id}
                    customerWhatsapp={lead.customer?.whatsapp}
                    isOpen={showAiDraftHelper}
                    onToggleOpen={setShowAiDraftHelper}
                    defaultScenario={
                      lead.stage === 'NEGOSIASI'
                        ? 'NEGOTIATION'
                        : lead.stage === 'PENAWARAN'
                        ? 'OFFER'
                        : 'FOLLOW_UP'
                    }
                    onApplyDraft={
                      canCreateFollowUp
                        ? (draftText) => {
                            setNote(draftText);
                            window.setTimeout(() => {
                              followUpNoteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              followUpNoteRef.current?.focus();
                            }, 60);
                          }
                        : undefined
                    }
                    applyLabel="Isi ke Catatan Tindak Lanjut"
                  />
                </div>
              </div>

              {/* 3. COMMERCIAL NEED & SERVICE OVERVIEW */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>Layanan &amp; Kebutuhan Prospek</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-xs font-bold bg-indigo-50 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
                    {formatServiceCode(lead.service?.code || lead.serviceCode, lead.service?.name || lead.serviceName)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Estimasi Budget:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {lead.budget ? `Rp ${Number(lead.budget).toLocaleString('id-ID')}` : '-'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Rencana Tanggal Pakai:</span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {lead.serviceDate ? new Date(lead.serviceDate).toLocaleDateString('id-ID') : '-'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Prioritas Lead:</span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                      lead.priority === 'URGENT'
                        ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                        : lead.priority === 'HIGH'
                        ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}>
                      {formatPriority(lead.priority)}
                    </span>
                  </div>

                  <div className="sm:col-span-3">
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">Deskripsi Kebutuhan:</span>
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {lead.needDescription || 'Tidak ada catatan kebutuhan khusus.'}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. ASSIGNMENT & REASSIGNMENT SECTION */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Penugasan Marketer</span>
                  </div>

                  {canAssign && (
                    <button
                      type="button"
                      onClick={() => setShowAssignModal(true)}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-blue-600/20 text-blue-700 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-600 hover:text-white transition cursor-pointer"
                    >
                      {lead.assignedTo ? 'Alihkan Penugasan' : 'Tugaskan Marketer'}
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Marketer yang Menangani (Lead Owner):</span>
                      <div className="font-semibold text-slate-900 dark:text-white text-sm mt-0.5">
                        {lead.assignee?.name || lead.assigneeName || (
                          <span className="text-amber-600 dark:text-amber-400 italic">Belum Ditugaskan</span>
                        )}
                      </div>
                      {lead.assignedAt && (
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          Ditugaskan sejak: {new Date(lead.assignedAt).toLocaleString('id-ID')}
                        </span>
                      )}
                    </div>

                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Lead Owner Awal (Tercatat Permanen):</span>
                      <div className="font-semibold text-slate-800 dark:text-slate-200 text-sm mt-0.5">
                        {lead.initialOwner?.name || lead.initialOwnerName || lead.assignee?.name || lead.assigneeName || (
                          <span className="text-slate-400 italic">Belum Ditetapkan</span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Dipertahankan untuk riwayat inquiry
                      </span>
                    </div>
                  </div>

                  {lead.originType === 'MARKETING_SELF_SOURCED' && (
                    <div className="p-2.5 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 text-purple-700 dark:text-purple-300 text-[11px] flex items-center gap-2 max-w-md">
                      <ShieldAlert className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                      <span>
                        Prospek Mandiri ini bersifat pribadi: hanya terlihat oleh Anda, dikecualikan dari laporan perusahaan, dan dicatat khusus ke halaman Performa Pribadi.
                      </span>
                    </div>
                  )}
                </div>

                {/* Assignment History if any */}
                {lead.reassignments && lead.reassignments.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-2">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-slate-500" />
                      Riwayat Alokasi Marketer ({lead.reassignments.length})
                    </span>
                    <div className="space-y-1.5">
                      {lead.reassignments.map((r) => (
                        <div key={r.id} className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                          <div className="min-w-0 break-words">
                            <span className="text-slate-500 dark:text-slate-400">{r.previousAssigneeName || 'Belum Ditugaskan'}</span>
                            <span className="mx-1.5 text-slate-500">→</span>
                            <span className="font-bold text-slate-900 dark:text-white">{r.newAssigneeName}</span>
                            <span className="ml-2 text-slate-500 dark:text-slate-400 italic">"{r.reason}"</span>
                          </div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono shrink-0">
                            {new Date(r.createdAt).toLocaleDateString('id-ID')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 5. BOOKINGS & CLOSING EVIDENCE */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Riwayat Booking Terkait Lead Ini ({lead.bookings?.length || 0})</span>
                  </div>
                  {canCreateBooking && (
                    <button
                      type="button"
                      onClick={() => setShowCreateBookingModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white shadow-sm shadow-blue-600/20 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Buat Booking Baru</span>
                    </button>
                  )}
                </div>

                {/* Closing Attribution Summary Bar */}
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Closing Owner Utama:</span>
                    <span className={`font-bold flex items-center gap-1.5 mt-0.5 ${
                      (lead.closingOwner?.name || lead.closingOwnerName)
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400 italic font-normal'
                    }`}>
                      <Award className="w-3.5 h-3.5 shrink-0" />
                      <span>{lead.closingOwner?.name || lead.closingOwnerName || 'Kosong (Belum Closing)'}</span>
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Status Atribusi Closing:</span>
                    <span className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold border ${
                      lead.closingAttributionStatus === 'SPECIAL_PENDING'
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        : lead.closingAttributionStatus === 'UNATTRIBUTED' || !lead.closingAttributionStatus
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    }`}>
                      {formatClosingAttributionStatus(lead.closingAttributionStatus || 'UNATTRIBUTED')}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">ID Transaksi Utama:</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5 block">
                      {lead.primaryBookingNumber || '-'}
                    </span>
                  </div>

                  {lead.attributionNotes && (
                    <div className="sm:col-span-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="text-slate-500 dark:text-slate-400 font-semibold">Catatan Atribusi: </span>
                      <span>{lead.attributionNotes}</span>
                    </div>
                  )}
                </div>

                {(!lead.bookings || lead.bookings.length === 0) ? (
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 text-center text-slate-500 dark:text-slate-400 text-xs">
                    Belum ada dokumen booking yang dibuat untuk prospek lead ini.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {lead.bookings.map((b) => (
                      <div
                        key={b.id}
                        onClick={() => {
                          setSelectedBookingId(b.id);
                          setShowBookingDetailDrawer(true);
                        }}
                        className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs cursor-pointer hover:border-slate-400 dark:hover:border-slate-600 transition ${
                          b.status === 'CANCELLED'
                            ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40 text-slate-500 dark:text-slate-400'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-slate-900 dark:text-white hover:text-blue-400 transition">
                              {b.bookingNumber}
                            </span>
                            <span className={`px-2 py-0.2 rounded text-[10px] font-bold ${
                              b.status === 'CONFIRMED' || b.status === 'COMPLETED'
                                ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : b.status === 'CANCELLED'
                                ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}>
                              {formatBookingStatus(b.status)}
                            </span>
                            {b.closingOwnerName && (
                              <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold">
                                Closing Owner: {b.closingOwnerName}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Tgl Booking: {new Date(b.bookingDate).toLocaleDateString('id-ID')} | Layanan: {new Date(b.serviceDate).toLocaleDateString('id-ID')}
                            {b.registeredName ? ` | Pendaftar: ${b.registeredName}` : ''}
                          </p>
                          {b.cancellationReason && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 italic">Dibatalkan: {b.cancellationReason}</p>
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span className="font-bold text-sm text-emerald-600 dark:text-emerald-400 font-mono">
                            Rp {Number(b.bookedValue || 0).toLocaleString('id-ID')}
                          </span>
                          <span className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white">
                            Detail
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 5b. RELASI ANTAR-LEAD (RELATED LEADS - hidden for private self-sourced leads) */}
              {lead.originType !== 'MARKETING_SELF_SOURCED' && (
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      <Link2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>Relasi Antar-Lead ({lead.relatedLeads?.length || 0})</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Menghubungkan riwayat inquiry pelanggan tanpa menggabungkan Lead Owner maupun menghitung revenue ganda.
                    </p>
                  </div>
                  {canManageRelations && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualSearchQuery('');
                        setSelectedManualTargetId('');
                        setManualRelationReason('');
                        setShowManualLinkModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 hover:bg-indigo-600 hover:text-white transition cursor-pointer self-start sm:self-auto"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Hubungkan Manual</span>
                    </button>
                  )}
                </div>

                {relationNotice && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{relationNotice}</span>
                  </div>
                )}

                {relationError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{relationError}</span>
                  </div>
                )}

                {/* Confirmed Related Leads */}
                {lead.relatedLeads && lead.relatedLeads.length > 0 ? (
                  <div className="space-y-2">
                    {lead.relatedLeads.map((rel) => {
                      const canOpenRel = Boolean(onOpenLead) && (perms.includes('lead:view_all') || rel.assignedTo === profile.id);
                      return (
                      <div
                        key={rel.id}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div
                          className={`space-y-1 flex-1 min-w-0 ${canOpenRel ? 'cursor-pointer' : ''}`}
                          onClick={() => {
                            if (canOpenRel) onOpenLead?.(rel.id);
                          }}
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-mono font-bold text-blue-600 dark:text-blue-400 ${canOpenRel ? 'hover:underline' : ''}`}>
                              {rel.leadNumber || rel.id.slice(0, 8)}
                            </span>
                            {!canOpenRel && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                Dikelola marketer lain
                              </span>
                            )}
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {rel.customerName}
                            </span>
                            {rel.relationType && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                {formatLeadRelationType(rel.relationType)}
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              rel.isClosedWon
                                ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}>
                              {rel.isClosedWon ? 'Closing' : formatPipelineStage(rel.stage)}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span>{rel.serviceName}</span>
                            <span>•</span>
                            <span>Lead Owner: <strong className="text-slate-700 dark:text-slate-200">{rel.assigneeName || 'Belum Ditugaskan'}</strong></span>
                            <span>•</span>
                            <span>Closing Owner: <strong className="text-emerald-700 dark:text-emerald-400">{rel.closingOwnerName || 'Kosong'}</strong></span>
                            {rel.registeredName && rel.registeredName !== rel.customerName && (
                              <>
                                <span>•</span>
                                <span>Pendaftar: {rel.registeredName}</span>
                              </>
                            )}
                          </div>

                          {rel.relationReason && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 italic">
                              Alasan relasi: {rel.relationReason}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right mr-1">
                            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">
                              Rp {Number(rel.bookedValue || 0).toLocaleString('id-ID')}
                            </span>
                            <span className="text-[9px] text-slate-400 dark:text-slate-500">
                              Milik transaksi terkait
                            </span>
                          </div>
                          {canManageRelations && (
                            <button
                              type="button"
                              onClick={() => {
                                setUnlinkTarget({ id: rel.id, leadNumber: rel.leadNumber || rel.id.slice(0, 8) });
                                setUnlinkReason('');
                              }}
                              title="Putuskan Relasi Lead"
                              className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition cursor-pointer"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 text-center text-slate-500 dark:text-slate-400 text-xs">
                    Belum ada relasi antar-lead yang ditautkan pada lead ini.
                  </div>
                )}

                {/* Suggested Unlinked Candidates */}
                {lead.relationCandidates && lead.relationCandidates.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Kandidat Lead dengan Identitas / Perusahaan Serupa ({lead.relationCandidates.length})</span>
                    </span>
                    <div className="space-y-1.5">
                      {lead.relationCandidates.map((cand) => (
                        <div
                          key={cand.id}
                          className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                onClick={() => onOpenLead?.(cand.id)}
                                className={`font-mono font-bold text-slate-900 dark:text-white ${onOpenLead ? 'hover:text-blue-600 cursor-pointer hover:underline' : ''}`}
                              >
                                {cand.leadNumber || cand.id.slice(0, 8)}
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">{cand.customerName}</span>
                              {cand.matchReason && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[10px] font-semibold">
                                  {formatLeadRelationType(cand.matchReason)}
                                </span>
                              )}
                            </div>
                            <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                              {cand.serviceName} • Lead Owner: <strong>{cand.assigneeName || 'Belum Ditugaskan'}</strong>
                              {cand.closingOwnerName ? ` • Closing: ${cand.closingOwnerName}` : ''}
                            </div>
                          </div>

                          {canManageRelations && (
                            <button
                              type="button"
                              disabled={linkingRelationId === cand.id}
                              onClick={() =>
                                handleLinkRelation(
                                  cand.id,
                                  cand.matchReason || 'SAME_CUSTOMER_NAME',
                                  `Dikonfirmasi dari kemiripan ${formatLeadRelationType(cand.matchReason)}`
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                            >
                              {linkingRelationId === cand.id ? 'Menghubungkan...' : 'Konfirmasi & Hubungkan'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* 6. FOLLOW-UP ACTIVITIES & LOG */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Aktivitas Tindak Lanjut ({followUps.length})</span>
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Waktu respon awal tercatat otomatis
                  </span>
                </div>

                {/* Form to Add Follow-up (Only for roles with lead:follow_up_create) */}
                {canCreateFollowUp ? (
                  <form onSubmit={handleAddFollowUp} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">Catat Tindak Lanjut Baru</span>

                    {followUpError && (
                      <div className="p-2 rounded bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                        {followUpError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Kanal Aktivitas</label>
                        <select
                          value={activityType}
                          onChange={(e) => setActivityType(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        >
                          <option value="WHATSAPP">WhatsApp</option>
                          <option value="CALL">Telepon</option>
                          <option value="EMAIL">Email</option>
                          <option value="MEETING">Pertemuan Langsung</option>
                          <option value="QUOTATION">Kirim Penawaran (SPH)</option>
                          <option value="VISIT">Kunjungan / Survei</option>
                          <option value="OTHER">Lainnya</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Rencana Tindak Lanjut</label>
                        <input
                          type="text"
                          value={nextAction}
                          onChange={(e) => setNextAction(e.target.value)}
                          placeholder="Contoh: Kirim penawaran harga revisi"
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Tenggat Waktu Tindak Lanjut</label>
                        <input
                          type="date"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                          Catatan Percakapan / Hasil Tindak Lanjut <span className="text-rose-600 dark:text-rose-400">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setShowAiDraftHelper(true);
                            window.setTimeout(() => {
                              aiDraftSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }, 60);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Buat Draf Pesan AI</span>
                        </button>
                      </div>
                      <textarea
                        ref={followUpNoteRef}
                        rows={2}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Tuliskan poin hasil komunikasi dengan pelanggan secara terperinci..."
                        required
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={savingFollowUp}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white shadow transition disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{savingFollowUp ? 'Menyimpan...' : 'Simpan Catatan Tindak Lanjut'}</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    Mode baca — pencatatan aktivitas tindak lanjut hanya dapat dilakukan oleh Marketing yang menangani lead atau Master Admin.
                  </div>
                )}

                {/* Follow-up Timeline */}
                <div className="space-y-3 pt-2">
                  {followUps.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 text-center text-slate-500 dark:text-slate-400 text-xs">
                      Belum ada catatan aktivitas tindak lanjut. Buat tindak lanjut pertama untuk merekam waktu respon awal.
                    </div>
                  ) : (
                    followUps.map((fu) => (
                      <div key={fu.id} className="p-3.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
                              {formatFollowUpType(fu.activityType)}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white truncate">{fu.authorName}</span>
                          </div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono shrink-0">
                            {new Date(fu.createdAt).toLocaleString('id-ID')}
                          </span>
                        </div>

                        <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
                          {fu.note}
                        </p>

                        {(fu.nextAction || fu.dueDate) && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {fu.nextAction && (
                              <div className="break-words">
                                <span className="text-slate-500">Tindak Lanjut Berikutnya:</span>{' '}
                                <span className="text-slate-700 dark:text-slate-300 font-medium">{fu.nextAction}</span>
                              </div>
                            )}
                            {fu.dueDate && (
                              <div>
                                <span className="text-slate-500">Target:</span>{' '}
                                <span className="text-amber-600 dark:text-amber-400 font-mono">
                                  {new Date(fu.dueDate).toLocaleDateString('id-ID')}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* 7. RIWAYAT PERUBAHAN DATA */}
              <EntityAuditTimeline
                events={lead.auditTimeline || []}
                userNamesMap={(() => {
                  const map: Record<string, string> = {};
                  if (lead.assignee?.id && lead.assignee?.name) map[lead.assignee.id] = lead.assignee.name;
                  if (lead.initialOwner?.id && lead.initialOwner?.name) map[lead.initialOwner.id] = lead.initialOwner.name;
                  if (lead.closingOwner?.id && lead.closingOwner?.name) map[lead.closingOwner.id] = lead.closingOwner.name;
                  if (lead.creator?.id && lead.creator?.name) map[lead.creator.id] = lead.creator.name;
                  (lead.bookings || []).forEach((b) => {
                    if (b.closingOwnerId && b.closingOwnerName) map[b.closingOwnerId] = b.closingOwnerName;
                    if (b.coContributorId && b.coContributorName) map[b.coContributorId] = b.coContributorName;
                  });
                  (lead.reassignments || []).forEach((r) => {
                    if (r.previousAssigneeId && r.previousAssigneeName) {
                      map[r.previousAssigneeId] = r.previousAssigneeName;
                    }
                    if (r.newAssigneeId && r.newAssigneeName) {
                      map[r.newAssigneeId] = r.newAssigneeName;
                    }
                  });
                  return map;
                })()}
                emptyText="Belum ada log perubahan tambahan pada lead ini."
              />
            </>
          ) : null}
        </div>

        {/* REASSIGNMENT MODAL */}
        {showAssignModal && lead && (
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
            <div className="w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Alokasikan / Alihkan Marketer</h3>
                <button
                  type="button"
                  onClick={() => setShowAssignModal(false)}
                  className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {assignError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
                  {assignError}
                </div>
              )}

              <form onSubmit={handleAssignSubmit} className="space-y-4 text-xs">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Pilih Marketer Tujuan <span className="text-rose-600 dark:text-rose-400">*</span></label>
                  <select
                    value={selectedAssigneeId}
                    onChange={(e) => setSelectedAssigneeId(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="">-- Pilih Marketer Aktif --</option>
                    {[...marketersList]
                      .sort((a, b) => {
                        const svcCode = lead.service?.code || lead.serviceCode;
                        const aMatch = doesSpecialistMatchService(a, svcCode) ? 0 : 1;
                        const bMatch = doesSpecialistMatchService(b, svcCode) ? 0 : 1;
                        return aMatch - bMatch || a.name.localeCompare(b.name, 'id');
                      })
                      .map((m) => {
                        const svcCode = lead.service?.code || lead.serviceCode;
                        const isMatch = doesSpecialistMatchService(m, svcCode);
                        const divLabel = m.department || m.jobTitle;
                        return (
                          <option key={m.id} value={m.id}>
                            {m.name}
                            {divLabel ? ` — ${divLabel}` : ''}
                            {isMatch ? ' [Sesuai Layanan]' : ''}
                          </option>
                        );
                      })}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Alasan Pengalihan Penugasan</label>
                  <textarea
                    rows={2}
                    value={reassignReason}
                    onChange={(e) => setReassignReason(e.target.value)}
                    placeholder="Contoh: Penyesuaian beban kerja tim marketing / permintaan pelanggan"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAssignModal(false)}
                    className="px-3.5 py-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={assigning || !selectedAssigneeId}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow disabled:opacity-50"
                  >
                    {assigning ? 'Menyimpan...' : 'Simpan Penugasan'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MANUAL LINK RELATION MODAL */}
        {showManualLinkModal && lead && (
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
            <div className="w-full max-w-lg my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Hubungkan Relasi Antar-Lead</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tautkan {lead.leadNumber || 'lead ini'} dengan lead lain untuk penelusuran riwayat pelanggan
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowManualLinkModal(false)}
                  className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Cari Lead Tujuan</label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={manualSearchQuery}
                      onChange={(e) => setManualSearchQuery(e.target.value)}
                      placeholder="Ketik nomor lead (HG-...), nama kontak, nama pendaftar, atau perusahaan..."
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="max-h-44 overflow-y-auto space-y-1.5 border border-slate-200 dark:border-slate-800 rounded-xl p-2 bg-slate-50/70 dark:bg-slate-950/50">
                  {manualSearchLoading ? (
                    <div className="py-4 text-center text-slate-500 dark:text-slate-400">Mencari lead...</div>
                  ) : manualSearchResults.length === 0 ? (
                    <div className="py-4 text-center text-slate-500 dark:text-slate-400">Tidak ada lead lain yang cocok.</div>
                  ) : (
                    manualSearchResults.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => setSelectedManualTargetId(cand.id)}
                        className={`w-full text-left p-2.5 rounded-lg border transition cursor-pointer ${
                          selectedManualTargetId === cand.id
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-mono font-bold text-slate-900 dark:text-white break-words">
                            {cand.leadNumber || cand.id.slice(0, 8)} — {cand.customerName}
                          </span>
                          <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                            {cand.isClosedWon ? `Rp ${Number(cand.bookedValue || 0).toLocaleString('id-ID')}` : 'Belum Closing'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {cand.serviceName} • Lead Owner: {cand.assigneeName || 'Belum Ditugaskan'}
                          {cand.closingOwnerName ? ` • Closing Owner: ${cand.closingOwnerName}` : ''}
                        </div>
                      </button>
                    ))
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Jenis Relasi</label>
                  <select
                    value={manualRelationType}
                    onChange={(e) => setManualRelationType(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="SAME_CUSTOMER_NAME">Nama Pendaftar / Kontak Sama</option>
                    <option value="SAME_CUSTOMER">Pelanggan Sama</option>
                    <option value="SAME_COMPANY">Perusahaan Sama</option>
                    <option value="SHARED_OPPORTUNITY">Peluang Transaksi Terkait</option>
                    <option value="MANUAL_LINK">Tautan Manual Admin</option>
                    <option value="OTHER">Lainnya</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Alasan / Catatan Penautan</label>
                  <textarea
                    rows={2}
                    value={manualRelationReason}
                    onChange={(e) => setManualRelationReason(e.target.value)}
                    placeholder="Contoh: Pelanggan menggunakan nama yang sama dengan inquiry sebelumnya, transaksi diproses di lead Ageng"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowManualLinkModal(false)}
                  className="px-3.5 py-2 rounded-xl text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!selectedManualTargetId || Boolean(linkingRelationId)}
                  onClick={() =>
                    selectedManualTargetId &&
                    handleLinkRelation(selectedManualTargetId, manualRelationType, manualRelationReason)
                  }
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-semibold shadow disabled:opacity-50 cursor-pointer"
                >
                  {linkingRelationId ? 'Menghubungkan...' : 'Hubungkan Lead'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* UNLINK RELATION MODAL */}
        {unlinkTarget && lead && (
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
            <div className="w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Putuskan Relasi Antar-Lead</h3>
                <button
                  type="button"
                  onClick={() => setUnlinkTarget(null)}
                  className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleConfirmUnlink} className="space-y-4 text-xs">
                <p className="text-slate-600 dark:text-slate-300">
                  Putuskan relasi antara <strong>{lead.leadNumber}</strong> dan <strong>{unlinkTarget.leadNumber}</strong>?
                  Riwayat transaksi dan atribusi masing-masing lead tidak akan terhapus.
                </p>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Alasan Pemutusan Relasi</label>
                  <textarea
                    rows={2}
                    required
                    value={unlinkReason}
                    onChange={(e) => setUnlinkReason(e.target.value)}
                    placeholder="Contoh: Ternyata bukan pelanggan atau transaksi yang sama"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setUnlinkTarget(null)}
                    className="px-3.5 py-2 rounded-xl text-slate-500 dark:text-slate-400"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={unlinking}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {unlinking ? 'Memproses...' : 'Putuskan Relasi'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Create Booking Modal */}
        {showCreateBookingModal && lead && (
          <CreateBookingModal
            isOpen={showCreateBookingModal}
            onClose={() => setShowCreateBookingModal(false)}
            onSuccess={async () => {
              await loadLeadData();
              onLeadUpdated();
            }}
            profile={profile}
            initialLeadId={lead.id}
            initialLead={{
              id: lead.id,
              customerName: lead.customerName,
              registeredName: lead.registeredName,
              customerCompany: lead.customerCompany,
              customerWhatsapp: lead.customerWhatsapp,
              serviceName: lead.serviceName,
              serviceCode: lead.serviceCode,
              serviceDate: lead.serviceDate,
              budget: lead.budget,
              assignedTo: lead.assignedTo,
              assigneeName: lead.assignee?.name || lead.assigneeName,
              originType: lead.originType,
            }}
          />
        )}

        {/* Booking Detail Drawer */}
        {showBookingDetailDrawer && selectedBookingId && (
          <BookingDetailDrawer
            bookingId={selectedBookingId}
            isOpen={showBookingDetailDrawer}
            onClose={() => {
              setShowBookingDetailDrawer(false);
              setSelectedBookingId(null);
            }}
            onBookingUpdated={async () => {
              await loadLeadData();
              onLeadUpdated();
            }}
            onViewLead={(targetLeadId) => {
              setShowBookingDetailDrawer(false);
              setSelectedBookingId(null);
              if (targetLeadId !== lead?.id) {
                onOpenLead?.(targetLeadId);
              }
            }}
            profile={profile}
          />
        )}
      </div>
    </div>
  );
};
