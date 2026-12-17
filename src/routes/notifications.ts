// src/routes/notifications.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { notifications, users } from '../db/schema.ts';
import { and, desc, eq, sql } from 'drizzle-orm';
import { requireAuth, hasPermission } from '../middleware/auth.ts';

export const notificationRouter = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/notifications
 * Returns notifications strictly scoped to the authenticated user's account.
 */
notificationRouter.get('/api/notifications', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const unreadOnly = req.query.unreadOnly === 'true';

    const whereClause = unreadOnly
      ? and(eq(notifications.userId, user.id), eq(notifications.isRead, false))
      : eq(notifications.userId, user.id);

    const [items, unreadRows] = await Promise.all([
      db
        .select({
          id: notifications.id,
          type: notifications.type,
          title: notifications.title,
          message: notifications.message,
          entityType: notifications.entityType,
          entityId: notifications.entityId,
          isRead: notifications.isRead,
          readAt: notifications.readAt,
          createdAt: notifications.createdAt,
        })
        .from(notifications)
        .where(whereClause)
        .orderBy(desc(notifications.createdAt))
        .limit(30),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false))),
    ]);

    let pendingUsersCount = 0;
    if (hasPermission(user, 'system:admin')) {
      const pendingRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.registrationStatus, 'PENDING'));
      pendingUsersCount = Number(pendingRows[0]?.count ?? 0);
    }

    return res.json({
      data: items,
      unreadCount: Number(unreadRows[0]?.count ?? 0),
      pendingUsersCount,
    });
  } catch (err) {
    console.error('GET /api/notifications error:', err);
    return res.status(500).json({ error: 'Gagal memuat notifikasi akun.' });
  }
});

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification owned by the authenticated user as read.
 */
notificationRouter.patch('/api/notifications/:id/read', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const notifId = req.params.id;
    if (!UUID_REGEX.test(notifId)) {
      return res.status(400).json({ error: 'ID notifikasi tidak valid.', code: 'INVALID_UUID' });
    }

    const updated = await db
      .update(notifications)
      .set({
        isRead: true,
        readAt: new Date(),
      })
      .where(and(eq(notifications.id, notifId), eq(notifications.userId, user.id)))
      .returning({
        id: notifications.id,
        isRead: notifications.isRead,
        readAt: notifications.readAt,
      });

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Notifikasi tidak ditemukan.', code: 'NOT_FOUND' });
    }

    return res.json({ data: updated[0] });
  } catch (err) {
    console.error('PATCH /api/notifications/:id/read error:', err);
    return res.status(500).json({ error: 'Gagal menandai notifikasi sebagai dibaca.' });
  }
});

/**
 * POST /api/notifications/read-all
 * Marks all unread notifications for the authenticated user as read.
 */
notificationRouter.post('/api/notifications/read-all', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    await db
      .update(notifications)
      .set({
        isRead: true,
        readAt: new Date(),
      })
      .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));

    return res.json({ ok: true, message: 'Semua notifikasi ditandai sudah dibaca.' });
  } catch (err) {
    console.error('POST /api/notifications/read-all error:', err);
    return res.status(500).json({ error: 'Gagal menandai semua notifikasi sebagai dibaca.' });
  }
});
