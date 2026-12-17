// src/routes/leads.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { 
  leads, 
  customers, 
  services, 
  leadSources, 
  users, 
  bookings, 
  followUps, 
  leadReassignments,
  leadRelations,
} from '../db/schema.ts';
import { eq, and, sql, desc, or, ilike, type SQL } from 'drizzle-orm';
import { requireAuth, requirePermission, hasPermission } from '../middleware/auth.ts';
import { logAuditEvent } from '../services/audit.ts';
import { isValidUuid, isValidDateInput, TransactionHttpError, handleRouteError, isStaleTimestamp } from '../lib/validation.ts';
import { DbExecutor } from '../services/booking.ts';
import { createNotification, notifyUsersByRoles } from '../services/notifications.ts';
import { formatPipelineStage, formatFollowUpType } from '../lib/labels.ts';

export const leadRouter = Router();

function canonicalLeadPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

/**
 * Atomically generates next Lead ID in format HG-YYYY-XXXXXX (e.g. HG-2026-000001)
 */
async function generateLeadNumber(year?: number, executor: DbExecutor = db): Promise<string> {
  const jakartaYear = Number(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date())
  );
  const currentYear =
    Number.isInteger(year) && year! >= 2000 && year! <= 9999
      ? year!
      : Number.isInteger(jakartaYear)
      ? jakartaYear
      : new Date().getFullYear();
  const seqKey = `LEAD_${currentYear}`;
  const seqRes = await executor.execute(sql`
    INSERT INTO lead_sequences (id, last_number)
    VALUES (${seqKey}, 1)
    ON CONFLICT (id) DO UPDATE SET last_number = lead_sequences.last_number + 1
    RETURNING last_number
  `);
  const seqNum = Number(seqRes.rows[0]?.last_number || 1);
  return `HG-${currentYear}-${String(seqNum).padStart(6, '0')}`;
}

// Helper to compute SLA status
function computeSla(lead: {
  createdAt: Date | string;
  assignedAt?: Date | string | null;
  firstResponseAt?: Date | string | null;
  stage: string;
}) {
  const refTime = lead.assignedAt ? new Date(lead.assignedAt).getTime() : new Date(lead.createdAt).getTime();
  const now = Date.now();
  const ageMinutes = Math.max(0, Math.floor((now - refTime) / 60000));
  const ageHours = Math.round((ageMinutes / 60) * 10) / 10;

  // If first response already recorded or moved past LEAD, SLA is completed on time
  if (lead.firstResponseAt || lead.stage !== 'LEAD') {
    return { ageMinutes, ageHours, slaStatus: 'ON_TIME' as const };
  }

  // Awaiting first response thresholds (e.g. 2h warning, 4h overdue)
  if (ageMinutes <= 120) {
    return { ageMinutes, ageHours, slaStatus: 'ON_TIME' as const };
  } else if (ageMinutes <= 240) {
    return { ageMinutes, ageHours, slaStatus: 'DUE_SOON' as const };
  } else {
    return { ageMinutes, ageHours, slaStatus: 'OVERDUE' as const };
  }
}

/**
 * GET /api/leads
 * Scoped lead list with search, filter, pagination, derived SLA and derived closing status
 */
leadRouter.get('/api/leads', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const canViewAll = hasPermission(user, 'lead:view_all');
  const canViewAssigned = hasPermission(user, 'lead:view_assigned');

  if (!canViewAll && !canViewAssigned) {
    return res.status(403).json({
      error: 'Forbidden: No permission to view leads',
      code: 'FORBIDDEN_LEAD_VIEW',
    });
  }

  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
  const offset = (page - 1) * limit;

  // Filters
  const serviceId = req.query.service_id as string | undefined;
  const sourceId = req.query.source_id as string | undefined;
  const originType = req.query.origin_type as string | undefined;
  const stage = req.query.pipeline_stage as string | undefined;
  const closingStatus = req.query.closing_status as string | undefined;
  const slaStatus = req.query.sla_status as string | undefined;
  const followUpStatus = req.query.follow_up_status as string | undefined;
  const startDate = req.query.start_date as string | undefined;
  const endDate = req.query.end_date as string | undefined;
  const search = req.query.search ? String(req.query.search).trim() : '';

  // Validate UUID & date query filters
  if (serviceId && !isValidUuid(serviceId)) {
    return res.status(400).json({ error: 'Invalid service_id format', code: 'INVALID_UUID' });
  }
  if (sourceId && !isValidUuid(sourceId)) {
    return res.status(400).json({ error: 'Invalid source_id format', code: 'INVALID_UUID' });
  }
  if (startDate && !isValidDateInput(startDate)) {
    return res.status(400).json({ error: 'Invalid start_date format', code: 'INVALID_DATE' });
  }
  if (endDate && !isValidDateInput(endDate)) {
    return res.status(400).json({ error: 'Invalid end_date format', code: 'INVALID_DATE' });
  }

  // Scope enforcement + parameterized filters
  const conditions: SQL[] = [sql`l.is_deleted = false`];
  if (canViewAll) {
    // Public/company views strictly exclude private MARKETING_SELF_SOURCED leads
    conditions.push(sql`l.origin_type != 'MARKETING_SELF_SOURCED'`);
    const requestedAssignedTo = req.query.assigned_to as string | undefined;
    if (requestedAssignedTo) {
      if (requestedAssignedTo === 'UNASSIGNED') {
        conditions.push(sql`l.assigned_to IS NULL`);
      } else if (requestedAssignedTo === 'ASSIGNED') {
        conditions.push(sql`l.assigned_to IS NOT NULL`);
      } else {
        if (!isValidUuid(requestedAssignedTo)) {
          return res.status(400).json({ error: 'Invalid assigned_to format', code: 'INVALID_UUID' });
        }
        conditions.push(sql`l.assigned_to = ${requestedAssignedTo}`);
      }
    }
  } else {
    // Marketing scope: assigned company leads + own private self-sourced leads
    conditions.push(
      sql`(l.assigned_to = ${user.id} OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id}))`
    );
  }

  if (serviceId) conditions.push(sql`l.service_id = ${serviceId}`);
  if (sourceId) conditions.push(sql`l.source_id = ${sourceId}`);
  if (originType) conditions.push(sql`l.origin_type = ${originType}`);
  if (stage) conditions.push(sql`l.stage = ${stage}`);
  if (startDate) conditions.push(sql`(l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${startDate.trim()}::date`);
  if (endDate) conditions.push(sql`(l.created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${endDate.trim()}::date`);

  if (closingStatus) {
    if (closingStatus === 'CLOSED_WON') {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
      )`);
    } else if (closingStatus === 'ACTIVE') {
      conditions.push(sql`NOT EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
      )`);
    } else if (closingStatus === 'PROSPECTS') {
      conditions.push(sql`l.stage IN ('PELUANG', 'PENAWARAN', 'NEGOSIASI') AND NOT EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
      )`);
    } else {
      conditions.push(sql`NOT EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
      ) AND l.stage = ${closingStatus}`);
    }
  }

  if (slaStatus) {
    if (slaStatus === 'PENDING_ON_TIME') {
      conditions.push(sql`
        l.first_response_at IS NULL AND l.stage = 'LEAD'
        AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/60 <= 120
      `);
    } else if (slaStatus === 'ON_TIME') {
      conditions.push(sql`(
        l.first_response_at IS NOT NULL OR l.stage != 'LEAD'
        OR EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/60 <= 120
      )`);
    } else if (slaStatus === 'DUE_SOON') {
      conditions.push(sql`
        l.first_response_at IS NULL AND l.stage = 'LEAD'
        AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/60 > 120
        AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/60 <= 240
      `);
    } else if (slaStatus === 'OVERDUE') {
      conditions.push(sql`
        l.first_response_at IS NULL AND l.stage = 'LEAD'
        AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/60 > 240
      `);
    } else {
      return res.status(400).json({ error: 'Invalid sla_status filter', code: 'INVALID_SLA_STATUS' });
    }
  }

  if (followUpStatus) {
    const fuUserCond = canViewAll ? sql`` : sql`AND f.user_id = ${user.id}`;
    if (followUpStatus === 'DUE_TODAY') {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM follow_ups f
        WHERE f.lead_id = l.id AND f.due_date IS NOT NULL
          AND (f.due_date AT TIME ZONE 'Asia/Jakarta')::date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date
          ${fuUserCond}
      )`);
    } else if (followUpStatus === 'OVERDUE') {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM follow_ups f
        WHERE f.lead_id = l.id AND f.due_date IS NOT NULL
          AND (f.due_date AT TIME ZONE 'Asia/Jakarta')::date < (NOW() AT TIME ZONE 'Asia/Jakarta')::date
          ${fuUserCond}
      )`);
    } else {
      return res.status(400).json({ error: 'Invalid follow_up_status filter', code: 'INVALID_FOLLOWUP_STATUS' });
    }
  }

  if (search) {
    const pattern = `%${search}%`;
    conditions.push(sql`(
      c.contact_name ILIKE ${pattern}
      OR c.company_name ILIKE ${pattern}
      OR l.registered_name ILIKE ${pattern}
      OR l.need_description ILIKE ${pattern}
      OR l.lead_number ILIKE ${pattern}
      OR EXISTS (
        SELECT 1 FROM bookings bx
        WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.registered_name ILIKE ${pattern}
      )
    )`);
  }

  const whereClause = sql.join(conditions, sql` AND `);

  // Count total matching
  const countSql = sql`
    SELECT COUNT(*)::int as total
    FROM leads l
    JOIN customers c ON l.customer_id = c.id
    WHERE ${whereClause}
  `;
  const countRes = await db.execute(countSql);
  const totalCount = Number(countRes.rows[0]?.total || 0);

  // Main query with joined customer, service, source, users, attribution, and valid bookings check
  const dataSql = sql`
    SELECT 
      l.id,
      l.lead_number AS "leadNumber",
      l.customer_id AS "customerId",
      l.service_id AS "serviceId",
      l.source_id AS "sourceId",
      l.origin_type AS "originType",
      l.initial_owner_id AS "initialOwnerId",
      l.assigned_to AS "assignedTo",
      l.closing_owner_id AS "closingOwnerId",
      l.closing_attribution_status AS "closingAttributionStatus",
      l.attribution_notes AS "attributionNotes",
      l.registered_name AS "registeredName",
      l.created_by AS "createdBy",
      l.stage,
      l.priority,
      l.need_description AS "needDescription",
      l.budget,
      l.service_date AS "serviceDate",
      l.first_response_at AS "firstResponseAt",
      l.assigned_at AS "assignedAt",
      l.created_at AS "createdAt",
      l.updated_at AS "updatedAt",
      c.contact_name AS "customerName",
      c.company_name AS "customerCompany",
      c.whatsapp AS "customerWhatsapp",
      c.email AS "customerEmail",
      s.code AS "serviceCode",
      s.name AS "serviceName",
      ls.code AS "sourceCode",
      ls.name AS "sourceName",
      u_initial.name AS "initialOwnerName",
      u_assignee.name AS "assigneeName",
      u_closing.name AS "closingOwnerName",
      u_creator.name AS "creatorName",
      EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
      ) AS "hasValidBooking",
      COALESCE(
        (SELECT SUM(b.booked_value) FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'),
        0
      )::numeric AS "bookedValue",
      (
        SELECT COUNT(*)::int FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
      ) AS "validBookingCount",
      (
        SELECT b.id FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
        ORDER BY b.created_at DESC LIMIT 1
      ) AS "primaryTransactionId",
      (
        SELECT b.booking_number FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
        ORDER BY b.created_at DESC LIMIT 1
      ) AS "primaryBookingNumber",
      ARRAY(
        SELECT CASE WHEN lr.lead_id = l.id THEN lr.related_lead_id ELSE lr.lead_id END
        FROM lead_relations lr
        JOIN leads ol ON ol.id = (CASE WHEN lr.lead_id = l.id THEN lr.related_lead_id ELSE lr.lead_id END)
        WHERE (lr.lead_id = l.id OR lr.related_lead_id = l.id)
          AND lr.status = 'CONFIRMED'
          AND ol.is_deleted = false
          AND ol.origin_type != 'MARKETING_SELF_SOURCED'
      ) AS "relatedLeadIds"
    FROM leads l
    JOIN customers c ON l.customer_id = c.id
    JOIN services s ON l.service_id = s.id
    JOIN lead_sources ls ON l.source_id = ls.id
    LEFT JOIN users u_initial ON l.initial_owner_id = u_initial.id
    LEFT JOIN users u_assignee ON l.assigned_to = u_assignee.id
    LEFT JOIN users u_closing ON l.closing_owner_id = u_closing.id
    LEFT JOIN users u_creator ON l.created_by = u_creator.id
    WHERE ${whereClause}
    ORDER BY l.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  const dataRes = await db.execute(dataSql);

  const formattedRows = dataRes.rows.map((r: any) => {
    const isClosedWon = Boolean(r.hasValidBooking);
    const closingStatus = isClosedWon ? 'CLOSED_WON' : r.stage;
    const bookedValue = parseFloat(r.bookedValue || 0);
    const validBookingCount = Number(r.validBookingCount || 0);
    const sla = computeSla({
      createdAt: r.createdAt,
      assignedAt: r.assignedAt,
      firstResponseAt: r.firstResponseAt,
      stage: r.stage,
    });

    return {
      ...r,
      isClosedWon,
      closedWon: isClosedWon,
      closingStatus,
      bookedValue,
      validBookingCount,
      ageMinutes: sla.ageMinutes,
      ageHours: sla.ageHours,
      slaStatus: sla.slaStatus,
      customer: {
        id: r.customerId,
        contactName: r.customerName,
        companyName: r.customerCompany,
        whatsapp: r.customerWhatsapp,
        email: r.customerEmail,
      },
    };
  });

  return res.json({
    data: formattedRows,
    page,
    limit,
    count: formattedRows.length,
    totalCount,
    totalPages: Math.ceil(totalCount / limit) || 1,
  });
});

