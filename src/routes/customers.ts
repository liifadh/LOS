// src/routes/customers.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { customers, leads, bookings, followUps, csTickets, services, leadSources, users } from '../db/schema.ts';
import { eq, and, sql, desc, or, ilike, type SQL } from 'drizzle-orm';
import { requireAuth, requirePermission, hasPermission } from '../middleware/auth.ts';
import { normalizeWhatsApp } from '../lib/phone.ts';
import { logAuditEvent } from '../services/audit.ts';
import { isValidUuid, TransactionHttpError, handleRouteError, isStaleTimestamp } from '../lib/validation.ts';
import { getCustomerClassification } from '../services/booking.ts';

export const customerRouter = Router();

/**
 * POST /api/customers
 * Creates customer with WhatsApp normalization & duplicate detection
 */
customerRouter.post('/api/customers', requireAuth, requirePermission('customer:create'), async (req: Request, res: Response) => {
  const user = req.user!;
  const {
    contactName,
    name,
    companyName,
    phone,
    whatsapp,
    email,
    address,
    city,
    customerType,
    industry,
    notes,
  } = req.body;

  const actualContactName = (contactName || name || '').trim();
  if (!actualContactName) {
    return res.status(400).json({ error: 'Contact name is required', code: 'NAME_REQUIRED' });
  }

  const rawWhatsApp = whatsapp || phone || '';
  const normalizedWhatsApp = normalizeWhatsApp(rawWhatsApp);

  if (!normalizedWhatsApp) {
    return res.status(400).json({ error: 'Valid WhatsApp number is required', code: 'WHATSAPP_REQUIRED' });
  }

  const VALID_CUSTOMER_TYPES = ['INDIVIDUAL', 'CORPORATE', 'GOVERNMENT', 'EDUCATION', 'AGENT'];
  let effectiveCustomerType = 'INDIVIDUAL';
  if (customerType !== undefined && customerType !== null && String(customerType).trim() !== '') {
    const cleanType = String(customerType).trim().toUpperCase();
    if (!VALID_CUSTOMER_TYPES.includes(cleanType)) {
      return res.status(400).json({
        error: 'Tipe pelanggan tidak valid.',
        code: 'INVALID_CUSTOMER_TYPE',
      });
    }
    effectiveCustomerType = cleanType;
  }

  let txOutcome:
    | { kind: 'EXISTING'; customer: typeof customers.$inferSelect; isPrivateOnlyToOther: boolean }
    | { kind: 'DELETED'; existingId: string }
    | { kind: 'CREATED'; customer: typeof customers.$inferSelect };

  try {
    txOutcome = await db.transaction(async (tx) => {
      // Serialize concurrent creations/updates for the same normalized WhatsApp number
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`cust_wa_${normalizedWhatsApp}`}))`);

      // 1. Check for existing ACTIVE customer with same normalized WhatsApp
      const existingActive = await tx
        .select()
        .from(customers)
        .where(and(eq(customers.whatsapp, normalizedWhatsApp), eq(customers.isDeleted, false)))
        .limit(1);

      if (existingActive.length > 0) {
        const existingCust = existingActive[0];
        let isPrivateOnlyToOther = false;
        if (existingCust.createdBy !== user.id) {
          const privCheck = await tx.execute(sql`
            SELECT (
              EXISTS (
                SELECT 1 FROM leads lp
                WHERE lp.customer_id = ${existingCust.id} AND lp.is_deleted = false
                  AND lp.origin_type = 'MARKETING_SELF_SOURCED'
                  AND COALESCE(lp.assigned_to, lp.created_by) != ${user.id}
              )
              AND NOT EXISTS (
                SELECT 1 FROM leads lpub
                WHERE lpub.customer_id = ${existingCust.id} AND lpub.is_deleted = false
                  AND (lpub.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(lpub.assigned_to, lpub.created_by) = ${user.id})
              )
              AND NOT EXISTS (
                SELECT 1 FROM cs_tickets t
                WHERE t.customer_id = ${existingCust.id} AND t.is_deleted = false
              )
            ) AS "isPrivateOnlyToOther"
          `);
          isPrivateOnlyToOther = Boolean((privCheck.rows[0] as any)?.isPrivateOnlyToOther);
        }
        return { kind: 'EXISTING' as const, customer: existingCust, isPrivateOnlyToOther };
      }

      // 2. Check if soft-deleted customer exists with this WhatsApp
      const existingDeleted = await tx
        .select()
        .from(customers)
        .where(and(eq(customers.whatsapp, normalizedWhatsApp), eq(customers.isDeleted, true)))
        .limit(1);

      if (existingDeleted.length > 0) {
        return { kind: 'DELETED' as const, existingId: existingDeleted[0].id };
      }

      // 3. Create new customer
      const [newCustomer] = await tx
        .insert(customers)
        .values({
          contactName: actualContactName,
          companyName: companyName ? String(companyName).trim() : null,
          phone: phone ? String(phone).trim() : null,
          whatsapp: normalizedWhatsApp,
          email: email ? String(email).trim() : null,
          address: address ? String(address).trim() : null,
          city: city ? String(city).trim() : null,
          customerType: effectiveCustomerType,
          industry: industry ? String(industry).trim() : null,
          notes: notes ? String(notes).trim() : null,
          createdBy: user.id,
          isDeleted: false,
        })
        .returning();

      return { kind: 'CREATED' as const, customer: newCustomer };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal membuat data pelanggan.');
  }

  if (txOutcome.kind === 'EXISTING') {
    if (txOutcome.isPrivateOnlyToOther) {
      const canCreateCompanyOrCs =
        hasPermission(user, 'lead:create_all_sources') || hasPermission(user, 'cs:manage');
      if (!canCreateCompanyOrCs) {
        return res.status(409).json({
          error: 'Data pelanggan dengan nomor WhatsApp ini tidak dapat diakses pada ruang kerja pribadi Anda.',
          code: 'CUSTOMER_SCOPE_CONFLICT',
        });
      }
      return res.status(200).json({
        data: {
          id: txOutcome.customer.id,
          contactName: actualContactName,
          companyName: companyName ? String(companyName).trim() : null,
          whatsapp: txOutcome.customer.whatsapp,
          customerType: effectiveCustomerType,
          isPrivateMasked: true,
        },
        isExisting: true,
        message: 'Nomor WhatsApp sudah terdaftar dalam sistem.',
      });
    }

    return res.status(200).json({
      data: txOutcome.customer,
      isExisting: true,
      message: `Customer with WhatsApp ${normalizedWhatsApp} already exists`,
    });
  }

  if (txOutcome.kind === 'DELETED') {
    return res.status(409).json({
      error: 'Customer with this WhatsApp number exists but is currently deactivated/deleted. Please restore the existing customer or contact an administrator.',
      code: 'CUSTOMER_DELETED',
      existingId: txOutcome.existingId,
    });
  }

  const newCustomer = txOutcome.customer;

  // Audit Log
  await logAuditEvent({
    userId: user.id,
    action: 'CREATE_CUSTOMER',
    entity: 'customers',
    entityId: newCustomer.id,
    newValue: {
      contactName: newCustomer.contactName,
      companyName: newCustomer.companyName,
      whatsapp: newCustomer.whatsapp,
    },
    ipAddress: req.ip,
  });

  return res.status(201).json({
    data: newCustomer,
    isExisting: false,
    message: 'Customer successfully created',
  });
});

/**
 * GET /api/customers
 * Scoped customer list with search, pagination, and derived aggregates (lead count, booking count, classification)
 */
customerRouter.get('/api/customers', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const canViewAll = hasPermission(user, 'customer:view_all');
  const canViewAssigned = hasPermission(user, 'customer:view_assigned_scope');
  const canViewCS = hasPermission(user, 'customer:view_cs_scope');

  if (!canViewAll && !canViewAssigned && !canViewCS) {
    return res.status(403).json({
      error: 'Forbidden: No permission to view customers',
      code: 'FORBIDDEN_CUSTOMER_VIEW',
    });
  }

  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
  const offset = (page - 1) * limit;
  const search = req.query.search ? String(req.query.search).trim() : '';
  const customerType = (req.query.customer_type || req.query.customerType) as string | undefined;
  const classification = req.query.classification ? String(req.query.classification).trim().toUpperCase() : '';
  const isCS = user.roleId === 'CUSTOMER_SERVICE';

  const privateOnlyCustomerExclusionSql = sql`NOT (
    EXISTS (
      SELECT 1 FROM leads lp
      WHERE lp.customer_id = c.id AND lp.is_deleted = false AND lp.origin_type = 'MARKETING_SELF_SOURCED'
    )
    AND NOT EXISTS (
      SELECT 1 FROM leads lpub
      WHERE lpub.customer_id = c.id AND lpub.is_deleted = false AND lpub.origin_type != 'MARKETING_SELF_SOURCED'
    )
    AND NOT EXISTS (
      SELECT 1 FROM cs_tickets t
      WHERE t.customer_id = c.id AND t.is_deleted = false
    )
  )`;

  // Construct scope condition
  const conditions: SQL[] = [];
  if (canViewAll) {
    conditions.push(sql`c.is_deleted = false`);
    conditions.push(privateOnlyCustomerExclusionSql);
  } else if (canViewAssigned) {
    // Marketing scope:
    // Own customers / assigned public leads / own private self-sourced leads, never other marketers' private-only contacts
    conditions.push(sql`
      c.is_deleted = false AND (
        c.created_by = ${user.id}
        OR c.id IN (
          SELECT l.customer_id FROM leads l
          WHERE l.is_deleted = false AND (
            l.assigned_to = ${user.id}
            OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
          )
        )
        OR c.id IN (
          SELECT b.customer_id FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.is_deleted = false AND l.is_deleted = false AND (
            (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
            OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND (b.closing_owner_id = ${user.id} OR l.assigned_to = ${user.id}))
          )
        )
        OR c.id IN (
          SELECT b.customer_id FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.created_by = ${user.id} AND b.is_deleted = false
            AND (l.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(l.assigned_to, l.created_by) = ${user.id})
        )
      )
      AND NOT (
        EXISTS (
          SELECT 1 FROM leads lp
          WHERE lp.customer_id = c.id AND lp.is_deleted = false
            AND lp.origin_type = 'MARKETING_SELF_SOURCED'
            AND COALESCE(lp.assigned_to, lp.created_by) != ${user.id}
        )
        AND c.created_by != ${user.id}
        AND NOT EXISTS (
          SELECT 1 FROM leads lown
          WHERE lown.customer_id = c.id AND lown.is_deleted = false
            AND (lown.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(lown.assigned_to, lown.created_by) = ${user.id})
        )
        AND NOT EXISTS (
          SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false
        )
      )
    `);
  } else if (canViewCS) {
    conditions.push(sql`
      c.is_deleted = false AND (
        c.created_by = ${user.id}
        OR c.id IN (SELECT t.customer_id FROM cs_tickets t WHERE t.is_deleted = false)
      )
    `);
    conditions.push(privateOnlyCustomerExclusionSql);
  } else {
    conditions.push(sql`1 = 0`);
  }

  const visibleLeadScopeSql = canViewAll
    ? sql`l.origin_type != 'MARKETING_SELF_SOURCED'`
    : sql`(l.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(l.assigned_to, l.created_by) = ${user.id})`;

  if (search) {
    const pattern = `%${search}%`;
    const normSearch = normalizeWhatsApp(search);
    const waPattern = `%${normSearch || search}%`;
    conditions.push(sql`
      (
        c.contact_name ILIKE ${pattern}
        OR c.company_name ILIKE ${pattern}
        OR c.email ILIKE ${pattern}
        OR c.whatsapp LIKE ${waPattern}
      )
    `);
  }

  if (customerType && customerType !== 'ALL') {
    conditions.push(sql`c.customer_type = ${customerType}`);
  }

  if (classification && classification !== 'ALL' && !isCS) {
    if (classification === 'NEW') {
      conditions.push(sql`(
        SELECT COUNT(*)::int FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE b.customer_id = c.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          AND l.is_deleted = false AND ${visibleLeadScopeSql}
      ) = 1`);
    } else if (classification === 'REPEAT') {
      conditions.push(sql`(
        SELECT COUNT(*)::int FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE b.customer_id = c.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          AND l.is_deleted = false AND ${visibleLeadScopeSql}
      ) > 1`);
    } else if (classification === 'NON_SALES') {
      conditions.push(sql`(
        (
          SELECT COUNT(*)::int FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.customer_id = c.id AND b.is_deleted = false AND b.status != 'CANCELLED'
            AND l.is_deleted = false AND ${visibleLeadScopeSql}
        ) = 0
        AND NOT EXISTS (
          SELECT 1 FROM leads l JOIN services s ON l.service_id = s.id
          WHERE l.customer_id = c.id AND l.is_deleted = false AND s.category = 'SALES' AND ${visibleLeadScopeSql}
        )
        AND (
          EXISTS (SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false)
          OR EXISTS (
            SELECT 1 FROM leads l JOIN services s ON l.service_id = s.id
            WHERE l.customer_id = c.id AND l.is_deleted = false AND s.category != 'SALES' AND ${visibleLeadScopeSql}
          )
        )
      )`);
    } else if (classification === 'PROSPECT') {
      conditions.push(sql`(
        (
          SELECT COUNT(*)::int FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.customer_id = c.id AND b.is_deleted = false AND b.status != 'CANCELLED'
            AND l.is_deleted = false AND ${visibleLeadScopeSql}
        ) = 0
        AND NOT (
          NOT EXISTS (
            SELECT 1 FROM leads l JOIN services s ON l.service_id = s.id
            WHERE l.customer_id = c.id AND l.is_deleted = false AND s.category = 'SALES' AND ${visibleLeadScopeSql}
          )
          AND (
            EXISTS (SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false)
            OR EXISTS (
              SELECT 1 FROM leads l JOIN services s ON l.service_id = s.id
              WHERE l.customer_id = c.id AND l.is_deleted = false AND s.category != 'SALES' AND ${visibleLeadScopeSql}
            )
          )
        )
      )`);
    } else {
      return res.status(400).json({ error: 'Invalid classification filter', code: 'INVALID_CLASSIFICATION' });
    }
  }

  const whereClause = sql.join(conditions, sql` AND `);

  // Count total matching
  const countSql = sql`
    SELECT COUNT(*)::int as total
    FROM customers c
    WHERE ${whereClause}
  `;
  const countRes = await db.execute(countSql);
  const totalCount = Number(countRes.rows[0]?.total || 0);

  let dataSql: SQL;
  if (isCS) {
    // CS Scope: Paginate first, then compute latest CS activity only for the current page
    dataSql = sql`
      WITH paged_customers AS (
        SELECT
          c.id,
          c.contact_name,
          c.company_name,
          c.phone,
          c.whatsapp,
          c.email,
          c.address,
          c.city,
          c.customer_type,
          c.industry,
          c.notes,
          c.created_at,
          c.updated_at
        FROM customers c
        WHERE ${whereClause}
        ORDER BY c.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      )
      SELECT 
        pc.id,
        pc.contact_name AS "contactName",
        pc.company_name AS "companyName",
        pc.phone,
        pc.whatsapp,
        pc.email,
        pc.address,
        pc.city,
        pc.customer_type AS "customerType",
        pc.industry,
        pc.notes,
        pc.created_at AS "createdAt",
        pc.updated_at AS "updatedAt",
        COALESCE(act.latest_activity, pc.created_at) AS "latestActivity"
      FROM paged_customers pc
      LEFT JOIN (
        SELECT customer_id AS cust_id, MAX(created_at) AS latest_activity
        FROM cs_tickets
        WHERE is_deleted = false
          AND customer_id IN (SELECT id FROM paged_customers)
        GROUP BY customer_id
      ) act ON act.cust_id = pc.id
      ORDER BY pc.created_at DESC
    `;
  } else {
    // Non-CS: Paginate customers first, then derive counts/classification/latest activity only for current page rows
    dataSql = sql`
      WITH paged_customers AS (
        SELECT
          c.id,
          c.contact_name,
          c.company_name,
          c.phone,
          c.whatsapp,
          c.email,
          c.address,
          c.city,
          c.customer_type,
          c.industry,
          c.notes,
          c.created_at,
          c.updated_at
        FROM customers c
        WHERE ${whereClause}
        ORDER BY c.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      )
      SELECT 
        pc.id,
        pc.contact_name AS "contactName",
        pc.company_name AS "companyName",
        pc.phone,
        pc.whatsapp,
        pc.email,
        pc.address,
        pc.city,
        pc.customer_type AS "customerType",
        pc.industry,
        pc.notes,
        pc.created_at AS "createdAt",
        pc.updated_at AS "updatedAt",
        COALESCE(lc.lead_count, 0)::int AS "leadCount",
        COALESCE(bc.booking_count, 0)::int AS "bookingCount",
        COALESCE(bc.total_booked_value, 0)::numeric AS "bookedValue",
        CASE 
          WHEN COALESCE(bc.booking_count, 0) > 1 THEN 'REPEAT'
          WHEN COALESCE(bc.booking_count, 0) = 1 THEN 'NEW'
          WHEN COALESCE(lc.sales_lead_count, 0) = 0
            AND (COALESCE(tc.cs_ticket_count, 0) > 0 OR COALESCE(lc.non_sales_lead_count, 0) > 0)
          THEN 'NON_SALES'
          ELSE 'PROSPECT'
        END AS "classification",
        COALESCE(act.latest_activity, pc.created_at) AS "latestActivity"
      FROM paged_customers pc
      LEFT JOIN (
        SELECT
          l.customer_id,
          COUNT(*)::int as lead_count,
          COUNT(CASE WHEN s.category = 'SALES' THEN 1 END)::int as sales_lead_count,
          COUNT(CASE WHEN s.category != 'SALES' THEN 1 END)::int as non_sales_lead_count
        FROM leads l
        JOIN services s ON l.service_id = s.id
        WHERE l.is_deleted = false
          AND ${visibleLeadScopeSql}
          AND l.customer_id IN (SELECT id FROM paged_customers)
        GROUP BY l.customer_id
      ) lc ON lc.customer_id = pc.id
      LEFT JOIN (
        SELECT customer_id, COUNT(*)::int as cs_ticket_count
        FROM cs_tickets
        WHERE is_deleted = false
          AND customer_id IN (SELECT id FROM paged_customers)
        GROUP BY customer_id
      ) tc ON tc.customer_id = pc.id
      LEFT JOIN (
        SELECT b.customer_id, COUNT(*)::int as booking_count, COALESCE(SUM(b.booked_value), 0)::numeric as total_booked_value
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE b.is_deleted = false AND b.status != 'CANCELLED'
          AND l.is_deleted = false
          AND ${visibleLeadScopeSql}
          AND b.customer_id IN (SELECT id FROM paged_customers)
        GROUP BY b.customer_id
      ) bc ON bc.customer_id = pc.id
      LEFT JOIN (
        SELECT 
          cust_id, 
          MAX(act_time) AS latest_activity
        FROM (
          SELECT l.customer_id AS cust_id, l.created_at AS act_time FROM leads l WHERE l.is_deleted = false AND ${visibleLeadScopeSql} AND l.customer_id IN (SELECT id FROM paged_customers)
          UNION ALL
          SELECT b.customer_id AS cust_id, b.created_at AS act_time FROM bookings b JOIN leads l ON b.lead_id = l.id WHERE b.is_deleted = false AND l.is_deleted = false AND ${visibleLeadScopeSql} AND b.customer_id IN (SELECT id FROM paged_customers)
          UNION ALL
          SELECT l.customer_id AS cust_id, f.created_at AS act_time FROM follow_ups f JOIN leads l ON f.lead_id = l.id WHERE l.is_deleted = false AND ${visibleLeadScopeSql} AND l.customer_id IN (SELECT id FROM paged_customers)
          UNION ALL
          SELECT customer_id AS cust_id, created_at AS act_time FROM cs_tickets WHERE is_deleted = false AND customer_id IN (SELECT id FROM paged_customers)
        ) acts
        GROUP BY cust_id
      ) act ON act.cust_id = pc.id
      ORDER BY pc.created_at DESC
    `;
  }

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
 * GET /api/customers/:id
 * Single customer detail with relationships (Leads, Bookings, Follow-ups, CS Tickets)
 */
customerRouter.get('/api/customers/:id', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const customerId = req.params.id;

  if (!isValidUuid(customerId)) {
    return res.status(400).json({ error: 'Invalid customer ID format', code: 'INVALID_UUID' });
  }

  const canViewAll = hasPermission(user, 'customer:view_all');
  const canViewAssigned = hasPermission(user, 'customer:view_assigned_scope');
  const canViewCS = hasPermission(user, 'customer:view_cs_scope');

  if (!canViewAll && !canViewAssigned && !canViewCS) {
    return res.status(403).json({
      error: 'Forbidden: No permission to view customers',
      code: 'FORBIDDEN_CUSTOMER_VIEW',
    });
  }

  // 1. Verify existence & scope
  const privateOnlyDetailExclusionSql = sql`NOT (
    EXISTS (SELECT 1 FROM leads lp WHERE lp.customer_id = c.id AND lp.is_deleted = false AND lp.origin_type = 'MARKETING_SELF_SOURCED')
    AND NOT EXISTS (SELECT 1 FROM leads lpub WHERE lpub.customer_id = c.id AND lpub.is_deleted = false AND lpub.origin_type != 'MARKETING_SELF_SOURCED')
    AND NOT EXISTS (SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false)
  )`;
  let scopeCheckSql: SQL;
  if (canViewAll) {
    scopeCheckSql = sql`c.id = ${customerId} AND c.is_deleted = false AND ${privateOnlyDetailExclusionSql}`;
  } else if (canViewAssigned) {
    scopeCheckSql = sql`
      c.id = ${customerId} AND c.is_deleted = false AND (
        c.created_by = ${user.id}
        OR c.id IN (
          SELECT l.customer_id FROM leads l
          WHERE l.is_deleted = false AND (
            l.assigned_to = ${user.id}
            OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
          )
        )
        OR c.id IN (
          SELECT b.customer_id FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.is_deleted = false AND l.is_deleted = false AND (
            (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
            OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND (b.closing_owner_id = ${user.id} OR l.assigned_to = ${user.id}))
          )
        )
        OR c.id IN (
          SELECT b.customer_id FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.created_by = ${user.id} AND b.is_deleted = false
            AND (l.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(l.assigned_to, l.created_by) = ${user.id})
        )
      )
      AND NOT (
        EXISTS (
          SELECT 1 FROM leads lp
          WHERE lp.customer_id = c.id AND lp.is_deleted = false
            AND lp.origin_type = 'MARKETING_SELF_SOURCED'
            AND COALESCE(lp.assigned_to, lp.created_by) != ${user.id}
        )
        AND c.created_by != ${user.id}
        AND NOT EXISTS (
          SELECT 1 FROM leads lown
          WHERE lown.customer_id = c.id AND lown.is_deleted = false
            AND (lown.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(lown.assigned_to, lown.created_by) = ${user.id})
        )
        AND NOT EXISTS (
          SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false
        )
      )
    `;
  } else if (canViewCS) {
    scopeCheckSql = sql`
      c.id = ${customerId} AND c.is_deleted = false AND (
        c.created_by = ${user.id}
        OR c.id IN (SELECT t.customer_id FROM cs_tickets t WHERE t.is_deleted = false)
      ) AND ${privateOnlyDetailExclusionSql}
    `;
  } else {
    scopeCheckSql = sql`1 = 0`;
  }

  const custCheck = await db.execute(sql`
    SELECT c.* FROM customers c WHERE ${scopeCheckSql} LIMIT 1
  `);

  if (custCheck.rows.length === 0) {
    return res.status(403).json({
      error: 'Forbidden: Customer not found or not in your authorized scope',
      code: 'CUSTOMER_OUT_OF_SCOPE',
    });
  }

  const customer = custCheck.rows[0];
  const isCS = user.roleId === 'CUSTOMER_SERVICE';

  // Fetch CS tickets
  const csRes = await db.execute(sql`
    SELECT 
      t.id, t.ticket_number, t.service_id, t.category, t.subject, t.status, t.priority, t.created_at,
      s.name AS service_name
    FROM cs_tickets t
    JOIN services s ON t.service_id = s.id
    WHERE t.customer_id = ${customerId} AND t.is_deleted = false
    ORDER BY t.created_at DESC
  `);

  const customerAuditRes = await db.execute(sql`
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
    WHERE a.entity = 'customers' AND a.entity_id = ${customerId}
    ORDER BY a.timestamp DESC
    LIMIT 25
  `);

  const auditTimeline = (customerAuditRes.rows as any[]).map((r) => ({
    id: r.id,
    action: r.action,
    entity: r.entity,
    oldValue: r.oldValue ?? null,
    newValue: r.newValue ?? null,
    createdAt: r.createdAt,
    userName: r.userName || 'Sistem',
  }));

  // If CS role, return only customer profile and csTickets (strictly exclude sales leads, bookings, follow-ups, and commercial classification)
  if (isCS) {
    return res.json({
      data: {
        id: customer.id,
        contact_name: (customer as any).contact_name,
        contactName: (customer as any).contact_name,
        company_name: (customer as any).company_name,
        companyName: (customer as any).company_name,
        phone: (customer as any).phone,
        whatsapp: (customer as any).whatsapp,
        email: (customer as any).email,
        address: (customer as any).address,
        city: (customer as any).city,
        customer_type: (customer as any).customer_type,
        customerType: (customer as any).customer_type,
        industry: (customer as any).industry,
        notes: (customer as any).notes,
        created_at: (customer as any).created_at,
        createdAt: (customer as any).created_at,
        updated_at: (customer as any).updated_at,
        updatedAt: (customer as any).updated_at,
        csTickets: csRes.rows,
        auditTimeline,
      },
    });
  }

  // 2. Fetch Customer Leads (scoped for Marketing)
  const leadsRes = await db.execute(
    canViewAll
      ? sql`
          SELECT 
            l.id, l.lead_number, l.lead_number AS "leadNumber", l.service_id, l.source_id, l.origin_type,
            l.initial_owner_id, l.assigned_to, l.closing_owner_id, l.closing_attribution_status, l.registered_name,
            l.created_by, l.stage, l.priority, l.need_description, l.budget, l.created_at, l.assigned_at,
            s.name AS service_name, s.code AS service_code,
            ls.name AS source_name, ls.code AS source_code,
            u.name AS assigned_to_name,
            u_init.name AS initial_owner_name,
            u_close.name AS closing_owner_name,
            COALESCE(vb.valid_booking_count, 0) > 0 AS is_closed_won,
            CASE WHEN COALESCE(vb.valid_booking_count, 0) > 0 THEN 'CLOSED_WON' ELSE 'IN_PROGRESS' END AS closing_status,
            (
              SELECT COUNT(*)::int FROM lead_relations lr
              WHERE (lr.lead_id = l.id OR lr.related_lead_id = l.id) AND lr.status = 'CONFIRMED'
            ) AS related_lead_count
          FROM leads l
          JOIN services s ON l.service_id = s.id
          JOIN lead_sources ls ON l.source_id = ls.id
          LEFT JOIN users u ON l.assigned_to = u.id
          LEFT JOIN users u_init ON l.initial_owner_id = u_init.id
          LEFT JOIN users u_close ON l.closing_owner_id = u_close.id
          LEFT JOIN (
            SELECT lead_id, COUNT(*)::int as valid_booking_count
            FROM bookings
            WHERE is_deleted = false AND status != 'CANCELLED'
            GROUP BY lead_id
          ) vb ON vb.lead_id = l.id
          WHERE l.customer_id = ${customerId} AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
          ORDER BY l.created_at DESC
        `
      : sql`
          SELECT 
            l.id, l.lead_number, l.lead_number AS "leadNumber", l.service_id, l.source_id, l.origin_type,
            l.initial_owner_id, l.assigned_to, l.closing_owner_id, l.closing_attribution_status, l.registered_name,
            l.created_by, l.stage, l.priority, l.need_description, l.budget, l.created_at, l.assigned_at,
            s.name AS service_name, s.code AS service_code,
            ls.name AS source_name, ls.code AS source_code,
            u.name AS assigned_to_name,
            u_init.name AS initial_owner_name,
            u_close.name AS closing_owner_name,
            COALESCE(vb.valid_booking_count, 0) > 0 AS is_closed_won,
            CASE WHEN COALESCE(vb.valid_booking_count, 0) > 0 THEN 'CLOSED_WON' ELSE 'IN_PROGRESS' END AS closing_status,
            (
              SELECT COUNT(*)::int FROM lead_relations lr
              WHERE (lr.lead_id = l.id OR lr.related_lead_id = l.id) AND lr.status = 'CONFIRMED'
            ) AS related_lead_count
          FROM leads l
          JOIN services s ON l.service_id = s.id
          JOIN lead_sources ls ON l.source_id = ls.id
          LEFT JOIN users u ON l.assigned_to = u.id
          LEFT JOIN users u_init ON l.initial_owner_id = u_init.id
          LEFT JOIN users u_close ON l.closing_owner_id = u_close.id
          LEFT JOIN (
            SELECT lead_id, COUNT(*)::int as valid_booking_count
            FROM bookings
            WHERE is_deleted = false AND status != 'CANCELLED'
            GROUP BY lead_id
          ) vb ON vb.lead_id = l.id
          WHERE l.customer_id = ${customerId} AND l.is_deleted = false
            AND (
              (l.origin_type != 'MARKETING_SELF_SOURCED' AND l.assigned_to = ${user.id})
              OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
            )
          ORDER BY l.created_at DESC
        `
  );

  // 3. Fetch Customer Bookings (scoped for user; public views strictly exclude private self-sourced)
  const bookingsRes = await db.execute(
    canViewAll
      ? sql`
          SELECT 
            b.id, b.booking_number, b.lead_id, b.service_id, b.booking_date, b.service_date,
            b.registered_name, b.closing_owner_id, b.co_contributor_id, b.closing_attribution_status,
            b.booked_value, b.status, b.cancellation_reason, b.cancelled_at, b.cancelled_by, b.created_at,
            s.name AS service_name,
            u_close.name AS closing_owner_name,
            u_contrib.name AS co_contributor_name
          FROM bookings b
          JOIN services s ON b.service_id = s.id
          JOIN leads l ON b.lead_id = l.id
          LEFT JOIN users u_close ON b.closing_owner_id = u_close.id
          LEFT JOIN users u_contrib ON b.co_contributor_id = u_contrib.id
          WHERE b.customer_id = ${customerId} AND b.is_deleted = false
            AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
          ORDER BY b.booking_date DESC
        `
      : sql`
          SELECT 
            b.id, b.booking_number, b.lead_id, b.service_id, b.booking_date, b.service_date,
            b.registered_name, b.closing_owner_id, b.co_contributor_id, b.closing_attribution_status,
            b.booked_value, b.status, b.cancellation_reason, b.cancelled_at, b.cancelled_by, b.created_at,
            s.name AS service_name,
            u_close.name AS closing_owner_name,
            u_contrib.name AS co_contributor_name
          FROM bookings b
          JOIN services s ON b.service_id = s.id
          JOIN leads l ON b.lead_id = l.id
          LEFT JOIN users u_close ON b.closing_owner_id = u_close.id
          LEFT JOIN users u_contrib ON b.co_contributor_id = u_contrib.id
          WHERE b.customer_id = ${customerId} AND b.is_deleted = false AND l.is_deleted = false
            AND (
              (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
              OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND (
                b.closing_owner_id = ${user.id} OR l.assigned_to = ${user.id} OR b.created_by = ${user.id} OR b.co_contributor_id = ${user.id}
              ))
            )
          ORDER BY b.booking_date DESC
        `
  );

  // 4. Fetch Follow-ups across customer leads
  const leadIds = leadsRes.rows.map((r: any) => String(r.id));
  let followUpsRows: any[] = [];
  if (leadIds.length > 0) {
    const idParams = sql.join(leadIds.map((id) => sql`${id}`), sql`, `);
    const fRes = await db.execute(sql`
      SELECT 
        f.id, f.lead_id, f.user_id, f.activity_type, f.note, f.next_action, f.due_date, f.result, f.created_at,
        u.name AS author_name
      FROM follow_ups f
      JOIN users u ON f.user_id = u.id
      WHERE f.lead_id IN (${idParams})
      ORDER BY f.created_at DESC
    `);
    followUpsRows = fRes.rows;
  }

  // Canonical customer classification scoped by visibility (REPEAT / NEW / NON_SALES / PROSPECT)
  const classification = await getCustomerClassification(
    customerId,
    canViewAll ? { excludePrivate: true } : { ownerUserIdForPrivate: user.id }
  );

  // Total verified payments collected across customer's visible valid bookings
  const paymentsAggRes = await db.execute(
    canViewAll
      ? sql`
          SELECT COALESCE(SUM(p.amount), 0)::numeric AS total_paid
          FROM payments p
          JOIN bookings b ON p.booking_id = b.id
          JOIN leads l ON b.lead_id = l.id
          WHERE b.customer_id = ${customerId} AND b.is_deleted = false AND b.status != 'CANCELLED'
            AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
        `
      : sql`
          SELECT COALESCE(SUM(p.amount), 0)::numeric AS total_paid
          FROM payments p
          JOIN bookings b ON p.booking_id = b.id
          JOIN leads l ON b.lead_id = l.id
          WHERE b.customer_id = ${customerId} AND b.is_deleted = false AND b.status != 'CANCELLED'
            AND l.is_deleted = false
            AND (
              (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
              OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND (
                b.closing_owner_id = ${user.id} OR l.assigned_to = ${user.id} OR b.created_by = ${user.id} OR b.co_contributor_id = ${user.id}
              ))
            )
        `
  );
  const totalPaymentsCollected = Number(paymentsAggRes.rows[0]?.total_paid || 0);

  return res.json({
    data: {
      ...customer,
      contactName: (customer as any).contact_name,
      companyName: (customer as any).company_name,
      customerType: (customer as any).customer_type,
      createdAt: (customer as any).created_at,
      updatedAt: (customer as any).updated_at,
      classification,
      totalPaymentsCollected,
      leads: leadsRes.rows,
      bookings: bookingsRes.rows,
      followUps: followUpsRows,
      csTickets: csRes.rows,
      auditTimeline,
    },
  });
});

/**
 * PATCH /api/customers/:id
 * Updates customer details with WhatsApp normalization and duplicate check
 */
customerRouter.patch('/api/customers/:id', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const customerId = req.params.id;

  if (!isValidUuid(customerId)) {
    return res.status(400).json({ error: 'Invalid customer ID format', code: 'INVALID_UUID' });
  }

  if (!hasPermission(user, 'customer:update')) {
    return res.status(403).json({
      error: 'Forbidden: Missing required permission customer:update',
      code: 'FORBIDDEN_CUSTOMER_UPDATE',
    });
  }

  // 1. Verify existence & scope (customer:view_all global excluding private-only, MARKETING & CS scoped)
  const privateOnlyPatchExclusionSql = sql`NOT (
    EXISTS (SELECT 1 FROM leads lp WHERE lp.customer_id = c.id AND lp.is_deleted = false AND lp.origin_type = 'MARKETING_SELF_SOURCED')
    AND NOT EXISTS (SELECT 1 FROM leads lpub WHERE lpub.customer_id = c.id AND lpub.is_deleted = false AND lpub.origin_type != 'MARKETING_SELF_SOURCED')
    AND NOT EXISTS (SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false)
  )`;
  let scopeCheckSql: SQL;
  if (hasPermission(user, 'customer:view_all')) {
    scopeCheckSql = sql`c.id = ${customerId} AND c.is_deleted = false AND ${privateOnlyPatchExclusionSql}`;
  } else if (hasPermission(user, 'customer:view_assigned_scope')) {
    scopeCheckSql = sql`
      c.id = ${customerId} AND c.is_deleted = false AND (
        c.created_by = ${user.id}
        OR c.id IN (
          SELECT l.customer_id FROM leads l
          WHERE l.is_deleted = false AND (
            l.assigned_to = ${user.id}
            OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
          )
        )
        OR c.id IN (
          SELECT b.customer_id FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.is_deleted = false AND l.is_deleted = false AND (
            (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
            OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND (b.closing_owner_id = ${user.id} OR l.assigned_to = ${user.id}))
          )
        )
        OR c.id IN (
          SELECT b.customer_id FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.created_by = ${user.id} AND b.is_deleted = false
            AND (l.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(l.assigned_to, l.created_by) = ${user.id})
        )
      )
      AND NOT (
        EXISTS (
          SELECT 1 FROM leads lp
          WHERE lp.customer_id = c.id AND lp.is_deleted = false
            AND lp.origin_type = 'MARKETING_SELF_SOURCED'
            AND COALESCE(lp.assigned_to, lp.created_by) != ${user.id}
        )
        AND c.created_by != ${user.id}
        AND NOT EXISTS (
          SELECT 1 FROM leads lown
          WHERE lown.customer_id = c.id AND lown.is_deleted = false
            AND (lown.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(lown.assigned_to, lown.created_by) = ${user.id})
        )
        AND NOT EXISTS (
          SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false
        )
      )
    `;
  } else if (hasPermission(user, 'customer:view_cs_scope')) {
    scopeCheckSql = sql`
      c.id = ${customerId} AND c.is_deleted = false AND (
        c.created_by = ${user.id}
        OR c.id IN (SELECT t.customer_id FROM cs_tickets t WHERE t.is_deleted = false)
      ) AND ${privateOnlyPatchExclusionSql}
    `;
  } else {
    scopeCheckSql = sql`1 = 0`;
  }

  const custCheck = await db.execute(sql`
    SELECT c.id FROM customers c WHERE ${scopeCheckSql} LIMIT 1
  `);

  if (custCheck.rows.length === 0) {
    return res.status(403).json({
      error: 'Forbidden: Customer not found or not in your authorized scope',
      code: 'CUSTOMER_OUT_OF_SCOPE',
    });
  }

  const {
    contactName,
    name,
    companyName,
    phone,
    whatsapp,
    email,
    address,
    city,
    customerType,
    industry,
    notes,
    expectedUpdatedAt,
  } = req.body;

  const rawContactName = contactName !== undefined ? contactName : name;
  let trimmedContactName: string | undefined;
  if (rawContactName !== undefined) {
    const trimmed = String(rawContactName).trim();
    if (!trimmed) {
      return res.status(400).json({ error: 'Nama kontak tidak boleh kosong.', code: 'NAME_REQUIRED' });
    }
    trimmedContactName = trimmed;
  }

  const VALID_CUSTOMER_TYPES = ['INDIVIDUAL', 'CORPORATE', 'GOVERNMENT', 'EDUCATION', 'AGENT'];
  let cleanCustomerType: string | undefined;
  if (customerType !== undefined && customerType !== '') {
    const cleanType = String(customerType).trim().toUpperCase();
    if (!VALID_CUSTOMER_TYPES.includes(cleanType)) {
      return res.status(400).json({
        error: 'Tipe pelanggan tidak valid.',
        code: 'INVALID_CUSTOMER_TYPE',
      });
    }
    cleanCustomerType = cleanType;
  }

  let normalizedIncomingWa: string | undefined;
  if (whatsapp !== undefined) {
    const norm = normalizeWhatsApp(String(whatsapp));
    if (!norm) {
      return res.status(400).json({
        error: 'Nomor WhatsApp tidak valid.',
        code: 'INVALID_WHATSAPP',
      });
    }
    normalizedIncomingWa = norm;
  }

  const toOptionalTrimmed = (val: unknown, fallback: string | null): string | null => {
    if (val === undefined) return fallback;
    if (val === null) return null;
    const trimmed = String(val).trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  let txResult: {
    current: typeof customers.$inferSelect;
    updated: typeof customers.$inferSelect;
  };

  try {
    txResult = await db.transaction(async (tx) => {
      const lockedRow = await tx.execute(sql`
        SELECT id FROM customers WHERE id = ${customerId} AND is_deleted = false FOR UPDATE
      `);
      if (lockedRow.rows.length === 0) {
        throw new TransactionHttpError(404, 'Customer not found', 'CUSTOMER_NOT_FOUND');
      }

      const [current] = await tx
        .select()
        .from(customers)
        .where(and(eq(customers.id, customerId), eq(customers.isDeleted, false)))
        .limit(1);

      if (!current) {
        throw new TransactionHttpError(404, 'Customer not found', 'CUSTOMER_NOT_FOUND');
      }
      if (isStaleTimestamp(current.updatedAt, expectedUpdatedAt)) {
        throw new TransactionHttpError(
          409,
          'Data pelanggan baru saja diperbarui oleh pengguna lain. Data terbaru akan dimuat ulang.',
          'CONFLICT_STALE_DATA'
        );
      }

      let updateWhatsApp = current.whatsapp;
      if (normalizedIncomingWa !== undefined && normalizedIncomingWa !== current.whatsapp) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`cust_wa_${normalizedIncomingWa}`}))`);

        const dup = await tx
          .select()
          .from(customers)
          .where(eq(customers.whatsapp, normalizedIncomingWa))
          .limit(1);

        if (dup.length > 0 && dup[0].id !== customerId) {
          throw new TransactionHttpError(
            409,
            dup[0].isDeleted
              ? `Nomor WhatsApp ${normalizedIncomingWa} terdaftar pada pelanggan nonaktif/terhapus. Hubungi administrator.`
              : `Nomor WhatsApp ${normalizedIncomingWa} sudah digunakan oleh pelanggan lain.`,
            dup[0].isDeleted ? 'CUSTOMER_DELETED' : 'DUPLICATE_WHATSAPP'
          );
        }
        updateWhatsApp = normalizedIncomingWa;
      }

      const [updated] = await tx
        .update(customers)
        .set({
          contactName: trimmedContactName !== undefined ? trimmedContactName : current.contactName,
          companyName: toOptionalTrimmed(companyName, current.companyName),
          phone: toOptionalTrimmed(phone, current.phone),
          whatsapp: updateWhatsApp,
          email: toOptionalTrimmed(email, current.email),
          address: toOptionalTrimmed(address, current.address),
          city: toOptionalTrimmed(city, current.city),
          customerType: cleanCustomerType !== undefined ? cleanCustomerType : current.customerType,
          industry: toOptionalTrimmed(industry, current.industry),
          notes: toOptionalTrimmed(notes, current.notes),
          updatedAt: new Date(),
        })
        .where(eq(customers.id, customerId))
        .returning();

      return { current, updated };
    });
  } catch (err) {
    return handleRouteError(res, err, 'Gagal memperbarui data pelanggan.');
  }

  const { current, updated } = txResult;

  // Audit Log
  await logAuditEvent({
    userId: user.id,
    action: 'UPDATE_CUSTOMER',
    entity: 'customers',
    entityId: customerId,
    oldValue: {
      contactName: current.contactName,
      companyName: current.companyName,
      whatsapp: current.whatsapp,
      customerType: current.customerType,
    },
    newValue: {
      contactName: updated.contactName,
      companyName: updated.companyName,
      whatsapp: updated.whatsapp,
      customerType: updated.customerType,
    },
    ipAddress: req.ip,
  });

  return res.json({ data: updated, message: 'Data pelanggan berhasil diperbarui.' });
});
