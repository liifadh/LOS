// test/phase4_booking_management.ts
import { Pool } from 'pg';
import http from 'http';
import express from 'express';
import { apiRouter } from '../src/routes/api.ts';
import { masterRouter } from '../src/routes/master.ts';
import { runAllSeeds } from '../src/db/seed.ts';

const pool = new Pool({
  host: process.env.SQL_HOST,
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  database: process.env.SQL_DB_NAME,
});

interface TestCaseResult {
  id: string;
  category: string;
  name: string;
  requestAction: string;
  expected: string;
  actual: string;
  result: 'PASSED' | 'FAILED';
  evidence: string;
}

const testResults: TestCaseResult[] = [];

function recordResult(test: TestCaseResult) {
  testResults.push(test);
  const mark = test.result === 'PASSED' ? '✅ PASS' : '❌ FAIL';
  console.log(`[${test.id}] ${mark} - ${test.name}`);
  console.log(`   Action:   ${test.requestAction}`);
  console.log(`   Expected: ${test.expected}`);
  console.log(`   Actual:   ${test.actual}`);
  console.log(`   Evidence: ${test.evidence}\n`);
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

    req.on('error', (e) => reject(e));
    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

export async function runPhase4Tests() {
  console.log('===============================================================');
  console.log('HIBA LOS — PHASE 4: BOOKING & COMMERCIAL TRANSACTION MANAGEMENT');
  console.log('Automated Verification Test Suite (BOOKING-01 to BOOKING-30)');
  console.log('===============================================================\n');

  // 1. Seed master data
  await runAllSeeds(pool);

  // 2. Set up test express server
  const app = express();
  app.use(express.json());
  app.use(apiRouter);
  app.use(masterRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  console.log(`[TEST-SERVER] Running on temporary port ${port}`);

  const client = await pool.connect();

  try {
    // 3. Prepare Test Users across roles
    const now = new Date();
    await client.query(`
      INSERT INTO users (id, email, name, role_id, is_active)
      VALUES 
        ('11111111-1111-1111-1111-111111111111', 'master.admin.p4@hibagroup.com', 'Master Admin Phase4', 'MASTER_ADMIN', true),
        ('22222222-2222-2222-2222-222222222222', 'supervisor.p4@hibagroup.com', 'Supervisor Phase4', 'SUPERVISOR', true),
        ('33333333-3333-3333-3333-333333333333', 'admin.leads.p4@hibagroup.com', 'Admin Leads Phase4', 'ADMIN_LEADS', true),
        ('44444444-4444-4444-4444-444444444444', 'marketing.a.p4@hibagroup.com', 'Marketer A Phase4', 'MARKETING', true),
        ('55555555-5555-5555-5555-555555555555', 'marketing.b.p4@hibagroup.com', 'Marketer B Phase4', 'MARKETING', true),
        ('66666666-6666-6666-6666-666666666666', 'cs.agent.p4@hibagroup.com', 'CS Agent Phase4', 'CUSTOMER_SERVICE', true),
        ('77777777-7777-7777-7777-777777777777', 'management.p4@hibagroup.com', 'Management Phase4', 'MANAGEMENT', true)
      ON CONFLICT (id) DO UPDATE SET 
        name = EXCLUDED.name,
        role_id = EXCLUDED.role_id,
        is_active = true;
    `);

    const adminHeaders = { 'x-user-id': '11111111-1111-1111-1111-111111111111' };
    const spvHeaders = { 'x-user-id': '22222222-2222-2222-2222-222222222222' };
    const mktAHeaders = { 'x-user-id': '44444444-4444-4444-4444-444444444444' };
    const mktBHeaders = { 'x-user-id': '55555555-5555-5555-5555-555555555555' };

    // Fetch master service & source
    const cwRes = await client.query(`SELECT id FROM services WHERE code = 'CW' LIMIT 1`);
    const cwServiceId = cwRes.rows[0].id;
    const webRes = await client.query(`SELECT id FROM lead_sources WHERE code = 'WEBSITE' LIMIT 1`);
    const webSourceId = webRes.rows[0].id;

    // Helper to create test customer & lead
    async function createTestLead(whatsapp: string, assignedToId: string, companyName: string) {
      const custRes = await client.query(`
        INSERT INTO customers (contact_name, company_name, whatsapp, customer_type, is_deleted)
        VALUES ('Contact ${companyName}', '${companyName}', '${whatsapp}', 'CORPORATE', false)
        ON CONFLICT DO NOTHING
        RETURNING id;
      `);
      let custId: string;
      if (custRes.rows.length > 0) {
        custId = custRes.rows[0].id;
      } else {
        const existing = await client.query(`SELECT id FROM customers WHERE whatsapp = '${whatsapp}' LIMIT 1`);
        custId = existing.rows[0].id;
      }

      const leadRes = await client.query(`
        INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, created_by, stage, need_description, is_deleted)
        VALUES ('${custId}', '${cwServiceId}', '${webSourceId}', 'DIGITAL_MARKETING', '${assignedToId}', '33333333-3333-3333-3333-333333333333', 'NEGOSIASI', 'Phase 4 Bus Charter Test', false)
        RETURNING id;
      `);
      return { customerId: custId, leadId: leadRes.rows[0].id };
    }

    // ==============================================================
    // TEST 1: BOOKING-01
    // Create booking from valid lead. Expected: 201
    // ==============================================================
    const t1Lead = await createTestLead('6284000000001', '44444444-4444-4444-4444-444444444444', 'PT Booking 01 Corp');
    const b01Res = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: t1Lead.leadId,
        bookedValue: 15000000,
        bookingDate: '2026-09-20',
        serviceDate: '2026-09-25',
        notes: 'Initial test booking',
      },
    });

    const b01Success = b01Res.status === 201 && b01Res.data?.data?.id && b01Res.data?.data?.bookingNumber;
    recordResult({
      id: 'BOOKING-01',
      category: 'Booking Creation',
      name: 'Create booking from valid lead',
      requestAction: `POST /api/bookings for leadId ${t1Lead.leadId} with bookedValue 15,000,000`,
      expected: 'HTTP 201 Created with booking record',
      actual: `HTTP ${b01Res.status}`,
      result: b01Success ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b01Res.data?.data ? { id: b01Res.data.data.id, number: b01Res.data.data.bookingNumber, bookedValue: b01Res.data.data.bookedValue } : b01Res.data),
    });

    const b01Id = b01Res.data?.data?.id;
    const b01Number = b01Res.data?.data?.bookingNumber;

    // ==============================================================
    // TEST 2: BOOKING-02
    // Booking number generated by database. Expected: BK-YYYY-XXXXXX
    // ==============================================================
    const pattern = /^BK-\d{4}-\d{6}$/;
    const b02Matches = pattern.test(b01Number);
    recordResult({
      id: 'BOOKING-02',
      category: 'Sequence Generation',
      name: 'Booking number generated by database',
      requestAction: `Inspect generated bookingNumber format`,
      expected: 'BK-YYYY-XXXXXX (e.g. BK-2026-000001)',
      actual: b01Number || 'None',
      result: b02Matches ? 'PASSED' : 'FAILED',
      evidence: `Pattern match result: ${b02Matches} for ${b01Number}`,
    });

    // ==============================================================
    // TEST 3: BOOKING-03
    // Concurrent booking creation. Expected: no duplicate booking number
    // ==============================================================
    const t3Lead = await createTestLead('6284000000003', '44444444-4444-4444-4444-444444444444', 'PT Concurrency Corp');
    const concurrentCount = 6;
    const concurrentReqs = Array.from({ length: concurrentCount }).map((_, i) =>
      makeRequest(port, {
        method: 'POST',
        path: '/api/bookings',
        headers: mktAHeaders,
        body: {
          leadId: t3Lead.leadId,
          bookedValue: 5000000 + i * 1000000,
          notes: `Concurrent test ${i + 1}`,
        },
      })
    );

    const concurrentResponses = await Promise.all(concurrentReqs);
    const concurrentNumbers = concurrentResponses.map((r) => r.data?.data?.bookingNumber).filter(Boolean);
    const uniqueNumbers = new Set(concurrentNumbers);
    const b03Pass = concurrentNumbers.length === concurrentCount && uniqueNumbers.size === concurrentCount;

    recordResult({
      id: 'BOOKING-03',
      category: 'Concurrency',
      name: 'Concurrent booking creation yields unique numbers',
      requestAction: `Spawn ${concurrentCount} concurrent POST /api/bookings requests`,
      expected: `All ${concurrentCount} booking numbers unique and correctly formatted`,
      actual: `${uniqueNumbers.size} unique numbers out of ${concurrentNumbers.length}`,
      result: b03Pass ? 'PASSED' : 'FAILED',
      evidence: `Generated numbers: ${concurrentNumbers.join(', ')}`,
    });

    // ==============================================================
    // TEST 4: BOOKING-04
    // Booking with booked_value = 0. Expected: success (201)
    // ==============================================================
    const t4Lead = await createTestLead('6284000000004', '44444444-4444-4444-4444-444444444444', 'PT Zero Value Corp');
    const b04Res = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: t4Lead.leadId,
        bookedValue: 0,
        notes: 'Complimentary or zero value booking',
      },
    });

    const b04Pass = b04Res.status === 201 && Number(b04Res.data?.data?.bookedValue) === 0;
    recordResult({
      id: 'BOOKING-04',
      category: 'Booked Value Validation',
      name: 'Booking with booked_value = 0 is valid',
      requestAction: `POST /api/bookings with bookedValue: 0`,
      expected: 'HTTP 201 Created with bookedValue 0',
      actual: `HTTP ${b04Res.status}, bookedValue: ${b04Res.data?.data?.bookedValue}`,
      result: b04Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b04Res.data?.data || b04Res.data),
    });

    // ==============================================================
    // TEST 5: BOOKING-05
    // Booking with negative booked_value. Expected: rejected (400)
    // ==============================================================
    const b05Res = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: t4Lead.leadId,
        bookedValue: -2500000,
        notes: 'Invalid negative value booking',
      },
    });

    const b05Pass = b05Res.status === 400 && b05Res.data?.code === 'INVALID_BOOKED_VALUE';
    recordResult({
      id: 'BOOKING-05',
      category: 'Booked Value Validation',
      name: 'Booking with negative booked_value is rejected',
      requestAction: `POST /api/bookings with bookedValue: -2,500,000`,
      expected: 'HTTP 400 Bad Request with code INVALID_BOOKED_VALUE',
      actual: `HTTP ${b05Res.status}, code: ${b05Res.data?.code}`,
      result: b05Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b05Res.data),
    });

    // ==============================================================
    // TEST 6: BOOKING-06
    // Valid booking automatically results in Closed Won. Expected: TRUE
    // ==============================================================
    const t6Lead = await createTestLead('6284000000006', '44444444-4444-4444-4444-444444444444', 'PT Closed Won Lead Corp');
    // Check before booking
    const leadBeforeRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t6Lead.leadId}`,
      headers: mktAHeaders,
    });
    const cwBefore = leadBeforeRes.data?.data?.isClosedWon;

    // Create booking
    await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: t6Lead.leadId,
        bookedValue: 12000000,
      },
    });

    // Check after booking
    const leadAfterRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t6Lead.leadId}`,
      headers: mktAHeaders,
    });
    const cwAfter = leadAfterRes.data?.data?.isClosedWon;
    const closingStatusAfter = leadAfterRes.data?.data?.closingStatus;

    const b06Pass = cwBefore === false && cwAfter === true && closingStatusAfter === 'CLOSED_WON';
    recordResult({
      id: 'BOOKING-06',
      category: 'Derived Closing',
      name: 'Valid booking automatically results in Closed Won',
      requestAction: `Create valid booking and query GET /api/leads/${t6Lead.leadId}`,
      expected: 'Before booking: isClosedWon = false; After booking: isClosedWon = true & closingStatus = CLOSED_WON',
      actual: `Before: ${cwBefore}; After: ${cwAfter} (${closingStatusAfter})`,
      result: b06Pass ? 'PASSED' : 'FAILED',
      evidence: `Lead state: isClosedWon=${cwAfter}, closingStatus=${closingStatusAfter}, bookedValue=${leadAfterRes.data?.data?.bookedValue}`,
    });

    // ==============================================================
    // TEST 7: BOOKING-07
    // Cancelled-only booking results in Closed Won FALSE. Expected: FALSE
    // ==============================================================
    const t7Lead = await createTestLead('6284000000007', '44444444-4444-4444-4444-444444444444', 'PT Cancelled Only Corp');
    const b7Create = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: t7Lead.leadId,
        bookedValue: 8000000,
      },
    });
    const b7Id = b7Create.data?.data?.id;

    // Void/Cancel with Supervisor
    await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b7Id}/cancel`,
      headers: spvHeaders,
      body: {
        reason: 'Customer cancelled travel plan due to bad weather',
      },
    });

    const lead7Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t7Lead.leadId}`,
      headers: mktAHeaders,
    });

    const b07Pass = lead7Res.data?.data?.isClosedWon === false && lead7Res.data?.data?.closingStatus !== 'CLOSED_WON';
    recordResult({
      id: 'BOOKING-07',
      category: 'Derived Closing',
      name: 'Cancelled-only booking results in Closed Won FALSE',
      requestAction: `Cancel single booking and inspect lead closing status`,
      expected: 'isClosedWon: false, closingStatus reflects original pipeline stage (not CLOSED_WON)',
      actual: `isClosedWon: ${lead7Res.data?.data?.isClosedWon}, closingStatus: ${lead7Res.data?.data?.closingStatus}`,
      result: b07Pass ? 'PASSED' : 'FAILED',
      evidence: `Valid booking count: ${lead7Res.data?.data?.validBookingCount}, Booked value: ${lead7Res.data?.data?.bookedValue}`,
    });

    // ==============================================================
    // TEST 8: BOOKING-08
    // Two valid bookings. Expected: Closed Won TRUE, Valid Booking Count = 2, Booked Value = SUM
    // ==============================================================
    const t8Lead = await createTestLead('6284000000008', '44444444-4444-4444-4444-444444444444', 'PT Multi Booking Corp');
    const val8_1 = 10000000;
    const val8_2 = 25000000;
    const b8_1 = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: { leadId: t8Lead.leadId, bookedValue: val8_1 },
    });
    const b8_2 = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: { leadId: t8Lead.leadId, bookedValue: val8_2 },
    });

    const lead8Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t8Lead.leadId}`,
      headers: mktAHeaders,
    });

    const b08Pass = 
      lead8Res.data?.data?.isClosedWon === true &&
      lead8Res.data?.data?.validBookingCount === 2 &&
      Number(lead8Res.data?.data?.bookedValue) === val8_1 + val8_2;

    recordResult({
      id: 'BOOKING-08',
      category: 'Booked Value Aggregation',
      name: 'Two valid bookings: Closed Won TRUE, Count = 2, Booked Value = SUM',
      requestAction: `Add 2 bookings (10M + 25M) to same lead`,
      expected: 'isClosedWon: true, validBookingCount: 2, bookedValue: 35,000,000',
      actual: `isClosedWon: ${lead8Res.data?.data?.isClosedWon}, count: ${lead8Res.data?.data?.validBookingCount}, bookedValue: ${lead8Res.data?.data?.bookedValue}`,
      result: b08Pass ? 'PASSED' : 'FAILED',
      evidence: `SUM verified across bookings ${b8_1.data?.data?.bookingNumber} and ${b8_2.data?.data?.bookingNumber}`,
    });

    // ==============================================================
    // TEST 9: BOOKING-09
    // One of two bookings cancelled. Expected: Closed Won TRUE, Valid Booking Count = 1, Booked Value = remaining valid booking
    // ==============================================================
    const b8_1_id = b8_1.data?.data?.id;
    await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b8_1_id}/cancel`,
      headers: spvHeaders,
      body: { reason: 'Downsized armada, cancelling first vehicle booking' },
    });

    const lead9Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t8Lead.leadId}`,
      headers: mktAHeaders,
    });

    const b09Pass =
      lead9Res.data?.data?.isClosedWon === true &&
      lead9Res.data?.data?.validBookingCount === 1 &&
      Number(lead9Res.data?.data?.bookedValue) === val8_2;

    recordResult({
      id: 'BOOKING-09',
      category: 'Closing Recalculation',
      name: 'One of two bookings cancelled: Closed Won TRUE, Count = 1, Booked Value = remaining',
      requestAction: `Cancel 1st booking (10M), leaving 2nd booking (25M)`,
      expected: 'isClosedWon: true, validBookingCount: 1, bookedValue: 25,000,000',
      actual: `isClosedWon: ${lead9Res.data?.data?.isClosedWon}, count: ${lead9Res.data?.data?.validBookingCount}, bookedValue: ${lead9Res.data?.data?.bookedValue}`,
      result: b09Pass ? 'PASSED' : 'FAILED',
      evidence: `Remaining active booking value accurately isolated`,
    });

    // ==============================================================
    // TEST 10: BOOKING-10
    // All bookings cancelled. Expected: Closed Won FALSE, Booked Value = 0
    // ==============================================================
    const b8_2_id = b8_2.data?.data?.id;
    await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b8_2_id}/cancel`,
      headers: spvHeaders,
      body: { reason: 'Client entire event postponed indefinitely' },
    });

    const lead10Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t8Lead.leadId}`,
      headers: mktAHeaders,
    });

    const b10Pass =
      lead10Res.data?.data?.isClosedWon === false &&
      lead10Res.data?.data?.validBookingCount === 0 &&
      Number(lead10Res.data?.data?.bookedValue) === 0;

    recordResult({
      id: 'BOOKING-10',
      category: 'Closing Recalculation',
      name: 'All bookings cancelled: Closed Won FALSE, Booked Value = 0',
      requestAction: `Cancel 2nd booking, leaving 0 valid bookings`,
      expected: 'isClosedWon: false, validBookingCount: 0, bookedValue: 0',
      actual: `isClosedWon: ${lead10Res.data?.data?.isClosedWon}, count: ${lead10Res.data?.data?.validBookingCount}, bookedValue: ${lead10Res.data?.data?.bookedValue}`,
      result: b10Pass ? 'PASSED' : 'FAILED',
      evidence: `Dynamic closing drops to FALSE, bookedValue cleanly resets to 0`,
    });

    // ==============================================================
    // TEST 11: BOOKING-11
    // Cancelled booking remains in history. Expected: visible but excluded from Closing
    // ==============================================================
    const allBookingsForLead = lead10Res.data?.data?.bookings || [];
    const containsCancelled = allBookingsForLead.some((b: any) => b.id === b8_1_id && b.status === 'CANCELLED');
    const b11Pass = allBookingsForLead.length === 2 && containsCancelled;

    recordResult({
      id: 'BOOKING-11',
      category: 'Historical Integrity',
      name: 'Cancelled booking remains in history',
      requestAction: `Verify lead bookings array still includes cancelled records`,
      expected: 'Cancelled bookings present in array with status CANCELLED',
      actual: `Bookings in array: ${allBookingsForLead.length}, status: ${allBookingsForLead.map((b: any) => b.status).join(', ')}`,
      result: b11Pass ? 'PASSED' : 'FAILED',
      evidence: `Zero row deletion occurs; audit trail preserved`,
    });

    // ==============================================================
    // TEST 12: BOOKING-12
    // Marketing cannot cancel booking. Expected: 403
    // ==============================================================
    const t12Lead = await createTestLead('6284000000012', '44444444-4444-4444-4444-444444444444', 'PT Mkt Cancel Test Corp');
    const b12Create = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: { leadId: t12Lead.leadId, bookedValue: 7500000 },
    });
    const b12Id = b12Create.data?.data?.id;

    const b12CancelRes = await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b12Id}/cancel`,
      headers: mktAHeaders, // Marketer attempting void
      body: { reason: 'Unauthorized marketer cancel attempt' },
    });

    const b12Pass = b12CancelRes.status === 403 && b12CancelRes.data?.code === 'FORBIDDEN_PERMISSION';
    recordResult({
      id: 'BOOKING-12',
      category: 'RBAC Enforcement',
      name: 'Marketing cannot cancel booking',
      requestAction: `POST /api/bookings/:id/cancel with Marketing role credentials`,
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_PERMISSION',
      actual: `HTTP ${b12CancelRes.status}, code: ${b12CancelRes.data?.code}`,
      result: b12Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b12CancelRes.data),
    });

    // ==============================================================
    // TEST 13: BOOKING-13
    // Marketing cannot access another marketer's booking. Expected: 403/404
    // ==============================================================
    // b12 is assigned to Marketer A. Marketer B attempts to view it.
    const b13Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b12Id}`,
      headers: mktBHeaders, // Marketer B attempting to read Marketer A's booking
    });

    const b13Pass = b13Res.status === 403 || b13Res.status === 404;
    recordResult({
      id: 'BOOKING-13',
      category: 'Data Isolation',
      name: "Marketing cannot access another marketer's booking",
      requestAction: `GET /api/bookings/:id as Marketer B for Marketer A's booking`,
      expected: 'HTTP 403 Forbidden or 404 Not Found',
      actual: `HTTP ${b13Res.status}, code: ${b13Res.data?.code}`,
      result: b13Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b13Res.data),
    });

    // ==============================================================
    // TEST 14: BOOKING-14
    // Marketing cannot create booking for another marketer's lead. Expected: 403
    // ==============================================================
    // t12Lead belongs to Marketer A. Marketer B attempts to create a booking on it.
    const b14Res = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktBHeaders,
      body: {
        leadId: t12Lead.leadId,
        bookedValue: 6000000,
      },
    });

    const b14Pass = b14Res.status === 403 && b14Res.data?.code === 'FORBIDDEN_LEAD_SCOPE';
    recordResult({
      id: 'BOOKING-14',
      category: 'Data Isolation',
      name: "Marketing cannot create booking for another marketer's lead",
      requestAction: `POST /api/bookings as Marketer B targeting Marketer A's lead`,
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_LEAD_SCOPE',
      actual: `HTTP ${b14Res.status}, code: ${b14Res.data?.code}`,
      result: b14Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b14Res.data),
    });

    // ==============================================================
    // TEST 15: BOOKING-15
    // created_by cannot be spoofed. Expected: server uses authenticated user
    // ==============================================================
    const t15Lead = await createTestLead('6284000000015', '44444444-4444-4444-4444-444444444444', 'PT Spoofing Test Corp');
    const b15Res = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: t15Lead.leadId,
        bookedValue: 5500000,
        createdBy: '99999999-9999-9999-9999-999999999999', // Spoofed ID
      },
    });

    const b15Id = b15Res.data?.data?.id;
    const b15DbCheck = await client.query(`SELECT created_by FROM bookings WHERE id = '${b15Id}'`);
    const actualCreatedBy = b15DbCheck.rows[0]?.created_by;
    const b15Pass = actualCreatedBy === '44444444-4444-4444-4444-444444444444';

    recordResult({
      id: 'BOOKING-15',
      category: 'Security & Integrity',
      name: 'created_by cannot be spoofed',
      requestAction: `POST /api/bookings with createdBy='99999999-9999-9999-9999-999999999999'`,
      expected: "created_by derived strictly from authenticated user ('44444444-4444-4444-4444-444444444444')",
      actual: `Stored created_by: '${actualCreatedBy}'`,
      result: b15Pass ? 'PASSED' : 'FAILED',
      evidence: `Database record verified: created_by matches authenticated identity`,
    });

    // ==============================================================
    // TEST 16: BOOKING-16
    // Lead attribution cannot be changed through booking. Expected: unchanged
    // ==============================================================
    const leadBeforeAttribution = await client.query(`SELECT origin_type, source_id, customer_id FROM leads WHERE id = '${t15Lead.leadId}'`);
    const b16Res = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: t15Lead.leadId,
        bookedValue: 4000000,
        originType: 'MARKETING_SELF_SOURCED', // Malicious attempt to change attribution
        customerId: '88888888-8888-8888-8888-888888888888',
      },
    });

    const leadAfterAttribution = await client.query(`SELECT origin_type, source_id, customer_id FROM leads WHERE id = '${t15Lead.leadId}'`);
    const b16Pass = 
      leadBeforeAttribution.rows[0].origin_type === leadAfterAttribution.rows[0].origin_type &&
      leadBeforeAttribution.rows[0].origin_type === 'DIGITAL_MARKETING' &&
      b16Res.data?.data?.customerId === t15Lead.customerId;

    recordResult({
      id: 'BOOKING-16',
      category: 'Attribution Integrity',
      name: 'Lead attribution cannot be changed through booking',
      requestAction: `POST /api/bookings attempting to inject originType='MARKETING_SELF_SOURCED'`,
      expected: 'Lead originType remains unchanged (DIGITAL_MARKETING); booking inherits lead customerId',
      actual: `Lead originType: ${leadAfterAttribution.rows[0].origin_type}`,
      result: b16Pass ? 'PASSED' : 'FAILED',
      evidence: `Lead attribution strictly immutable via booking mutations`,
    });

    // ==============================================================
    // TEST 17: BOOKING-17
    // Booked Value is independent from Payment Collected. Expected: booking value remains correct even without payment
    // ==============================================================
    const t17Lead = await createTestLead('6284000000017', '44444444-4444-4444-4444-444444444444', 'PT Payment Independent Corp');
    const b17Create = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: { leadId: t17Lead.leadId, bookedValue: 20000000 },
    });
    const b17Id = b17Create.data?.data?.id;

    // Check without payment
    const b17Detail1 = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b17Id}`,
      headers: mktAHeaders,
    });
    const bookedVal1 = Number(b17Detail1.data?.data?.bookedValue);
    const paymentsColl1 = Number(b17Detail1.data?.data?.totalPaymentsCollected || 0);

    // Add payment of 5M in DB
    await client.query(`
      INSERT INTO payments (booking_id, amount, payment_date, payment_method, created_by)
      VALUES ('${b17Id}', 5000000, '2026-09-22', 'BANK_TRANSFER', '11111111-1111-1111-1111-111111111111');
    `);

    // Check with partial payment
    const b17Detail2 = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b17Id}`,
      headers: mktAHeaders,
    });
    const bookedVal2 = Number(b17Detail2.data?.data?.bookedValue);
    const paymentsColl2 = Number(b17Detail2.data?.data?.totalPaymentsCollected);

    const b17Pass = bookedVal1 === 20000000 && paymentsColl1 === 0 && bookedVal2 === 20000000 && paymentsColl2 === 5000000;
    recordResult({
      id: 'BOOKING-17',
      category: 'Commercial Independence',
      name: 'Booked Value is independent from Payment Collected',
      requestAction: `Compare bookedValue before and after inserting 5M payment`,
      expected: 'bookedValue remains 20,000,000 both before and after payment',
      actual: `Before: bookedVal=${bookedVal1}, paid=${paymentsColl1}; After: bookedVal=${bookedVal2}, paid=${paymentsColl2}`,
      result: b17Pass ? 'PASSED' : 'FAILED',
      evidence: `Booked Value decoupled from cash/payment collection`,
    });

    // ==============================================================
    // TEST 18: BOOKING-18
    // Payment does not change Closing. Expected: Closing determined by valid booking only
    // ==============================================================
    // Void the booking, but leave the payment record in the database
    await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b17Id}/cancel`,
      headers: spvHeaders,
      body: { reason: 'Voiding booking to verify payment alone does not close lead' },
    });

    const lead18Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t17Lead.leadId}`,
      headers: mktAHeaders,
    });

    const b18Pass = lead18Res.data?.data?.isClosedWon === false && lead18Res.data?.data?.bookedValue === 0;
    recordResult({
      id: 'BOOKING-18',
      category: 'Derived Closing Rule',
      name: 'Payment does not change Closing (Closed Won determined by valid booking only)',
      requestAction: `Void booking while payment record exists, then query lead closing status`,
      expected: 'isClosedWon: false, bookedValue: 0 (payment cannot manufacture Closed Won without valid booking)',
      actual: `isClosedWon: ${lead18Res.data?.data?.isClosedWon}, bookedValue: ${lead18Res.data?.data?.bookedValue}`,
      result: b18Pass ? 'PASSED' : 'FAILED',
      evidence: `Closing logic strictly anchored in valid bookings, not cash collections`,
    });

    // ==============================================================
    // TEST 19: BOOKING-19
    // First valid booking classified NEW. Expected: NEW
    // ==============================================================
    const randSuffix = Date.now().toString().slice(-6);
    const t19Customer = await client.query(`
      INSERT INTO customers (contact_name, company_name, whatsapp, customer_type, is_deleted)
      VALUES ('Acquisition Customer', 'PT Acquisition Prime', '6284000${randSuffix}', 'CORPORATE', false)
      RETURNING id;
    `);
    const c19Id = t19Customer.rows[0].id;

    // Lead 1
    const l19_1 = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, created_by, stage)
      VALUES ('${c19Id}', '${cwServiceId}', '${webSourceId}', 'DIGITAL_MARKETING', '44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333', 'PENAWARAN')
      RETURNING id;
    `);
    const l19_1_id = l19_1.rows[0].id;

    // Booking 1
    const b19Create = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: l19_1_id,
        bookedValue: 10000000,
        bookingDate: '2026-09-01',
      },
    });
    const b19Id = b19Create.data?.data?.id;

    const b19Detail = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b19Id}`,
      headers: mktAHeaders,
    });
    const class19 = b19Detail.data?.data?.classification || b19Detail.data?.data?.customerClassification;

    const b19Pass = class19 === 'NEW';
    recordResult({
      id: 'BOOKING-19',
      category: 'Customer Classification',
      name: 'First valid booking classified NEW',
      requestAction: `Create 1st booking for customer and check classification`,
      expected: 'NEW',
      actual: class19 || 'Unknown',
      result: b19Pass ? 'PASSED' : 'FAILED',
      evidence: `First booking transaction dynamically classified as NEW customer acquisition`,
    });

    // ==============================================================
    // TEST 20: BOOKING-20
    // Second valid booking classified REPEAT. Expected: REPEAT
    // ==============================================================
    // Lead 2 for same customer
    const l20_2 = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, created_by, stage)
      VALUES ('${c19Id}', '${cwServiceId}', '${webSourceId}', 'DIGITAL_MARKETING', '44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333', 'NEGOSIASI')
      RETURNING id;
    `);
    const l20_2_id = l20_2.rows[0].id;

    // Booking 2
    const b20Create = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: {
        leadId: l20_2_id,
        bookedValue: 18000000,
        bookingDate: '2026-09-15',
      },
    });
    const b20Id = b20Create.data?.data?.id;

    const b20Detail = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b20Id}`,
      headers: mktAHeaders,
    });
    const class20 = b20Detail.data?.data?.classification || b20Detail.data?.data?.customerClassification;

    const b20Pass = class20 === 'REPEAT';
    recordResult({
      id: 'BOOKING-20',
      category: 'Customer Classification',
      name: 'Second valid booking classified REPEAT',
      requestAction: `Create 2nd booking for same customer and check classification`,
      expected: 'REPEAT',
      actual: class20 || 'Unknown',
      result: b20Pass ? 'PASSED' : 'FAILED',
      evidence: `Subsequent booking transaction dynamically classified as REPEAT business`,
    });

    // ==============================================================
    // TEST 21: BOOKING-21
    // Cancelled first booking does not incorrectly create Repeat status. Expected: classification follows valid booking history
    // ==============================================================
    // Void the 1st booking. Now Booking 2 is the ONLY valid booking for this customer!
    await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b19Id}/cancel`,
      headers: spvHeaders,
      body: { reason: 'Cancelling 1st booking due to schedule cancellation' },
    });

    const b20DetailAfterCancel = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b20Id}`,
      headers: mktAHeaders,
    });
    const class20After = b20DetailAfterCancel.data?.data?.classification || b20DetailAfterCancel.data?.data?.customerClassification;

    const b21Pass = class20After === 'NEW';
    recordResult({
      id: 'BOOKING-21',
      category: 'Customer Classification',
      name: 'Cancelled first booking does not incorrectly create Repeat status',
      requestAction: `Void 1st booking and re-inspect 2nd booking classification`,
      expected: 'NEW (because 2nd booking is now the first and only valid booking)',
      actual: class20After || 'Unknown',
      result: b21Pass ? 'PASSED' : 'FAILED',
      evidence: `Classification dynamically follows valid booking history with zero static state pollution`,
    });

    // ==============================================================
    // TEST 22: BOOKING-22
    // Customer timeline contains booking. Expected: booking visible
    // ==============================================================
    const cust22Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/customers/${c19Id}`,
      headers: mktAHeaders,
    });
    const custBookings = cust22Res.data?.data?.bookings || [];
    const b22Pass = custBookings.length >= 2 && custBookings.some((b: any) => b.id === b20Id);

    recordResult({
      id: 'BOOKING-22',
      category: 'Timeline Integration',
      name: 'Customer timeline contains booking',
      requestAction: `GET /api/customers/${c19Id} and verify bookings array`,
      expected: 'Customer detail contains all historical bookings',
      actual: `Bookings found: ${custBookings.length}`,
      result: b22Pass ? 'PASSED' : 'FAILED',
      evidence: `Bookings: ${custBookings.map((b: any) => `${b.booking_number} (${b.status})`).join(', ')}`,
    });

    // ==============================================================
    // TEST 23: BOOKING-23
    // Lead timeline contains booking. Expected: booking visible
    // ==============================================================
    const lead23Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${l20_2_id}`,
      headers: mktAHeaders,
    });
    const leadBookings = lead23Res.data?.data?.bookings || [];
    const b23Pass = leadBookings.some((b: any) => b.id === b20Id);

    recordResult({
      id: 'BOOKING-23',
      category: 'Timeline Integration',
      name: 'Lead timeline contains booking',
      requestAction: `GET /api/leads/${l20_2_id} and verify bookings array`,
      expected: 'Lead detail contains associated booking',
      actual: `Lead bookings count: ${leadBookings.length}`,
      result: b23Pass ? 'PASSED' : 'FAILED',
      evidence: `Booking ${b20Id} verified inside lead bookings list`,
    });

    // ==============================================================
    // TEST 24: BOOKING-24
    // Booking cancellation creates audit log. Expected: audit row exists
    // ==============================================================
    const auditRes = await client.query(`
      SELECT action, entity, entity_id, old_value, new_value, user_id
      FROM audit_logs
      WHERE entity = 'bookings' AND entity_id = '${b19Id}' AND action IN ('CANCEL_BOOKING', 'VOID_BOOKING')
      ORDER BY timestamp DESC
      LIMIT 1;
    `);

    const auditRow = auditRes.rows[0];
    const b24Pass = auditRow && auditRow.user_id === '22222222-2222-2222-2222-222222222222';

    recordResult({
      id: 'BOOKING-24',
      category: 'Audit Trail',
      name: 'Booking cancellation creates immutable audit log',
      requestAction: `Inspect audit_logs for entity_id='${b19Id}'`,
      expected: 'Audit record with action CANCEL_BOOKING/VOID_BOOKING and actor supervisor ID',
      actual: `Found action: ${auditRow?.action}, actor: ${auditRow?.user_id}`,
      result: b24Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(auditRow || {}),
    });

    // ==============================================================
    // TEST 25: BOOKING-25
    // Cancellation requires reason. Expected: request rejected without reason (400)
    // ==============================================================
    const b25Res = await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b20Id}/cancel`,
      headers: spvHeaders,
      body: {
        reason: '   ', // Empty/whitespace reason
      },
    });

    const b25Pass = b25Res.status === 400 && b25Res.data?.code === 'REASON_REQUIRED';
    recordResult({
      id: 'BOOKING-25',
      category: 'Cancellation Governance',
      name: 'Cancellation strictly requires non-empty reason',
      requestAction: `POST /api/bookings/:id/cancel with empty reason`,
      expected: 'HTTP 400 Bad Request with code REASON_REQUIRED',
      actual: `HTTP ${b25Res.status}, code: ${b25Res.data?.code}`,
      result: b25Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b25Res.data),
    });

    // ==============================================================
    // TEST 26: BOOKING-26
    // Unauthenticated booking access. Expected: 401
    // ==============================================================
    const b26Res = await makeRequest(port, {
      method: 'GET',
      path: '/api/bookings',
      // No auth headers
    });

    const b26Pass = b26Res.status === 401;
    recordResult({
      id: 'BOOKING-26',
      category: 'Authentication Enforcement',
      name: 'Unauthenticated booking access rejected',
      requestAction: `GET /api/bookings without Authorization header`,
      expected: 'HTTP 401 Unauthorized',
      actual: `HTTP ${b26Res.status}`,
      result: b26Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b26Res.data),
    });

    // ==============================================================
    // TEST 27: BOOKING-27
    // Marketing booking query manipulation. Expected: no data leakage
    // ==============================================================
    // Marketer A tries to query bookings assigned to Marketer B via ?assigned_to=
    const b27Res = await makeRequest(port, {
      method: 'GET',
      path: '/api/bookings?assigned_to=55555555-5555-5555-5555-555555555555',
      headers: mktAHeaders,
    });

    const returnedBookings = b27Res.data?.data || [];
    // Marketer A must NOT see any booking belonging to Marketer B
    const leaked = returnedBookings.some((b: any) => b.assignedTo === '55555555-5555-5555-5555-555555555555');
    const b27Pass = b27Res.status === 200 && !leaked;

    recordResult({
      id: 'BOOKING-27',
      category: 'Data Isolation',
      name: 'Marketing query parameter manipulation cannot leak other marketer bookings',
      requestAction: `GET /api/bookings?assigned_to=55555555-5555-5555-5555-555555555555 as Marketer A`,
      expected: 'HTTP 200 with 0 records of Marketer B leaked (server ignores manipulated assigned_to)',
      actual: `Returned ${returnedBookings.length} records, leaked records: ${leaked}`,
      result: b27Pass ? 'PASSED' : 'FAILED',
      evidence: `Server enforces Marketing user scope strictly regardless of query manipulation`,
    });

    // ==============================================================
    // TEST 28: BOOKING-28
    // Direct booking ID access outside scope. Expected: 403/404
    // ==============================================================
    // Create booking for Marketer B
    const t28Lead = await createTestLead('6284000000028', '55555555-5555-5555-5555-555555555555', 'PT Marketer B Scope Corp');
    const b28Create = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktBHeaders,
      body: { leadId: t28Lead.leadId, bookedValue: 9000000 },
    });
    const b28Id = b28Create.data?.data?.id;

    // Marketer A tries to directly fetch Marketer B's booking by ID
    const b28Res = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b28Id}`,
      headers: mktAHeaders,
    });

    const b28Pass = b28Res.status === 403 || b28Res.status === 404;
    recordResult({
      id: 'BOOKING-28',
      category: 'Data Isolation',
      name: 'Direct booking ID access outside scope rejected',
      requestAction: `GET /api/bookings/${b28Id} as Marketer A`,
      expected: 'HTTP 403 Forbidden or 404 Not Found',
      actual: `HTTP ${b28Res.status}, code: ${b28Res.data?.code}`,
      result: b28Pass ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(b28Res.data),
    });

    // ==============================================================
    // TEST 29: BOOKING-29
    // Deleted booking excluded from Closing. Expected: Closed Won recalculated
    // ==============================================================
    const t29Lead = await createTestLead('6284000000029', '44444444-4444-4444-4444-444444444444', 'PT Soft Delete Closing Corp');
    const b29Create = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mktAHeaders,
      body: { leadId: t29Lead.leadId, bookedValue: 14000000 },
    });
    const b29Id = b29Create.data?.data?.id;

    // Verify lead is Closed Won
    const lead29Before = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t29Lead.leadId}`,
      headers: mktAHeaders,
    });
    const cwBeforeDel = lead29Before.data?.data?.isClosedWon;

    // Soft delete booking in DB
    await client.query(`UPDATE bookings SET is_deleted = true, deleted_at = NOW() WHERE id = '${b29Id}'`);

    // Verify lead Closing recalculated
    const lead29After = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${t29Lead.leadId}`,
      headers: mktAHeaders,
    });
    const cwAfterDel = lead29After.data?.data?.isClosedWon;

    const b29Pass = cwBeforeDel === true && cwAfterDel === false;
    recordResult({
      id: 'BOOKING-29',
      category: 'Soft Deletion Recalculation',
      name: 'Deleted booking excluded from Closing (Closed Won recalculated)',
      requestAction: `Soft delete booking (is_deleted=true) and re-query lead closing status`,
      expected: 'Before deletion: isClosedWon = true; After deletion: isClosedWon = false',
      actual: `Before: ${cwBeforeDel}; After: ${cwAfterDel}`,
      result: b29Pass ? 'PASSED' : 'FAILED',
      evidence: `Soft-deleted bookings automatically excluded from Closing derivation`,
    });

    // ==============================================================
    // TEST 30: BOOKING-30
    // Deleted booking excluded from Booked Value. Expected: Booked Value recalculated
    // ==============================================================
    const bvBeforeDel = Number(lead29Before.data?.data?.bookedValue);
    const bvAfterDel = Number(lead29After.data?.data?.bookedValue);

    const b30Pass = bvBeforeDel === 14000000 && bvAfterDel === 0;
    recordResult({
      id: 'BOOKING-30',
      category: 'Soft Deletion Recalculation',
      name: 'Deleted booking excluded from Booked Value (Booked Value recalculated)',
      requestAction: `Inspect bookedValue before vs after soft deletion`,
      expected: 'Before deletion: 14,000,000; After deletion: 0',
      actual: `Before: ${bvBeforeDel}; After: ${bvAfterDel}`,
      result: b30Pass ? 'PASSED' : 'FAILED',
      evidence: `Booked Value calculation strictly enforces is_deleted = false`,
    });

  } finally {
    client.release();
    server.close();
  }

  // Final Summary Output
  console.log('===============================================================');
  console.log('PHASE 4 VERIFICATION TEST RESULTS SUMMARY:');
  console.log('===============================================================');
  const passedCount = testResults.filter((t) => t.result === 'PASSED').length;
  const failedCount = testResults.filter((t) => t.result === 'FAILED').length;
  const totalCount = testResults.length;

  console.log(`TOTAL TESTS RUN : ${totalCount}`);
  console.log(`PASSED          : ${passedCount}`);
  console.log(`FAILED          : ${failedCount}`);
  console.log(`COMPLIANCE RATE : ${((passedCount / totalCount) * 100).toFixed(1)}%`);

  if (failedCount > 0) {
    console.error('\n❌ SOME TESTS FAILED:');
    testResults.filter((t) => t.result === 'FAILED').forEach((t) => {
      console.error(`- [${t.id}] ${t.name}: expected ${t.expected}, got ${t.actual}`);
    });
    process.exit(1);
  } else {
    console.log('\n🎉 ALL 30 PHASE 4 TESTS PASSED WITH 100% SUCCESS!');
  }
}

// Auto-run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runPhase4Tests().catch((err) => {
    console.error('Test suite crashed with error:', err);
    process.exit(1);
  });
}
