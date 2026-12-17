// src/services/booking.ts
import { db } from '../db/index.ts';
import { bookings, leads } from '../db/schema.ts';
import { eq, sql } from 'drizzle-orm';

export type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * SQL fragments for canonical closing, booked value, and valid booking count calculation.
 * LOCKED RULE:
 * A Booking is VALID if: is_deleted = false AND status != 'CANCELLED'.
 * A Lead is CLOSED_WON if and only if EXISTS at least one VALID BOOKING.
 * Booked Value is SUM(booked_value) across all valid bookings (0 is valid).
 */
export const SQL_LEAD_CLOSED_WON = `
  EXISTS (
    SELECT 1
    FROM bookings b
    WHERE b.lead_id = l.id
      AND b.is_deleted = false
      AND b.status != 'CANCELLED'
  )
`;

export const SQL_LEAD_BOOKED_VALUE = `
  COALESCE(
    (
      SELECT SUM(b.booked_value)
      FROM bookings b
      WHERE b.lead_id = l.id
        AND b.is_deleted = false
        AND b.status != 'CANCELLED'
    ),
    0
  )
`;

export const SQL_LEAD_VALID_BOOKING_COUNT = `
  (
    SELECT COUNT(*)::int
    FROM bookings b
    WHERE b.lead_id = l.id
      AND b.is_deleted = false
      AND b.status != 'CANCELLED'
  )
`;

/**
 * Atomically generates next booking number in format BK-YYYY-XXXXXX
 * Concurrency-safe using PostgreSQL atomic upsert row-lock on booking_sequences
 */
export async function generateBookingNumber(year?: number, executor: DbExecutor = db): Promise<string> {
  const jakartaYear = Number(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date())
  );
  const currentYear = Number.isInteger(year) && year! >= 2000 && year! <= 9999
    ? year!
    : Number.isInteger(jakartaYear)
    ? jakartaYear
    : new Date().getFullYear();
  const seqRes = await executor.execute(sql`
    INSERT INTO booking_sequences (year, last_number)
    VALUES (${currentYear}, 1)
    ON CONFLICT (year) DO UPDATE SET last_number = booking_sequences.last_number + 1
    RETURNING last_number
  `);
  const seqNum = Number(seqRes.rows[0]?.last_number || 1);
  return `BK-${currentYear}-${String(seqNum).padStart(6, '0')}`;
}

/**
 * Calculates canonical closing status and booked value for a single lead
 */
export async function getLeadClosingSummary(leadId: string, executor: DbExecutor = db): Promise<{
  isClosedWon: boolean;
  closedWon: boolean;
  validBookingCount: number;
  bookedValue: number;
}> {
  const res = await executor.execute(sql`
    SELECT
      EXISTS (
        SELECT 1
        FROM bookings b
        WHERE b.lead_id = ${leadId}
          AND b.is_deleted = false
          AND b.status != 'CANCELLED'
      ) AS "isClosedWon",
      COALESCE(
        (
          SELECT SUM(b.booked_value)
          FROM bookings b
          WHERE b.lead_id = ${leadId}
            AND b.is_deleted = false
            AND b.status != 'CANCELLED'
        ),
        0
      )::numeric AS "bookedValue",
      (
        SELECT COUNT(*)::int
        FROM bookings b
        WHERE b.lead_id = ${leadId}
          AND b.is_deleted = false
          AND b.status != 'CANCELLED'
      ) AS "validBookingCount"
  `);

  const row = res.rows[0];
  const isClosedWon = Boolean(row?.isClosedWon);
  const bookedValue = Number(row?.bookedValue || 0);
  const validBookingCount = Number(row?.validBookingCount || 0);

  return {
    isClosedWon,
    closedWon: isClosedWon,
    validBookingCount,
    bookedValue,
  };
}

/**
 * Derives customer classification (NON_SALES vs PROSPECT vs NEW vs REPEAT)
 * > 1 valid bookings -> REPEAT
 * 1 valid booking -> NEW
 * 0 valid bookings, 0 active SALES leads, and (>= 1 CS ticket OR >= 1 non-sales lead) -> NON_SALES
 * Otherwise (0 valid bookings with active SALES lead or newly registered prospect) -> PROSPECT
 */