/**
 * GET /api/leads/relation-candidates
 * Non-destructive duplicate/relation candidate lookup based on customer_id, contact_name, registered_name, or company_name.
 * Never auto-merges leads; returns candidates for explicit Admin/Supervisor linking.
 */
leadRouter.get('/api/leads/relation-candidates', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const canViewAll = hasPermission(user, 'lead:view_all');
  const canViewAssigned = hasPermission(user, 'lead:view_assigned');

  if (!canViewAll && !canViewAssigned) {
    return res.status(403).json({ error: 'Forbidden', code: 'FORBIDDEN_LEAD_VIEW' });
  }

  const contactName = String(req.query.contactName || '').trim();
  const registeredName = String(req.query.registeredName || '').trim();
  const companyName = String(req.query.companyName || '').trim();
  const phone = String(req.query.phone || '').trim();
  const customerId = String(req.query.customerId || '').trim();
  const excludeLeadId = String(req.query.excludeLeadId || '').trim();

  if (customerId && !isValidUuid(customerId)) {
    return res.status(400).json({ error: 'Invalid customerId format', code: 'INVALID_UUID' });
  }
  if (excludeLeadId && !isValidUuid(excludeLeadId)) {
    return res.status(400).json({ error: 'Invalid excludeLeadId format', code: 'INVALID_UUID' });
  }

  const matchOrs: SQL[] = [];
  if (customerId) {
    matchOrs.push(sql`l.customer_id = ${customerId}`);
  }
  const namesToMatch = Array.from(
    new Set([contactName, registeredName].map((s) => s.trim()).filter((s) => s.length >= 3))
  );
  for (const nm of namesToMatch) {
    matchOrs.push(sql`LOWER(TRIM(c.contact_name)) = LOWER(TRIM(${nm}))`);
    matchOrs.push(sql`LOWER(TRIM(COALESCE(l.registered_name, ''))) = LOWER(TRIM(${nm}))`);
    matchOrs.push(sql`c.contact_name ILIKE ${`%${nm}%`}`);
  }
  if (companyName.length >= 3) {
    matchOrs.push(sql`c.company_name ILIKE ${`%${companyName}%`}`);
  }
  const cleanDigits = phone.replace(/\D/g, '');
  if (cleanDigits.length >= 8) {
    const tailDigits = cleanDigits.slice(-8);
    matchOrs.push(sql`c.whatsapp LIKE ${`%${tailDigits}`}`);
    matchOrs.push(sql`(c.phone IS NOT NULL AND REGEXP_REPLACE(c.phone, '\D', '', 'g') LIKE ${`%${tailDigits}`})`);
  }

  if (matchOrs.length === 0) {
    return res.json({ data: [] });
  }

  const baseConds: SQL[] = [
    sql`l.is_deleted = false`,
    sql`l.origin_type != 'MARKETING_SELF_SOURCED'`,
    sql`(${sql.join(matchOrs, sql` OR `)})`,
  ];
  if (!canViewAll) {
    baseConds.push(sql`l.assigned_to = ${user.id}`);
  }
  if (excludeLeadId) {
    baseConds.push(sql`l.id != ${excludeLeadId}`);
    baseConds.push(sql`NOT EXISTS (
      SELECT 1 FROM lead_relations lr
      WHERE ((lr.lead_id = ${excludeLeadId} AND lr.related_lead_id = l.id)
          OR (lr.related_lead_id = ${excludeLeadId} AND lr.lead_id = l.id))
        AND lr.status IN ('CONFIRMED', 'REJECTED')
    )`);
  }

  const whereClause = sql.join(baseConds, sql` AND `);

  const candidatesRes = await db.execute(sql`
    SELECT
      l.id,
      l.lead_number AS "leadNumber",
      l.customer_id AS "customerId",
      l.stage,
      l.registered_name AS "registeredName",
      l.assigned_to AS "assignedTo",
      l.closing_owner_id AS "closingOwnerId",
      l.created_at AS "createdAt",
      c.contact_name AS "customerName",
      c.company_name AS "customerCompany",
      c.whatsapp AS "customerWhatsapp",
      s.name AS "serviceName",
      u_assignee.name AS "assigneeName",
      u_closing.name AS "closingOwnerName",
      EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
      ) AS "isClosedWon",
      COALESCE(
        (SELECT SUM(b.booked_value) FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'),
        0
      )::numeric AS "bookedValue"
    FROM leads l
    JOIN customers c ON l.customer_id = c.id
    JOIN services s ON l.service_id = s.id
    LEFT JOIN users u_assignee ON l.assigned_to = u_assignee.id
    LEFT JOIN users u_closing ON l.closing_owner_id = u_closing.id
    WHERE ${whereClause}
    ORDER BY l.created_at DESC
    LIMIT 10
  `);

  const rows = (candidatesRes.rows as any[]).map((r) => {
    let matchReason = 'SAME_CUSTOMER_NAME';
    if (customerId && r.customerId === customerId) {
      matchReason = 'SAME_CUSTOMER';
    } else if (
      companyName.length >= 3 &&
      r.customerCompany &&
      String(r.customerCompany).toLowerCase().includes(companyName.toLowerCase())
    ) {
      matchReason = 'SAME_COMPANY';
    }
    return {
      ...r,
      bookedValue: Number(r.bookedValue || 0),
      isClosedWon: Boolean(r.isClosedWon),
      matchReason,
    };
  });

  return res.json({ data: rows });
});

