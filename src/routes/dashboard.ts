// src/routes/dashboard.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { sql } from 'drizzle-orm';
import { requireAuth, hasPermission } from '../middleware/auth.ts';

export const dashboardRouter = Router();

/**
 * GET /api/dashboard/stats
 * Single source of truth for role-based dashboard metrics directly from Cloud SQL.
 */
dashboardRouter.get('/api/dashboard/stats', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  const role = user.roleId;

  try {
    // 1. MANAGEMENT, SUPERVISOR, MASTER_ADMIN
    if (['MANAGEMENT', 'SUPERVISOR', 'MASTER_ADMIN'].includes(role)) {
      // Aggregate leads & closed won
      const leadsAggSql = sql.raw(`
        SELECT 
          COUNT(*)::int AS "totalLeads",
          COUNT(CASE WHEN l.stage IN ('PELUANG', 'PENAWARAN', 'NEGOSIASI') AND NOT EXISTS (
            SELECT 1 FROM bookings b 
            WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          ) THEN 1 END)::int AS "prospects",
          COUNT(CASE WHEN EXISTS (
            SELECT 1 FROM bookings b 
            WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          ) THEN 1 END)::int AS "closedWon",
          COUNT(CASE WHEN NOT EXISTS (
            SELECT 1 FROM bookings b 
            WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          ) THEN 1 END)::int AS "activeLeads"
        FROM leads l
        WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
      `);
      const leadsAggRes = await db.execute(leadsAggSql);
      const leadsData = leadsAggRes.rows[0] || { totalLeads: 0, prospects: 0, closedWon: 0, activeLeads: 0 };

      // Total valid Booked Value & Transaction count (strictly unique per valid public booking)
      const bvSql = sql.raw(`
        SELECT
          COUNT(*)::int AS "totalClosedTransactions",
          COALESCE(SUM(b.booked_value), 0)::numeric AS "totalBookedValue",
          COUNT(CASE WHEN b.closing_attribution_status = 'SPECIAL_PENDING' THEN 1 END)::int AS "pendingAttributionCount"
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE b.is_deleted = false AND b.status != 'CANCELLED'
          AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
      `);
      const bvRes = await db.execute(bvSql);
      const totalBookedValue = Number(bvRes.rows[0]?.totalBookedValue || 0);
      const totalClosedTransactions = Number(bvRes.rows[0]?.totalClosedTransactions || 0);
      const pendingAttributionCount = Number(bvRes.rows[0]?.pendingAttributionCount || 0);
      const averageDealValue = totalClosedTransactions > 0 ? Math.round(totalBookedValue / totalClosedTransactions) : 0;

      // Marketing Performance & Closing Attribution Breakdown (public/assigned data only; excludes private self-sourced)
      const marketingPerfRes = await db.execute(sql.raw(`
        SELECT
          u.id,
          u.name,
          u.job_title AS "jobTitle",
          u.department,
          COALESCE((
            SELECT COUNT(*)::int FROM leads l
            WHERE l.assigned_to = u.id AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
          ), 0)::int AS "totalLeads",
          COALESCE((
            SELECT COUNT(*)::int FROM leads l
            WHERE l.assigned_to = u.id AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
              AND NOT EXISTS (
                SELECT 1 FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
              )
          ), 0)::int AS "activeLeads",
          COALESCE((
            SELECT COUNT(DISTINCT b.id)::int FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.closing_owner_id = u.id AND b.is_deleted = false AND b.status != 'CANCELLED'
              AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
          ), 0)::int AS "totalClosing",
          COALESCE((
            SELECT SUM(b.booked_value)::numeric FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.closing_owner_id = u.id AND b.is_deleted = false AND b.status != 'CANCELLED'
              AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
          ), 0)::numeric AS "totalRevenue"
        FROM users u
        WHERE u.role_id = 'MARKETING' AND u.is_active = true
        ORDER BY "totalRevenue" DESC, "totalClosing" DESC, u.name ASC
      `));

      const marketingPerformance = (marketingPerfRes.rows as any[]).map((m) => {
        const tLeads = Number(m.totalLeads || 0);
        const tClosing = Number(m.totalClosing || 0);
        const tRevenue = Number(m.totalRevenue || 0);
        return {
          id: m.id,
          name: m.name,
          jobTitle: m.jobTitle || null,
          department: m.department || null,
          totalLeads: tLeads,
          activeLeads: Number(m.activeLeads || 0),
          totalClosing: tClosing,
          conversionRate: tLeads > 0 ? Number(((tClosing / tLeads) * 100).toFixed(1)) : 0,
          totalRevenue: tRevenue,
          averageDealValue: tClosing > 0 ? Math.round(tRevenue / tClosing) : 0,
        };
      });

      // Customer classification (NEW vs REPEAT based on valid public booking count)
      const custClassSql = sql.raw(`
        SELECT 
          COUNT(CASE WHEN valid_count = 1 THEN 1 END)::int AS "newCustomers",
          COUNT(CASE WHEN valid_count > 1 THEN 1 END)::int AS "repeatCustomers"
        FROM (
          SELECT b.customer_id, COUNT(*)::int AS valid_count
          FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.is_deleted = false AND b.status != 'CANCELLED'
            AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
          GROUP BY b.customer_id
        ) sub
      `);
      const custClassRes = await db.execute(custClassSql);
      const custData = custClassRes.rows[0] || { newCustomers: 0, repeatCustomers: 0 };

      // Pipeline summary (by stage)
      const pipelineSql = sql.raw(`
        SELECT ps.code, ps.name, ps.stage_order AS "stageOrder", COALESCE(cnt.count, 0)::int AS count
        FROM pipeline_stages ps
        LEFT JOIN (
          SELECT stage, COUNT(*)::int AS count
          FROM leads
          WHERE is_deleted = false AND origin_type != 'MARKETING_SELF_SOURCED'
          GROUP BY stage
        ) cnt ON ps.code = cnt.stage
        ORDER BY ps.stage_order ASC
      `);
      const pipelineRes = await db.execute(pipelineSql);

      // Source summary
      const sourceSql = sql.raw(`
        SELECT ls.id AS "sourceId", ls.code AS "sourceCode", ls.name AS source_name, COUNT(l.id)::int AS count
        FROM lead_sources ls
        LEFT JOIN leads l ON l.source_id = ls.id AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
        GROUP BY ls.id, ls.code, ls.name
        ORDER BY count DESC
      `);
      const sourceRes = await db.execute(sourceSql);

      const totalLeads = Number(leadsData.totalLeads || 0);
      const closedWon = Number(leadsData.closedWon || 0);
      const conversionRate = totalLeads > 0 ? Number(((closedWon / totalLeads) * 100).toFixed(1)) : 0;

      // Operational Oversight metrics specifically for SUPERVISOR
      let operationalOversight: Record<string, any> | undefined;
      if (role === 'SUPERVISOR') {
        const supAggRes = await db.execute(sql.raw(`
          SELECT
            COUNT(CASE WHEN l.assigned_to IS NULL THEN 1 END)::int AS "unassignedLeads",
            COUNT(CASE WHEN l.first_response_at IS NULL AND l.stage = 'LEAD' AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 <= 2 THEN 1 END)::int AS "slaOk",
            COUNT(CASE WHEN l.first_response_at IS NULL AND l.stage = 'LEAD' AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 > 2 AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 <= 4 THEN 1 END)::int AS "slaWarning",
            COUNT(CASE WHEN l.first_response_at IS NULL AND l.stage = 'LEAD' AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 > 4 THEN 1 END)::int AS "slaBreached"
          FROM leads l
          WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
        `));
        const supAgg = supAggRes.rows[0] || { unassignedLeads: 0, slaOk: 0, slaWarning: 0, slaBreached: 0 };

        const supFuRes = await db.execute(sql.raw(`
          SELECT
            COUNT(CASE WHEN (f.due_date AT TIME ZONE 'Asia/Jakarta')::date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN 1 END)::int AS "dueToday",
            COUNT(CASE WHEN (f.due_date AT TIME ZONE 'Asia/Jakarta')::date < (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN 1 END)::int AS "overdue"
          FROM follow_ups f
          JOIN leads l ON f.lead_id = l.id
          WHERE f.due_date IS NOT NULL AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
        `));
        const supFu = supFuRes.rows[0] || { dueToday: 0, overdue: 0 };

        const workloadRes = await db.execute(sql.raw(`
          SELECT
            u.id,
            u.name,
            u.job_title AS "jobTitle",
            u.department,
            COALESCE((
              SELECT COUNT(*)::int FROM leads l
              WHERE l.assigned_to = u.id AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
                AND NOT EXISTS (
                  SELECT 1 FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
                )
            ), 0)::int AS "activeLeads",
            COALESCE((
              SELECT COUNT(DISTINCT b.id)::int FROM bookings b
              JOIN leads l ON b.lead_id = l.id
              WHERE b.closing_owner_id = u.id AND b.is_deleted = false AND b.status != 'CANCELLED'
                AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
            ), 0)::int AS "closedWon",
            COALESCE((
              SELECT COUNT(*)::int FROM follow_ups f
              JOIN leads l ON f.lead_id = l.id
              WHERE f.user_id = u.id AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
                AND f.due_date IS NOT NULL
                AND (f.due_date AT TIME ZONE 'Asia/Jakarta')::date < (NOW() AT TIME ZONE 'Asia/Jakarta')::date
            ), 0)::int AS "overdueFollowUps"
          FROM users u
          WHERE u.role_id = 'MARKETING' AND u.is_active = true
          ORDER BY "activeLeads" DESC, u.name ASC
        `));

        operationalOversight = {
          unassignedLeads: Number(supAgg.unassignedLeads || 0),
          slaMonitoring: {
            ok: Number(supAgg.slaOk || 0),
            warning: Number(supAgg.slaWarning || 0),
            breached: Number(supAgg.slaBreached || 0),
          },
          followUpDueToday: Number(supFu.dueToday || 0),
          followUpOverdue: Number(supFu.overdue || 0),
          teamWorkload: workloadRes.rows,
        };
      }

      return res.json({
        role,
        data: {
          totalLeads,
          activeLeads: Number(leadsData.activeLeads || 0),
          prospects: Number(leadsData.prospects || 0),
          closedWon,
          totalClosedTransactions,
          conversionRate,
          totalBookedValue,
          averageDealValue,
          pendingAttributionCount,
          marketingPerformance,
          newCustomers: Number(custData.newCustomers || 0),
          repeatCustomers: Number(custData.repeatCustomers || 0),
          pipelineSummary: pipelineRes.rows,
          sourceSummary: sourceRes.rows,
          ...(operationalOversight ? { operationalOversight } : {}),
        },
      });
    }

    // 2. MARKETING
    if (role === 'MARKETING') {
      // Company/Assigned Leads KPIs (excludes private self-sourced leads)
      const myLeadsSql = sql`
        SELECT 
          COUNT(*)::int AS "myAssignedLeads",
          COUNT(CASE WHEN NOT EXISTS (
            SELECT 1 FROM bookings b 
            WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          ) THEN 1 END)::int AS "myActiveLeads"
        FROM leads l
        WHERE l.assigned_to = ${user.id} AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
      `;
      const myLeadsRes = await db.execute(myLeadsSql);
      const myLeads = myLeadsRes.rows[0] || { myAssignedLeads: 0, myActiveLeads: 0 };

      // My Closing & Booked Value on company/assigned leads strictly attributed via closing_owner_id
      const myBvSql = sql`
        SELECT
          COUNT(DISTINCT b.id)::int AS "myClosedWon",
          COALESCE(SUM(b.booked_value), 0)::numeric AS "myBookedValue"
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE b.closing_owner_id = ${user.id} AND b.is_deleted = false AND b.status != 'CANCELLED'
          AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
      `;
      const myBvRes = await db.execute(myBvSql);
      const myClosedWon = Number(myBvRes.rows[0]?.myClosedWon || 0);
      const myBookedValue = Number(myBvRes.rows[0]?.myBookedValue || 0);
      const myAverageDealValue = myClosedWon > 0 ? Math.round(myBookedValue / myClosedWon) : 0;

      // Personal Self-Sourced Private Leads & Closings (strictly isolated for this Marketing user)
      const myPrivateRes = await db.execute(sql`
        SELECT
          (
            SELECT COUNT(*)::int FROM leads l
            WHERE l.is_deleted = false
              AND l.origin_type = 'MARKETING_SELF_SOURCED'
              AND COALESCE(l.assigned_to, l.created_by) = ${user.id}
          ) AS "totalLeads",
          (
            SELECT COUNT(*)::int FROM leads l
            WHERE l.is_deleted = false
              AND l.origin_type = 'MARKETING_SELF_SOURCED'
              AND COALESCE(l.assigned_to, l.created_by) = ${user.id}
              AND NOT EXISTS (
                SELECT 1 FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
              )
          ) AS "activeLeads",
          (
            SELECT COUNT(DISTINCT b.id)::int FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.is_deleted = false AND b.status != 'CANCELLED'
              AND l.is_deleted = false
              AND l.origin_type = 'MARKETING_SELF_SOURCED'
              AND COALESCE(l.assigned_to, l.created_by) = ${user.id}
          ) AS "closedWon",
          (
            SELECT COALESCE(SUM(b.booked_value), 0)::numeric FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.is_deleted = false AND b.status != 'CANCELLED'
              AND l.is_deleted = false
              AND l.origin_type = 'MARKETING_SELF_SOURCED'
              AND COALESCE(l.assigned_to, l.created_by) = ${user.id}
          ) AS "bookedValue"
      `);
      const priv = myPrivateRes.rows[0] || {};
      const privTotalLeads = Number(priv.totalLeads || 0);
      const privActiveLeads = Number(priv.activeLeads || 0);
      const privClosedWon = Number(priv.closedWon || 0);
      const privBookedValue = Number(priv.bookedValue || 0);
      const privAvgDeal = privClosedWon > 0 ? Math.round(privBookedValue / privClosedWon) : 0;
      const privConvRate = privTotalLeads > 0 ? Number(((privClosedWon / privTotalLeads) * 100).toFixed(1)) : 0;

      // Follow-ups due today & overdue
      const followUpSql = sql`
        SELECT 
          COUNT(CASE WHEN (f.due_date AT TIME ZONE 'Asia/Jakarta')::date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN 1 END)::int AS "dueToday",
          COUNT(CASE WHEN (f.due_date AT TIME ZONE 'Asia/Jakarta')::date < (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN 1 END)::int AS "overdue"
        FROM follow_ups f
        JOIN leads l ON f.lead_id = l.id
        WHERE f.user_id = ${user.id} AND f.due_date IS NOT NULL AND l.is_deleted = false
      `;
      const fuRes = await db.execute(followUpSql);
      const fuData = fuRes.rows[0] || { dueToday: 0, overdue: 0 };

      // My Pipeline Summary (company/assigned leads)
      const myPipelineSql = sql`
        SELECT ps.code, ps.name, ps.stage_order AS "stageOrder", COALESCE(cnt.count, 0)::int AS count
        FROM pipeline_stages ps
        LEFT JOIN (
          SELECT stage, COUNT(*)::int AS count
          FROM leads
          WHERE assigned_to = ${user.id} AND is_deleted = false AND origin_type != 'MARKETING_SELF_SOURCED'
          GROUP BY stage
        ) cnt ON ps.code = cnt.stage
        ORDER BY ps.stage_order ASC
      `;
      const myPipelineRes = await db.execute(myPipelineSql);

      const assignedCount = Number(myLeads.myAssignedLeads || 0);
      const conversionRate = assignedCount > 0 ? Number(((myClosedWon / assignedCount) * 100).toFixed(1)) : 0;

      return res.json({
        role,
        data: {
          myAssignedLeads: assignedCount,
          myActiveLeads: Number(myLeads.myActiveLeads || 0),
          myClosedWon,
          myBookedValue,
          myAverageDealValue,
          conversionRate,
          followUpDueToday: Number(fuData.dueToday || 0),
          followUpOverdue: Number(fuData.overdue || 0),
          pipelineSummary: myPipelineRes.rows,
          personalSelfSourced: {
            totalLeads: privTotalLeads,
            activeLeads: privActiveLeads,
            closedWon: privClosedWon,
            bookedValue: privBookedValue,
            averageDealValue: privAvgDeal,
            conversionRate: privConvRate,
          },
        },
      });
    }

    // 3. ADMIN LEADS
    if (role === 'ADMIN_LEADS') {
      const adminAggSql = sql.raw(`
        SELECT 
          COUNT(*)::int AS "totalLeads",
          COUNT(CASE WHEN l.assigned_to IS NULL THEN 1 END)::int AS "unassignedLeads",
          COUNT(CASE WHEN l.assigned_to IS NOT NULL THEN 1 END)::int AS "assignedLeads"
        FROM leads l
        WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
      `);
      const adminAggRes = await db.execute(adminAggSql);
      const adminData = adminAggRes.rows[0] || { totalLeads: 0, unassignedLeads: 0, assignedLeads: 0 };

      // SLA breakdown (consistent with Supervisor & /api/leads sla_status)
      const slaSql = sql.raw(`
        SELECT 
          COUNT(CASE WHEN EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 <= 2 THEN 1 END)::int AS "slaOk",
          COUNT(CASE WHEN EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 > 2 AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 <= 4 THEN 1 END)::int AS "slaWarning",
          COUNT(CASE WHEN EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 > 4 THEN 1 END)::int AS "slaBreached"
        FROM leads l
        WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED' AND l.first_response_at IS NULL AND l.stage = 'LEAD'
      `);
      const slaRes = await db.execute(slaSql);
      const slaData = slaRes.rows[0] || { slaOk: 0, slaWarning: 0, slaBreached: 0 };

      // Recent unassigned leads
      const unassignedListSql = sql.raw(`
        SELECT 
          l.id, l.lead_number AS "leadNumber", l.customer_id AS "customerId", l.need_description AS "needDescription", l.created_at AS "createdAt",
          c.contact_name AS "customerName", c.company_name AS "customerCompany", c.whatsapp AS "customerWhatsapp",
          s.name AS "serviceName"
        FROM leads l
        JOIN customers c ON l.customer_id = c.id
        JOIN services s ON l.service_id = s.id
        WHERE l.assigned_to IS NULL AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
        ORDER BY l.created_at DESC
        LIMIT 5
      `);
      const unassignedListRes = await db.execute(unassignedListSql);

      return res.json({
        role,
        data: {
          totalLeads: Number(adminData.totalLeads || 0),
          unassignedLeads: Number(adminData.unassignedLeads || 0),
          assignedLeads: Number(adminData.assignedLeads || 0),
          slaMonitoring: {
            ok: Number(slaData.slaOk || 0),
            warning: Number(slaData.slaWarning || 0),
            breached: Number(slaData.slaBreached || 0),
          },
          recentUnassigned: unassignedListRes.rows,
        },
      });
    }

    // 4. CUSTOMER SERVICE
    if (role === 'CUSTOMER_SERVICE') {
      const csAggSql = sql.raw(`
        SELECT 
          COUNT(*)::int AS "totalTickets",
          COUNT(CASE WHEN status = 'NEW' THEN 1 END)::int AS "newTickets",
          COUNT(CASE WHEN status = 'ASSIGNED' THEN 1 END)::int AS "assignedTickets",
          COUNT(CASE WHEN status = 'IN_PROGRESS' THEN 1 END)::int AS "inProgressTickets",
          COUNT(CASE WHEN status = 'RESOLVED' THEN 1 END)::int AS "resolvedTickets",
          COUNT(CASE WHEN status = 'CLOSED' THEN 1 END)::int AS "closedTickets"
        FROM cs_tickets
        WHERE is_deleted = false
      `);
      const csAggRes = await db.execute(csAggSql);
      const csData = csAggRes.rows[0] || { totalTickets: 0, newTickets: 0, assignedTickets: 0, inProgressTickets: 0, resolvedTickets: 0, closedTickets: 0 };

      // Category breakdown
      const catSql = sql.raw(`
        SELECT category, COUNT(*)::int AS count
        FROM cs_tickets
        WHERE is_deleted = false
        GROUP BY category
        ORDER BY count DESC
      `);
      const catRes = await db.execute(catSql);

      // Recent tickets
      const recentSql = sql.raw(`
        SELECT 
          t.id, t.ticket_number AS "ticketNumber", t.category, t.subject, t.status, t.priority, t.created_at AS "createdAt",
          c.contact_name AS "customerName", c.company_name AS "customerCompany",
          s.name AS "serviceName"
        FROM cs_tickets t
        JOIN customers c ON t.customer_id = c.id
        JOIN services s ON t.service_id = s.id
        WHERE t.is_deleted = false
        ORDER BY t.created_at DESC
        LIMIT 5
      `);
      const recentRes = await db.execute(recentSql);

      return res.json({
        role,
        data: {
          totalTickets: Number(csData.totalTickets || 0),
          newTickets: Number(csData.newTickets || 0),
          assignedTickets: Number(csData.assignedTickets || 0),
          inProgressTickets: Number(csData.inProgressTickets || 0),
          resolvedTickets: Number(csData.resolvedTickets || 0),
          closedTickets: Number(csData.closedTickets || 0),
          categorySummary: catRes.rows,
          recentTickets: recentRes.rows,
        },
      });
    }

    return res.status(400).json({ error: 'Role not supported for dashboard' });
  } catch (err: any) {
    console.error('Error fetching dashboard stats:', err);
    return res.status(500).json({ error: 'Gagal memuat statistik dashboard.' });
  }
});
