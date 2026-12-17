// src/components/ai/MessageDraftHelper.tsx
import React, { useState, useEffect } from 'react';
import { fetchApi } from '../../lib/api.ts';
import {
  Sparkles,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  MessageSquare,
  CornerDownLeft,
  X,
} from 'lucide-react';

interface MessageDraftHelperProps {
  targetType: 'lead' | 'cs_ticket';
  targetId: string;
  customerWhatsapp?: string | null;
  isOpen: boolean;
  onToggleOpen: (open: boolean) => void;
  defaultScenario?: string;
  onApplyDraft?: (draftText: string) => void;
  applyLabel?: string;
}

const LEAD_SCENARIOS = [
  { value: 'FOLLOW_UP', label: 'Follow-up Awal / Konfirmasi' },
  { value: 'OFFER', label: 'Pengantar Penawaran (SPH)' },
  { value: 'NEGOTIATION', label: 'Negosiasi / Dorong Closing' },
  { value: 'SCHEDULE_CONFIRM', label: 'Konfirmasi Jadwal & Armada' },
];

const CS_SCENARIOS = [
  { value: 'EMPATHY_ACK', label: 'Respon Awal & Empati' },
  { value: 'NEED_INFO', label: 'Minta Informasi Tambahan' },
  { value: 'RESOLUTION_UPDATE', label: 'Sampaikan Solusi Tiket' },
];

export const MessageDraftHelper: React.FC<MessageDraftHelperProps> = ({
  targetType,
  targetId,
  customerWhatsapp,
  isOpen,
  onToggleOpen,
  defaultScenario,
  onApplyDraft,
  applyLabel = 'Gunakan Draf',
}) => {
  const scenarioOptions = targetType === 'lead' ? LEAD_SCENARIOS : CS_SCENARIOS;
  const fallbackScenario = scenarioOptions[0].value;

  const [scenario, setScenario] = useState(defaultScenario || fallbackScenario);
  const [channel, setChannel] = useState<'WHATSAPP' | 'EMAIL' | 'QUOTATION'>('WHATSAPP');
  const [tone, setTone] = useState<'FRIENDLY' | 'FORMAL' | 'FIRM'>('FRIENDLY');
  const [customInstruction, setCustomInstruction] = useState('');
  const [draft, setDraft] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraft('');
    setError(null);
    setCopied(false);
    setCustomInstruction('');
    setScenario(defaultScenario || fallbackScenario);
  }, [targetId, defaultScenario, fallbackScenario]);

  const handleGenerate = async () => {
    if (!targetId || generating) return;
    setGenerating(true);
    setError(null);
    setCopied(false);

    try {
      const res = await fetchApi<{
        draft: string;
        channel: string;
        recipientName: string;
        whatsappUrl: string | null;
      }>('/api/ai/draft-message', {
        method: 'POST',
        body: JSON.stringify({
          targetType,
          targetId,
          channel,
          scenario,
          tone,
          customInstruction: customInstruction.trim() || undefined,
        }),
      });
      setDraft(res.draft || '');
    } catch (err: any) {
      setError(err.message || 'Gagal membuat draf pesan AI.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!draft.trim()) return;
    try {
      await navigator.clipboard.writeText(draft.trim());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const cleanWaDigits = customerWhatsapp ? customerWhatsapp.replace(/\D/g, '') : '';
  const normalizedWa = cleanWaDigits
    ? cleanWaDigits.startsWith('0')
      ? `62${cleanWaDigits.slice(1)}`
      : cleanWaDigits
    : '';
  const liveWhatsappHref =
    normalizedWa && /^\d+$/.test(normalizedWa) && draft.trim()
      ? `https://wa.me/${normalizedWa}?text=${encodeURIComponent(draft.trim())}`
      : null;

  if (!isOpen) {
    return null;
  }

  return (
    <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/70 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
            Asisten Buat Draf Pesan AI
          </span>
        </div>
        <button
          type="button"
          onClick={() => onToggleOpen(false)}
          title="Tutup panel draf AI"
          className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div>
          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
            Tujuan Pesan
          </label>
          <select
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
            className="w-full h-9 sm:h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
          >
            {scenarioOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
            Kanal Kirim
          </label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as 'WHATSAPP' | 'EMAIL' | 'QUOTATION')}
            className="w-full h-9 sm:h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
          >
            <option value="WHATSAPP">WhatsApp</option>
            <option value="EMAIL">Email Resmi</option>
            {targetType === 'lead' && <option value="QUOTATION">Pengantar Penawaran (SPH)</option>}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
            Gaya Bahasa
          </label>
          <select
            value={tone}
            onChange={(e) => setTone(e.target.value as 'FRIENDLY' | 'FORMAL' | 'FIRM')}
            className="w-full h-9 sm:h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
          >
            <option value="FRIENDLY">Ramah &amp; Profesional</option>
            <option value="FORMAL">Resmi &amp; Korporat</option>
            <option value="FIRM">Tegas &amp; Ringkas</option>
          </select>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <input
          type="text"
          value={customInstruction}
          onChange={(e) => setCustomInstruction(e.target.value)}
          maxLength={400}
          placeholder="Instruksi tambahan (opsional, mis. tawarkan jadwal survei atau info jam berangkat)..."
          className="flex-1 min-w-0 h-9 sm:h-8 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
        />
        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating}
          className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-8 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          {generating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Menyusun Draf...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>{draft ? 'Buat Ulang Draf' : 'Buat Draf AI'}</span>
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {draft && (
        <div className="space-y-2 pt-1">
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Hasil Draf (dapat disunting sebelum dikirim):
          </label>
          <textarea
            rows={5}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none focus:border-blue-500"
          />

          <div className="flex items-center justify-end gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-medium transition cursor-pointer whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-400">Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Draf</span>
                </>
              )}
            </button>

            {onApplyDraft && (
              <button
                type="button"
                onClick={() => onApplyDraft(draft.trim())}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
                <span>{applyLabel}</span>
              </button>
            )}

            {liveWhatsappHref && (
              <a
                href={liveWhatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Kirim via WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
