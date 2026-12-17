// src/routes/reports.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { sql } from 'drizzle-orm';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { isValidDateInput, isValidUuid } from '../lib/validation.ts';
import { doesSpecialistMatchService, getServiceDivisionForCode } from '../lib/labels.ts';

export const reportsRouter = Router();

const SHORT_MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const FULL_MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const PERIOD_MIN_LEADS = 100;
const MONTHLY_MIN_LEADS = 10;

interface MarketerMetricRow {
  id: string;
  name: string;
  jobTitle: string | null;
  department: string | null;
  leads: number;
  closing: number;
  nominal: number;
  cr: number;
  nilaiPerLead: number;
  score: number;
}

interface MarketBreakdownItem {
  key: string;
  label: string;
  leads: number;
  pct: number;
  closing: number;
  cr: number;
}

function getJakartaCurrentYearMonth(): { year: number; month: number; monthKey: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === 'year')?.value || new Date().getFullYear());
  const m = Number(parts.find((p) => p.type === 'month')?.value || new Date().getMonth() + 1);
  return {
    year: y,
    month: m,
    monthKey: `${y}-${String(m).padStart(2, '0')}`,
  };
}

function formatMonthLabel(monthKey: string): { short: string; full: string } {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const shortMonth = SHORT_MONTHS_ID[m - 1] || mStr;
  return {
    short: `${shortMonth} ${String(y).slice(-2)}`,
    full: `${shortMonth} ${y}`,
  };
}

function enumerateMonthKeys(minKey: string, maxKey: string, maxCount = 24): string[] {
  const [minY, minM] = minKey.split('-').map(Number);
  const [maxY, maxM] = maxKey.split('-').map(Number);
  if (!minY || !minM || !maxY || !maxM) return [];

  const all: string[] = [];
  let y = minY;
  let m = minM;
  while (y < maxY || (y === maxY && m <= maxM)) {
    all.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (all.length > 120) break;
  }
  return all.length > maxCount ? all.slice(all.length - maxCount) : all;
}

function subtractMonthsKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const total = y * 12 + (m - 1) - deltaMonths;
  const targetY = Math.floor(total / 12);
  const targetM = (total % 12) + 1;
  return `${targetY}-${String(targetM).padStart(2, '0')}-01`;
}

function computeMarketerRanking(
  rows: Array<{
    id: string;
    name: string;
    jobTitle?: string | null;
    department?: string | null;
    leads: number;
    closing: number;
    nominal: number;
  }>,
  minLeads: number
): { ranked: MarketerMetricRow[]; smallSample: MarketerMetricRow[]; eligibleLeadsTotal: number } {
  const mapped = rows.map((r) => {
    const leads = Number(r.leads || 0);
    const closing = Number(r.closing || 0);
    const nominal = Number(r.nominal || 0);
    const cr = leads > 0 ? Number(((closing / leads) * 100).toFixed(1)) : 0;
    const nilaiPerLead = leads > 0 ? Math.round(nominal / leads) : 0;
    return {
      id: r.id,
      name: r.name,
      jobTitle: r.jobTitle || null,
      department: r.department || null,
      leads,
      closing,
      nominal,
      cr,
      nilaiPerLead,
      score: 0,
    };
  });

  const eligible = mapped.filter((m) => m.leads >= minLeads);
  const smallSample = mapped
    .filter((m) => m.leads < minLeads && (m.leads > 0 || m.closing > 0))
    .sort((a, b) => b.closing - a.closing || b.leads - a.leads || a.name.localeCompare(b.name));

  const maxNominal = eligible.reduce((max, m) => Math.max(max, m.nominal), 0);
  const maxNilaiPerLead = eligible.reduce((max, m) => Math.max(max, m.nilaiPerLead), 0);

  for (const m of eligible) {
    if (m.closing === 0 || m.nominal <= 0) {
      m.score = 0;
    } else {
      const nominalScore = maxNominal > 0 ? (m.nominal / maxNominal) * 50 : 0;
      const vplScore = maxNilaiPerLead > 0 ? (m.nilaiPerLead / maxNilaiPerLead) * 50 : 0;
      m.score = Math.round(nominalScore + vplScore);
    }
  }

  eligible.sort((a, b) => {
    // Marketers without closing go to the bottom
    if ((a.closing > 0) !== (b.closing > 0)) {
      return a.closing > 0 ? -1 : 1;
    }
    if (b.score !== a.score) return b.score - a.score;
    if (b.cr !== a.cr) return b.cr - a.cr;
    if (b.closing !== a.closing) return b.closing - a.closing;
    if (b.leads !== a.leads) return b.leads - a.leads;
    return a.name.localeCompare(b.name);
  });

  const eligibleLeadsTotal = eligible.reduce((sum, m) => sum + m.leads, 0);
  return { ranked: eligible, smallSample, eligibleLeadsTotal };
}

function classifyPickupLocation(raw: string | null | undefined): string {
  const t = (raw || '').trim().toLowerCase();
  if (!t) return 'Tidak disebutkan';
  if (t.includes('bandara') || t.includes('soekarno') || t.includes('soetta') || t.includes('halim')) {
    return 'Bandara';
  }
  if (t.includes('depok') || t.includes('bogor') || t.includes('cibinong') || t.includes('sentul')) {
    return 'Depok & Bogor';
  }
  if (t.includes('bekasi') || t.includes('cikarang') || t.includes('tambun') || t.includes('cibitung')) {
    return 'Bekasi & Cikarang';
  }
  if (t.includes('tangerang') || t.includes('tangsel') || t.includes('bsd') || t.includes('serpong') || t.includes('bintaro')) {
    return 'Tangerang & Tangsel';
  }
  if (t.includes('bandung') || t.includes('karawang') || t.includes('purwakarta') || t.includes('subang') || t.includes('cirebon')) {
    return 'Bandung & Jawa Barat';
  }
  if (t.includes('jakarta') || t.includes('jaksel') || t.includes('jakut') || t.includes('jaktim') || t.includes('jakbar') || t.includes('jakpus') || t.includes('pulogadung') || t.includes('tebet') || t.includes('jabodetabek')) {
    return 'Jakarta';
  }
  return 'Lainnya';
}

function classifyDestination(raw: string | null | undefined): string {
  const t = (raw || '').trim().toLowerCase();
  if (!t) return 'Tidak disebutkan';
  if (t.includes('puncak') || t.includes('bogor') || t.includes('sentul') || t.includes('cisarua')) {
    return 'Bogor & Puncak';
  }
  if (t.includes('bandung') || t.includes('lembang') || t.includes('ciwidey')) {
    return 'Bandung & sekitarnya';
  }
  if (t.includes('sukabumi') || t.includes('banten') || t.includes('anyer') || t.includes('carita') || t.includes('serang')) {
    return 'Sukabumi, Banten & Anyer';
  }
  if (t.includes('cirebon') || t.includes('subang') || t.includes('purwakarta') || t.includes('karawang') || t.includes('cikarang') || t.includes('pangandaran') || t.includes('garut') || t.includes('tasik')) {
    return 'Jawa Barat & Pantura';
  }
  if (t.includes('semarang') || t.includes('solo') || t.includes('yogya') || t.includes('jogja') || t.includes('dieng') || t.includes('magelang') || t.includes('tegal') || t.includes('jawa tengah')) {
    return 'Jawa Tengah & DIY';
  }
  if (t.includes('surabaya') || t.includes('malang') || t.includes('bromo') || t.includes('bali') || t.includes('jawa timur')) {
    return 'Jawa Timur & Bali';
  }
  if (t.includes('palembang') || t.includes('lampung') || t.includes('sumatera') || t.includes('padang') || t.includes('medan')) {
    return 'Sumatera';
  }
  if (t.includes('jabodetabek') || t.includes('jakarta') || t.includes('tangerang') || t.includes('bsd') || t.includes('bekasi') || t.includes('depok')) {
    return 'Jabodetabek / dalam kota';
  }
  return 'Lainnya';
}

function detectFleetCategories(
  needDesc: string | null | undefined,
  serviceCode: string | null | undefined,
  pax: number | null | undefined
): string[] {
  const t = (needDesc || '').toLowerCase();
  const s = (serviceCode || '').toUpperCase();
  const matches = new Set<string>();

  if (/\b(big\s*bus|bus\s*besar|bus\s*pariwisata|4[0-9]\s*seat|5[0-9]\s*seat|45\s*seat|59\s*seat)\b/.test(t) || ((s === 'CW' || s === 'AJK') && (pax || 0) >= 40)) {
    matches.add('Bus Besar (43–59 seat)');
  }
  if (/\b(medium\s*bus|bus\s*medium|2[5-9]\s*seat|3[0-5]\s*seat|31\s*seat)\b/.test(t) || ((s === 'CW' || s === 'AJK') && (pax || 0) >= 20 && (pax || 0) < 40)) {
    matches.add('Bus Medium (28–31 seat)');
  }
  if (/\b(minibus|elf|long\s*elf|1[5-9]\s*seat)\b/.test(t)) {
    matches.add('Minibus / Elf (17–19 seat)');
  }
  if (/\b(hiace|premio|commuter)\b/.test(t)) {
    matches.add('Hiace (Premio / Commuter)');
  }
  if (/\b(mpv|suv|avanza|innova|zenix|mobil\s*dinas|lepas\s*kunci)\b/.test(t) || (s === 'HRC' && !matches.has('Hiace (Premio / Commuter)'))) {
    matches.add('MPV / Mobil Operasional');
  }
  if (/\b(truk|wingbox|fuso|tronton|box|cdd|cde|ton|palet|logistik|kargo|angkutan\s*barang)\b/.test(t) || s === 'HILOG') {
    matches.add('Truk / Wingbox / Logistik');
  }
  if (/\b(motor|sepeda\s*motor)\b/.test(t) || s === 'HAM') {
    matches.add('Armada Motor');
  }

  return Array.from(matches);
}

function detectDurationCategory(
  needDesc: string | null | undefined,
  serviceDate: string | null | undefined,
  serviceEndDate: string | null | undefined
): string | null {
  if (serviceDate && serviceEndDate) {
    const start = new Date(`${String(serviceDate).slice(0, 10)}T00:00:00Z`).getTime();
    const end = new Date(`${String(serviceEndDate).slice(0, 10)}T00:00:00Z`).getTime();
    if (!isNaN(start) && !isNaN(end) && end >= start) {
      const days = Math.round((end - start) / 86400000) + 1;
      if (days <= 1) return 'Sehari (≤18 jam / PP)';
      if (days === 2) return '2 hari';
      if (days === 3) return '3 hari';
      if (days === 4) return '4 hari';
      if (days >= 5 && days <= 14) return '5 hari atau lebih';
      if (days > 14) return 'Kontrak Berkala / Panjang';
    }
  }

  const t = (needDesc || '').toLowerCase();
  if (!t) return null;
  if (/\b(kontrak|tahunan|triwulan|bulanan|per\s*minggu|selama\s*\d+\s*(bulan|tahun)|dedicated)\b/.test(t)) {
    return 'Kontrak Berkala / Panjang';
  }
  if (/\b(5\s*hari|6\s*hari|7\s*hari|seminggu|1\s*minggu)\b/.test(t)) {
    return '5 hari atau lebih';
  }
  if (/\b(4\s*hari|4h3m)\b/.test(t)) return '4 hari';
  if (/\b(3\s*hari|3h2m)\b/.test(t)) return '3 hari';
  if (/\b(2\s*hari|2h1m|menginap)\b/.test(t)) return '2 hari';
  if (/\b(sehari|1\s*hari|pulang\s*pergi|pp|one\s*day)\b/.test(t)) return 'Sehari (≤18 jam / PP)';
  return null;
}

function detectTripPurposes(needDesc: string | null | undefined, serviceCode: string | null | undefined): string[] {
  const t = (needDesc || '').toLowerCase();
  const s = (serviceCode || '').toUpperCase();
  const matches = new Set<string>();

  if (/\b(ziarah|religi|wali\s*songo|gereja|ibadah|umroh|manasik)\b/.test(t)) {
    matches.add('Ziarah / religi');
  }
  if (/\b(study\s*tour|studi\s*banding|kampus|sekolah|fakultas|universitas|yayasan|pelajar|mahasiswa|edukasi)\b/.test(t)) {
    matches.add('Study tour / sekolah / kampus');
  }
  if (/\b(kantor|dinas|gathering|outing|annual|korporasi|proyek|plant|kunjungan\s*industri|operasional|pameran|asn)\b/.test(t)) {
    matches.add('Kantor / dinas / gathering');
  }
  if (/\b(wisata|liburan|rekreasi|keluarga|villa|taman|pantai|puncak)\b/.test(t)) {
    matches.add('Wisata / liburan / keluarga');
  }
  if (/\b(antar[-\s]?jemput|shuttle|karyawan|asn|rute)\b/.test(t) || s === 'AJK') {
    matches.add('Antar-jemput rutin');
  }
  if (/\b(logistik|angkutan\s*barang|muatan|distribusi|palet|ekspedisi|kargo)\b/.test(t) || s === 'HILOG') {
    matches.add('Logistik & angkutan barang');
  }
  if (/\b(nikah|pernikahan|wedding|lamaran|hajatan|acara\s*keluarga)\b/.test(t)) {
    matches.add('Pernikahan & acara keluarga');
  }
  if (/\b(bandara|stasiun|transfer|drop\s*off|pick\s*up)\b/.test(t)) {
    matches.add('Transfer bandara / stasiun');
  }

  return Array.from(matches);
}

function formatCustomerTypeLabel(type: string | null | undefined): string {
  switch ((type || '').toUpperCase()) {
    case 'INDIVIDUAL':
      return 'Keluarga / Perorangan';
    case 'CORPORATE':
      return 'Perusahaan';
    case 'EDUCATION':
      return 'Pendidikan';
    case 'GOVERNMENT':
      return 'Pemerintahan';
    case 'AGENT':
      return 'Travel / Agen';
    default:
      return 'Lainnya';
  }
}

function buildBreakdown(
  countsMap: Map<string, { label: string; leads: number; closing: number }>,
  denominator: number,
  options?: { sortByLeads?: boolean; limit?: number }
): MarketBreakdownItem[] {
  const items: MarketBreakdownItem[] = Array.from(countsMap.entries()).map(([key, v]) => ({
    key,
    label: v.label,
    leads: v.leads,
    pct: denominator > 0 ? Number(((v.leads / denominator) * 100).toFixed(1)) : 0,
    closing: v.closing,
    cr: v.leads > 0 ? Number(((v.closing / v.leads) * 100).toFixed(1)) : 0,
  }));

  if (options?.sortByLeads !== false) {
    items.sort((a, b) => b.leads - a.leads || b.closing - a.closing || a.label.localeCompare(b.label));
  }

  return options?.limit ? items.slice(0, options.limit) : items;
}