/**
 * GET /api/leads/:id
 * Single lead detail with resource-level RBAC, follow-up timeline, booking summary, and assignment history
 */
leadRouter.get('/api/leads/:id', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const leadId = req.params.id;

  if (!isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid lead ID format', code: 'INVALID_UUID' });
  }

  const leadRes = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.isDeleted, false)))
    .limit(1);

  if (leadRes.length === 0) {
    return res.status(404).json({ error: 'Lead not found', code: 'LEAD_NOT_FOUND' });
  }

  const lead = leadRes[0];
  const canViewAll = hasPermission(user, 'lead:view_all');
  const canViewAssigned = hasPermission(user, 'lead:view_assigned');
  const leadOwnerId = lead.assignedTo || lead.createdBy;

  if (lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi dan hanya dapat dilihat oleh pemiliknya.',
      code: 'FORBIDDEN_PRIVATE_LEAD',
    });
  }

  // Resource-level RBAC check: Marketing can only view their own assigned or private self-sourced leads
  if (!canViewAll) {
    if (!canViewAssigned || (lead.assignedTo !== user.id && !(lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId === user.id))) {
      return res.status(403).json({
        error: 'Forbidden: You do not have access to this lead',
        code: 'FORBIDDEN_LEAD_RESOURCE',
      });
    }
  }

  // Fetch Customer
  const custRes = await db.select().from(customers).where(eq(customers.id, lead.customerId)).limit(1);
  const customer = custRes[0] || null;

  // Fetch Service & Lead Source
  const srvRes = await db.select().from(services).where(eq(services.id, lead.serviceId)).limit(1);
  const srcRes = await db.select().from(leadSources).where(eq(leadSources.id, lead.sourceId)).limit(1);

  // Fetch Assignee, Initial Owner, Closing Owner & Creator
  let assignee = null;
  if (lead.assignedTo) {
    const aRes = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, lead.assignedTo)).limit(1);
    assignee = aRes[0] || null;
  }

  let initialOwner = null;
  if (lead.initialOwnerId) {
    const iRes = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, lead.initialOwnerId)).limit(1);
    initialOwner = iRes[0] || null;
  }

  let closingOwner = null;
  if (lead.closingOwnerId) {
    const clRes = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, lead.closingOwnerId)).limit(1);
    closingOwner = clRes[0] || null;
  }

  const cRes = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, lead.createdBy)).limit(1);
  const creator = cRes[0] || null;

  // Fetch Follow-ups (chronological)
  const followUpRows = await db.execute(sql`
    SELECT 
      f.id, f.lead_id AS "leadId", f.user_id AS "userId", f.activity_type AS "activityType",
      f.note, f.next_action AS "nextAction", f.due_date AS "dueDate", f.result, f.created_at AS "createdAt",
      u.name AS "authorName"
    FROM follow_ups f
    JOIN users u ON f.user_id = u.id
    WHERE f.lead_id = ${leadId}
    ORDER BY f.created_at ASC
  `);

  // Fetch Bookings (with closing attribution details)
  const bookingRows = await db.execute(sql`
    SELECT 
      b.id, b.booking_number AS "bookingNumber", b.booked_value AS "bookedValue",
      b.booking_date AS "bookingDate", b.service_date AS "serviceDate", b.status,
      b.registered_name AS "registeredName",
      b.closing_owner_id AS "closingOwnerId",
      u_close.name AS "closingOwnerName",
      b.co_contributor_id AS "coContributorId",
      u_contrib.name AS "coContributorName",
      b.closing_attribution_status AS "closingAttributionStatus",
      b.attribution_notes AS "attributionNotes",
      b.cancellation_reason AS "cancellationReason", b.cancelled_at AS "cancelledAt", b.cancelled_by AS "cancelledBy",
      b.created_at AS "createdAt"
    FROM bookings b
    LEFT JOIN users u_close ON b.closing_owner_id = u_close.id
    LEFT JOIN users u_contrib ON b.co_contributor_id = u_contrib.id
    WHERE b.lead_id = ${leadId} AND b.is_deleted = false
    ORDER BY b.created_at ASC
  `);

  // Fetch Reassignments History
  const reassignRows = await db.execute(sql`
    SELECT 
      r.id, r.lead_id AS "leadId", r.previous_assignee_id AS "previousAssigneeId",
      r.new_assignee_id AS "newAssigneeId", r.changed_by AS "changedBy", r.reason, r.created_at AS "createdAt",
      u_prev.name AS "previousAssigneeName",
      u_new.name AS "newAssigneeName",
      u_changer.name AS "changedByName"
    FROM lead_reassignments r
    LEFT JOIN users u_prev ON r.previous_assignee_id = u_prev.id
    JOIN users u_new ON r.new_assignee_id = u_new.id
    JOIN users u_changer ON r.changed_by = u_changer.id
    WHERE r.lead_id = ${leadId}
    ORDER BY r.created_at ASC
  `);

  const isPrivateSelfSourced = lead.originType === 'MARKETING_SELF_SOURCED';
  let relatedLeads: any[] = [];
  let relatedLeadIds: string[] = [];
  let relationCandidates: any[] = [];

  if (!isPrivateSelfSourced) {
    // Fetch Confirmed & Suggested Related Leads (strictly excluding private self-sourced leads)
    const relatedStatusCond = canViewAll ? sql`lr.status != 'REJECTED'` : sql`lr.status = 'CONFIRMED'`;
    const relatedRes = await db.execute(sql`
      SELECT
        lr.id AS "relationId",
        lr.relation_type AS "relationType",
        lr.status AS "relationStatus",
        lr.reason AS "relationReason",
        lr.created_at AS "linkedAt",
        u_conf.name AS "confirmedByName",
        ol.id,
        ol.lead_number AS "leadNumber",
        ol.customer_id AS "customerId",
        ol.stage,
        ol.registered_name AS "registeredName",
        ol.assigned_to AS "assignedTo",
        ol.closing_owner_id AS "closingOwnerId",
        ol.created_at AS "createdAt",
        oc.contact_name AS "customerName",
        oc.company_name AS "customerCompany",
        os.name AS "serviceName",
        u_ass.name AS "assigneeName",
        u_cl.name AS "closingOwnerName",
        EXISTS (
          SELECT 1 FROM bookings ob
          WHERE ob.lead_id = ol.id AND ob.is_deleted = false AND ob.status != 'CANCELLED'
        ) AS "isClosedWon",
        COALESCE(
          (SELECT SUM(ob.booked_value) FROM bookings ob WHERE ob.lead_id = ol.id AND ob.is_deleted = false AND ob.status != 'CANCELLED'),
          0
        )::numeric AS "bookedValue",
        (
          SELECT ob.booking_number FROM bookings ob WHERE ob.lead_id = ol.id AND ob.is_deleted = false AND ob.status != 'CANCELLED'
          ORDER BY ob.created_at DESC LIMIT 1
        ) AS "bookingNumber"
      FROM lead_relations lr
      JOIN leads ol ON ol.id = (CASE WHEN lr.lead_id = ${leadId} THEN lr.related_lead_id ELSE lr.lead_id END)
      JOIN customers oc ON ol.customer_id = oc.id
      JOIN services os ON ol.service_id = os.id
      LEFT JOIN users u_ass ON ol.assigned_to = u_ass.id
      LEFT JOIN users u_cl ON ol.closing_owner_id = u_cl.id
      LEFT JOIN users u_conf ON lr.confirmed_by = u_conf.id
      WHERE (lr.lead_id = ${leadId} OR lr.related_lead_id = ${leadId})
        AND ${relatedStatusCond}
        AND ol.is_deleted = false
        AND ol.origin_type != 'MARKETING_SELF_SOURCED'
      ORDER BY lr.created_at DESC
    `);

    relatedLeads = (relatedRes.rows as any[]).map((r) => ({
      ...r,
      isClosedWon: Boolean(r.isClosedWon),
      bookedValue: Number(r.bookedValue || 0),
    }));
    relatedLeadIds = relatedLeads
      .filter((r) => r.relationStatus === 'CONFIRMED')
      .map((r) => String(r.id));

    // Unlinked potential relation candidates
    const candOrs: SQL[] = [sql`ol.customer_id = ${lead.customerId}`];
    if (customer?.contactName && customer.contactName.trim().length >= 3) {
      candOrs.push(sql`LOWER(TRIM(oc.contact_name)) = LOWER(TRIM(${customer.contactName}))`);
      candOrs.push(sql`LOWER(TRIM(COALESCE(ol.registered_name, ''))) = LOWER(TRIM(${customer.contactName}))`);
    }
    if (lead.registeredName && lead.registeredName.trim().length >= 3) {
      candOrs.push(sql`LOWER(TRIM(oc.contact_name)) = LOWER(TRIM(${lead.registeredName}))`);
      candOrs.push(sql`LOWER(TRIM(COALESCE(ol.registered_name, ''))) = LOWER(TRIM(${lead.registeredName}))`);
    }
    if (customer?.companyName && customer.companyName.trim().length >= 3) {
      candOrs.push(sql`LOWER(TRIM(COALESCE(oc.company_name, ''))) = LOWER(TRIM(${customer.companyName}))`);
    }
    for (const rawPhone of [customer?.whatsapp, customer?.phone]) {
      const digits = String(rawPhone || '').replace(/\D/g, '');
      if (digits.length >= 8) {
        const tail = digits.slice(-8);
        candOrs.push(sql`oc.whatsapp LIKE ${`%${tail}`}`);
        candOrs.push(sql`(oc.phone IS NOT NULL AND REGEXP_REPLACE(oc.phone, '\D', '', 'g') LIKE ${`%${tail}`})`);
      }
    }

    const candScopeCond = canViewAll ? sql`` : sql`AND ol.assigned_to = ${user.id}`;
    const candRes = await db.execute(sql`
      SELECT
        ol.id,
        ol.lead_number AS "leadNumber",
        ol.customer_id AS "customerId",
        ol.stage,
        ol.registered_name AS "registeredName",
        ol.assigned_to AS "assignedTo",
        ol.closing_owner_id AS "closingOwnerId",
        ol.created_at AS "createdAt",
        oc.contact_name AS "customerName",
        oc.company_name AS "customerCompany",
        os.name AS "serviceName",
        u_ass.name AS "assigneeName",
        u_cl.name AS "closingOwnerName",
        EXISTS (
          SELECT 1 FROM bookings ob
          WHERE ob.lead_id = ol.id AND ob.is_deleted = false AND ob.status != 'CANCELLED'
        ) AS "isClosedWon",
        COALESCE(
          (SELECT SUM(ob.booked_value) FROM bookings ob WHERE ob.lead_id = ol.id AND ob.is_deleted = false AND ob.status != 'CANCELLED'),
          0
        )::numeric AS "bookedValue"
      FROM leads ol
      JOIN customers oc ON ol.customer_id = oc.id
      JOIN services os ON ol.service_id = os.id
      LEFT JOIN users u_ass ON ol.assigned_to = u_ass.id
      LEFT JOIN users u_cl ON ol.closing_owner_id = u_cl.id
      WHERE ol.id != ${leadId}
        AND ol.is_deleted = false
        AND ol.origin_type != 'MARKETING_SELF_SOURCED'
        AND (${sql.join(candOrs, sql` OR `)})
        AND NOT EXISTS (
          SELECT 1 FROM lead_relations lr
          WHERE (lr.lead_id = ${leadId} AND lr.related_lead_id = ol.id)
             OR (lr.related_lead_id = ${leadId} AND lr.lead_id = ol.id)
        )
        ${candScopeCond}
      ORDER BY ol.created_at DESC
      LIMIT 8
    `);

    relationCandidates = (candRes.rows as any[]).map((r) => {
      let matchReason = 'SAME_CUSTOMER_NAME';
      if (r.customerId === lead.customerId) {
        matchReason = 'SAME_CUSTOMER';
      } else if (
        customer?.companyName &&
        r.customerCompany &&
        String(r.customerCompany).trim().toLowerCase() === customer.companyName.trim().toLowerCase()
      ) {
        matchReason = 'SAME_COMPANY';
      }
      return {
        ...r,
        isClosedWon: Boolean(r.isClosedWon),
        bookedValue: Number(r.bookedValue || 0),
        matchReason,
      };
    });
  }

  // Derived Closing Status & Booked Value
  const validBookings = bookingRows.rows.filter((b: any) => b.status !== 'CANCELLED');
  const isClosedWon = validBookings.length > 0;
  const closingStatus = isClosedWon ? 'CLOSED_WON' : lead.stage;
  const bookedValue = validBookings.reduce((sum: number, b: any) => sum + parseFloat(b.bookedValue || 0), 0);
  const validBookingCount = validBookings.length;

  // SLA
  const sla = computeSla({
    createdAt: lead.createdAt,
    assignedAt: lead.assignedAt,
    firstResponseAt: lead.firstResponseAt,
    stage: lead.stage,
  });

  // Fetch Audit Log Timeline for this Lead
  const auditRes = await db.execute(sql`
    SELECT
      a.id,
      a.action,
      a.entity,
      a.old_value AS "oldValue",
      a.new_value AS "newValue",
      a.timestamp AS "createdAt",
      u.name AS "userName"
    FROM audit_logs a
    LEFT JOIN users u ON a.user_id = u.id
    WHERE (a.entity = 'leads' AND a.entity_id = ${leadId})
       OR (a.entity = 'follow_ups' AND a.new_value->>'leadId' = ${leadId})
       OR (a.entity = 'lead_relations' AND (a.new_value->>'leadId' = ${leadId} OR a.new_value->>'relatedLeadId' = ${leadId}))
    ORDER BY a.timestamp DESC
    LIMIT 30
  `);

  const auditTimeline = (auditRes.rows as any[]).map((r) => ({
    id: r.id,
    action: r.action,
    entity: r.entity,
    oldValue: r.oldValue ?? null,
    newValue: r.newValue ?? null,
    createdAt: r.createdAt,
    userName: r.userName || 'Sistem',
  }));

  return res.json({
    data: {
      ...lead,
      customer,
      service: srvRes[0] || null,
      source: srcRes[0] || null,
      assignee,
      initialOwner,
      closingOwner,
      creator,
      isClosedWon,
      closedWon: isClosedWon,
      closingStatus,
      bookedValue,
      validBookingCount,
      primaryTransactionId: validBookings[0]?.id || null,
      primaryBookingNumber: validBookings[0]?.bookingNumber || null,
      relatedLeadIds,
      relatedLeads,
      relationCandidates,
      ageMinutes: sla.ageMinutes,
      ageHours: sla.ageHours,
      slaStatus: sla.slaStatus,
      followUps: followUpRows.rows,
      bookings: bookingRows.rows,
      reassignments: reassignRows.rows,
      auditTimeline,
    },
  });
});

