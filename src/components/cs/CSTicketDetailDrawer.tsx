// src/components/cs/CSTicketDetailDrawer.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { fetchApi } from '../../lib/api.ts';
import { 
  AuthProfile, 
  CSTicketDetail, 
  CSTicketStatus, 
  CSTicketPriority,
  MasterUser,
} from '../../types.ts';
import { formatCSCategory, formatAuditAction, formatServiceCode, doesSpecialistMatchService } from '../../lib/labels.ts';
import { MessageDraftHelper } from '../ai/MessageDraftHelper.tsx';
import { 
  X, 
  Headphones, 
  User, 
  Building2, 
  Phone, 
  Mail, 
  MapPin, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  ExternalLink, 
  UserCheck, 
  Tag, 
  Send,
  MessageSquare,
  Lock,
  ArrowRight,
  RotateCcw,
  Check,
  Sparkles
} from 'lucide-react';

interface CSTicketDetailDrawerProps {
  ticketId: string;
  profile: AuthProfile;
  onClose: () => void;
  onUpdated?: () => void;
  onOpenCustomerDetail?: (customerId: string) => void;
}

const STATUS_CONFIG: Record<CSTicketStatus, { label: string; bg: string; text: string; border: string }> = {
  NEW: { label: 'Baru', bg: 'bg-blue-500/10', text: 'text-blue-700 dark:text-blue-400', border: 'border-blue-500/30' },
  ASSIGNED: { label: 'Ditugaskan', bg: 'bg-purple-500/10', text: 'text-purple-700 dark:text-purple-400', border: 'border-purple-500/30' },
  IN_PROGRESS: { label: 'Diproses', bg: 'bg-amber-500/10', text: 'text-amber-700 dark:text-amber-400', border: 'border-amber-500/30' },
  RESOLVED: { label: 'Selesai', bg: 'bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-400', border: 'border-emerald-500/30' },
  CLOSED: { label: 'Ditutup', bg: 'bg-slate-200/70 dark:bg-slate-700/40', text: 'text-slate-700 dark:text-slate-400', border: 'border-slate-300 dark:border-slate-600' },
};

const PRIORITY_CONFIG: Record<string, { label: string; bg: string; text: string; border: string }> = {
  URGENT: { label: 'Mendesak', bg: 'bg-rose-500/15', text: 'text-rose-700 dark:text-rose-400', border: 'border-rose-500/40' },
  HIGH: { label: 'Tinggi', bg: 'bg-orange-500/15', text: 'text-orange-700 dark:text-orange-400', border: 'border-orange-500/40' },
  MEDIUM: { label: 'Sedang', bg: 'bg-amber-500/15', text: 'text-amber-700 dark:text-amber-400', border: 'border-amber-500/40' },
  LOW: { label: 'Rendah', bg: 'bg-slate-200/60 dark:bg-slate-700/30', text: 'text-slate-700 dark:text-slate-400', border: 'border-slate-300 dark:border-slate-700' },
};

const WORKFLOW_STEPS: CSTicketStatus[] = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

