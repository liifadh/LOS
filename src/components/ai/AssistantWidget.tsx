// src/components/ai/AssistantWidget.tsx
import React, { useState, useEffect, useRef } from 'react';
import { AuthProfile } from '../../types.ts';
import { fetchApi } from '../../lib/api.ts';
import { formatRoleLabel } from '../../lib/labels.ts';
import {
  Sparkles,
  X,
  Send,
  Copy,
  Check,
  RotateCcw,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Minimize2,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: string;
}

interface AssistantWidgetProps {
  profile: AuthProfile;
}

function getRoleAssistantMeta(roleId: AuthProfile['roleId']): {
  scopeHint: string;
  welcome: string;
  prompts: string[];
} {
  switch (roleId) {
    case 'MARKETING':
      return {
        scopeHint: 'Khusus lead & pelanggan yang ditugaskan kepada Anda',
        welcome:
          'Halo! Saya dapat membantu Anda meninjau prioritas tindak lanjut, merangkum prospek Anda, dan menyiapkan strategi komunikasi pelanggan.',
        prompts: [
          'Lead mana yang perlu saya tindak lanjuti hari ini?',
          'Rangkum status prospek aktif saya saat ini',
          'Lead saya mana yang masih di tahap negosiasi?',
        ],
      };
    case 'CUSTOMER_SERVICE':
      return {
        scopeHint: 'Khusus tiket Customer Service & penanganan pelanggan',
        welcome:
          'Halo! Saya siap membantu memprioritaskan tiket CS mendesak, merangkum kendala pelanggan, dan menyarankan langkah koordinasi.',
        prompts: [
          'Tiket CS mana yang paling mendesak ditangani?',
          'Rangkum status tiket baru & sedang diproses saat ini',
          'Ada tiket komplain atau kehilangan yang belum ditugaskan?',
        ],
      };
    case 'ADMIN_LEADS':
      return {
        scopeHint: 'Antrean lead masuk, SLA respon & pembagian marketer',
        welcome:
          'Halo! Saya dapat membantu memantau antrean lead baru yang belum ditugaskan, mengecek SLA respon, dan melihat beban kerja tim marketing.',
        prompts: [
          'Ada berapa lead baru yang belum ditugaskan?',
          'Marketer mana yang beban lead aktifnya paling ringan?',
          'Lead mana yang mendekati atau melewati batas SLA?',
        ],
      };
    case 'SUPERVISOR':
      return {
        scopeHint: 'Pengawasan tim marketing, SLA, follow-up & booking',
        welcome:
          'Halo! Saya siap membantu mengawasi kinerja pipeline tim, kepatuhan SLA, tindak lanjut tertunda, serta status pembatalan booking.',
        prompts: [
          'Bagaimana kondisi SLA respon tim marketing saat ini?',
          'Rangkum beban kerja dan closing tiap marketer',
          'Apakah ada tindak lanjut yang melewati tenggat waktu?',
        ],
      };
    case 'MANAGEMENT':
      return {
        scopeHint: 'Ringkasan KPI komersial, nilai booking & layanan CS',
        welcome:
          'Halo! Saya siap membantu menyajikan ringkasan performa komersial, tingkat konversi, nilai booking, dan kondisi layanan pelanggan.',
        prompts: [
          'Rangkum KPI komersial dan nilai booking saat ini',
          'Bagaimana sebaran pipeline lead di tiap tahap?',
          'Apakah ada tiket CS prioritas mendesak saat ini?',
        ],
      };
    case 'MASTER_ADMIN':
    default:
      return {
        scopeHint: 'Akses penuh komersial, CS & administrasi pengguna',
        welcome:
          'Halo! Saya dapat merangkum kondisi lintas divisi secara langsung sesuai hak akses Master Admin Anda.',
        prompts: [
          'Rangkum kondisi komersial, CS, dan antrean persetujuan akun',
          'Lead atau tiket mana yang statusnya paling mendesak?',
          'Bagaimana sebaran beban kerja tim marketing saat ini?',
        ],
      };
  }
}

export const AssistantWidget: React.FC<AssistantWidgetProps> = ({ profile }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const roleMeta = getRoleAssistantMeta(profile.roleId);

  // Reset conversation whenever user identity or role changes
  useEffect(() => {
    setMessages([]);
    setInput('');
    setError(null);
    setCopiedId(null);
  }, [profile.id, profile.roleId]);

  useEffect(() => {
    if (isOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [isOpen, messages, sending]);

  useEffect(() => {
    if (isOpen) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toISOString(),
    };

    const historyForRequest = messages.slice(-10).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setError(null);
    setSending(true);

    try {
      const res = await fetchApi<{ reply: string; roleScopeLabel?: string }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: trimmed,
          history: historyForRequest,
        }),
      });

      const assistantMsg: ChatMessage = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: res.reply,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      setError(err.message || 'Gagal menghubungi asisten AI.');
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handleReset = () => {
    setMessages([]);
    setError(null);
    inputRef.current?.focus();
  };

  if (!isOpen) {
    return (
      <div className="fixed bottom-3.5 right-3.5 sm:bottom-5 sm:right-5 z-30">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Buka panel chat asisten AI"
          className="inline-flex items-center gap-2 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl sm:rounded-2xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-semibold shadow-xl shadow-slate-950/20 border border-slate-800 dark:border-blue-400/40 transition cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-4 h-4 text-blue-400 dark:text-blue-100 shrink-0" />
          <span>Asisten AI</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Panel Chat Asisten AI HIBA LOS"
      className="fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-50 w-[calc(100vw-1.5rem)] sm:w-[400px] h-[540px] max-h-[calc(100dvh-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-start justify-between gap-2 shrink-0">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-blue-600/15 dark:bg-blue-500/20 border border-blue-500/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white tracking-tight">
                Asisten AI HIBA LOS
              </h3>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[10px] font-semibold">
                <ShieldCheck className="w-2.5 h-2.5" />
                {formatRoleLabel(profile.roleId)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {roleMeta.scopeHint}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleReset}
              title="Mulai percakapan baru"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            title="Perkecil panel asisten"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            title="Tutup"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Chat Thread */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-white dark:bg-slate-900">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {roleMeta.welcome}
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                Pertanyaan Cepat Sesuai Peran Anda:
              </span>
              <div className="space-y-1.5">
                {roleMeta.prompts.map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    disabled={sending}
                    onClick={() => sendMessage(promptText)}
                    className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/40 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 text-xs text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700/70'
                }`}
              >
                {msg.text}
              </div>
              {msg.role === 'model' && (
                <button
                  type="button"
                  onClick={() => handleCopy(msg.id, msg.text)}
                  className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  {copiedId === msg.id ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Salin</span>
                    </>
                  )}
                </button>
              )}
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-start">
            <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400" />
              <span>Menganalisis data sesuai akses Anda...</span>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Input Composer */}
      <form
        onSubmit={handleFormSubmit}
        className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 shrink-0"
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage(input);
              }
            }}
            placeholder={`Tanya asisten (${formatRoleLabel(profile.roleId)})...`}
            disabled={sending}
            className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Kirim pesan ke asisten AI"
            className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Kirim</span>
          </button>
        </div>
        <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1.5">
          Data yang dibaca asisten dibatasi ketat sesuai peran Anda.
        </p>
      </form>
    </div>
  );
};
