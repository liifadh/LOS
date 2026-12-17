// src/routes/bookings.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { 
  bookings, 
  leads, 
  customers, 
  services, 
  users, 
  payments 
} from '../db/schema.ts';
import { eq, and, desc, sql, type SQL } from 'drizzle-orm';
import { requireAuth, requirePermission, hasPermission } from '../middleware/auth.ts';
import { logAuditEvent } from '../services/audit.ts';
import { AuditAction } from '../types/auth.ts';
import { isValidUuid, isValidDateInput, TransactionHttpError, handleRouteError, isStaleTimestamp } from '../lib/validation.ts';
import { 
  generateBookingNumber, 
  getLeadClosingSummary, 
  getCustomerClassification,
  getBookingCustomerClassification,
  syncLeadClosingAttribution,
} from '../services/booking.ts';
import { createNotificationsForUsers, notifyUsersByRoles } from '../services/notifications.ts';
import { formatInvoiceStatus } from '../lib/labels.ts';

export const bookingRouter = Router();

/**
 * GET /api/bookings
 * Scoped booking listing with search, pagination, filters, and dynamic customer classification
 */
bookingRouter.get('/api/bookings', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const canViewAll = hasPermission(user, 'booking:view_all');
  const canViewOwn = hasPermission(user, 'booking:view_own');

  if (!canViewAll && !canViewOwn) {
    return res.status(403).json({
      error: 'Forbidden: No permission to view bookings',
      code: 'FORBIDDEN_BOOKING_VIEW',
    });
  }

  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
  const offset = (page - 1) * limit;

  // Filters
  const leadId = req.query.lead_id as string | undefined;
  const customerId = req.query.customer_id as string | undefined;
  const serviceId = req.query.service_id as string | undefined;
  const status = req.query.status as string | undefined;
  const startDate = req.query.start_date as string | undefined;
  const endDate = req.query.end_date as string | undefined;
  const search = req.query.search ? String(req.query.search).trim() : '';

  // Validate UUID & date query filters
  if (leadId && !isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid lead_id format', code: 'INVALID_UUID' });
  }
  if (customerId && !isValidUuid(customerId)) {
    return res.status(400).json({ error: 'Invalid customer_id format', code: 'INVALID_UUID' });
  }
  if (serviceId && !isValidUuid(serviceId)) {
    return res.status(400).json({ error: 'Invalid service_id format', code: 'INVALID_UUID' });
  }
  if (startDate && !isValidDateInput(startDate)) {
    return res.status(400).json({ error: 'Invalid start_date format', code: 'INVALID_DATE' });
  }
  if (endDate && !isValidDateInput(endDate)) {
    return res.status(400).json({ error: 'Invalid end_date format', code: 'INVALID_DATE' });
  }

  // Server-side Scope Enforcement + parameterized filters
  const conditions: SQL[] = [sql`b.is_deleted = false`];
  const closingOwnerFilter = req.query.closing_owner_id as string | undefined;
  const attributionStatusFilter = req.query.attribution_status as string | undefined;

  if (closingOwnerFilter && !isValidUuid(closingOwnerFilter)) {
    return res.status(400).json({ error: 'Invalid closing_owner_id format', code: 'INVALID_UUID' });
  }

  if (canViewAll) {
    // Public/company bookings view excludes private MARKETING_SELF_SOURCED transactions
    conditions.push(sql`l.origin_type != 'MARKETING_SELF_SOURCED'`);
    const requestedAssignedTo = req.query.assigned_to as string | undefined;
    if (requestedAssignedTo) {
      if (!isValidUuid(requestedAssignedTo)) {
        return res.status(400).json({ error: 'Invalid assigned_to format', code: 'INVALID_UUID' });
      }
      conditions.push(sql`(l.assigned_to = ${requestedAssignedTo} OR b.closing_owner_id = ${requestedAssignedTo})`);
    }
    if (closingOwnerFilter) {
      conditions.push(sql`b.closing_owner_id = ${closingOwnerFilter}`);
    }
  } else {
    // Marketing scope: Own private self-sourced bookings OR public bookings where user is owner/assignee/creator/co-contributor
    conditions.push(sql`(
      (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
      OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND (b.closing_owner_id = ${user.id} OR l.assigned_to = ${user.id} OR b.created_by = ${user.id} OR b.co_contributor_id = ${user.id}))
    )`);
  }

  if (leadId) conditions.push(sql`b.lead_id = ${leadId}`);
  if (customerId) conditions.push(sql`b.customer_id = ${customerId}`);
  if (serviceId) conditions.push(sql`b.service_id = ${serviceId}`);
  if (status) conditions.push(sql`b.status = ${status}`);
  if (attributionStatusFilter) conditions.push(sql`b.closing_attribution_status = ${attributionStatusFilter}`);
  if (startDate) conditions.push(sql`b.booking_date >= ${startDate}::date`);
  if (endDate) conditions.push(sql`b.booking_date <= ${endDate}::date`);

  if (search) {
    const pattern = `%${search}%`;
    conditions.push(sql`(
      b.booking_number ILIKE ${pattern}
      OR l.lead_number ILIKE ${pattern}
      OR c.contact_name ILIKE ${pattern}
      OR b.registered_name ILIKE ${pattern}
      OR c.company_name ILIKE ${pattern}
      OR b.notes ILIKE ${pattern}
    )`);
  }

  const whereClause = sql.join(conditions, sql` AND `);

  // Count total matching
  const countSql = sql`
    SELECT COUNT(*)::int as total
    FROM bookings b
    JOIN leads l ON b.lead_id = l.id
    JOIN customers c ON b.customer_id = c.id
    WHERE ${whereClause}
  `;
  const countRes = await db.execute(countSql);
  const totalCount = Number(countRes.rows[0]?.total || 0);

  // Main query joined with leads, customers, services, creator, assignee, and closing attribution owners
  const dataSql = sql`
    SELECT 
      b.id,
      b.booking_number AS "bookingNumber",
      b.lead_id AS "leadId",
      l.lead_number AS "leadNumber",
      b.customer_id AS "customerId",
      b.service_id AS "serviceId",
      b.booking_date AS "bookingDate",
      b.service_date AS "serviceDate",
      b.service_end_date AS "serviceEndDate",
      b.registered_name AS "registeredName",
      b.closing_owner_id AS "closingOwnerId",
      b.co_contributor_id AS "coContributorId",
      b.closing_attribution_status AS "closingAttributionStatus",
      b.attribution_notes AS "attributionNotes",
      b.attribution_requested_by AS "attributionRequestedBy",
      b.attribution_approved_by AS "attributionApprovedBy",
      b.attribution_approved_at AS "attributionApprovedAt",
      b.booked_value::numeric AS "bookedValue",
      b.status,
      b.cancellation_reason AS "cancellationReason",
      b.cancelled_at AS "cancelledAt",
      b.cancelled_by AS "cancelledBy",
      b.invoice_number AS "invoiceNumber",
      b.invoice_date AS "invoiceDate",
      b.invoice_status AS "invoiceStatus",
      b.surat_jalan_number AS "suratJalanNumber",
      b.notes,
      b.created_by AS "createdBy",
      b.created_at AS "createdAt",
      b.updated_at AS "updatedAt",
      c.contact_name AS "customerName",
      c.company_name AS "customerCompany",
      c.whatsapp AS "customerWhatsapp",
      s.code AS "serviceCode",
      s.name AS "serviceName",
      l.origin_type AS "originType",
      l.initial_owner_id AS "initialOwnerId",
      l.assigned_to AS "assignedTo",
      u_initial.name AS "initialOwnerName",
      u_assignee.name AS "assigneeName",
      u_closing.name AS "closingOwnerName",
      u_contrib.name AS "coContributorName",
      u_req.name AS "attributionRequestedByName",
      u_app.name AS "attributionApprovedByName",
      u_creator.name AS "creatorName",
      u_canceller.name AS "cancellerName",
      (
        SELECT COUNT(*)::int
        FROM bookings b_prev
        JOIN leads lp ON b_prev.lead_id = lp.id
        WHERE b_prev.customer_id = b.customer_id
          AND b_prev.is_deleted = false
          AND b_prev.status != 'CANCELLED'
          AND lp.is_deleted = false
          AND (
            (l.origin_type = 'MARKETING_SELF_SOURCED' AND lp.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(lp.assigned_to, lp.created_by) = COALESCE(l.assigned_to, l.created_by))
            OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND lp.origin_type != 'MARKETING_SELF_SOURCED')
          )
          AND b_prev.id != b.id
          AND (
            b_prev.booking_date < b.booking_date
            OR (b_prev.booking_date = b.booking_date AND b_prev.created_at < b.created_at)
          )
      ) AS "priorValidBookings"
    FROM bookings b
    JOIN leads l ON b.lead_id = l.id
    JOIN customers c ON b.customer_id = c.id
    JOIN services s ON b.service_id = s.id
    LEFT JOIN users u_initial ON l.initial_owner_id = u_initial.id
    LEFT JOIN users u_assignee ON l.assigned_to = u_assignee.id
    LEFT JOIN users u_closing ON b.closing_owner_id = u_closing.id
    LEFT JOIN users u_contrib ON b.co_contributor_id = u_contrib.id
    LEFT JOIN users u_req ON b.attribution_requested_by = u_req.id
    LEFT JOIN users u_app ON b.attribution_approved_by = u_app.id
    LEFT JOIN users u_creator ON b.created_by = u_creator.id
    LEFT JOIN users u_canceller ON b.cancelled_by = u_canceller.id
    WHERE ${whereClause}
    ORDER BY b.booking_date DESC, b.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  const dataRes = await db.execute(dataSql);

  const formattedRows = dataRes.rows.map((r: any) => {
    const priorCount = Number(r.priorValidBookings || 0);
    const classification = priorCount === 0 ? 'NEW' : 'REPEAT';
    const isValid = !r.isDeleted && r.status !== 'CANCELLED';

    return {
      ...r,
      classification,
      customerClassification: classification,
      isValid,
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
 * GET /api/bookings/:id
 * Single booking detail with joined lead, customer, service, creator, and payments
 */
bookingRouter.get('/api/bookings/:id', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const bookingId = req.params.id;

  if (!isValidUuid(bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID format', code: 'INVALID_UUID' });
  }

  const canViewAll = hasPermission(user, 'booking:view_all');
  const canViewOwn = hasPermission(user, 'booking:view_own');

  if (!canViewAll && !canViewOwn) {
    return res.status(403).json({
      error: 'Forbidden: No permission to view bookings',
      code: 'FORBIDDEN_BOOKING_VIEW',
    });
  }

  const dataRes = await db.execute(sql`
    SELECT 
      b.id,
      b.booking_number AS "bookingNumber",
      b.lead_id AS "leadId",
      l.lead_number AS "leadNumber",
      b.customer_id AS "customerId",
      b.service_id AS "serviceId",
      b.booking_date AS "bookingDate",
      b.service_date AS "serviceDate",
      b.service_end_date AS "serviceEndDate",
      b.registered_name AS "registeredName",
      b.closing_owner_id AS "closingOwnerId",
      b.co_contributor_id AS "coContributorId",
      b.closing_attribution_status AS "closingAttributionStatus",
      b.attribution_notes AS "attributionNotes",
      b.attribution_requested_by AS "attributionRequestedBy",
      b.attribution_approved_by AS "attributionApprovedBy",
      b.attribution_approved_at AS "attributionApprovedAt",
      b.booked_value::numeric AS "bookedValue",
      b.status,
      b.cancellation_reason AS "cancellationReason",
      b.cancelled_at AS "cancelledAt",
      b.cancelled_by AS "cancelledBy",
      b.invoice_number AS "invoiceNumber",
      b.invoice_date AS "invoiceDate",
      b.invoice_status AS "invoiceStatus",
      b.surat_jalan_number AS "suratJalanNumber",
      b.notes,
      b.created_by AS "createdBy",
      b.is_deleted AS "isDeleted",
      b.created_at AS "createdAt",
      b.updated_at AS "updatedAt",
      c.contact_name AS "customerName",
      c.company_name AS "customerCompany",
      c.whatsapp AS "customerWhatsapp",
      c.email AS "customerEmail",
      s.code AS "serviceCode",
      s.name AS "serviceName",
      l.origin_type AS "originType",
      l.initial_owner_id AS "initialOwnerId",
      l.assigned_to AS "assignedTo",
      l.created_by AS "leadCreatedBy",
      l.stage AS "leadStage",
      l.need_description AS "needDescription",
      u_initial.name AS "initialOwnerName",
      u_assignee.name AS "assigneeName",
      u_closing.name AS "closingOwnerName",
      u_contrib.name AS "coContributorName",
      u_req.name AS "attributionRequestedByName",
      u_app.name AS "attributionApprovedByName",
      u_creator.name AS "creatorName",
      u_canceller.name AS "cancellerName",
      (
        SELECT COUNT(*)::int
        FROM bookings b_prev
        JOIN leads lp ON b_prev.lead_id = lp.id
        WHERE b_prev.customer_id = b.customer_id
          AND b_prev.is_deleted = false
          AND b_prev.status != 'CANCELLED'
          AND lp.is_deleted = false
          AND (
            (l.origin_type = 'MARKETING_SELF_SOURCED' AND lp.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(lp.assigned_to, lp.created_by) = COALESCE(l.assigned_to, l.created_by))
            OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND lp.origin_type != 'MARKETING_SELF_SOURCED')
          )
          AND b_prev.id != b.id
          AND (
            b_prev.booking_date < b.booking_date
            OR (b_prev.booking_date = b.booking_date AND b_prev.created_at < b.created_at)
          )
      ) AS "priorValidBookings"
    FROM bookings b
    JOIN leads l ON b.lead_id = l.id
    JOIN customers c ON b.customer_id = c.id
    JOIN services s ON b.service_id = s.id
    LEFT JOIN users u_initial ON l.initial_owner_id = u_initial.id
    LEFT JOIN users u_assignee ON l.assigned_to = u_assignee.id
    LEFT JOIN users u_closing ON b.closing_owner_id = u_closing.id
    LEFT JOIN users u_contrib ON b.co_contributor_id = u_contrib.id
    LEFT JOIN users u_req ON b.attribution_requested_by = u_req.id
    LEFT JOIN users u_app ON b.attribution_approved_by = u_app.id
    LEFT JOIN users u_creator ON b.created_by = u_creator.id
    LEFT JOIN users u_canceller ON b.cancelled_by = u_canceller.id
    WHERE b.id = ${bookingId} AND b.is_deleted = false
    LIMIT 1
  `);

  if (dataRes.rows.length === 0) {
    return res.status(404).json({ error: 'Booking not found', code: 'BOOKING_NOT_FOUND' });
  }

  const row: any = dataRes.rows[0];
  const leadOwnerId = row.assignedTo || row.leadCreatedBy;

  if (row.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Booking dari Prospek Mandiri Marketing bersifat pribadi dan hanya dapat dilihat oleh pemiliknya.',
      code: 'FORBIDDEN_PRIVATE_BOOKING',
    });
  }

  // Marketing scope check (includes closingOwnerId and coContributorId so attributed/collaborating marketers can inspect their booking)
  if (!canViewAll) {
    if (
      row.closingOwnerId !== user.id &&
      row.assignedTo !== user.id &&
      row.createdBy !== user.id &&
      row.coContributorId !== user.id &&
      !(row.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId === user.id)
    ) {
      return res.status(403).json({
        error: 'Forbidden: You do not have access to this booking',
        code: 'FORBIDDEN_BOOKING_SCOPE',
      });
    }
  }

  const priorCount = Number(row.priorValidBookings || 0);
  const classification = priorCount === 0 ? 'NEW' : 'REPEAT';
  const isValid = !row.isDeleted && row.status !== 'CANCELLED';

  // Fetch payments with creator name
  const paymentsRes = await db
    .select({
      id: payments.id,
      bookingId: payments.bookingId,
      amount: payments.amount,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
      referenceNumber: payments.referenceNumber,
      notes: payments.notes,
      createdBy: payments.createdBy,
      creatorName: users.name,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .leftJoin(users, eq(payments.createdBy, users.id))
    .where(eq(payments.bookingId, bookingId))
    .orderBy(desc(payments.paymentDate), desc(payments.createdAt));

  const totalPayments = paymentsRes.reduce((acc, p) => acc + Number(p.amount || 0), 0);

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
    WHERE (a.entity = 'bookings' AND a.entity_id = ${bookingId})
       OR (a.entity = 'payments' AND a.new_value->>'bookingId' = ${bookingId})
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
      ...row,
      classification,
      customerClassification: classification,
      isValid,
      payments: paymentsRes,
      totalPaymentsCollected: totalPayments,
      auditTimeline,
    },
  });
});

/**
 * POST /api/bookings
 * Create booking linked to a lead with atomic booking number, server-derived attribution,
 * and immediate dynamic Closing calculation
 */
bookingRouter.post('/api/bookings', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const canCreate = hasPermission(user, 'booking:create');

  if (!canCreate) {
    return res.status(403).json({
      error: 'Forbidden: No permission to create bookings',
      code: 'FORBIDDEN_BOOKING_CREATE',
    });
  }

  const {
    leadId,
    bookingDate,
    serviceDate,
    serviceEndDate,
    registeredName,
    closingOwnerId,
    coContributorId,
    attributionNotes,
    bookedValue,
    invoiceNumber,
    invoiceDate,
    invoiceStatus,
    suratJalanNumber,
    notes,
  } = req.body;

  if (!leadId) {
    return res.status(400).json({ error: 'leadId is required', code: 'REQUIRED_FIELDS_MISSING' });
  }

  if (bookedValue === undefined || bookedValue === null || bookedValue === '') {
    return res.status(400).json({ error: 'bookedValue is required', code: 'REQUIRED_FIELDS_MISSING' });
  }

  const numVal = parseFloat(bookedValue);
  if (isNaN(numVal) || numVal < 0) {
    return res.status(400).json({
      error: 'bookedValue must be a non-negative number (booked_value >= 0)',
      code: 'INVALID_BOOKED_VALUE',
    });
  }

  if (bookingDate !== undefined && bookingDate !== null && String(bookingDate).trim() !== '' && !isValidDateInput(String(bookingDate).trim())) {
    return res.status(400).json({ error: 'Invalid bookingDate format (expected YYYY-MM-DD)', code: 'INVALID_DATE' });
  }
  if (serviceDate !== undefined && serviceDate !== null && String(serviceDate).trim() !== '' && !isValidDateInput(String(serviceDate).trim())) {
    return res.status(400).json({ error: 'Invalid serviceDate format (expected YYYY-MM-DD)', code: 'INVALID_DATE' });
  }
  if (serviceEndDate !== undefined && serviceEndDate !== null && String(serviceEndDate).trim() !== '' && !isValidDateInput(String(serviceEndDate).trim())) {
    return res.status(400).json({ error: 'Invalid serviceEndDate format (expected YYYY-MM-DD)', code: 'INVALID_DATE' });
  }
  if (invoiceDate !== undefined && invoiceDate !== null && String(invoiceDate).trim() !== '' && !isValidDateInput(String(invoiceDate).trim())) {
    return res.status(400).json({ error: 'Invalid invoiceDate format (expected YYYY-MM-DD)', code: 'INVALID_DATE' });
  }
  if (
    invoiceStatus !== undefined &&
    invoiceStatus !== null &&
    String(invoiceStatus).trim() !== '' &&
    !['UNPAID', 'PARTIAL', 'PAID'].includes(String(invoiceStatus).trim())
  ) {
    return res.status(400).json({
      error: 'Invalid invoiceStatus (must be UNPAID, PARTIAL, or PAID)',
      code: 'INVALID_INVOICE_STATUS',
    });
  }

  // 1. Fetch referenced Lead to guarantee relational integrity and enforce Marketing scope
  if (!isValidUuid(leadId)) {
    return res.status(400).json({ error: 'Invalid leadId format', code: 'INVALID_UUID' });
  }
  const leadRes = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, String(leadId)), eq(leads.isDeleted, false)))
    .limit(1);

  if (leadRes.length === 0) {
    return res.status(404).json({
      error: 'Referenced Lead not found or has been deleted',
      code: 'LEAD_NOT_FOUND',
    });
  }

  const lead = leadRes[0];
  const isPrivateLead = lead.originType === 'MARKETING_SELF_SOURCED';
  const leadOwnerId = lead.assignedTo || lead.createdBy;

  if (isPrivateLead && leadOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Prospek Mandiri Marketing bersifat pribadi dan hanya dapat diproses closing oleh pemiliknya.',
      code: 'FORBIDDEN_PRIVATE_LEAD',
    });
  }

  // Scope enforcement: users without booking:view_all can only create bookings for leads assigned to themselves
  const canViewAllBookings = hasPermission(user, 'booking:view_all');
  if (!isPrivateLead && !canViewAllBookings && lead.assignedTo !== user.id) {
    return res.status(403).json({
      error: 'Forbidden: You cannot create a booking for a lead assigned to another marketer',
      code: 'FORBIDDEN_LEAD_SCOPE',
    });
  }

  // Fetch customer contact_name as fallback for registeredName
  const custRes = await db
    .select({ contactName: customers.contactName })
    .from(customers)
    .where(eq(customers.id, lead.customerId))
    .limit(1);
  const effectiveRegisteredName =
    registeredName && String(registeredName).trim()
      ? String(registeredName).trim()
      : lead.registeredName || custRes[0]?.contactName || null;

  // Closing Attribution rules:
  // Default closingOwnerId = lead.assignedTo (or creator if Marketing)
  const defaultClosingOwnerId = isPrivateLead
    ? leadOwnerId
    : lead.assignedTo || (user.roleId === 'MARKETING' ? user.id : null);
  let effectiveClosingOwnerId = defaultClosingOwnerId;
  let effectiveCoContributorId: string | null = null;
  let effectiveAttributionStatus = 'DIRECT';
  const cleanAttributionNotes = attributionNotes && String(attributionNotes).trim() ? String(attributionNotes).trim() : null;
  let attributionRequestedBy: string | null = null;
  let attributionApprovedBy: string | null = null;
  let attributionApprovedAt: Date | null = null;

  const canOverrideAttribution = hasPermission(user, 'booking:attribute_override');

  if (closingOwnerId && String(closingOwnerId).trim()) {
    if (!isValidUuid(String(closingOwnerId))) {
      return res.status(400).json({ error: 'Format closingOwnerId tidak valid.', code: 'INVALID_UUID' });
    }
    if (String(closingOwnerId) !== defaultClosingOwnerId) {
      if (isPrivateLead) {
        return res.status(403).json({
          error: 'Closing Prospek Mandiri Pribadi selalu tercatat atas nama pemiliknya.',
          code: 'FORBIDDEN_ATTRIBUTION_OVERRIDE',
        });
      }
      if (!canOverrideAttribution) {
        return res.status(403).json({
          error: 'Hanya Supervisor atau Master Admin yang berwenang mengubah Closing Owner secara langsung.',
          code: 'FORBIDDEN_ATTRIBUTION_OVERRIDE',
        });
      }
      if (!cleanAttributionNotes) {
        return res.status(400).json({
          error: 'Alasan atribusi wajib diisi jika Closing Owner berbeda dari pemilik lead.',
          code: 'ATTRIBUTION_REASON_REQUIRED',
        });
      }
      const ownerRes = await db.select().from(users).where(eq(users.id, String(closingOwnerId))).limit(1);
      if (ownerRes.length === 0 || !ownerRes[0].isActive || ownerRes[0].roleId !== 'MARKETING') {
        return res.status(400).json({
          error: 'Closing Owner harus berupa personel Marketing yang aktif.',
          code: 'INVALID_CLOSING_OWNER',
        });
      }
      effectiveClosingOwnerId = ownerRes[0].id;
      effectiveAttributionStatus = 'CORRECTED';
      attributionApprovedBy = user.id;
      attributionApprovedAt = new Date();
    }
  }

  if (!effectiveClosingOwnerId) {
    return res.status(400).json({
      error: 'Lead belum memiliki Marketer (Lead Owner). Tugaskan Marketer terlebih dahulu sebelum menerbitkan booking.',
      code: 'CLOSING_OWNER_REQUIRED',
    });
  }

  if (coContributorId && String(coContributorId).trim()) {
    if (isPrivateLead) {
      return res.status(400).json({
        error: 'Atribusi khusus multi-marketing tidak berlaku untuk Prospek Mandiri Pribadi.',
        code: 'INVALID_CO_CONTRIBUTOR',
      });
    }
    if (!isValidUuid(String(coContributorId))) {
      return res.status(400).json({ error: 'Format coContributorId tidak valid.', code: 'INVALID_UUID' });
    }
    if (String(coContributorId) === effectiveClosingOwnerId) {
      return res.status(400).json({
        error: 'Kontributor pendukung tidak boleh sama dengan Closing Owner utama.',
        code: 'SAME_CLOSING_AND_CONTRIBUTOR',
      });
    }
    if (!cleanAttributionNotes) {
      return res.status(400).json({
        error: 'Alasan pengajuan atribusi khusus multi-marketing wajib diisi.',
        code: 'ATTRIBUTION_REASON_REQUIRED',
      });
    }
    const contribRes = await db.select().from(users).where(eq(users.id, String(coContributorId))).limit(1);
    if (contribRes.length === 0 || !contribRes[0].isActive || contribRes[0].roleId !== 'MARKETING') {
      return res.status(400).json({
        error: 'Kontributor pendukung harus berupa personel Marketing yang aktif.',
        code: 'INVALID_CO_CONTRIBUTOR',
      });
    }
    effectiveCoContributorId = contribRes[0].id;
    attributionRequestedBy = user.id;
    if (canOverrideAttribution) {
      effectiveAttributionStatus = 'SPECIAL_APPROVED';
      attributionApprovedBy = user.id;
      attributionApprovedAt = new Date();
    } else {
      effectiveAttributionStatus = 'SPECIAL_PENDING';
    }
  }

  // Dates handling
  const cleanBookingDate = bookingDate && String(bookingDate).trim() ? String(bookingDate).trim() : null;
  const cleanServiceDate = serviceDate && String(serviceDate).trim() ? String(serviceDate).trim() : null;
  const cleanServiceEndDate = serviceEndDate && String(serviceEndDate).trim() ? String(serviceEndDate).trim() : null;
  const cleanInvoiceDate = invoiceDate && String(invoiceDate).trim() ? String(invoiceDate).trim() : null;
  const cleanInvoiceStatus = invoiceStatus && String(invoiceStatus).trim() ? String(invoiceStatus).trim() : null;
  const effectiveBookingDate = cleanBookingDate || new Date().toISOString().split('T')[0];
  const effectiveServiceDate = cleanServiceDate || lead.serviceDate || effectiveBookingDate;

  let txResult: {
    newBooking: typeof bookings.$inferSelect;
    closingSummary: Awaited<ReturnType<typeof getLeadClosingSummary>>;
    customerClassification: 'NEW' | 'REPEAT';
  };

  try {
    txResult = await db.transaction(async (tx) => {
      // Lock parent lead row to serialize booking creation and attribution sync
      const lockedLead = await tx.execute(sql`
        SELECT id FROM leads WHERE id = ${lead.id} AND is_deleted = false FOR UPDATE
      `);
      if (lockedLead.rows.length === 0) {
        throw new TransactionHttpError(404, 'Referenced Lead not found or has been deleted', 'LEAD_NOT_FOUND');
      }

      // Guard against accidental rapid double-click submitting identical booking payload
      const dupBookingRes = await tx.execute(sql`
        SELECT id, booking_number AS "bookingNumber"
        FROM bookings
        WHERE lead_id = ${lead.id}
          AND is_deleted = false
          AND status != 'CANCELLED'
          AND created_by = ${user.id}
          AND booked_value = ${String(numVal)}::numeric
          AND booking_date = ${effectiveBookingDate}::date
          AND service_date = ${effectiveServiceDate}::date
          AND COALESCE(notes, '') = ${notes ? String(notes) : ''}
          AND created_at >= NOW() - INTERVAL '10 seconds'
        LIMIT 1
      `);
      if (dupBookingRes.rows.length > 0) {
        const existingNum = (dupBookingRes.rows[0] as any).bookingNumber;
        throw new TransactionHttpError(
          409,
          `Booking serupa (${existingNum}) baru saja dibuat. Periksa daftar booking agar tidak terjadi duplikasi.`,
          'DUPLICATE_BOOKING_SUBMISSION'
        );
      }

      // Generate atomic booking number inside transaction
      const bookingNumber = await generateBookingNumber(undefined, tx);

      const [newBooking] = await tx
        .insert(bookings)
        .values({
          bookingNumber,
          leadId: lead.id,
          customerId: lead.customerId,
          serviceId: lead.serviceId,
          bookingDate: effectiveBookingDate,
          serviceDate: effectiveServiceDate,
          serviceEndDate: cleanServiceEndDate || lead.serviceEndDate || null,
          registeredName: effectiveRegisteredName,
          closingOwnerId: effectiveClosingOwnerId,
          coContributorId: effectiveCoContributorId,
          closingAttributionStatus: effectiveAttributionStatus,
          attributionNotes: cleanAttributionNotes,
          attributionRequestedBy,
          attributionApprovedBy,
          attributionApprovedAt,
          bookedValue: String(numVal),
          status: 'CONFIRMED',
          invoiceNumber: invoiceNumber || null,
          invoiceDate: cleanInvoiceDate,
          invoiceStatus: cleanInvoiceStatus,
          suratJalanNumber: suratJalanNumber || null,
          notes: notes || null,
          createdBy: user.id,
        })
        .returning();

      await syncLeadClosingAttribution(lead.id, tx);
      const closingSummary = await getLeadClosingSummary(lead.id, tx);
      const customerClassification = await getBookingCustomerClassification(
        newBooking.id,
        lead.customerId,
        effectiveBookingDate,
        newBooking.createdAt,
        tx,
        { isPrivateLead, ownerUserId: leadOwnerId }
      );

      return { newBooking, closingSummary, customerClassification };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal membuat booking.');
  }

  const { newBooking, closingSummary, customerClassification } = txResult;
  const bookingNumber = newBooking.bookingNumber;

  // 4. Audit Log
  await logAuditEvent({
    userId: user.id,
    action: 'CREATE_BOOKING',
    entity: 'bookings',
    entityId: newBooking.id,
    newValue: {
      bookingNumber,
      leadId: lead.id,
      customerId: lead.customerId,
      serviceId: lead.serviceId,
      registeredName: effectiveRegisteredName,
      closingOwnerId: effectiveClosingOwnerId,
      coContributorId: effectiveCoContributorId,
      closingAttributionStatus: effectiveAttributionStatus,
      attributionNotes: cleanAttributionNotes,
      bookedValue: numVal,
      originType: lead.originType,
    },
    ipAddress: req.ip,
  });

  if (!isPrivateLead) {
    const formattedValue = new Intl.NumberFormat('id-ID').format(numVal);
    await createNotificationsForUsers({
      userIds: [lead.assignedTo, effectiveClosingOwnerId],
      excludeUserId: user.id,
      type: 'BOOKING_CREATED',
      title: 'Booking Baru Terbentuk',
      message: `Booking ${bookingNumber} senilai Rp ${formattedValue} dibuat oleh ${user.name}.`,
      entityType: 'bookings',
      entityId: newBooking.id,
    });
    await notifyUsersByRoles({
      roleIds: effectiveAttributionStatus === 'SPECIAL_PENDING' ? ['SUPERVISOR', 'MASTER_ADMIN', 'MANAGEMENT'] : ['SUPERVISOR', 'MANAGEMENT'],
      excludeUserId: user.id,
      type: effectiveAttributionStatus === 'SPECIAL_PENDING' ? 'ATTRIBUTION_REQUEST' : 'BOOKING_CREATED',
      title:
        effectiveAttributionStatus === 'SPECIAL_PENDING'
          ? 'Pengajuan Atribusi Khusus Booking'
          : 'Booking Baru (Closing Berhasil)',
      message:
        effectiveAttributionStatus === 'SPECIAL_PENDING'
          ? `${user.name} membuat booking ${bookingNumber} (Rp ${formattedValue}) dengan pengajuan atribusi khusus multi-marketing.`
          : `Booking ${bookingNumber} senilai Rp ${formattedValue} dibuat oleh ${user.name}.`,
      entityType: 'bookings',
      entityId: newBooking.id,
    });
  }

  return res.status(201).json({
    data: {
      ...newBooking,
      bookedValue: numVal,
      originType: lead.originType,
      classification: customerClassification,
      customerClassification,
    },
    closingSummary,
    message: 'Booking successfully created and Closed Won derived',
  });
});

/**
 * POST /api/bookings/:id/cancel
 * Primary Void/Cancel endpoint.
 * LOCKED RULE:
 * Only users with `booking:void` (Master Admin, Supervisor) may cancel/void a booking.
 * Marketing, Admin Leads, Management, CS MUST receive HTTP 403 Forbidden.
 * Cancellation reason is strictly required.
 */
bookingRouter.post('/api/bookings/:id/cancel', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const bookingId = req.params.id;
  const { reason } = req.body;

  if (!isValidUuid(bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID format', code: 'INVALID_UUID' });
  }

  if (!reason || !String(reason).trim()) {
    return res.status(400).json({
      error: 'Cancellation reason is required',
      code: 'REASON_REQUIRED',
    });
  }

  const cleanId = bookingId;
  const cleanReason = String(reason).trim();

  let txResult: {
    currentBooking: typeof bookings.$inferSelect;
    updatedBooking: typeof bookings.$inferSelect;
    closingSummary: Awaited<ReturnType<typeof getLeadClosingSummary>>;
    isPrivate: boolean;
    leadAssignedTo: string | null;
  };

  try {
    txResult = await db.transaction(async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT id FROM bookings WHERE id = ${cleanId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRes.rows.length === 0) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }

      const [currentBooking] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, cleanId), eq(bookings.isDeleted, false)))
        .limit(1);

      if (!currentBooking) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }

      const [parentLead] = await tx
        .select({ originType: leads.originType, assignedTo: leads.assignedTo, createdBy: leads.createdBy })
        .from(leads)
        .where(eq(leads.id, currentBooking.leadId))
        .limit(1);
      const isPrivate = parentLead?.originType === 'MARKETING_SELF_SOURCED';
      const leadOwnerId = parentLead ? (parentLead.assignedTo || parentLead.createdBy) : null;

      if (isPrivate) {
        if (leadOwnerId !== user.id) {
          throw new TransactionHttpError(
            403,
            'Akses Dibatasi: Booking dari Prospek Mandiri Marketing hanya dapat dibatalkan oleh pemiliknya.',
            'FORBIDDEN_PRIVATE_BOOKING'
          );
        }
      } else if (!hasPermission(user, 'booking:void')) {
        throw new TransactionHttpError(
          403,
          'Forbidden: Missing required permission booking:void',
          'FORBIDDEN_BOOKING_VOID'
        );
      }

      if (currentBooking.status === 'CANCELLED') {
        throw new TransactionHttpError(400, 'Booking is already cancelled', 'BOOKING_ALREADY_CANCELLED');
      }

      const [updatedBooking] = await tx
        .update(bookings)
        .set({
          status: 'CANCELLED',
          cancellationReason: cleanReason,
          cancelledAt: new Date(),
          cancelledBy: user.id,
          notes: currentBooking.notes ? `${currentBooking.notes} [CANCELLED]: ${cleanReason}` : `[CANCELLED]: ${cleanReason}`,
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, cleanId))
        .returning();

      await syncLeadClosingAttribution(currentBooking.leadId, tx);
      const closingSummary = await getLeadClosingSummary(currentBooking.leadId, tx);

      return { currentBooking, updatedBooking, closingSummary, isPrivate, leadAssignedTo: parentLead?.assignedTo || null };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal membatalkan booking.');
  }

  const { currentBooking, updatedBooking, closingSummary, isPrivate, leadAssignedTo } = txResult;

  // Audit Log
  await logAuditEvent({
    userId: user.id,
    action: 'CANCEL_BOOKING',
    entity: 'bookings',
    entityId: bookingId,
    oldValue: { status: currentBooking.status, bookedValue: currentBooking.bookedValue },
    newValue: { status: 'CANCELLED', reason: cleanReason },
    ipAddress: req.ip,
  });

  if (!isPrivate) {
    await createNotificationsForUsers({
      userIds: [currentBooking.createdBy, currentBooking.closingOwnerId, leadAssignedTo],
      excludeUserId: user.id,
      type: 'BOOKING_CANCELLED',
      title: 'Booking Dibatalkan',
      message: `Booking ${currentBooking.bookingNumber} dibatalkan oleh ${user.name}: ${cleanReason}`,
      entityType: 'bookings',
      entityId: bookingId,
    });
  }

  return res.json({
    data: updatedBooking,
    closingSummary,
    message: 'Booking successfully cancelled and Closing status recalculated',
  });
});

/**
 * POST /api/bookings/:id/void
 * Alias for cancellation endpoint supporting existing convention
 */
bookingRouter.post('/api/bookings/:id/void', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const bookingId = req.params.id;
  const { reason } = req.body;

  if (!isValidUuid(bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID format', code: 'INVALID_UUID' });
  }

  if (!reason || !String(reason).trim()) {
    return res.status(400).json({
      error: 'Cancellation reason is required',
      code: 'REASON_REQUIRED',
    });
  }

  const cleanId = bookingId;
  const cleanReason = String(reason).trim();

  let txResult: {
    currentBooking: typeof bookings.$inferSelect;
    updatedBooking: typeof bookings.$inferSelect;
    closingSummary: Awaited<ReturnType<typeof getLeadClosingSummary>>;
    isPrivate: boolean;
    leadAssignedTo: string | null;
  };

  try {
    txResult = await db.transaction(async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT id FROM bookings WHERE id = ${cleanId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRes.rows.length === 0) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }

      const [currentBooking] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, cleanId), eq(bookings.isDeleted, false)))
        .limit(1);

      if (!currentBooking) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }

      const [parentLead] = await tx
        .select({ originType: leads.originType, assignedTo: leads.assignedTo, createdBy: leads.createdBy })
        .from(leads)
        .where(eq(leads.id, currentBooking.leadId))
        .limit(1);
      const isPrivate = parentLead?.originType === 'MARKETING_SELF_SOURCED';
      const leadOwnerId = parentLead ? (parentLead.assignedTo || parentLead.createdBy) : null;

      if (isPrivate) {
        if (leadOwnerId !== user.id) {
          throw new TransactionHttpError(
            403,
            'Akses Dibatasi: Booking dari Prospek Mandiri Marketing hanya dapat dibatalkan oleh pemiliknya.',
            'FORBIDDEN_PRIVATE_BOOKING'
          );
        }
      } else if (!hasPermission(user, 'booking:void')) {
        throw new TransactionHttpError(
          403,
          'Forbidden: Missing required permission booking:void',
          'FORBIDDEN_BOOKING_VOID'
        );
      }

      if (currentBooking.status === 'CANCELLED') {
        throw new TransactionHttpError(400, 'Booking is already cancelled', 'BOOKING_ALREADY_CANCELLED');
      }

      const [updatedBooking] = await tx
        .update(bookings)
        .set({
          status: 'CANCELLED',
          cancellationReason: cleanReason,
          cancelledAt: new Date(),
          cancelledBy: user.id,
          notes: currentBooking.notes ? `${currentBooking.notes} [VOID]: ${cleanReason}` : `[VOID]: ${cleanReason}`,
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, cleanId))
        .returning();

      await syncLeadClosingAttribution(currentBooking.leadId, tx);
      const closingSummary = await getLeadClosingSummary(currentBooking.leadId, tx);

      return { currentBooking, updatedBooking, closingSummary, isPrivate, leadAssignedTo: parentLead?.assignedTo || null };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal membatalkan (void) booking.');
  }

  const { currentBooking, updatedBooking, closingSummary, isPrivate, leadAssignedTo } = txResult;

  await logAuditEvent({
    userId: user.id,
    action: 'VOID_BOOKING',
    entity: 'bookings',
    entityId: bookingId,
    oldValue: { status: currentBooking.status, bookedValue: currentBooking.bookedValue },
    newValue: { status: 'CANCELLED', reason: cleanReason },
    ipAddress: req.ip,
  });

  if (!isPrivate) {
    await createNotificationsForUsers({
      userIds: [currentBooking.createdBy, currentBooking.closingOwnerId, leadAssignedTo],
      excludeUserId: user.id,
      type: 'BOOKING_CANCELLED',
      title: 'Booking Dibatalkan',
      message: `Booking ${currentBooking.bookingNumber} dibatalkan oleh ${user.name}: ${cleanReason}`,
      entityType: 'bookings',
      entityId: bookingId,
    });
  }

  return res.json({
    data: updatedBooking,
    closingSummary,
    message: 'Booking successfully voided and Closing status recalculated',
  });
});

/**
 * PATCH /api/bookings/:id
 * General booking update (e.g. notes, dates, invoice info)
 * Does NOT allow status change to CANCELLED (must use /cancel with reason)
 */
bookingRouter.patch('/api/bookings/:id', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const bookingId = req.params.id;

  if (!isValidUuid(bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID format', code: 'INVALID_UUID' });
  }

  const cleanId = bookingId;
  const currentBookingRes = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, cleanId), eq(bookings.isDeleted, false)))
    .limit(1);

  if (currentBookingRes.length === 0) {
    return res.status(404).json({ error: 'Booking not found', code: 'BOOKING_NOT_FOUND' });
  }

  const currentBooking = currentBookingRes[0];

  // Permission check: booking:update is required for mutation
  if (!hasPermission(user, 'booking:update')) {
    return res.status(403).json({
      error: 'Forbidden: Missing required permission booking:update',
      code: 'FORBIDDEN_BOOKING_MODIFY',
    });
  }

  const leadRes = await db.select().from(leads).where(eq(leads.id, currentBooking.leadId)).limit(1);
  const parentLead = leadRes[0];
  const isPrivateBooking = parentLead?.originType === 'MARKETING_SELF_SOURCED';
  const leadOwnerId = parentLead ? (parentLead.assignedTo || parentLead.createdBy) : null;

  if (isPrivateBooking && leadOwnerId !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Booking dari Prospek Mandiri Marketing bersifat pribadi.',
      code: 'FORBIDDEN_PRIVATE_BOOKING',
    });
  }

  // Authorization resource scope:
  // Users with booking:view_all -> global (for non-private)
  // Users without booking:view_all (e.g. MARKETING) -> strictly scoped to bookings where lead is assigned to user OR created by user
  if (!hasPermission(user, 'booking:view_all')) {
    if (
      !parentLead ||
      (currentBooking.closingOwnerId !== user.id &&
        parentLead.assignedTo !== user.id &&
        currentBooking.createdBy !== user.id &&
        !(isPrivateBooking && leadOwnerId === user.id))
    ) {
      return res.status(403).json({
        error: 'Forbidden: You cannot modify this booking',
        code: 'FORBIDDEN_BOOKING_SCOPE',
      });
    }
  }

  if (currentBooking.status === 'CANCELLED') {
    return res.status(400).json({
      error: 'Booking yang sudah dibatalkan (CANCELLED) tidak dapat diubah.',
      code: 'BOOKING_CANCELLED_IMMUTABLE',
    });
  }

  const {
    bookedValue,
    serviceDate,
    serviceEndDate,
    invoiceNumber,
    invoiceDate,
    invoiceStatus,
    suratJalanNumber,
    notes,
    status,
    expectedUpdatedAt,
  } = req.body;

  // Accidental cancellation prevention
  if (status === 'CANCELLED') {
    return res.status(400).json({
      error: 'Cannot cancel booking via generic PATCH. Use POST /api/bookings/:id/cancel with a required reason.',
      code: 'USE_CANCEL_ENDPOINT',
    });
  }

  const updateData: Record<string, any> = {
    updatedAt: new Date(),
  };

  if (status !== undefined) {
    const allowedTargetStatuses = ['CONFIRMED', 'COMPLETED'];
    if (!allowedTargetStatuses.includes(String(status))) {
      return res.status(400).json({
        error: 'Status booking tidak valid. Status yang diizinkan: CONFIRMED atau COMPLETED.',
        code: 'INVALID_BOOKING_STATUS',
      });
    }
    if (status === 'CONFIRMED' && currentBooking.status === 'COMPLETED' && !isPrivateBooking && !hasPermission(user, 'booking:void')) {
      return res.status(403).json({
        error: 'Hanya Supervisor atau Master Admin yang dapat membuka kembali booking yang sudah selesai.',
        code: 'FORBIDDEN_REOPEN_BOOKING',
      });
    }
    updateData.status = status;
  }

  if (bookedValue !== undefined) {
    // Business rule: MARKETING is only allowed to modify bookedValue on CONFIRMED bookings
    if (user.roleId === 'MARKETING' && currentBooking.status !== 'CONFIRMED') {
      return res.status(403).json({
        error: `Forbidden: Marketing can only modify bookedValue on CONFIRMED bookings. Current booking status is ${currentBooking.status}.`,
        code: 'FORBIDDEN_BOOKED_VALUE_STATUS',
      });
    }

    const numVal = parseFloat(bookedValue);
    if (isNaN(numVal) || numVal < 0) {
      return res.status(400).json({
        error: 'bookedValue must be a non-negative number',
        code: 'INVALID_BOOKED_VALUE',
      });
    }
    updateData.bookedValue = String(numVal);
  }

  if (serviceDate !== undefined) {
    if (!isValidDateInput(serviceDate)) {
      return res.status(400).json({ error: 'Format tanggal mulai layanan tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
    }
    updateData.serviceDate = String(serviceDate);
  }

  if (serviceEndDate !== undefined) {
    if (serviceEndDate === null || serviceEndDate === '') {
      updateData.serviceEndDate = null;
    } else if (!isValidDateInput(serviceEndDate)) {
      return res.status(400).json({ error: 'Format tanggal selesai layanan tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
    } else {
      updateData.serviceEndDate = String(serviceEndDate);
    }
  }

  if (invoiceNumber !== undefined) {
    updateData.invoiceNumber = invoiceNumber && String(invoiceNumber).trim() ? String(invoiceNumber).trim() : null;
  }

  if (invoiceDate !== undefined) {
    if (invoiceDate === null || invoiceDate === '') {
      updateData.invoiceDate = null;
    } else if (!isValidDateInput(invoiceDate)) {
      return res.status(400).json({ error: 'Format tanggal invoice tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
    } else {
      updateData.invoiceDate = String(invoiceDate);
    }
  }

  if (invoiceStatus !== undefined) {
    if (invoiceStatus === null || invoiceStatus === '') {
      updateData.invoiceStatus = null;
    } else {
      const validInvoiceStatuses = ['UNPAID', 'PARTIAL', 'PAID'];
      const cleanInvStatus = String(invoiceStatus).trim().toUpperCase();
      if (!validInvoiceStatuses.includes(cleanInvStatus)) {
        return res.status(400).json({
          error: 'Status invoice tidak valid (UNPAID, PARTIAL, atau PAID).',
          code: 'INVALID_INVOICE_STATUS',
        });
      }
      updateData.invoiceStatus = cleanInvStatus;
    }
  }

  if (suratJalanNumber !== undefined) {
    updateData.suratJalanNumber = suratJalanNumber && String(suratJalanNumber).trim() ? String(suratJalanNumber).trim() : null;
  }

  if (notes !== undefined) {
    updateData.notes = notes && String(notes).trim() ? String(notes).trim() : null;
  }

  let patchResult: {
    currentBooking: typeof bookings.$inferSelect;
    updated: typeof bookings.$inferSelect;
    closingSummary: Awaited<ReturnType<typeof getLeadClosingSummary>>;
  };

  try {
    patchResult = await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        SELECT id FROM bookings WHERE id = ${cleanId} AND is_deleted = false FOR UPDATE
      `);
      if (locked.rows.length === 0) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }

      const [latestBooking] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, cleanId), eq(bookings.isDeleted, false)))
        .limit(1);

      if (!latestBooking) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }
      if (isStaleTimestamp(latestBooking.updatedAt, expectedUpdatedAt)) {
        throw new TransactionHttpError(
          409,
          'Data booking baru saja diperbarui oleh pengguna lain. Data terbaru akan dimuat ulang.',
          'CONFLICT_STALE_DATA'
        );
      }
      if (latestBooking.status === 'CANCELLED') {
        throw new TransactionHttpError(
          400,
          'Booking yang sudah dibatalkan (CANCELLED) tidak dapat diubah.',
          'BOOKING_CANCELLED_IMMUTABLE'
        );
      }
      if (status === 'CONFIRMED' && latestBooking.status === 'COMPLETED' && !isPrivateBooking && !hasPermission(user, 'booking:void')) {
        throw new TransactionHttpError(
          403,
          'Hanya Supervisor atau Master Admin yang dapat membuka kembali booking yang sudah selesai.',
          'FORBIDDEN_REOPEN_BOOKING'
        );
      }
      if (bookedValue !== undefined && user.roleId === 'MARKETING' && latestBooking.status !== 'CONFIRMED') {
        throw new TransactionHttpError(
          403,
          `Forbidden: Marketing can only modify bookedValue on CONFIRMED bookings. Current booking status is ${latestBooking.status}.`,
          'FORBIDDEN_BOOKED_VALUE_STATUS'
        );
      }

      const [updated] = await tx
        .update(bookings)
        .set(updateData)
        .where(eq(bookings.id, cleanId))
        .returning();

      const closingSummary = await getLeadClosingSummary(latestBooking.leadId, tx);
      return { currentBooking: latestBooking, updated, closingSummary };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal memperbarui data booking.');
  }

  const { currentBooking: lockedSnapshot, updated, closingSummary } = patchResult;

  await logAuditEvent({
    userId: user.id,
    action: 'UPDATE_BOOKING',
    entity: 'bookings',
    entityId: bookingId,
    oldValue: {
      status: lockedSnapshot.status,
      bookedValue: lockedSnapshot.bookedValue,
      serviceDate: lockedSnapshot.serviceDate,
      invoiceStatus: lockedSnapshot.invoiceStatus,
      notes: lockedSnapshot.notes,
    },
    newValue: updateData,
    ipAddress: req.ip,
  });

  return res.json({
    data: updated,
    closingSummary,
    message:
      status === 'COMPLETED' && lockedSnapshot.status !== 'COMPLETED'
        ? 'Booking berhasil ditandai selesai.'
        : 'Data booking berhasil diperbarui.',
  });
});