function analyzeMarketRows(marketRows: any[]) {
  const serviceMap = new Map<string, { label: string; leads: number; closing: number }>();
  const fleetMap = new Map<string, { label: string; leads: number; closing: number }>();
  const pickupMap = new Map<string, { label: string; leads: number; closing: number }>();
  const destMap = new Map<string, { label: string; leads: number; closing: number }>();
  const durationMap = new Map<string, { label: string; leads: number; closing: number }>();
  const travelMonthMap = new Map<string, { label: string; leads: number; closing: number }>();
  const purposeMap = new Map<string, { label: string; leads: number; closing: number }>();
  const customerTypeMap = new Map<string, { label: string; leads: number; closing: number }>();
  const sourceMap = new Map<string, { label: string; leads: number; closing: number }>();

  for (let i = 0; i < 12; i++) {
    const mKey = String(i + 1).padStart(2, '0');
    travelMonthMap.set(mKey, { label: FULL_MONTHS_ID[i], leads: 0, closing: 0 });
  }

  let leadsWithOrigin = 0;
  let leadsWithDestination = 0;
  let leadsWithNeedDesc = 0;
  let leadsWithServiceDate = 0;

  const incMap = (
    map: Map<string, { label: string; leads: number; closing: number }>,
    key: string,
    label: string,
    won: boolean
  ) => {
    const curr = map.get(key) || { label, leads: 0, closing: 0 };
    curr.leads += 1;
    if (won) curr.closing += 1;
    map.set(key, curr);
  };

  for (const r of marketRows) {
    const won = Boolean(r.isClosedWon);
    const sCode = String(r.serviceCode || '');
    const sName = String(r.serviceName || sCode);
    incMap(serviceMap, sCode, sName, won);

    const cType = String(r.customerType || 'OTHER');
    incMap(customerTypeMap, cType, formatCustomerTypeLabel(cType), won);

    const srcName = String(r.sourceName || 'Lainnya');
    incMap(sourceMap, srcName, srcName, won);

    if (r.needDescription && String(r.needDescription).trim()) {
      leadsWithNeedDesc += 1;
    }

    if (r.locationOrigin && String(r.locationOrigin).trim()) {
      leadsWithOrigin += 1;
      const pCat = classifyPickupLocation(r.locationOrigin);
      incMap(pickupMap, pCat, pCat, won);
    }

    if (r.locationDestination && String(r.locationDestination).trim()) {
      leadsWithDestination += 1;
      const dCat = classifyDestination(r.locationDestination);
      incMap(destMap, dCat, dCat, won);
    }

    const fleets = detectFleetCategories(
      r.needDescription,
      sCode,
      r.passengerCount !== null && r.passengerCount !== undefined ? Number(r.passengerCount) : null
    );
    for (const f of fleets) {
      incMap(fleetMap, f, f, won);
    }

    const dur = detectDurationCategory(r.needDescription, r.serviceDate, r.serviceEndDate);
    if (dur) {
      incMap(durationMap, dur, dur, won);
    }

    if (r.serviceDate) {
      const mNum = String(r.serviceDate).slice(5, 7);
      if (travelMonthMap.has(mNum)) {
        leadsWithServiceDate += 1;
        const entry = travelMonthMap.get(mNum)!;
        entry.leads += 1;
        if (won) entry.closing += 1;
      }
    }

    const purposes = detectTripPurposes(r.needDescription, sCode);
    for (const p of purposes) {
      incMap(purposeMap, p, p, won);
    }
  }

  const marketTotal = marketRows.length;
  const servicesBreakdown = buildBreakdown(serviceMap, marketTotal);
  const fleetBreakdown = buildBreakdown(fleetMap, leadsWithNeedDesc || marketTotal);
  const pickupBreakdown = buildBreakdown(pickupMap, leadsWithOrigin || marketTotal);
  const destinationBreakdown = buildBreakdown(destMap, leadsWithDestination || marketTotal);
  const durationBreakdown = buildBreakdown(durationMap, leadsWithNeedDesc || marketTotal);
  const travelMonthBreakdown = buildBreakdown(travelMonthMap, marketTotal, { sortByLeads: false });
  const purposeBreakdown = buildBreakdown(purposeMap, leadsWithNeedDesc || marketTotal);
  const customerTypeBreakdown = buildBreakdown(customerTypeMap, marketTotal);
  const sourceBreakdown = buildBreakdown(sourceMap, marketTotal);

  const crCandidates30 = customerTypeBreakdown.filter((c) => c.leads >= 30);
  const crCandidatesMin =
    crCandidates30.length > 0
      ? crCandidates30
      : customerTypeBreakdown.filter((c) => c.leads >= 3).length > 0
      ? customerTypeBreakdown.filter((c) => c.leads >= 3)
      : customerTypeBreakdown.filter((c) => c.leads > 0);
  const topCrCustomerType = [...crCandidatesMin].sort((a, b) => b.cr - a.cr || b.closing - a.closing)[0] || null;
  const topTravelMonth = [...travelMonthBreakdown].sort((a, b) => b.leads - a.leads || b.closing - a.closing)[0] || null;

  return {
    totalAnalyzedLeads: marketTotal,
    leadsWithNeedDesc,
    leadsWithOrigin,
    leadsWithDestination,
    leadsWithServiceDate,
    services: servicesBreakdown,
    fleetTypes: fleetBreakdown,
    pickupLocations: pickupBreakdown,
    destinations: destinationBreakdown,
    durations: durationBreakdown,
    travelMonths: travelMonthBreakdown,
    tripPurposes: purposeBreakdown,
    customerTypes: customerTypeBreakdown,
    leadSources: sourceBreakdown,
    highlights: {
      topService: servicesBreakdown[0] || null,
      topFleet: fleetBreakdown[0] || null,
      topDestination: destinationBreakdown[0] || null,
      topPickup: pickupBreakdown[0] || null,
      topDuration: durationBreakdown[0] || null,
      topPurpose: purposeBreakdown[0] || null,
      topCustomerType: customerTypeBreakdown[0] || null,
      topTravelMonth: topTravelMonth && topTravelMonth.leads > 0 ? topTravelMonth : null,
      topCrCustomerType,
      topCrHasMinSample: crCandidates30.length > 0,
    },
  };
}

/**
 * GET /api/reports/marketing-performance
 * Strictly restricted to MASTER_ADMIN, SUPERVISOR, and MANAGEMENT (`report:view_kpi`).
 */
reportsRouter.get(
  '/api/reports/marketing-performance',
  requireAuth,
  requirePermission('report:view_kpi'),
  async (req: Request, res: Response) => {
    const user = req.user!;
    if (!['MASTER_ADMIN', 'SUPERVISOR', 'MANAGEMENT'].includes(user.roleId)) {
      return res.status(403).json({
        error: 'Akses Ditolak: Laporan Performa Marketing hanya untuk Master Admin, Supervisor, dan Manajemen.',
        code: 'FORBIDDEN_REPORT_ACCESS',
      });
    }

    try {
      const rawServiceId = typeof req.query.serviceId === 'string' ? req.query.serviceId.trim() : 'ALL';
      const serviceId = rawServiceId && rawServiceId !== 'ALL' ? rawServiceId : null;
      if (serviceId && !isValidUuid(serviceId)) {
        return res.status(400).json({ error: 'Format serviceId tidak valid.', code: 'INVALID_UUID' });
      }

      const rawPeriod = typeof req.query.period === 'string' ? req.query.period.trim() : 'all';
      const period = ['all', 'year', '3m', '6m', 'custom'].includes(rawPeriod) ? rawPeriod : 'all';

      const rawYear = typeof req.query.year === 'string' ? req.query.year.trim() : 'ALL';
      let selectedYear: number | null = null;
      if (rawYear !== 'ALL' && rawYear !== '') {
        const parsedY = Number(rawYear);
        if (!Number.isInteger(parsedY) || parsedY < 2020 || parsedY > 2100) {
          return res.status(400).json({ error: 'Parameter tahun tidak valid.', code: 'INVALID_YEAR' });
        }
        selectedYear = parsedY;
      }

      const rawStartDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
      const rawEndDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
      if (rawStartDate && !isValidDateInput(rawStartDate)) {
        return res.status(400).json({ error: 'Format startDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
      }
      if (rawEndDate && !isValidDateInput(rawEndDate)) {
        return res.status(400).json({ error: 'Format endDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
      }

      const jakartaNow = getJakartaCurrentYearMonth();

      // 1. Available Services & Years for Filter Controls
      const [servicesListRes, yearsRes] = await Promise.all([
        db.execute(sql`
          SELECT id, code, name, category
          FROM services
          WHERE is_active = true AND category IN ('SALES', 'SPECIAL')
          ORDER BY CASE WHEN category = 'SALES' THEN 0 ELSE 1 END, name ASC
        `),
        db.execute(sql`
          SELECT DISTINCT y FROM (
            SELECT EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int AS y
            FROM leads l
            WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
            UNION
            SELECT EXTRACT(YEAR FROM b.booking_date)::int AS y
            FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.is_deleted = false AND b.status != 'CANCELLED'
              AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
          ) yrs
          WHERE y IS NOT NULL
          ORDER BY y DESC
        `),
      ]);

      const availableServicesList = (servicesListRes.rows as any[]).map((s) => ({
        id: String(s.id),
        code: String(s.code),
        name: String(s.name),
        category: String(s.category),
      }));

      const selectedService = serviceId
        ? availableServicesList.find((s) => s.id === serviceId) || null
        : null;
      if (serviceId && !selectedService) {
        return res.status(404).json({ error: 'Layanan tidak ditemukan atau tidak aktif.', code: 'SERVICE_NOT_FOUND' });
      }
      const teamDivisionLabel = selectedService ? getServiceDivisionForCode(selectedService.code) : null;

      const availableYears = (yearsRes.rows as any[]).map((r) => Number(r.y));
      const serviceFilterLeadsSql = serviceId ? sql`AND l.service_id = ${serviceId}` : sql``;
      const serviceFilterBookingsSql = serviceId ? sql`AND b.service_id = ${serviceId}` : sql``;
      const yearFilterLeadsSql = selectedYear
        ? sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${selectedYear}`
        : sql``;
      const yearFilterBookingsSql = selectedYear
        ? sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${selectedYear}`
        : sql``;

      const serviceSummariesRes = await db.execute(sql`
        SELECT
          s.id,
          s.code,
          s.name,
          s.category,
          COALESCE(ld.leads, 0)::int AS leads,
          COALESCE(bk.closing, 0)::int AS closing,
          COALESCE(bk.nominal, 0)::numeric AS nominal
        FROM services s
        LEFT JOIN (
          SELECT l.service_id, COUNT(*)::int AS leads
          FROM leads l
          WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
            ${yearFilterLeadsSql}
          GROUP BY l.service_id
        ) ld ON ld.service_id = s.id
        LEFT JOIN (
          SELECT b.service_id, COUNT(*)::int AS closing, COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
          FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.is_deleted = false
            AND b.status != 'CANCELLED'
            AND l.is_deleted = false
            AND l.origin_type != 'MARKETING_SELF_SOURCED'
            ${yearFilterBookingsSql}
          GROUP BY b.service_id
        ) bk ON bk.service_id = s.id
        WHERE s.is_active = true AND s.category IN ('SALES', 'SPECIAL')
        ORDER BY CASE WHEN s.category = 'SALES' THEN 0 ELSE 1 END, s.name ASC
      `);

      const serviceSummaries = (serviceSummariesRes.rows as any[]).map((r) => {
        const leads = Number(r.leads || 0);
        const closing = Number(r.closing || 0);
        const nominal = Number(r.nominal || 0);
        return {
          id: String(r.id),
          code: String(r.code),
          name: String(r.name),
          category: String(r.category),
          leads,
          closing,
          nominal,
          cr: leads > 0 ? Number(((closing / leads) * 100).toFixed(1)) : 0,
        };
      });

      // 2. Overall Summary KPIs & Monthly Trend (Leads by created_at Jakarta, Closing/Nominal by booking_date; public only)
      const [monthlyLeadsRes, monthlyBookingsRes] = await Promise.all([
        db.execute(sql`
          SELECT
            TO_CHAR(l.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS "monthKey",
            COUNT(*)::int AS leads
          FROM leads l
          WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
            ${serviceFilterLeadsSql}
            ${yearFilterLeadsSql}
          GROUP BY 1
          ORDER BY 1 ASC
        `),
        db.execute(sql`
          SELECT
            TO_CHAR(b.booking_date, 'YYYY-MM') AS "monthKey",
            COUNT(*)::int AS closing,
            COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
          FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.is_deleted = false
            AND b.status != 'CANCELLED'
            AND l.is_deleted = false
            AND l.origin_type != 'MARKETING_SELF_SOURCED'
            ${serviceFilterBookingsSql}
            ${yearFilterBookingsSql}
          GROUP BY 1
          ORDER BY 1 ASC
        `),
      ]);

      const leadsByMonth = new Map<string, number>();
      for (const r of monthlyLeadsRes.rows as any[]) {
        leadsByMonth.set(String(r.monthKey), Number(r.leads || 0));
      }
      const bookingsByMonth = new Map<string, { closing: number; nominal: number }>();
      for (const r of monthlyBookingsRes.rows as any[]) {
        bookingsByMonth.set(String(r.monthKey), {
          closing: Number(r.closing || 0),
          nominal: Number(r.nominal || 0),
        });
      }

      const allMonthKeysRaw = Array.from(new Set([...leadsByMonth.keys(), ...bookingsByMonth.keys()])).sort();
      const continuousMonthKeys =
        allMonthKeysRaw.length > 0
          ? enumerateMonthKeys(allMonthKeysRaw[0], allMonthKeysRaw[allMonthKeysRaw.length - 1], 24)
          : [];

      let totalLeads = 0;
      let totalClosing = 0;
      let totalNominal = 0;
      for (const v of leadsByMonth.values()) totalLeads += v;
      for (const v of bookingsByMonth.values()) {
        totalClosing += v.closing;
        totalNominal += v.nominal;
      }

      const overallConversionRate =
        totalLeads > 0 ? Number(((totalClosing / totalLeads) * 100).toFixed(1)) : 0;

      // 3. Period Ranking Date Filters
      let effectiveYearForPeriod = selectedYear;
      if (period === 'year' && !effectiveYearForPeriod) {
        effectiveYearForPeriod = availableYears[0] || jakartaNow.year;
      }

      let rankLeadDateFilter = sql``;
      let rankBookingDateFilter = sql``;
      let periodDescription = 'Seluruh periode';

      if (period === 'year' && effectiveYearForPeriod) {
        rankLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${effectiveYearForPeriod}`;
        rankBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${effectiveYearForPeriod}`;
        periodDescription = `Tahun ${effectiveYearForPeriod}`;
      } else if (period === '3m') {
        const start3m = subtractMonthsKey(jakartaNow.monthKey, 2);
        rankLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start3m}::date`;
        rankBookingDateFilter = sql`AND b.booking_date >= ${start3m}::date`;
        periodDescription = '3 bulan terakhir';
      } else if (period === '6m') {
        const start6m = subtractMonthsKey(jakartaNow.monthKey, 5);
        rankLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start6m}::date`;
        rankBookingDateFilter = sql`AND b.booking_date >= ${start6m}::date`;
        periodDescription = '6 bulan terakhir';
      } else if (period === 'custom') {
        if (rawStartDate) {
          rankLeadDateFilter = sql`${rankLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${rawStartDate}::date`;
          rankBookingDateFilter = sql`${rankBookingDateFilter} AND b.booking_date >= ${rawStartDate}::date`;
        }
        if (rawEndDate) {
          rankLeadDateFilter = sql`${rankLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${rawEndDate}::date`;
          rankBookingDateFilter = sql`${rankBookingDateFilter} AND b.booking_date <= ${rawEndDate}::date`;
        }
        periodDescription =
          rawStartDate || rawEndDate
            ? `Periode ${rawStartDate || '...'} s/d ${rawEndDate || '...'}`
            : 'Rentang kustom';
      } else if (selectedYear) {
        rankLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${selectedYear}`;
        rankBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${selectedYear}`;
        periodDescription = `Tahun ${selectedYear}`;
      }

      const [periodMarketerRowsRes, periodTotalLeadsRes] = await Promise.all([
        db.execute(sql`
          SELECT
            u.id,
            u.name,
            u.job_title AS "jobTitle",
            u.department,
            COALESCE(ld.leads, 0)::int AS leads,
            COALESCE(bk.closing, 0)::int AS closing,
            COALESCE(bk.nominal, 0)::numeric AS nominal
          FROM users u
          LEFT JOIN (
            SELECT l.assigned_to AS user_id, COUNT(*)::int AS leads
            FROM leads l
            WHERE l.is_deleted = false
              AND l.origin_type != 'MARKETING_SELF_SOURCED'
              AND l.assigned_to IS NOT NULL
              ${serviceFilterLeadsSql}
              ${rankLeadDateFilter}
            GROUP BY l.assigned_to
          ) ld ON ld.user_id = u.id
          LEFT JOIN (
            SELECT b.closing_owner_id AS user_id, COUNT(*)::int AS closing, COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
            FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.is_deleted = false
              AND b.status != 'CANCELLED'
              AND b.closing_owner_id IS NOT NULL
              AND l.is_deleted = false
              AND l.origin_type != 'MARKETING_SELF_SOURCED'
              ${serviceFilterBookingsSql}
              ${rankBookingDateFilter}
            GROUP BY b.closing_owner_id
          ) bk ON bk.user_id = u.id
          WHERE u.role_id = 'MARKETING' AND u.is_active = true
          ORDER BY u.name ASC
        `),
        db.execute(sql`
          SELECT COUNT(*)::int AS total
          FROM leads l
          WHERE l.is_deleted = false
            AND l.origin_type != 'MARKETING_SELF_SOURCED'
            ${serviceFilterLeadsSql}
            ${rankLeadDateFilter}
        `),
      ]);

      const periodMarketersRawAll = (periodMarketerRowsRes.rows as any[]).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        jobTitle: r.jobTitle || null,
        department: r.department || null,
        leads: Number(r.leads || 0),
        closing: Number(r.closing || 0),
        nominal: Number(r.nominal || 0),
      }));

      // Strictly isolate marketers to the selected Hiba service division (or anyone with actual activity in that service)
      const periodMarketersRaw = selectedService
        ? periodMarketersRawAll.filter(
            (m) => doesSpecialistMatchService(m, selectedService.code) || m.leads > 0 || m.closing > 0
          )
        : periodMarketersRawAll;

      const periodRanking = computeMarketerRanking(periodMarketersRaw, PERIOD_MIN_LEADS);
      const periodTotalLeadsAll = Number(periodTotalLeadsRes.rows[0]?.total || 0);

      // 4. Monthly Marketing Breakdown (leads >= 10 threshold per month)
      const [activeMarketersRes, monthlyMarketerLeadsRes, monthlyMarketerBookingsRes] = await Promise.all([
        db.execute(sql`
          SELECT id, name, job_title AS "jobTitle", department
          FROM users
          WHERE role_id = 'MARKETING' AND is_active = true
          ORDER BY name ASC
        `),
        db.execute(sql`
          SELECT
            TO_CHAR(l.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS "monthKey",
            l.assigned_to AS "userId",
            COUNT(*)::int AS leads
          FROM leads l
          WHERE l.is_deleted = false
            AND l.origin_type != 'MARKETING_SELF_SOURCED'
            AND l.assigned_to IS NOT NULL
            ${serviceFilterLeadsSql}
            ${yearFilterLeadsSql}
          GROUP BY 1, 2
        `),
        db.execute(sql`
          SELECT
            TO_CHAR(b.booking_date, 'YYYY-MM') AS "monthKey",
            b.closing_owner_id AS "userId",
            COUNT(*)::int AS closing,
            COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
          FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE b.is_deleted = false
            AND b.status != 'CANCELLED'
            AND b.closing_owner_id IS NOT NULL
            AND l.is_deleted = false
            AND l.origin_type != 'MARKETING_SELF_SOURCED'
            ${serviceFilterBookingsSql}
            ${yearFilterBookingsSql}
          GROUP BY 1, 2
        `),
      ]);

      const activeMarketersAll = (activeMarketersRes.rows as any[]).map((u) => ({
        id: String(u.id),
        name: String(u.name),
        jobTitle: u.jobTitle || null,
        department: u.department || null,
      }));

      const monthUserStats = new Map<string, Map<string, { leads: number; closing: number; nominal: number }>>();
      const activeInServiceUserIds = new Set<string>();
      for (const r of monthlyMarketerLeadsRes.rows as any[]) {
        const mk = String(r.monthKey);
        const uid = String(r.userId);
        activeInServiceUserIds.add(uid);
        if (!monthUserStats.has(mk)) monthUserStats.set(mk, new Map());
        const mMap = monthUserStats.get(mk)!;
        const curr = mMap.get(uid) || { leads: 0, closing: 0, nominal: 0 };
        curr.leads += Number(r.leads || 0);
        mMap.set(uid, curr);
      }
      for (const r of monthlyMarketerBookingsRes.rows as any[]) {
        const mk = String(r.monthKey);
        const uid = String(r.userId);
        activeInServiceUserIds.add(uid);
        if (!monthUserStats.has(mk)) monthUserStats.set(mk, new Map());
        const mMap = monthUserStats.get(mk)!;
        const curr = mMap.get(uid) || { leads: 0, closing: 0, nominal: 0 };
        curr.closing += Number(r.closing || 0);
        curr.nominal += Number(r.nominal || 0);
        mMap.set(uid, curr);
      }

      const activeMarketers = selectedService
        ? activeMarketersAll.filter(
            (u) => doesSpecialistMatchService(u, selectedService.code) || activeInServiceUserIds.has(u.id)
          )
        : activeMarketersAll;

      const monthlyTrend = continuousMonthKeys.map((monthKey) => {
        const leads = leadsByMonth.get(monthKey) || 0;
        const b = bookingsByMonth.get(monthKey) || { closing: 0, nominal: 0 };
        const conversionRate = leads > 0 ? Number(((b.closing / leads) * 100).toFixed(1)) : 0;
        const lbl = formatMonthLabel(monthKey);
        return {
          monthKey,
          label: lbl.short,
          fullLabel: lbl.full,
          leads,
          closing: b.closing,
          nominal: b.nominal,
          conversionRate,
          isCurrentMonth: monthKey === jakartaNow.monthKey,
        };
      });

      const monthlyPerformance = continuousMonthKeys.map((monthKey) => {
        const mMap = monthUserStats.get(monthKey) || new Map();
        const combinedRows = activeMarketers.map((u) => {
          const st = mMap.get(u.id) || { leads: 0, closing: 0, nominal: 0 };
          return {
            ...u,
            leads: st.leads,
            closing: st.closing,
            nominal: st.nominal,
          };
        });
        const mRanking = computeMarketerRanking(combinedRows, MONTHLY_MIN_LEADS);
        const leads = leadsByMonth.get(monthKey) || 0;
        const b = bookingsByMonth.get(monthKey) || { closing: 0, nominal: 0 };
        const cr = leads > 0 ? Number(((b.closing / leads) * 100).toFixed(1)) : 0;
        const lbl = formatMonthLabel(monthKey);
        return {
          monthKey,
          label: lbl.short,
          fullLabel: lbl.full,
          leads,
          closing: b.closing,
          nominal: b.nominal,
          cr,
          isCurrentMonth: monthKey === jakartaNow.monthKey,
          ranked: mRanking.ranked,
          smallSample: mRanking.smallSample,
        };
      });

      // 5. Auto Insights (strictly derived from live data)
      const topRanked = periodRanking.ranked[0] || null;
      const allActiveWithStats = computeMarketerRanking(periodMarketersRaw, 0).ranked;
      const topNominalMarketer = [...allActiveWithStats]
        .filter((m) => m.nominal > 0)
        .sort((a, b) => b.nominal - a.nominal || b.closing - a.closing)[0] || null;

      const eligibleMonthsForCr = monthlyTrend.filter((m) => m.leads >= 100);
      const monthsForCrPool = eligibleMonthsForCr.length > 0 ? eligibleMonthsForCr : monthlyTrend.filter((m) => m.leads > 0);
      const bestCrMonth = [...monthsForCrPool].sort((a, b) => b.conversionRate - a.conversionRate || b.closing - a.closing)[0] || null;
      const bestNominalMonth = [...monthlyTrend]
        .filter((m) => m.nominal > 0)
        .sort((a, b) => b.nominal - a.nominal || b.closing - a.closing)[0] || null;

      // 6. Market Analysis (Combining HIBA LOS structured columns + text detection)
      const marketLeadsRes = await db.execute(sql`
        SELECT
          l.id,
          s.code AS "serviceCode",
          s.name AS "serviceName",
          ls.name AS "sourceName",
          l.need_description AS "needDescription",
          l.location_origin AS "locationOrigin",
          l.location_destination AS "locationDestination",
          l.passenger_count AS "passengerCount",
          l.service_date AS "serviceDate",
          l.service_end_date AS "serviceEndDate",
          c.customer_type AS "customerType",
          EXISTS (
            SELECT 1 FROM bookings b
            WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
          ) AS "isClosedWon"
        FROM leads l
        JOIN services s ON l.service_id = s.id
        JOIN lead_sources ls ON l.source_id = ls.id
        JOIN customers c ON l.customer_id = c.id
        WHERE l.is_deleted = false
          AND l.origin_type != 'MARKETING_SELF_SOURCED'
          ${serviceFilterLeadsSql}
          ${yearFilterLeadsSql}
      `);

      const marketAnalysis = analyzeMarketRows(marketLeadsRes.rows as any[]);

      return res.json({
        generatedAt: new Date().toISOString(),
        filters: {
          serviceId: serviceId || 'ALL',
          selectedService,
          teamDivisionLabel,
          period,
          year: selectedYear ? String(selectedYear) : 'ALL',
          effectiveYearForPeriod: effectiveYearForPeriod ? String(effectiveYearForPeriod) : 'ALL',
          startDate: rawStartDate || null,
          endDate: rawEndDate || null,
          periodDescription,
          availableServices: availableServicesList,
          serviceSummaries,
          availableYears,
        },
        thresholds: {
          periodMinLeads: PERIOD_MIN_LEADS,
          monthlyMinLeads: MONTHLY_MIN_LEADS,
        },
        summary: {
          totalLeads,
          totalClosing,
          totalNominal,
          conversionRate: overallConversionRate,
        },
        monthlyTrend,
        insights: {
          topRanked,
          topNominalMarketer,
          bestCrMonth,
          bestCrHasMinSample: eligibleMonthsForCr.length > 0,
          bestNominalMonth,
        },
        periodRanking: {
          periodDescription,
          totalLeadsAll: periodTotalLeadsAll,
          eligibleLeadsTotal: periodRanking.eligibleLeadsTotal,
          ranked: periodRanking.ranked,
          smallSample: periodRanking.smallSample,
        },
        monthlyPerformance,
        marketAnalysis,
      });
    } catch (err) {
      console.error('Error building marketing performance report:', err);
      return res.status(500).json({
        error: 'Gagal memuat laporan performa marketing.',
        code: 'REPORT_LOAD_FAILED',
      });
    }
  }
);