export async function getCustomerClassification(
  customerId: string,
  scope?: { excludePrivate?: boolean; ownerUserIdForPrivate?: string }
): Promise<'NEW' | 'REPEAT' | 'PROSPECT' | 'NON_SALES'> {
  const leadScopeSql = scope?.excludePrivate
    ? sql`l.origin_type != 'MARKETING_SELF_SOURCED'`
    : scope?.ownerUserIdForPrivate
    ? sql`(l.origin_type != 'MARKETING_SELF_SOURCED' OR COALESCE(l.assigned_to, l.created_by) = ${scope.ownerUserIdForPrivate})`
    : sql`TRUE`;

  const res = await db.execute(sql`
    SELECT
      (
        SELECT COUNT(*)::int
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE b.customer_id = ${customerId}
          AND b.is_deleted = false
          AND b.status != 'CANCELLED'
          AND l.is_deleted = false
          AND ${leadScopeSql}
      ) AS valid_bookings,
      (
        SELECT COUNT(*)::int
        FROM leads l
        JOIN services s ON l.service_id = s.id
        WHERE l.customer_id = ${customerId}
          AND l.is_deleted = false
          AND s.category = 'SALES'
          AND ${leadScopeSql}
      ) AS sales_leads,
      (
        SELECT COUNT(*)::int
        FROM leads l
        JOIN services s ON l.service_id = s.id
        WHERE l.customer_id = ${customerId}
          AND l.is_deleted = false
          AND s.category != 'SALES'
          AND ${leadScopeSql}
      ) AS non_sales_leads,
      (SELECT COUNT(*)::int FROM cs_tickets WHERE customer_id = ${customerId} AND is_deleted = false) AS cs_tickets
  `);
  const row = res.rows[0] as any;
  const count = Number(row?.valid_bookings || 0);
  const salesLeads = Number(row?.sales_leads || 0);
  const nonSalesLeads = Number(row?.non_sales_leads || 0);
  const csTicketsCount = Number(row?.cs_tickets || 0);

  if (count > 1) return 'REPEAT';
  if (count === 1) return 'NEW';
  if (salesLeads === 0 && (csTicketsCount > 0 || nonSalesLeads > 0)) {
    return 'NON_SALES';
  }
  return 'PROSPECT';
}

/**
 * Derives whether a specific booking transaction represents a NEW customer acquisition
 * or a REPEAT customer transaction based on prior valid bookings.
 */
export async function getBookingCustomerClassification(
  bookingId: string,
  customerId: string,
  bookingDate: string | Date,
  createdAt: string | Date,
  executor: DbExecutor = db,
  scope?: { isPrivateLead?: boolean; ownerUserId?: string | null }
): Promise<'NEW' | 'REPEAT'> {
  const dateStr = typeof bookingDate === 'string' ? bookingDate : bookingDate.toISOString().split('T')[0];
  const createdStr = typeof createdAt === 'string' ? createdAt : createdAt.toISOString();

  const privacyFilter = scope?.isPrivateLead
    ? scope?.ownerUserId
      ? sql`lp.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(lp.assigned_to, lp.created_by) = ${scope.ownerUserId}`
      : sql`lp.origin_type = 'MARKETING_SELF_SOURCED'`
    : sql`lp.origin_type != 'MARKETING_SELF_SOURCED'`;

  const res = await executor.execute(sql`
    SELECT COUNT(*)::int AS count
    FROM bookings b_prev
    JOIN leads lp ON b_prev.lead_id = lp.id
    WHERE b_prev.customer_id = ${customerId}
      AND b_prev.is_deleted = false
      AND b_prev.status != 'CANCELLED'
      AND lp.is_deleted = false
      AND ${privacyFilter}
      AND b_prev.id != ${bookingId}
      AND (
        b_prev.booking_date < ${dateStr}::date
        OR (b_prev.booking_date = ${dateStr}::date AND b_prev.created_at < ${createdStr}::timestamp with time zone)
      )
  `);
  const priorCount = Number(res.rows[0]?.count || 0);
  return priorCount === 0 ? 'NEW' : 'REPEAT';
}

/**
 * Synchronizes closing attribution summary columns on `leads` from valid non-cancelled bookings.
 * Guarantees 100% consistency between `bookings` (source of truth per unique transaction)
 * and `leads` summary columns.
 */
export async function syncLeadClosingAttribution(leadId: string, executor: DbExecutor = db): Promise<void> {
  // Lock parent lead row inside transaction to serialize attribution updates on the same lead
  const lockedLeadRes = await executor.execute(sql`
    SELECT id, registered_name AS "registeredName"
    FROM leads
    WHERE id = ${leadId}
    FOR UPDATE
  `);

  const validRes = await executor.execute(sql`
    SELECT
      b.closing_owner_id AS "closingOwnerId",
      b.closing_attribution_status AS "closingAttributionStatus",
      b.attribution_notes AS "attributionNotes",
      b.registered_name AS "registeredName"
    FROM bookings b
    WHERE b.lead_id = ${leadId}
      AND b.is_deleted = false
      AND b.status != 'CANCELLED'
    ORDER BY b.created_at DESC
    LIMIT 1
  `);

  if (validRes.rows.length === 0) {
    await executor
      .update(leads)
      .set({
        closingOwnerId: null,
        closingAttributionStatus: 'UNATTRIBUTED',
        attributionNotes: null,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, leadId));
    return;
  }

  const latest = validRes.rows[0] as any;
  const currentRegisteredName = (lockedLeadRes.rows[0] as any)?.registeredName || null;

  await executor
    .update(leads)
    .set({
      closingOwnerId: latest.closingOwnerId || null,
      closingAttributionStatus: latest.closingAttributionStatus || 'DIRECT',
      attributionNotes: latest.attributionNotes || null,
      registeredName: latest.registeredName || currentRegisteredName || null,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId));
}