/**
 * POST /api/bookings/:id/payments
 * Records a payment (DP / installment / full settlement) for a valid booking
 * and automatically syncs invoice_status (UNPAID / PARTIAL / PAID).
 */
bookingRouter.post('/api/bookings/:id/payments', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const bookingId = req.params.id;

  if (!isValidUuid(bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID format', code: 'INVALID_UUID' });
  }

  if (!hasPermission(user, 'booking:update')) {
    return res.status(403).json({
      error: 'Forbidden: Missing required permission booking:update',
      code: 'FORBIDDEN_BOOKING_PAYMENT',
    });
  }

  const bookingRes = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.isDeleted, false)))
    .limit(1);

  if (bookingRes.length === 0) {
    return res.status(404).json({ error: 'Booking not found', code: 'BOOKING_NOT_FOUND' });
  }

  const booking = bookingRes[0];
  const leadResPay = await db.select().from(leads).where(eq(leads.id, booking.leadId)).limit(1);
  const parentLeadPay = leadResPay[0];
  const isPrivateBookingPay = parentLeadPay?.originType === 'MARKETING_SELF_SOURCED';
  const leadOwnerIdPay = parentLeadPay ? (parentLeadPay.assignedTo || parentLeadPay.createdBy) : null;

  if (isPrivateBookingPay && leadOwnerIdPay !== user.id) {
    return res.status(403).json({
      error: 'Akses Dibatasi: Booking dari Prospek Mandiri Marketing bersifat pribadi.',
      code: 'FORBIDDEN_PRIVATE_BOOKING',
    });
  }

  if (!hasPermission(user, 'booking:view_all')) {
    if (
      !parentLeadPay ||
      (booking.closingOwnerId !== user.id &&
        parentLeadPay.assignedTo !== user.id &&
        booking.createdBy !== user.id &&
        !(isPrivateBookingPay && leadOwnerIdPay === user.id))
    ) {
      return res.status(403).json({
        error: 'Forbidden: You cannot record payment for this booking',
        code: 'FORBIDDEN_BOOKING_SCOPE',
      });
    }
  }

  if (booking.status === 'CANCELLED') {
    return res.status(400).json({
      error: 'Tidak dapat mencatat pembayaran untuk booking yang sudah dibatalkan.',
      code: 'CANNOT_PAY_CANCELLED_BOOKING',
    });
  }

  const { amount, paymentDate, paymentMethod, referenceNumber, notes } = req.body;

  const numAmount = parseFloat(amount);
  if (isNaN(numAmount) || numAmount <= 0) {
    return res.status(400).json({
      error: 'Nominal pembayaran harus lebih besar dari 0.',
      code: 'INVALID_PAYMENT_AMOUNT',
    });
  }

  const effectivePaymentDate = paymentDate ? String(paymentDate).trim() : new Date().toISOString().split('T')[0];
  if (!isValidDateInput(effectivePaymentDate)) {
    return res.status(400).json({
      error: 'Format tanggal pembayaran tidak valid (YYYY-MM-DD).',
      code: 'INVALID_DATE',
    });
  }

  const VALID_PAYMENT_METHODS = ['BANK_TRANSFER', 'GIRO', 'CASH', 'OTHER'];
  const cleanMethod = String(paymentMethod || 'BANK_TRANSFER').trim().toUpperCase();
  if (!VALID_PAYMENT_METHODS.includes(cleanMethod)) {
    return res.status(400).json({
      error: 'Metode pembayaran tidak valid (BANK_TRANSFER, GIRO, CASH, OTHER).',
      code: 'INVALID_PAYMENT_METHOD',
    });
  }

  const cleanRef = referenceNumber && String(referenceNumber).trim() ? String(referenceNumber).trim() : null;
  const cleanNotes = notes && String(notes).trim() ? String(notes).trim() : null;

  let paymentResult: {
    lockedBooking: typeof bookings.$inferSelect;
    createdPayment: typeof payments.$inferSelect;
    totalPaymentsCollected: number;
    bookedVal: number;
    nextInvoiceStatus: string;
  };

  try {
    paymentResult = await db.transaction(async (tx) => {
      // Lock booking row to serialize concurrent payments & prevent overpayment
      const lockedRes = await tx.execute(sql`
        SELECT id FROM bookings WHERE id = ${bookingId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRes.rows.length === 0) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }

      const [lockedBooking] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.isDeleted, false)))
        .limit(1);

      if (!lockedBooking) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }
      if (lockedBooking.status === 'CANCELLED') {
        throw new TransactionHttpError(
          400,
          'Tidak dapat mencatat pembayaran untuk booking yang sudah dibatalkan.',
          'CANNOT_PAY_CANCELLED_BOOKING'
        );
      }

      const bookedVal = Number(lockedBooking.bookedValue || 0);
      if (bookedVal <= 0) {
        throw new TransactionHttpError(
          400,
          'Booking dengan nilai Rp 0 tidak memerlukan pencatatan pembayaran.',
          'ZERO_BOOKED_VALUE'
        );
      }

      // Guard against rapid identical double-submit
      const dupPayRes = await tx.execute(sql`
        SELECT id FROM payments
        WHERE booking_id = ${bookingId}
          AND created_by = ${user.id}
          AND amount = ${String(numAmount)}::numeric
          AND payment_date = ${effectivePaymentDate}::date
          AND payment_method = ${cleanMethod}
          AND COALESCE(reference_number, '') = ${cleanRef || ''}
          AND created_at >= NOW() - INTERVAL '5 seconds'
        LIMIT 1
      `);
      if (dupPayRes.rows.length > 0) {
        throw new TransactionHttpError(
          409,
          'Pembayaran dengan nominal dan rincian yang sama baru saja dicatat.',
          'DUPLICATE_PAYMENT_SUBMISSION'
        );
      }

      const existingTotalRes = await tx.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::numeric AS total_collected
        FROM payments
        WHERE booking_id = ${bookingId}
      `);
      const existingCollected = Number(existingTotalRes.rows[0]?.total_collected || 0);
      const remainingBeforePay = Math.max(0, bookedVal - existingCollected);

      if (existingCollected + numAmount > bookedVal + 0.01) {
        const formattedRem = new Intl.NumberFormat('id-ID').format(remainingBeforePay);
        throw new TransactionHttpError(
          400,
          remainingBeforePay <= 0
            ? 'Booking ini sudah lunas (sisa tagihan Rp 0).'
            : `Nominal pembayaran melebihi sisa tagihan (sisa: Rp ${formattedRem}).`,
          'PAYMENT_EXCEEDS_REMAINING_BALANCE'
        );
      }

      const [createdPayment] = await tx
        .insert(payments)
        .values({
          bookingId: lockedBooking.id,
          amount: String(numAmount),
          paymentDate: effectivePaymentDate,
          paymentMethod: cleanMethod,
          referenceNumber: cleanRef,
          notes: cleanNotes,
          createdBy: user.id,
        })
        .returning();

      const totalPaymentsCollected = existingCollected + numAmount;
      const nextInvoiceStatus =
        totalPaymentsCollected <= 0
          ? 'UNPAID'
          : totalPaymentsCollected >= bookedVal
          ? 'PAID'
          : 'PARTIAL';

      await tx
        .update(bookings)
        .set({
          invoiceStatus: nextInvoiceStatus,
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, lockedBooking.id));

      return {
        lockedBooking,
        createdPayment,
        totalPaymentsCollected,
        bookedVal,
        nextInvoiceStatus,
      };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal mencatat pembayaran.');
  }

  const { lockedBooking, createdPayment, totalPaymentsCollected, bookedVal, nextInvoiceStatus } = paymentResult;

  await logAuditEvent({
    userId: user.id,
    action: 'CREATE_PAYMENT',
    entity: 'payments',
    entityId: createdPayment.id,
    newValue: {
      bookingId: lockedBooking.id,
      bookingNumber: lockedBooking.bookingNumber,
      amount: numAmount,
      paymentDate: effectivePaymentDate,
      paymentMethod: cleanMethod,
      referenceNumber: cleanRef,
      totalPaymentsCollected,
      invoiceStatus: nextInvoiceStatus,
    },
    ipAddress: req.ip,
  });

  if (!isPrivateBookingPay) {
    const formattedPay = new Intl.NumberFormat('id-ID').format(numAmount);
    await createNotificationsForUsers({
      userIds: [lockedBooking.createdBy, parentLeadPay?.assignedTo],
      excludeUserId: user.id,
      type: 'BOOKING_PAYMENT',
      title: 'Pembayaran Booking Dicatat',
      message: `${user.name} mencatat pembayaran Rp ${formattedPay} untuk ${lockedBooking.bookingNumber} (${formatInvoiceStatus(nextInvoiceStatus)}).`,
      entityType: 'bookings',
      entityId: lockedBooking.id,
    });
  }

  return res.status(201).json({
    data: {
      ...createdPayment,
      creatorName: user.name,
    },
    totalPaymentsCollected,
    invoiceStatus: nextInvoiceStatus,
    remainingBalance: Math.max(0, bookedVal - totalPaymentsCollected),
    message: 'Pembayaran berhasil dicatat.',
  });
});