export const CSTicketDetailDrawer: React.FC<CSTicketDetailDrawerProps> = ({
  ticketId,
  profile,
  onClose,
  onUpdated,
  onOpenCustomerDetail,
}) => {
  const [ticket, setTicket] = useState<CSTicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Resolution form state
  const [showResolutionForm, setShowResolutionForm] = useState(false);
  const [resolutionText, setResolutionText] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Re-assign state
  const [csOfficers, setCsOfficers] = useState<MasterUser[]>([]);
  const [selectedAssignee, setSelectedAssignee] = useState<string>('');

  // AI Draft Helper state
  const [showAiDraftHelper, setShowAiDraftHelper] = useState(false);
  const [draftDefaultScenario, setDraftDefaultScenario] = useState<string>('EMPATHY_ACK');
  const aiDraftSectionRef = React.useRef<HTMLDivElement | null>(null);

  const canManage = (profile.permissions || []).includes('cs:manage');

  // Fetch Ticket Detail
  const fetchDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi<{ data: CSTicketDetail }>(`/api/cs/tickets/${ticketId}`);
      if (res?.data) {
        setTicket(res.data);
        setSelectedAssignee(res.data.assignedTo || '');
        setResolutionText(res.data.resolution || '');
      } else {
        throw new Error('Tiket tidak ditemukan');
      }
    } catch (err: any) {
      if (err.code === 'FORBIDDEN_CS_VIEW') {
        setError('Akses Dibatasi: Peran Anda tidak memiliki izin untuk membuka tiket Customer Service ini.');
      } else if (err.code === 'TICKET_NOT_FOUND') {
        setError('Tiket Customer Service tidak ditemukan atau sudah dihapus.');
      } else {
        setError(err.message || 'Gagal memuat detail tiket');
      }
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    setShowResolutionForm(false);
    setResolutionText('');
    setActionError(null);
    setShowAiDraftHelper(false);
    fetchDetail();
  }, [fetchDetail]);

  // Fetch CS Officers for assignment dropdown
  useEffect(() => {
    async function loadOfficers() {
      try {
        const csRes = await fetchApi<{ data: MasterUser[] }>('/api/master/users/customer-service');
        if (csRes?.data) {
          setCsOfficers(csRes.data);
        }
      } catch (err) {
        console.warn('Failed to load CS officers list:', err);
      }
    }
    loadOfficers();
  }, []);

  // Update Status / Assignment Handler
  const handleUpdateTicket = async (patchData: {
    status?: CSTicketStatus;
    resolution?: string;
    assignedTo?: string | null;
    priority?: CSTicketPriority;
  }) => {
    setActionError(null);
    setSubmittingAction(true);
    try {
      const res = await fetchApi<{ data: any }>(`/api/cs/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...patchData,
          expectedUpdatedAt: ticket?.updatedAt,
        }),
      });

      if (res?.data) {
        setShowResolutionForm(false);
        fetchDetail();
        if (onUpdated) onUpdated();
      } else {
        throw new Error('Gagal memperbarui status tiket.');
      }
    } catch (err: any) {
      if (err.code === 'CONFLICT_STALE_DATA') {
        setShowResolutionForm(false);
        setActionError(err.message || 'Tiket ini baru saja diperbarui oleh pengguna lain. Data terbaru telah dimuat ulang.');
        fetchDetail();
        if (onUpdated) onUpdated();
      } else if (err.code === 'RESOLUTION_REQUIRED') {
        setActionError('Catatan solusi wajib diisi untuk menyelesaikan tiket.');
      } else {
        setActionError(err.message || 'Terjadi kesalahan saat memperbarui tiket.');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const formatDate = (isoString?: string | null) => {
    if (!isoString) return '-';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const cleanWA = ticket?.customerWhatsapp ? ticket.customerWhatsapp.replace(/\D/g, '') : '';
  const waLink = cleanWA ? `https://wa.me/${cleanWA.startsWith('0') ? '62' + cleanWA.slice(1) : cleanWA}` : null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        id="cs-ticket-detail-drawer"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-200 animate-in slide-in-from-right duration-300"
      >
        {/* Top Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-sm sm:text-base text-slate-900 dark:text-white tracking-tight truncate">
                  {ticket?.ticketNumber || 'Detail Tiket CS'}
                </span>
                {ticket && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${STATUS_CONFIG[ticket.status]?.bg} ${STATUS_CONFIG[ticket.status]?.text} ${STATUS_CONFIG[ticket.status]?.border}`}>
                    {STATUS_CONFIG[ticket.status]?.label || ticket.status}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {ticket ? `${formatServiceCode(ticket.serviceCode, ticket.serviceName)} • Kategori: ${formatCSCategory(ticket.category)}` : 'Memuat data...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchDetail}
              disabled={loading}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              title="Segarkan"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              id="close-cs-drawer-btn"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 sm:space-y-6 text-xs">
          {loading ? (
            <div className="p-16 flex flex-col items-center justify-center space-y-3 text-slate-500 dark:text-slate-400">
              <RefreshCw className="w-8 h-8 animate-spin text-blue-600 dark:text-blue-400" />
              <p>Memuat informasi detail tiket dari server...</p>
            </div>
          ) : error || !ticket ? (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Gagal Membuka Tiket</div>
                <div>{error || 'Data tiket tidak ditemukan'}</div>
              </div>
            </div>
          ) : (
            <>
              {/* Action Error Banner */}
              {actionError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <span className="font-semibold block">Gagal Memproses Aksi</span>
                    <span>{actionError}</span>
                  </div>
                </div>
              )}

              {/* SECTION 1: STATUS WORKFLOW BAR & ACTIONS */}
              <div className="p-4 rounded-xl bg-slate-100/70 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Alur Status Tiket</span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Status saat ini: <strong className="text-slate-900 dark:text-white">{STATUS_CONFIG[ticket.status]?.label}</strong>
                  </span>
                </div>

                {/* Visual Pipeline Stepper */}
                <div className="overflow-x-auto pb-1">
                  <div className="grid grid-cols-5 gap-1.5 pt-1 text-center font-medium text-[10px] min-w-[300px]">
                  {WORKFLOW_STEPS.map((s, idx) => {
                    const stepIndex = WORKFLOW_STEPS.indexOf(ticket.status);
                    const isPassed = stepIndex >= idx;
                    const isCurrent = ticket.status === s;
                    const stepConf = STATUS_CONFIG[s];

                    return (
                      <div key={s} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full transition ${
                            isCurrent
                              ? 'bg-blue-500 shadow-sm shadow-blue-500/50'
                              : isPassed
                              ? 'bg-emerald-500'
                              : 'bg-slate-200 dark:bg-slate-700'
                          }`}
                        />
                        <span
                          className={`${
                            isCurrent
                              ? 'text-blue-600 dark:text-blue-400 font-bold'
                              : isPassed
                              ? 'text-slate-700 dark:text-slate-300'
                              : 'text-slate-500'
                          }`}
                        >
                          {stepConf.label}
                        </span>
                      </div>
                    );
                  })}
                  </div>
                </div>

                {/* Action Buttons for Normal Flow */}
                {canManage && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex items-center gap-2 flex-wrap">
                    {ticket.status === 'NEW' && (
                      <>
                        <button
                          type="button"
                          id="btn-action-start-progress"
                          disabled={submittingAction}
                          onClick={() => handleUpdateTicket({ status: 'IN_PROGRESS' })}
                          className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Mulai Proses</span>
                        </button>
                      </>
                    )}

                    {ticket.status === 'ASSIGNED' && (
                      <button
                        type="button"
                        id="btn-action-assigned-to-progress"
                        disabled={submittingAction}
                        onClick={() => handleUpdateTicket({ status: 'IN_PROGRESS' })}
                        className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Mulai Proses</span>
                      </button>
                    )}

                    {ticket.status === 'IN_PROGRESS' && !showResolutionForm && (
                      <button
                        type="button"
                        id="btn-action-resolve-ticket"
                        onClick={() => setShowResolutionForm(true)}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Selesaikan Tiket</span>
                      </button>
                    )}

                    {ticket.status === 'RESOLVED' && (
                      <>
                        <button
                          type="button"
                          id="btn-action-close-ticket"
                          disabled={submittingAction}
                          onClick={() => handleUpdateTicket({ status: 'CLOSED' })}
                          className="px-3.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Tutup Tiket</span>
                        </button>
                        <button
                          type="button"
                          id="btn-action-reopen-ticket"
                          disabled={submittingAction}
                          onClick={() => handleUpdateTicket({ status: 'IN_PROGRESS' })}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium border border-slate-300 dark:border-slate-700 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Buka Kembali</span>
                        </button>
                      </>
                    )}

                    {ticket.status === 'CLOSED' && (
                      <button
                        type="button"
                        id="btn-action-reopen-from-closed"
                        disabled={submittingAction}
                        onClick={() => handleUpdateTicket({ status: 'IN_PROGRESS' })}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium border border-slate-300 dark:border-slate-700 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Buka Kembali Tiket</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Resolution Form (Triggered when resolving ticket) */}
                {showResolutionForm && (
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-emerald-500/40 space-y-3 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Selesaikan Tiket (Catat Solusi)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowResolutionForm(false)}
                        className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Catatan solusi <span className="text-rose-600 dark:text-rose-400 font-semibold">*wajib diisi</span> sebelum tiket ditandai sebagai <strong className="text-emerald-600 dark:text-emerald-400">Selesai</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftDefaultScenario('RESOLUTION_UPDATE');
                          setShowAiDraftHelper(true);
                          window.setTimeout(() => {
                            aiDraftSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }, 60);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Buat Draf AI</span>
                      </button>
                    </div>

                    <textarea
                      id="cs-ticket-resolution-input"
                      value={resolutionText}
                      onChange={(e) => setResolutionText(e.target.value)}
                      rows={3}
                      placeholder="Jelaskan tindakan penyelesaian yang telah dilakukan kepada pelanggan..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-emerald-500 transition resize-none"
                    />

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowResolutionForm(false)}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        id="submit-resolution-btn"
                        disabled={submittingAction || !resolutionText.trim()}
                        onClick={() => handleUpdateTicket({ status: 'RESOLVED', resolution: resolutionText.trim() })}
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {submittingAction && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                        <span>Simpan & Selesaikan</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 2: CUSTOMER INFORMATION CARD */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Informasi Pelanggan</span>
                  </span>

                  <div className="flex items-center gap-2 flex-wrap">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftDefaultScenario(
                            ticket.status === 'RESOLVED' || ticket.status === 'CLOSED'
                              ? 'RESOLUTION_UPDATE'
                              : 'EMPATHY_ACK'
                          );
                          setShowAiDraftHelper((prev) => !prev);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-600 hover:text-white transition cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{showAiDraftHelper ? 'Tutup Draf AI' : 'Buat Draf Balasan AI'}</span>
                      </button>
                    )}
                    {onOpenCustomerDetail && (
                      <button
                        type="button"
                        id="open-customer-profile-btn"
                        onClick={() => onOpenCustomerDetail(ticket.customerId)}
                        className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap"
                      >
                        <span>Lihat Profil Lengkap</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="text-slate-500 text-[11px] block">Nama Kontak</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 text-xs break-words">{ticket.customerName}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 text-[11px] block">Perusahaan</span>
                    <span className="text-slate-700 dark:text-slate-300 text-xs break-words">{ticket.customerCompany || 'Perorangan'}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 text-[11px] block">Nomor WhatsApp</span>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold break-all">{ticket.customerWhatsapp}</span>
                      {waLink && (
                        <a
                          href={waLink}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/30 text-[10px] font-semibold transition flex items-center gap-1 whitespace-nowrap"
                        >
                          <MessageSquare className="w-2.5 h-2.5" />
                          <span>Chat WA</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="text-slate-500 text-[11px] block">Telepon / Email</span>
                    <span className="text-slate-700 dark:text-slate-300 text-xs break-all">
                      {ticket.customerPhone || ticket.customerEmail || '-'}
                    </span>
                  </div>

                  {ticket.customerAddress && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 text-[11px] block">Alamat</span>
                      <span className="text-slate-700 dark:text-slate-300 text-xs break-words">
                        {ticket.customerAddress} {ticket.customerCity ? `(${ticket.customerCity})` : ''}
                      </span>
                    </div>
                  )}
                </div>

                {canManage && (
                  <div ref={aiDraftSectionRef}>
                    <MessageDraftHelper
                      targetType="cs_ticket"
                      targetId={ticket.id}
                      customerWhatsapp={ticket.customerWhatsapp}
                      isOpen={showAiDraftHelper}
                      onToggleOpen={setShowAiDraftHelper}
                      defaultScenario={draftDefaultScenario}
                      onApplyDraft={
                        ticket.status === 'IN_PROGRESS'
                          ? (draftText) => {
                              setResolutionText(draftText);
                              setShowResolutionForm(true);
                            }
                          : undefined
                      }
                      applyLabel="Isi ke Catatan Solusi"
                    />
                  </div>
                )}
              </div>

              {/* SECTION 3: TICKET SPECIFICATIONS & CONTENT */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-3">
                <span className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Detail Laporan & Layanan</span>
                </span>

                <div className="space-y-3 pt-1">
                  <div>
                    <span className="text-slate-500 text-[11px] block mb-0.5">Subjek Laporan</span>
                    <h3 className="font-bold text-slate-900 dark:text-white text-sm break-words">{ticket.subject}</h3>
                  </div>

                  <div>
                    <span className="text-slate-500 text-[11px] block mb-1">Deskripsi Masalah</span>
                    <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                      {ticket.description}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                    <div className="min-w-0">
                      <span className="text-slate-500 text-[11px] block">Layanan</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 break-words">
                        {formatServiceCode(ticket.serviceCode, ticket.serviceName)}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="text-slate-500 text-[11px] block">Kategori</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 break-words">{formatCSCategory(ticket.category)}</span>
                    </div>

                    <div className="min-w-0">
                      <span className="text-slate-500 text-[11px] block">Prioritas</span>
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border mt-0.5 ${PRIORITY_CONFIG[ticket.priority]?.bg} ${PRIORITY_CONFIG[ticket.priority]?.text} ${PRIORITY_CONFIG[ticket.priority]?.border}`}>
                        {PRIORITY_CONFIG[ticket.priority]?.label || ticket.priority}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="text-slate-500 text-[11px] block">Dibuat Oleh</span>
                      <span className="text-slate-700 dark:text-slate-300 break-words">{ticket.createdByName || 'Petugas'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 4: ASSIGNMENT MANAGEMENT */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Petugas CS Penanggung Jawab</span>
                  </span>
                  {ticket.assignedToName && (
                    <span className="text-xs text-purple-600 dark:text-purple-400 font-semibold bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 rounded">
                      {ticket.assignedToName}
                    </span>
                  )}
                </div>

                {canManage ? (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <select
                      id="change-assignee-select"
                      value={selectedAssignee}
                      onChange={(e) => setSelectedAssignee(e.target.value)}
                      className="flex-1 min-w-0 px-3 py-2 sm:py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">Belum Ditugaskan</option>
                      {[...csOfficers]
                        .sort((a, b) => {
                          const aMatch = doesSpecialistMatchService(a, ticket.serviceCode) ? 0 : 1;
                          const bMatch = doesSpecialistMatchService(b, ticket.serviceCode) ? 0 : 1;
                          return aMatch - bMatch || a.name.localeCompare(b.name, 'id');
                        })
                        .map((agent) => {
                          const isMatch = doesSpecialistMatchService(agent, ticket.serviceCode);
                          const divLabel = agent.department || agent.jobTitle;
                          return (
                            <option key={agent.id} value={agent.id}>
                              {agent.name}
                              {divLabel ? ` — ${divLabel}` : ''}
                              {isMatch ? ' [Sesuai Layanan]' : ''}
                            </option>
                          );
                        })}
                    </select>
                    <button
                      type="button"
                      id="btn-save-assignee"
                      disabled={submittingAction || selectedAssignee === (ticket.assignedTo || '')}
                      onClick={() => handleUpdateTicket({ assignedTo: selectedAssignee || null })}
                      className="px-3.5 py-2 sm:py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      Tugaskan
                    </button>
                  </div>
                ) : (
                  <div className="text-slate-500 dark:text-slate-400">
                    {ticket.assignedToName ? ticket.assignedToName : 'Belum Ditugaskan'}
                  </div>
                )}
              </div>

              {/* SECTION 5: RESOLUTION (IF RESOLVED OR CLOSED) */}
              {(ticket.resolution || ticket.resolvedAt) && (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-800/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Catatan Solusi</span>
                    </span>
                    {ticket.resolvedAt && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                        Diselesaikan: {formatDate(ticket.resolvedAt)}
                      </span>
                    )}
                  </div>
                  <div className="p-3 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-emerald-900/40 text-emerald-800 dark:text-emerald-200 leading-relaxed whitespace-pre-wrap break-words">
                    {ticket.resolution || 'Tiket telah diselesaikan.'}
                  </div>
                </div>
              )}

              {/* SECTION 6: TIMELINE AKTIVITAS */}
              <div className="space-y-3 pt-2">
                <span className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Timeline Aktivitas Tiket</span>
                </span>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 space-y-3">
                  {/* Creation event */}
                  <div className="flex items-start gap-3 text-[11px]">
                    <div className="w-2 h-2 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                    <div className="flex-1">
                      <div className="text-slate-700 dark:text-slate-300 font-semibold">Tiket Dibuat</div>
                      <div className="text-slate-500">
                        {formatDate(ticket.createdAt)} oleh {ticket.createdByName || 'Petugas'}
                      </div>
                    </div>
                  </div>

                  {/* Dynamic timeline from audit logs */}
                  {ticket.timeline && ticket.timeline.length > 0 && (
                    ticket.timeline.map((item) => (
                      <div key={item.id} className="flex items-start gap-3 text-[11px] pt-2 border-t border-slate-200 dark:border-slate-800/60">
                        <div className="w-2 h-2 rounded-full bg-slate-500 mt-1.5 shrink-0" />
                        <div className="flex-1">
                          <div className="text-slate-700 dark:text-slate-300 font-semibold">
                            {formatAuditAction(item.action)}
                          </div>
                          <div className="text-slate-500">
                            {formatDate(item.createdAt)} oleh {item.userName}
                          </div>
                        </div>
                      </div>
                    ))
                  )}

                  {/* Resolution event if resolved */}
                  {ticket.resolvedAt && (
                    <div className="flex items-start gap-3 text-[11px] pt-2 border-t border-slate-200 dark:border-slate-800/60">
                      <div className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                      <div className="flex-1">
                        <div className="text-emerald-700 dark:text-emerald-300 font-semibold">Tiket Diselesaikan</div>
                        <div className="text-slate-500">{formatDate(ticket.resolvedAt)}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