/**
 * POST /api/leads
 * Lead Creation with strict Server-Enforced Attribution & RBAC
 */
leadRouter.post('/api/leads', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const { 
    customerId, 
    serviceId, 
    sourceId, 
    assignedTo, 
    registeredName,
    initialRelatedLeadIds,
    needDescription, 
    budget, 
    priority, 
    serviceDate 
  } = req.body;

  // Validate required IDs & optional formats
  if (!customerId || !isValidUuid(customerId)) {
    return res.status(400).json({ error: 'Valid customerId (UUID) is required', code: 'INVALID_UUID' });
  }
  if (!serviceId || !isValidUuid(serviceId)) {
    return res.status(400).json({ error: 'Valid serviceId (UUID) is required', code: 'INVALID_UUID' });
  }
  if (!sourceId || !isValidUuid(sourceId)) {
    return res.status(400).json({ error: 'Valid sourceId (UUID) is required', code: 'INVALID_UUID' });
  }
  if (assignedTo && !isValidUuid(assignedTo)) {
    return res.status(400).json({ error: 'Invalid assignedTo format', code: 'INVALID_UUID' });
  }
  if (serviceDate && !isValidDateInput(serviceDate)) {
    return res.status(400).json({ error: 'Invalid serviceDate format (YYYY-MM-DD)', code: 'INVALID_DATE' });
  }

  const validPriorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
  if (priority && !validPriorities.includes(priority)) {
    return res.status(400).json({ error: 'Invalid priority value', code: 'INVALID_PRIORITY' });
  }

  if (budget !== undefined && budget !== null && String(budget).trim() !== '') {
    const parsedBudget = Number(budget);
    if (isNaN(parsedBudget) || parsedBudget < 0) {
      return res.status(400).json({ error: 'Budget must be a non-negative number', code: 'INVALID_BUDGET' });
    }
  }

  // Check active customer exists
  const custRes = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.isDeleted, false)))
    .limit(1);
  if (custRes.length === 0) {
    return res.status(400).json({ error: 'Invalid or deleted customer_id', code: 'INVALID_CUSTOMER' });
  }

  if (!hasPermission(user, 'lead:create_all_sources') && custRes[0].createdBy !== user.id) {
    const privOwnerCheck = await db.execute(sql`
      SELECT (
        EXISTS (
          SELECT 1 FROM leads lp
          WHERE lp.customer_id = ${customerId} AND lp.is_deleted = false
            AND lp.origin_type = 'MARKETING_SELF_SOURCED'
            AND COALESCE(lp.assigned_to, lp.created_by) != ${user.id}
        )
        AND NOT EXISTS (
          SELECT 1 FROM leads lpub
          WHERE lpub.customer_id = ${customerId} AND lpub.is_deleted = false
            AND (lpub.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(lpub.assigned_to, lpub.created_by) = ${user.id})
        )
        AND NOT EXISTS (
          SELECT 1 FROM cs_tickets t
          WHERE t.customer_id = ${customerId} AND t.is_deleted = false
        )
      ) AS "isPrivateOnlyToOther"
    `);
    if (Boolean((privOwnerCheck.rows[0] as any)?.isPrivateOnlyToOther)) {
      return res.status(403).json({
        error: 'Pelanggan tersebut berada dalam ruang kerja pribadi pengguna lain.',
        code: 'FORBIDDEN_CUSTOMER_SCOPE',
      });
    }
  }

  // 1. Service Validation
  const serviceRes = await db.select().from(services).where(eq(services.id, serviceId)).limit(1);
  if (serviceRes.length === 0) {
    return res.status(400).json({ error: 'Invalid service_id', code: 'INVALID_SERVICE' });
  }

  const targetService = serviceRes[0];

  // Restrict LAIN_LAIN to Admin Leads / Master Admin
  if (targetService.code === 'LAIN_LAIN') {
    if (!hasPermission(user, 'service:select_lain_lain')) {
      return res.status(403).json({
        error: "Forbidden: Service 'LAIN_LAIN' is restricted to Admin Leads / Master Admin",
        code: 'FORBIDDEN_SERVICE_LAIN_LAIN',
      });
    }
  }

  // Non-sales CS services (AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN) cannot be created as sales leads
  if (targetService.category === 'NON_SALES_CS') {
    return res.status(403).json({
      error: `Forbidden: Service '${targetService.name}' belongs to Non-Sales CS and cannot be created as a sales lead`,
      code: 'FORBIDDEN_SERVICE_SELECTION',
    });
  }

  // 2. Fetch Lead Source
  const sourceRes = await db.select().from(leadSources).where(eq(leadSources.id, sourceId)).limit(1);
  if (sourceRes.length === 0) {
    return res.status(400).json({ error: 'Invalid source_id', code: 'INVALID_SOURCE' });
  }

  const targetSource = sourceRes[0];

  // 3. Permission checks
  const canCreateAll = hasPermission(user, 'lead:create_all_sources');
  const canCreateSelf = hasPermission(user, 'lead:create_self');

  if (!canCreateAll && !canCreateSelf) {
    return res.status(403).json({
      error: 'Forbidden: No permission to create leads',
      code: 'FORBIDDEN_LEAD_CREATE',
    });
  }

  let finalOriginType: string;
  let finalAssignedTo: string | null = null;
  let finalAssignedAt: Date | null = null;

  if (canCreateSelf && !canCreateAll) {
    // MARKETING SELF SOURCED RULES:
    // A. Source MUST be SELF_SOURCED. Marketing CANNOT choose inbound digital sources (Website, Instagram, etc.)
    if (targetSource.code !== 'SELF_SOURCED') {
      return res.status(403).json({
        error: 'Forbidden: Marketing can only create self-sourced leads',
        code: 'FORBIDDEN_SOURCE_SELECTION',
      });
    }

    // B. Origin type is STRICTLY locked to MARKETING_SELF_SOURCED
    finalOriginType = 'MARKETING_SELF_SOURCED';

    // C. AssignedTo and CreatedBy are ALWAYS current user
    finalAssignedTo = user.id;
    finalAssignedAt = new Date();
  } else {
    // ADMIN LEADS / COMPANY PATH:
    // A. Private SELF_SOURCED source can only be created directly by Marketing
    if (targetSource.code === 'SELF_SOURCED' || targetSource.defaultOriginType === 'MARKETING_SELF_SOURCED') {
      return res.status(403).json({
        error: 'Prospek Mandiri Marketing bersifat pribadi dan hanya dapat diinput oleh akun Marketing pemiliknya.',
        code: 'FORBIDDEN_SOURCE_SELECTION',
      });
    }
    // B. Origin is derived strictly from master lead_sources default_origin_type
    finalOriginType = targetSource.defaultOriginType;

    // C. If assignedTo provided, validate that assignee is active Marketing user
    if (assignedTo) {
      const assigneeRes = await db.select().from(users).where(eq(users.id, assignedTo)).limit(1);
      if (assigneeRes.length === 0) {
        return res.status(400).json({ error: 'Assignee user not found', code: 'ASSIGNEE_NOT_FOUND' });
      }
      const targetAssignee = assigneeRes[0];
      if (!targetAssignee.isActive) {
        return res.status(400).json({
          error: 'Cannot assign lead to an inactive user',
          code: 'ASSIGNEE_INACTIVE',
        });
      }
      if (targetAssignee.roleId !== 'MARKETING') {
        return res.status(400).json({
          error: 'Leads can only be assigned to Marketing personnel',
          code: 'INVALID_ASSIGNEE_ROLE',
        });
      }
      finalAssignedTo = assignedTo;
      finalAssignedAt = new Date();
    }
  }

  const cleanRegisteredName = registeredName && String(registeredName).trim() ? String(registeredName).trim() : null;
  const cleanNeedDesc = needDescription ? String(needDescription) : null;

  let txResult: {
    newLead: typeof leads.$inferSelect;
    linkedRelations: Array<{
      entityId: string;
      relatedLeadId: string;
      relatedLeadNumber: string | null;
    }>;
  };

  try {
    txResult = await db.transaction(async (tx) => {
      // Guard against accidental rapid double-click creating identical duplicate lead
      const dupLeadRes = await tx.execute(sql`
        SELECT id, lead_number AS "leadNumber"
        FROM leads
        WHERE customer_id = ${customerId}
          AND service_id = ${serviceId}
          AND source_id = ${sourceId}
          AND created_by = ${user.id}
          AND is_deleted = false
          AND COALESCE(need_description, '') = ${cleanNeedDesc || ''}
          AND COALESCE(registered_name, '') = ${cleanRegisteredName || ''}
          AND created_at >= NOW() - INTERVAL '5 seconds'
        LIMIT 1
      `);
      if (dupLeadRes.rows.length > 0) {
        const dupNum = (dupLeadRes.rows[0] as any).leadNumber;
        throw new TransactionHttpError(
          409,
          `Lead serupa (${dupNum}) baru saja dibuat. Periksa daftar lead agar tidak terjadi duplikasi.`,
          'DUPLICATE_LEAD_SUBMISSION'
        );
      }

      const leadNumber = await generateLeadNumber(undefined, tx);

      const [newLead] = await tx
        .insert(leads)
        .values({
          leadNumber,
          customerId,
          serviceId,
          sourceId,
          originType: finalOriginType,
          initialOwnerId: finalAssignedTo,
          assignedTo: finalAssignedTo,
          closingAttributionStatus: 'UNATTRIBUTED',
          registeredName: cleanRegisteredName,
          assignedAt: finalAssignedAt,
          createdBy: user.id,
          stage: 'LEAD',
          priority: priority || 'MEDIUM',
          needDescription: cleanNeedDesc,
          budget: budget ? String(budget) : null,
          serviceDate: serviceDate || null,
        })
        .returning();

      const linkedRelations: Array<{
        entityId: string;
        relatedLeadId: string;
        relatedLeadNumber: string | null;
      }> = [];

      // Optional initial lead relations (Admin Leads / Supervisor / Master Admin only; never on private leads)
      if (
        finalOriginType !== 'MARKETING_SELF_SOURCED' &&
        Array.isArray(initialRelatedLeadIds) &&
        initialRelatedLeadIds.length > 0 &&
        hasPermission(user, 'lead:manage_relations')
      ) {
        const uniqueRelIds = Array.from(new Set(initialRelatedLeadIds.map(String))).filter(
          (id) => isValidUuid(id) && id !== newLead.id
        );
        for (const targetRelId of uniqueRelIds) {
          const targetExists = await tx
            .select({ id: leads.id, leadNumber: leads.leadNumber, originType: leads.originType })
            .from(leads)
            .where(and(eq(leads.id, targetRelId), eq(leads.isDeleted, false)))
            .limit(1);
          if (targetExists.length === 0 || targetExists[0].originType === 'MARKETING_SELF_SOURCED') continue;
          const [leadA, leadB] = canonicalLeadPair(newLead.id, targetRelId);
          await tx.execute(sql`
            INSERT INTO lead_relations (lead_id, related_lead_id, relation_type, status, reason, created_by, confirmed_by, confirmed_at)
            VALUES (${leadA}, ${leadB}, 'SAME_CUSTOMER_NAME', 'CONFIRMED', 'Dihubungkan saat pembuatan lead baru', ${user.id}, ${user.id}, NOW())
            ON CONFLICT (lead_id, related_lead_id) DO UPDATE SET
              status = 'CONFIRMED',
              confirmed_by = ${user.id},
              confirmed_at = NOW(),
              updated_at = NOW()
          `);
          linkedRelations.push({
            entityId: `${leadA}_${leadB}`,
            relatedLeadId: targetRelId,
            relatedLeadNumber: targetExists[0].leadNumber,
          });
        }
      }

      return { newLead, linkedRelations };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal membuat lead baru.');
  }

  const { newLead, linkedRelations } = txResult;
  const leadNumber = newLead.leadNumber!;

  for (const rel of linkedRelations) {
    await logAuditEvent({
      userId: user.id,
      action: 'LINK_RELATED_LEAD',
      entity: 'lead_relations',
      entityId: rel.entityId,
      newValue: {
        leadId: newLead.id,
        leadNumber,
        relatedLeadId: rel.relatedLeadId,
        relatedLeadNumber: rel.relatedLeadNumber,
        relationType: 'SAME_CUSTOMER_NAME',
        reason: 'Dihubungkan saat pembuatan lead baru',
      },
      ipAddress: req.ip,
    });
  }

  // Audit Log
  await logAuditEvent({
    userId: user.id,
    action: 'CREATE_LEAD',
    entity: 'leads',
    entityId: newLead.id,
    newValue: {
      leadNumber,
      originType: finalOriginType,
      initialOwnerId: finalAssignedTo,
      assignedTo: finalAssignedTo,
      registeredName: cleanRegisteredName,
      serviceId,
      customerId,
    },
    ipAddress: req.ip,
  });

  const customerDisplay = custRes[0]?.contactName || 'Pelanggan';
  if (finalAssignedTo && finalAssignedTo !== user.id) {
    await createNotification({
      userId: finalAssignedTo,
      type: 'LEAD_ASSIGNED',
      title: 'Lead Baru Ditugaskan',
      message: `${user.name} menugaskan lead baru ${leadNumber} (${customerDisplay}) kepada Anda.`,
      entityType: 'leads',
      entityId: newLead.id,
    });
  } else if (!finalAssignedTo) {
    await notifyUsersByRoles({
      roleIds: ['ADMIN_LEADS', 'SUPERVISOR'],
      excludeUserId: user.id,
      type: 'LEAD_UNASSIGNED',
      title: 'Lead Baru Menunggu Penugasan',
      message: `Lead baru ${leadNumber} (${customerDisplay}) belum ditugaskan ke tim Marketing.`,
      entityType: 'leads',
      entityId: newLead.id,
    });
  }

  return res.status(201).json({
    data: newLead,
    message: 'Lead created successfully',
  });
});

