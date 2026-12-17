// src/routes/ai.ts
import { Router, Request, Response } from 'express';
import { ThinkingLevel } from '@google/genai';
import { sql, eq, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  leads,
  customers,
  services,
  leadSources,
  users,
  csTickets,
} from '../db/schema.ts';
import { requireAuth, hasPermission } from '../middleware/auth.ts';
import { isValidUuid } from '../lib/validation.ts';
import { generateGeminiText, mapGeminiError } from '../lib/gemini.ts';
import {
  formatRoleLabel,
  formatPipelineStage,
  formatServiceCode,
  formatCSCategory,
  formatCSStatus,
  formatPriority,
  formatOriginType,
  formatCustomerType,
} from '../lib/labels.ts';
import type { AuthenticatedUser } from '../types/auth.ts';

export const aiRouter = Router();

interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

function formatJakartaDate(dateInput?: unknown): string {
  if (!dateInput) return '-';
  if (typeof dateInput !== 'string' && typeof dateInput !== 'number' && !(dateInput instanceof Date)) {
    return '-';
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatCurrencyIdr(value: unknown): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return 'Rp 0';
  return `Rp ${num.toLocaleString('id-ID')}`;
}

function buildWhatsappUrl(rawWhatsapp?: string | null, message?: string): string | null {
  if (!rawWhatsapp) return null;
  const digits = rawWhatsapp.replace(/\D/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  const base = `https://wa.me/${normalized}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

function getRoleScopeMetadata(user: AuthenticatedUser): {
  scopeLabel: string;
  allowedModules: string[];
  restrictedModules: string[];
  guidance: string;
} {
  switch (user.roleId) {
    case 'MARKETING':
      return {
        scopeLabel: 'Data Lead & Pelanggan yang Ditugaskan kepada Anda',
        allowedModules: [
          'Prospek lead yang ditugaskan kepada Anda (assignedTo = Anda)',
          'Riwayat tindak lanjut (follow-up) & jadwal tenggat Anda',
          'Booking yang terhubung dengan lead atau buatan Anda',
          'Pelanggan dalam cakupan prospek & booking Anda',
        ],
        restrictedModules: [
          'Lead atau omzet milik marketer lain',
          'Antrean lead yang belum ditugaskan ke Anda',
          'Tiket Customer Service & komplain operasional',
          'Manajemen pengguna & pengaturan master data sistem',
        ],
        guidance:
          'Bantu pengguna memprioritaskan follow-up hari ini, menyusun strategi negosiasi/penawaran, dan merangkum prospek milik mereka sendiri.',
      };
    case 'CUSTOMER_SERVICE':
      return {
        scopeLabel: 'Tiket Layanan Pelanggan (CS) & Pelanggan Terkait',
        allowedModules: [
          'Daftar dan status seluruh tiket Customer Service (Baru, Ditugaskan, Diproses, Selesai, Ditutup)',
          'Kategori komplain, kehilangan barang, informasi jadwal AKAP & Hiba Bandara',
          'Profil pelanggan terkait tiket CS',
        ],
        restrictedModules: [
          'Data prospek lead penjualan (Sales Pipeline)',
          'Nilai kontrak, omzet booking, dan tagihan komersial',
          'Beban kerja tim marketing & manajemen akun staf',
        ],
        guidance:
          'Bantu petugas CS memprioritaskan tiket mendesak/komplain, menyarankan langkah eskalasi, dan merangkum status penanganan tiket.',
      };
    case 'ADMIN_LEADS':
      return {
        scopeLabel: 'Antrean Lead Masuk, Atribusi Sumber & Penugasan Marketer',
        allowedModules: [
          'Seluruh daftar lead masuk dan status penugasannya',
          'Antrean lead baru yang belum ditugaskan ke marketer',
          'SLA respon awal lead dan beban lead aktif per marketer',
          'Data pelanggan & sumber lead',
        ],
        restrictedModules: [
          'Tiket Customer Service',
          'Detail pembayaran/tagihan booking',
          'Manajemen akun pengguna sistem',
        ],
        guidance:
          'Bantu Admin Leads mengidentifikasi lead belum ditugaskan yang kritis SLA-nya dan merekomendasikan distribusi ke marketer dengan beban lebih ringan.',
      };
    case 'SUPERVISOR':
      return {
        scopeLabel: 'Pengawasan Tim Marketing, SLA Respon, Follow-up & Kualitas Closing',
        allowedModules: [
          'Seluruh lead, status SLA respon awal, dan keterlambatan tindak lanjut',
          'Beban kerja serta konversi per marketer',
          'Seluruh booking termasuk yang dibatalkan (void)',
          'Ringkasan pelanggan',
        ],
        restrictedModules: [
          'Tiket Customer Service (kecuali jika diberi izin CS)',
          'Pengaturan akun pengguna Master Admin',
        ],
        guidance:
          'Bantu Supervisor mendeteksi bottleneck pipeline, keterlambatan follow-up tim, pembatalan booking, dan menyeimbangkan beban kerja marketer.',
      };
    case 'MANAGEMENT':
      return {
        scopeLabel: 'Ringkasan Eksekutif Komersial, Omzet & Layanan Pelanggan',
        allowedModules: [
          'KPI komersial keseluruhan (Total Lead, Prospek, Closing Berhasil, Tingkat Konversi)',
          'Total nilai booking terkonfirmasi (Booked Value) & distribusi layanan',
          'Klasifikasi pelanggan Baru vs Berulang serta performa sumber lead',
          'Ringkasan tiket Customer Service',
        ],
        restrictedModules: [
          'Perubahan pengaturan akun atau kata sandi staf (hanya Master Admin)',
        ],
        guidance:
          'Bantu Manajemen membaca tren konversi, kontribusi sumber lead/layanan, dan risiko layanan pelanggan secara strategis dan ringkas.',
      };
    case 'MASTER_ADMIN':
    default:
      return {
        scopeLabel: 'Akses Penuh Operasional, Komersial, CS & Administrasi Sistem',
        allowedModules: [
          'Seluruh modul komersial (Lead, Pipeline, Pelanggan, Booking & Pembayaran)',
          'Seluruh modul Customer Service (Tiket & Resolusi)',
          'Antrean persetujuan pendaftar akun baru & tata kelola pengguna',
        ],
        restrictedModules: [],
        guidance:
          'Berikan ringkasan lintas divisi yang akurat, soroti antrean pending approval akun bila ada, serta risiko SLA atau tiket mendesak.',
      };
  }
}

async function buildScopedAiContext(user: AuthenticatedUser): Promise<string> {
  const sections: string[] = [];
  const canViewAllLeads = hasPermission(user, 'lead:view_all');
  const canViewAssignedLeads = hasPermission(user, 'lead:view_assigned');
  const canViewAllBookings = hasPermission(user, 'booking:view_all');
  const canViewOwnBookings = hasPermission(user, 'booking:view_own');
  const canManageCs = hasPermission(user, 'cs:manage');
  const isSystemAdmin = hasPermission(user, 'system:admin');

  // 1. Leads Scope
  if (canViewAllLeads || canViewAssignedLeads) {
    const scopeFilter = canViewAllLeads
      ? sql`l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'`
      : sql`l.is_deleted = false AND (l.assigned_to = ${user.id} OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id}))`;

    const summaryRes = await db.execute(sql`
      SELECT
        COUNT(*)::int AS "totalLeads",
        COUNT(CASE WHEN l.assigned_to IS NULL THEN 1 END)::int AS "unassignedCount",
        COUNT(CASE WHEN l.stage = 'LEAD' THEN 1 END)::int AS "stageLead",
        COUNT(CASE WHEN l.stage = 'PELUANG' THEN 1 END)::int AS "stagePeluang",
        COUNT(CASE WHEN l.stage = 'PENAWARAN' THEN 1 END)::int AS "stagePenawaran",
        COUNT(CASE WHEN l.stage = 'NEGOSIASI' THEN 1 END)::int AS "stageNegosiasi",
        COUNT(CASE WHEN EXISTS (
          SELECT 1 FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
        ) THEN 1 END)::int AS "closedWonCount",
        COUNT(CASE WHEN l.first_response_at IS NULL AND l.stage = 'LEAD'
          AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 > 4
          THEN 1 END)::int AS "slaOverdueCount",
        COUNT(CASE WHEN l.first_response_at IS NULL AND l.stage = 'LEAD'
          AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 > 2
          AND EXTRACT(EPOCH FROM (NOW() - COALESCE(l.assigned_at, l.created_at)))/3600 <= 4
          THEN 1 END)::int AS "slaDueSoonCount"
      FROM leads l
      WHERE ${scopeFilter}
    `);
    const s = summaryRes.rows[0] || {};

    sections.push(
      `[RINGKASAN LEAD (${canViewAllLeads ? 'SEMUA LEAD' : 'KHUSUS LEAD ANDA'})]\n` +
        `- Total Lead: ${Number(s.totalLeads || 0)} | Belum Ditugaskan: ${Number(s.unassignedCount || 0)} | Closing Berhasil: ${Number(s.closedWonCount || 0)}\n` +
        `- Tahap Pipeline (Aktif/Belum Closing): Lead=${Number(s.stageLead || 0)}, Peluang=${Number(s.stagePeluang || 0)}, Penawaran=${Number(s.stagePenawaran || 0)}, Negosiasi=${Number(s.stageNegosiasi || 0)}\n` +
        `- SLA Respon Awal: Melewati Batas (>4 jam)=${Number(s.slaOverdueCount || 0)}, Mendekati Batas (2-4 jam)=${Number(s.slaDueSoonCount || 0)}`
    );

    const recentLeadsRes = await db.execute(sql`
      SELECT
        l.lead_number AS "leadNumber",
        c.contact_name AS "customerName",
        c.company_name AS "customerCompany",
        srv.code AS "serviceCode",
        srv.name AS "serviceName",
        l.stage,
        l.priority,
        l.budget,
        l.service_date AS "serviceDate",
        l.first_response_at AS "firstResponseAt",
        l.assigned_at AS "assignedAt",
        l.created_at AS "createdAt",
        u_assignee.name AS "assigneeName",
        EXISTS (
          SELECT 1 FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
        ) AS "isClosedWon"
      FROM leads l
      JOIN customers c ON l.customer_id = c.id
      JOIN services srv ON l.service_id = srv.id
      LEFT JOIN users u_assignee ON l.assigned_to = u_assignee.id
      WHERE ${scopeFilter}
      ORDER BY
        CASE WHEN l.first_response_at IS NULL AND l.stage = 'LEAD' THEN 0 ELSE 1 END,
        CASE l.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
        l.updated_at DESC
      LIMIT 15
    `);

    if (recentLeadsRes.rows.length > 0) {
      const lines = recentLeadsRes.rows.map((r: any) => {
        const statusLabel = r.isClosedWon ? 'Closing Berhasil' : formatPipelineStage(r.stage);
        const slaNote = r.firstResponseAt ? 'Sudah Direspon' : 'Belum Direspon';
        const companyPart = r.customerCompany ? ` (${r.customerCompany})` : '';
        const assigneePart = canViewAllLeads ? ` | PIC: ${r.assigneeName || 'Belum Ditugaskan'}` : '';
        const budgetPart = r.budget ? ` | Estimasi: ${formatCurrencyIdr(r.budget)}` : '';
        return `  • ${r.leadNumber || '-'} | ${r.customerName}${companyPart} | ${formatServiceCode(r.serviceCode, r.serviceName)} | Status: ${statusLabel} | Prioritas: ${formatPriority(r.priority)} | ${slaNote}${assigneePart}${budgetPart}`;
      });
      sections.push(`[DAFTAR LEAD PRIORITAS / TERBARU (maks 15)]\n${lines.join('\n')}`);
    }

    // Follow-up deadlines scoped
    const followUpFilter = canViewAllLeads
      ? sql`l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED' AND f.due_date IS NOT NULL`
      : sql`l.is_deleted = false AND (l.assigned_to = ${user.id} OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})) AND f.due_date IS NOT NULL`;

    const dueRes = await db.execute(sql`
      SELECT
        l.lead_number AS "leadNumber",
        c.contact_name AS "customerName",
        f.next_action AS "nextAction",
        f.due_date AS "dueDate",
        u.name AS "picName"
      FROM follow_ups f
      JOIN leads l ON f.lead_id = l.id
      JOIN customers c ON l.customer_id = c.id
      JOIN users u ON f.user_id = u.id
      WHERE ${followUpFilter}
      ORDER BY f.due_date ASC
      LIMIT 10
    `);

    if (dueRes.rows.length > 0) {
      const fuLines = dueRes.rows.map((r: any) => {
        const picPart = canViewAllLeads ? ` (${r.picName})` : '';
        return `  • ${r.leadNumber || '-'} (${r.customerName}${picPart}): ${r.nextAction || 'Tindak lanjut'} — Target: ${formatJakartaDate(r.dueDate)}`;
      });
      sections.push(`[JADWAL TINDAK LANJUT (FOLLOW-UP)]\n${fuLines.join('\n')}`);
    }

    // Marketer workload for Admin Leads / Supervisor / Management / Master Admin
    if (canViewAllLeads && ['ADMIN_LEADS', 'SUPERVISOR', 'MANAGEMENT', 'MASTER_ADMIN'].includes(user.roleId)) {
      const workloadRes = await db.execute(sql`
        SELECT
          u.name,
          COUNT(CASE WHEN l.id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          ) THEN 1 END)::int AS "activeLeads",
          COUNT(CASE WHEN l.id IS NOT NULL AND EXISTS (
            SELECT 1 FROM bookings b WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          ) THEN 1 END)::int AS "closedWon"
        FROM users u
        LEFT JOIN leads l ON l.assigned_to = u.id AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
        WHERE u.role_id = 'MARKETING' AND u.is_active = true
        GROUP BY u.id, u.name
        ORDER BY "activeLeads" ASC, u.name ASC
      `);
      if (workloadRes.rows.length > 0) {
        const wLines = workloadRes.rows.map(
          (w: any) => `  • ${w.name}: ${Number(w.activeLeads || 0)} lead aktif, ${Number(w.closedWon || 0)} closing`
        );
        sections.push(`[BEBAN KERJA TIM MARKETING]\n${wLines.join('\n')}`);
      }

      const custClassRes = await db.execute(sql`
        SELECT
          COUNT(CASE WHEN classification = 'NEW' THEN 1 END)::int AS "newCustomers",
          COUNT(CASE WHEN classification = 'REPEAT' THEN 1 END)::int AS "repeatCustomers",
          COUNT(CASE WHEN classification = 'PROSPECT' THEN 1 END)::int AS "prospectCustomers",
          COUNT(CASE WHEN classification = 'NON_SALES' THEN 1 END)::int AS "nonSalesCustomers"
        FROM (
          SELECT
            CASE
              WHEN COALESCE(bc.booking_count, 0) > 1 THEN 'REPEAT'
              WHEN COALESCE(bc.booking_count, 0) = 1 THEN 'NEW'
              WHEN COALESCE(lc.sales_lead_count, 0) = 0
                AND (COALESCE(tc.cs_ticket_count, 0) > 0 OR COALESCE(lc.non_sales_lead_count, 0) > 0)
              THEN 'NON_SALES'
              ELSE 'PROSPECT'
            END AS classification
          FROM customers c
          LEFT JOIN (
            SELECT
              l.customer_id,
              COUNT(CASE WHEN s.category = 'SALES' THEN 1 END)::int AS sales_lead_count,
              COUNT(CASE WHEN s.category != 'SALES' THEN 1 END)::int AS non_sales_lead_count
            FROM leads l
            JOIN services s ON l.service_id = s.id
            WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
            GROUP BY l.customer_id
          ) lc ON lc.customer_id = c.id
          LEFT JOIN (
            SELECT customer_id, COUNT(*)::int AS cs_ticket_count
            FROM cs_tickets
            WHERE is_deleted = false
            GROUP BY customer_id
          ) tc ON tc.customer_id = c.id
          LEFT JOIN (
            SELECT b.customer_id, COUNT(*)::int AS booking_count
            FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.is_deleted = false AND b.status != 'CANCELLED'
              AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
            GROUP BY b.customer_id
          ) bc ON bc.customer_id = c.id
          WHERE c.is_deleted = false
            AND NOT (
              EXISTS (SELECT 1 FROM leads lp WHERE lp.customer_id = c.id AND lp.is_deleted = false AND lp.origin_type = 'MARKETING_SELF_SOURCED')
              AND NOT EXISTS (SELECT 1 FROM leads lpub WHERE lpub.customer_id = c.id AND lpub.is_deleted = false AND lpub.origin_type != 'MARKETING_SELF_SOURCED')
              AND NOT EXISTS (SELECT 1 FROM cs_tickets t WHERE t.customer_id = c.id AND t.is_deleted = false)
            )
        ) sub
      `);
      const cc = custClassRes.rows[0] || {};
      sections.push(
        `[RINGKASAN KLASIFIKASI PELANGGAN]\n` +
          `- Pelanggan Baru: ${Number(cc.newCustomers || 0)} | Pelanggan Berulang: ${Number(cc.repeatCustomers || 0)} | Prospek: ${Number(cc.prospectCustomers || 0)} | Non-Sales (CS/Lain-lain): ${Number(cc.nonSalesCustomers || 0)}`
      );
    }
  }

  // 2. Bookings & Revenue Scope
  if (canViewAllBookings || canViewOwnBookings) {
    const bookingScope = canViewAllBookings
      ? sql`b.is_deleted = false AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'`
      : sql`b.is_deleted = false AND l.is_deleted = false AND (
          (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
          OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND (b.closing_owner_id = ${user.id} OR l.assigned_to = ${user.id} OR b.created_by = ${user.id}))
        )`;

    const bkAggRes = await db.execute(sql`
      SELECT
        COUNT(CASE WHEN b.status != 'CANCELLED' THEN 1 END)::int AS "validBookings",
        COUNT(CASE WHEN b.status = 'CANCELLED' THEN 1 END)::int AS "cancelledBookings",
        COALESCE(SUM(CASE WHEN b.status != 'CANCELLED' THEN b.booked_value ELSE 0 END), 0)::numeric AS "totalBookedValue",
        COUNT(CASE WHEN b.status != 'CANCELLED' AND b.invoice_status = 'UNPAID' THEN 1 END)::int AS "unpaidCount"
      FROM bookings b
      JOIN leads l ON b.lead_id = l.id
      WHERE ${bookingScope}
    `);
    const bk = bkAggRes.rows[0] || {};

    sections.push(
      `[RINGKASAN BOOKING (${canViewAllBookings ? 'SELURUH TRANSAKSI' : 'CAKUPAN ANDA'})]\n` +
        `- Booking Valid: ${Number(bk.validBookings || 0)} | Dibatalkan: ${Number(bk.cancelledBookings || 0)} | Belum Lunas (Unpaid): ${Number(bk.unpaidCount || 0)}\n` +
        `- Total Nilai Booking Valid: ${formatCurrencyIdr(bk.totalBookedValue)}`
    );

    const recentBookingsRes = await db.execute(sql`
      SELECT
        b.booking_number AS "bookingNumber",
        c.contact_name AS "customerName",
        srv.code AS "serviceCode",
        srv.name AS "serviceName",
        b.booked_value AS "bookedValue",
        b.status,
        b.invoice_status AS "invoiceStatus",
        b.service_date AS "serviceDate"
      FROM bookings b
      JOIN leads l ON b.lead_id = l.id
      JOIN customers c ON b.customer_id = c.id
      JOIN services srv ON b.service_id = srv.id
      WHERE ${bookingScope}
      ORDER BY b.created_at DESC
      LIMIT 8
    `);

    if (recentBookingsRes.rows.length > 0) {
      const bLines = recentBookingsRes.rows.map(
        (b: any) =>
          `  • ${b.bookingNumber} | ${b.customerName} | ${formatServiceCode(b.serviceCode, b.serviceName)} | ${formatCurrencyIdr(b.bookedValue)} | Status: ${b.status} | Pembayaran: ${b.invoiceStatus || '-'} | Tgl Layanan: ${formatJakartaDate(b.serviceDate)}`
      );
      sections.push(`[BOOKING TERBARU (maks 8)]\n${bLines.join('\n')}`);
    }
  }

  // 3. Customer Service Scope
  if (canManageCs) {
    const csAggRes = await db.execute(sql`
      SELECT
        COUNT(*)::int AS "totalTickets",
        COUNT(CASE WHEN status = 'NEW' THEN 1 END)::int AS "newCount",
        COUNT(CASE WHEN status IN ('ASSIGNED', 'IN_PROGRESS') THEN 1 END)::int AS "activeCount",
        COUNT(CASE WHEN status = 'RESOLVED' THEN 1 END)::int AS "resolvedCount",
        COUNT(CASE WHEN status = 'CLOSED' THEN 1 END)::int AS "closedCount",
        COUNT(CASE WHEN priority IN ('URGENT', 'HIGH') AND status NOT IN ('RESOLVED', 'CLOSED') THEN 1 END)::int AS "highUrgentOpen"
      FROM cs_tickets
      WHERE is_deleted = false
    `);
    const cs = csAggRes.rows[0] || {};

    sections.push(
      `[RINGKASAN TIKET CUSTOMER SERVICE]\n` +
        `- Total Tiket: ${Number(cs.totalTickets || 0)} | Baru: ${Number(cs.newCount || 0)} | Diproses/Ditugaskan: ${Number(cs.activeCount || 0)} | Selesai: ${Number(cs.resolvedCount || 0)} | Ditutup: ${Number(cs.closedCount || 0)}\n` +
        `- Tiket Terbuka Prioritas Tinggi/Mendesak: ${Number(cs.highUrgentOpen || 0)}`
    );

    const openTicketsRes = await db.execute(sql`
      SELECT
        t.ticket_number AS "ticketNumber",
        t.category,
        t.subject,
        t.status,
        t.priority,
        c.contact_name AS "customerName",
        c.company_name AS "customerCompany",
        srv.code AS "serviceCode",
        srv.name AS "serviceName",
        u.name AS "assignedToName",
        t.created_at AS "createdAt"
      FROM cs_tickets t
      JOIN customers c ON t.customer_id = c.id
      JOIN services srv ON t.service_id = srv.id
      LEFT JOIN users u ON t.assigned_to = u.id
      WHERE t.is_deleted = false
      ORDER BY
        CASE WHEN t.status IN ('RESOLVED', 'CLOSED') THEN 1 ELSE 0 END,
        CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
        t.created_at DESC
      LIMIT 15
    `);

    if (openTicketsRes.rows.length > 0) {
      const tLines = openTicketsRes.rows.map((t: any) => {
        const comp = t.customerCompany ? ` (${t.customerCompany})` : '';
        return `  • ${t.ticketNumber} | ${t.customerName}${comp} | ${formatServiceCode(t.serviceCode, t.serviceName)} (${formatCSCategory(t.category)}) | "${t.subject}" | Status: ${formatCSStatus(t.status)} | Prioritas: ${formatPriority(t.priority)} | PIC: ${t.assignedToName || 'Belum Ditugaskan'}`;
      });
      sections.push(`[DAFTAR TIKET CS (maks 15)]\n${tLines.join('\n')}`);
    }
  }

  // 4. Master Admin Pending Approvals Scope
  if (isSystemAdmin) {
    const pendingRes = await db.execute(sql`
      SELECT COUNT(*)::int AS count FROM users WHERE registration_status = 'PENDING'
    `);
    const pendingCount = Number(pendingRes.rows[0]?.count || 0);
    sections.push(`[ADMINISTRASI SISTEM]\n- Pendaftaran Akun Menunggu Persetujuan Master Admin: ${pendingCount}`);
  }

  return sections.join('\n\n');
}

/**
 * POST /api/ai/chat
 * Role-scoped conversational assistant for HIBA LOS users.
 */
aiRouter.post('/api/ai/chat', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMessage) {
      return res.status(400).json({
        error: 'Pesan pertanyaan tidak boleh kosong.',
        code: 'EMPTY_MESSAGE',
      });
    }
    if (rawMessage.length > 2000) {
      return res.status(400).json({
        error: 'Pesan terlalu panjang (maksimal 2000 karakter).',
        code: 'MESSAGE_TOO_LONG',
      });
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const safeHistory: ChatTurnInput[] = [];
    for (const item of rawHistory.slice(-12)) {
      if (
        item &&
        (item.role === 'user' || item.role === 'model') &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0
      ) {
        safeHistory.push({
          role: item.role,
          text: item.text.trim().slice(0, 2000),
        });
      }
    }

    const scopeMeta = getRoleScopeMetadata(user);
    const contextSnapshot = await buildScopedAiContext(user);
    const todayWib = new Date().toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const systemInstruction = [
      `Anda adalah Asisten Cerdas HIBA LOS (sistem operasional penjualan & layanan pelanggan PT Hiba Utama — Carter Wisata, Antar-Jemput Karyawan, Hibarent, Hiba Logistik, Hibaindo Armada Motor, AKAP, dan Hiba Bandara).`,
      `IDENTITAS PENGGUNA SAAT INI: Nama="${user.name}", Peran="${formatRoleLabel(user.roleId)}".`,
      `TANGGAL HARI INI (WIB): ${todayWib}.`,
      `CAKUPAN DATA YANG BOLEH DIAKSES PERAN INI (${scopeMeta.scopeLabel}):`,
      ...scopeMeta.allowedModules.map((m) => `- BOLEH: ${m}`),
      ...(scopeMeta.restrictedModules.length > 0
        ? [
            `BATASAN AKSES KETAT:`,
            ...scopeMeta.restrictedModules.map((r) => `- DILARANG MEMBOCORKAN / MENGAKSES: ${r}`),
          ]
        : []),
      `ARAHAN PERAN: ${scopeMeta.guidance}`,
      `ATURAN KERJA:`,
      `1. Jawab selalu dalam Bahasa Indonesia yang jelas, rapi, langsung ke inti, dan profesional.`,
      `2. Gunakan HANYA data nyata di blok DATA TEROTORISASI di bawah ini untuk menyebut ID (HG-YYYY-XXXXXX, BK-YYYY-XXXXXX, CS-YYYY-XXXXXX), angka, nama pelanggan, atau nominal rupiah. Jangan mengarang angka atau data yang tidak tercantum.`,
      `3. Jika pengguna menanyakan data di luar hak akses perannya (atau data yang memang tidak dimuat dalam konteks terotorisasi), tolak dengan sopan dan jelaskan cakupan akses perannya.`,
      `4. Gunakan format poin-poin singkat yang mudah dibaca. Jangan membungkus seluruh jawaban dalam blok kode markdown.`,
      ``,
      `=== DATA TEROTORISASI DARI SISTEM ===`,
      contextSnapshot || '(Belum ada data dalam cakupan akses Anda saat ini.)',
    ].join('\n');

    const contents = [
      ...safeHistory.map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text }],
      })),
      {
        role: 'user' as const,
        parts: [{ text: rawMessage }],
      },
    ];

    const reply = await generateGeminiText({
      systemInstruction,
      contents,
      thinkingLevel: ThinkingLevel.LOW,
    });

    return res.json({
      reply,
      roleScopeLabel: scopeMeta.scopeLabel,
    });
  } catch (err: any) {
    console.error('POST /api/ai/chat error:', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({
      error: mapped.error,
      code: mapped.code,
    });
  }
});

