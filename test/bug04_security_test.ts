// test/bug04_security_test.ts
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

async function runBug04SecuritySuite() {
  console.log('===============================================================');
  console.log('BUG-04 SECURITY TEST SUITE — CUSTOMER SCOPE AUTHORIZATION');
  console.log('Testing Resource-Level Authorization on PATCH /api/customers/:id');
  console.log('===============================================================\n');

  const client = await pool.connect();
  const testPort = 3989;
  const app = express();
  app.use(express.json());
  app.use(apiRouter);

  const server = app.listen(testPort, '127.0.0.1');

  try {
    console.log('[SETUP] Querying users and configuring test scenario data...');

    // Pre-cleanup in case of previous run residue
    await client.query(`
      DELETE FROM cs_tickets WHERE ticket_number = 'CS-2026-TEST-D';
      DELETE FROM leads WHERE need_description IN ('Lead for Cust A', 'Lead for Cust B');
      DELETE FROM audit_logs WHERE user_id IN (SELECT id FROM users WHERE email IN ('no.perm.user@test.com', 'inactive.user.bug04@test.com'));
      DELETE FROM customers WHERE whatsapp IN ('081299990001', '081299990002', '081299990003', '081299990004', '081299990005');
      DELETE FROM users WHERE email IN ('no.perm.user@test.com', 'inactive.user.bug04@test.com');
      DELETE FROM roles WHERE id = 'ROLE_NO_CUST_PERM';
    `);

    // 1. Roles & Users setup
    // Marketing A & B
    const mktARes = await client.query(`SELECT id, email, name, role_id FROM users WHERE role_id = 'MARKETING' AND is_active = true ORDER BY id ASC LIMIT 1;`);
    const mktBRes = await client.query(`SELECT id, email, name, role_id FROM users WHERE role_id = 'MARKETING' AND is_active = true ORDER BY id DESC LIMIT 1;`);
    const marketingA = mktARes.rows[0];
    const marketingB = mktBRes.rows[0];

    // CS User
    const csRes = await client.query(`SELECT id, email, name, role_id FROM users WHERE role_id = 'CUSTOMER_SERVICE' AND is_active = true LIMIT 1;`);
    const csUser = csRes.rows[0];

    // Master Admin User
    const adminRes = await client.query(`SELECT id, email, name, role_id FROM users WHERE role_id = 'MASTER_ADMIN' AND is_active = true LIMIT 1;`);
    const masterAdmin = adminRes.rows[0];

    // Temporary User Without Customer Permission
    await client.query(`
      INSERT INTO roles (id, name, description, permissions)
      VALUES ('ROLE_NO_CUST_PERM', 'No Customer Permission Role', 'Test', '["booking:view_all"]'::jsonb)
      ON CONFLICT (id) DO UPDATE SET permissions = '["booking:view_all"]'::jsonb;
    `);

    const noPermUserRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('no.perm.user@test.com', 'User No Customer Perm', 'ROLE_NO_CUST_PERM', true)
      ON CONFLICT (email) DO UPDATE SET role_id = 'ROLE_NO_CUST_PERM', is_active = true
      RETURNING id, email;
    `);
    const noPermUser = noPermUserRes.rows[0];

    // Temporary Inactive User
    const inactiveUserRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('inactive.user.bug04@test.com', 'Inactive User BUG04', 'MARKETING', false)
      ON CONFLICT (email) DO UPDATE SET is_active = false
      RETURNING id, email;
    `);
    const inactiveUser = inactiveUserRes.rows[0];

    // Fetch valid service & source
    const srvRes = await client.query(`SELECT id FROM services WHERE is_active = true LIMIT 1;`);
    const srcRes = await client.query(`SELECT id FROM lead_sources WHERE is_active = true LIMIT 1;`);
    const validServiceId = srvRes.rows[0].id;
    const validSourceId = srcRes.rows[0].id;

    // 2. Prepare test customers
    // Customer in Marketing A scope:
    const custARes = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, customer_type, is_deleted)
      VALUES ('Customer In Mkt A Scope', 'Mkt A Corp', '081299990001', '081299990001', 'COMPANY', false)
      RETURNING id;
    `);
    const custAId = custARes.rows[0].id;

    // Create lead assigned to Marketing A for Customer A
    const leadARes = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, stage, origin_type, assigned_to, created_by, need_description, is_deleted)
      VALUES ('${custAId}', '${validServiceId}', '${validSourceId}', 'LEAD', 'DIGITAL_MARKETING', '${marketingA.id}', '${marketingA.id}', 'Lead for Cust A', false)
      RETURNING id;
    `);
    const leadAId = leadARes.rows[0].id;

    // Customer in Marketing B scope:
    const custBRes = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, customer_type, is_deleted)
      VALUES ('Customer In Mkt B Scope', 'Mkt B Corp', '081299990002', '081299990002', 'COMPANY', false)
      RETURNING id;
    `);
    const custBId = custBRes.rows[0].id;

    // Create lead assigned to Marketing B for Customer B
    const leadBRes = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, stage, origin_type, assigned_to, created_by, need_description, is_deleted)
      VALUES ('${custBId}', '${validServiceId}', '${validSourceId}', 'LEAD', 'DIGITAL_MARKETING', '${marketingB.id}', '${marketingB.id}', 'Lead for Cust B', false)
      RETURNING id;
    `);
    const leadBId = leadBRes.rows[0].id;

    // Customer C: completely unassigned / unrelated to Marketing A
    const custCRes = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, customer_type, is_deleted)
      VALUES ('Customer Unrelated C', 'Unrelated Corp', '081299990003', '081299990003', 'COMPANY', false)
      RETURNING id;
    `);
    const custCId = custCRes.rows[0].id;

    // Customer D in CS Scope (Customer with an active CS Ticket)
    const custDRes = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, customer_type, is_deleted)
      VALUES ('Customer In CS Scope D', 'CS Corp', '081299990004', '081299990004', 'COMPANY', false)
      RETURNING id;
    `);
    const custDId = custDRes.rows[0].id;

    // Create CS Ticket for Customer D
    await client.query(`
      INSERT INTO cs_tickets (ticket_number, customer_id, service_id, subject, description, category, priority, status, is_deleted, created_by)
      VALUES ('CS-2026-TEST-D', '${custDId}', '${validServiceId}', 'CS Ticket for Customer D', 'Description D', 'COMPLAINT', 'HIGH', 'NEW', false, '${csUser.id}');
    `);

    // Customer E: Pure Sales customer (Has NO CS tickets)
    const custERes = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, customer_type, is_deleted)
      VALUES ('Customer Pure Sales E', 'Sales Only Corp', '081299990005', '081299990005', 'COMPANY', false)
      RETURNING id;
    `);
    const custEId = custERes.rows[0].id;

    console.log('[SETUP] Test baseline and customer scopes established.\n');

    // -------------------------------------------------------------
    // TEST-A: Marketing A PATCH customer yang berada dalam scope Marketing A
    // Expected: HTTP 200 / successful update
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custAId}`,
        headers: { 'x-user-id': marketingA.id },
        body: { contactName: 'Customer In Mkt A Scope Updated' },
      });
      const passed = res.status === 200 && res.data?.data?.contactName === 'Customer In Mkt A Scope Updated';
      testResults.push({
        code: 'TEST-A',
        name: 'Marketing A updates customer in own assigned scope',
        action: `PATCH /api/customers/${custAId} as Marketing A (${marketingA.name})`,
        expected: 'HTTP 200 with updated contactName',
        actual: `HTTP ${res.status} (contactName: ${res.data?.data?.contactName})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-B: Marketing A PATCH customer yang berada di scope Marketing B
    // Expected: HTTP 403 code CUSTOMER_OUT_OF_SCOPE
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custBId}`,
        headers: { 'x-user-id': marketingA.id },
        body: { contactName: 'Attempted Hijack by Mkt A' },
      });
      const passed = res.status === 403 && res.data?.code === 'CUSTOMER_OUT_OF_SCOPE';
      testResults.push({
        code: 'TEST-B',
        name: 'Marketing A rejected from PATCH customer in Marketing B scope',
        action: `PATCH /api/customers/${custBId} as Marketing A`,
        expected: 'HTTP 403 with code CUSTOMER_OUT_OF_SCOPE',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-C: Marketing A PATCH customer tidak memiliki hubungan/relasi ke Marketing A
    // Expected: HTTP 403 code CUSTOMER_OUT_OF_SCOPE
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custCId}`,
        headers: { 'x-user-id': marketingA.id },
        body: { contactName: 'Attempted Update Unrelated Cust C' },
      });
      const passed = res.status === 403 && res.data?.code === 'CUSTOMER_OUT_OF_SCOPE';
      testResults.push({
        code: 'TEST-C',
        name: 'Marketing A rejected from PATCH customer with no relation to Mkt A',
        action: `PATCH /api/customers/${custCId} as Marketing A`,
        expected: 'HTTP 403 with code CUSTOMER_OUT_OF_SCOPE',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-D: Customer Service A PATCH customer yang berada dalam CS scope
    // Expected: HTTP 200 / successful update
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custDId}`,
        headers: { 'x-user-id': csUser.id },
        body: { notes: 'Updated notes by CS User' },
      });
      const passed = res.status === 200 && res.data?.data?.notes === 'Updated notes by CS User';
      testResults.push({
        code: 'TEST-D',
        name: 'Customer Service updates customer in CS scope (has CS ticket)',
        action: `PATCH /api/customers/${custDId} as CS User (${csUser.name})`,
        expected: 'HTTP 200 with updated notes',
        actual: `HTTP ${res.status} (notes: ${res.data?.data?.notes})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-E: Customer Service A PATCH customer di luar CS scope (Pure Sales customer)
    // Expected: HTTP 403 code CUSTOMER_OUT_OF_SCOPE
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custEId}`,
        headers: { 'x-user-id': csUser.id },
        body: { notes: 'Attempted update on pure sales customer by CS' },
      });
      const passed = res.status === 403 && res.data?.code === 'CUSTOMER_OUT_OF_SCOPE';
      testResults.push({
        code: 'TEST-E',
        name: 'Customer Service rejected from PATCH pure sales customer (outside CS scope)',
        action: `PATCH /api/customers/${custEId} as CS User`,
        expected: 'HTTP 403 with code CUSTOMER_OUT_OF_SCOPE',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-F: User dengan customer:view_all PATCH customer milik user lain
    // Expected: HTTP 200 global allowed
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custBId}`,
        headers: { 'x-user-id': masterAdmin.id },
        body: { notes: 'Master Admin global update on Cust B' },
      });
      const passed = res.status === 200 && res.data?.data?.notes === 'Master Admin global update on Cust B';
      testResults.push({
        code: 'TEST-F',
        name: 'User with customer:view_all (Master Admin) can update any customer globally',
        action: `PATCH /api/customers/${custBId} as Master Admin (${masterAdmin.name})`,
        expected: 'HTTP 200 with updated notes',
        actual: `HTTP ${res.status} (notes: ${res.data?.data?.notes})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-G: User tanpa seluruh customer permission
    // Expected: HTTP 403 FORBIDDEN_CUSTOMER_UPDATE
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custAId}`,
        headers: { 'x-user-id': noPermUser.id },
        body: { contactName: 'Unauthorized attempt by no-perm user' },
      });
      const passed = res.status === 403 && res.data?.code === 'FORBIDDEN_CUSTOMER_UPDATE';
      testResults.push({
        code: 'TEST-G',
        name: 'User without customer permissions rejected on PATCH',
        action: `PATCH /api/customers/${custAId} as User without customer permissions`,
        expected: 'HTTP 403 with code FORBIDDEN_CUSTOMER_UPDATE',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-H: Anonymous request (missing Authorization / x-user-id)
    // Expected: HTTP 401 AUTH_TOKEN_MISSING
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custAId}`,
        body: { contactName: 'Anonymous attempt' },
      });
      const passed = res.status === 401 && res.data?.code === 'AUTH_TOKEN_MISSING';
      testResults.push({
        code: 'TEST-H',
        name: 'Anonymous request rejected on PATCH',
        action: `PATCH /api/customers/${custAId} without auth header`,
        expected: 'HTTP 401 with code AUTH_TOKEN_MISSING',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-I: Inactive user request
    // Expected: HTTP 403 USER_INACTIVE
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custAId}`,
        headers: { 'x-user-id': inactiveUser.id },
        body: { contactName: 'Inactive user attempt' },
      });
      const passed = res.status === 403 && res.data?.code === 'USER_INACTIVE';
      testResults.push({
        code: 'TEST-I',
        name: 'Inactive user rejected on PATCH',
        action: `PATCH /api/customers/${custAId} as inactive user`,
        expected: 'HTTP 403 with code USER_INACTIVE',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // TEST-J: DIRECT API BYPASS: Direct HTTP PATCH with known customer ID of another user
    // Expected: HTTP 403 CUSTOMER_OUT_OF_SCOPE (authorization denies request even though ID is known)
    // -------------------------------------------------------------
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/customers/${custBId}`,
        headers: { 'x-user-id': marketingA.id },
        body: {
          contactName: 'DIRECT API BYPASS ATTEMPT',
          phone: '081299998888',
        },
      });

      // Verify the database record was NOT changed
      const checkDb = await client.query(`SELECT contact_name, phone FROM customers WHERE id = '${custBId}';`);
      const dbTampered = checkDb.rows[0].contact_name === 'DIRECT API BYPASS ATTEMPT';

      const passed = res.status === 403 && res.data?.code === 'CUSTOMER_OUT_OF_SCOPE' && !dbTampered;
      testResults.push({
        code: 'TEST-J',
        name: 'Direct API Bypass attempt targeting known foreign customer ID strictly rejected',
        action: `Direct HTTP PATCH /api/customers/${custBId} with Marketing A token`,
        expected: 'HTTP 403 CUSTOMER_OUT_OF_SCOPE and zero database tampering',
        actual: `HTTP ${res.status} (code: ${res.data?.code}), dbTampered: ${dbTampered}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `HTTP Status: ${res.status}, response body: ${JSON.stringify(res.data)}, DB contact_name intact: "${checkDb.rows[0].contact_name}"`,
      });
    }

    // -------------------------------------------------------------
    // SUMMARY
    // -------------------------------------------------------------
    console.log('\n===============================================================');
    console.log('BUG-04 SECURITY TEST RESULTS:');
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
    // Cleanup temporary test data
    try {
      await client.query(`
        DELETE FROM cs_tickets WHERE ticket_number = 'CS-2026-TEST-D';
        DELETE FROM leads WHERE need_description IN ('Lead for Cust A', 'Lead for Cust B');
        DELETE FROM audit_logs WHERE user_id IN (SELECT id FROM users WHERE email IN ('no.perm.user@test.com', 'inactive.user.bug04@test.com'));
        DELETE FROM customers WHERE whatsapp IN ('081299990001', '081299990002', '081299990003', '081299990004', '081299990005');
        DELETE FROM users WHERE email IN ('no.perm.user@test.com', 'inactive.user.bug04@test.com');
        DELETE FROM roles WHERE id = 'ROLE_NO_CUST_PERM';
      `);
    } catch (e) {
      console.error('Cleanup error:', e);
    }
    client.release();
    server.close();
    await pool.end();
  }
}

runBug04SecuritySuite().catch((err) => {
  console.error('Fatal error in BUG-04 test suite:', err);
  process.exit(1);
});
