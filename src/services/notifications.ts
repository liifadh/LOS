// src/services/notifications.ts
import { db } from '../db/index.ts';
import { notifications, users } from '../db/schema.ts';
import { and, eq, inArray } from 'drizzle-orm';
import { RoleId } from '../types/auth.ts';

export type NotificationEntityType = 'leads' | 'bookings' | 'cs_tickets' | 'users' | 'profile' | 'customers';

export interface NotificationPayload {
  type: string;
  title: string;
  message: string;
  entityType?: NotificationEntityType | null;
  entityId?: string | null;
}

export async function createNotification(
  params: NotificationPayload & { userId: string }
): Promise<void> {
  if (!params.userId) return;
  try {
    await db.insert(notifications).values({
      userId: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
    });
  } catch (err) {
    console.error('Failed to create notification:', err);
  }
}

export async function createNotificationsForUsers(
  params: NotificationPayload & {
    userIds: Array<string | null | undefined>;
    excludeUserId?: string | null;
  }
): Promise<void> {
  const uniqueIds = Array.from(
    new Set(
      params.userIds.filter(
        (id): id is string =>
          typeof id === 'string' &&
          id.trim().length > 0 &&
          (!params.excludeUserId || id !== params.excludeUserId)
      )
    )
  );
  if (uniqueIds.length === 0) return;

  try {
    await db.insert(notifications).values(
      uniqueIds.map((userId) => ({
        userId,
        type: params.type,
        title: params.title,
        message: params.message,
        entityType: params.entityType ?? null,
        entityId: params.entityId ?? null,
      }))
    );
  } catch (err) {
    console.error('Failed to create notifications for users:', err);
  }
}

export async function notifyUsersByRoles(
  params: NotificationPayload & {
    roleIds: RoleId[];
    excludeUserId?: string | null;
  }
): Promise<void> {
  if (!params.roleIds.length) return;
  try {
    const activeTargets = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          inArray(users.roleId, params.roleIds),
          eq(users.isActive, true),
          eq(users.registrationStatus, 'APPROVED')
        )
      );

    await createNotificationsForUsers({
      userIds: activeTargets.map((u) => u.id),
      excludeUserId: params.excludeUserId,
      type: params.type,
      title: params.title,
      message: params.message,
      entityType: params.entityType,
      entityId: params.entityId,
    });
  } catch (err) {
    console.error('Failed to notify users by roles:', err);
  }
}
