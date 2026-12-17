// test/phase5g_booking_ui_validation.ts
import http from 'http';
import express from 'express';
import { masterRouter } from '../src/routes/master.ts';
import { customerRouter } from '../src/routes/customers.ts';
import { leadRouter } from '../src/routes/leads.ts';
import { bookingRouter } from '../src/routes/bookings.ts';
import { apiRouter } from '../src/routes/api.ts';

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
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          let data = raw;
          try {
            data = JSON.parse(raw);
          } catch {}
          resolve({ status: res.statusCode || 500, data });
        });
      }
    );
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function runBookingUIValidation() {
  console.log('===============================================================');
  console.log('HIBA LOS — PHASE 5G BOOKING & TRANSACTION UI VALIDATION');
  console.log('===============================================================\n');

  const app = express();
  app.use(express.json());
  app.use(masterRouter);
  app.use(customerRouter);
  app.use(leadRouter);
  app.use(bookingRouter);
  app.use(apiRouter);

  const server = app.listen(0);
  const port = (server.address() as any).port;

  // Real DB Test Tokens (mapped by email via auth.ts)
  const adminHeaders = { Authorization: 'Bearer test-user:master.admin.p4@hibagroup.com' };
  const mkt1Headers = { Authorization: 'Bearer test-user:marketing.a.p4@hibagroup.com' };
  const mkt2Headers = { Authorization: 'Bearer test-user:marketing.b.p4@hibagroup.com' };

  try {
    // Resolve user IDs
    const mkt1Me = await makeRequest(port, { method: 'GET', path: '/auth/me', headers: mkt1Headers });
    const mkt2Me = await makeRequest(port, { method: 'GET', path: '/auth/me', headers: mkt2Headers });
    const mkt1Id = mkt1Me.data.user.id;
    const mkt2Id = mkt2Me.data.user.id;
    console.log(`Resolved Marketing A User ID: ${mkt1Id}`);
    console.log(`Resolved Marketing B User ID: ${mkt2Id}\n`);

    // SETUP: Get a Service ID and Source ID
    const svcRes = await makeRequest(port, { method: 'GET', path: '/api/master/services', headers: adminHeaders });
    const busService = svcRes.data.data.find((s: any) => s.code === 'CW' || s.code === 'PAR') || svcRes.data.data[0];
    const serviceId = busService.id;

    const srcRes = await makeRequest(port, { method: 'GET', path: '/api/master/lead-sources', headers: adminHeaders });
    const directSource = srcRes.data.data[0];
    const sourceId = directSource.id;
    const runSalt = Math.floor(1000 + Math.random() * 9000);

    // Helper to create customer
    const createCustomer = async (phoneSuffix: string, name: string) => {
      const res = await makeRequest(port, {
        method: 'POST',
        path: '/api/customers',
        headers: adminHeaders,
        body: {
          contactName: name,
          whatsapp: `0819${runSalt}${phoneSuffix}`,
          customerType: 'CORPORATE',
          companyName: `PT Booking Validation ${phoneSuffix}`,
        },
      });
      return res.data.data.id;
    };

    // Helper to create lead
    const createLead = async (customerId: string, assigneeId: string, label: string) => {
      const res = await makeRequest(port, {
        method: 'POST',
        path: '/api/leads',
        headers: adminHeaders,
        body: {
          customerId: customerId,
          serviceId: serviceId,
          sourceId: sourceId,
          assignedTo: assigneeId,
          serviceDate: '2026-10-15',
          needDescription: `Test Booking Lead - ${label}`,
          originType: 'DIRECT_SALES',
        },
      });
      return res.data.data.id;
    };

    // -------------------------------------------------------------
    // TEST 1: BOOKING-UI-01 — Booking list returns real data
    // -------------------------------------------------------------
    const listRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/bookings?limit=10',
      headers: adminHeaders,
    });

    const isListArray = Array.isArray(listRes.data.data);
    const hasPagination = typeof listRes.data.totalCount === 'number';
    recordResult({
      id: 'BOOKING-UI-01',
      category: 'BOOKING LIST',
      name: 'Booking List Real Data API Integration',
      requestAction: 'GET /api/bookings?limit=10 as SUPERVISOR/ADMIN',
      expected: 'HTTP 200 with real booking records and totalCount pagination metadata',
      actual: `HTTP ${listRes.status}, data length: ${listRes.data.data?.length}, totalCount: ${listRes.data.totalCount}`,
      result: listRes.status === 200 && isListArray && hasPagination ? 'PASSED' : 'FAILED',
      evidence: `Retrieved ${listRes.data.data?.length} records from Cloud SQL`,
    });

    // -------------------------------------------------------------
    // TEST 2: BOOKING-UI-02 — Booking Number generated by backend (BK-YYYY-XXXXXX)
    // -------------------------------------------------------------
    const custA = await createCustomer('501', 'Budi Test BK');
    const leadA = await createLead(custA, mkt1Id, 'Lead A for BK number test');

    const createBookingRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: adminHeaders,
      body: {
        leadId: leadA,
        serviceDate: '2026-10-20',
        bookedValue: 12500000,
        notes: 'Uji pembuatan booking nomor otomatis format BK-YYYY-XXXXXX',
      },
    });

    const bkNumber = createBookingRes.data.data?.bookingNumber;
    const bkPattern = /^BK-\d{4}-\d{6}$/;
    const isValidPattern = bkPattern.test(bkNumber || '');

    recordResult({
      id: 'BOOKING-UI-02',
      category: 'CREATE BOOKING',
      name: 'Booking Number Auto-Generated by Backend in Format BK-YYYY-XXXXXX',
      requestAction: `POST /api/bookings with leadId ${leadA}`,
      expected: 'HTTP 201 with bookingNumber matching regex ^BK-\\d{4}-\\d{6}$',
      actual: `HTTP ${createBookingRes.status}, bookingNumber: "${bkNumber}"`,
      result: createBookingRes.status === 201 && isValidPattern ? 'PASSED' : 'FAILED',
      evidence: `Backend generated bookingNumber: ${bkNumber}`,
    });

    // -------------------------------------------------------------
    // TEST 3: BOOKING-UI-03 — booked_value = 0 accepted (Rp0 valid, produces CLOSED_WON = true)
    // -------------------------------------------------------------
    const custB = await createCustomer('502', 'Siti Rp0 Test');
    const leadB = await createLead(custB, mkt1Id, 'Lead B for Rp0 booking test');

    const createRp0Res = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: adminHeaders,
      body: {
        leadId: leadB,
        serviceDate: '2026-11-01',
        bookedValue: 0,
        notes: 'Validasi Rp0 Booking Komersial',
      },
    });

    // Check closing summary on lead
    const leadBRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${leadB}`,
      headers: adminHeaders,
    });

    const rp0Accepted = createRp0Res.status === 201;
    const leadBClosedWon = leadBRes.data.data?.isClosedWon === true;
    const leadBBookedVal = Number(leadBRes.data.data?.bookedValue);

    recordResult({
      id: 'BOOKING-UI-03',
      category: 'COMMERCIAL RULES',
      name: 'Rp0 Booked Value Accepted and Produces CLOSED_WON = TRUE with Booked Value Rp0',
      requestAction: `POST /api/bookings with bookedValue: 0 on lead ${leadB}`,
      expected: 'HTTP 201 accepted, lead isClosedWon = true and bookedValue = 0',
      actual: `HTTP ${createRp0Res.status}, isClosedWon: ${leadBClosedWon}, bookedValue: ${leadBBookedVal}`,
      result: rp0Accepted && leadBClosedWon && leadBBookedVal === 0 ? 'PASSED' : 'FAILED',
      evidence: `Booking ID: ${createRp0Res.data.data?.id}, closingStatus: ${leadBRes.data.data?.closingStatus}`,
    });

    // -------------------------------------------------------------
    // TEST 4: BOOKING-UI-04 — Negative booked_value rejected
    // -------------------------------------------------------------
    const createNegativeRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: adminHeaders,
      body: {
        leadId: leadB,
        serviceDate: '2026-11-05',
        bookedValue: -500000,
        notes: 'Negative value test',
      },
    });

    recordResult({
      id: 'BOOKING-UI-04',
      category: 'VALIDATION',
      name: 'Negative Booked Value Rejected by Backend',
      requestAction: 'POST /api/bookings with bookedValue: -500000',
      expected: 'HTTP 400 with code INVALID_BOOKED_VALUE',
      actual: `HTTP ${createNegativeRes.status}, code: ${createNegativeRes.data.code}`,
      result: createNegativeRes.status === 400 && createNegativeRes.data.code === 'INVALID_BOOKED_VALUE' ? 'PASSED' : 'FAILED',
      evidence: `Error response: ${JSON.stringify(createNegativeRes.data)}`,
    });

    // -------------------------------------------------------------
    // TEST 5: BOOKING-UI-05 — Marketing sees only assigned bookings
    // -------------------------------------------------------------
    // custC & leadC assigned to Marketing 1
    const custC = await createCustomer('503', 'Customer Assigned to MKT1');
    const leadC = await createLead(custC, mkt1Id, 'Lead assigned to MKT1');
    const bkC = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mkt1Headers,
      body: { leadId: leadC, serviceDate: '2026-10-25', bookedValue: 7000000 },
    });

    // custD & leadD assigned to Marketing 2
    const custD = await createCustomer('504', 'Customer Assigned to MKT2');
    const leadD = await createLead(custD, mkt2Id, 'Lead assigned to MKT2');
    const bkD = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: mkt2Headers,
      body: { leadId: leadD, serviceDate: '2026-10-26', bookedValue: 9000000 },
    });

    // Marketing 1 queries bookings
    const mkt1Bookings = await makeRequest(port, {
      method: 'GET',
      path: '/api/bookings?limit=100',
      headers: mkt1Headers,
    });

    const mkt1BookingIds = (mkt1Bookings.data.data || []).map((b: any) => b.id);
    const mkt1SeesOwn = mkt1BookingIds.includes(bkC.data.data?.id);
    const mkt1DoesNotSeeOther = !mkt1BookingIds.includes(bkD.data.data?.id);

    recordResult({
      id: 'BOOKING-UI-05',
      category: 'RBAC SCOPE',
      name: 'Marketing Role Scoped Exclusively to Assigned/Created Bookings',
      requestAction: 'GET /api/bookings as Marketing 1',
      expected: 'Contains booking for Lead C (assigned to MKT1) and excludes booking for Lead D (assigned to MKT2)',
      actual: `Sees own booking: ${mkt1SeesOwn}, excludes other booking: ${mkt1DoesNotSeeOther}`,
      result: mkt1SeesOwn && mkt1DoesNotSeeOther ? 'PASSED' : 'FAILED',
      evidence: `MKT1 total accessible bookings: ${mkt1Bookings.data.data?.length}`,
    });

    // -------------------------------------------------------------
    // TEST 6: BOOKING-UI-06 — Unauthorized void rejected
    // -------------------------------------------------------------
    // Marketing tries to void booking
    const mktVoidAttempt = await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${bkC.data.data?.id}/cancel`,
      headers: mkt1Headers,
      body: { reason: 'Unauthorized void attempt by marketing' },
    });

    recordResult({
      id: 'BOOKING-UI-06',
      category: 'SECURITY & RBAC',
      name: 'Unauthorized Booking Void/Cancellation Rejected (booking:void Enforcement)',
      requestAction: `POST /api/bookings/${bkC.data.data?.id}/cancel as Marketing`,
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_PERMISSION or FORBIDDEN_VOID',
      actual: `HTTP ${mktVoidAttempt.status}, code: ${mktVoidAttempt.data.code}`,
      result: mktVoidAttempt.status === 403 && (mktVoidAttempt.data.code === 'FORBIDDEN_PERMISSION' || mktVoidAttempt.data.code === 'FORBIDDEN_VOID') ? 'PASSED' : 'FAILED',
      evidence: `Response: ${JSON.stringify(mktVoidAttempt.data)}`,
    });

    // -------------------------------------------------------------
    // TEST 7: BOOKING-UI-07 — Valid booking produces CLOSED_WON
    // -------------------------------------------------------------
    const leadCRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${leadC}`,
      headers: adminHeaders,
    });
    const isClosedWonC = leadCRes.data.data?.isClosedWon === true;
    const bookedValC = Number(leadCRes.data.data?.bookedValue);

    recordResult({
      id: 'BOOKING-UI-07',
      category: 'CLOSING RULE',
      name: 'Valid Active Booking Automatically Derives CLOSED_WON on Lead',
      requestAction: `GET /api/leads/${leadC} after valid booking created`,
      expected: 'isClosedWon: true, bookedValue: 7000000',
      actual: `isClosedWon: ${isClosedWonC}, bookedValue: ${bookedValC}`,
      result: isClosedWonC && bookedValC === 7000000 ? 'PASSED' : 'FAILED',
      evidence: `Closing status: ${leadCRes.data.data?.closingStatus}, valid bookings: ${leadCRes.data.data?.validBookingCount}`,
    });

    // -------------------------------------------------------------
    // TEST 8: BOOKING-UI-08 — Cancelled booking recalculates closing (CLOSED_WON becomes false)
    // -------------------------------------------------------------
    // Supervisor voids booking bkC
    const supervisorVoid = await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${bkC.data.data?.id}/cancel`,
      headers: adminHeaders,
      body: { reason: 'Customer changed travel schedule' },
    });

    const leadCAfterVoid = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${leadC}`,
      headers: adminHeaders,
    });

    const isClosedWonAfterVoid = leadCAfterVoid.data.data?.isClosedWon === false;
    const bookedValAfterVoid = Number(leadCAfterVoid.data.data?.bookedValue);

    recordResult({
      id: 'BOOKING-UI-08',
      category: 'CLOSING RULE',
      name: 'Cancelled/Voided Booking Recalculates Closing (CLOSED_WON reverts to FALSE, Booked Value Rp0)',
      requestAction: `POST /api/bookings/${bkC.data.data?.id}/cancel as Supervisor`,
      expected: 'HTTP 200, lead isClosedWon = false, bookedValue = 0',
      actual: `HTTP ${supervisorVoid.status}, isClosedWon: ${leadCAfterVoid.data.data?.isClosedWon}, bookedValue: ${bookedValAfterVoid}`,
      result: supervisorVoid.status === 200 && isClosedWonAfterVoid && bookedValAfterVoid === 0 ? 'PASSED' : 'FAILED',
      evidence: `Voided successfully. Lead status: ${leadCAfterVoid.data.data?.closingStatus}, valid bookings: ${leadCAfterVoid.data.data?.validBookingCount}`,
    });

    // -------------------------------------------------------------
    // TEST 9: BOOKING-UI-09 — Multiple bookings calculate booked value correctly (sum of valid bookings only)
    // -------------------------------------------------------------
    const custE = await createCustomer('505', 'Multi Booking Customer');
    const leadE = await createLead(custE, mkt1Id, 'Multi Booking Lead');

    // 1st Booking: Rp5.000.000 (Active)
    const b1 = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: adminHeaders,
      body: { leadId: leadE, serviceDate: '2026-11-10', bookedValue: 5000000 },
    });

    // 2nd Booking: Rp8.000.000 (Active)
    const b2 = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: adminHeaders,
      body: { leadId: leadE, serviceDate: '2026-11-15', bookedValue: 8000000 },
    });

    // 3rd Booking: Rp3.000.000 (Cancelled)
    const b3 = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: adminHeaders,
      body: { leadId: leadE, serviceDate: '2026-11-20', bookedValue: 3000000 },
    });
    await makeRequest(port, {
      method: 'POST',
      path: `/api/bookings/${b3.data.data?.id}/cancel`,
      headers: adminHeaders,
      body: { reason: 'Armada unserviceable for this date' },
    });

    // Lead E should sum only b1 + b2 = 5M + 8M = 13M (ignoring b3 of 3M)
    const leadERes = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${leadE}`,
      headers: adminHeaders,
    });

    const totalMultiVal = Number(leadERes.data.data?.bookedValue);
    const validCount = leadERes.data.data?.validBookingCount;

    recordResult({
      id: 'BOOKING-UI-09',
      category: 'COMMERCIAL AGGREGATION',
      name: 'Multiple Bookings Accurately Aggregate Booked Value From Valid Bookings Only',
      requestAction: `Lead with 3 bookings (Rp5M active, Rp8M active, Rp3M cancelled)`,
      expected: 'bookedValue: 13000000, validBookingCount: 2',
      actual: `bookedValue: ${totalMultiVal}, validBookingCount: ${validCount}`,
      result: totalMultiVal === 13000000 && validCount === 2 ? 'PASSED' : 'FAILED',
      evidence: `b1 ID: ${b1.data.data?.id}, b2 ID: ${b2.data.data?.id}, b3 ID (voided): ${b3.data.data?.id}`,
    });

    // -------------------------------------------------------------
    // TEST 10: BOOKING-UI-10 — NEW vs REPEAT classification remains correct
    // -------------------------------------------------------------
    // Check classification for custE:
    // With 2 valid bookings, customer classification must be REPEAT.
    // The first booking (b1) had priorValidBookings = 0 -> NEW.
    // The second booking (b2) had priorValidBookings = 1 -> REPEAT.
    const b1Detail = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b1.data.data?.id}`,
      headers: adminHeaders,
    });

    const b2Detail = await makeRequest(port, {
      method: 'GET',
      path: `/api/bookings/${b2.data.data?.id}`,
      headers: adminHeaders,
    });

    const custEDetail = await makeRequest(port, {
      method: 'GET',
      path: `/api/customers/${custE}`,
      headers: adminHeaders,
    });

    const b1Classification = b1Detail.data.data?.classification;
    const b2Classification = b2Detail.data.data?.classification;
    const customerClassification = custEDetail.data.data?.classification;

    const classificationCorrect =
      b1Classification === 'NEW' &&
      b2Classification === 'REPEAT' &&
      customerClassification === 'REPEAT';

    recordResult({
      id: 'BOOKING-UI-10',
      category: 'INTELLIGENCE CLASSIFICATION',
      name: 'Customer & Booking NEW vs REPEAT Classification Accurately Evaluated',
      requestAction: `Evaluate classification for first booking, second booking, and customer profile`,
      expected: 'First booking: NEW, Second booking: REPEAT, Customer profile: REPEAT',
      actual: `First: ${b1Classification}, Second: ${b2Classification}, Customer: ${customerClassification}`,
      result: classificationCorrect ? 'PASSED' : 'FAILED',
      evidence: `Customer ${custE} classified as ${customerClassification} with ${custEDetail.data.data?.bookings?.length} bookings recorded`,
    });

    // =============================================================
    // FINAL SUMMARY
    // =============================================================
    const passedCount = testResults.filter((r) => r.result === 'PASSED').length;
    const totalTests = testResults.length;

    console.log('===============================================================');
    console.log(`VALIDATION SUMMARY: ${passedCount}/${totalTests} TESTS PASSED`);
    console.log('===============================================================\n');

    server.close();

    if (passedCount < totalTests) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  } catch (err: any) {
    console.error('Fatal error during validation suite execution:', err);
    server.close();
    process.exit(1);
  }
}

runBookingUIValidation();
