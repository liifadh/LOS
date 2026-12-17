// test/bug03_security_test.ts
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

async function runBug03SecuritySuite() {
  console.log('===============================================================');
  console.log('BUG-03 SECURITY TEST SUITE — BOOKING DOMAIN BOUNDARY');
  console.log('Testing isolation between Lead permissions and Booking domain');
  console.log('===============================================================\n');

  const client = await pool.connect();
  const testPort = 3988;
  const app = express();
  app.use(express.json());
  app.use(apiRouter);

  const server = app.listen(testPort, '127.0.0.1');

  try {
    // -------------------------------------------------------------
    // SETUP: Temporary test roles and users in Cloud SQL DB
    // -------------------------------------------------------------
    console.log('[SETUP] Provisioning test roles and users for security test...');

    // Role A: lead:view_all only (NO booking:view_all, NO booking:view_own)
    await client.query(`
      INSERT INTO roles (id, name, description, permissions)
      VALUES ('TEST_LEAD_VIEW_ALL', 'Test Role Lead View All Only', 'Security Test', '["lead:view_all"]'::jsonb)
      ON CONFLICT (id) DO UPDATE SET permissions = '["lead:view_all"]'::jsonb;
    `);

    // Role B: lead:view_assigned only (NO booking:view_own, NO booking:view_all)
    await client.query(`
      INSERT INTO roles (id, name, description, permissions)
      VALUES ('TEST_LEAD_VIEW_ASSIGNED', 'Test Role Lead View Assigned Only', 'Security Test', '["lead:view_assigned"]'::jsonb)
      ON CONFLICT (id) DO UPDATE SET permissions = '["lead:view_assigned"]'::jsonb;
    `);

    // Role C: booking:view_all (WITHOUT lead:view_all)
    await client.query(`
      INSERT INTO roles (id, name, description, permissions)
      VALUES ('TEST_BOOKING_VIEW_ALL', 'Test Role Booking View All', 'Security Test', '["booking:view_all"]'::jsonb)
      ON CONFLICT (id) DO UPDATE SET permissions = '["booking:view_all"]'::jsonb;
    `);

    // Role D: booking:view_own (WITHOUT booking:view_all)
    await client.query(`
      INSERT INTO roles (id, name, description, permissions)
      VALUES ('TEST_BOOKING_VIEW_OWN', 'Test Role Booking View Own', 'Security Test', '["booking:view_own"]'::jsonb)
      ON CONFLICT (id) DO UPDATE SET permissions = '["booking:view_own"]'::jsonb;
    `);

    // Users
    const userLeadAllRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('user.lead.viewall@test.com', 'User Lead View All', 'TEST_LEAD_VIEW_ALL', true)
      ON CONFLICT (email) DO UPDATE SET role_id = 'TEST_LEAD_VIEW_ALL', is_active = true
      RETURNING id;
    `);
    const userLeadAll = userLeadAllRes.rows[0];

    const userLeadAssignedRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('user.lead.assigned@test.com', 'User Lead Assigned', 'TEST_LEAD_VIEW_ASSIGNED', true)
      ON CONFLICT (email) DO UPDATE SET role_id = 'TEST_LEAD_VIEW_ASSIGNED', is_active = true
      RETURNING id;
    `);
    const userLeadAssigned = userLeadAssignedRes.rows[0];

    const userBookingAllRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('user.booking.all@test.com', 'User Booking All', 'TEST_BOOKING_VIEW_ALL', true)
      ON CONFLICT (email) DO UPDATE SET role_id = 'TEST_BOOKING_VIEW_ALL', is_active = true
      RETURNING id;
    `);
    const userBookingAll = userBookingAllRes.rows[0];

    const userBookingOwnRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('user.booking.own@test.com', 'User Booking Own', 'TEST_BOOKING_VIEW_OWN', true)
      ON CONFLICT (email) DO UPDATE SET role_id = 'TEST_BOOKING_VIEW_OWN', is_active = true
      RETURNING id;
    `);
    const userBookingOwn = userBookingOwnRes.rows[0];

    // Existing standard users from seed
    const marketingUserRes = await client.query(`SELECT id, email, role_id FROM users WHERE role_id = 'MARKETING' AND is_active = true LIMIT 1;`);
    const marketingUser = marketingUserRes.rows[0];

    const supervisorUserRes = await client.query(`SELECT id, email, role_id FROM users WHERE role_id = 'SUPERVISOR' AND is_active = true LIMIT 1;`);
    const supervisorUser = supervisorUserRes.rows[0];

    const masterAdminUserRes = await client.query(`SELECT id, email, role_id FROM users WHERE role_id = 'MASTER_ADMIN' AND is_active = true LIMIT 1;`);
    const masterAdminUser = masterAdminUserRes.rows[0];

    // Pick an existing valid booking for testing
    const sampleBookingRes = await client.query(`SELECT id, booking_number, lead_id, customer_id, created_by FROM bookings WHERE is_deleted = false LIMIT 1;`);
    const sampleBooking = sampleBookingRes.rows[0];

    console.log('[SETUP] Test users and sample booking acquired.\n');

    // -------------------------------------------------------------
    // TEST A: User dengan lead:view_all tetapi TANPA booking:view_all → GET /api/bookings harus 403
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': userLeadAll.id },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_BOOKING_VIEW';
      testResults.push({
        code: 'TEST-A',
        name: 'lead:view_all without booking:view_all cannot view bookings list',
        action: 'GET /api/bookings with user having lead:view_all only',
        expected: 'HTTP 403 with code FORBIDDEN_BOOKING_VIEW',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST B: User dengan lead:view_assigned tetapi TANPA booking:view_own → GET /api/bookings harus 403
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': userLeadAssigned.id },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_BOOKING_VIEW';
      testResults.push({
        code: 'TEST-B',
        name: 'lead:view_assigned without booking:view_own cannot view bookings list',
        action: 'GET /api/bookings with user having lead:view_assigned only',
        expected: 'HTTP 403 with code FORBIDDEN_BOOKING_VIEW',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST C: User dengan booking:view_all → GET /api/bookings harus 200
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': userBookingAll.id },
      });
      const passed = res.status === 200 && Array.isArray(res.data?.data);
      testResults.push({
        code: 'TEST-C',
        name: 'booking:view_all grants global booking list access',
        action: 'GET /api/bookings with user having booking:view_all',
        expected: 'HTTP 200 with booking array',
        actual: `HTTP ${res.status} (items count: ${res.data?.data?.length})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Returned ${res.data?.data?.length} bookings, totalCount: ${res.data?.totalCount}`,
      });
    }

    // -------------------------------------------------------------
    // TEST D: User dengan booking:view_own → GET /api/bookings mengikuti own scope
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': userBookingOwn.id },
      });
      // User booking own has 0 bookings initially, should return 200 with data: []
      const passed = res.status === 200 && Array.isArray(res.data?.data) && res.data?.totalCount === 0;
      testResults.push({
        code: 'TEST-D',
        name: 'booking:view_own strictly scopes to user own bookings',
        action: 'GET /api/bookings with user having booking:view_own only',
        expected: 'HTTP 200 with scoped results (0 bookings for newly created user)',
        actual: `HTTP ${res.status} (totalCount: ${res.data?.totalCount})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Scoped correctly: returned ${res.data?.data?.length} records, totalCount: ${res.data?.totalCount}`,
      });
    }

    // -------------------------------------------------------------
    // TEST E: GET /api/bookings/:id: user yang hanya memiliki lead:view_all → tidak boleh mendapatkan akses
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/bookings/${sampleBooking.id}`,
        headers: { 'x-user-id': userLeadAll.id },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_BOOKING_VIEW';
      testResults.push({
        code: 'TEST-E',
        name: 'lead:view_all cannot access single booking detail',
        action: `GET /api/bookings/${sampleBooking.id} with user having lead:view_all only`,
        expected: 'HTTP 403 with code FORBIDDEN_BOOKING_VIEW',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST F: POST /api/bookings: user yang hanya memiliki lead:* tanpa permission Booking relevan → harus ditolak
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/bookings',
        headers: { 'x-user-id': userLeadAll.id },
        body: {
          leadId: sampleBooking.lead_id,
          bookedValue: 5000000,
        },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_BOOKING_CREATE';
      testResults.push({
        code: 'TEST-F',
        name: 'POST /api/bookings requires booking:create (lead:* rejected)',
        action: 'POST /api/bookings with user having lead:view_all only',
        expected: 'HTTP 403 with code FORBIDDEN_BOOKING_CREATE',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST G: PATCH /api/bookings/:id: user yang hanya memiliki lead:* tanpa permission Booking relevan → harus ditolak
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/bookings/${sampleBooking.id}`,
        headers: { 'x-user-id': userLeadAll.id },
        body: {
          notes: 'Attempt unauthorized update by lead:view_all user',
        },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_BOOKING_MODIFY';
      testResults.push({
        code: 'TEST-G',
        name: 'PATCH /api/bookings/:id rejected for user without booking permissions',
        action: `PATCH /api/bookings/${sampleBooking.id} with user having lead:view_all only`,
        expected: 'HTTP 403 with code FORBIDDEN_BOOKING_MODIFY',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST H: Existing Marketing: Pastikan permission dan akses Booking Marketing tetap berfungsi
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': marketingUser.id },
      });
      const passed = res.status === 200 && Array.isArray(res.data?.data);
      testResults.push({
        code: 'TEST-H',
        name: 'Existing Marketing booking access via booking:view_own works',
        action: `GET /api/bookings with Marketing user (${marketingUser.email})`,
        expected: 'HTTP 200 with scoped bookings',
        actual: `HTTP ${res.status} (records count: ${res.data?.data?.length})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Marketing returned ${res.data?.data?.length} bookings, totalCount: ${res.data?.totalCount}`,
      });
    }

    // -------------------------------------------------------------
    // TEST I: Existing Supervisor: Pastikan booking:view_all tetap berfungsi
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': supervisorUser.id },
      });
      const passed = res.status === 200 && Array.isArray(res.data?.data);
      testResults.push({
        code: 'TEST-I',
        name: 'Existing Supervisor booking access via booking:view_all works',
        action: `GET /api/bookings with Supervisor user (${supervisorUser.email})`,
        expected: 'HTTP 200 with global bookings',
        actual: `HTTP ${res.status} (records count: ${res.data?.data?.length})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Supervisor returned ${res.data?.data?.length} bookings, totalCount: ${res.data?.totalCount}`,
      });
    }

    // -------------------------------------------------------------
    // TEST J: Existing Master Admin: Pastikan akses Booking tetap berfungsi
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/bookings',
        headers: { 'x-user-id': masterAdminUser.id },
      });
      const passed = res.status === 200 && Array.isArray(res.data?.data);
      testResults.push({
        code: 'TEST-J',
        name: 'Existing Master Admin full booking access works',
        action: `GET /api/bookings with Master Admin user (${masterAdminUser.email})`,
        expected: 'HTTP 200 with full bookings',
        actual: `HTTP ${res.status} (records count: ${res.data?.data?.length})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Master Admin returned ${res.data?.data?.length} bookings, totalCount: ${res.data?.totalCount}`,
      });
    }

    // -------------------------------------------------------------
    // PRINT SUMMARY
    // -------------------------------------------------------------
    console.log('\n===============================================================');
    console.log('BUG-03 SECURITY TEST RESULTS:');
    console.log('===============================================================');
    let allPassed = true;
    for (const r of testResults) {
      const icon = r.result === 'PASSED' ? '✅ PASS' : '❌ FAIL';
      console.log(`[${r.code}] ${icon} - ${r.name}`);
      console.log(`   Action:   ${r.action}`);
      console.log(`   Expected: ${r.expected}`);
      console.log(`   Actual:   ${r.actual}`);
      console.log(`   Evidence: ${r.evidence}`);
      if (r.result !== 'PASSED') allPassed = false;
    }

    console.log('\n===============================================================');
    console.log(`FINAL SECURITY TEST OUTCOME: ${allPassed ? 'ALL 10 TESTS PASSED (10/10)' : 'TESTS FAILED'}`);
    console.log('===============================================================');

    if (!allPassed) {
      process.exit(1);
    }
  } finally {
    // Cleanup temporary test users and roles
    try {
      await client.query(`
        DELETE FROM users WHERE email IN (
          'user.lead.viewall@test.com',
          'user.lead.assigned@test.com',
          'user.booking.all@test.com',
          'user.booking.own@test.com'
        );
        DELETE FROM roles WHERE id IN (
          'TEST_LEAD_VIEW_ALL',
          'TEST_LEAD_VIEW_ASSIGNED',
          'TEST_BOOKING_VIEW_ALL',
          'TEST_BOOKING_VIEW_OWN'
        );
      `);
    } catch (e) {
      console.error('Cleanup error:', e);
    }
    client.release();
    server.close();
    await pool.end();
  }
}

runBug03SecuritySuite().catch((err) => {
  console.error('Fatal error in BUG-03 test suite:', err);
  process.exit(1);
});
