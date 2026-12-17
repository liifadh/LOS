// src/services/audit.ts
import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';
import { AuditAction } from '../types/auth.ts';

export async function logAuditEvent(params: {
  userId: string;
  action: AuditAction;
  entity: string;
  entityId: string;
  oldValue?: Record<string, any> | null;
  newValue?: Record<string, any> | null;
  ipAddress?: string | null;
}) {
  try {
    const [inserted] = await db
      .insert(auditLogs)
      .values({
        userId: params.userId,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId,
        oldValue: params.oldValue ?? null,
        newValue: params.newValue ?? null,
        ipAddress: params.ipAddress ?? null,
      })
      .returning();
    return inserted;
  } catch (err) {
    console.error('Failed to log audit event:', err);
    // Don't throw error to avoid blocking transaction unless strictly necessary
    return null;
  }
}
