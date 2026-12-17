// test/bug05_security_test.ts
import { Pool } from 'pg';
import http from 'http';
import express from 'express';
import { apiRouter } from '../src/routes/api.ts';

const pool = new Pool({
  host: process.env.SQL_HOST,
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  database: process.env.SQL_DB_NAME,
});

interface TestCaseResult {
  code: string;
  name: string;
  action: string;
  expected: string;
  actual: string;
  result: 'PASSED' | 'FAILED';
  evidence: string;
}

const testResults: TestCaseResult[] = [];

async function makeRequest(
  port: number,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: any;
  }
): Promise<{ status: number; data: any; headers: http.IncomingHttpHeaders }> {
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
          let parsed: any = {};
          try {
            parsed = JSON.parse(rawData);
          } catch {
            parsed = { raw: rawData };
          }
          resolve({
            status: res.statusCode || 500,
            data: parsed,
            headers: res.headers,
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

async function runBug05SecuritySuite() {
  console.log('===============================================================');
  console.log('BUG-05 SECURITY TEST SUITE — CS COMMERCIAL DATA EXPOSURE ISOLATION');
  console.log('Testing Authorization & Commercial Sales Data Boundary for CS');
  console.log('===============================================================\n');

  const client = await pool.connect();
  const testPort = 3991;
  const app = express();
  app.use(express.json());
  app.use(apiRouter);

  const server = app.listen(testPort, '127.0.0.1');

  try {
    console.log('[SETUP] Querying users and configuring scenario data for BUG-05...');

    // Pre-cleanup in case of previous run residue
    await client.query(`
      DELETE FROM cs_tickets WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN ('081288880001', '081288880002'));
      DELETE FROM follow_ups WHERE note = 'Follow-up commercial note for BUG05';
      DELETE FROM bookings WHERE booking_number = 'BKG-BUG05-COMM-001';
      DELETE FROM leads WHERE need_description = 'Sensitive Commercial Lead for BUG05';
      DELETE FROM customers WHERE whatsapp IN ('081288880001', '081288880002');
    `);

    // 1. Roles & Users
    const csRes = await client.query(`SELECT id, email, name, role_id FROM users WHERE role_id = 'CUSTOMER_SERVICE' AND is_active = true LIMIT 1;`);
    const csUser = csRes.rows[0];

    const mktRes = await client.query(`SELECT id, email, name, role_id FROM users WHERE role_id = 'MARKETING' AND is_active = true LIMIT 1;`);
    const marketingUser = mktRes.rows[0];

    const adminRes = await client.query(`SELECT id, email, name, role_id FROM users WHERE role_id = 'MASTER_ADMIN' AND is_active = true LIMIT 1;`);
    const masterAdmin = adminRes.rows[0];

    const srvRes = await client.query(`SELECT id FROM services WHERE is_active = true LIMIT 1;`);
    const csSrvRes = await client.query(`SELECT id FROM services WHERE code IN ('AKAP', 'HIBA_BANDARA', 'KOMPLAIN', 'KEHILANGAN') AND is_active = true LIMIT 1;`);
    const srcRes = await client.query(`SELECT id FROM lead_sources WHERE is_active = true LIMIT 1;`);
    const validServiceId = srvRes.rows[0].id;
    const validCsServiceId = csSrvRes.rows[0]?.id || validServiceId;
    const validSourceId = srcRes.rows[0].id;

    // 2. Customer 1 (Shared: has commercial bookings/leads AND has a CS ticket)
    const cust1Res = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, email, address, city, customer_type, notes, is_deleted)
      VALUES ('PT Solusi Mandiri BUG05', 'PT Solusi Mandiri', '081288880001', '081288880001', 'solusi@mandiri.test', 'Jl Gatot Subroto 10', 'Jakarta', 'CORPORATE', 'Customer VIP', false)
      RETURNING id;
    `);
    const customer1Id = cust1Res.rows[0].id;

    // Create a commercial lead for Customer 1
    const lead1Res = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, stage, priority, budget, need_description, created_by, is_deleted)
      VALUES ('${customer1Id}', '${validServiceId}', '${validSourceId}', 'DIGITAL_MARKETING', '${marketingUser.id}', 'PROPOSAL', 'HIGH', 150000000, 'Sensitive Commercial Lead for BUG05', '${marketingUser.id}', false)
      RETURNING id;
    `);
    const lead1Id = lead1Res.rows[0].id;

    // Create a commercial booking for Customer 1
    const booking1Res = await client.query(`
      INSERT INTO bookings (booking_number, customer_id, lead_id, service_id, booking_date, service_date, booked_value, status, created_by, is_deleted)
      VALUES ('BKG-BUG05-COMM-001', '${customer1Id}', '${lead1Id}', '${validServiceId}', NOW(), NOW() + interval '5 days', 150000000, 'CONFIRMED', '${marketingUser.id}', false)
      RETURNING id;
    `);

    // Create a commercial follow-up for Customer 1's lead
    await client.query(`
      INSERT INTO follow_ups (lead_id, user_id, activity_type, note, next_action, result)
      VALUES ('${lead1Id}', '${marketingUser.id}', 'CALL', 'Follow-up commercial note for BUG05', 'Send revised invoice', 'INTERESTED');
    `);

    // Create a CS ticket for Customer 1 (brings Customer 1 into CS scope)
    await client.query(`
      INSERT INTO cs_tickets (ticket_number, customer_id, service_id, subject, description, category, priority, status, is_deleted, created_by)
      VALUES ('CS-2026-BUG05-A', '${customer1Id}', '${validServiceId}', 'Keluhan AC Bus Kurang Dingin', 'Penumpang mengeluhkan suhu AC', 'COMPLAINT', 'MEDIUM', 'IN_PROGRESS', false, '${csUser.id}');
    `);

    // 3. Customer 2 (Pure Sales: has sales leads/bookings but NO CS ticket)
    const cust2Res = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, email, address, city, customer_type, notes, is_deleted)
      VALUES ('CV Niaga Perkasa Sales Only', 'CV Niaga Perkasa', '081288880002', '081288880002', 'niaga@perkasa.test', 'Jl Sudirman 45', 'Bandung', 'CORPORATE', 'Customer Prospek', false)
      RETURNING id;
    `);
    const customer2Id = cust2Res.rows[0].id;

    console.log('[SETUP] Seeded Customer 1 (in CS & Sales scope) and Customer 2 (Sales only scope).\n');

    // -------------------------------------------------------------
    // TEST 1: CS user calls GET /api/customers
    // Expected: HTTP 200, response rows do NOT contain leadCount, bookingCount, bookedValue, classification
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/customers',
        headers: { 'x-user-id': csUser.id },
      });
      const rows = res.data?.data || [];
      const hasLeadCount = rows.some((r: any) => 'leadCount' in r);
      const hasBookingCount = rows.some((r: any) => 'bookingCount' in r);
      const hasBookedValue = rows.some((r: any) => 'bookedValue' in r);
      const hasClassification = rows.some((r: any) => 'classification' in r);

      const passed =
        res.status === 200 &&
        !hasLeadCount &&
        !hasBookingCount &&
        !hasBookedValue &&
        !hasClassification &&
        rows.length > 0;

      testResults.push({
        code: 'TEST-1',
        name: 'CS GET /api/customers excludes sales & commercial metrics',
        action: `GET /api/customers as CS (${csUser.name})`,
        expected: 'HTTP 200, leadCount, bookingCount, bookedValue, and classification are absent from every row',
        actual: `HTTP ${res.status}, hasLeadCount: ${hasLeadCount}, hasBookedValue: ${hasBookedValue}, hasClassification: ${hasClassification}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(rows[0] || {}),
      });
    }

    // -------------------------------------------------------------
    // TEST 2: CS user calls GET /api/customers/:id for Customer 1 (in CS scope)
    // Expected: HTTP 200, profile and csTickets present, leads/bookings/followUps/classification absent
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/customers/${customer1Id}`,
        headers: { 'x-user-id': csUser.id },
      });
      const data = res.data?.data || {};
      const hasProfile = Boolean(data.id && data.contact_name && data.whatsapp);
      const hasCSTickets = Array.isArray(data.csTickets) && data.csTickets.length > 0;
      const hasLeads = 'leads' in data;
      const hasBookings = 'bookings' in data;
      const hasFollowUps = 'followUps' in data;
      const hasClassification = 'classification' in data;
      const hasBookedValue = 'bookedValue' in data || 'total_booked_value' in data;

      const passed =
        res.status === 200 &&
        hasProfile &&
        hasCSTickets &&
        !hasLeads &&
        !hasBookings &&
        !hasFollowUps &&
        !hasClassification &&
        !hasBookedValue;

      testResults.push({
        code: 'TEST-2',
        name: 'CS GET /api/customers/:id isolates customer detail from commercial sales data',
        action: `GET /api/customers/${customer1Id} as CS (${csUser.name})`,
        expected: 'HTTP 200 with customer profile & csTickets, NO leads/bookings/followUps/classification/bookedValue',
        actual: `HTTP ${res.status}, hasProfile: ${hasProfile}, hasCSTickets: ${hasCSTickets}, hasLeads: ${hasLeads}, hasBookings: ${hasBookings}, hasClassification: ${hasClassification}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify({
          id: data.id,
          contact_name: data.contact_name,
          csTicketCount: data.csTickets?.length,
          leads: data.leads,
          bookings: data.bookings,
          classification: data.classification,
        }),
      });
    }

    // -------------------------------------------------------------
    // TEST 3: CS user calls GET /api/customers/:id for Customer 2 (outside CS scope)
    // Expected: HTTP 403 CUSTOMER_OUT_OF_SCOPE
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/customers/${customer2Id}`,
        headers: { 'x-user-id': csUser.id },
      });
      const passed = res.status === 403 && res.data?.code === 'CUSTOMER_OUT_OF_SCOPE';

      testResults.push({
        code: 'TEST-3',
        name: 'CS GET /api/customers/:id rejects customer outside CS scope',
        action: `GET /api/customers/${customer2Id} as CS (${csUser.name})`,
        expected: 'HTTP 403 CUSTOMER_OUT_OF_SCOPE',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST 4: Marketing user calls GET /api/customers/:id for Customer 1
    // Expected: HTTP 200, Marketing user continues to see assigned leads, bookings, follow-ups, and classification
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/customers/${customer1Id}`,
        headers: { 'x-user-id': marketingUser.id },
      });
      const data = res.data?.data || {};
      const hasLeads = Array.isArray(data.leads) && data.leads.length > 0;
      const hasBookings = Array.isArray(data.bookings) && data.bookings.length > 0;
      const hasClassification = Boolean(data.classification);

      const passed = res.status === 200 && hasLeads && hasBookings && hasClassification;

      testResults.push({
        code: 'TEST-4',
        name: 'Marketing GET /api/customers/:id preserves assigned sales data & classification',
        action: `GET /api/customers/${customer1Id} as Marketing (${marketingUser.name})`,
        expected: 'HTTP 200 with leads, bookings, and classification intact',
        actual: `HTTP ${res.status}, hasLeads: ${hasLeads}, hasBookings: ${hasBookings}, classification: ${data.classification}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify({
          leadsCount: data.leads?.length,
          bookingsCount: data.bookings?.length,
          classification: data.classification,
        }),
      });
    }

    // -------------------------------------------------------------
    // TEST 5: Master Admin calls GET /api/customers/:id for Customer 1
    // Expected: HTTP 200, Master Admin sees all commercial data (leads, bookings, follow-ups, classification)
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/customers/${customer1Id}`,
        headers: { 'x-user-id': masterAdmin.id },
      });
      const data = res.data?.data || {};
      const hasLeads = Array.isArray(data.leads) && data.leads.length > 0;
      const hasBookings = Array.isArray(data.bookings) && data.bookings.length > 0;
      const hasClassification = Boolean(data.classification);

      const passed = res.status === 200 && hasLeads && hasBookings && hasClassification;

      testResults.push({
        code: 'TEST-5',
        name: 'Master Admin GET /api/customers/:id preserves global commercial visibility',
        action: `GET /api/customers/${customer1Id} as Master Admin (${masterAdmin.name})`,
        expected: 'HTTP 200 with global access to all leads, bookings, and classification',
        actual: `HTTP ${res.status}, hasLeads: ${hasLeads}, hasBookings: ${hasBookings}, classification: ${data.classification}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify({
          leadsCount: data.leads?.length,
          bookingsCount: data.bookings?.length,
          classification: data.classification,
        }),
      });
    }

    // -------------------------------------------------------------
    // TEST 6: Non-CS user calls GET /api/customers (Regression check)
    // Expected: HTTP 200 with leadCount, bookingCount, bookedValue, classification present
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/customers',
        headers: { 'x-user-id': masterAdmin.id },
      });
      const rows = res.data?.data || [];
      const targetRow = rows.find((r: any) => r.id === customer1Id);
      const hasCommercialMetrics =
        targetRow &&
        'leadCount' in targetRow &&
        'bookingCount' in targetRow &&
        'bookedValue' in targetRow &&
        'classification' in targetRow;

      const passed = res.status === 200 && Boolean(hasCommercialMetrics);

      testResults.push({
        code: 'TEST-6',
        name: 'Admin/Non-CS GET /api/customers retains commercial & classification columns',
        action: `GET /api/customers as Master Admin (${masterAdmin.name})`,
        expected: 'HTTP 200, row contains leadCount, bookingCount, bookedValue, classification',
        actual: `HTTP ${res.status}, hasCommercialMetrics: ${Boolean(hasCommercialMetrics)} (classification: ${targetRow?.classification})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(targetRow || {}),
      });
    }

    // -------------------------------------------------------------
    // TEST 7: CS user attempts GET /api/leads
    // Expected: HTTP 403 FORBIDDEN_LEAD_VIEW
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/leads',
        headers: { 'x-user-id': csUser.id },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_LEAD_VIEW';

      testResults.push({
        code: 'TEST-7',
        name: 'CS directly accessing GET /api/leads is rejected with 403',
        action: `GET /api/leads as CS (${csUser.name})`,
        expected: 'HTTP 403 FORBIDDEN_LEAD_VIEW',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST 8: CS user attempts GET /api/bookings
    // Expected: HTTP 403 FORBIDDEN_BOOKING_VIEW
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': csUser.id },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_BOOKING_VIEW';

      testResults.push({
        code: 'TEST-8',
        name: 'CS directly accessing GET /api/bookings is rejected with 403',
        action: `GET /api/bookings as CS (${csUser.name})`,
        expected: 'HTTP 403 FORBIDDEN_BOOKING_VIEW',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST 9: CS user accesses CS tickets domain (Operational verification)
    // Expected: HTTP 200 on GET /api/cs/tickets and HTTP 201 on POST /api/cs/tickets
    // -------------------------------------------------------------
    {
      const listRes = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/cs/tickets',
        headers: { 'x-user-id': csUser.id },
      });

      const createRes = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/cs/tickets',
        headers: { 'x-user-id': csUser.id },
        body: {
          ticketNumber: 'CS-2026-BUG05-NEW',
          customerId: customer1Id,
          serviceId: validCsServiceId,
          subject: 'Pertanyaan Layanan Bagasi',
          description: 'Pelanggan menanyakan kapasitas muat bagasi bus',
          category: 'INQUIRY',
          priority: 'LOW',
        },
      });

      const passed = listRes.status === 200 && createRes.status === 201;

      testResults.push({
        code: 'TEST-9',
        name: 'CS operations (tickets read/create) remain fully functional',
        action: `GET and POST /api/cs/tickets as CS (${csUser.name})`,
        expected: 'HTTP 200 on list tickets, HTTP 201 on create ticket',
        actual: `List: HTTP ${listRes.status}, Create: HTTP ${createRes.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify({ listCount: listRes.data?.data?.length, createdTicket: createRes.data?.data?.ticketNumber }),
      });
    }

    // Print Summary Matrix
    console.log('\n===============================================================');
    console.log('BUG-05 VERIFICATION MATRIX RESULTS');
    console.log('===============================================================');
    let allPassed = true;
    for (const tr of testResults) {
      const statusSymbol = tr.result === 'PASSED' ? 'PASS [✓]' : 'FAIL [✗]';
      if (tr.result !== 'PASSED') allPassed = false;
      console.log(`${statusSymbol} ${tr.code} — ${tr.name}`);
      console.log(`  Action:   ${tr.action}`);
      console.log(`  Expected: ${tr.expected}`);
      console.log(`  Actual:   ${tr.actual}`);
      console.log(`  Evidence: ${tr.evidence}`);
      console.log('---------------------------------------------------------------');
    }

    if (allPassed) {
      console.log('\n>>> SUCCESS: ALL 9 TEST CASES FOR BUG-05 PASSED WITHOUT REGRESSION! <<<\n');
    } else {
      console.error('\n>>> FAILURE: ONE OR MORE BUG-05 TEST CASES FAILED! <<<\n');
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('Test run encountered an unexpected error:', err);
    process.exitCode = 1;
  } finally {
    // Teardown
    try {
      await client.query(`
        DELETE FROM cs_tickets WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN ('081288880001', '081288880002'));
        DELETE FROM follow_ups WHERE note = 'Follow-up commercial note for BUG05';
        DELETE FROM bookings WHERE booking_number = 'BKG-BUG05-COMM-001';
        DELETE FROM leads WHERE need_description = 'Sensitive Commercial Lead for BUG05';
        DELETE FROM customers WHERE whatsapp IN ('081288880001', '081288880002');
      `);
      client.release();
    } catch (e) {
      console.error('Error during cleanup:', e);
    }
    server.close();
    await pool.end();
    process.exit(process.exitCode || 0);
  }
}

runBug05SecuritySuite();