/**
 * POST /api/leads/:id/assign
 * Assign or reassign lead to active Marketing user (Admin Leads, Supervisor, Master Admin)
 */
leadRouter.post('/api/leads/:id/assign', requireAuth, requirePermission('lead:assign'), async (req: Request, res: Response) => {
  const user = req.user!;
  const leadId = req.params.id;
  const { assigneeId, reason, expectedUpdatedAt } = req.body;

  if (!isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid lead ID format', code: 'INVALID_UUID' });
  }

  if (!assigneeId) {
    return res.status(400).json({ error: 'assigneeId is required', code: 'ASSIGNEE_REQUIRED' });
  }

  if (!isValidUuid(assigneeId)) {
    return res.status(400).json({ error: 'Invalid assigneeId format', code: 'INVALID_UUID' });
  }

  const leadRes = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.isDeleted, false))).limit(1);
  if (leadRes.length === 0) {
    return res.status(404).json({ error: 'Lead not found', code: 'LEAD_NOT_FOUND' });
  }
  const currentLead = leadRes[0];

  // Self-sourced leads cannot be reassigned via normal assignment flow
  if (currentLead.originType === 'MARKETING_SELF_SOURCED') {
    return res.status(400).json({
      error: 'Marketing self-sourced leads cannot be reassigned via standard assignment flow',
      code: 'CANNOT_REASSIGN_SELF_SOURCED_LEAD',
    });
  }

  // Verify target user is active Marketing
  const targetUserRes = await db.select().from(users).where(eq(users.id, assigneeId)).limit(1);
  if (targetUserRes.length === 0) {
    return res.status(400).json({ error: 'Target user not found', code: 'USER_NOT_FOUND' });
  }
  const targetUser = targetUserRes[0];

  if (!targetUser.isActive) {
    return res.status(400).json({
      error: 'Target marketing user is inactive and cannot receive assignments',
      code: 'ASSIGNEE_INACTIVE',
    });
  }

  if (targetUser.roleId !== 'MARKETING') {
    return res.status(400).json({
      error: 'Leads can only be assigned to Marketing personnel',
      code: 'INVALID_ASSIGNEE_ROLE',
    });
  }

  let assignResult: {
    alreadyAssigned: boolean;
    prevAssigneeId: string | null;
    updatedLead: typeof leads.$inferSelect;
  };

  try {
    assignResult = await db.transaction(async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT id FROM leads WHERE id = ${leadId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRes.rows.length === 0) {
        throw new TransactionHttpError(404, 'Lead not found', 'LEAD_NOT_FOUND');
      }

      const [currentLead] = await tx
        .select()
        .from(leads)
        .where(and(eq(leads.id, leadId), eq(leads.isDeleted, false)))
        .limit(1);

      if (!currentLead) {
        throw new TransactionHttpError(404, 'Lead not found', 'LEAD_NOT_FOUND');
      }
      if (isStaleTimestamp(currentLead.updatedAt, expectedUpdatedAt)) {
        throw new TransactionHttpError(
          409,
          'Data lead baru saja diperbarui oleh pengguna lain. Data terbaru akan dimuat ulang.',
          'CONFLICT_STALE_DATA'
        );
      }
      if (currentLead.originType === 'MARKETING_SELF_SOURCED') {
        throw new TransactionHttpError(
          400,
          'Marketing self-sourced leads cannot be reassigned via standard assignment flow',
          'CANNOT_REASSIGN_SELF_SOURCED_LEAD'
        );
      }

      const prevAssigneeId = currentLead.assignedTo;
      if (prevAssigneeId === targetUser.id) {
        return {
          alreadyAssigned: true,
          prevAssigneeId,
          updatedLead: currentLead,
        };
      }

      await tx.insert(leadReassignments).values({
        leadId,
        previousAssigneeId: prevAssigneeId,
        newAssigneeId: targetUser.id,
        changedBy: user.id,
        reason: reason || 'Admin Leads assignment',
      });

      const [updatedLead] = await tx
        .update(leads)
        .set({
          initialOwnerId: currentLead.initialOwnerId || targetUser.id,
          assignedTo: targetUser.id,
          assignedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(leads.id, leadId))
        .returning();

      return {
        alreadyAssigned: false,
        prevAssigneeId,
        updatedLead,
      };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal menugaskan lead.');
  }

  const { alreadyAssigned, prevAssigneeId, updatedLead } = assignResult;

  if (alreadyAssigned) {
    return res.json({
      data: updatedLead,
      message: `Lead sudah ditugaskan kepada ${targetUser.name}.`,
    });
  }

  // Audit Log
  await logAuditEvent({
    userId: user.id,
    action: prevAssigneeId ? 'REASSIGN_LEAD' : 'ASSIGN_LEAD',
    entity: 'leads',
    entityId: leadId,
    oldValue: { assignedTo: prevAssigneeId },
    newValue: { assignedTo: targetUser.id, reason },
    ipAddress: req.ip,
  });

  if (targetUser.id !== user.id) {
    await createNotification({
      userId: targetUser.id,
      type: prevAssigneeId ? 'LEAD_REASSIGNED' : 'LEAD_ASSIGNED',
      title: prevAssigneeId ? 'Lead Dialihkan kepada Anda' : 'Lead Ditugaskan kepada Anda',
      message: `${user.name} menugaskan lead kepada Anda untuk segera ditindaklanjuti.`,
      entityType: 'leads',
      entityId: leadId,
    });
  }
  if (prevAssigneeId && prevAssigneeId !== targetUser.id && prevAssigneeId !== user.id) {
    await createNotification({
      userId: prevAssigneeId,
      type: 'LEAD_REASSIGNED',
      title: 'Lead Dialihkan',
      message: `Lead yang sebelumnya Anda tangani dialihkan ke ${targetUser.name} oleh ${user.name}.`,
      entityType: 'leads',
      entityId: leadId,
    });
  }

  return res.json({
    data: updatedLead,
    message: 'Lead assigned successfully',
  });
});