/**
 * POST /api/ai/draft-message
 * Generates a role-authorized, context-grounded communication draft for a specific Lead or CS Ticket.
 */
aiRouter.post('/api/ai/draft-message', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const targetType = req.body?.targetType;
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
    const channel = typeof req.body?.channel === 'string' ? req.body.channel.trim().toUpperCase() : 'WHATSAPP';
    const scenario = typeof req.body?.scenario === 'string' ? req.body.scenario.trim().toUpperCase() : 'FOLLOW_UP';
    const tone = typeof req.body?.tone === 'string' ? req.body.tone.trim().toUpperCase() : 'FRIENDLY';
    const customInstruction =
      typeof req.body?.customInstruction === 'string'
        ? req.body.customInstruction.trim().slice(0, 400)
        : '';

    if (targetType !== 'lead' && targetType !== 'cs_ticket') {
      return res.status(400).json({
        error: 'targetType harus bernilai "lead" atau "cs_ticket".',
        code: 'INVALID_TARGET_TYPE',
      });
    }

    if (!isValidUuid(targetId)) {
      return res.status(400).json({
        error: 'ID target tidak valid.',
        code: 'INVALID_UUID',
      });
    }

    const toneLabel =
      tone === 'FORMAL'
        ? 'Resmi & Korporat (sopan, terstruktur, menggunakan Bapak/Ibu)'
        : tone === 'FIRM'
        ? 'Tegas & Fokus Keputusan (jelas, ringkas, mendorong konfirmasi)'
        : 'Ramah, Hangat & Profesional (komunikatif namun tetap santun)';

    const channelLabel =
      channel === 'EMAIL'
        ? 'Email Resmi (sertakan subjek singkat di baris pertama dengan format "Subjek: ...")'
        : channel === 'QUOTATION'
        ? 'Pengantar Penawaran / SPH via WhatsApp atau Email'
        : 'Pesan WhatsApp siap kirim (ringkas, hangat, paragraf pendek mudah dibaca di ponsel)';

    if (targetType === 'lead') {
      const canViewAll = hasPermission(user, 'lead:view_all');
      const canViewAssigned = hasPermission(user, 'lead:view_assigned');
      if (!canViewAll && !canViewAssigned) {
        return res.status(403).json({
          error: 'Peran Anda tidak memiliki hak akses untuk membuat draf komunikasi lead.',
          code: 'FORBIDDEN_LEAD_DRAFT',
        });
      }

      const leadRows = await db
        .select({
          lead: leads,
          customer: customers,
          service: services,
          source: leadSources,
        })
        .from(leads)
        .innerJoin(customers, eq(leads.customerId, customers.id))
        .innerJoin(services, eq(leads.serviceId, services.id))
        .innerJoin(leadSources, eq(leads.sourceId, leadSources.id))
        .where(and(eq(leads.id, targetId), eq(leads.isDeleted, false)))
        .limit(1);

      if (leadRows.length === 0) {
        return res.status(404).json({ error: 'Lead tidak ditemukan.', code: 'LEAD_NOT_FOUND' });
      }

      const { lead, customer, service, source } = leadRows[0];

      const leadOwnerId = lead.assignedTo || lead.createdBy;
      if (lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId !== user.id) {
        return res.status(403).json({
          error: 'Akses ditolak: Prospek Mandiri Marketing bersifat pribadi untuk pemiliknya.',
          code: 'FORBIDDEN_LEAD_RESOURCE',
        });
      }

      // Resource-level ownership check for Marketing
      if (!canViewAll && lead.assignedTo !== user.id && !(lead.originType === 'MARKETING_SELF_SOURCED' && leadOwnerId === user.id)) {
        return res.status(403).json({
          error: 'Anda hanya dapat membuat draf pesan untuk lead yang ditugaskan kepada Anda.',
          code: 'FORBIDDEN_LEAD_RESOURCE',
        });
      }

      const fuRes = await db.execute(sql`
        SELECT activity_type AS "activityType", note, next_action AS "nextAction", created_at AS "createdAt"
        FROM follow_ups
        WHERE lead_id = ${targetId}
        ORDER BY created_at DESC
        LIMIT 3
      `);

      const scenarioInstructions: Record<string, string> = {
        FOLLOW_UP: 'Sapa pelanggan, konfirmasi ulang kebutuhan transportasi/layanan mereka, dan tanyakan kesiapan diskusi atau detail tambahan.',
        OFFER: 'Sampaikan pengantar penawaran harga/layanan PT Hiba Utama sesuai kebutuhan pelanggan dan tawarkan jadwal diskusi penyesuaian.',
        NEGOTIATION: 'Bantu follow-up tahap negosiasi harga/armada agar pelanggan yakin untuk melanjutkan ke konfirmasi booking.',
        SCHEDULE_CONFIRM: 'Konfirmasi rencana tanggal pemakaian layanan, rute/lokasi, dan ketersediaan armada sebelum proses booking.',
      };

      const fuText =
        fuRes.rows.length > 0
          ? fuRes.rows
              .map(
                (f: any) =>
                  `- [${formatJakartaDate(f.createdAt)} | ${f.activityType}] ${f.note}${f.nextAction ? ` (Rencana: ${f.nextAction})` : ''}`
              )
              .join('\n')
          : '- Belum ada catatan tindak lanjut sebelumnya.';

      const systemInstruction = [
        `Anda adalah penulis komunikasi komersial profesional untuk PT Hiba Utama (HIBA LOS).`,
        `Tugas: Buat SATU draf pesan siap kirim dalam Bahasa Indonesia untuk prospek pelanggan berikut.`,
        `Pengirim: ${user.name} (${formatRoleLabel(user.roleId)}, Tim Komersial PT Hiba Utama).`,
        `Kanal Target: ${channelLabel}.`,
        `Gaya Bahasa: ${toneLabel}.`,
        `Tujuan Skenario: ${scenarioInstructions[scenario] || scenarioInstructions.FOLLOW_UP}`,
        customInstruction ? `Instruksi Tambahan dari Pengguna: ${customInstruction}` : '',
        `ATURAN KETAT:`,
        `- Tulis HANYA teks draf pesan yang siap dikirim (tanpa pembuka seperti "Berikut draf pesan:", tanpa catatan kaki, dan tanpa blok kode markdown).`,
        `- Jangan mengarang nominal harga pasti jika estimasi budget belum disepakati; gunakan data yang tersedia dengan akurat.`,
        `- Jangan mencantumkan nomor internal sistem jika tidak relevan bagi pelanggan kecuali bila membantu referensi.`,
      ]
        .filter(Boolean)
        .join('\n');

      const promptContext = [
        `DATA PROSPEK LEAD:`,
        `- ID Lead: ${lead.leadNumber || lead.id}`,
        `- Nama Pelanggan: ${customer.contactName}`,
        `- Perusahaan / Instansi: ${customer.companyName || 'Perorangan'} (${formatCustomerType(customer.customerType)})`,
        `- Layanan: ${formatServiceCode(service.code, service.name)}`,
        `- Sumber Masuk: ${source.name} (${formatOriginType(lead.originType)})`,
        `- Tahap Pipeline: ${formatPipelineStage(lead.stage)} | Prioritas: ${formatPriority(lead.priority)}`,
        `- Estimasi Budget: ${lead.budget ? formatCurrencyIdr(lead.budget) : 'Belum ditentukan'}`,
        `- Rencana Tanggal Pakai: ${formatJakartaDate(lead.serviceDate)}`,
        `- Rute / Lokasi: ${lead.locationOrigin || '-'} -> ${lead.locationDestination || '-'}`,
        `- Kebutuhan: ${lead.needDescription || 'Belum ada catatan rinci.'}`,
        ``,
        `RIWAYAT TINDAK LANJUT TERAKHIR:`,
        fuText,
      ].join('\n');

      const draft = await generateGeminiText({
        systemInstruction,
        contents: promptContext,
        thinkingLevel: ThinkingLevel.LOW,
      });

      return res.json({
        draft,
        channel,
        recipientName: customer.contactName,
        whatsappUrl: buildWhatsappUrl(customer.whatsapp, draft),
      });
    }

    // targetType === 'cs_ticket'
    const canManageCs =
      hasPermission(user, 'cs:manage') ||
      hasPermission(user, 'cs:ticket_create') ||
      user.roleId === 'CUSTOMER_SERVICE';

    if (!canManageCs) {
      return res.status(403).json({
        error: 'Peran Anda tidak memiliki hak akses untuk membuat draf balasan tiket Customer Service.',
        code: 'FORBIDDEN_CS_DRAFT',
      });
    }

    const ticketRows = await db
      .select({
        ticket: csTickets,
        customer: customers,
        service: services,
      })
      .from(csTickets)
      .innerJoin(customers, eq(csTickets.customerId, customers.id))
      .innerJoin(services, eq(csTickets.serviceId, services.id))
      .where(and(eq(csTickets.id, targetId), eq(csTickets.isDeleted, false)))
      .limit(1);

    if (ticketRows.length === 0) {
      return res.status(404).json({ error: 'Tiket CS tidak ditemukan.', code: 'TICKET_NOT_FOUND' });
    }

    const { ticket, customer, service } = ticketRows[0];

    const csScenarios: Record<string, string> = {
      EMPATHY_ACK: 'Sampaikan empati atas kendala/laporan pelanggan, konfirmasikan bahwa tiket telah diterima & sedang ditangani tim terkait, dan sebutkan nomor tiket sebagai referensi.',
      NEED_INFO: 'Tanyakan informasi tambahan yang diperlukan secara sopan (misalnya tanggal/jam keberangkatan, nomor lambung/plat armada, atau detail kronologi/barang) agar tim dapat menindaklanjuti lebih cepat.',
      RESOLUTION_UPDATE: 'Sampaikan hasil penanganan/solusi atau perkembangan penyelesaian tiket secara jelas dan pastikan kepuasan pelanggan sebelum tiket ditutup.',
    };

    const systemInstruction = [
      `Anda adalah petugas Customer Service profesional di PT Hiba Utama (HIBA LOS).`,
      `Tugas: Buat SATU draf balasan siap kirim dalam Bahasa Indonesia untuk pelanggan terkait tiket layanan di bawah ini.`,
      `Pengirim: ${user.name} (${formatRoleLabel(user.roleId)}, Layanan Pelanggan PT Hiba Utama).`,
      `Kanal Target: ${channelLabel}.`,
      `Gaya Bahasa: ${toneLabel}.`,
      `Tujuan Skenario: ${csScenarios[scenario] || csScenarios.EMPATHY_ACK}`,
      customInstruction ? `Instruksi Tambahan dari Petugas CS: ${customInstruction}` : '',
      `ATURAN KETAT:`,
      `- Tulis HANYA teks balasan siap kirim (tanpa pembuka seperti "Berikut draf balasan:", tanpa catatan tambahan, dan tanpa blok kode markdown).`,
      `- Selalu sertakan nomor tiket ${ticket.ticketNumber} sebagai referensi pelanggan.`,
      `- Jangan menjanjikan kompensasi finansial/ganti rugi di luar informasi yang tercantum di solusi atau instruksi petugas.`,
    ]
      .filter(Boolean)
      .join('\n');

    const promptContext = [
      `DATA TIKET CUSTOMER SERVICE:`,
      `- Nomor Tiket: ${ticket.ticketNumber}`,
      `- Status: ${formatCSStatus(ticket.status)} | Prioritas: ${formatPriority(ticket.priority)}`,
      `- Layanan: ${formatServiceCode(service.code, service.name)}`,
      `- Kategori: ${formatCSCategory(ticket.category)}`,
      `- Nama Pelanggan: ${customer.contactName} (${customer.companyName || 'Perorangan'})`,
      `- Subjek Laporan: ${ticket.subject}`,
      `- Deskripsi Masalah: ${ticket.description}`,
      `- Catatan Solusi Saat Ini: ${ticket.resolution || 'Belum ada catatan solusi akhir.'}`,
    ].join('\n');

    const draft = await generateGeminiText({
      systemInstruction,
      contents: promptContext,
      thinkingLevel: ThinkingLevel.LOW,
    });

    return res.json({
      draft,
      channel,
      recipientName: customer.contactName,
      whatsappUrl: buildWhatsappUrl(customer.whatsapp, draft),
    });
  } catch (err: any) {
    console.error('POST /api/ai/draft-message error:', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({
      error: mapped.error,
      code: mapped.code,
    });
  }
});