/**
 * POST /api/bookings/:id/attribution/request
 * Allows Marketing (on their own booking) or Admin/Supervisor to submit a special multi-marketing
 * co-attribution request requiring Supervisor or Master Admin approval.
 * Marketing CANNOT change closingOwnerId unilaterally via this endpoint.
 */
bookingRouter.post('/api/bookings/:id/attribution/request', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const bookingId = req.params.id;
  const { coContributorId, reason } = req.body;

  if (!isValidUuid(bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID format', code: 'INVALID_UUID' });
  }
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({
      error: 'Alasan pengajuan atribusi khusus wajib diisi.',
      code: 'REASON_REQUIRED',
    });
  }
  if (!coContributorId || !isValidUuid(String(coContributorId))) {
    return res.status(400).json({
      error: 'Kontributor pendukung (Marketing) yang valid wajib dipilih.',
      code: 'INVALID_CO_CONTRIBUTOR',
    });
  }

  const bookingRes = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.isDeleted, false)))
    .limit(1);

  if (bookingRes.length === 0) {
    return res.status(404).json({ error: 'Booking not found', code: 'BOOKING_NOT_FOUND' });
  }

  const currentBooking = bookingRes[0];
  if (currentBooking.status === 'CANCELLED') {
    return res.status(400).json({
      error: 'Booking yang dibatalkan tidak dapat diajukan atribusi.',
      code: 'BOOKING_CANCELLED_IMMUTABLE',
    });
  }

  const leadAttrRes = await db.select().from(leads).where(eq(leads.id, currentBooking.leadId)).limit(1);
  if (leadAttrRes[0]?.originType === 'MARKETING_SELF_SOURCED') {
    return res.status(403).json({
      error: 'Atribusi khusus multi-marketing tidak tersedia untuk booking dari Prospek Mandiri Pribadi.',
      code: 'FORBIDDEN_PRIVATE_BOOKING',
    });
  }

  const canViewAll = hasPermission(user, 'booking:view_all');
  if (!canViewAll) {
    const leadOwner = leadAttrRes[0]?.assignedTo;
    if (
      currentBooking.closingOwnerId !== user.id &&
      leadOwner !== user.id &&
      currentBooking.createdBy !== user.id
    ) {
      return res.status(403).json({
        error: 'Forbidden: Anda tidak memiliki akses untuk mengajukan atribusi pada booking ini.',
        code: 'FORBIDDEN_BOOKING_SCOPE',
      });
    }
  }

  if (String(coContributorId) === currentBooking.closingOwnerId) {
    return res.status(400).json({
      error: 'Kontributor pendukung tidak boleh sama dengan Closing Owner utama.',
      code: 'SAME_CLOSING_AND_CONTRIBUTOR',
    });
  }

  const contribRes = await db.select().from(users).where(eq(users.id, String(coContributorId))).limit(1);
  if (contribRes.length === 0 || !contribRes[0].isActive || contribRes[0].roleId !== 'MARKETING') {
    return res.status(400).json({
      error: 'Kontributor pendukung harus berupa personel Marketing yang aktif.',
      code: 'INVALID_CO_CONTRIBUTOR',
    });
  }

  const cleanReason = String(reason).trim();

  let updated: typeof bookings.$inferSelect;
  try {
    updated = await db.transaction(async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT id FROM bookings WHERE id = ${bookingId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRes.rows.length === 0) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }
      const [latest] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.isDeleted, false)))
        .limit(1);
      if (!latest) {
        throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
      }
      if (latest.status === 'CANCELLED') {
        throw new TransactionHttpError(
          400,
          'Booking yang dibatalkan tidak dapat diajukan atribusi.',
          'BOOKING_CANCELLED_IMMUTABLE'
        );
      }

      const [saved] = await tx
        .update(bookings)
        .set({
          coContributorId: contribRes[0].id,
          closingAttributionStatus: 'SPECIAL_PENDING',
          attributionNotes: cleanReason,
          attributionRequestedBy: user.id,
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, bookingId))
        .returning();

      await syncLeadClosingAttribution(latest.leadId, tx);
      return saved;
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal mengajukan atribusi khusus.');
  }

  await logAuditEvent({
    userId: user.id,
    action: 'REQUEST_SPECIAL_ATTRIBUTION',
    entity: 'bookings',
    entityId: bookingId,
    oldValue: {
      closingOwnerId: currentBooking.closingOwnerId,
      coContributorId: currentBooking.coContributorId,
      closingAttributionStatus: currentBooking.closingAttributionStatus,
      attributionNotes: currentBooking.attributionNotes,
    },
    newValue: {
      closingOwnerId: currentBooking.closingOwnerId,
      coContributorId: contribRes[0].id,
      closingAttributionStatus: 'SPECIAL_PENDING',
      reason: cleanReason,
    },
    ipAddress: req.ip,
  });

  await notifyUsersByRoles({
    roleIds: ['SUPERVISOR', 'MASTER_ADMIN'],
    excludeUserId: user.id,
    type: 'ATTRIBUTION_REQUEST',
    title: 'Pengajuan Atribusi Khusus Menunggu Persetujuan',
    message: `${user.name} mengajukan atribusi pendukung (${contribRes[0].name}) untuk booking ${currentBooking.bookingNumber}.`,
    entityType: 'bookings',
    entityId: bookingId,
  });

  return res.json({
    data: updated,
    message: 'Pengajuan atribusi khusus berhasil dikirim untuk ditinjau Supervisor / Master Admin.',
  });
});