/**
 * PATCH /api/leads/:id/stage
 * Pipeline stage update: LEAD -> PELUANG -> PENAWARAN -> NEGOSIASI
 * CLOSED_WON is STRICTLY FORBIDDEN from manual setting
 */
leadRouter.patch('/api/leads/:id/stage', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const leadId = req.params.id;
  const { stage, expectedUpdatedAt } = req.body;

  if (!isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid lead ID format', code: 'INVALID_UUID' });
  }

  if (!stage) {
    return res.status(400).json({ error: 'Stage is required', code: 'STAGE_REQUIRED' });
  }

  // ARCHITECTURAL RULE: CLOSED_WON cannot be manually set
  if (stage === 'CLOSED_WON') {
    return res.status(400).json({
      error: 'Cannot manually set stage to CLOSED_WON. CLOSED_WON is automatically derived when a valid booking exists.',
      code: 'CANNOT_MANUALLY_SET_CLOSED_WON',
    });
  }

  const validStages = ['LEAD', 'PELUANG', 'PENAWARAN', 'NEGOSIASI'];
  if (!validStages.includes(stage)) {
    return res.status(400).json({
      error: `Invalid stage. Must be one of: ${validStages.join(', ')}`,
      code: 'INVALID_STAGE',
    });
  }

  const leadRes = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.isDeleted, false))).limit(1);
  if (leadRes.length === 0) {
    return res.status(404).json({ error: 'Lead not found', code: 'LEAD_NOT_FOUND' });
  }
  const currentLead = leadRes[0];

  // Permission check: lead:stage_update is required for mutation
  if (!hasPermission(user, 'lead:stage_update')) {
    return res.status(403).json({
      error: 'Forbidden: Missing required permission lead:stage_update',
      code: 'FORBIDDEN_LEAD_STAGE_UPDATE',
    });
  }

  // Authorization resource scope:
  // Private MARKETING_SELF_SOURCED -> strictly owner-only (even Master Admin cannot access)
  // MARKETING -> strictly scoped to their own assigned or private leads
  const currentLeadOwnerId = currentLead.assignedTo || currentLead.createdBy;
  if (currentLead.originType === 'MARKETING_SELF_SOURCED' && currentLeadOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi dan hanya dapat diubah oleh pemiliknya.',
      code: 'FORBIDDEN_PRIVATE_LEAD',
    });
  }
  if (user.roleId === 'MARKETING') {
    if (currentLead.assignedTo !== user.id && !(currentLead.originType === 'MARKETING_SELF_SOURCED' && currentLeadOwnerId === user.id)) {
      return res.status(403).json({
        error: 'Forbidden: You can only update stages for your own assigned leads',
        code: 'FORBIDDEN_LEAD_RESOURCE',
      });
    }
  }

  let stageResult: {
    lockedLead: typeof leads.$inferSelect;
    oldStage: string;
    updated: typeof leads.$inferSelect;
  };

  try {
    stageResult = await db.transaction(async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT id FROM leads WHERE id = ${leadId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRes.rows.length === 0) {
        throw new TransactionHttpError(404, 'Lead not found', 'LEAD_NOT_FOUND');
      }

      const [lockedLead] = await tx
        .select()
        .from(leads)
        .where(and(eq(leads.id, leadId), eq(leads.isDeleted, false)))
        .limit(1);

      if (!lockedLead) {
        throw new TransactionHttpError(404, 'Lead not found', 'LEAD_NOT_FOUND');
      }
      if (isStaleTimestamp(lockedLead.updatedAt, expectedUpdatedAt)) {
        throw new TransactionHttpError(
          409,
          'Data lead baru saja diperbarui oleh pengguna lain. Data terbaru akan dimuat ulang.',
          'CONFLICT_STALE_DATA'
        );
      }
      const lockedOwnerId = lockedLead.assignedTo || lockedLead.createdBy;
      if (lockedLead.originType === 'MARKETING_SELF_SOURCED' && lockedOwnerId !== user.id) {
        throw new TransactionHttpError(
          403,
          'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi.',
          'FORBIDDEN_PRIVATE_LEAD'
        );
      }
      if (user.roleId === 'MARKETING' && lockedLead.assignedTo !== user.id && !(lockedLead.originType === 'MARKETING_SELF_SOURCED' && lockedOwnerId === user.id)) {
        throw new TransactionHttpError(
          403,
          'Forbidden: You can only update stages for your own assigned leads',
          'FORBIDDEN_LEAD_RESOURCE'
        );
      }

      const oldStage = lockedLead.stage;
      const [updated] = await tx
        .update(leads)
        .set({
          stage,
          updatedAt: new Date(),
        })
        .where(eq(leads.id, leadId))
        .returning();

      return { lockedLead, oldStage, updated };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal memperbarui tahap pipeline lead.');
  }

  const { lockedLead, oldStage, updated } = stageResult;

  // Audit Log
  if (oldStage !== stage) {
    await logAuditEvent({
      userId: user.id,
      action: 'PIPELINE_STAGE_CHANGE',
      entity: 'leads',
      entityId: leadId,
      oldValue: { stage: oldStage },
      newValue: { stage },
      ipAddress: req.ip,
    });
  }

  if (lockedLead.originType !== 'MARKETING_SELF_SOURCED' && lockedLead.assignedTo && lockedLead.assignedTo !== user.id && oldStage !== stage) {
    await createNotification({
      userId: lockedLead.assignedTo,
      type: 'LEAD_STAGE_CHANGED',
      title: 'Tahap Pipeline Lead Berubah',
      message: `${user.name} memperbarui tahap lead dari ${formatPipelineStage(oldStage)} ke ${formatPipelineStage(stage)}.`,
      entityType: 'leads',
      entityId: leadId,
    });
  }
  if (lockedLead.originType !== 'MARKETING_SELF_SOURCED' && stage === 'NEGOSIASI' && oldStage !== 'NEGOSIASI') {
    await notifyUsersByRoles({
      roleIds: ['SUPERVISOR'],
      excludeUserId: user.id,
      type: 'LEAD_STAGE_CHANGED',
      title: 'Lead Masuk Tahap Negosiasi',
      message: `${user.name} memindahkan lead ke tahap Negosiasi.`,
      entityType: 'leads',
      entityId: leadId,
    });
  }

  return res.json({
    data: updated,
    message: `Pipeline stage updated from ${oldStage} to ${stage}`,
  });
});

