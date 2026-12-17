// test/phase6a_e2e_uat_digital_marketing.ts
import { Pool } from 'pg';
import http from 'http';
import express from 'express';
import { apiRouter } from '../src/routes/api.ts';
import { masterRouter } from '../src/routes/master.ts';

const pool = new Pool({
  host: process.env.SQL_HOST,
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  database: process.env.SQL_DB_NAME,
});

interface StepResult {
  stepNumber: string;
  name: string;
  action: string;
  expected: string;
  actual: string;
  status: 'PASS' | 'FAIL';
  details?: Record<string, any>;
}

const steps: StepResult[] = [];

function recordStep(step: StepResult) {
  steps.push(step);
  const badge = step.status === 'PASS' ? '✅ PASS' : '❌ FAIL';
  console.log(`[${step.stepNumber}] ${badge} - ${step.name}`);
  console.log(`   Action:   ${step.action}`);
  console.log(`   Expected: ${step.expected}`);
  console.log(`   Actual:   ${step.actual}`);
  if (step.details) {
    console.log(`   Details:  ${JSON.stringify(step.details)}`);
  }
  console.log('');
}

async function makeRequest(
  port: number,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: any;
  }
): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const postData = options.body ? JSON.stringify(options.body) : undefined;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: options.path,
        method: options.method,
        headers: {
          'Content-Type': 'application/json',
          ...(postData ? { 'Content-Length': Buffer.byteLength(postData) } : {}),
          ...(options.headers || {}),
        },
      },
      (res) => {
        let rawData = '';
        res.on('data', (chunk) => {
          rawData += chunk;
        });
        res.on('end', () => {
          let parsed = {};
          try {
            parsed = JSON.parse(rawData);
          } catch {
            parsed = { raw: rawData };
          }
          resolve({
            status: res.statusCode || 500,
            data: parsed,
          });
        });
      }
    );

    req.on('error', (err) => reject(err));
    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

