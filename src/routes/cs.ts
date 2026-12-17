// src/routes/cs.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { csTickets, customers, services, users } from '../db/schema.ts';
import { eq, and, sql, type SQL } from 'drizzle-orm';
import { requireAuth, requirePermission, hasPermission } from '../middleware/auth.ts';
import { logAuditEvent } from '../services/audit.ts';
import { isValidUuid, isValidDateInput, TransactionHttpError, handleRouteError, isStaleTimestamp } from '../lib/validation.ts';
import { DbExecutor } from '../services/booking.ts';
import { createNotification, notifyUsersByRoles } from '../services/notifications.ts';
import { formatCSStatus, formatPriority } from '../lib/labels.ts';

export const csRouter = Router();

/**
 * Atomically generates next CS ticket number in format CS-YYYY-XXXXXX
 */
async function generateCSTicketNumber(year?: number, executor: DbExecutor = db): Promise<string> {
  const jakartaYear = Number(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date())
  );
  const currentYear =
    Number.isInteger(year) && year! >= 2000 && year! <= 9999
      ? year!
      : Number.isInteger(jakartaYear)
      ? jakartaYear
      : new Date().getFullYear();
  const seqRes = await executor.execute(sql`
    INSERT INTO cs_ticket_sequences (year, last_number)
    VALUES (${currentYear}, 1)
    ON CONFLICT (year) DO UPDATE SET last_number = cs_ticket_sequences.last_number + 1
    RETURNING last_number
  `);
  const seqNum = Number(seqRes.rows[0]?.last_number || 1);
  return `CS-${currentYear}-${String(seqNum).padStart(6, '0')}`;
}

/**
 * GET /api/cs/tickets
 * List customer service tickets with customer, service, and assignee details.
 */