/**
 * PATCH /api/leads/:id/origin
 * Only users with `lead:modify_origin_type` (Master Admin) can change origin_type.
 * Audit Log must be generated.
 */
leadRouter.patch('/api/leads/:id/origin', requireAuth, requirePermission('lead:modify_origin_type'), async (req: Request, res: Response) => {
  const user = req.user!;
  const leadId = req.params.id;
  const { newOriginType, reason } = req.body;

  if (!isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid lead ID format', code: 'INVALID_UUID' });
  }

  if (!['DIGITAL_MARKETING', 'MARKETING_SELF_SOURCED', 'OTHER'].includes(newOriginType)) {
    return res.status(400).json({ error: 'Invalid origin_type', code: 'INVALID_ORIGIN_TYPE' });
  }

  const currentLead = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.isDeleted, false)))
    .limit(1);

  if (currentLead.length === 0) {
    return res.status(404).json({ error: 'Lead not found', code: 'LEAD_NOT_FOUND' });
  }

  const oldOrigin = currentLead[0].originType;
  const originOwnerId = currentLead[0].assignedTo || currentLead[0].createdBy;
  if (oldOrigin === 'MARKETING_SELF_SOURCED' && originOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi dan tidak dapat diakses.',
      code: 'FORBIDDEN_PRIVATE_LEAD',
    });
  }
  if (newOriginType === 'MARKETING_SELF_SOURCED' && oldOrigin !== 'MARKETING_SELF_SOURCED') {
    return res.status(400).json({
      error: 'Lead perusahaan tidak dapat diubah menjadi Prospek Mandiri Pribadi Marketing.',
      code: 'CANNOT_CONVERT_PUBLIC_TO_PRIVATE',
    });
  }

  const [updatedLead] = await db
    .update(leads)
    .set({
      originType: newOriginType,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId))
    .returning();

  // Audit log for origin modification
  await logAuditEvent({
    userId: user.id,
    action: 'OVERRIDE_LEAD_ATTRIBUTION',
    entity: 'leads',
    entityId: leadId,
    oldValue: { originType: oldOrigin },
    newValue: { originType: newOriginType, reason: reason || 'Master Admin override' },
    ipAddress: req.ip,
  });

  return res.json({ data: updatedLead });
});

/**
 * POST /api/leads/:id/follow-ups
 * Creates follow-up activity record on a lead
 */
leadRouter.post('/api/leads/:id/follow-ups', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const leadId = req.params.id;
  const { activityType, type, note, notes, nextAction, nextActionDue, dueDate, result } = req.body;

  if (!isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid lead ID format', code: 'INVALID_UUID' });
  }

  const leadRes = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.isDeleted, false))).limit(1);
  if (leadRes.length === 0) {
    return res.status(404).json({ error: 'Lead not found', code: 'LEAD_NOT_FOUND' });
  }
  const lead = leadRes[0];

  // Permission check: lead:follow_up_create is required for mutation
  if (!hasPermission(user, 'lead:follow_up_create')) {
    return res.status(403).json({
      error: 'Forbidden: Missing required permission lead:follow_up_create',
      code: 'FORBIDDEN_FOLLOW_UP_CREATE',
    });
  }

  // Authorization resource scope:
  // Private MARKETING_SELF_SOURCED -> strictly owner-only
  // MARKETING -> strictly scoped to leads assigned to them or their private self-sourced leads
  const leadOwnerId = lead.assignedTo || lead.createdBy;
  if (lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi.',
      code: 'FORBIDDEN_PRIVATE_LEAD',
    });
  }
  if (user.roleId === 'MARKETING') {
    if (lead.assignedTo !== user.id && !(lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId === user.id)) {
      return res.status(403).json({
        error: 'Forbidden: You can only create follow-ups for leads assigned to you',
        code: 'FORBIDDEN_FOLLOW_UP_ACCESS',
      });
    }
  }

  const rawType = activityType || type || 'OTHER';
  const effectiveNote = (note || notes || '').trim();

  if (!effectiveNote) {
    return res.status(400).json({ error: 'Follow-up note is required', code: 'NOTE_REQUIRED' });
  }

  const rawDueDate = nextActionDue || dueDate;
  let effectiveDueDate: Date | null = null;
  if (rawDueDate) {
    effectiveDueDate = new Date(rawDueDate);
    if (isNaN(effectiveDueDate.getTime())) {
      return res.status(400).json({ error: 'Invalid follow-up due date format', code: 'INVALID_DATE' });
    }
  }

  let fuResult: {
    lockedLead: typeof leads.$inferSelect;
    newFollowUp: typeof followUps.$inferSelect;
  };

  try {
    fuResult = await db.transaction(async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT id FROM leads WHERE id = ${leadId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRes.rows.length === 0) {
        throw new TransactionHttpError(404, 'Lead not found', 'LEAD_NOT_FOUND');
      }

      const [lockedLead] = await tx
        .select()
        .from(leads)
        .where(and(eq(leads.id, leadId), eq(leads.isDeleted, false)))
        .limit(1);

      if (!lockedLead) {
        throw new TransactionHttpError(404, 'Lead not found', 'LEAD_NOT_FOUND');
      }
      const lockedOwnerId = lockedLead.assignedTo || lockedLead.createdBy;
      if (lockedLead.originType === 'MARKETING_SELF_SOURCED' && lockedOwnerId !== user.id) {
        throw new TransactionHttpError(
          403,
          'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi.',
          'FORBIDDEN_PRIVATE_LEAD'
        );
      }
      if (user.roleId === 'MARKETING' && lockedLead.assignedTo !== user.id && !(lockedLead.originType === 'MARKETING_SELF_SOURCED' && lockedOwnerId === user.id)) {
        throw new TransactionHttpError(
          403,
          'Forbidden: You can only create follow-ups for leads assigned to you',
          'FORBIDDEN_FOLLOW_UP_ACCESS'
        );
      }

      const [newFollowUp] = await tx
        .insert(followUps)
        .values({
          leadId,
          userId: user.id,
          activityType: rawType,
          note: effectiveNote,
          nextAction: nextAction ? nextAction.trim() : null,
          dueDate: effectiveDueDate,
          result: result ? result.trim() : null,
        })
        .returning();

      // Atomically record firstResponseAt only if still NULL
      if (!lockedLead.firstResponseAt) {
        await tx.execute(sql`
          UPDATE leads
          SET first_response_at = COALESCE(first_response_at, NOW()),
              updated_at = NOW()
          WHERE id = ${leadId} AND first_response_at IS NULL
        `);
      }

      return { lockedLead, newFollowUp };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal mencatat tindak lanjut.');
  }

  const { lockedLead, newFollowUp } = fuResult;

  // Audit Log
  await logAuditEvent({
    userId: user.id,
    action: 'CREATE_FOLLOW_UP',
    entity: 'follow_ups',
    entityId: newFollowUp.id,
    newValue: {
      leadId,
      activityType: rawType,
      nextAction,
      dueDate: effectiveDueDate,
    },
    ipAddress: req.ip,
  });

  if (lockedLead.originType !== 'MARKETING_SELF_SOURCED' && lockedLead.assignedTo && lockedLead.assignedTo !== user.id) {
    await createNotification({
      userId: lockedLead.assignedTo,
      type: 'LEAD_FOLLOWUP',
      title: 'Tindak Lanjut Baru Dicatat',
      message: `${user.name} menambahkan catatan tindak lanjut (${formatFollowUpType(rawType)}) pada lead Anda.`,
      entityType: 'leads',
      entityId: leadId,
    });
  }

  return res.status(201).json({
    data: newFollowUp,
    message: 'Follow-up activity recorded successfully',
  });
});