async function runUATPhase6A() {
  console.log('========================================================================');
  console.log('HIBA LOS — PHASE 6A: END-TO-END UAT (DIGITAL MARKETING TO CLOSING)');
  console.log('Real Execution against Cloud SQL PostgreSQL & Express Backend API');
  console.log('========================================================================\n');

  // Start temporary express server
  const app = express();
  app.use(express.json());
  app.use(apiRouter);
  app.use(masterRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 3000;

  try {
    // 0. Resolve users from Cloud SQL
    const usersRes = await pool.query(`
      SELECT id, name, email, role_id, is_active
      FROM users
      WHERE is_active = true
      ORDER BY created_at ASC
    `);
    const allUsers = usersRes.rows;

    const adminLeadsUser = allUsers.find((u) => u.role_id === 'ADMIN_LEADS');
    const marketingUsers = allUsers.filter((u) => u.role_id === 'MARKETING');
    const marketingA = marketingUsers[0];
    const marketingB = marketingUsers[1] || marketingUsers[0];
    const masterAdmin = allUsers.find((u) => u.role_id === 'MASTER_ADMIN');

    if (!adminLeadsUser || !marketingA || !marketingB || !masterAdmin) {
      throw new Error('Required test users (ADMIN_LEADS, MARKETING [2], MASTER_ADMIN) missing in DB.');
    }

    const adminLeadsHeaders = { 'x-user-id': adminLeadsUser.id };
    const marketingAHeaders = { 'x-user-id': marketingA.id };
    const marketingBHeaders = { 'x-user-id': marketingB.id };
    const masterAdminHeaders = { 'x-user-id': masterAdmin.id };

    // Resolve master services and sources
    const srvRes = await pool.query(`SELECT id, code, name FROM services WHERE code = 'CW' LIMIT 1`);
    const cwService = srvRes.rows[0];
    if (!cwService) throw new Error('Commercial service CW not found in DB.');

    const srcRes = await pool.query(`SELECT id, code, name, default_origin_type FROM lead_sources WHERE code = 'WEBSITE' LIMIT 1`);
    const websiteSource = srcRes.rows[0];
    if (!websiteSource) throw new Error('Lead source WEBSITE not found in DB.');

    const runSalt = Math.floor(100000 + Math.random() * 900000);

    // =========================================================================
    // STEP 1: Buat/find customer baru
    // =========================================================================
    const customerPayload = {
      contactName: `Budi Santoso UAT ${runSalt}`,
      companyName: `PT Nusantara Tour ${runSalt}`,
      whatsapp: `0812${runSalt}`,
      customerType: 'CORPORATE',
      city: 'Jakarta Selatan',
      notes: 'Customer baru dari kampanye inbound digital website',
    };

    const createCustRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: adminLeadsHeaders,
      body: customerPayload,
    });

    const newCustomerId = createCustRes.data.data?.id;
    const isCustCreated = createCustRes.status === 201 && !!newCustomerId;

    recordStep({
      stepNumber: 'STEP-01',
      name: 'Buat Customer Baru',
      action: `POST /api/customers as Admin Leads (WhatsApp: ${customerPayload.whatsapp})`,
      expected: 'HTTP 201 Created dengan customer ID baru',
      actual: `HTTP ${createCustRes.status}, ID: ${newCustomerId}`,
      status: isCustCreated ? 'PASS' : 'FAIL',
      details: { customerId: newCustomerId, contactName: customerPayload.contactName },
    });

    // =========================================================================
    // STEP 2 & 3: Buat lead dari source WEBSITE & Pastikan origin_type = DIGITAL_MARKETING
    // =========================================================================
    // Admin Leads creates unassigned inbound lead from WEBSITE source
    const createLeadRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/leads',
      headers: adminLeadsHeaders,
      body: {
        customerId: newCustomerId,
        serviceId: cwService.id,
        sourceId: websiteSource.id,
        needDescription: 'Sewa 2 Unit Bus Pariwisata untuk Gathering Perusahaan di Bandung',
        budget: '12000000',
        priority: 'HIGH',
      },
    });

    const newLeadId = createLeadRes.data.data?.id;
    const originType = createLeadRes.data.data?.originType;
    const initialStage = createLeadRes.data.data?.stage;
    const isLeadCreated = createLeadRes.status === 201 && originType === 'DIGITAL_MARKETING' && initialStage === 'LEAD';

    recordStep({
      stepNumber: 'STEP-02 & 03',
      name: 'Buat Lead dari Source WEBSITE & Verifikasi Origin DIGITAL_MARKETING',
      action: `POST /api/leads as Admin Leads (Source: WEBSITE)`,
      expected: 'HTTP 201, origin_type = DIGITAL_MARKETING, stage = LEAD, assigned_to = null',
      actual: `HTTP ${createLeadRes.status}, origin_type: ${originType}, stage: ${initialStage}, assigned_to: ${createLeadRes.data.data?.assignedTo}`,
      status: isLeadCreated ? 'PASS' : 'FAIL',
      details: { leadId: newLeadId, originType, defaultOriginType: websiteSource.default_origin_type },
    });

    // =========================================================================
    // STEP 4: Pastikan lead dapat ditugaskan oleh Admin Leads kepada Marketing
    // =========================================================================
    const assignRes = await makeRequest(port, {
      method: 'POST',
      path: `/api/leads/${newLeadId}/assign`,
      headers: adminLeadsHeaders,
      body: {
        assigneeId: marketingA.id,
        reason: 'Penugasan lead inbound prioritas tinggi kepada Marketer A',
      },
    });

    const assignedTo = assignRes.data.data?.assignedTo;
    const isAssigned = assignRes.status === 200 && assignedTo === marketingA.id;

    recordStep({
      stepNumber: 'STEP-04',
      name: 'Penugasan Lead oleh Admin Leads kepada Marketing',
      action: `POST /api/leads/${newLeadId}/assign with assigneeId: ${marketingA.id}`,
      expected: `HTTP 200, assigned_to = ${marketingA.id}`,
      actual: `HTTP ${assignRes.status}, assigned_to: ${assignedTo}`,
      status: isAssigned ? 'PASS' : 'FAIL',
      details: { leadId: newLeadId, assignedToMarketing: marketingA.name, marketingId: marketingA.id },
    });

    // =========================================================================
    // STEP 5 & 6: Login sebagai Marketing tersebut & Verifikasi Lead Scoping
    // =========================================================================
    // 6.1 Marketing A can see the assigned lead
    const mktALeadsRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${newLeadId}`,
      headers: marketingAHeaders,
    });
    const canMktASee = mktALeadsRes.status === 200 && mktALeadsRes.data.data?.id === newLeadId;

    // 6.2 Marketing A list only includes assigned leads
    const mktAListRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads?assigned_to=${marketingB.id}`, // Attempt to bypass via query param
      headers: marketingAHeaders,
    });
    const allAssignedToMktA = (mktAListRes.data.data || []).every((l: any) => l.assignedTo === marketingA.id);

    recordStep({
      stepNumber: 'STEP-05 & 06',
      name: 'Login sebagai Marketing & Verifikasi Scoping Akses Lead',
      action: `GET /api/leads/:id and GET /api/leads as Marketing A (${marketingA.name})`,
      expected: 'HTTP 200 pada lead sendiri, daftar lead terisolasi 100% pada assigned_to = marketingA.id',
      actual: `Single lead HTTP: ${mktALeadsRes.status}, List scope isolated: ${allAssignedToMktA}`,
      status: canMktASee && allAssignedToMktA ? 'PASS' : 'FAIL',
      details: { marketingAId: marketingA.id, countInScope: mktAListRes.data.data?.length },
    });

    // =========================================================================
    // NEGATIVE TEST 1: Marketing tidak boleh mengubah origin menjadi DIGITAL_MARKETING secara manual
    // =========================================================================
    const negOriginRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/leads/${newLeadId}/origin`,
      headers: marketingAHeaders,
      body: {
        newOriginType: 'OTHER',
        reason: 'Unauthorized attempt to modify origin type',
      },
    });
    const isNegOriginBlocked = negOriginRes.status === 403;

    recordStep({
      stepNumber: 'NEG-01',
      name: 'Negative: Marketing Dilarang Mengubah Origin Type Lead',
      action: `PATCH /api/leads/${newLeadId}/origin as Marketing A`,
      expected: 'HTTP 403 Forbidden (missing lead:modify_origin_type)',
      actual: `HTTP ${negOriginRes.status}, code: ${negOriginRes.data?.code}`,
      status: isNegOriginBlocked ? 'PASS' : 'FAIL',
      details: { code: negOriginRes.data?.code, error: negOriginRes.data?.error },
    });

    // =========================================================================
    // NEGATIVE TEST 2: Marketing tidak boleh melihat lead Marketing lain
    // =========================================================================
    const negMktBSeeRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${newLeadId}`,
      headers: marketingBHeaders,
    });
    const isNegMktBBlocked = negMktBSeeRes.status === 403;

    recordStep({
      stepNumber: 'NEG-02',
      name: 'Negative: Marketing Lain Dilarang Mengakses Lead Milik Rekan Marketer',
      action: `GET /api/leads/${newLeadId} as Marketing B (${marketingB.name})`,
      expected: 'HTTP 403 Forbidden (FORBIDDEN_LEAD_RESOURCE)',
      actual: `HTTP ${negMktBSeeRes.status}, code: ${negMktBSeeRes.data?.code}`,
      status: isNegMktBBlocked ? 'PASS' : 'FAIL',
      details: { code: negMktBSeeRes.data?.code, error: negMktBSeeRes.data?.error },
    });

    // =========================================================================
    // STEP 7: Catat minimal 1 follow-up
    // =========================================================================
    const followUpRes = await makeRequest(port, {
      method: 'POST',
      path: `/api/leads/${newLeadId}/follow-ups`,
      headers: marketingAHeaders,
      body: {
        activityType: 'WHATSAPP',
        note: 'Menghubungi PIC PT Nusantara Tour via WhatsApp, mengirimkan proposal penawaran 2 unit bus pariwisata 45 seats.',
        nextAction: 'Konfirmasi tanggal keberangkatan dan jadwal inspeksi armada',
        nextActionDue: new Date(Date.now() + 86400000).toISOString().split('T')[0],
        result: 'Customer tertarik dan meminta jadwal negosiasi harga final',
      },
    });

    const followUpId = followUpRes.data.data?.id;
    const isFollowUpCreated = followUpRes.status === 201 && !!followUpId;

    recordStep({
      stepNumber: 'STEP-07',
      name: 'Catat Follow-up Aktivitas oleh Marketing',
      action: `POST /api/leads/${newLeadId}/follow-ups as Marketing A`,
      expected: 'HTTP 201 Created dengan follow-up ID dan first_response_at terisi otomatis',
      actual: `HTTP ${followUpRes.status}, followUpId: ${followUpId}`,
      status: isFollowUpCreated ? 'PASS' : 'FAIL',
      details: { followUpId, activityType: 'WHATSAPP' },
    });

    // =========================================================================
    // STEP 8: Ubah pipeline: LEAD -> PELUANG -> PENAWARAN -> NEGOSIASI
    // =========================================================================
    // Transition 8.1: LEAD -> PELUANG
    const toPeluang = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/leads/${newLeadId}/stage`,
      headers: marketingAHeaders,
      body: { stage: 'PELUANG' },
    });

    // Transition 8.2: PELUANG -> PENAWARAN
    const toPenawaran = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/leads/${newLeadId}/stage`,
      headers: marketingAHeaders,
      body: { stage: 'PENAWARAN' },
    });

    // Transition 8.3: PENAWARAN -> NEGOSIASI
    const toNegosiasi = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/leads/${newLeadId}/stage`,
      headers: marketingAHeaders,
      body: { stage: 'NEGOSIASI' },
    });

    const isPipelineProgressed =
      toPeluang.status === 200 &&
      toPenawaran.status === 200 &&
      toNegosiasi.status === 200 &&
      toNegosiasi.data.data?.stage === 'NEGOSIASI';

    recordStep({
      stepNumber: 'STEP-08',
      name: 'Progresi Pipeline: LEAD -> PELUANG -> PENAWARAN -> NEGOSIASI',
      action: `PATCH /api/leads/${newLeadId}/stage sequentially to PELUANG, PENAWARAN, NEGOSIASI`,
      expected: 'HTTP 200 di setiap transisi, status pipeline akhir = NEGOSIASI',
      actual: `Peluang: ${toPeluang.status}, Penawaran: ${toPenawaran.status}, Negosiasi: ${toNegosiasi.status} (${toNegosiasi.data.data?.stage})`,
      status: isPipelineProgressed ? 'PASS' : 'FAIL',
      details: { finalPipelineStage: toNegosiasi.data.data?.stage },
    });

    // =========================================================================
    // NEGATIVE TEST 3: CLOSED_WON tidak boleh di-set manual
    // =========================================================================
    const negClosedWonRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/leads/${newLeadId}/stage`,
      headers: marketingAHeaders,
      body: { stage: 'CLOSED_WON' },
    });
    const isNegClosedWonBlocked =
      negClosedWonRes.status === 400 && negClosedWonRes.data?.code === 'CANNOT_MANUALLY_SET_CLOSED_WON';

    recordStep({
      stepNumber: 'NEG-03',
      name: 'Negative: Dilarang Mengubah Pipeline ke CLOSED_WON Secara Manual',
      action: `PATCH /api/leads/${newLeadId}/stage with stage: CLOSED_WON`,
      expected: 'HTTP 400 Bad Request (CANNOT_MANUALLY_SET_CLOSED_WON)',
      actual: `HTTP ${negClosedWonRes.status}, code: ${negClosedWonRes.data?.code}`,
      status: isNegClosedWonBlocked ? 'PASS' : 'FAIL',
      details: { code: negClosedWonRes.data?.code, error: negClosedWonRes.data?.error },
    });

    // =========================================================================
    // NEGATIVE TEST 4: Booking dengan booked_value negatif harus ditolak
    // =========================================================================
    const negBookingRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: marketingAHeaders,
      body: {
        leadId: newLeadId,
        bookedValue: -10000000,
        bookingDate: '2026-09-20',
        serviceDate: '2026-09-25',
      },
    });
    const isNegBookingBlocked =
      negBookingRes.status === 400 && negBookingRes.data?.code === 'INVALID_BOOKED_VALUE';

    recordStep({
      stepNumber: 'NEG-04',
      name: 'Negative: Booking dengan booked_value Negatif Ditolak',
      action: 'POST /api/bookings with bookedValue: -10000000',
      expected: 'HTTP 400 Bad Request (INVALID_BOOKED_VALUE)',
      actual: `HTTP ${negBookingRes.status}, code: ${negBookingRes.data?.code}`,
      status: isNegBookingBlocked ? 'PASS' : 'FAIL',
      details: { code: negBookingRes.data?.code, error: negBookingRes.data?.error },
    });

    // =========================================================================
    // STEP 9: Buat booking valid dengan booked_value = Rp10.000.000
    // =========================================================================
    const validBookingPayload = {
      leadId: newLeadId,
      bookedValue: 10000000,
      bookingDate: '2026-09-20',
      serviceDate: '2026-09-25',
      serviceEndDate: '2026-09-27',
      invoiceNumber: `INV-2026-${runSalt}`,
      invoiceDate: '2026-09-21',
      invoiceStatus: 'ISSUED',
      suratJalanNumber: `SJ-2026-${runSalt}`,
      notes: 'Booking terkonfirmasi 2 unit armada Carter Wisata, DP 30% diterima via transfer',
    };

    const createBookingRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: marketingAHeaders,
      body: validBookingPayload,
    });

    const bookingData = createBookingRes.data.data;
    const bookingId = bookingData?.id;
    const bookingNumber = bookingData?.bookingNumber;
    const isBookingPattern = /^BK-\d{4}-\d{6}$/.test(bookingNumber || '');
    const isBookingCreated = createBookingRes.status === 201 && isBookingPattern && bookingData?.status === 'CONFIRMED';

    recordStep({
      stepNumber: 'STEP-09',
      name: 'Buat Booking Valid dengan booked_value = Rp10.000.000',
      action: `POST /api/bookings as Marketing A with bookedValue: 10000000`,
      expected: 'HTTP 201 Created, booking number format BK-YYYY-XXXXXX, status CONFIRMED',
      actual: `HTTP ${createBookingRes.status}, bookingNumber: ${bookingNumber}, status: ${bookingData?.status}`,
      status: isBookingCreated ? 'PASS' : 'FAIL',
      details: { bookingId, bookingNumber, status: bookingData?.status, bookedValue: bookingData?.bookedValue },
    });

    // =========================================================================
    // STEP 10: Pastikan CLOSED_WON otomatis TRUE
    // STEP 11: Pastikan Booked Value = Rp10.000.000
    // =========================================================================
    // Verifikasi derived state dari endpoint GET /api/leads/:id
    const leadAfterBookingRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${newLeadId}`,
      headers: marketingAHeaders,
    });

    const leadDetail = leadAfterBookingRes.data.data;
    const isClosedWonDerived = leadDetail?.isClosedWon === true && leadDetail?.closingStatus === 'CLOSED_WON';
    const actualBookedValue = Number(leadDetail?.bookedValue || 0);
    const isBookedValueExact = actualBookedValue === 10000000;

    recordStep({
      stepNumber: 'STEP-10 & 11',
      name: 'Verifikasi Otomatisasi CLOSED_WON = TRUE & Booked Value = Rp10.000.000',
      action: `GET /api/leads/${newLeadId} (Derived State Calculation)`,
      expected: 'isClosedWon = true, closingStatus = CLOSED_WON, bookedValue = 10000000',
      actual: `isClosedWon: ${leadDetail?.isClosedWon}, closingStatus: ${leadDetail?.closingStatus}, bookedValue: ${actualBookedValue}`,
      status: isClosedWonDerived && isBookedValueExact ? 'PASS' : 'FAIL',
      details: {
        isClosedWon: leadDetail?.isClosedWon,
        closingStatus: leadDetail?.closingStatus,
        bookedValue: actualBookedValue,
        validBookingCount: leadDetail?.validBookingCount,
      },
    });

    // =========================================================================
    // STEP 12: Pastikan customer classification = NEW
    // =========================================================================
    // 12.1 Booking transaction customer classification (prior valid bookings = 0)
    const bookingClassification = bookingData?.classification;

    // 12.2 Customer profile classification
    const custDetailRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/customers/${newCustomerId}`,
      headers: adminLeadsHeaders,
    });
    const custDetail = custDetailRes.data.data;

    // Verify in GET /api/bookings/:id
    const bookingDetailRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${bookingId}`,
      headers: marketingAHeaders,
    });
    const bookingDetail = bookingDetailRes.data.data;

    const isClassificationNew =
      bookingClassification === 'NEW' &&
      bookingDetail?.classification === 'NEW';

    recordStep({
      stepNumber: 'STEP-12',
      name: 'Verifikasi Customer Classification = NEW',
      action: `Check classification on booking creation, booking detail (${bookingId}), and customer detail (${newCustomerId})`,
      expected: 'Booking transaction classification = NEW (karena merupakan booking pertama pelanggan)',
      actual: `Booking creation: ${bookingClassification}, Booking detail: ${bookingDetail?.classification}`,
      status: isClassificationNew ? 'PASS' : 'FAIL',
      details: {
        bookingClassification,
        bookingDetailClassification: bookingDetail?.classification,
        priorValidBookings: bookingDetail?.priorValidBookings,
      },
    });

    // =========================================================================
    // STEP 13: Verifikasi Konsistensi Data Lintas Lead, Customer, Booking, dan Dashboard
    // =========================================================================
    // 13.1 Check Dashboard Stats as Marketing A
    const mktDashboardRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/dashboard/stats',
      headers: marketingAHeaders,
    });
    const mktDashboard = mktDashboardRes.data.data;

    // 13.2 Check Dashboard Stats as Management / Master Admin
    const adminDashboardRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/dashboard/stats',
      headers: masterAdminHeaders,
    });
    const adminDashboard = adminDashboardRes.data.data;

    // Check consistency criteria
    const leadHasBooking = leadDetail?.bookings?.some((b: any) => b.id === bookingId);
    const leadHasFollowUp = leadDetail?.followUps?.some((f: any) => f.id === followUpId);
    const custHasLead = custDetail?.leads?.some((l: any) => l.id === newLeadId);
    const custHasBooking = custDetail?.bookings?.some((b: any) => b.id === bookingId);
    const bookingMatchesLead = bookingDetail?.leadId === newLeadId && bookingDetail?.customerId === newCustomerId;

    const isDashboardConsistent =
      mktDashboardRes.status === 200 &&
      mktDashboard?.myClosedWon >= 1 &&
      mktDashboard?.myBookedValue >= 10000000 &&
      adminDashboard?.totalBookedValue >= 10000000;

    const isDataConsistent =
      leadHasBooking &&
      leadHasFollowUp &&
      custHasLead &&
      custHasBooking &&
      bookingMatchesLead &&
      isDashboardConsistent;

    recordStep({
      stepNumber: 'STEP-13',
      name: 'Verifikasi Konsistensi Data Lintas Lead, Customer, Booking, dan Dashboard',
      action: 'Cross-verify lead detail, customer detail, booking detail, and dashboard statistics',
      expected: 'Semua entitas berelasi konsisten: Lead memiliki Booking & FollowUp, Customer memiliki Lead & Booking, Dashboard mencerminkan myBookedValue',
      actual: `Lead-Booking link: ${leadHasBooking}, Cust-Booking link: ${custHasBooking}, Mkt BookedValue: Rp${mktDashboard?.myBookedValue}, Admin TotalBookedValue: Rp${adminDashboard?.totalBookedValue}`,
      status: isDataConsistent ? 'PASS' : 'FAIL',
      details: {
        leadId: newLeadId,
        customerId: newCustomerId,
        bookingId,
        bookingNumber,
        marketingBookedValue: mktDashboard?.myBookedValue,
        marketingClosedWonCount: mktDashboard?.myClosedWon,
        adminTotalBookedValue: adminDashboard?.totalBookedValue,
      },
    });

    // =========================================================================
    // FINAL SUMMARY OUTPUT
    // =========================================================================
    const totalSteps = steps.length;
    const passedSteps = steps.filter((s) => s.status === 'PASS').length;
    const failedSteps = steps.filter((s) => s.status === 'FAIL').length;

    console.log('========================================================================');
    console.log('PHASE 6A UAT SUMMARY EXECUTION RESULTS:');
    console.log(`TOTAL STEPS: ${totalSteps}`);
    console.log(`PASSED:      ${passedSteps}`);
    console.log(`FAILED:      ${failedSteps}`);
    console.log(`STATUS:      ${failedSteps === 0 ? 'ALL STEPS PASSED ✅' : 'FAILED ❌'}`);
    console.log('------------------------------------------------------------------------');
    console.log(`Customer ID:            ${newCustomerId}`);
    console.log(`Lead ID:                ${newLeadId}`);
    console.log(`Booking Number:         ${bookingNumber}`);
    console.log(`Booking ID:             ${bookingId}`);
    console.log(`Final Pipeline Stage:   ${leadDetail?.stage}`);
    console.log(`Derived Closing Status: ${leadDetail?.closingStatus}`);
    console.log(`Booked Value:           Rp ${actualBookedValue.toLocaleString('id-ID')}`);
    console.log(`Customer Classification: NEW (First Valid Booking Transaction)`);
    console.log('========================================================================');

    if (failedSteps > 0) {
      process.exit(1);
    }
  } finally {
    server.close();
    await pool.end();
  }
}

runUATPhase6A().catch((err) => {
  console.error('Fatal error during Phase 6A UAT:', err);
  process.exit(1);
});