/**
 * PATCH /api/bookings/:id/attribution
 * Strictly restricted to SUPERVISOR & MASTER_ADMIN (`booking:attribute_override`).
 * Marketing receives HTTP 403 Forbidden.
 * Actions: CORRECT_OWNER | APPROVE_SPECIAL | REJECT_SPECIAL (reason mandatory).
 */
bookingRouter.patch(
  '/api/bookings/:id/attribution',
  requireAuth,
  requirePermission('booking:attribute_override'),
  async (req: Request, res: Response) => {
    const user = req.user!;
    const bookingId = req.params.id;
    const { action = 'CORRECT_OWNER', closingOwnerId, coContributorId, reason } = req.body;

    if (!isValidUuid(bookingId)) {
      return res.status(400).json({ error: 'Invalid booking ID format', code: 'INVALID_UUID' });
    }

    const cleanReason = reason ? String(reason).trim() : '';
    if (!cleanReason) {
      return res.status(400).json({
        error: 'Alasan perubahan/persetujuan atribusi wajib diisi untuk audit trail.',
        code: 'REASON_REQUIRED',
      });
    }

    const VALID_ACTIONS = ['CORRECT_OWNER', 'APPROVE_SPECIAL', 'REJECT_SPECIAL'];
    const cleanAction = String(action).trim().toUpperCase();
    if (!VALID_ACTIONS.includes(cleanAction)) {
      return res.status(400).json({ error: 'Tindakan atribusi tidak valid.', code: 'INVALID_ATTRIBUTION_ACTION' });
    }

    const bookingRes = await db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.isDeleted, false)))
      .limit(1);

    if (bookingRes.length === 0) {
      return res.status(404).json({ error: 'Booking not found', code: 'BOOKING_NOT_FOUND' });
    }

    const currentBooking = bookingRes[0];
    const leadOverrideRes = await db.select({ originType: leads.originType }).from(leads).where(eq(leads.id, currentBooking.leadId)).limit(1);
    if (leadOverrideRes[0]?.originType === 'MARKETING_SELF_SOURCED') {
      return res.status(403).json({
        error: 'Akses Dibatasi: Booking dari Prospek Mandiri Marketing bersifat pribadi.',
        code: 'FORBIDDEN_PRIVATE_BOOKING',
      });
    }
    if (currentBooking.status === 'CANCELLED') {
      return res.status(400).json({
        error: 'Booking yang dibatalkan tidak dapat diubah atribusinya.',
        code: 'BOOKING_CANCELLED_IMMUTABLE',
      });
    }

    let nextClosingOwnerId = currentBooking.closingOwnerId;
    if (closingOwnerId !== undefined && closingOwnerId !== null && String(closingOwnerId).trim() !== '') {
      if (!isValidUuid(String(closingOwnerId))) {
        return res.status(400).json({ error: 'Format closingOwnerId tidak valid.', code: 'INVALID_UUID' });
      }
      const ownerRes = await db.select().from(users).where(eq(users.id, String(closingOwnerId))).limit(1);
      if (ownerRes.length === 0 || !ownerRes[0].isActive || ownerRes[0].roleId !== 'MARKETING') {
        return res.status(400).json({
          error: 'Closing Owner utama harus berupa personel Marketing yang aktif.',
          code: 'INVALID_CLOSING_OWNER',
        });
      }
      nextClosingOwnerId = ownerRes[0].id;
    }

    if (!nextClosingOwnerId) {
      return res.status(400).json({
        error: 'Closing Owner utama harus ditetapkan.',
        code: 'CLOSING_OWNER_REQUIRED',
      });
    }

    let nextCoContributorId: string | null = currentBooking.coContributorId;
    if (coContributorId === null || coContributorId === '') {
      nextCoContributorId = null;
    } else if (coContributorId !== undefined) {
      if (!isValidUuid(String(coContributorId))) {
        return res.status(400).json({ error: 'Format coContributorId tidak valid.', code: 'INVALID_UUID' });
      }
      if (String(coContributorId) === nextClosingOwnerId) {
        return res.status(400).json({
          error: 'Kontributor pendukung tidak boleh sama dengan Closing Owner utama.',
          code: 'SAME_CLOSING_AND_CONTRIBUTOR',
        });
      }
      const contribRes = await db.select().from(users).where(eq(users.id, String(coContributorId))).limit(1);
      if (contribRes.length === 0 || !contribRes[0].isActive || contribRes[0].roleId !== 'MARKETING') {
        return res.status(400).json({
          error: 'Kontributor pendukung harus berupa personel Marketing yang aktif.',
          code: 'INVALID_CO_CONTRIBUTOR',
        });
      }
      nextCoContributorId = contribRes[0].id;
    }

    let nextStatus = currentBooking.closingAttributionStatus;
    let auditAction: AuditAction = 'CORRECT_CLOSING_ATTRIBUTION';
    if (cleanAction === 'CORRECT_OWNER') {
      nextStatus = nextCoContributorId ? 'SPECIAL_APPROVED' : 'CORRECTED';
      auditAction = 'CORRECT_CLOSING_ATTRIBUTION';
    } else if (cleanAction === 'APPROVE_SPECIAL') {
      if (!nextCoContributorId) {
        return res.status(400).json({
          error: 'Kontributor pendukung harus dipilih untuk menyetujui atribusi khusus.',
          code: 'CO_CONTRIBUTOR_REQUIRED',
        });
      }
      nextStatus = 'SPECIAL_APPROVED';
      auditAction = 'APPROVE_SPECIAL_ATTRIBUTION';
    } else if (cleanAction === 'REJECT_SPECIAL') {
      nextCoContributorId = null;
      nextStatus = 'SPECIAL_REJECTED';
      auditAction = 'REJECT_SPECIAL_ATTRIBUTION';
    }

    let updated: typeof bookings.$inferSelect;
    try {
      updated = await db.transaction(async (tx) => {
        const lockedRes = await tx.execute(sql`
          SELECT id FROM bookings WHERE id = ${bookingId} AND is_deleted = false FOR UPDATE
        `);
        if (lockedRes.rows.length === 0) {
          throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
        }
        const [latest] = await tx
          .select()
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.isDeleted, false)))
          .limit(1);
        if (!latest) {
          throw new TransactionHttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
        }
        if (latest.status === 'CANCELLED') {
          throw new TransactionHttpError(
            400,
            'Booking yang dibatalkan tidak dapat diubah atribusinya.',
            'BOOKING_CANCELLED_IMMUTABLE'
          );
        }

        const [saved] = await tx
          .update(bookings)
          .set({
            closingOwnerId: nextClosingOwnerId,
            coContributorId: nextCoContributorId,
            closingAttributionStatus: nextStatus,
            attributionNotes: cleanReason,
            attributionApprovedBy: user.id,
            attributionApprovedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, bookingId))
          .returning();

        await syncLeadClosingAttribution(latest.leadId, tx);
        return saved;
      });
    } catch (err) {
      return handleRouteError(res, err, 'Gagal memperbarui atribusi closing booking.');
    }

    await logAuditEvent({
      userId: user.id,
      action: auditAction,
      entity: 'bookings',
      entityId: bookingId,
      oldValue: {
        closingOwnerId: currentBooking.closingOwnerId,
        coContributorId: currentBooking.coContributorId,
        closingAttributionStatus: currentBooking.closingAttributionStatus,
        attributionNotes: currentBooking.attributionNotes,
      },
      newValue: {
        previousClosingOwnerId: currentBooking.closingOwnerId,
        newClosingOwnerId: nextClosingOwnerId,
        closingOwnerId: nextClosingOwnerId,
        coContributorId: nextCoContributorId,
        closingAttributionStatus: nextStatus,
        reason: cleanReason,
      },
      ipAddress: req.ip,
    });

    await createNotificationsForUsers({
      userIds: [
        currentBooking.closingOwnerId,
        nextClosingOwnerId,
        nextCoContributorId,
        currentBooking.attributionRequestedBy,
      ],
      excludeUserId: user.id,
      type: 'ATTRIBUTION_UPDATED',
      title:
        cleanAction === 'APPROVE_SPECIAL'
          ? 'Atribusi Khusus Disetujui'
          : cleanAction === 'REJECT_SPECIAL'
          ? 'Atribusi Khusus Ditolak'
          : 'Atribusi Closing Diperbarui',
      message: `${user.name} memperbarui atribusi closing untuk booking ${currentBooking.bookingNumber}: ${cleanReason}`,
      entityType: 'bookings',
      entityId: bookingId,
    });

    return res.json({
      data: updated,
      message: 'Atribusi closing booking berhasil diperbarui dan dicatat dalam audit trail.',
    });
  }
);

