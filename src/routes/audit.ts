// src/routes/audit.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { sql, SQL } from 'drizzle-orm';
import { requireAuth, hasPermission } from '../middleware/auth.ts';
import { isValidDateInput, isValidUuid } from '../lib/validation.ts';

export const auditRouter = Router();

const AUTH_NOISE_ACTIONS = ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'ACCESS_DENIED'];
const AUTH_SECURITY_ACTIONS = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'ACCESS_DENIED',
  'CHANGE_PASSWORD',
  'ADMIN_RESET_PASSWORD',
  'ROLE_CHANGE',
  'USER_ACTIVATED',
  'USER_DEACTIVATED',
];

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'token',
  'secret',
  'userPermissions',
]);

function sanitizeAuditJson(obj: unknown): Record<string, any> | null {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const cleaned: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj as Record<string, any>)) {
    if (SENSITIVE_KEYS.has(k)) continue;
    cleaned[k] = v;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

/**
 * GET /api/audit-logs
 * Global & role-scoped immutable audit activity history with resolved labels & user references.
 */
auditRouter.get('/api/audit-logs', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const {
      scopeCategory = 'DATA',
      entity,
      action,
      userId,
      search,
      startDate,
      endDate,
      page = '1',
      limit = '30',
    } = req.query as Record<string, string | undefined>;

    const canViewAll =
      ['MASTER_ADMIN', 'MANAGEMENT', 'SUPERVISOR', 'ADMIN_LEADS'].includes(user.roleId) ||
      hasPermission(user, 'system:admin') ||
      hasPermission(user, 'master:read_all') ||
      hasPermission(user, 'lead:view_all');

    const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit || '30', 10) || 30));
    const offset = (pageNum - 1) * limitNum;

    const conditions: SQL[] = [];

    const publicAuditExclusionSql = sql`(
      NOT (a.entity = 'leads' AND EXISTS (
        SELECT 1 FROM leads lp WHERE lp.id::text = a.entity_id AND lp.origin_type = 'MARKETING_SELF_SOURCED'
      ))
      AND NOT (a.entity = 'follow_ups' AND EXISTS (
        SELECT 1 FROM leads lp WHERE lp.id::text = (a.new_value->>'leadId') AND lp.origin_type = 'MARKETING_SELF_SOURCED'
      ))
      AND NOT (a.entity = 'bookings' AND EXISTS (
        SELECT 1 FROM bookings bp JOIN leads lp ON bp.lead_id = lp.id
        WHERE bp.id::text = a.entity_id AND lp.origin_type = 'MARKETING_SELF_SOURCED'
      ))
      AND NOT (a.entity = 'payments' AND EXISTS (
        SELECT 1 FROM bookings bp JOIN leads lp ON bp.lead_id = lp.id
        WHERE bp.id::text = (a.new_value->>'bookingId') AND lp.origin_type = 'MARKETING_SELF_SOURCED'
      ))
      AND NOT (a.entity = 'lead_relations' AND EXISTS (
        SELECT 1 FROM leads lp
        WHERE (lp.id::text = (a.new_value->>'leadId') OR lp.id::text = (a.new_value->>'relatedLeadId'))
          AND lp.origin_type = 'MARKETING_SELF_SOURCED'
      ))
      AND NOT (a.entity = 'customers' AND (
        EXISTS (
          SELECT 1 FROM leads lp
          WHERE lp.customer_id::text = a.entity_id AND lp.is_deleted = false AND lp.origin_type = 'MARKETING_SELF_SOURCED'
        )
        AND NOT EXISTS (
          SELECT 1 FROM leads lpub
          WHERE lpub.customer_id::text = a.entity_id AND lpub.is_deleted = false AND lpub.origin_type != 'MARKETING_SELF_SOURCED'
        )
        AND NOT EXISTS (
          SELECT 1 FROM cs_tickets t
          WHERE t.customer_id::text = a.entity_id AND t.is_deleted = false
        )
      ))
    )`;

    // 1. Role-based visibility scope
    if (!canViewAll) {
      if (user.roleId === 'MARKETING') {
        conditions.push(sql`(
          a.user_id = ${user.id}
          OR (a.entity = 'leads' AND EXISTS (
            SELECT 1 FROM leads l_sc
            WHERE l_sc.id::text = a.entity_id
              AND (
                (l_sc.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l_sc.assigned_to, l_sc.created_by) = ${user.id})
                OR (l_sc.origin_type != 'MARKETING_SELF_SOURCED' AND l_sc.assigned_to = ${user.id})
              )
          ))
          OR (a.entity = 'bookings' AND EXISTS (
            SELECT 1 FROM bookings b_sc
            JOIN leads l_bsc ON b_sc.lead_id = l_bsc.id
            WHERE b_sc.id::text = a.entity_id AND (
              (l_bsc.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l_bsc.assigned_to, l_bsc.created_by) = ${user.id})
              OR (l_bsc.origin_type != 'MARKETING_SELF_SOURCED' AND (
                l_bsc.assigned_to = ${user.id}
                OR b_sc.closing_owner_id = ${user.id}
                OR b_sc.co_contributor_id = ${user.id}
                OR b_sc.created_by = ${user.id}
              ))
            )
          ))
          OR (a.entity = 'lead_relations' AND EXISTS (
            SELECT 1 FROM leads l_rel
            WHERE (l_rel.id::text = a.new_value->>'leadId' OR l_rel.id::text = a.new_value->>'relatedLeadId')
              AND l_rel.origin_type != 'MARKETING_SELF_SOURCED'
              AND l_rel.assigned_to = ${user.id}
          ))
        )`);
      } else if (user.roleId === 'CUSTOMER_SERVICE') {
        conditions.push(sql`(
          a.user_id = ${user.id}
          OR a.entity = 'cs_tickets'
        )`);
      } else {
        conditions.push(sql`a.user_id = ${user.id}`);
      }
      // Never expose system permission diagnostics to non-admin roles
      conditions.push(sql`a.action != 'ACCESS_DENIED'`);
    } else {
      conditions.push(publicAuditExclusionSql);
    }

    // 2. Scope Category filter ('DATA' default hides pure login/access noise)
    const normalizedCategory = (scopeCategory || 'DATA').toUpperCase();
    if (normalizedCategory === 'DATA') {
      const noiseList = sql.join(
        AUTH_NOISE_ACTIONS.map((act) => sql`${act}`),
        sql`, `
      );
      conditions.push(sql`a.action NOT IN (${noiseList})`);
    } else if (normalizedCategory === 'AUTH') {
      const authList = sql.join(
        AUTH_SECURITY_ACTIONS.map((act) => sql`${act}`),
        sql`, `
      );
      conditions.push(sql`a.action IN (${authList})`);
    }

    // 3. Entity filter
    if (entity && entity.trim()) {
      conditions.push(sql`a.entity = ${entity.trim()}`);
    }

    // 4. Action filter
    if (action && action.trim()) {
      conditions.push(sql`a.action = ${action.trim()}`);
    }

    // 5. Actor filter (only honored for global viewers)
    if (canViewAll && userId && isValidUuid(userId)) {
      conditions.push(sql`a.user_id = ${userId}`);
    }

    // 6. Date range filters (Asia/Jakarta calendar days)
    if (startDate) {
      if (!isValidDateInput(startDate)) {
        return res.status(400).json({ error: 'Invalid startDate format', code: 'INVALID_DATE' });
      }
      conditions.push(sql`(a.timestamp AT TIME ZONE 'Asia/Jakarta')::date >= ${startDate.trim()}::date`);
    }
    if (endDate) {
      if (!isValidDateInput(endDate)) {
        return res.status(400).json({ error: 'Invalid endDate format', code: 'INVALID_DATE' });
      }
      conditions.push(sql`(a.timestamp AT TIME ZONE 'Asia/Jakarta')::date <= ${endDate.trim()}::date`);
    }

    // 7. Search across actor, entity labels, action, or serialized change values
    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push(sql`(
        u.name ILIKE ${term}
        OR u.nik ILIKE ${term}
        OR u.email ILIKE ${term}
        OR a.action ILIKE ${term}
        OR a.entity ILIKE ${term}
        OR a.entity_id ILIKE ${term}
        OR l.lead_number ILIKE ${term}
        OR lc.contact_name ILIKE ${term}
        OR b.booking_number ILIKE ${term}
        OR bc.contact_name ILIKE ${term}
        OR ct.ticket_number ILIKE ${term}
        OR ct.subject ILIKE ${term}
        OR c.contact_name ILIKE ${term}
        OR c.company_name ILIKE ${term}
        OR tu.name ILIKE ${term}
        OR sv.name ILIKE ${term}
        OR fl.lead_number ILIKE ${term}
        OR pb.booking_number ILIKE ${term}
        OR COALESCE(a.old_value::text, '') ILIKE ${term}
        OR COALESCE(a.new_value::text, '') ILIKE ${term}
      )`);
    }

    const whereClause =
      conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;

    const baseJoins = sql`
      FROM audit_logs a
      LEFT JOIN users u ON a.user_id = u.id
      LEFT JOIN leads l ON a.entity = 'leads' AND a.entity_id = l.id::text
      LEFT JOIN customers lc ON l.customer_id = lc.id
      LEFT JOIN bookings b ON a.entity = 'bookings' AND a.entity_id = b.id::text
      LEFT JOIN customers bc ON b.customer_id = bc.id
      LEFT JOIN cs_tickets ct ON a.entity = 'cs_tickets' AND a.entity_id = ct.id::text
      LEFT JOIN customers ctc ON ct.customer_id = ctc.id
      LEFT JOIN customers c ON a.entity = 'customers' AND a.entity_id = c.id::text
      LEFT JOIN users tu ON a.entity = 'users' AND a.entity_id = tu.id::text
      LEFT JOIN services sv ON a.entity = 'services' AND a.entity_id = sv.id::text
      LEFT JOIN leads fl ON a.entity = 'follow_ups' AND (a.new_value->>'leadId') = fl.id::text
      LEFT JOIN customers flc ON fl.customer_id = flc.id
      LEFT JOIN bookings pb ON a.entity = 'payments' AND (a.new_value->>'bookingId') = pb.id::text
      LEFT JOIN customers pbc ON pb.customer_id = pbc.id
      LEFT JOIN leads rl1 ON a.entity = 'lead_relations' AND (a.new_value->>'leadId') = rl1.id::text
      LEFT JOIN leads rl2 ON a.entity = 'lead_relations' AND (a.new_value->>'relatedLeadId') = rl2.id::text
    `;

    const hasSearch = Boolean(search && search.trim());
    const countRes = await db.execute(
      canViewAll && !hasSearch
        ? sql`
            SELECT COUNT(*)::int AS total
            FROM audit_logs a
            ${whereClause}
          `
        : sql`
            SELECT COUNT(*)::int AS total
            ${baseJoins}
            ${whereClause}
          `
    );
    const total = Number(countRes.rows[0]?.total || 0);

    const rowsRes = await db.execute(sql`
      SELECT
        a.id,
        a.user_id AS "userId",
        a.action,
        a.entity,
        a.entity_id AS "entityId",
        a.old_value AS "oldValue",
        a.new_value AS "newValue",
        a.timestamp,
        u.name AS "actorName",
        u.nik AS "actorNik",
        u.email AS "actorEmail",
        u.role_id AS "actorRoleId",
        l.lead_number AS "leadNumber",
        lc.contact_name AS "leadCustomerName",
        b.booking_number AS "bookingNumber",
        bc.contact_name AS "bookingCustomerName",
        ct.ticket_number AS "ticketNumber",
        ct.subject AS "ticketSubject",
        ctc.contact_name AS "ticketCustomerName",
        c.contact_name AS "customerName",
        c.company_name AS "customerCompany",
        tu.name AS "targetUserName",
        tu.nik AS "targetUserNik",
        tu.email AS "targetUserEmail",
        sv.name AS "serviceName",
        fl.id::text AS "followUpLeadId",
        fl.lead_number AS "followUpLeadNumber",
        flc.contact_name AS "followUpCustomerName",
        pb.id::text AS "paymentBookingId",
        pb.booking_number AS "paymentBookingNumber",
        pbc.contact_name AS "paymentCustomerName",
        rl1.assigned_to AS "rl1AssignedTo",
        rl2.assigned_to AS "rl2AssignedTo"
      ${baseJoins}
      ${whereClause}
      ORDER BY a.timestamp DESC
      LIMIT ${limitNum} OFFSET ${offset}
    `);

    // Resolve any UUID references inside oldValue / newValue (e.g. assignedTo) into human names
    const referencedUserIds = new Set<string>();
    for (const r of rowsRes.rows as any[]) {
      for (const obj of [r.oldValue, r.newValue]) {
        if (obj && typeof obj === 'object') {
          for (const key of [
            'assignedTo',
            'previousAssigneeId',
            'newAssigneeId',
            'initialOwnerId',
            'closingOwnerId',
            'previousClosingOwnerId',
            'newClosingOwnerId',
            'coContributorId',
          ]) {
            const val = obj[key];
            if (typeof val === 'string' && isValidUuid(val)) {
              referencedUserIds.add(val);
            }
          }
        }
      }
    }

    const userNamesMap: Record<string, string> = {};
    if (referencedUserIds.size > 0) {
      const idList = Array.from(referencedUserIds);
      const idSql = sql.join(idList.map((id) => sql`${id}::uuid`), sql`, `);
      const uRows = await db.execute(sql`
        SELECT id::text AS id, name FROM users WHERE id IN (${idSql})
      `);
      for (const ur of uRows.rows as any[]) {
        userNamesMap[ur.id] = ur.name;
      }
    }

    const canOpenLeads = hasPermission(user, 'lead:view_all') || hasPermission(user, 'lead:view_assigned');
    const canOpenBookings = hasPermission(user, 'booking:view_all') || hasPermission(user, 'booking:view_own');
    const canOpenCs = hasPermission(user, 'cs:view') || hasPermission(user, 'cs:manage');
    const canOpenCustomers =
      hasPermission(user, 'customer:view_all') ||
      hasPermission(user, 'customer:view_assigned_scope') ||
      hasPermission(user, 'customer:view_cs_scope');

    const data = (rowsRes.rows as any[]).map((r) => {
      let entityLabel = r.entityId;
      let entitySublabel: string | null = null;
      let targetEntityType: string | null = null;
      let targetEntityId: string | null = null;

      if (r.entity === 'leads') {
        entityLabel = r.leadNumber || `Lead (${String(r.entityId).slice(0, 8)})`;
        entitySublabel = r.leadCustomerName || null;
        if (canOpenLeads) {
          targetEntityType = 'leads';
          targetEntityId = r.entityId;
        }
      } else if (r.entity === 'bookings') {
        entityLabel = r.bookingNumber || `Booking (${String(r.entityId).slice(0, 8)})`;
        entitySublabel = r.bookingCustomerName || null;
        if (canOpenBookings) {
          targetEntityType = 'bookings';
          targetEntityId = r.entityId;
        }
      } else if (r.entity === 'cs_tickets') {
        entityLabel = r.ticketNumber || `Tiket (${String(r.entityId).slice(0, 8)})`;
        entitySublabel = r.ticketSubject || r.ticketCustomerName || null;
        if (canOpenCs) {
          targetEntityType = 'cs_tickets';
          targetEntityId = r.entityId;
        }
      } else if (r.entity === 'customers') {
        entityLabel = r.customerName || `Pelanggan (${String(r.entityId).slice(0, 8)})`;
        entitySublabel = r.customerCompany || null;
        if (canOpenCustomers) {
          targetEntityType = 'customers';
          targetEntityId = r.entityId;
        }
      } else if (r.entity === 'users') {
        entityLabel = r.targetUserName || `Pengguna (${String(r.entityId).slice(0, 8)})`;
        entitySublabel = r.targetUserEmail || null;
        if (r.entityId === user.id) {
          targetEntityType = 'profile';
          targetEntityId = r.entityId;
        } else if (hasPermission(user, 'system:admin')) {
          targetEntityType = 'users';
          targetEntityId = r.entityId;
        }
      } else if (r.entity === 'services') {
        entityLabel = r.serviceName || r.newValue?.name || r.newValue?.code || 'Layanan';
        targetEntityType = hasPermission(user, 'master:read_all') ? 'master' : null;
        targetEntityId = r.entityId;
      } else if (r.entity === 'follow_ups') {
        entityLabel = r.followUpLeadNumber || 'Tindak Lanjut Lead';
        entitySublabel = r.followUpCustomerName || null;
        if (canOpenLeads && r.followUpLeadId) {
          targetEntityType = 'leads';
          targetEntityId = r.followUpLeadId;
        }
      } else if (r.entity === 'payments') {
        entityLabel =
          r.paymentBookingNumber || r.newValue?.bookingNumber || 'Pembayaran Booking';
        entitySublabel = r.paymentCustomerName || null;
        if (canOpenBookings && (r.paymentBookingId || r.newValue?.bookingId)) {
          targetEntityType = 'bookings';
          targetEntityId = r.paymentBookingId || r.newValue?.bookingId;
        }
      } else if (r.entity === 'lead_relations') {
        entityLabel = `${r.newValue?.leadNumber || 'Lead'} ↔ ${r.newValue?.relatedLeadNumber || 'Lead'}`;
        entitySublabel = r.newValue?.reason || r.oldValue?.reason || null;
        if (canViewAll) {
          if (r.newValue?.leadId) {
            targetEntityType = 'leads';
            targetEntityId = r.newValue.leadId;
          }
        } else if (r.rl1AssignedTo === user.id && r.newValue?.leadId) {
          targetEntityType = 'leads';
          targetEntityId = r.newValue.leadId;
        } else if (r.rl2AssignedTo === user.id && r.newValue?.relatedLeadId) {
          targetEntityType = 'leads';
          targetEntityId = r.newValue.relatedLeadId;
        }
      }

      return {
        id: r.id,
        userId: r.userId,
        actorName: r.actorName || 'Sistem',
        actorEmail: r.actorEmail || null,
        actorRoleId: r.actorRoleId || null,
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        entityLabel,
        entitySublabel,
        targetEntityType,
        targetEntityId,
        oldValue: sanitizeAuditJson(r.oldValue),
        newValue: sanitizeAuditJson(r.newValue),
        timestamp: r.timestamp,
      };
    });

    // Optional actor filter dropdown list for global viewers
    let actors: Array<{ id: string; name: string; roleId: string | null }> = [];
    if (canViewAll) {
      const actorsRes = await db.execute(sql`
        SELECT DISTINCT u.id, u.name, u.role_id AS "roleId"
        FROM audit_logs a
        JOIN users u ON a.user_id = u.id
        WHERE ${publicAuditExclusionSql}
        ORDER BY u.name ASC
      `);
      actors = actorsRes.rows as any[];
    }

    return res.json({
      data,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1,
        canViewAll,
        userNamesMap,
        actors,
      },
    });
  } catch (err) {
    console.error('GET /api/audit-logs error:', err);
    return res.status(500).json({ error: 'Gagal memuat log perubahan aktivitas.' });
  }
});