csRouter.get('/api/cs/tickets', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  if (!hasPermission(user, 'cs:manage') && !hasPermission(user, 'cs:view')) {
    return res.status(403).json({
      error: 'Forbidden: No permission to view customer service tickets',
      code: 'FORBIDDEN_CS_VIEW',
    });
  }

  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(Math.max(1, parseInt(req.query.limit as string) || 20), 100);
  const offset = (page - 1) * limit;
  const status = req.query.status as string | undefined;
  const category = req.query.category as string | undefined;
  const priority = req.query.priority as string | undefined;
  const service = (req.query.service || req.query.serviceId) as string | undefined;
  const assignedTo = (req.query.assignedTo || req.query.assigned_to) as string | undefined;
  const customerId = (req.query.customerId || req.query.customer_id) as string | undefined;
  const search = req.query.search as string | undefined;
  const startDate = (req.query.startDate || req.query.date) as string | undefined;
  const endDate = req.query.endDate as string | undefined;

  const conditions: SQL[] = [sql`t.is_deleted = false`];

  if (status && status !== 'ALL') {
    conditions.push(sql`t.status = ${status}`);
  }
  if (category && category !== 'ALL') {
    conditions.push(sql`t.category = ${category}`);
  }
  if (priority && priority !== 'ALL') {
    conditions.push(sql`t.priority = ${priority}`);
  }
  if (service && service !== 'ALL') {
    if (isValidUuid(service)) {
      conditions.push(sql`t.service_id = ${service}`);
    } else {
      conditions.push(sql`s.code = ${service}`);
    }
  }
  if (assignedTo && assignedTo !== 'ALL') {
    if (assignedTo === 'UNASSIGNED') {
      conditions.push(sql`t.assigned_to IS NULL`);
    } else {
      if (!isValidUuid(assignedTo)) {
        return res.status(400).json({ error: 'Invalid assignedTo format', code: 'INVALID_UUID' });
      }
      conditions.push(sql`t.assigned_to = ${assignedTo}`);
    }
  }
  if (customerId) {
    if (!isValidUuid(customerId)) {
      return res.status(400).json({ error: 'Invalid customerId format', code: 'INVALID_UUID' });
    }
    conditions.push(sql`t.customer_id = ${customerId}`);
  }
  if (startDate) {
    if (!isValidDateInput(startDate)) {
      return res.status(400).json({ error: 'Invalid startDate format', code: 'INVALID_DATE' });
    }
    conditions.push(sql`(t.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${startDate.trim()}::date`);
  }
  if (endDate) {
    if (!isValidDateInput(endDate)) {
      return res.status(400).json({ error: 'Invalid endDate format', code: 'INVALID_DATE' });
    }
    conditions.push(sql`(t.created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${endDate.trim()}::date`);
  }
  if (search) {
    const pattern = `%${search.trim()}%`;
    conditions.push(sql`(
      t.ticket_number ILIKE ${pattern}
      OR t.subject ILIKE ${pattern}
      OR t.description ILIKE ${pattern}
      OR c.contact_name ILIKE ${pattern}
      OR c.company_name ILIKE ${pattern}
      OR c.whatsapp LIKE ${pattern}
    )`);
  }

  const whereClause = sql.join(conditions, sql` AND `);

  const countSql = sql`
    SELECT COUNT(*)::int AS total
    FROM cs_tickets t
    JOIN customers c ON t.customer_id = c.id
    JOIN services s ON t.service_id = s.id
    WHERE ${whereClause}
  `;
  const countRes = await db.execute(countSql);
  const totalCount = Number(countRes.rows[0]?.total || 0);

  const dataSql = sql`
    SELECT 
      t.id,
      t.ticket_number AS "ticketNumber",
      t.customer_id AS "customerId",
      t.service_id AS "serviceId",
      t.category,
      t.subject,
      t.description,
      t.status,
      t.priority,
      t.assigned_to AS "assignedTo",
      t.resolution,
      t.resolved_at AS "resolvedAt",
      t.created_by AS "createdBy",
      t.created_at AS "createdAt",
      t.updated_at AS "updatedAt",
      c.contact_name AS "customerName",
      c.company_name AS "customerCompany",
      c.whatsapp AS "customerWhatsapp",
      c.phone AS "customerPhone",
      s.name AS "serviceName",
      s.code AS "serviceCode",
      u_assignee.name AS "assignedToName",
      u_creator.name AS "createdByName"
    FROM cs_tickets t
    JOIN customers c ON t.customer_id = c.id
    JOIN services s ON t.service_id = s.id
    LEFT JOIN users u_assignee ON t.assigned_to = u_assignee.id
    LEFT JOIN users u_creator ON t.created_by = u_creator.id
    WHERE ${whereClause}
    ORDER BY t.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  const dataRes = await db.execute(dataSql);

  return res.json({
    data: dataRes.rows,
    page,
    limit,
    count: dataRes.rows.length,
    totalCount,
    totalPages: Math.ceil(totalCount / limit) || 1,
  });
});

/**
 * GET /api/cs/tickets/:id
 * Single CS ticket detail with customer, creator, assignee, and audit history
 */
csRouter.get('/api/cs/tickets/:id', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const ticketId = req.params.id;

  if (!isValidUuid(ticketId)) {
    return res.status(400).json({ error: 'Invalid ticket ID format', code: 'INVALID_UUID' });
  }

  if (!hasPermission(user, 'cs:manage') && !hasPermission(user, 'cs:view')) {
    return res.status(403).json({
      error: 'Forbidden: No permission to view customer service tickets',
      code: 'FORBIDDEN_CS_VIEW',
    });
  }

  const ticketRes = await db.execute(sql`
    SELECT 
      t.id,
      t.ticket_number AS "ticketNumber",
      t.customer_id AS "customerId",
      t.service_id AS "serviceId",
      t.category,
      t.subject,
      t.description,
      t.status,
      t.priority,
      t.assigned_to AS "assignedTo",
      t.resolution,
      t.resolved_at AS "resolvedAt",
      t.created_by AS "createdBy",
      t.created_at AS "createdAt",
      t.updated_at AS "updatedAt",
      c.contact_name AS "customerName",
      c.company_name AS "customerCompany",
      c.whatsapp AS "customerWhatsapp",
      c.phone AS "customerPhone",
      c.email AS "customerEmail",
      c.address AS "customerAddress",
      c.city AS "customerCity",
      c.customer_type AS "customerType",
      s.name AS "serviceName",
      s.code AS "serviceCode",
      u_creator.name AS "createdByName",
      u_assignee.name AS "assignedToName"
    FROM cs_tickets t
    JOIN customers c ON t.customer_id = c.id
    JOIN services s ON t.service_id = s.id
    LEFT JOIN users u_creator ON t.created_by = u_creator.id
    LEFT JOIN users u_assignee ON t.assigned_to = u_assignee.id
    WHERE t.id = ${ticketId} AND t.is_deleted = false
    LIMIT 1
  `);

  if (ticketRes.rows.length === 0) {
    return res.status(404).json({ error: 'Ticket not found', code: 'TICKET_NOT_FOUND' });
  }

  // Fetch ticket audit timeline
  const auditRes = await db.execute(sql`
    SELECT 
      a.id,
      a.action,
      a.timestamp AS "createdAt",
      a.new_value AS "newValue",
      u.name AS "userName"
    FROM audit_logs a
    LEFT JOIN users u ON a.user_id = u.id
    WHERE a.entity = 'cs_tickets' AND a.entity_id = ${ticketId}
    ORDER BY a.timestamp DESC
    LIMIT 20
  `);

  const timeline = auditRes.rows.map((row: any) => ({
    id: row.id,
    action: row.action,
    createdAt: row.createdAt,
    userName: row.userName || 'System',
    details: row.newValue ? JSON.stringify(row.newValue) : undefined,
  }));

  return res.json({
    data: {
      ...ticketRes.rows[0],
      timeline,
    },
  });
});

/**
 * PATCH /api/cs/tickets/:id
 * Update status, priority, assignee, or resolution
 */
csRouter.patch('/api/cs/tickets/:id', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const ticketId = req.params.id;
  const { status, priority, resolution, assignedTo, expectedUpdatedAt } = req.body;

  if (!isValidUuid(ticketId)) {
    return res.status(400).json({ error: 'Invalid ticket ID format', code: 'INVALID_UUID' });
  }

  if (assignedTo && !isValidUuid(assignedTo)) {
    return res.status(400).json({ error: 'Invalid assignedTo format', code: 'INVALID_UUID' });
  }

  if (!hasPermission(user, 'cs:manage')) {
    return res.status(403).json({
      error: 'Forbidden: No permission to update customer service tickets',
      code: 'FORBIDDEN_CS_UPDATE',
    });
  }

  const allowedStatuses = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
  if (status && !allowedStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid ticket status', code: 'INVALID_STATUS' });
  }

  const allowedPriorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
  if (priority && !allowedPriorities.includes(priority)) {
    return res.status(400).json({ error: 'Invalid priority level', code: 'INVALID_PRIORITY' });
  }

  if (assignedTo !== undefined && assignedTo !== null && assignedTo !== '') {
    const assigneeRes = await db.select().from(users).where(eq(users.id, assignedTo)).limit(1);
    if (assigneeRes.length === 0) {
      return res.status(400).json({ error: 'Assigned CS user not found', code: 'ASSIGNEE_NOT_FOUND' });
    }
    if (!assigneeRes[0].isActive) {
      return res.status(400).json({ error: 'Cannot assign ticket to an inactive user', code: 'ASSIGNEE_INACTIVE' });
    }
    if (assigneeRes[0].roleId !== 'CUSTOMER_SERVICE') {
      return res.status(400).json({ error: 'CS tickets can only be assigned to CUSTOMER_SERVICE users', code: 'INVALID_ASSIGNEE_ROLE' });
    }
  }

  let patchResult: {
    currentTicket: typeof csTickets.$inferSelect;
    updated: typeof csTickets.$inferSelect;
  };

  try {
    patchResult = await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        SELECT id FROM cs_tickets WHERE id = ${ticketId} AND is_deleted = false FOR UPDATE
      `);
      if (locked.rows.length === 0) {
        throw new TransactionHttpError(404, 'Ticket not found', 'NOT_FOUND');
      }

      const [currentTicket] = await tx
        .select()
        .from(csTickets)
        .where(and(eq(csTickets.id, ticketId), eq(csTickets.isDeleted, false)))
        .limit(1);

      if (!currentTicket) {
        throw new TransactionHttpError(404, 'Ticket not found', 'NOT_FOUND');
      }
      if (isStaleTimestamp(currentTicket.updatedAt, expectedUpdatedAt)) {
        throw new TransactionHttpError(
          409,
          'Data tiket CS baru saja diperbarui oleh pengguna lain. Data terbaru akan dimuat ulang.',
          'CONFLICT_STALE_DATA'
        );
      }

      if (status === 'RESOLVED') {
        const finalResolution = resolution !== undefined ? String(resolution).trim() : (currentTicket.resolution || '').trim();
        if (!finalResolution) {
          throw new TransactionHttpError(
            400,
            'Resolution is required when marking ticket as RESOLVED',
            'RESOLUTION_REQUIRED'
          );
        }
      }

      const updates: any = {
        updatedAt: new Date(),
      };

      if (status) {
        updates.status = status;
        if (status === 'RESOLVED' || status === 'CLOSED') {
          updates.resolvedAt = new Date();
        }
      }

      if (priority) {
        updates.priority = priority;
      }

      if (assignedTo !== undefined) {
        updates.assignedTo = assignedTo || null;
        if (!status && currentTicket.status === 'NEW' && assignedTo) {
          updates.status = 'ASSIGNED';
        }
      }

      if (resolution !== undefined) {
        updates.resolution = resolution ? String(resolution).trim() : null;
        if ((status === 'RESOLVED' || currentTicket.status === 'RESOLVED') && !updates.resolvedAt) {
          updates.resolvedAt = new Date();
        }
      }

      const [updated] = await tx
        .update(csTickets)
        .set(updates)
        .where(eq(csTickets.id, ticketId))
        .returning();

      return { currentTicket, updated };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal memperbarui tiket CS.');
  }

  const { currentTicket, updated } = patchResult;

  // Audit logging
  await logAuditEvent({
    userId: user.id,
    action: 'UPDATE_CS_TICKET',
    entity: 'cs_tickets',
    entityId: ticketId,
    oldValue: {
      status: currentTicket.status,
      priority: currentTicket.priority,
      assignedTo: currentTicket.assignedTo,
      resolution: currentTicket.resolution,
    },
    newValue: {
      status: updated.status,
      priority: updated.priority,
      assignedTo: updated.assignedTo,
      resolution: updated.resolution,
    },
    ipAddress: req.ip,
  });

  if (assignedTo && assignedTo !== currentTicket.assignedTo && assignedTo !== user.id) {
    await createNotification({
      userId: assignedTo,
      type: 'CS_TICKET_ASSIGNED',
      title: 'Tiket CS Ditugaskan',
      message: `${user.name} menugaskan tiket ${currentTicket.ticketNumber} (${currentTicket.subject}) kepada Anda.`,
      entityType: 'cs_tickets',
      entityId: ticketId,
    });
  } else if (status && status !== currentTicket.status && updated.assignedTo && updated.assignedTo !== user.id) {
    await createNotification({
      userId: updated.assignedTo,
      type: 'CS_TICKET_UPDATED',
      title: 'Status Tiket CS Diperbarui',
      message: `Tiket ${currentTicket.ticketNumber} diubah ke status ${formatCSStatus(updated.status)} oleh ${user.name}.`,
      entityType: 'cs_tickets',
      entityId: ticketId,
    });
  }
  if ((status && status !== currentTicket.status && status === 'RESOLVED') || (priority === 'URGENT' && currentTicket.priority !== 'URGENT')) {
    await notifyUsersByRoles({
      roleIds: ['SUPERVISOR'],
      excludeUserId: user.id,
      type: 'CS_TICKET_UPDATED',
      title: status === 'RESOLVED' ? 'Tiket CS Diselesaikan' : 'Tiket CS Prioritas Mendesak',
      message: `Tiket ${currentTicket.ticketNumber} (${currentTicket.subject}) berstatus ${formatCSStatus(updated.status)} • prioritas ${formatPriority(updated.priority)}.`,
      entityType: 'cs_tickets',
      entityId: ticketId,
    });
  }

  return res.json({ data: updated });
});