/**
 * GET /api/leads/:id/follow-ups
 * Chronological follow-up timeline for a lead
 */
leadRouter.get('/api/leads/:id/follow-ups', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const leadId = req.params.id;

  if (!isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid lead ID format', code: 'INVALID_UUID' });
  }

  const leadRes = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.isDeleted, false))).limit(1);
  if (leadRes.length === 0) {
    return res.status(404).json({ error: 'Lead not found', code: 'LEAD_NOT_FOUND' });
  }
  const lead = leadRes[0];

  // RBAC check: Private leads are owner-only; Marketing can only view their own assigned/private leads
  const canViewAll = hasPermission(user, 'lead:view_all');
  const canViewAssigned = hasPermission(user, 'lead:view_assigned');
  const leadOwnerId = lead.assignedTo || lead.createdBy;

  if (lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi.',
      code: 'FORBIDDEN_PRIVATE_LEAD',
    });
  }

  if (!canViewAll) {
    if (!canViewAssigned || (lead.assignedTo !== user.id && !(lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId === user.id))) {
      return res.status(403).json({
        error: 'Forbidden: You do not have access to follow-ups for this lead',
        code: 'FORBIDDEN_LEAD_RESOURCE',
      });
    }
  }

  const rows = await db.execute(sql`
    SELECT 
      f.id, f.lead_id AS "leadId", f.user_id AS "userId", f.activity_type AS "activityType",
      f.note, f.next_action AS "nextAction", f.due_date AS "dueDate", f.result, f.created_at AS "createdAt",
      u.name AS "authorName"
    FROM follow_ups f
    JOIN users u ON f.user_id = u.id
    WHERE f.lead_id = ${leadId}
    ORDER BY f.created_at ASC
  `);

  return res.json({ data: rows.rows });
});

/**
 * POST /api/leads/:id/relations
 * Link or confirm relationship between two leads (Admin Leads, Supervisor, Master Admin)
 * Does NOT merge leads or split/double revenue.
 */
leadRouter.post(
  '/api/leads/:id/relations',
  requireAuth,
  requirePermission('lead:manage_relations'),
  async (req: Request, res: Response) => {
    const user = req.user!;
    const leadId = req.params.id;
    const { relatedLeadId, relationType, reason } = req.body;

    if (!isValidUuid(leadId) || !relatedLeadId || !isValidUuid(String(relatedLeadId))) {
      return res.status(400).json({ error: 'ID lead dan lead terkait harus berupa UUID valid.', code: 'INVALID_UUID' });
    }
    if (leadId === String(relatedLeadId)) {
      return res.status(400).json({ error: 'Tidak dapat menghubungkan lead dengan dirinya sendiri.', code: 'SELF_RELATION_FORBIDDEN' });
    }

    const VALID_TYPES = ['SAME_CUSTOMER', 'SAME_CUSTOMER_NAME', 'SAME_COMPANY', 'SHARED_OPPORTUNITY', 'MANUAL_LINK', 'OTHER'];
    const cleanType = String(relationType || 'MANUAL_LINK').trim().toUpperCase();
    if (!VALID_TYPES.includes(cleanType)) {
      return res.status(400).json({ error: 'Tipe relasi lead tidak valid.', code: 'INVALID_RELATION_TYPE' });
    }

    const [leadARow, leadBRow] = await Promise.all([
      db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.isDeleted, false))).limit(1),
      db.select().from(leads).where(and(eq(leads.id, String(relatedLeadId)), eq(leads.isDeleted, false))).limit(1),
    ]);

    if (leadARow.length === 0 || leadBRow.length === 0) {
      return res.status(404).json({ error: 'Salah satu lead tidak ditemukan atau sudah dihapus.', code: 'LEAD_NOT_FOUND' });
    }

    const sourceLead = leadARow[0];
    const targetLead = leadBRow[0];
    if (sourceLead.originType === 'MARKETING_SELF_SOURCED' || targetLead.originType === 'MARKETING_SELF_SOURCED') {
      return res.status(403).json({
        error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi dan tidak dapat ditautkan ke relasi publik.',
        code: 'FORBIDDEN_PRIVATE_LEAD',
      });
    }
    const [pairA, pairB] = canonicalLeadPair(leadId, String(relatedLeadId));
    const cleanReason = reason && String(reason).trim() ? String(reason).trim() : null;

    const existingRes = await db
      .select()
      .from(leadRelations)
      .where(and(eq(leadRelations.leadId, pairA), eq(leadRelations.relatedLeadId, pairB)))
      .limit(1);

    await db.execute(sql`
      INSERT INTO lead_relations (lead_id, related_lead_id, relation_type, status, reason, created_by, confirmed_by, confirmed_at)
      VALUES (${pairA}, ${pairB}, ${cleanType}, 'CONFIRMED', ${cleanReason}, ${user.id}, ${user.id}, NOW())
      ON CONFLICT (lead_id, related_lead_id) DO UPDATE SET
        relation_type = ${cleanType},
        status = 'CONFIRMED',
        reason = COALESCE(${cleanReason}, lead_relations.reason),
        confirmed_by = ${user.id},
        confirmed_at = NOW(),
        updated_at = NOW()
    `);

    await logAuditEvent({
      userId: user.id,
      action: existingRes.length > 0 ? 'CONFIRM_RELATED_LEAD' : 'LINK_RELATED_LEAD',
      entity: 'lead_relations',
      entityId: `${pairA}_${pairB}`,
      oldValue: existingRes[0]
        ? { status: existingRes[0].status, relationType: existingRes[0].relationType, reason: existingRes[0].reason }
        : null,
      newValue: {
        leadId: sourceLead.id,
        leadNumber: sourceLead.leadNumber,
        relatedLeadId: targetLead.id,
        relatedLeadNumber: targetLead.leadNumber,
        relationType: cleanType,
        status: 'CONFIRMED',
        reason: cleanReason,
      },
      ipAddress: req.ip,
    });

    const ownersToNotify = Array.from(
      new Set([sourceLead.assignedTo, targetLead.assignedTo].filter((id): id is string => Boolean(id) && id !== user.id))
    );
    for (const ownerId of ownersToNotify) {
      await createNotification({
        userId: ownerId,
        type: 'LEAD_RELATION_LINKED',
        title: 'Relasi Antar-Lead Dikonfirmasi',
        message: `${user.name} menghubungkan ${sourceLead.leadNumber || 'Lead'} dengan ${targetLead.leadNumber || 'Lead'} untuk penelusuran riwayat pelanggan.`,
        entityType: 'leads',
        entityId: ownerId === sourceLead.assignedTo ? sourceLead.id : targetLead.id,
      });
    }

    return res.status(201).json({
      message: `Relasi antara ${sourceLead.leadNumber} dan ${targetLead.leadNumber} berhasil dikonfirmasi.`,
    });
  }
);

/**
 * DELETE /api/leads/:id/relations/:relatedLeadId
 * Unlink / reject a relation between two leads with audit trail.
 */
leadRouter.delete(
  '/api/leads/:id/relations/:relatedLeadId',
  requireAuth,
  requirePermission('lead:manage_relations'),
  async (req: Request, res: Response) => {
    const user = req.user!;
    const leadId = req.params.id;
    const relatedLeadId = req.params.relatedLeadId;
    const reason = (req.body?.reason || req.query.reason || '').toString().trim() || 'Relasi diputuskan oleh admin/supervisor';

    if (!isValidUuid(leadId) || !isValidUuid(relatedLeadId)) {
      return res.status(400).json({ error: 'Invalid UUID format', code: 'INVALID_UUID' });
    }

    const [pairA, pairB] = canonicalLeadPair(leadId, relatedLeadId);
    const existingRes = await db
      .select()
      .from(leadRelations)
      .where(and(eq(leadRelations.leadId, pairA), eq(leadRelations.relatedLeadId, pairB)))
      .limit(1);

    if (existingRes.length === 0) {
      return res.status(404).json({ error: 'Relasi antar-lead tidak ditemukan.', code: 'RELATION_NOT_FOUND' });
    }

    const [leadARow, leadBRow] = await Promise.all([
      db.select({ leadNumber: leads.leadNumber, originType: leads.originType }).from(leads).where(eq(leads.id, leadId)).limit(1),
      db.select({ leadNumber: leads.leadNumber, originType: leads.originType }).from(leads).where(eq(leads.id, relatedLeadId)).limit(1),
    ]);
    if (leadARow[0]?.originType === 'MARKETING_SELF_SOURCED' || leadBRow[0]?.originType === 'MARKETING_SELF_SOURCED') {
      return res.status(403).json({
        error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi.',
        code: 'FORBIDDEN_PRIVATE_LEAD',
      });
    }

    await db
      .update(leadRelations)
      .set({
        status: 'REJECTED',
        reason,
        updatedAt: new Date(),
      })
      .where(and(eq(leadRelations.leadId, pairA), eq(leadRelations.relatedLeadId, pairB)));

    await logAuditEvent({
      userId: user.id,
      action: 'UNLINK_RELATED_LEAD',
      entity: 'lead_relations',
      entityId: `${pairA}_${pairB}`,
      oldValue: {
        status: existingRes[0].status,
        relationType: existingRes[0].relationType,
        reason: existingRes[0].reason,
      },
      newValue: {
        leadId,
        leadNumber: leadARow[0]?.leadNumber || null,
        relatedLeadId,
        relatedLeadNumber: leadBRow[0]?.leadNumber || null,
        status: 'REJECTED',
        reason,
      },
      ipAddress: req.ip,
    });

    return res.json({ message: 'Relasi antar-lead berhasil diputuskan.' });
  }
);