/**
 * GET /api/reports/my-personal-performance
 * Strictly restricted to MARKETING role. Aggregates BOTH:
 * 1) Company leads assigned by Admin Leads / Supervisor (`origin_type != 'MARKETING_SELF_SOURCED'`, assigned/closed by this user)
 * 2) Private self-sourced leads (`origin_type = 'MARKETING_SELF_SOURCED'`, owned by this user)
 * Keeps private self-sourced records completely isolated from company reports and other users.
 */
reportsRouter.get('/api/reports/my-personal-performance', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  if (user.roleId !== 'MARKETING') {
    return res.status(403).json({
      error: 'Akses Ditolak: Halaman Performa Pribadi hanya tersedia untuk akun Marketing.',
      code: 'FORBIDDEN_PERSONAL_REPORT',
    });
  }

  try {
    const rawServiceId = typeof req.query.serviceId === 'string' ? req.query.serviceId.trim() : 'ALL';
    const serviceId = rawServiceId && rawServiceId !== 'ALL' ? rawServiceId : null;
    if (serviceId && !isValidUuid(serviceId)) {
      return res.status(400).json({ error: 'Format serviceId tidak valid.', code: 'INVALID_UUID' });
    }

    const rawOriginScope = typeof req.query.originScope === 'string' ? req.query.originScope.trim().toUpperCase() : 'ALL';
    if (!['ALL', 'ADMIN_LEADS', 'SELF_SOURCED'].includes(rawOriginScope)) {
      return res.status(400).json({ error: 'Parameter originScope tidak valid.', code: 'INVALID_ORIGIN_SCOPE' });
    }
    const originScope = rawOriginScope as 'ALL' | 'ADMIN_LEADS' | 'SELF_SOURCED';

    const rawPeriod = typeof req.query.period === 'string' ? req.query.period.trim() : 'all';
    const period = ['all', 'year', '3m', '6m', 'custom'].includes(rawPeriod) ? rawPeriod : 'all';

    const rawYear = typeof req.query.year === 'string' ? req.query.year.trim() : 'ALL';
    let selectedYear: number | null = null;
    if (rawYear !== 'ALL' && rawYear !== '') {
      const parsedY = Number(rawYear);
      if (!Number.isInteger(parsedY) || parsedY < 2020 || parsedY > 2100) {
        return res.status(400).json({ error: 'Parameter tahun tidak valid.', code: 'INVALID_YEAR' });
      }
      selectedYear = parsedY;
    }

    const rawStartDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const rawEndDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    if (rawStartDate && !isValidDateInput(rawStartDate)) {
      return res.status(400).json({ error: 'Format startDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
    }
    if (rawEndDate && !isValidDateInput(rawEndDate)) {
      return res.status(400).json({ error: 'Format endDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
    }

    const jakartaNow = getJakartaCurrentYearMonth();

    // Canonical ownership predicates strictly bound to this Marketing user
    const leadOwnerAdminSql = sql`l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED' AND l.assigned_to = ${user.id}`;
    const leadOwnerSelfSql = sql`l.is_deleted = false AND l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id}`;
    const leadOwnerAllSql = sql`l.is_deleted = false AND (
      (l.origin_type != 'MARKETING_SELF_SOURCED' AND l.assigned_to = ${user.id})
      OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
    )`;

    const bookingOwnerAllSql = sql`b.is_deleted = false AND b.status != 'CANCELLED' AND l.is_deleted = false AND (
      (l.origin_type != 'MARKETING_SELF_SOURCED' AND b.closing_owner_id = ${user.id})
      OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
    )`;
    const bookingOwnerAdminSql = sql`b.is_deleted = false AND b.status != 'CANCELLED' AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED' AND b.closing_owner_id = ${user.id}`;
    const bookingOwnerSelfSql = sql`b.is_deleted = false AND b.status != 'CANCELLED' AND l.is_deleted = false AND l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id}`;

    const scopedLeadOwnerSql =
      originScope === 'ADMIN_LEADS'
        ? leadOwnerAdminSql
        : originScope === 'SELF_SOURCED'
        ? leadOwnerSelfSql
        : leadOwnerAllSql;

    const scopedBookingOwnerSql =
      originScope === 'ADMIN_LEADS'
        ? bookingOwnerAdminSql
        : originScope === 'SELF_SOURCED'
        ? bookingOwnerSelfSql
        : bookingOwnerAllSql;

    // 1. Available Services, Years & Owner Profile scoped to user's records (both Admin Leads + Self-Sourced)
    const [servicesListRes, yearsRes, ownerRes] = await Promise.all([
      db.execute(sql`
        SELECT id, code, name, category
        FROM services
        WHERE is_active = true AND category IN ('SALES', 'SPECIAL')
        ORDER BY CASE WHEN category = 'SALES' THEN 0 ELSE 1 END, name ASC
      `),
      db.execute(sql`
        SELECT DISTINCT y FROM (
          SELECT EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int AS y
          FROM leads l
          WHERE ${leadOwnerAllSql}
          UNION
          SELECT EXTRACT(YEAR FROM b.booking_date)::int AS y
          FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE ${bookingOwnerAllSql}
        ) yrs
        WHERE y IS NOT NULL
        ORDER BY y DESC
      `),
      db.execute(sql`
        SELECT name, job_title AS "jobTitle", department
        FROM users
        WHERE id = ${user.id}
        LIMIT 1
      `),
    ]);

    const ownerRow = (ownerRes.rows[0] as any) || null;

    const availableServicesList = (servicesListRes.rows as any[]).map((s) => ({
      id: String(s.id),
      code: String(s.code),
      name: String(s.name),
      category: String(s.category),
    }));

    const selectedService = serviceId
      ? availableServicesList.find((s) => s.id === serviceId) || null
      : null;
    if (serviceId && !selectedService) {
      return res.status(404).json({ error: 'Layanan tidak ditemukan atau tidak aktif.', code: 'SERVICE_NOT_FOUND' });
    }

    const availableYears = (yearsRes.rows as any[]).map((r) => Number(r.y));
    const serviceFilterLeadsSql = serviceId ? sql`AND l.service_id = ${serviceId}` : sql``;
    const serviceFilterBookingsSql = serviceId ? sql`AND b.service_id = ${serviceId}` : sql``;
    const yearFilterLeadsSql = selectedYear
      ? sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${selectedYear}`
      : sql``;
    const yearFilterBookingsSql = selectedYear
      ? sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${selectedYear}`
      : sql``;

    // 2. Service Summaries for this Marketing user (respects originScope + year)
    const serviceSummariesRes = await db.execute(sql`
      SELECT
        s.id,
        s.code,
        s.name,
        s.category,
        COALESCE(ld.leads, 0)::int AS leads,
        COALESCE(bk.closing, 0)::int AS closing,
        COALESCE(bk.nominal, 0)::numeric AS nominal
      FROM services s
      LEFT JOIN (
        SELECT l.service_id, COUNT(*)::int AS leads
        FROM leads l
        WHERE ${scopedLeadOwnerSql}
          ${yearFilterLeadsSql}
        GROUP BY l.service_id
      ) ld ON ld.service_id = s.id
      LEFT JOIN (
        SELECT b.service_id, COUNT(*)::int AS closing, COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE ${scopedBookingOwnerSql}
          ${yearFilterBookingsSql}
        GROUP BY b.service_id
      ) bk ON bk.service_id = s.id
      WHERE s.is_active = true AND s.category IN ('SALES', 'SPECIAL')
      ORDER BY CASE WHEN s.category = 'SALES' THEN 0 ELSE 1 END, s.name ASC
    `);

    const serviceSummaries = (serviceSummariesRes.rows as any[]).map((r) => {
      const leads = Number(r.leads || 0);
      const closing = Number(r.closing || 0);
      const nominal = Number(r.nominal || 0);
      return {
        id: String(r.id),
        code: String(r.code),
        name: String(r.name),
        category: String(r.category),
        leads,
        closing,
        nominal,
        cr: leads > 0 ? Number(((closing / leads) * 100).toFixed(1)) : 0,
      };
    });

    // 3. Monthly Trend broken down by originGroup ('ADMIN_LEADS' vs 'SELF_SOURCED')
    const [monthlyLeadsRes, monthlyBookingsRes] = await Promise.all([
      db.execute(sql`
        SELECT
          TO_CHAR(l.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS "monthKey",
          CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
          COUNT(*)::int AS leads,
          COUNT(CASE WHEN NOT EXISTS (
            SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED'
          ) THEN 1 END)::int AS "activeLeads",
          COUNT(CASE WHEN EXISTS (
            SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED'
          ) THEN 1 END)::int AS "closedLeads"
        FROM leads l
        WHERE ${leadOwnerAllSql}
          ${serviceFilterLeadsSql}
          ${yearFilterLeadsSql}
        GROUP BY 1, 2
        ORDER BY 1 ASC
      `),
      db.execute(sql`
        SELECT
          TO_CHAR(b.booking_date, 'YYYY-MM') AS "monthKey",
          CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
          COUNT(*)::int AS closing,
          COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE ${bookingOwnerAllSql}
          ${serviceFilterBookingsSql}
          ${yearFilterBookingsSql}
        GROUP BY 1, 2
        ORDER BY 1 ASC
      `),
    ]);

    type MonthLeadBucket = { leads: number; activeLeads: number; closedLeads: number };
    type MonthBookingBucket = { closing: number; nominal: number };

    const adminLeadsByMonth = new Map<string, MonthLeadBucket>();
    const selfLeadsByMonth = new Map<string, MonthLeadBucket>();
    for (const r of monthlyLeadsRes.rows as any[]) {
      const mk = String(r.monthKey);
      const bucket: MonthLeadBucket = {
        leads: Number(r.leads || 0),
        activeLeads: Number(r.activeLeads || 0),
        closedLeads: Number(r.closedLeads || 0),
      };
      if (r.originGroup === 'SELF_SOURCED') {
        selfLeadsByMonth.set(mk, bucket);
      } else {
        adminLeadsByMonth.set(mk, bucket);
      }
    }

    const adminBookingsByMonth = new Map<string, MonthBookingBucket>();
    const selfBookingsByMonth = new Map<string, MonthBookingBucket>();
    for (const r of monthlyBookingsRes.rows as any[]) {
      const mk = String(r.monthKey);
      const bucket: MonthBookingBucket = {
        closing: Number(r.closing || 0),
        nominal: Number(r.nominal || 0),
      };
      if (r.originGroup === 'SELF_SOURCED') {
        selfBookingsByMonth.set(mk, bucket);
      } else {
        adminBookingsByMonth.set(mk, bucket);
      }
    }

    const computeBucketMetrics = (
      leadsCount: number,
      activeCount: number,
      closingCount: number,
      nominalVal: number
    ) => ({
      totalLeads: leadsCount,
      activeLeads: activeCount,
      totalClosing: closingCount,
      totalNominal: nominalVal,
      conversionRate: leadsCount > 0 ? Number(((closingCount / leadsCount) * 100).toFixed(1)) : 0,
      nilaiPerLead: leadsCount > 0 ? Math.round(nominalVal / leadsCount) : 0,
      averageDealValue: closingCount > 0 ? Math.round(nominalVal / closingCount) : 0,
    });

    const sumLeadMap = (mp: Map<string, MonthLeadBucket>) => {
      let leads = 0;
      let activeLeads = 0;
      for (const v of mp.values()) {
        leads += v.leads;
        activeLeads += v.activeLeads;
      }
      return { leads, activeLeads };
    };
    const sumBookingMap = (mp: Map<string, MonthBookingBucket>) => {
      let closing = 0;
      let nominal = 0;
      for (const v of mp.values()) {
        closing += v.closing;
        nominal += v.nominal;
      }
      return { closing, nominal };
    };

    const adminLeadSum = sumLeadMap(adminLeadsByMonth);
    const adminBookingSum = sumBookingMap(adminBookingsByMonth);
    const selfLeadSum = sumLeadMap(selfLeadsByMonth);
    const selfBookingSum = sumBookingMap(selfBookingsByMonth);

    const adminSummaryMetrics = computeBucketMetrics(
      adminLeadSum.leads,
      adminLeadSum.activeLeads,
      adminBookingSum.closing,
      adminBookingSum.nominal
    );
    const selfSummaryMetrics = computeBucketMetrics(
      selfLeadSum.leads,
      selfLeadSum.activeLeads,
      selfBookingSum.closing,
      selfBookingSum.nominal
    );

    const summary =
      originScope === 'ADMIN_LEADS'
        ? adminSummaryMetrics
        : originScope === 'SELF_SOURCED'
        ? selfSummaryMetrics
        : computeBucketMetrics(
            adminLeadSum.leads + selfLeadSum.leads,
            adminLeadSum.activeLeads + selfLeadSum.activeLeads,
            adminBookingSum.closing + selfBookingSum.closing,
            adminBookingSum.nominal + selfBookingSum.nominal
          );

    const scopedMonthKeysRaw =
      originScope === 'ADMIN_LEADS'
        ? Array.from(new Set([...adminLeadsByMonth.keys(), ...adminBookingsByMonth.keys()])).sort()
        : originScope === 'SELF_SOURCED'
        ? Array.from(new Set([...selfLeadsByMonth.keys(), ...selfBookingsByMonth.keys()])).sort()
        : Array.from(
            new Set([
              ...adminLeadsByMonth.keys(),
              ...adminBookingsByMonth.keys(),
              ...selfLeadsByMonth.keys(),
              ...selfBookingsByMonth.keys(),
            ])
          ).sort();

    const continuousMonthKeys =
      scopedMonthKeysRaw.length > 0
        ? enumerateMonthKeys(scopedMonthKeysRaw[0], scopedMonthKeysRaw[scopedMonthKeysRaw.length - 1], 24)
        : [];

    // 4. Period Breakdown Filters
    let effectiveYearForPeriod = selectedYear;
    if (period === 'year' && !effectiveYearForPeriod) {
      effectiveYearForPeriod = availableYears[0] || jakartaNow.year;
    }

    let periodLeadDateFilter = sql``;
    let periodBookingDateFilter = sql``;
    let periodDescription = 'Seluruh periode';

    if (period === 'year' && effectiveYearForPeriod) {
      periodLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${effectiveYearForPeriod}`;
      periodBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${effectiveYearForPeriod}`;
      periodDescription = `Tahun ${effectiveYearForPeriod}`;
    } else if (period === '3m') {
      const start3m = subtractMonthsKey(jakartaNow.monthKey, 2);
      periodLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start3m}::date`;
      periodBookingDateFilter = sql`AND b.booking_date >= ${start3m}::date`;
      periodDescription = '3 bulan terakhir';
    } else if (period === '6m') {
      const start6m = subtractMonthsKey(jakartaNow.monthKey, 5);
      periodLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start6m}::date`;
      periodBookingDateFilter = sql`AND b.booking_date >= ${start6m}::date`;
      periodDescription = '6 bulan terakhir';
    } else if (period === 'custom') {
      if (rawStartDate) {
        periodLeadDateFilter = sql`${periodLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${rawStartDate}::date`;
        periodBookingDateFilter = sql`${periodBookingDateFilter} AND b.booking_date >= ${rawStartDate}::date`;
      }
      if (rawEndDate) {
        periodLeadDateFilter = sql`${periodLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${rawEndDate}::date`;
        periodBookingDateFilter = sql`${periodBookingDateFilter} AND b.booking_date <= ${rawEndDate}::date`;
      }
      periodDescription =
        rawStartDate || rawEndDate
          ? `Periode ${rawStartDate || '...'} s/d ${rawEndDate || '...'}`
          : 'Rentang kustom';
    } else if (selectedYear) {
      periodLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${selectedYear}`;
      periodBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${selectedYear}`;
      periodDescription = `Tahun ${selectedYear}`;
    }

    const [periodLeadsRes, periodBookingsRes, periodStageRes, closedDealsRes] = await Promise.all([
      db.execute(sql`
        SELECT
          CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
          COUNT(*)::int AS leads,
          COUNT(CASE WHEN NOT EXISTS (
            SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED'
          ) THEN 1 END)::int AS "activeLeads"
        FROM leads l
        WHERE ${leadOwnerAllSql}
          ${serviceFilterLeadsSql}
          ${periodLeadDateFilter}
        GROUP BY 1
      `),
      db.execute(sql`
        SELECT
          CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
          COUNT(*)::int AS closing,
          COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        WHERE ${bookingOwnerAllSql}
          ${serviceFilterBookingsSql}
          ${periodBookingDateFilter}
        GROUP BY 1
      `),
      db.execute(sql`
        SELECT
          COUNT(CASE WHEN l.stage = 'LEAD' AND NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "LEAD",
          COUNT(CASE WHEN l.stage = 'PELUANG' AND NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "PELUANG",
          COUNT(CASE WHEN l.stage = 'PENAWARAN' AND NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "PENAWARAN",
          COUNT(CASE WHEN l.stage = 'NEGOSIASI' AND NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "NEGOSIASI",
          COUNT(CASE WHEN EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "CLOSED_WON"
        FROM leads l
        WHERE ${scopedLeadOwnerSql}
          ${serviceFilterLeadsSql}
          ${periodLeadDateFilter}
      `),
      db.execute(sql`
        SELECT
          b.id AS "bookingId",
          b.booking_number AS "bookingNumber",
          b.booking_date::text AS "bookingDate",
          b.service_date::text AS "serviceDate",
          b.booked_value::numeric AS "bookedValue",
          b.status,
          l.id AS "leadId",
          l.lead_number AS "leadNumber",
          CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
          l.origin_type AS "originType",
          ls.name AS "sourceName",
          s.id AS "serviceId",
          s.code AS "serviceCode",
          s.name AS "serviceName",
          c.id AS "customerId",
          c.contact_name AS "customerName",
          c.company_name AS "customerCompany",
          COALESCE(b.registered_name, l.registered_name) AS "registeredName",
          CASE
            WHEN EXISTS (
              SELECT 1
              FROM bookings b_prev
              JOIN leads lp ON b_prev.lead_id = lp.id
              WHERE b_prev.customer_id = b.customer_id
                AND b_prev.is_deleted = false
                AND b_prev.status != 'CANCELLED'
                AND lp.is_deleted = false
                AND b_prev.id != b.id
                AND (
                  (l.origin_type = 'MARKETING_SELF_SOURCED' AND lp.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(lp.assigned_to, lp.created_by) = ${user.id})
                  OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND lp.origin_type != 'MARKETING_SELF_SOURCED')
                )
                AND (
                  b_prev.booking_date < b.booking_date
                  OR (b_prev.booking_date = b.booking_date AND b_prev.created_at < b.created_at)
                )
            ) THEN 'REPEAT'
            ELSE 'NEW'
          END AS "customerClassification",
          CASE
            WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN NULL
            ELSE uc.name
          END AS "allocatedByName",
          b.closing_attribution_status AS "closingAttributionStatus"
        FROM bookings b
        JOIN leads l ON b.lead_id = l.id
        JOIN customers c ON b.customer_id = c.id
        JOIN services s ON b.service_id = s.id
        JOIN lead_sources ls ON l.source_id = ls.id
        LEFT JOIN users uc ON l.created_by = uc.id
        WHERE ${bookingOwnerAllSql}
          ${serviceFilterBookingsSql}
          ${periodBookingDateFilter}
        ORDER BY b.booking_date DESC, b.created_at DESC
        LIMIT 250
      `),
    ]);

    const pLeadsByOrigin = { ADMIN_LEADS: { leads: 0, activeLeads: 0 }, SELF_SOURCED: { leads: 0, activeLeads: 0 } };
    for (const r of periodLeadsRes.rows as any[]) {
      const key = r.originGroup === 'SELF_SOURCED' ? 'SELF_SOURCED' : 'ADMIN_LEADS';
      pLeadsByOrigin[key] = {
        leads: Number(r.leads || 0),
        activeLeads: Number(r.activeLeads || 0),
      };
    }

    const pBookingsByOrigin = { ADMIN_LEADS: { closing: 0, nominal: 0 }, SELF_SOURCED: { closing: 0, nominal: 0 } };
    for (const r of periodBookingsRes.rows as any[]) {
      const key = r.originGroup === 'SELF_SOURCED' ? 'SELF_SOURCED' : 'ADMIN_LEADS';
      pBookingsByOrigin[key] = {
        closing: Number(r.closing || 0),
        nominal: Number(r.nominal || 0),
      };
    }

    const adminPeriodMetrics = computeBucketMetrics(
      pLeadsByOrigin.ADMIN_LEADS.leads,
      pLeadsByOrigin.ADMIN_LEADS.activeLeads,
      pBookingsByOrigin.ADMIN_LEADS.closing,
      pBookingsByOrigin.ADMIN_LEADS.nominal
    );
    const selfPeriodMetrics = computeBucketMetrics(
      pLeadsByOrigin.SELF_SOURCED.leads,
      pLeadsByOrigin.SELF_SOURCED.activeLeads,
      pBookingsByOrigin.SELF_SOURCED.closing,
      pBookingsByOrigin.SELF_SOURCED.nominal
    );

    const activePeriodBucket =
      originScope === 'ADMIN_LEADS'
        ? adminPeriodMetrics
        : originScope === 'SELF_SOURCED'
        ? selfPeriodMetrics
        : computeBucketMetrics(
            pLeadsByOrigin.ADMIN_LEADS.leads + pLeadsByOrigin.SELF_SOURCED.leads,
            pLeadsByOrigin.ADMIN_LEADS.activeLeads + pLeadsByOrigin.SELF_SOURCED.activeLeads,
            pBookingsByOrigin.ADMIN_LEADS.closing + pBookingsByOrigin.SELF_SOURCED.closing,
            pBookingsByOrigin.ADMIN_LEADS.nominal + pBookingsByOrigin.SELF_SOURCED.nominal
          );

    const monthlyTrend = continuousMonthKeys.map((monthKey) => {
      const admL = adminLeadsByMonth.get(monthKey) || { leads: 0, activeLeads: 0, closedLeads: 0 };
      const admB = adminBookingsByMonth.get(monthKey) || { closing: 0, nominal: 0 };
      const slfL = selfLeadsByMonth.get(monthKey) || { leads: 0, activeLeads: 0, closedLeads: 0 };
      const slfB = selfBookingsByMonth.get(monthKey) || { closing: 0, nominal: 0 };

      const leads =
        originScope === 'ADMIN_LEADS'
          ? admL.leads
          : originScope === 'SELF_SOURCED'
          ? slfL.leads
          : admL.leads + slfL.leads;
      const closing =
        originScope === 'ADMIN_LEADS'
          ? admB.closing
          : originScope === 'SELF_SOURCED'
          ? slfB.closing
          : admB.closing + slfB.closing;
      const nominal =
        originScope === 'ADMIN_LEADS'
          ? admB.nominal
          : originScope === 'SELF_SOURCED'
          ? slfB.nominal
          : admB.nominal + slfB.nominal;

      const conversionRate = leads > 0 ? Number(((closing / leads) * 100).toFixed(1)) : 0;
      const lbl = formatMonthLabel(monthKey);
      return {
        monthKey,
        label: lbl.short,
        fullLabel: lbl.full,
        leads,
        closing,
        nominal,
        conversionRate,
        nilaiPerLead: leads > 0 ? Math.round(nominal / leads) : 0,
        adminLeads: admL.leads,
        adminClosing: admB.closing,
        adminNominal: admB.nominal,
        selfLeads: slfL.leads,
        selfClosing: slfB.closing,
        selfNominal: slfB.nominal,
        isCurrentMonth: monthKey === jakartaNow.monthKey,
      };
    });

    const monthlyPerformance = continuousMonthKeys.map((monthKey) => {
      const admL = adminLeadsByMonth.get(monthKey) || { leads: 0, activeLeads: 0, closedLeads: 0 };
      const admB = adminBookingsByMonth.get(monthKey) || { closing: 0, nominal: 0 };
      const slfL = selfLeadsByMonth.get(monthKey) || { leads: 0, activeLeads: 0, closedLeads: 0 };
      const slfB = selfBookingsByMonth.get(monthKey) || { closing: 0, nominal: 0 };

      const leads =
        originScope === 'ADMIN_LEADS'
          ? admL.leads
          : originScope === 'SELF_SOURCED'
          ? slfL.leads
          : admL.leads + slfL.leads;
      const activeLeads =
        originScope === 'ADMIN_LEADS'
          ? admL.activeLeads
          : originScope === 'SELF_SOURCED'
          ? slfL.activeLeads
          : admL.activeLeads + slfL.activeLeads;
      const closedLeads =
        originScope === 'ADMIN_LEADS'
          ? admL.closedLeads
          : originScope === 'SELF_SOURCED'
          ? slfL.closedLeads
          : admL.closedLeads + slfL.closedLeads;
      const closing =
        originScope === 'ADMIN_LEADS'
          ? admB.closing
          : originScope === 'SELF_SOURCED'
          ? slfB.closing
          : admB.closing + slfB.closing;
      const nominal =
        originScope === 'ADMIN_LEADS'
          ? admB.nominal
          : originScope === 'SELF_SOURCED'
          ? slfB.nominal
          : admB.nominal + slfB.nominal;

      const cr = leads > 0 ? Number(((closing / leads) * 100).toFixed(1)) : 0;
      const lbl = formatMonthLabel(monthKey);
      return {
        monthKey,
        label: lbl.short,
        fullLabel: lbl.full,
        leads,
        activeLeads,
        closedLeads,
        closing,
        nominal,
        cr,
        nilaiPerLead: leads > 0 ? Math.round(nominal / leads) : 0,
        adminLeads: admL.leads,
        adminClosing: admB.closing,
        adminNominal: admB.nominal,
        selfLeads: slfL.leads,
        selfClosing: slfB.closing,
        selfNominal: slfB.nominal,
        isCurrentMonth: monthKey === jakartaNow.monthKey,
      };
    });

    const eligibleMonthsForCr = monthlyTrend.filter((m) => m.leads >= 10);
    const monthsForCrPool = eligibleMonthsForCr.length > 0 ? eligibleMonthsForCr : monthlyTrend.filter((m) => m.leads > 0);
    const bestCrMonth = [...monthsForCrPool].sort((a, b) => b.conversionRate - a.conversionRate || b.closing - a.closing)[0] || null;
    const bestNominalMonth = [...monthlyTrend]
      .filter((m) => m.nominal > 0)
      .sort((a, b) => b.nominal - a.nominal || b.closing - a.closing)[0] || null;
    const activeServicesWithData = serviceSummaries.filter((s) => s.leads > 0 || s.closing > 0);
    const bestService =
      [...activeServicesWithData].sort((a, b) => b.nominal - a.nominal || b.closing - a.closing || b.leads - a.leads)[0] || null;

    // 5. Market Analysis for this Marketing user's scoped leads
    const marketLeadsRes = await db.execute(sql`
      SELECT
        l.id,
        s.code AS "serviceCode",
        s.name AS "serviceName",
        ls.name AS "sourceName",
        l.need_description AS "needDescription",
        l.location_origin AS "locationOrigin",
        l.location_destination AS "locationDestination",
        l.passenger_count AS "passengerCount",
        l.service_date AS "serviceDate",
        l.service_end_date AS "serviceEndDate",
        c.customer_type AS "customerType",
        EXISTS (
          SELECT 1 FROM bookings b
          WHERE b.lead_id = l.id AND b.is_deleted = false AND b.status != 'CANCELLED'
        ) AS "isClosedWon"
      FROM leads l
      JOIN services s ON l.service_id = s.id
      JOIN lead_sources ls ON l.source_id = ls.id
      JOIN customers c ON l.customer_id = c.id
      WHERE ${scopedLeadOwnerSql}
        ${serviceFilterLeadsSql}
        ${yearFilterLeadsSql}
    `);

    const marketAnalysis = analyzeMarketRows(marketLeadsRes.rows as any[]);
    const stRow = (periodStageRes.rows[0] as any) || {};

    const closedDeals = (closedDealsRes.rows as any[]).map((r) => ({
      bookingId: String(r.bookingId),
      bookingNumber: String(r.bookingNumber),
      bookingDate: String(r.bookingDate),
      serviceDate: String(r.serviceDate),
      bookedValue: Number(r.bookedValue || 0),
      status: String(r.status) as 'DRAFT' | 'CONFIRMED' | 'COMPLETED',
      leadId: String(r.leadId),
      leadNumber: r.leadNumber ? String(r.leadNumber) : null,
      originGroup: (r.originGroup === 'SELF_SOURCED' ? 'SELF_SOURCED' : 'ADMIN_LEADS') as
        | 'ADMIN_LEADS'
        | 'SELF_SOURCED',
      originType: String(r.originType),
      sourceName: String(r.sourceName),
      serviceId: String(r.serviceId),
      serviceCode: String(r.serviceCode),
      serviceName: String(r.serviceName),
      customerId: String(r.customerId),
      customerName: String(r.customerName),
      customerCompany: r.customerCompany ? String(r.customerCompany) : null,
      registeredName: r.registeredName ? String(r.registeredName) : null,
      customerClassification: (r.customerClassification === 'REPEAT' ? 'REPEAT' : 'NEW') as 'NEW' | 'REPEAT',
      allocatedByName: r.allocatedByName ? String(r.allocatedByName) : null,
      closingAttributionStatus: r.closingAttributionStatus ? String(r.closingAttributionStatus) : null,
    }));

    return res.json({
      generatedAt: new Date().toISOString(),
      owner: {
        id: user.id,
        name: ownerRow?.name || user.name,
        jobTitle: ownerRow?.jobTitle || null,
        department: ownerRow?.department || null,
      },
      filters: {
        serviceId: serviceId || 'ALL',
        originScope,
        selectedService,
        period,
        year: selectedYear ? String(selectedYear) : 'ALL',
        effectiveYearForPeriod: effectiveYearForPeriod ? String(effectiveYearForPeriod) : 'ALL',
        startDate: rawStartDate || null,
        endDate: rawEndDate || null,
        periodDescription,
        availableServices: availableServicesList,
        serviceSummaries,
        availableYears,
      },
      summary: {
        totalLeads: summary.totalLeads,
        activeLeads: summary.activeLeads,
        totalClosing: summary.totalClosing,
        totalNominal: summary.totalNominal,
        conversionRate: summary.conversionRate,
        nilaiPerLead: summary.nilaiPerLead,
        averageDealValue: summary.averageDealValue,
      },
      originComparison: {
        adminLeads: {
          summary: adminSummaryMetrics,
          period: adminPeriodMetrics,
        },
        selfSourced: {
          summary: selfSummaryMetrics,
          period: selfPeriodMetrics,
        },
      },
      periodSummary: {
        periodDescription,
        leads: activePeriodBucket.totalLeads,
        activeLeads: activePeriodBucket.activeLeads,
        closing: activePeriodBucket.totalClosing,
        nominal: activePeriodBucket.totalNominal,
        cr: activePeriodBucket.conversionRate,
        nilaiPerLead: activePeriodBucket.nilaiPerLead,
        averageDealValue: activePeriodBucket.averageDealValue,
      },
      stageSummary: {
        LEAD: Number(stRow.LEAD || 0),
        PELUANG: Number(stRow.PELUANG || 0),
        PENAWARAN: Number(stRow.PENAWARAN || 0),
        NEGOSIASI: Number(stRow.NEGOSIASI || 0),
        CLOSED_WON: Number(stRow.CLOSED_WON || 0),
      },
      monthlyTrend,
      insights: {
        bestCrMonth,
        bestCrHasMinSample: eligibleMonthsForCr.length > 0,
        bestNominalMonth,
        bestService,
        totalServicesUsed: activeServicesWithData.length,
      },
      monthlyPerformance,
      closedDeals,
      marketAnalysis,
    });
  } catch (err) {
    console.error('Error building personal marketing performance report:', err);
    return res.status(500).json({
      error: 'Gagal memuat laporan performa pribadi Anda.',
      code: 'PERSONAL_REPORT_LOAD_FAILED',
    });
  }
});

const ALLOWED_EXPORT_LEAD_STATUSES = [
  'ALL',
  'ACTIVE',
  'LEAD',
  'PELUANG',
  'PENAWARAN',
  'NEGOSIASI',
  'CLOSED_WON',
  'CLOSED_LOST',
] as const;

type ExportLeadStatus = (typeof ALLOWED_EXPORT_LEAD_STATUSES)[number];

const EXPORT_LEAD_STATUS_LABELS: Record<ExportLeadStatus, string> = {
  ALL: 'Semua Status Lead',
  ACTIVE: 'Lead Aktif (Dalam Proses)',
  LEAD: 'Lead (Inbound Awal)',
  PELUANG: 'Peluang',
  PENAWARAN: 'Penawaran (SPH)',
  NEGOSIASI: 'Negosiasi',
  CLOSED_WON: 'Closing Berhasil (Closed Won)',
  CLOSED_LOST: 'Tidak Closing (Closed Lost)',
};

function parseExportLeadStatus(raw: unknown): ExportLeadStatus | null {
  const val = typeof raw === 'string' && raw.trim() ? raw.trim().toUpperCase() : 'ALL';
  if ((ALLOWED_EXPORT_LEAD_STATUSES as readonly string[]).includes(val)) {
    return val as ExportLeadStatus;
  }
  return null;
}

function parseIncludeSets(raw: unknown): Set<'summary' | 'leads' | 'bookings'> | null {
  if (typeof raw !== 'string' || !raw.trim()) {
    return new Set(['summary', 'leads', 'bookings']);
  }
  const items = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (items.length === 0) return null;
  const out = new Set<'summary' | 'leads' | 'bookings'>();
  for (const it of items) {
    if (it === 'summary' || it === 'leads' || it === 'bookings') {
      out.add(it);
    } else {
      return null;
    }
  }
  return out;
}

function buildExportLeadStatusSql(leadStatus: ExportLeadStatus) {
  switch (leadStatus) {
    case 'ALL':
      return sql``;
    case 'ACTIVE':
      return sql`AND NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage != 'CLOSED_LOST'`;
    case 'CLOSED_WON':
      return sql`AND EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED')`;
    case 'CLOSED_LOST':
      return sql`AND NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'CLOSED_LOST'`;
    case 'LEAD':
    case 'PELUANG':
    case 'PENAWARAN':
    case 'NEGOSIASI':
      return sql`AND NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = ${leadStatus}`;
  }
}

function computeExportSlaStatus(row: {
  createdAt: Date | string;
  assignedAt?: Date | string | null;
  firstResponseAt?: Date | string | null;
  effectiveStage: string;
}): 'ON_TIME' | 'DUE_SOON' | 'OVERDUE' {
  if (row.firstResponseAt || row.effectiveStage !== 'LEAD') {
    return 'ON_TIME';
  }
  const refMs = row.assignedAt
    ? new Date(row.assignedAt).getTime()
    : new Date(row.createdAt).getTime();
  const ageMinutes = Math.max(0, Math.floor((Date.now() - refMs) / 60000));
  if (ageMinutes <= 120) return 'ON_TIME';
  if (ageMinutes <= 240) return 'DUE_SOON';
  return 'OVERDUE';
}

function mapExportLeadRow(r: any) {
  const effectiveStage = String(r.effectiveStage || 'LEAD');
  return {
    id: String(r.id),
    leadNumber: String(r.leadNumber || '-'),
    createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : '',
    customerName: String(r.customerName || '-'),
    customerCompany: r.customerCompany ? String(r.customerCompany) : null,
    registeredName: r.registeredName ? String(r.registeredName) : null,
    whatsapp: r.whatsapp ? String(r.whatsapp) : null,
    customerType: String(r.customerType || 'INDIVIDUAL'),
    serviceCode: String(r.serviceCode || ''),
    serviceName: String(r.serviceName || ''),
    sourceName: String(r.sourceName || ''),
    originType: String(r.originType || ''),
    originGroupLabel: String(r.originGroupLabel || 'Lead Digital'),
    assignedToName: r.assignedToName ? String(r.assignedToName) : null,
    initialOwnerName: r.initialOwnerName ? String(r.initialOwnerName) : null,
    effectiveStage,
    priority: String(r.priority || 'MEDIUM'),
    slaStatus: computeExportSlaStatus({
      createdAt: r.createdAt,
      assignedAt: r.assignedAt,
      firstResponseAt: r.firstResponseAt,
      effectiveStage,
    }),
    budget: r.budget !== null && r.budget !== undefined ? Number(r.budget) : null,
    serviceDate: r.serviceDate ? String(r.serviceDate).slice(0, 10) : null,
    serviceEndDate: r.serviceEndDate ? String(r.serviceEndDate).slice(0, 10) : null,
    locationOrigin: r.locationOrigin ? String(r.locationOrigin) : null,
    locationDestination: r.locationDestination ? String(r.locationDestination) : null,
    passengerCount: r.passengerCount !== null && r.passengerCount !== undefined ? Number(r.passengerCount) : null,
    bookedValue: Number(r.bookedValue || 0),
    bookingCount: Number(r.bookingCount || 0),
    followUpCount: Number(r.followUpCount || 0),
    lastFollowUpAt: r.lastFollowUpAt ? new Date(r.lastFollowUpAt).toISOString() : null,
    firstResponseAt: r.firstResponseAt ? new Date(r.firstResponseAt).toISOString() : null,
    lostReason: r.lostReason ? String(r.lostReason) : null,
  };
}

function mapExportBookingRow(r: any) {
  const bookedValue = Number(r.bookedValue || 0);
  const paidAmount = Number(r.paidAmount || 0);
  return {
    bookingId: String(r.bookingId),
    bookingNumber: String(r.bookingNumber || '-'),
    leadNumber: r.leadNumber ? String(r.leadNumber) : null,
    originGroupLabel: String(r.originGroupLabel || 'Lead Digital'),
    customerName: String(r.customerName || '-'),
    customerCompany: r.customerCompany ? String(r.customerCompany) : null,
    registeredName: r.registeredName ? String(r.registeredName) : null,
    serviceCode: String(r.serviceCode || ''),
    serviceName: String(r.serviceName || ''),
    bookingDate: String(r.bookingDate || '').slice(0, 10),
    serviceDate: String(r.serviceDate || '').slice(0, 10),
    serviceEndDate: r.serviceEndDate ? String(r.serviceEndDate).slice(0, 10) : null,
    closingOwnerName: r.closingOwnerName ? String(r.closingOwnerName) : null,
    coContributorName: r.coContributorName ? String(r.coContributorName) : null,
    closingAttributionStatus: String(r.closingAttributionStatus || 'DIRECT'),
    status: String(r.status || 'CONFIRMED'),
    invoiceNumber: r.invoiceNumber ? String(r.invoiceNumber) : null,
    invoiceDate: r.invoiceDate ? String(r.invoiceDate).slice(0, 10) : null,
    invoiceStatus: String(r.invoiceStatus || 'UNPAID'),
    suratJalanNumber: r.suratJalanNumber ? String(r.suratJalanNumber) : null,
    bookedValue,
    paidAmount,
    remainingAmount: Math.max(0, bookedValue - paidAmount),
    customerClassification: (r.customerClassification === 'REPEAT' ? 'REPEAT' : 'NEW') as 'NEW' | 'REPEAT',
  };
}

/**
 * GET /api/reports/marketing-performance/export-data
 * Protected export payload for MASTER_ADMIN, SUPERVISOR, MANAGEMENT (`report:view_kpi`).
 * Strictly excludes MARKETING_SELF_SOURCED leads and bookings.
 */
reportsRouter.get(
  '/api/reports/marketing-performance/export-data',
  requireAuth,
  requirePermission('report:view_kpi'),
  async (req: Request, res: Response) => {
    const user = req.user!;
    if (!['MASTER_ADMIN', 'SUPERVISOR', 'MANAGEMENT'].includes(user.roleId)) {
      return res.status(403).json({
        error: 'Akses Ditolak: Ekspor Performa Marketing hanya untuk Master Admin, Supervisor, dan Manajemen.',
        code: 'FORBIDDEN_REPORT_ACCESS',
      });
    }

    try {
      const rawServiceId = typeof req.query.serviceId === 'string' ? req.query.serviceId.trim() : 'ALL';
      const serviceId = rawServiceId && rawServiceId !== 'ALL' ? rawServiceId : null;
      if (serviceId && !isValidUuid(serviceId)) {
        return res.status(400).json({ error: 'Format serviceId tidak valid.', code: 'INVALID_UUID' });
      }

      const rawPeriod = typeof req.query.period === 'string' ? req.query.period.trim() : 'all';
      if (!['all', 'year', '3m', '6m', 'custom'].includes(rawPeriod)) {
        return res.status(400).json({ error: 'Parameter period tidak valid.', code: 'INVALID_PERIOD' });
      }
      const period = rawPeriod as 'all' | 'year' | '3m' | '6m' | 'custom';

      const rawYear = typeof req.query.year === 'string' ? req.query.year.trim() : 'ALL';
      let selectedYear: number | null = null;
      if (rawYear !== 'ALL' && rawYear !== '') {
        const parsedY = Number(rawYear);
        if (!Number.isInteger(parsedY) || parsedY < 2020 || parsedY > 2100) {
          return res.status(400).json({ error: 'Parameter tahun tidak valid.', code: 'INVALID_YEAR' });
        }
        selectedYear = parsedY;
      }

      const rawStartDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
      const rawEndDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
      if (rawStartDate && !isValidDateInput(rawStartDate)) {
        return res.status(400).json({ error: 'Format startDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
      }
      if (rawEndDate && !isValidDateInput(rawEndDate)) {
        return res.status(400).json({ error: 'Format endDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
      }

      const leadStatus = parseExportLeadStatus(req.query.leadStatus);
      if (!leadStatus) {
        return res.status(400).json({ error: 'Parameter leadStatus tidak valid.', code: 'INVALID_LEAD_STATUS' });
      }

      const includeSets = parseIncludeSets(req.query.includeSets);
      if (!includeSets) {
        return res.status(400).json({ error: 'Parameter includeSets tidak valid.', code: 'INVALID_EXPORT_SETS' });
      }

      const jakartaNow = getJakartaCurrentYearMonth();

      let selectedService: { id: string; code: string; name: string } | null = null;
      if (serviceId) {
        const srvRes = await db.execute(sql`
          SELECT id, code, name
          FROM services
          WHERE id = ${serviceId} AND is_active = true AND category IN ('SALES', 'SPECIAL')
          LIMIT 1
        `);
        const sRow = srvRes.rows[0] as any;
        if (!sRow) {
          return res.status(404).json({ error: 'Layanan tidak ditemukan atau tidak aktif.', code: 'SERVICE_NOT_FOUND' });
        }
        selectedService = { id: String(sRow.id), code: String(sRow.code), name: String(sRow.name) };
      }

      let effectiveYearForPeriod = selectedYear;
      if (period === 'year' && !effectiveYearForPeriod) {
        const maxYRes = await db.execute(sql`
          SELECT MAX(EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int)::int AS max_y
          FROM leads l
          WHERE l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED'
        `);
        effectiveYearForPeriod = Number((maxYRes.rows[0] as any)?.max_y || jakartaNow.year);
      }

      let periodLeadDateFilter = sql``;
      let periodBookingDateFilter = sql``;
      let periodDescription = 'Seluruh periode';

      if (period === 'year' && effectiveYearForPeriod) {
        periodLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${effectiveYearForPeriod}`;
        periodBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${effectiveYearForPeriod}`;
        periodDescription = `Tahun ${effectiveYearForPeriod}`;
      } else if (period === '3m') {
        const start3m = subtractMonthsKey(jakartaNow.monthKey, 2);
        periodLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start3m}::date`;
        periodBookingDateFilter = sql`AND b.booking_date >= ${start3m}::date`;
        periodDescription = '3 bulan terakhir';
      } else if (period === '6m') {
        const start6m = subtractMonthsKey(jakartaNow.monthKey, 5);
        periodLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start6m}::date`;
        periodBookingDateFilter = sql`AND b.booking_date >= ${start6m}::date`;
        periodDescription = '6 bulan terakhir';
      } else if (period === 'custom') {
        if (rawStartDate) {
          periodLeadDateFilter = sql`${periodLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${rawStartDate}::date`;
          periodBookingDateFilter = sql`${periodBookingDateFilter} AND b.booking_date >= ${rawStartDate}::date`;
        }
        if (rawEndDate) {
          periodLeadDateFilter = sql`${periodLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${rawEndDate}::date`;
          periodBookingDateFilter = sql`${periodBookingDateFilter} AND b.booking_date <= ${rawEndDate}::date`;
        }
        periodDescription =
          rawStartDate || rawEndDate
            ? `Periode ${rawStartDate || '...'} s/d ${rawEndDate || '...'}`
            : 'Rentang kustom';
      } else if (selectedYear) {
        periodLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${selectedYear}`;
        periodBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${selectedYear}`;
        periodDescription = `Tahun ${selectedYear}`;
      }

      const serviceFilterLeadsSql = serviceId ? sql`AND l.service_id = ${serviceId}` : sql``;
      const serviceFilterBookingsSql = serviceId ? sql`AND b.service_id = ${serviceId}` : sql``;
      const leadStatusSql = buildExportLeadStatusSql(leadStatus);

      const [stageSummaryRes, monthlyLeadsRes, monthlyBookingsRes, periodMarketerRes, leadsRes, bookingsRes] =
        await Promise.all([
          db.execute(sql`
            SELECT
              COUNT(*)::int AS "totalLeads",
              COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'LEAD' THEN 1 END)::int AS "LEAD",
              COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'PELUANG' THEN 1 END)::int AS "PELUANG",
              COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'PENAWARAN' THEN 1 END)::int AS "PENAWARAN",
              COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'NEGOSIASI' THEN 1 END)::int AS "NEGOSIASI",
              COUNT(CASE WHEN EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "CLOSED_WON",
              COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'CLOSED_LOST' THEN 1 END)::int AS "CLOSED_LOST"
            FROM leads l
            WHERE l.is_deleted = false
              AND l.origin_type != 'MARKETING_SELF_SOURCED'
              ${serviceFilterLeadsSql}
              ${periodLeadDateFilter}
          `),
          includeSets.has('summary')
            ? db.execute(sql`
                SELECT
                  TO_CHAR(l.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS "monthKey",
                  COUNT(*)::int AS leads
                FROM leads l
                WHERE l.is_deleted = false
                  AND l.origin_type != 'MARKETING_SELF_SOURCED'
                  ${serviceFilterLeadsSql}
                  ${periodLeadDateFilter}
                GROUP BY 1
                ORDER BY 1 ASC
              `)
            : Promise.resolve({ rows: [] as any[] }),
          db.execute(sql`
            SELECT
              TO_CHAR(b.booking_date, 'YYYY-MM') AS "monthKey",
              COUNT(*)::int AS closing,
              COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
            FROM bookings b
            JOIN leads l ON b.lead_id = l.id
            WHERE b.is_deleted = false
              AND b.status != 'CANCELLED'
              AND l.is_deleted = false
              AND l.origin_type != 'MARKETING_SELF_SOURCED'
              ${serviceFilterBookingsSql}
              ${periodBookingDateFilter}
            GROUP BY 1
            ORDER BY 1 ASC
          `),
          includeSets.has('summary')
            ? db.execute(sql`
                SELECT
                  u.id,
                  u.name,
                  u.job_title AS "jobTitle",
                  u.department,
                  COALESCE(ld.leads, 0)::int AS leads,
                  COALESCE(bk.closing, 0)::int AS closing,
                  COALESCE(bk.nominal, 0)::numeric AS nominal
                FROM users u
                LEFT JOIN (
                  SELECT l.assigned_to AS user_id, COUNT(*)::int AS leads
                  FROM leads l
                  WHERE l.is_deleted = false
                    AND l.origin_type != 'MARKETING_SELF_SOURCED'
                    AND l.assigned_to IS NOT NULL
                    ${serviceFilterLeadsSql}
                    ${periodLeadDateFilter}
                  GROUP BY l.assigned_to
                ) ld ON ld.user_id = u.id
                LEFT JOIN (
                  SELECT b.closing_owner_id AS user_id, COUNT(*)::int AS closing, COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
                  FROM bookings b
                  JOIN leads l ON b.lead_id = l.id
                  WHERE b.is_deleted = false
                    AND b.status != 'CANCELLED'
                    AND b.closing_owner_id IS NOT NULL
                    AND l.is_deleted = false
                    AND l.origin_type != 'MARKETING_SELF_SOURCED'
                    ${serviceFilterBookingsSql}
                    ${periodBookingDateFilter}
                  GROUP BY b.closing_owner_id
                ) bk ON bk.user_id = u.id
                WHERE u.role_id = 'MARKETING' AND u.is_active = true
                ORDER BY u.name ASC
              `)
            : Promise.resolve({ rows: [] as any[] }),
          includeSets.has('leads')
            ? db.execute(sql`
                SELECT
                  l.id,
                  l.lead_number AS "leadNumber",
                  l.created_at AS "createdAt",
                  l.assigned_at AS "assignedAt",
                  l.first_response_at AS "firstResponseAt",
                  c.contact_name AS "customerName",
                  c.company_name AS "customerCompany",
                  l.registered_name AS "registeredName",
                  c.whatsapp,
                  c.customer_type AS "customerType",
                  s.code AS "serviceCode",
                  s.name AS "serviceName",
                  ls.name AS "sourceName",
                  l.origin_type AS "originType",
                  CASE
                    WHEN l.origin_type = 'DIGITAL_MARKETING' THEN 'Lead Digital'
                    ELSE 'Lead Lainnya'
                  END AS "originGroupLabel",
                  ua.name AS "assignedToName",
                  ui.name AS "initialOwnerName",
                  CASE
                    WHEN EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 'CLOSED_WON'
                    WHEN l.stage = 'CLOSED_WON' THEN 'NEGOSIASI'
                    ELSE l.stage
                  END AS "effectiveStage",
                  l.priority,
                  l.budget::numeric AS budget,
                  l.service_date::text AS "serviceDate",
                  l.service_end_date::text AS "serviceEndDate",
                  l.location_origin AS "locationOrigin",
                  l.location_destination AS "locationDestination",
                  l.passenger_count AS "passengerCount",
                  l.lost_reason AS "lostReason",
                  COALESCE(bk_agg.booked_value, 0)::numeric AS "bookedValue",
                  COALESCE(bk_agg.booking_count, 0)::int AS "bookingCount",
                  COALESCE(fu_agg.fu_count, 0)::int AS "followUpCount",
                  fu_agg.last_fu_at AS "lastFollowUpAt"
                FROM leads l
                JOIN customers c ON l.customer_id = c.id
                JOIN services s ON l.service_id = s.id
                JOIN lead_sources ls ON l.source_id = ls.id
                LEFT JOIN users ua ON l.assigned_to = ua.id
                LEFT JOIN users ui ON l.initial_owner_id = ui.id
                LEFT JOIN (
                  SELECT bx.lead_id, COUNT(*)::int AS booking_count, COALESCE(SUM(bx.booked_value), 0)::numeric AS booked_value
                  FROM bookings bx
                  WHERE bx.is_deleted = false AND bx.status != 'CANCELLED'
                  GROUP BY bx.lead_id
                ) bk_agg ON bk_agg.lead_id = l.id
                LEFT JOIN (
                  SELECT fu.lead_id, COUNT(*)::int AS fu_count, MAX(fu.created_at) AS last_fu_at
                  FROM follow_ups fu
                  GROUP BY fu.lead_id
                ) fu_agg ON fu_agg.lead_id = l.id
                WHERE l.is_deleted = false
                  AND l.origin_type != 'MARKETING_SELF_SOURCED'
                  ${serviceFilterLeadsSql}
                  ${periodLeadDateFilter}
                  ${leadStatusSql}
                ORDER BY l.created_at DESC
                LIMIT 5000
              `)
            : Promise.resolve({ rows: [] as any[] }),
          includeSets.has('bookings')
            ? db.execute(sql`
                SELECT
                  b.id AS "bookingId",
                  b.booking_number AS "bookingNumber",
                  l.lead_number AS "leadNumber",
                  CASE
                    WHEN l.origin_type = 'DIGITAL_MARKETING' THEN 'Lead Digital'
                    ELSE 'Lead Lainnya'
                  END AS "originGroupLabel",
                  c.contact_name AS "customerName",
                  c.company_name AS "customerCompany",
                  COALESCE(b.registered_name, l.registered_name) AS "registeredName",
                  s.code AS "serviceCode",
                  s.name AS "serviceName",
                  b.booking_date::text AS "bookingDate",
                  b.service_date::text AS "serviceDate",
                  b.service_end_date::text AS "serviceEndDate",
                  uo.name AS "closingOwnerName",
                  uc.name AS "coContributorName",
                  b.closing_attribution_status AS "closingAttributionStatus",
                  b.status,
                  b.invoice_number AS "invoiceNumber",
                  b.invoice_date::text AS "invoiceDate",
                  COALESCE(b.invoice_status, 'UNPAID') AS "invoiceStatus",
                  b.surat_jalan_number AS "suratJalanNumber",
                  b.booked_value::numeric AS "bookedValue",
                  COALESCE(pay_agg.paid_amount, 0)::numeric AS "paidAmount",
                  CASE
                    WHEN EXISTS (
                      SELECT 1
                      FROM bookings b_prev
                      JOIN leads lp ON b_prev.lead_id = lp.id
                      WHERE b_prev.customer_id = b.customer_id
                        AND b_prev.is_deleted = false
                        AND b_prev.status != 'CANCELLED'
                        AND lp.is_deleted = false
                        AND lp.origin_type != 'MARKETING_SELF_SOURCED'
                        AND b_prev.id != b.id
                        AND (
                          b_prev.booking_date < b.booking_date
                          OR (b_prev.booking_date = b.booking_date AND b_prev.created_at < b.created_at)
                        )
                    ) THEN 'REPEAT'
                    ELSE 'NEW'
                  END AS "customerClassification"
                FROM bookings b
                JOIN leads l ON b.lead_id = l.id
                JOIN customers c ON b.customer_id = c.id
                JOIN services s ON b.service_id = s.id
                LEFT JOIN users uo ON b.closing_owner_id = uo.id
                LEFT JOIN users uc ON b.co_contributor_id = uc.id
                LEFT JOIN (
                  SELECT p.booking_id, COALESCE(SUM(p.amount), 0)::numeric AS paid_amount
                  FROM payments p
                  GROUP BY p.booking_id
                ) pay_agg ON pay_agg.booking_id = b.id
                WHERE b.is_deleted = false
                  AND b.status != 'CANCELLED'
                  AND l.is_deleted = false
                  AND l.origin_type != 'MARKETING_SELF_SOURCED'
                  ${serviceFilterBookingsSql}
                  ${periodBookingDateFilter}
                ORDER BY b.booking_date DESC, b.created_at DESC
                LIMIT 5000
              `)
            : Promise.resolve({ rows: [] as any[] }),
        ]);

      const stRow = (stageSummaryRes.rows[0] as any) || {};
      const totalLeads = Number(stRow.totalLeads || 0);

      let totalClosing = 0;
      let totalNominal = 0;
      const bookingsByMonth = new Map<string, { closing: number; nominal: number }>();
      for (const r of monthlyBookingsRes.rows as any[]) {
        const closing = Number(r.closing || 0);
        const nominal = Number(r.nominal || 0);
        totalClosing += closing;
        totalNominal += nominal;
        bookingsByMonth.set(String(r.monthKey), { closing, nominal });
      }

      const leadsByMonth = new Map<string, number>();
      for (const r of monthlyLeadsRes.rows as any[]) {
        leadsByMonth.set(String(r.monthKey), Number(r.leads || 0));
      }

      const allMonthKeys = Array.from(new Set([...leadsByMonth.keys(), ...bookingsByMonth.keys()])).sort();
      const continuousKeys =
        allMonthKeys.length > 0 ? enumerateMonthKeys(allMonthKeys[0], allMonthKeys[allMonthKeys.length - 1], 24) : [];

      const monthlyTrend = continuousKeys.map((mk) => {
        const leads = leadsByMonth.get(mk) || 0;
        const b = bookingsByMonth.get(mk) || { closing: 0, nominal: 0 };
        return {
          fullLabel: formatMonthLabel(mk).full,
          leads,
          closing: b.closing,
          nominal: b.nominal,
          conversionRate: leads > 0 ? Number(((b.closing / leads) * 100).toFixed(1)) : 0,
        };
      });

      const marketersRawAll = (periodMarketerRes.rows as any[]).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        jobTitle: r.jobTitle || null,
        department: r.department || null,
        leads: Number(r.leads || 0),
        closing: Number(r.closing || 0),
        nominal: Number(r.nominal || 0),
      }));
      const marketersFiltered = selectedService
        ? marketersRawAll.filter(
            (m) => doesSpecialistMatchService(m, selectedService!.code) || m.leads > 0 || m.closing > 0
          )
        : marketersRawAll;
      const rankBundle = computeMarketerRanking(marketersFiltered, PERIOD_MIN_LEADS);
      const marketerRanking = [
        ...rankBundle.ranked.map((m, idx) => ({
          rank: idx + 1,
          name: m.name,
          department: m.department || m.jobTitle || null,
          leads: m.leads,
          closing: m.closing,
          cr: m.cr,
          nominal: m.nominal,
          nilaiPerLead: m.nilaiPerLead,
          score: m.score,
          meetsThreshold: true,
        })),
        ...rankBundle.smallSample.map((m) => ({
          rank: null,
          name: m.name,
          department: m.department || m.jobTitle || null,
          leads: m.leads,
          closing: m.closing,
          cr: m.cr,
          nominal: m.nominal,
          nilaiPerLead: m.nilaiPerLead,
          score: m.score,
          meetsThreshold: false,
        })),
      ];

      const leads = (leadsRes.rows as any[]).map(mapExportLeadRow);
      const bookings = (bookingsRes.rows as any[]).map(mapExportBookingRow);

      return res.json({
        mode: 'GLOBAL',
        generatedAt: new Date().toISOString(),
        filters: {
          serviceLabel: selectedService ? selectedService.name : 'Semua Layanan Hiba',
          serviceCode: selectedService ? selectedService.code : 'ALL',
          periodDescription,
          leadStatus,
          leadStatusLabel: EXPORT_LEAD_STATUS_LABELS[leadStatus],
        },
        summary: {
          totalLeads,
          totalClosing,
          totalNominal,
          conversionRate: totalLeads > 0 ? Number(((totalClosing / totalLeads) * 100).toFixed(1)) : 0,
          filteredLeadsCount: leads.length,
          filteredBookingsCount: bookings.length,
          leadStatusBreakdown: {
            LEAD: Number(stRow.LEAD || 0),
            PELUANG: Number(stRow.PELUANG || 0),
            PENAWARAN: Number(stRow.PENAWARAN || 0),
            NEGOSIASI: Number(stRow.NEGOSIASI || 0),
            CLOSED_WON: Number(stRow.CLOSED_WON || 0),
            CLOSED_LOST: Number(stRow.CLOSED_LOST || 0),
          },
        },
        monthlyTrend: includeSets.has('summary') ? monthlyTrend : [],
        marketerRanking: includeSets.has('summary') ? marketerRanking : [],
        leads,
        bookings,
      });
    } catch (err) {
      console.error('Error building global marketing export data:', err);
      return res.status(500).json({
        error: 'Gagal menyiapkan data ekspor performa marketing.',
        code: 'REPORT_EXPORT_FAILED',
      });
    }
  }
);

/**
 * GET /api/reports/my-personal-performance/export-data
 * Strictly restricted to MARKETING role and scoped exclusively to the authenticated marketer's records.
 */
reportsRouter.get('/api/reports/my-personal-performance/export-data', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  if (user.roleId !== 'MARKETING') {
    return res.status(403).json({
      error: 'Akses Ditolak: Ekspor Performa Pribadi hanya tersedia untuk akun Marketing.',
      code: 'FORBIDDEN_PERSONAL_REPORT',
    });
  }

  try {
    const rawServiceId = typeof req.query.serviceId === 'string' ? req.query.serviceId.trim() : 'ALL';
    const serviceId = rawServiceId && rawServiceId !== 'ALL' ? rawServiceId : null;
    if (serviceId && !isValidUuid(serviceId)) {
      return res.status(400).json({ error: 'Format serviceId tidak valid.', code: 'INVALID_UUID' });
    }

    const rawOriginScope = typeof req.query.originScope === 'string' ? req.query.originScope.trim().toUpperCase() : 'ALL';
    if (!['ALL', 'ADMIN_LEADS', 'SELF_SOURCED'].includes(rawOriginScope)) {
      return res.status(400).json({ error: 'Parameter originScope tidak valid.', code: 'INVALID_ORIGIN_SCOPE' });
    }
    const originScope = rawOriginScope as 'ALL' | 'ADMIN_LEADS' | 'SELF_SOURCED';

    const rawPeriod = typeof req.query.period === 'string' ? req.query.period.trim() : 'all';
    if (!['all', 'year', '3m', '6m', 'custom'].includes(rawPeriod)) {
      return res.status(400).json({ error: 'Parameter period tidak valid.', code: 'INVALID_PERIOD' });
    }
    const period = rawPeriod as 'all' | 'year' | '3m' | '6m' | 'custom';

    const rawYear = typeof req.query.year === 'string' ? req.query.year.trim() : 'ALL';
    let selectedYear: number | null = null;
    if (rawYear !== 'ALL' && rawYear !== '') {
      const parsedY = Number(rawYear);
      if (!Number.isInteger(parsedY) || parsedY < 2020 || parsedY > 2100) {
        return res.status(400).json({ error: 'Parameter tahun tidak valid.', code: 'INVALID_YEAR' });
      }
      selectedYear = parsedY;
    }

    const rawStartDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const rawEndDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    if (rawStartDate && !isValidDateInput(rawStartDate)) {
      return res.status(400).json({ error: 'Format startDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
    }
    if (rawEndDate && !isValidDateInput(rawEndDate)) {
      return res.status(400).json({ error: 'Format endDate tidak valid (YYYY-MM-DD).', code: 'INVALID_DATE' });
    }

    const leadStatus = parseExportLeadStatus(req.query.leadStatus);
    if (!leadStatus) {
      return res.status(400).json({ error: 'Parameter leadStatus tidak valid.', code: 'INVALID_LEAD_STATUS' });
    }

    const includeSets = parseIncludeSets(req.query.includeSets);
    if (!includeSets) {
      return res.status(400).json({ error: 'Parameter includeSets tidak valid.', code: 'INVALID_EXPORT_SETS' });
    }

    const jakartaNow = getJakartaCurrentYearMonth();

    const leadOwnerAdminSql = sql`l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED' AND l.assigned_to = ${user.id}`;
    const leadOwnerSelfSql = sql`l.is_deleted = false AND l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id}`;
    const leadOwnerAllSql = sql`l.is_deleted = false AND (
      (l.origin_type != 'MARKETING_SELF_SOURCED' AND l.assigned_to = ${user.id})
      OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
    )`;

    const bookingOwnerAdminSql = sql`b.is_deleted = false AND b.status != 'CANCELLED' AND l.is_deleted = false AND l.origin_type != 'MARKETING_SELF_SOURCED' AND b.closing_owner_id = ${user.id}`;
    const bookingOwnerSelfSql = sql`b.is_deleted = false AND b.status != 'CANCELLED' AND l.is_deleted = false AND l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id}`;
    const bookingOwnerAllSql = sql`b.is_deleted = false AND b.status != 'CANCELLED' AND l.is_deleted = false AND (
      (l.origin_type != 'MARKETING_SELF_SOURCED' AND b.closing_owner_id = ${user.id})
      OR (l.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(l.assigned_to, l.created_by) = ${user.id})
    )`;

    const scopedLeadOwnerSql =
      originScope === 'ADMIN_LEADS'
        ? leadOwnerAdminSql
        : originScope === 'SELF_SOURCED'
        ? leadOwnerSelfSql
        : leadOwnerAllSql;

    const scopedBookingOwnerSql =
      originScope === 'ADMIN_LEADS'
        ? bookingOwnerAdminSql
        : originScope === 'SELF_SOURCED'
        ? bookingOwnerSelfSql
        : bookingOwnerAllSql;

    let selectedService: { id: string; code: string; name: string } | null = null;
    if (serviceId) {
      const srvRes = await db.execute(sql`
        SELECT id, code, name
        FROM services
        WHERE id = ${serviceId} AND is_active = true AND category IN ('SALES', 'SPECIAL')
        LIMIT 1
      `);
      const sRow = srvRes.rows[0] as any;
      if (!sRow) {
        return res.status(404).json({ error: 'Layanan tidak ditemukan atau tidak aktif.', code: 'SERVICE_NOT_FOUND' });
      }
      selectedService = { id: String(sRow.id), code: String(sRow.code), name: String(sRow.name) };
    }

    let effectiveYearForPeriod = selectedYear;
    if (period === 'year' && !effectiveYearForPeriod) {
      const maxYRes = await db.execute(sql`
        SELECT MAX(EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int)::int AS max_y
        FROM leads l
        WHERE ${leadOwnerAllSql}
      `);
      effectiveYearForPeriod = Number((maxYRes.rows[0] as any)?.max_y || jakartaNow.year);
    }

    let periodLeadDateFilter = sql``;
    let periodBookingDateFilter = sql``;
    let periodDescription = 'Seluruh periode';

    if (period === 'year' && effectiveYearForPeriod) {
      periodLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${effectiveYearForPeriod}`;
      periodBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${effectiveYearForPeriod}`;
      periodDescription = `Tahun ${effectiveYearForPeriod}`;
    } else if (period === '3m') {
      const start3m = subtractMonthsKey(jakartaNow.monthKey, 2);
      periodLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start3m}::date`;
      periodBookingDateFilter = sql`AND b.booking_date >= ${start3m}::date`;
      periodDescription = '3 bulan terakhir';
    } else if (period === '6m') {
      const start6m = subtractMonthsKey(jakartaNow.monthKey, 5);
      periodLeadDateFilter = sql`AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${start6m}::date`;
      periodBookingDateFilter = sql`AND b.booking_date >= ${start6m}::date`;
      periodDescription = '6 bulan terakhir';
    } else if (period === 'custom') {
      if (rawStartDate) {
        periodLeadDateFilter = sql`${periodLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${rawStartDate}::date`;
        periodBookingDateFilter = sql`${periodBookingDateFilter} AND b.booking_date >= ${rawStartDate}::date`;
      }
      if (rawEndDate) {
        periodLeadDateFilter = sql`${periodLeadDateFilter} AND (l.created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${rawEndDate}::date`;
        periodBookingDateFilter = sql`${periodBookingDateFilter} AND b.booking_date <= ${rawEndDate}::date`;
      }
      periodDescription =
        rawStartDate || rawEndDate
          ? `Periode ${rawStartDate || '...'} s/d ${rawEndDate || '...'}`
          : 'Rentang kustom';
    } else if (selectedYear) {
      periodLeadDateFilter = sql`AND EXTRACT(YEAR FROM (l.created_at AT TIME ZONE 'Asia/Jakarta'))::int = ${selectedYear}`;
      periodBookingDateFilter = sql`AND EXTRACT(YEAR FROM b.booking_date)::int = ${selectedYear}`;
      periodDescription = `Tahun ${selectedYear}`;
    }

    const serviceFilterLeadsSql = serviceId ? sql`AND l.service_id = ${serviceId}` : sql``;
    const serviceFilterBookingsSql = serviceId ? sql`AND b.service_id = ${serviceId}` : sql``;
    const leadStatusSql = buildExportLeadStatusSql(leadStatus);

    const originScopeLabel =
      originScope === 'ADMIN_LEADS'
        ? 'Lead Digital'
        : originScope === 'SELF_SOURCED'
        ? 'Lead Pribadi (Prospek Mandiri)'
        : 'Semua Sumber (Lead Digital & Pribadi)';

    const [stageSummaryRes, originLeadsRes, originBookingsRes, monthlyLeadsRes, monthlyBookingsRes, leadsRes, bookingsRes] =
      await Promise.all([
        db.execute(sql`
          SELECT
            COUNT(*)::int AS "totalLeads",
            COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "activeLeads",
            COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'LEAD' THEN 1 END)::int AS "LEAD",
            COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'PELUANG' THEN 1 END)::int AS "PELUANG",
            COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'PENAWARAN' THEN 1 END)::int AS "PENAWARAN",
            COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'NEGOSIASI' THEN 1 END)::int AS "NEGOSIASI",
            COUNT(CASE WHEN EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "CLOSED_WON",
            COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') AND l.stage = 'CLOSED_LOST' THEN 1 END)::int AS "CLOSED_LOST"
          FROM leads l
          WHERE ${scopedLeadOwnerSql}
            ${serviceFilterLeadsSql}
            ${periodLeadDateFilter}
        `),
        db.execute(sql`
          SELECT
            CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
            COUNT(*)::int AS leads,
            COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 1 END)::int AS "activeLeads"
          FROM leads l
          WHERE ${leadOwnerAllSql}
            ${serviceFilterLeadsSql}
            ${periodLeadDateFilter}
          GROUP BY 1
        `),
        db.execute(sql`
          SELECT
            CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
            COUNT(*)::int AS closing,
            COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
          FROM bookings b
          JOIN leads l ON b.lead_id = l.id
          WHERE ${bookingOwnerAllSql}
            ${serviceFilterBookingsSql}
            ${periodBookingDateFilter}
          GROUP BY 1
        `),
        includeSets.has('summary')
          ? db.execute(sql`
              SELECT
                TO_CHAR(l.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS "monthKey",
                CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
                COUNT(*)::int AS leads
              FROM leads l
              WHERE ${scopedLeadOwnerSql}
                ${serviceFilterLeadsSql}
                ${periodLeadDateFilter}
              GROUP BY 1, 2
              ORDER BY 1 ASC
            `)
          : Promise.resolve({ rows: [] as any[] }),
        includeSets.has('summary')
          ? db.execute(sql`
              SELECT
                TO_CHAR(b.booking_date, 'YYYY-MM') AS "monthKey",
                CASE WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'SELF_SOURCED' ELSE 'ADMIN_LEADS' END AS "originGroup",
                COUNT(*)::int AS closing,
                COALESCE(SUM(b.booked_value), 0)::numeric AS nominal
              FROM bookings b
              JOIN leads l ON b.lead_id = l.id
              WHERE ${scopedBookingOwnerSql}
                ${serviceFilterBookingsSql}
                ${periodBookingDateFilter}
              GROUP BY 1, 2
              ORDER BY 1 ASC
            `)
          : Promise.resolve({ rows: [] as any[] }),
        includeSets.has('leads')
          ? db.execute(sql`
              SELECT
                l.id,
                l.lead_number AS "leadNumber",
                l.created_at AS "createdAt",
                l.assigned_at AS "assignedAt",
                l.first_response_at AS "firstResponseAt",
                c.contact_name AS "customerName",
                c.company_name AS "customerCompany",
                l.registered_name AS "registeredName",
                c.whatsapp,
                c.customer_type AS "customerType",
                s.code AS "serviceCode",
                s.name AS "serviceName",
                ls.name AS "sourceName",
                l.origin_type AS "originType",
                CASE
                  WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'Lead Pribadi (Mandiri)'
                  WHEN l.origin_type = 'DIGITAL_MARKETING' THEN 'Lead Digital'
                  ELSE 'Lead Lainnya'
                END AS "originGroupLabel",
                ua.name AS "assignedToName",
                ui.name AS "initialOwnerName",
                CASE
                  WHEN EXISTS (SELECT 1 FROM bookings bx WHERE bx.lead_id = l.id AND bx.is_deleted = false AND bx.status != 'CANCELLED') THEN 'CLOSED_WON'
                  WHEN l.stage = 'CLOSED_WON' THEN 'NEGOSIASI'
                  ELSE l.stage
                END AS "effectiveStage",
                l.priority,
                l.budget::numeric AS budget,
                l.service_date::text AS "serviceDate",
                l.service_end_date::text AS "serviceEndDate",
                l.location_origin AS "locationOrigin",
                l.location_destination AS "locationDestination",
                l.passenger_count AS "passengerCount",
                l.lost_reason AS "lostReason",
                COALESCE(bk_agg.booked_value, 0)::numeric AS "bookedValue",
                COALESCE(bk_agg.booking_count, 0)::int AS "bookingCount",
                COALESCE(fu_agg.fu_count, 0)::int AS "followUpCount",
                fu_agg.last_fu_at AS "lastFollowUpAt"
              FROM leads l
              JOIN customers c ON l.customer_id = c.id
              JOIN services s ON l.service_id = s.id
              JOIN lead_sources ls ON l.source_id = ls.id
              LEFT JOIN users ua ON l.assigned_to = ua.id
              LEFT JOIN users ui ON l.initial_owner_id = ui.id
              LEFT JOIN (
                SELECT bx.lead_id, COUNT(*)::int AS booking_count, COALESCE(SUM(bx.booked_value), 0)::numeric AS booked_value
                FROM bookings bx
                WHERE bx.is_deleted = false AND bx.status != 'CANCELLED'
                GROUP BY bx.lead_id
              ) bk_agg ON bk_agg.lead_id = l.id
              LEFT JOIN (
                SELECT fu.lead_id, COUNT(*)::int AS fu_count, MAX(fu.created_at) AS last_fu_at
                FROM follow_ups fu
                GROUP BY fu.lead_id
              ) fu_agg ON fu_agg.lead_id = l.id
              WHERE ${scopedLeadOwnerSql}
                ${serviceFilterLeadsSql}
                ${periodLeadDateFilter}
                ${leadStatusSql}
              ORDER BY l.created_at DESC
              LIMIT 5000
            `)
          : Promise.resolve({ rows: [] as any[] }),
        includeSets.has('bookings')
          ? db.execute(sql`
              SELECT
                b.id AS "bookingId",
                b.booking_number AS "bookingNumber",
                l.lead_number AS "leadNumber",
                CASE
                  WHEN l.origin_type = 'MARKETING_SELF_SOURCED' THEN 'Lead Pribadi (Mandiri)'
                  WHEN l.origin_type = 'DIGITAL_MARKETING' THEN 'Lead Digital'
                  ELSE 'Lead Lainnya'
                END AS "originGroupLabel",
                c.contact_name AS "customerName",
                c.company_name AS "customerCompany",
                COALESCE(b.registered_name, l.registered_name) AS "registeredName",
                s.code AS "serviceCode",
                s.name AS "serviceName",
                b.booking_date::text AS "bookingDate",
                b.service_date::text AS "serviceDate",
                b.service_end_date::text AS "serviceEndDate",
                uo.name AS "closingOwnerName",
                uc.name AS "coContributorName",
                b.closing_attribution_status AS "closingAttributionStatus",
                b.status,
                b.invoice_number AS "invoiceNumber",
                b.invoice_date::text AS "invoiceDate",
                COALESCE(b.invoice_status, 'UNPAID') AS "invoiceStatus",
                b.surat_jalan_number AS "suratJalanNumber",
                b.booked_value::numeric AS "bookedValue",
                COALESCE(pay_agg.paid_amount, 0)::numeric AS "paidAmount",
                CASE
                  WHEN EXISTS (
                    SELECT 1
                    FROM bookings b_prev
                    JOIN leads lp ON b_prev.lead_id = lp.id
                    WHERE b_prev.customer_id = b.customer_id
                      AND b_prev.is_deleted = false
                      AND b_prev.status != 'CANCELLED'
                      AND lp.is_deleted = false
                      AND b_prev.id != b.id
                      AND (
                        (l.origin_type = 'MARKETING_SELF_SOURCED' AND lp.origin_type = 'MARKETING_SELF_SOURCED' AND COALESCE(lp.assigned_to, lp.created_by) = ${user.id})
                        OR (l.origin_type != 'MARKETING_SELF_SOURCED' AND lp.origin_type != 'MARKETING_SELF_SOURCED')
                      )
                      AND (
                        b_prev.booking_date < b.booking_date
                        OR (b_prev.booking_date = b.booking_date AND b_prev.created_at < b.created_at)
                      )
                  ) THEN 'REPEAT'
                  ELSE 'NEW'
                END AS "customerClassification"
              FROM bookings b
              JOIN leads l ON b.lead_id = l.id
              JOIN customers c ON b.customer_id = c.id
              JOIN services s ON b.service_id = s.id
              LEFT JOIN users uo ON b.closing_owner_id = uo.id
              LEFT JOIN users uc ON b.co_contributor_id = uc.id
              LEFT JOIN (
                SELECT p.booking_id, COALESCE(SUM(p.amount), 0)::numeric AS paid_amount
                FROM payments p
                GROUP BY p.booking_id
              ) pay_agg ON pay_agg.booking_id = b.id
              WHERE ${scopedBookingOwnerSql}
                ${serviceFilterBookingsSql}
                ${periodBookingDateFilter}
              ORDER BY b.booking_date DESC, b.created_at DESC
              LIMIT 5000
            `)
          : Promise.resolve({ rows: [] as any[] }),
      ]);

    const originLeadStats = { ADMIN_LEADS: { leads: 0, activeLeads: 0 }, SELF_SOURCED: { leads: 0, activeLeads: 0 } };
    for (const r of originLeadsRes.rows as any[]) {
      const k = r.originGroup === 'SELF_SOURCED' ? 'SELF_SOURCED' : 'ADMIN_LEADS';
      originLeadStats[k] = {
        leads: Number(r.leads || 0),
        activeLeads: Number(r.activeLeads || 0),
      };
    }

    const originBookingStats = { ADMIN_LEADS: { closing: 0, nominal: 0 }, SELF_SOURCED: { closing: 0, nominal: 0 } };
    for (const r of originBookingsRes.rows as any[]) {
      const k = r.originGroup === 'SELF_SOURCED' ? 'SELF_SOURCED' : 'ADMIN_LEADS';
      originBookingStats[k] = {
        closing: Number(r.closing || 0),
        nominal: Number(r.nominal || 0),
      };
    }

    const buildBucket = (lCount: number, aCount: number, cCount: number, nom: number) => ({
      totalLeads: lCount,
      activeLeads: aCount,
      totalClosing: cCount,
      totalNominal: nom,
      conversionRate: lCount > 0 ? Number(((cCount / lCount) * 100).toFixed(1)) : 0,
      nilaiPerLead: lCount > 0 ? Math.round(nom / lCount) : 0,
      averageDealValue: cCount > 0 ? Math.round(nom / cCount) : 0,
    });

    const adminBucket = buildBucket(
      originLeadStats.ADMIN_LEADS.leads,
      originLeadStats.ADMIN_LEADS.activeLeads,
      originBookingStats.ADMIN_LEADS.closing,
      originBookingStats.ADMIN_LEADS.nominal
    );
    const selfBucket = buildBucket(
      originLeadStats.SELF_SOURCED.leads,
      originLeadStats.SELF_SOURCED.activeLeads,
      originBookingStats.SELF_SOURCED.closing,
      originBookingStats.SELF_SOURCED.nominal
    );

    const activeSummary =
      originScope === 'ADMIN_LEADS'
        ? adminBucket
        : originScope === 'SELF_SOURCED'
        ? selfBucket
        : buildBucket(
            adminBucket.totalLeads + selfBucket.totalLeads,
            adminBucket.activeLeads + selfBucket.activeLeads,
            adminBucket.totalClosing + selfBucket.totalClosing,
            adminBucket.totalNominal + selfBucket.totalNominal
          );

    const admMonthLeads = new Map<string, number>();
    const slfMonthLeads = new Map<string, number>();
    for (const r of monthlyLeadsRes.rows as any[]) {
      const mk = String(r.monthKey);
      if (r.originGroup === 'SELF_SOURCED') slfMonthLeads.set(mk, Number(r.leads || 0));
      else admMonthLeads.set(mk, Number(r.leads || 0));
    }

    const admMonthBk = new Map<string, { closing: number; nominal: number }>();
    const slfMonthBk = new Map<string, { closing: number; nominal: number }>();
    for (const r of monthlyBookingsRes.rows as any[]) {
      const mk = String(r.monthKey);
      const val = { closing: Number(r.closing || 0), nominal: Number(r.nominal || 0) };
      if (r.originGroup === 'SELF_SOURCED') slfMonthBk.set(mk, val);
      else admMonthBk.set(mk, val);
    }

    const allMonthKeys = Array.from(
      new Set([...admMonthLeads.keys(), ...slfMonthLeads.keys(), ...admMonthBk.keys(), ...slfMonthBk.keys()])
    ).sort();
    const continuousKeys =
      allMonthKeys.length > 0 ? enumerateMonthKeys(allMonthKeys[0], allMonthKeys[allMonthKeys.length - 1], 24) : [];

    const monthlyTrend = continuousKeys.map((mk) => {
      const adminLeads = admMonthLeads.get(mk) || 0;
      const selfLeads = slfMonthLeads.get(mk) || 0;
      const admB = admMonthBk.get(mk) || { closing: 0, nominal: 0 };
      const slfB = slfMonthBk.get(mk) || { closing: 0, nominal: 0 };
      const leads = adminLeads + selfLeads;
      const closing = admB.closing + slfB.closing;
      const nominal = admB.nominal + slfB.nominal;
      return {
        fullLabel: formatMonthLabel(mk).full,
        leads,
        closing,
        nominal,
        conversionRate: leads > 0 ? Number(((closing / leads) * 100).toFixed(1)) : 0,
        adminLeads,
        adminClosing: admB.closing,
        adminNominal: admB.nominal,
        selfLeads,
        selfClosing: slfB.closing,
        selfNominal: slfB.nominal,
      };
    });

    const stRow = (stageSummaryRes.rows[0] as any) || {};
    const leads = (leadsRes.rows as any[]).map(mapExportLeadRow);
    const bookings = (bookingsRes.rows as any[]).map(mapExportBookingRow);

    return res.json({
      mode: 'PERSONAL',
      generatedAt: new Date().toISOString(),
      ownerName: user.name,
      filters: {
        serviceLabel: selectedService ? selectedService.name : 'Semua Layanan Hiba',
        serviceCode: selectedService ? selectedService.code : 'ALL',
        periodDescription,
        originScope,
        originScopeLabel,
        leadStatus,
        leadStatusLabel: EXPORT_LEAD_STATUS_LABELS[leadStatus],
      },
      summary: {
        totalLeads: activeSummary.totalLeads,
        activeLeads: activeSummary.activeLeads,
        totalClosing: activeSummary.totalClosing,
        totalNominal: activeSummary.totalNominal,
        conversionRate: activeSummary.conversionRate,
        nilaiPerLead: activeSummary.nilaiPerLead,
        averageDealValue: activeSummary.averageDealValue,
        filteredLeadsCount: leads.length,
        filteredBookingsCount: bookings.length,
        leadStatusBreakdown: {
          LEAD: Number(stRow.LEAD || 0),
          PELUANG: Number(stRow.PELUANG || 0),
          PENAWARAN: Number(stRow.PENAWARAN || 0),
          NEGOSIASI: Number(stRow.NEGOSIASI || 0),
          CLOSED_WON: Number(stRow.CLOSED_WON || 0),
          CLOSED_LOST: Number(stRow.CLOSED_LOST || 0),
        },
      },
      originComparison: {
        adminLeads: adminBucket,
        selfSourced: selfBucket,
      },
      monthlyTrend: includeSets.has('summary') ? monthlyTrend : [],
      leads,
      bookings,
    });
  } catch (err) {
    console.error('Error building personal marketing export data:', err);
    return res.status(500).json({
      error: 'Gagal menyiapkan data ekspor performa pribadi.',
      code: 'PERSONAL_REPORT_EXPORT_FAILED',
    });
  }
});