/**
 * POST /api/cs/tickets
 * Requires permission `cs:ticket_create` (Customer Service, Master Admin).
 * Restricts service to: AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN.
 */
csRouter.post('/api/cs/tickets', requireAuth, requirePermission('cs:ticket_create'), async (req: Request, res: Response) => {
  const user = req.user!;
  const { customerId, serviceId, category, subject, description, priority, assignedTo } = req.body;

  if (!customerId) {
    return res.status(400).json({ error: 'Customer ID is required', code: 'CUSTOMER_REQUIRED' });
  }
  if (!isValidUuid(customerId)) {
    return res.status(400).json({ error: 'Invalid customerId format', code: 'INVALID_UUID' });
  }

  if (!serviceId) {
    return res.status(400).json({ error: 'Service ID is required', code: 'SERVICE_REQUIRED' });
  }
  if (!isValidUuid(serviceId)) {
    return res.status(400).json({ error: 'Invalid serviceId format', code: 'INVALID_UUID' });
  }

  if (assignedTo && !isValidUuid(assignedTo)) {
    return res.status(400).json({ error: 'Invalid assignedTo format', code: 'INVALID_UUID' });
  }

  const cust = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.isDeleted, false)))
    .limit(1);

  if (cust.length === 0) {
    return res.status(400).json({ error: 'Customer not found or inactive', code: 'INVALID_CUSTOMER' });
  }

  const srv = await db
    .select()
    .from(services)
    .where(and(eq(services.id, serviceId), eq(services.isActive, true)))
    .limit(1);

  if (srv.length === 0) {
    return res.status(400).json({ error: 'Invalid or inactive service', code: 'INVALID_SERVICE' });
  }

  const allowedCodes = ['AKAP', 'HIBA_BANDARA', 'KOMPLAIN', 'KEHILANGAN'];
  if (!allowedCodes.includes(srv[0].code)) {
    return res.status(403).json({
      error: `Forbidden: Customer Service tickets only allowed for: ${allowedCodes.join(', ')}`,
      code: 'FORBIDDEN_CS_SERVICE',
    });
  }

  let validAssignedTo: string | null = null;
  if (assignedTo) {
    const assigneeRes = await db.select().from(users).where(eq(users.id, assignedTo)).limit(1);
    if (assigneeRes.length === 0) {
      return res.status(400).json({ error: 'Assigned CS user not found', code: 'ASSIGNEE_NOT_FOUND' });
    }
    if (!assigneeRes[0].isActive) {
      return res.status(400).json({ error: 'Cannot assign ticket to an inactive user', code: 'ASSIGNEE_INACTIVE' });
    }
    if (assigneeRes[0].roleId !== 'CUSTOMER_SERVICE') {
      return res.status(400).json({
        error: 'CS tickets can only be assigned to users with CUSTOMER_SERVICE role',
        code: 'INVALID_ASSIGNEE_ROLE',
      });
    }
    validAssignedTo = assignedTo;
  }

  const validPriorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
  if (priority && !validPriorities.includes(priority)) {
    return res.status(400).json({ error: 'Invalid priority level', code: 'INVALID_PRIORITY' });
  }
  const actualPriority = priority || 'MEDIUM';
  const initialStatus = validAssignedTo ? 'ASSIGNED' : 'NEW';

  const trimmedSubject = typeof subject === 'string' && subject.trim() ? subject.trim() : 'Keluhan Layanan';
  const trimmedDesc = typeof description === 'string' && description.trim() ? description.trim() : 'Detail laporan';
  const cleanCategory = category || 'KOMPLAIN';

  let ticket: typeof csTickets.$inferSelect;
  try {
    ticket = await db.transaction(async (tx) => {
      const dupTicketRes = await tx.execute(sql`
        SELECT id, ticket_number AS "ticketNumber"
        FROM cs_tickets
        WHERE customer_id = ${customerId}
          AND service_id = ${serviceId}
          AND subject = ${trimmedSubject}
          AND created_by = ${user.id}
          AND is_deleted = false
          AND created_at >= NOW() - INTERVAL '5 seconds'
        LIMIT 1
      `);
      if (dupTicketRes.rows.length > 0) {
        const dupNum = (dupTicketRes.rows[0] as any).ticketNumber;
        throw new TransactionHttpError(
          409,
          `Tiket CS serupa (${dupNum}) baru saja dibuat. Periksa daftar tiket agar tidak terjadi duplikasi.`,
          'DUPLICATE_CS_TICKET_SUBMISSION'
        );
      }

      const ticketNumber = await generateCSTicketNumber(undefined, tx);

      const [created] = await tx
        .insert(csTickets)
        .values({
          ticketNumber,
          customerId,
          serviceId,
          category: cleanCategory,
          subject: trimmedSubject,
          description: trimmedDesc,
          priority: actualPriority,
          assignedTo: validAssignedTo,
          createdBy: user.id,
          status: initialStatus,
        })
        .returning();

      return created;
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal membuat tiket CS.');
  }
  const ticketNumber = ticket.ticketNumber;

  await logAuditEvent({
    userId: user.id,
    action: 'CREATE_CS_TICKET',
    entity: 'cs_tickets',
    entityId: ticket.id,
    newValue: {
      ticketNumber,
      customerId,
      serviceCode: srv[0].code,
      category: ticket.category,
      subject: ticket.subject,
      priority: ticket.priority,
      status: ticket.status,
      assignedTo: ticket.assignedTo,
    },
    ipAddress: req.ip,
  });

  if (validAssignedTo && validAssignedTo !== user.id) {
    await createNotification({
      userId: validAssignedTo,
      type: 'CS_TICKET_ASSIGNED',
      title: 'Tiket CS Baru Ditugaskan',
      message: `${user.name} menugaskan tiket ${ticketNumber} (${trimmedSubject}) kepada Anda.`,
      entityType: 'cs_tickets',
      entityId: ticket.id,
    });
  } else if (!validAssignedTo) {
    await notifyUsersByRoles({
      roleIds: ['CUSTOMER_SERVICE', 'SUPERVISOR'],
      excludeUserId: user.id,
      type: 'CS_TICKET_CREATED',
      title: 'Tiket CS Baru Menunggu Penanganan',
      message: `Tiket baru ${ticketNumber} (${trimmedSubject}) dibuat oleh ${user.name}.`,
      entityType: 'cs_tickets',
      entityId: ticket.id,
    });
  }

  return res.status(201).json({ data: ticket });
});
