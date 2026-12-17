// src/components/chat/TeamChatWidget.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthProfile,
  ChatAttachmentItem,
  ChatChannelRole,
  ChatChannelSummary,
  ChatDirectContact,
  TeamChatMessage,
} from '../../types.ts';
import { fetchApi, getAuthHeaders, getSessionToken } from '../../lib/api.ts';
import { formatRoleLabel } from '../../lib/labels.ts';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  Paperclip,
  Reply,
  Search,
  Send,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

interface TeamChatWidgetProps {
  profile: AuthProfile;
}

interface PendingAttachment {
  localId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  isImage: boolean;
  dataBase64: string;
  previewUrl?: string;
}

type ChatViewMode = 'CHANNELS' | 'DIRECT';

const MAX_FILES_PER_MESSAGE = 4;
const MAX_SINGLE_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 10 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_FILE_TYPES = new Set([
  ...ALLOWED_IMAGE_TYPES,
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
]);

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(d, today)) return 'Hari Ini';
  if (sameDay(d, yest)) return 'Kemarin';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getFileIcon(mimeType: string) {
  if (
    mimeType.includes('spreadsheet') ||
    mimeType.includes('excel') ||
    mimeType === 'text/csv'
  ) {
    return FileSpreadsheet;
  }
  return FileText;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

// Shared in-memory cache of Blob URLs for authenticated attachments within the active tab
const attachmentObjectUrlCache = new Map<string, string>();

async function fetchAuthenticatedAttachmentUrl(attachmentId: string): Promise<string> {
  const existing = attachmentObjectUrlCache.get(attachmentId);
  if (existing) return existing;

  const headers = await getAuthHeaders();
  delete headers['Content-Type'];
  const res = await fetch(`/api/chat/attachments/${attachmentId}`, {
    headers,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw new Error('Gagal memuat lampiran.');
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  attachmentObjectUrlCache.set(attachmentId, objUrl);
  return objUrl;
}

const AuthenticatedImagePreview: React.FC<{
  attachment: ChatAttachmentItem;
  onOpenPreview: (url: string, att: ChatAttachmentItem) => void;
}> = ({ attachment, onOpenPreview }) => {
  const [srcUrl, setSrcUrl] = useState<string | null>(
    () => attachmentObjectUrlCache.get(attachment.id) ?? null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (srcUrl) return;
    fetchAuthenticatedAttachmentUrl(attachment.id)
      .then((url) => {
        if (!cancelled) setSrcUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attachment.id, srcUrl]);

  if (failed) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 dark:text-slate-400">
        <ImageIcon className="w-4 h-4 shrink-0" />
        <span className="truncate">{attachment.fileName}</span>
      </div>
    );
  }

  if (!srcUrl) {
    return (
      <div className="w-44 h-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 flex items-center justify-center">
        <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenPreview(srcUrl, attachment)}
      className="group relative block rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 cursor-pointer text-left max-w-[260px]"
      title={`Perbesar ${attachment.fileName}`}
    >
      <img
        src={srcUrl}
        alt={attachment.fileName}
        referrerPolicy="no-referrer"
        className="max-h-48 w-auto object-cover block"
      />
      <div className="px-2 py-1 bg-white/95 dark:bg-slate-900/95 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-300">
        <span className="truncate">{attachment.fileName}</span>
        <span className="tabular-nums shrink-0 text-slate-400">{formatBytes(attachment.fileSize)}</span>
      </div>
    </button>
  );
};

export const TeamChatWidget: React.FC<TeamChatWidgetProps> = ({ profile }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<ChatViewMode>('CHANNELS');
  const [channels, setChannels] = useState<ChatChannelSummary[]>([]);
  const [directContacts, setDirectContacts] = useState<ChatDirectContact[]>([]);
  const [activeChannel, setActiveChannel] = useState<ChatChannelRole>('ALL');
  const [activeDmUserId, setActiveDmUserId] = useState<string | null>(null);
  const [contactQuery, setContactQuery] = useState('');
  const [messages, setMessages] = useState<TeamChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [replyTo, setReplyTo] = useState<TeamChatMessage | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [previewModal, setPreviewModal] = useState<{
    url: string;
    attachment: ChatAttachmentItem;
  } | null>(null);

  const selectedDmContact = useMemo(
    () => (activeDmUserId ? directContacts.find((c) => c.userId === activeDmUserId) ?? null : null),
    [directContacts, activeDmUserId]
  );

  const activeThreadKey = useMemo(() => {
    if (viewMode === 'CHANNELS') return activeChannel;
    return selectedDmContact ? selectedDmContact.threadKey : null;
  }, [viewMode, activeChannel, selectedDmContact]);

  const channelsUnread = useMemo(
    () => channels.reduce((sum, ch) => sum + (ch.unreadCount || 0), 0),
    [channels]
  );
  const directUnread = useMemo(
    () => directContacts.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [directContacts]
  );
  const totalUnread = channelsUnread + directUnread;

  const filteredContacts = useMemo(() => {
    const q = contactQuery.trim().toLowerCase();
    if (!q) return directContacts;
    return directContacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.nik.toLowerCase().includes(q) ||
        formatRoleLabel(c.roleId).toLowerCase().includes(q) ||
        (c.department || '').toLowerCase().includes(q)
    );
  }, [directContacts, contactQuery]);

  const activeDmUserIdsSet = useMemo(
    () => new Set(directContacts.map((c) => c.userId)),
    [directContacts]
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeThreadKeyRef = useRef<string | null>(activeThreadKey);
  const isOpenRef = useRef<boolean>(isOpen);
  const knownContactIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activeThreadKeyRef.current = activeThreadKey;
  }, [activeThreadKey]);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    knownContactIdsRef.current = new Set(directContacts.map((c) => c.userId));
  }, [directContacts]);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetchApi<{
        data: {
          channels: ChatChannelSummary[];
          directContacts?: ChatDirectContact[];
          totalUnread: number;
        };
      }>('/api/chat/summary');
      setChannels(res.data.channels || []);
      setDirectContacts(res.data.directContacts || []);
    } catch {
      // Keep existing summary on transient failure
    }
  }, []);

  const markThreadRead = useCallback(async (threadKey: string) => {
    try {
      await fetchApi(`/api/chat/channels/${encodeURIComponent(threadKey)}/read`, {
        method: 'POST',
      });
      if (threadKey.startsWith('DM:')) {
        setDirectContacts((prev) =>
          prev.map((c) => (c.threadKey === threadKey ? { ...c, unreadCount: 0 } : c))
        );
      } else {
        setChannels((prev) =>
          prev.map((ch) => (ch.channelRole === threadKey ? { ...ch, unreadCount: 0 } : ch))
        );
      }
    } catch {
      // Ignore read marker error
    }
  }, []);

  const loadMessages = useCallback(
    async (threadKey: string, search = '', markRead = true) => {
      setLoadingMessages(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          channelRole: threadKey,
          limit: '100',
        });
        if (search.trim()) {
          params.set('search', search.trim());
        }
        const res = await fetchApi<{ data: TeamChatMessage[] }>(
          `/api/chat/messages?${params.toString()}`
        );
        setMessages(res.data || []);
        if (markRead && !search.trim()) {
          await markThreadRead(threadKey);
        }
      } catch (err: any) {
        setError(err.message || 'Gagal memuat riwayat percakapan.');
      } finally {
        setLoadingMessages(false);
      }
    },
    [markThreadRead]
  );

  // Initial summary fetch & reset on user switch
  useEffect(() => {
    setMessages([]);
    setPendingAttachments([]);
    setReplyTo(null);
    setActiveDmUserId(null);
    setContactQuery('');
    setError(null);
    setSearchQuery('');
    loadSummary();
  }, [profile.id, loadSummary]);

  // Refresh summary when drawer opens so online statuses & contacts stay fresh
  useEffect(() => {
    if (isOpen) {
      loadSummary();
    }
  }, [isOpen, loadSummary]);

  // Load messages when opening panel or switching active thread/search
  useEffect(() => {
    if (!isOpen || !activeThreadKey) {
      if (!activeThreadKey) setMessages([]);
      return;
    }
    const timer = window.setTimeout(() => {
      loadMessages(activeThreadKey, searchQuery, true);
    }, searchQuery ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, activeThreadKey, searchQuery, loadMessages]);

  // Scroll to bottom when messages change
  useEffect(() => {
    if (isOpen && activeThreadKey && scrollRef.current && !searchQuery) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [isOpen, activeThreadKey, messages, searchQuery]);

  // Focus composer when thread opens
  useEffect(() => {
    if (isOpen && activeThreadKey) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(t);
    }
  }, [isOpen, activeThreadKey]);

  // Real-time WebSocket connection (/ws/chat) with auto-reconnect + state sync
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closedByCleanup = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (closedByCleanup) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws/chat`);

      ws.onopen = () => {
        attempt = 0;
        const token = getSessionToken();
        if (token && ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'AUTH', token }));
        }
        // Sync latest state on (re)connect
        loadSummary();
        if (isOpenRef.current && activeThreadKeyRef.current) {
          loadMessages(activeThreadKeyRef.current, '', true);
        }
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.type === 'CHAT_MESSAGE_CREATED' && payload.message) {
            const incoming = payload.message as TeamChatMessage;
            const viewingThisThread =
              isOpenRef.current && activeThreadKeyRef.current === incoming.channelRole;

            if (viewingThisThread) {
              setMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
              );
              if (incoming.senderId !== profile.id) {
                markThreadRead(incoming.channelRole);
              }
            }

            if (incoming.recipientId) {
              const peerId =
                incoming.senderId === profile.id ? incoming.recipientId : incoming.senderId;

              if (!knownContactIdsRef.current.has(peerId)) {
                loadSummary();
                return;
              }

              setDirectContacts((prev) =>
                prev
                  .map((contact) => {
                    if (contact.userId !== peerId) return contact;
                    const shouldIncrement = !viewingThisThread && incoming.senderId !== profile.id;
                    return {
                      ...contact,
                      isOnline: incoming.senderId === peerId ? true : contact.isOnline,
                      unreadCount: shouldIncrement ? contact.unreadCount + 1 : viewingThisThread ? 0 : contact.unreadCount,
                      lastMessage: {
                        id: incoming.id,
                        senderId: incoming.senderId,
                        senderName: incoming.senderName,
                        content: incoming.content,
                        attachmentCount: incoming.attachments.length,
                        createdAt: incoming.createdAt,
                      },
                    };
                  })
                  .sort((a, b) => {
                    if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
                    const tA = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
                    const tB = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
                    if (tA !== tB) return tB - tA;
                    return a.nik.localeCompare(b.nik);
                  })
              );
            } else {
              setChannels((prev) =>
                prev.map((ch) => {
                  if (ch.channelRole !== incoming.channelRole) return ch;
                  const shouldIncrement = !viewingThisThread && incoming.senderId !== profile.id;
                  return {
                    ...ch,
                    unreadCount: shouldIncrement ? ch.unreadCount + 1 : viewingThisThread ? 0 : ch.unreadCount,
                    lastMessage: {
                      id: incoming.id,
                      senderName: incoming.senderName,
                      senderRoleId: incoming.senderRoleId,
                      content: incoming.content,
                      attachmentCount: incoming.attachments.length,
                      createdAt: incoming.createdAt,
                    },
                  };
                })
              );
            }
          }
        } catch {
          // Ignore invalid WS frames
        }
      };

      ws.onclose = () => {
        if (closedByCleanup) return;
        const delay = Math.min(10000, 1500 * Math.pow(1.5, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [profile.id, loadSummary, loadMessages, markThreadRead]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError(null);

    if (pendingAttachments.length + files.length > MAX_FILES_PER_MESSAGE) {
      setError(`Maksimal ${MAX_FILES_PER_MESSAGE} lampiran per pesan.`);
      return;
    }

    let runningTotal = pendingAttachments.reduce((acc, item) => acc + item.fileSize, 0);
    const additions: PendingAttachment[] = [];

    for (const file of files) {
      const mimeType = (file.type || '').toLowerCase();
      if (!ALLOWED_FILE_TYPES.has(mimeType)) {
        setError(
          `Format file "${file.name}" belum didukung. Gunakan gambar (JPG, PNG, WebP, GIF) atau dokumen (PDF, Office, CSV, TXT, ZIP).`
        );
        return;
      }
      if (file.size <= 0 || file.size > MAX_SINGLE_FILE_BYTES) {
        setError(`Ukuran file "${file.name}" melebihi batas maksimal 5 MB.`);
        return;
      }
      runningTotal += file.size;
      if (runningTotal > MAX_TOTAL_BYTES) {
        setError('Total ukuran seluruh lampiran per pesan maksimal 10 MB.');
        return;
      }

      const dataBase64 = await readFileAsBase64(file);
      const isImage = ALLOWED_IMAGE_TYPES.has(mimeType);
      additions.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        fileName: file.name,
        mimeType,
        fileSize: file.size,
        isImage,
        dataBase64,
        previewUrl: isImage ? `data:${mimeType};base64,${dataBase64}` : undefined,
      });
    }

    setPendingAttachments((prev) => [...prev, ...additions]);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const rawItems = e.clipboardData?.items;
    if (!rawItems) return;
    const pastedFiles: File[] = [];
    for (let i = 0; i < rawItems.length; i += 1) {
      const item = rawItems[i];
      if (item && item.kind === 'file') {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      handleFilesSelected(pastedFiles);
    }
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (sending || !activeThreadKey || (!trimmed && pendingAttachments.length === 0)) return;
    if (viewMode === 'DIRECT' && !selectedDmContact) return;

    setSending(true);
    setError(null);

    try {
      const res = await fetchApi<{ data: TeamChatMessage }>('/api/chat/messages', {
        method: 'POST',
        body: JSON.stringify({
          channelRole: activeThreadKey,
          recipientId: viewMode === 'DIRECT' && selectedDmContact ? selectedDmContact.userId : null,
          content: trimmed,
          replyToId: replyTo?.id ?? null,
          attachments: pendingAttachments.map((att) => ({
            fileName: att.fileName,
            mimeType: att.mimeType,
            dataBase64: att.dataBase64,
          })),
        }),
      });

      const created = res.data;
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));

      if (created.recipientId) {
        setDirectContacts((prev) =>
          prev
            .map((contact) =>
              contact.userId === created.recipientId
                ? {
                    ...contact,
                    unreadCount: 0,
                    lastMessage: {
                      id: created.id,
                      senderId: created.senderId,
                      senderName: created.senderName,
                      content: created.content,
                      attachmentCount: created.attachments.length,
                      createdAt: created.createdAt,
                    },
                  }
                : contact
            )
            .sort((a, b) => {
              if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
              const tA = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
              const tB = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
              if (tA !== tB) return tB - tA;
              return a.nik.localeCompare(b.nik);
            })
        );
      } else {
        setChannels((prev) =>
          prev.map((ch) =>
            ch.channelRole === created.channelRole
              ? {
                  ...ch,
                  unreadCount: 0,
                  lastMessage: {
                    id: created.id,
                    senderName: created.senderName,
                    senderRoleId: created.senderRoleId,
                    content: created.content,
                    attachmentCount: created.attachments.length,
                    createdAt: created.createdAt,
                  },
                }
              : ch
          )
        );
      }

      setInput('');
      setPendingAttachments([]);
      setReplyTo(null);
      inputRef.current?.focus();
    } catch (err: any) {
      setError(err.message || 'Gagal mengirim pesan.');
    } finally {
      setSending(false);
    }
  };

  const handleDownloadAttachment = async (attachment: ChatAttachmentItem) => {
    if (downloadingId) return;
    setDownloadingId(attachment.id);
    try {
      const headers = await getAuthHeaders();
      delete headers['Content-Type'];
      const res = await fetch(`/api/chat/attachments/${attachment.id}?download=1`, {
        headers,
        credentials: 'same-origin',
      });
      if (!res.ok) throw new Error('Gagal mengunduh file.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setError(err.message || 'Gagal mengunduh file.');
    } finally {
      setDownloadingId(null);
    }
  };

  const openDirectChatWith = (userId: string) => {
    setViewMode('DIRECT');
    setActiveDmUserId(userId);
    setReplyTo(null);
    setShowSearch(false);
    setSearchQuery('');
    setError(null);
  };

  const activeChannelMeta = useMemo(
    () =>
      channels.find((c) => c.channelRole === activeChannel) ?? {
        channelRole: activeChannel,
        label: activeChannel === 'ALL' ? 'Semua Peran' : formatRoleLabel(activeChannel),
        description: 'Percakapan internal lintas peran PT Hiba Utama',
        activeMembersCount: 0,
        unreadCount: 0,
        lastMessage: null,
      },
    [channels, activeChannel]
  );

  const renderModeSwitcher = (compactPadding = false) => (
    <div
      className={`w-full grid grid-cols-2 gap-1 bg-slate-200/70 dark:bg-slate-800/80 p-1 rounded-xl ${
        compactPadding ? '' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => {
          setViewMode('CHANNELS');
          setReplyTo(null);
          setError(null);
        }}
        className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
          viewMode === 'CHANNELS'
            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Users className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Saluran Peran</span>
        {channelsUnread > 0 && (
          <span className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
            {channelsUnread > 99 ? '99+' : channelsUnread}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => {
          setViewMode('DIRECT');
          setReplyTo(null);
          setError(null);
        }}
        className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
          viewMode === 'DIRECT'
            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <UserCheck className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Pesan Akun</span>
        {directUnread > 0 && (
          <span className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
            {directUnread > 99 ? '99+' : directUnread}
          </span>
        )}
      </button>
    </div>
  );

  const renderDirectContactList = (compactView: boolean) => (
    <div className="w-full flex-1 min-h-0 flex flex-col bg-white dark:bg-slate-900">
      <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={contactQuery}
            onChange={(e) => setContactQuery(e.target.value)}
            placeholder="Cari nama, NIK, atau peran..."
            className="w-full pl-8 pr-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
          />
          {contactQuery && (
            <button
              type="button"
              onClick={() => setContactQuery('')}
              aria-label="Hapus pencarian akun"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="w-full flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
        {filteredContacts.length === 0 ? (
          <div className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
            {directContacts.length === 0
              ? 'Belum ada akun karyawan aktif lain yang terdaftar.'
              : 'Tidak ada akun karyawan yang sesuai pencarian.'}
          </div>
        ) : (
          filteredContacts.map((contact) => {
            const isSelected = activeDmUserId === contact.userId;
            const previewText = contact.lastMessage
              ? `${contact.lastMessage.senderId === profile.id ? 'Anda: ' : ''}${
                  contact.lastMessage.content ||
                  (contact.lastMessage.attachmentCount > 0
                    ? `${contact.lastMessage.attachmentCount} lampiran`
                    : '')
                }`
              : 'Belum ada pesan pribadi';

            return (
              <button
                key={contact.userId}
                type="button"
                onClick={() => openDirectChatWith(contact.userId)}
                className={`w-full px-3 py-2.5 flex items-center gap-2.5 text-left transition cursor-pointer ${
                  isSelected && !compactView
                    ? 'bg-blue-50 dark:bg-blue-950/50 border-l-2 border-l-blue-600'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                {contact.avatarUrl ? (
                  <img
                    src={contact.avatarUrl}
                    alt={contact.name}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center justify-center shrink-0">
                    {getInitials(contact.name)}
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {contact.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {contact.lastMessage && (
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {formatMessageTime(contact.lastMessage.createdAt)}
                        </span>
                      )}
                      {contact.unreadCount > 0 && (
                        <span className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                          {contact.unreadCount > 99 ? '99+' : contact.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    <span className="font-mono tabular-nums">{contact.nik}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{formatRoleLabel(contact.roleId)}</span>
                    {contact.isOnline && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Online
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {previewText}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  const renderConversationPane = () => {
    if (viewMode === 'DIRECT' && !selectedDmContact) {
      return (
        <div className="w-full flex-1 min-h-0 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-900 space-y-2">
          <Lock className="w-7 h-7 text-slate-300 dark:text-slate-600" />
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Pilih Akun Karyawan untuk Pesan Pribadi
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
            Percakapan langsung antar akun bersifat pribadi (hanya dapat dibaca oleh pengirim dan penerima) dan tersimpan permanen di server.
          </p>
        </div>
      );
    }

    const emptyLabel =
      viewMode === 'DIRECT' && selectedDmContact
        ? `Belum ada pesan pribadi dengan ${selectedDmContact.name}.`
        : `Belum ada percakapan di ruang ${activeChannelMeta.label}.`;

    const placeholderText =
      viewMode === 'DIRECT' && selectedDmContact
        ? `Kirim pesan pribadi ke ${selectedDmContact.name}...`
        : `Kirim pesan ke ${activeChannelMeta.label}...`;

    return (
      <div className="w-full flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Compact DM active recipient back strip */}
        {!isExpanded && viewMode === 'DIRECT' && selectedDmContact && (
          <div className="w-full px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveDmUserId(null);
                setReplyTo(null);
                setShowSearch(false);
                setSearchQuery('');
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Semua Akun</span>
            </button>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate text-right">
              <span className="font-mono tabular-nums">{selectedDmContact.nik}</span>
              <span aria-hidden="true"> · </span>
              <span>{formatRoleLabel(selectedDmContact.roleId)}</span>
              {selectedDmContact.isOnline && (
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold"> · Online</span>
              )}
            </div>
          </div>
        )}

        {/* Messages Thread */}
        <div
          ref={scrollRef}
          className="w-full flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-3 bg-white dark:bg-slate-900"
        >
          {loadingMessages ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 gap-2 py-10">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>Memuat riwayat percakapan...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4 space-y-2">
              {viewMode === 'DIRECT' ? (
                <Lock className="w-7 h-7 text-slate-300 dark:text-slate-600" />
              ) : (
                <MessageSquare className="w-7 h-7 text-slate-300 dark:text-slate-600" />
              )}
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {searchQuery
                  ? 'Tidak ada pesan atau file yang cocok dengan pencarian.'
                  : emptyLabel}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
                {viewMode === 'DIRECT'
                  ? 'Pesan, gambar, dan file di sini hanya dapat dibaca oleh Anda dan akun penerima, serta tersimpan permanen di server.'
                  : 'Semua pesan, gambar, dan file yang dikirim di sini tersimpan permanen di server dan tetap terbaca kapan saja oleh seluruh tim.'}
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isOwn = msg.senderId === profile.id;
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const dayLabel = formatDayLabel(msg.createdAt);
              const prevDayLabel = prevMsg ? formatDayLabel(prevMsg.createdAt) : null;
              const showDayDivider = dayLabel !== prevDayLabel;
              const canJumpToDm =
                viewMode === 'CHANNELS' && !isOwn && activeDmUserIdsSet.has(msg.senderId);

              return (
                <React.Fragment key={msg.id}>
                  {showDayDivider && (
                    <div className="flex items-center gap-2 py-1">
                      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                      <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
                        {dayLabel}
                      </span>
                      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    </div>
                  )}

                  <div className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                    {/* Clean unboxed sender metadata */}
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1 max-w-[92%] flex-wrap">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {isOwn ? 'Anda' : msg.senderName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[10px] tabular-nums">{msg.senderNik}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRoleLabel(msg.senderRoleId)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatMessageTime(msg.createdAt)}</span>
                    </div>

                    <div
                      className={`group relative max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        isOwn
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700/70'
                      }`}
                    >
                      {/* Replied snippet */}
                      {msg.replyTo && (
                        <div
                          className={`mb-2 px-2.5 py-1.5 rounded-lg text-[11px] border ${
                            isOwn
                              ? 'bg-blue-700/70 border-blue-400/40 text-blue-50'
                              : 'bg-white/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <div className="font-semibold">
                            Membalas {msg.replyTo.senderName} ({formatRoleLabel(msg.replyTo.senderRoleId)})
                          </div>
                          <div className="truncate opacity-90">
                            {msg.replyTo.content ||
                              (msg.replyTo.attachmentCount > 0
                                ? `${msg.replyTo.attachmentCount} lampiran`
                                : '')}
                          </div>
                        </div>
                      )}

                      {/* Text Body */}
                      {msg.content && (
                        <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                      )}

                      {/* Persisted Attachments */}
                      {msg.attachments.length > 0 && (
                        <div className={`space-y-2 ${msg.content ? 'mt-2' : ''}`}>
                          {msg.attachments.map((att) =>
                            att.isImage ? (
                              <AuthenticatedImagePreview
                                key={att.id}
                                attachment={att}
                                onOpenPreview={(url, attachment) =>
                                  setPreviewModal({ url, attachment })
                                }
                              />
                            ) : (
                              (() => {
                                const Icon = getFileIcon(att.mimeType);
                                const isDownloading = downloadingId === att.id;
                                return (
                                  <button
                                    key={att.id}
                                    type="button"
                                    onClick={() => handleDownloadAttachment(att)}
                                    disabled={isDownloading}
                                    className={`w-full max-w-[280px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg border text-left transition cursor-pointer ${
                                      isOwn
                                        ? 'bg-blue-700/60 hover:bg-blue-700 border-blue-400/40 text-white'
                                        : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Icon className="w-4 h-4 shrink-0" />
                                      <div className="min-w-0">
                                        <div className="text-[11px] font-medium truncate">
                                          {att.fileName}
                                        </div>
                                        <div
                                          className={`text-[10px] tabular-nums ${
                                            isOwn ? 'text-blue-100' : 'text-slate-400'
                                          }`}
                                        >
                                          {formatBytes(att.fileSize)}
                                        </div>
                                      </div>
                                    </div>
                                    {isDownloading ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                    ) : (
                                      <Download className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                  </button>
                                );
                              })()
                            )
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-0.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTo(msg);
                          inputRef.current?.focus();
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
                      >
                        <Reply className="w-3 h-3" />
                        <span>Balas</span>
                      </button>
                      {canJumpToDm && (
                        <button
                          type="button"
                          onClick={() => openDirectChatWith(msg.senderId)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-blue-600/80 dark:text-blue-400/80 hover:text-blue-600 dark:hover:text-blue-300 transition cursor-pointer"
                        >
                          <Lock className="w-2.5 h-2.5" />
                          <span>Pesan Pribadi</span>
                        </button>
                      )}
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <span className="flex-1">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-rose-500 hover:text-rose-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Composer Footer */}
        <div className="w-full p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/80 shrink-0 space-y-2">
          {replyTo && (
            <div className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]">
              <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                Membalas <span className="font-semibold text-slate-900 dark:text-white">{replyTo.senderName}</span>:{' '}
                {replyTo.content || `${replyTo.attachments.length} lampiran`}
              </div>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                aria-label="Batalkan balasan"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {pendingAttachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pendingAttachments.map((att) => (
                <div
                  key={att.localId}
                  className="flex items-center gap-2 pl-2 pr-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] max-w-[200px]"
                >
                  {att.isImage && att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.fileName}
                      className="w-6 h-6 rounded object-cover shrink-0"
                    />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  )}
                  <span className="truncate text-slate-700 dark:text-slate-200">
                    {att.fileName}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) =>
                        prev.filter((item) => item.localId !== att.localId)
                      )
                    }
                    aria-label={`Hapus ${att.fileName}`}
                    className="p-0.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <input
            ref={imageInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="w-full flex items-end gap-1.5">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={sending}
              title="Lampirkan gambar (JPG, PNG, WebP, GIF)"
              aria-label="Lampirkan gambar"
              className="h-9 w-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-blue-500 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-50"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending}
              title="Lampirkan dokumen atau file (PDF, Excel, Word, CSV, ZIP)"
              aria-label="Lampirkan file"
              className="h-9 w-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-blue-500 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-50"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={placeholderText}
              disabled={sending}
              className="flex-1 min-w-0 min-h-[38px] max-h-24 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none disabled:opacity-60"
            />

            <button
              type="button"
              onClick={handleSend}
              disabled={sending || (!input.trim() && pendingAttachments.length === 0)}
              aria-label="Kirim pesan"
              className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Kirim</span>
            </button>
          </div>
          <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-normal">
            Riwayat percakapan, gambar & file (maks. 5 MB/file) tersimpan permanen di server.
          </p>
        </div>
      </div>
    );
  };

  if (!isOpen) {
    return (
      <div className="fixed bottom-3.5 right-3.5 sm:bottom-5 sm:right-5 z-30">
        <button
          id="btn-team-chat-open"
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Buka panel percakapan tim dan pesan pribadi"
          className="relative inline-flex items-center gap-2 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl sm:rounded-2xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-semibold shadow-xl shadow-slate-950/20 border border-slate-800 dark:border-blue-400/40 transition cursor-pointer whitespace-nowrap"
        >
          <MessageSquare className="w-4 h-4 text-blue-400 dark:text-blue-100 shrink-0" />
          <span>Percakapan Tim</span>
          {totalUnread > 0 && (
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
              {totalUnread > 99 ? '99+' : totalUnread}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <>
      <div
        role="dialog"
        aria-label="Panel Percakapan Tim & Pesan Akun HIBA LOS"
        className={`fixed bottom-2.5 right-2.5 sm:bottom-5 sm:right-5 z-50 ${
          isExpanded
            ? 'w-[calc(100vw-1.25rem)] sm:w-[860px] h-[calc(100dvh-1.5rem)] sm:h-[660px]'
            : 'w-[calc(100vw-1.25rem)] sm:w-[460px] h-[calc(100dvh-1.5rem)] sm:h-[620px]'
        } max-w-[calc(100vw-1.25rem)] max-h-[calc(100dvh-1.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden`}
      >
        {/* Top Bar */}
        <div className="w-full px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            {viewMode === 'DIRECT' && selectedDmContact ? (
              selectedDmContact.avatarUrl ? (
                <img
                  src={selectedDmContact.avatarUrl}
                  alt={selectedDmContact.name}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-blue-600/15 dark:bg-blue-500/20 border border-blue-500/30 text-blue-600 dark:text-blue-400 text-xs font-bold flex items-center justify-center shrink-0">
                  {getInitials(selectedDmContact.name)}
                </div>
              )
            ) : (
              <div className="w-8 h-8 rounded-xl bg-blue-600/15 dark:bg-blue-500/20 border border-blue-500/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                {viewMode === 'DIRECT' ? <UserCheck className="w-4 h-4" /> : <Users className="w-4 h-4" />}
              </div>
            )}

            <div className="flex-1 min-w-0">
              {viewMode === 'DIRECT' && selectedDmContact ? (
                <>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white tracking-tight truncate">
                    {selectedDmContact.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {selectedDmContact.nik} · {formatRoleLabel(selectedDmContact.roleId)}
                    {selectedDmContact.isOnline ? ' · Online' : ''}
                  </p>
                </>
              ) : viewMode === 'DIRECT' ? (
                <>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white tracking-tight truncate">
                    Pesan Langsung Akun
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    Pilih akun karyawan terdaftar · {directContacts.length} akun aktif
                  </p>
                </>
              ) : (
                <>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white tracking-tight truncate">
                    Percakapan Tim · {activeChannelMeta.label}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {activeChannelMeta.description}
                    {activeChannelMeta.activeMembersCount > 0 &&
                      ` · ${activeChannelMeta.activeMembersCount} akun aktif`}
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeThreadKey && (
              <button
                type="button"
                onClick={() => {
                  setShowSearch((prev) => {
                    if (prev) setSearchQuery('');
                    return !prev;
                  });
                }}
                title="Cari pesan atau file"
                aria-label="Cari pesan atau file"
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  showSearch
                    ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-300'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              title={isExpanded ? 'Ukuran ringkas' : 'Perluas jendela percakapan'}
              aria-label={isExpanded ? 'Perkecil jendela percakapan' : 'Perluas jendela percakapan'}
              className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              title="Tutup panel percakapan"
              aria-label="Tutup panel percakapan"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional Message Search Strip */}
        {showSearch && activeThreadKey && (
          <div className="w-full px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari isi pesan, nama file, pengirim, atau NIK..."
                className="w-full pl-8 pr-8 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Main Body */}
        {isExpanded ? (
          <div className="w-full flex-1 min-h-0 min-w-0 flex flex-col md:grid md:grid-cols-[270px_minmax(0,1fr)]">
            {/* Expanded Left Sidebar: Mode Tabs + Role Channels or Account Directory */}
            <div className="w-full md:h-full border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 shrink-0 flex flex-col min-h-0 max-h-[240px] md:max-h-none">
              <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
                {renderModeSwitcher()}
              </div>

              {viewMode === 'CHANNELS' ? (
                <div className="p-2.5 flex flex-wrap md:flex-col gap-1.5 overflow-y-auto flex-1 min-h-0">
                  {channels.map((ch) => {
                    const selected = ch.channelRole === activeChannel;
                    return (
                      <button
                        key={ch.channelRole}
                        type="button"
                        onClick={() => {
                          setActiveChannel(ch.channelRole);
                          setReplyTo(null);
                        }}
                        className={`inline-flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg text-[11px] transition cursor-pointer whitespace-nowrap md:w-full md:text-left ${
                          selected
                            ? 'bg-blue-600 text-white font-semibold shadow-xs'
                            : 'bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{ch.label}</span>
                        {ch.unreadCount > 0 && (
                          <span
                            className={`inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums ${
                              selected ? 'bg-white text-blue-600' : 'bg-rose-600 text-white'
                            }`}
                          >
                            {ch.unreadCount > 99 ? '99+' : ch.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                renderDirectContactList(false)
              )}
            </div>

            {renderConversationPane()}
          </div>
        ) : (
          <div className="w-full flex-1 min-h-0 min-w-0 flex flex-col">
            {/* Compact Mode Switcher */}
            <div className="w-full px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
              {renderModeSwitcher(true)}
            </div>

            {viewMode === 'CHANNELS' ? (
              <>
                <div className="w-full border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 shrink-0 px-3 py-2 flex flex-wrap gap-1.5">
                  {channels.map((ch) => {
                    const selected = ch.channelRole === activeChannel;
                    return (
                      <button
                        key={ch.channelRole}
                        type="button"
                        onClick={() => {
                          setActiveChannel(ch.channelRole);
                          setReplyTo(null);
                        }}
                        className={`inline-flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] transition cursor-pointer whitespace-nowrap ${
                          selected
                            ? 'bg-blue-600 text-white font-semibold shadow-xs'
                            : 'bg-white/70 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{ch.label}</span>
                        {ch.unreadCount > 0 && (
                          <span
                            className={`inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums ${
                              selected ? 'bg-white text-blue-600' : 'bg-rose-600 text-white'
                            }`}
                          >
                            {ch.unreadCount > 99 ? '99+' : ch.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {renderConversationPane()}
              </>
            ) : selectedDmContact ? (
              renderConversationPane()
            ) : (
              renderDirectContactList(true)
            )}
          </div>
        )}
      </div>

      {/* Image Lightbox Modal */}
      {previewModal && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
          onClick={() => setPreviewModal(null)}
        >
          <div
            className="max-w-4xl w-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-3 text-white text-xs">
              <span className="truncate font-medium">
                {previewModal.attachment.fileName} ({formatBytes(previewModal.attachment.fileSize)})
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadAttachment(previewModal.attachment)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModal(null)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition cursor-pointer"
                  aria-label="Tutup pratinjau gambar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={previewModal.url}
              alt={previewModal.attachment.fileName}
              referrerPolicy="no-referrer"
              className="max-h-[82dvh] max-w-full rounded-xl object-contain shadow-2xl border border-white/10"
            />
          </div>
        </div>
      )}
    </>
  );
};
