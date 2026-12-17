// src/routes/chat.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import {
  teamChatMessages,
  teamChatAttachments,
  teamChatReads,
  users,
} from '../db/schema.ts';
import { and, asc, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';
import { requireAuth } from '../middleware/auth.ts';
import { isValidUuid } from '../lib/validation.ts';
import { broadcastChatMessage, getOnlineChatUserIds } from '../lib/chat-ws.ts';
import type {
  ChatChannelRole,
  ChatAttachmentItem,
  ChatDirectContact,
  TeamChatMessage,
} from '../types.ts';

export const chatRouter = Router();

const CHAT_CHANNELS: Array<{
  channelRole: ChatChannelRole;
  label: string;
  description: string;
}> = [
  {
    channelRole: 'ALL',
    label: 'Semua Peran',
    description: 'Forum koordinasi umum lintas seluruh divisi HIBA LOS',
  },
  {
    channelRole: 'MASTER_ADMIN',
    label: 'Master Admin',
    description: 'Koordinasi akun, akses sistem & kendala teknis',
  },
  {
    channelRole: 'MANAGEMENT',
    label: 'Management',
    description: 'Diskusi laporan eksekutif, target & kebijakan komersial',
  },
  {
    channelRole: 'SUPERVISOR',
    label: 'Supervisor',
    description: 'Approval transaksi, koreksi atribusi, void & eskalasi',
  },
  {
    channelRole: 'ADMIN_LEADS',
    label: 'Admin Leads',
    description: 'Antrean lead masuk, kualifikasi awal & pembagian tugas',
  },
  {
    channelRole: 'MARKETING',
    label: 'Marketing',
    description: 'Follow-up prospek, penawaran harga, jadwal armada & closing',
  },
  {
    channelRole: 'CUSTOMER_SERVICE',
    label: 'Customer Service',
    description: 'Tiket AKAP, Hiba Bandara, komplain & kehilangan barang',
  },
];

const ALLOWED_CHANNEL_SET = new Set<string>(CHAT_CHANNELS.map((c) => c.channelRole));

const SAFE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const SAFE_FILE_MIMES = new Set([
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

const MAX_FILES_PER_MESSAGE = 4;
const MAX_SINGLE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TOTAL_BYTES = 10 * 1024 * 1024; // 10 MB

function sanitizeFileName(raw: unknown): string {
  if (typeof raw !== 'string') return 'lampiran';
  const cleaned = raw
    .replace(/[/\\:*?"<>|\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 140);
  return cleaned || 'lampiran';
}

function normalizeBase64Payload(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  const dataUrlMatch = cleaned.match(/^data:[^;]+;base64,(.+)$/i);
  if (dataUrlMatch) {
    cleaned = dataUrlMatch[1];
  }
  cleaned = cleaned.replace(/\s+/g, '');
  if (!cleaned || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function buildDmThreadKey(userIdA: string, userIdB: string): string {
  const [a, b] = [userIdA.toLowerCase(), userIdB.toLowerCase()].sort();
  return `DM:${a}:${b}`;
}

async function resolveChatTarget(
  rawChannelOrThread: unknown,
  rawRecipientId: unknown,
  currentUserId: string
): Promise<
  | { ok: true; kind: 'ROLE'; threadKey: ChatChannelRole; recipientId: null }
  | { ok: true; kind: 'DM'; threadKey: string; recipientId: string }
  | { ok: false; status: number; code: string; error: string }
> {
  const explicitRecipient = typeof rawRecipientId === 'string' ? rawRecipientId.trim() : '';
  const rawThread = typeof rawChannelOrThread === 'string' ? rawChannelOrThread.trim() : '';

  let peerId = '';
  if (explicitRecipient) {
    peerId = explicitRecipient;
  } else if (rawThread.toUpperCase().startsWith('DM:')) {
    const parts = rawThread.slice(3).split(':').filter(Boolean);
    if (parts.length === 1) {
      peerId = parts[0];
    } else if (parts.length === 2) {
      const [idA, idB] = parts.map((p) => p.toLowerCase());
      const me = currentUserId.toLowerCase();
      if (me !== idA && me !== idB) {
        return {
          ok: false,
          status: 403,
          code: 'DM_FORBIDDEN',
          error: 'Anda tidak memiliki akses ke percakapan pribadi ini.',
        };
      }
      peerId = me === idA ? idB : idA;
    } else {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_THREAD',
        error: 'Format ruang percakapan pribadi tidak valid.',
      };
    }
  } else {
    const upper = (rawThread || 'ALL').toUpperCase();
    if (!ALLOWED_CHANNEL_SET.has(upper)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CHANNEL',
        error: 'Saluran peran tidak valid.',
      };
    }
    return {
      ok: true,
      kind: 'ROLE',
      threadKey: upper as ChatChannelRole,
      recipientId: null,
    };
  }

  if (!isValidUuid(peerId)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_RECIPIENT',
      error: 'ID akun penerima tidak valid.',
    };
  }

  if (peerId.toLowerCase() === currentUserId.toLowerCase()) {
    return {
      ok: false,
      status: 400,
      code: 'CANNOT_CHAT_SELF',
      error: 'Pilih akun karyawan lain untuk memulai percakapan pribadi.',
    };
  }

  const peerRows = await db
    .select({
      id: users.id,
      isActive: users.isActive,
      registrationStatus: users.registrationStatus,
      roleId: users.roleId,
    })
    .from(users)
    .where(eq(users.id, peerId))
    .limit(1);

  if (
    peerRows.length === 0 ||
    !peerRows[0].isActive ||
    peerRows[0].registrationStatus !== 'APPROVED' ||
    !peerRows[0].roleId
  ) {
    return {
      ok: false,
      status: 404,
      code: 'RECIPIENT_NOT_FOUND',
      error: 'Akun penerima tidak ditemukan atau tidak aktif.',
    };
  }

  return {
    ok: true,
    kind: 'DM',
    threadKey: buildDmThreadKey(currentUserId, peerRows[0].id),
    recipientId: peerRows[0].id,
  };
}

function formatMessageRows(
  rows: Array<{
    msg: typeof teamChatMessages.$inferSelect;
    senderName: string | null;
    senderNik: string | null;
    senderAvatarUrl: string | null;
  }>,
  attachmentsByMsg: Map<string, ChatAttachmentItem[]>,
  replyMetaById: Map<
    string,
    {
      id: string;
      senderName: string;
      senderRoleId: string;
      content: string;
      attachmentCount: number;
    }
  >
): TeamChatMessage[] {
  return rows.map(({ msg, senderName, senderNik, senderAvatarUrl }) => ({
    id: msg.id,
    channelRole: msg.channelRole,
    senderId: msg.senderId,
    recipientId: msg.recipientId ?? null,
    senderNik: senderNik || '-',
    senderName: senderName || 'Pengguna',
    senderRoleId: msg.senderRoleId,
    senderAvatarUrl: senderAvatarUrl ?? null,
    content: msg.content,
    replyTo: msg.replyToId ? replyMetaById.get(msg.replyToId) ?? null : null,
    attachments: attachmentsByMsg.get(msg.id) ?? [],
    createdAt: msg.createdAt.toISOString(),
  }));
}

/**
 * GET /api/chat/summary
 * Returns role channels AND all active registered accounts for direct 1-on-1 messaging,
 * with accurate unread counts and latest message previews.
 */
chatRouter.get('/api/chat/summary', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const onlineSet = getOnlineChatUserIds();

    // 1. All active approved accounts (used both for role member counts and DM contact list)
    const activeUsers = await db
      .select({
        id: users.id,
        nik: users.nik,
        name: users.name,
        roleId: users.roleId,
        department: users.department,
        jobTitle: users.jobTitle,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(and(eq(users.isActive, true), eq(users.registrationStatus, 'APPROVED')))
      .orderBy(asc(users.nik), asc(users.name));

    const roleCountMap = new Map<string, number>();
    for (const u of activeUsers) {
      if (u.roleId) {
        roleCountMap.set(u.roleId, (roleCountMap.get(u.roleId) ?? 0) + 1);
      }
    }

    // 2. Unread counts across ALL channels + DM threads where current user participates
    const unreadRows = await db.execute(sql`
      SELECT
        m.channel_role AS "threadKey",
        COUNT(*) FILTER (
          WHERE m.sender_id <> ${userId}::uuid
            AND (r.last_read_at IS NULL OR m.created_at > r.last_read_at)
        )::int AS "unreadCount"
      FROM team_chat_messages m
      LEFT JOIN team_chat_reads r
        ON r.channel_role = m.channel_role
       AND r.user_id = ${userId}::uuid
      WHERE m.recipient_id IS NULL
         OR m.sender_id = ${userId}::uuid
         OR m.recipient_id = ${userId}::uuid
      GROUP BY m.channel_role
    `);

    const unreadMap = new Map<string, number>();
    for (const row of unreadRows.rows as Array<{ threadKey: string; unreadCount: number }>) {
      unreadMap.set(row.threadKey, Number(row.unreadCount || 0));
    }

    // 3. Latest message across visible role channels & user's DM threads
    const latestRows = await db.execute(sql`
      SELECT DISTINCT ON (m.channel_role)
        m.id,
        m.channel_role AS "threadKey",
        m.sender_id AS "senderId",
        m.sender_role_id AS "senderRoleId",
        m.content,
        m.created_at AS "createdAt",
        u.name AS "senderName",
        (SELECT COUNT(*)::int FROM team_chat_attachments a WHERE a.message_id = m.id) AS "attachmentCount"
      FROM team_chat_messages m
      LEFT JOIN users u ON u.id = m.sender_id
      WHERE m.recipient_id IS NULL
         OR m.sender_id = ${userId}::uuid
         OR m.recipient_id = ${userId}::uuid
      ORDER BY m.channel_role, m.created_at DESC
    `);

    const latestMap = new Map<
      string,
      {
        id: string;
        senderId: string;
        senderName: string;
        senderRoleId: string;
        content: string;
        attachmentCount: number;
        createdAt: string;
      }
    >();
    for (const row of latestRows.rows as any[]) {
      latestMap.set(row.threadKey, {
        id: row.id,
        senderId: row.senderId,
        senderName: row.senderName || 'Pengguna',
        senderRoleId: row.senderRoleId,
        content: row.content || '',
        attachmentCount: Number(row.attachmentCount || 0),
        createdAt: new Date(row.createdAt).toISOString(),
      });
    }

    let totalUnread = 0;
    const channels = CHAT_CHANNELS.map((ch) => {
      const unreadCount = unreadMap.get(ch.channelRole) ?? 0;
      totalUnread += unreadCount;
      const activeMembersCount =
        ch.channelRole === 'ALL' ? activeUsers.length : roleCountMap.get(ch.channelRole) ?? 0;
      const latest = latestMap.get(ch.channelRole) ?? null;

      return {
        channelRole: ch.channelRole,
        label: ch.label,
        description: ch.description,
        activeMembersCount,
        unreadCount,
        lastMessage: latest
          ? {
              id: latest.id,
              senderName: latest.senderName,
              senderRoleId: latest.senderRoleId,
              content: latest.content,
              attachmentCount: latest.attachmentCount,
              createdAt: latest.createdAt,
            }
          : null,
      };
    });

    const directContacts: ChatDirectContact[] = activeUsers
      .filter((u) => u.id !== userId && Boolean(u.roleId))
      .map((u) => {
        const threadKey = buildDmThreadKey(userId, u.id);
        const unreadCount = unreadMap.get(threadKey) ?? 0;
        totalUnread += unreadCount;
        const latest = latestMap.get(threadKey) ?? null;

        return {
          userId: u.id,
          nik: u.nik,
          name: u.name,
          roleId: u.roleId!,
          department: u.department ?? null,
          jobTitle: u.jobTitle ?? null,
          avatarUrl: u.avatarUrl ?? null,
          threadKey,
          isOnline: onlineSet.has(u.id),
          unreadCount,
          lastMessage: latest
            ? {
                id: latest.id,
                senderId: latest.senderId,
                senderName: latest.senderName,
                content: latest.content,
                attachmentCount: latest.attachmentCount,
                createdAt: latest.createdAt,
              }
            : null,
        };
      })
      .sort((a, b) => {
        // Unread first, then recent activity, then NIK ascending
        if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
        const tA = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
        const tB = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
        if (tA !== tB) return tB - tA;
        return a.nik.localeCompare(b.nik);
      });

    return res.json({
      data: {
        channels,
        directContacts,
        totalUnread,
      },
    });
  } catch (err) {
    console.error('GET /api/chat/summary error:', err);
    return res.status(500).json({ error: 'Gagal memuat ringkasan percakapan.' });
  }
});

/**
 * GET /api/chat/messages
 * Fetches persisted messages for a role channel OR a private 1-on-1 DM thread.
 */
chatRouter.get('/api/chat/messages', requireAuth, async (req: Request, res: Response) => {
  try {
    const target = await resolveChatTarget(
      req.query.channelRole,
      req.query.recipientId,
      req.user!.id
    );
    if ('error' in target) {
      return res.status(target.status).json({ error: target.error, code: target.code });
    }

    const rawLimit = Number(req.query.limit ?? 80);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(10, Math.floor(rawLimit))) : 80;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const beforeRaw = typeof req.query.before === 'string' ? req.query.before.trim() : '';

    const conditions = [eq(teamChatMessages.channelRole, target.threadKey)];

    if (beforeRaw) {
      const parsedDate = new Date(beforeRaw);
      if (!Number.isNaN(parsedDate.getTime())) {
        conditions.push(lt(teamChatMessages.createdAt, parsedDate));
      }
    }

    if (search) {
      const term = `%${search}%`;
      conditions.push(
        sql`(
          ${teamChatMessages.content} ILIKE ${term}
          OR EXISTS (
            SELECT 1 FROM team_chat_attachments a
            WHERE a.message_id = ${teamChatMessages.id}
              AND a.file_name ILIKE ${term}
          )
          OR EXISTS (
            SELECT 1 FROM users us
            WHERE us.id = ${teamChatMessages.senderId}
              AND (us.name ILIKE ${term} OR us.nik ILIKE ${term})
          )
        )`
      );
    }

    const descRows = await db
      .select({
        msg: teamChatMessages,
        senderName: users.name,
        senderNik: users.nik,
        senderAvatarUrl: users.avatarUrl,
      })
      .from(teamChatMessages)
      .leftJoin(users, eq(teamChatMessages.senderId, users.id))
      .where(and(...conditions))
      .orderBy(desc(teamChatMessages.createdAt))
      .limit(limit);

    const rows = descRows.reverse();
    const messageIds = rows.map((r) => r.msg.id);

    const attachmentsByMsg = new Map<string, ChatAttachmentItem[]>();
    if (messageIds.length > 0) {
      const attRows = await db
        .select({
          id: teamChatAttachments.id,
          messageId: teamChatAttachments.messageId,
          fileName: teamChatAttachments.fileName,
          mimeType: teamChatAttachments.mimeType,
          fileSize: teamChatAttachments.fileSize,
          isImage: teamChatAttachments.isImage,
        })
        .from(teamChatAttachments)
        .where(inArray(teamChatAttachments.messageId, messageIds));

      for (const att of attRows) {
        const list = attachmentsByMsg.get(att.messageId) ?? [];
        list.push({
          id: att.id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          fileSize: att.fileSize,
          isImage: att.isImage,
        });
        attachmentsByMsg.set(att.messageId, list);
      }
    }

    const replyIds = Array.from(
      new Set(rows.map((r) => r.msg.replyToId).filter((id): id is string => Boolean(id)))
    );
    const replyMetaById = new Map<
      string,
      {
        id: string;
        senderName: string;
        senderRoleId: string;
        content: string;
        attachmentCount: number;
      }
    >();

    if (replyIds.length > 0) {
      const replyRows = await db
        .select({
          id: teamChatMessages.id,
          senderRoleId: teamChatMessages.senderRoleId,
          content: teamChatMessages.content,
          senderName: users.name,
          attachmentCount: sql<number>`(SELECT COUNT(*)::int FROM team_chat_attachments a WHERE a.message_id = ${teamChatMessages.id})`,
        })
        .from(teamChatMessages)
        .leftJoin(users, eq(teamChatMessages.senderId, users.id))
        .where(inArray(teamChatMessages.id, replyIds));

      for (const rr of replyRows) {
        replyMetaById.set(rr.id, {
          id: rr.id,
          senderName: rr.senderName || 'Pengguna',
          senderRoleId: rr.senderRoleId,
          content: rr.content,
          attachmentCount: Number(rr.attachmentCount || 0),
        });
      }
    }

    const data = formatMessageRows(rows, attachmentsByMsg, replyMetaById);

    return res.json({
      data,
      threadKey: target.threadKey,
      hasMore: rows.length === limit,
    });
  } catch (err) {
    console.error('GET /api/chat/messages error:', err);
    return res.status(500).json({ error: 'Gagal memuat riwayat percakapan.' });
  }
});

/**
 * POST /api/chat/channels/:channelRole/read
 * Marks a role channel or DM thread as read up to NOW for the current user.
 */
chatRouter.post('/api/chat/channels/:channelRole/read', requireAuth, async (req: Request, res: Response) => {
  try {
    const target = await resolveChatTarget(
      req.params.channelRole,
      req.body?.recipientId,
      req.user!.id
    );
    if ('error' in target) {
      return res.status(target.status).json({ error: target.error, code: target.code });
    }

    const now = new Date();
    await db
      .insert(teamChatReads)
      .values({
        userId: req.user!.id,
        channelRole: target.threadKey,
        lastReadAt: now,
      })
      .onConflictDoUpdate({
        target: [teamChatReads.userId, teamChatReads.channelRole],
        set: { lastReadAt: now },
      });

    return res.json({ ok: true, threadKey: target.threadKey, lastReadAt: now.toISOString() });
  } catch (err) {
    console.error('POST /api/chat/channels/:channelRole/read error:', err);
    return res.status(500).json({ error: 'Gagal memperbarui status baca.' });
  }
});

/**
 * POST /api/chat/messages
 * Persists message + validated image/file attachments in Cloud SQL and broadcasts via WebSocket.
 */
chatRouter.post('/api/chat/messages', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const target = await resolveChatTarget(
      req.body?.channelRole,
      req.body?.recipientId,
      user.id
    );
    if ('error' in target) {
      return res.status(target.status).json({ error: target.error, code: target.code });
    }

    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (content.length > 4000) {
      return res.status(400).json({
        error: 'Pesan terlalu panjang (maksimal 4.000 karakter).',
        code: 'MESSAGE_TOO_LONG',
      });
    }

    const rawAttachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    if (rawAttachments.length > MAX_FILES_PER_MESSAGE) {
      return res.status(400).json({
        error: `Maksimal ${MAX_FILES_PER_MESSAGE} lampiran per pesan.`,
        code: 'TOO_MANY_ATTACHMENTS',
      });
    }

    if (!content && rawAttachments.length === 0) {
      return res.status(400).json({
        error: 'Tulis pesan atau lampirkan gambar/file terlebih dahulu.',
        code: 'EMPTY_MESSAGE',
      });
    }

    let validReplyToId: string | null = null;
    let replyPreview: TeamChatMessage['replyTo'] = null;
    if (req.body?.replyToId) {
      const candidateReply = String(req.body.replyToId).trim();
      if (!isValidUuid(candidateReply)) {
        return res.status(400).json({ error: 'Referensi pesan balasan tidak valid.' });
      }
      const replyTarget = await db
        .select({
          id: teamChatMessages.id,
          channelRole: teamChatMessages.channelRole,
          senderRoleId: teamChatMessages.senderRoleId,
          content: teamChatMessages.content,
          senderName: users.name,
          attachmentCount: sql<number>`(SELECT COUNT(*)::int FROM team_chat_attachments a WHERE a.message_id = ${teamChatMessages.id})`,
        })
        .from(teamChatMessages)
        .leftJoin(users, eq(teamChatMessages.senderId, users.id))
        .where(eq(teamChatMessages.id, candidateReply))
        .limit(1);

      if (replyTarget.length === 0 || replyTarget[0].channelRole !== target.threadKey) {
        return res.status(400).json({ error: 'Pesan yang dibalas tidak ditemukan di percakapan ini.' });
      }
      validReplyToId = replyTarget[0].id;
      replyPreview = {
        id: replyTarget[0].id,
        senderName: replyTarget[0].senderName || 'Pengguna',
        senderRoleId: replyTarget[0].senderRoleId,
        content: replyTarget[0].content,
        attachmentCount: Number(replyTarget[0].attachmentCount || 0),
      };
    }

    const validatedAttachments: Array<{
      fileName: string;
      mimeType: string;
      fileSize: number;
      isImage: boolean;
      dataBase64: string;
    }> = [];

    let totalBytes = 0;
    for (const item of rawAttachments) {
      const mimeType = typeof item?.mimeType === 'string' ? item.mimeType.trim().toLowerCase() : '';
      const isImage = SAFE_IMAGE_MIMES.has(mimeType);
      const isAllowedFile = isImage || SAFE_FILE_MIMES.has(mimeType);
      if (!isAllowedFile) {
        return res.status(400).json({
          error: `Tipe file "${mimeType || 'tidak dikenal'}" tidak didukung. Gunakan JPG, PNG, WebP, GIF, PDF, Office, CSV, TXT, atau ZIP.`,
          code: 'UNSUPPORTED_FILE_TYPE',
        });
      }

      const cleanBase64 = normalizeBase64Payload(item?.dataBase64);
      if (!cleanBase64) {
        return res.status(400).json({
          error: 'Data lampiran tidak valid.',
          code: 'INVALID_ATTACHMENT_DATA',
        });
      }

      const decodedBuffer = Buffer.from(cleanBase64, 'base64');
      if (decodedBuffer.length === 0 || decodedBuffer.length > MAX_SINGLE_FILE_BYTES) {
        return res.status(400).json({
          error: 'Ukuran setiap file maksimal 5 MB.',
          code: 'ATTACHMENT_TOO_LARGE',
        });
      }

      totalBytes += decodedBuffer.length;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return res.status(400).json({
          error: 'Total ukuran seluruh lampiran dalam satu pesan maksimal 10 MB.',
          code: 'TOTAL_ATTACHMENTS_TOO_LARGE',
        });
      }

      validatedAttachments.push({
        fileName: sanitizeFileName(item?.fileName),
        mimeType,
        fileSize: decodedBuffer.length,
        isImage,
        dataBase64: cleanBase64,
      });
    }

    const result = await db.transaction(async (tx) => {
      const [insertedMsg] = await tx
        .insert(teamChatMessages)
        .values({
          channelRole: target.threadKey,
          senderId: user.id,
          recipientId: target.recipientId,
          senderRoleId: user.roleId,
          content,
          replyToId: validReplyToId,
        })
        .returning();

      const insertedAttachments: ChatAttachmentItem[] = [];
      if (validatedAttachments.length > 0) {
        const attRows = await tx
          .insert(teamChatAttachments)
          .values(
            validatedAttachments.map((att) => ({
              messageId: insertedMsg.id,
              fileName: att.fileName,
              mimeType: att.mimeType,
              fileSize: att.fileSize,
              isImage: att.isImage,
              dataBase64: att.dataBase64,
            }))
          )
          .returning({
            id: teamChatAttachments.id,
            fileName: teamChatAttachments.fileName,
            mimeType: teamChatAttachments.mimeType,
            fileSize: teamChatAttachments.fileSize,
            isImage: teamChatAttachments.isImage,
          });
        insertedAttachments.push(...attRows);
      }

      await tx
        .insert(teamChatReads)
        .values({
          userId: user.id,
          channelRole: target.threadKey,
          lastReadAt: insertedMsg.createdAt,
        })
        .onConflictDoUpdate({
          target: [teamChatReads.userId, teamChatReads.channelRole],
          set: { lastReadAt: insertedMsg.createdAt },
        });

      const [senderProfile] = await tx
        .select({
          nik: users.nik,
          name: users.name,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);

      const messagePayload: TeamChatMessage = {
        id: insertedMsg.id,
        channelRole: insertedMsg.channelRole,
        senderId: insertedMsg.senderId,
        recipientId: insertedMsg.recipientId ?? null,
        senderNik: senderProfile?.nik || user.nik,
        senderName: senderProfile?.name || user.name,
        senderRoleId: insertedMsg.senderRoleId,
        senderAvatarUrl: senderProfile?.avatarUrl ?? null,
        content: insertedMsg.content,
        replyTo: replyPreview,
        attachments: insertedAttachments,
        createdAt: insertedMsg.createdAt.toISOString(),
      };

      return messagePayload;
    });

    broadcastChatMessage(result);

    return res.status(201).json({ data: result });
  } catch (err) {
    console.error('POST /api/chat/messages error:', err);
    return res.status(500).json({ error: 'Gagal mengirim pesan percakapan.' });
  }
});

/**
 * GET /api/chat/attachments/:id
 * Serves persisted image/file bytes directly from Cloud SQL.
 * Enforces strict participant authorization for DM attachments.
 */
chatRouter.get('/api/chat/attachments/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!isValidUuid(id)) {
      return res.status(400).json({ error: 'ID lampiran tidak valid.' });
    }

    const rows = await db
      .select({
        att: teamChatAttachments,
        senderId: teamChatMessages.senderId,
        recipientId: teamChatMessages.recipientId,
      })
      .from(teamChatAttachments)
      .innerJoin(teamChatMessages, eq(teamChatAttachments.messageId, teamChatMessages.id))
      .where(eq(teamChatAttachments.id, id))
      .limit(1);

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Lampiran tidak ditemukan.' });
    }

    const { att, senderId, recipientId } = rows[0];
    if (recipientId && req.user!.id !== senderId && req.user!.id !== recipientId) {
      return res.status(403).json({
        error: 'Anda tidak memiliki izin mengakses lampiran percakapan pribadi ini.',
        code: 'DM_ATTACHMENT_FORBIDDEN',
      });
    }

    const buffer = Buffer.from(att.dataBase64, 'base64');
    const safeName = sanitizeFileName(att.fileName);
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    const dispositionType =
      att.isImage && SAFE_IMAGE_MIMES.has(att.mimeType) && !forceDownload ? 'inline' : 'attachment';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader(
      'Content-Disposition',
      `${dispositionType}; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );

    return res.send(buffer);
  } catch (err) {
    console.error('GET /api/chat/attachments/:id error:', err);
    return res.status(500).json({ error: 'Gagal memuat lampiran.' });
  }
});
