// test/phase1_security_validation.ts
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
  id: string;
  name: string;
  requestAction: string;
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
          let parsed = {};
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

async function runSecurityTests() {
  console.log('===============================================================');
  console.log('HIBA LOS PHASE 1 — SECURITY & RBAC VERIFICATION SUITE');
  console.log('Testing against Cloud SQL PostgreSQL and Express API Middleware');
  console.log('===============================================================\n');

  const client = await pool.connect();
  const testPort = 3999;
  const app = express();
  app.use(express.json());
  app.use(apiRouter);

  const server = app.listen(testPort, '127.0.0.1');

  try {
    // -------------------------------------------------------------
    // SETUP: Provision Known Test Users with Roles in Cloud SQL DB
    // -------------------------------------------------------------
    console.log('[SETUP] Provisioning clean test users in Cloud SQL database...');

    // Master Admin
    const adminUserRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.master.admin@hibagroup.com', 'Test Master Admin', 'MASTER_ADMIN', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'MASTER_ADMIN'
      RETURNING id, role_id, email;
    `);
    const masterAdmin = adminUserRes.rows[0];

    // Admin Leads
    const adminLeadsRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.admin.leads@hibagroup.com', 'Test Admin Leads', 'ADMIN_LEADS', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'ADMIN_LEADS'
      RETURNING id, role_id, email;
    `);
    const adminLeads = adminLeadsRes.rows[0];

    // Marketing A
    const mktARes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.marketing.a@hibagroup.com', 'Test Marketing A', 'MARKETING', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'MARKETING'
      RETURNING id, role_id, email;
    `);
    const marketingA = mktARes.rows[0];

    // Marketing B
    const mktBRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.marketing.b@hibagroup.com', 'Test Marketing B', 'MARKETING', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'MARKETING'
      RETURNING id, role_id, email;
    `);
    const marketingB = mktBRes.rows[0];

    // Customer Service
    const csUserRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.cs@hibagroup.com', 'Test CS Officer', 'CUSTOMER_SERVICE', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'CUSTOMER_SERVICE'
      RETURNING id, role_id, email;
    `);
    const csUser = csUserRes.rows[0];

    // Inactive User
    const inactiveUserRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.inactive.user@hibagroup.com', 'Test Inactive User', 'MARKETING', false)
      ON CONFLICT (email) DO UPDATE SET is_active = false
      RETURNING id, role_id, email;
    `);
    const inactiveUser = inactiveUserRes.rows[0];

    // Fetch master services & sources
    const srvCW = (await client.query(`SELECT id FROM services WHERE code = 'CW'`)).rows[0].id;
    const srvLainLain = (await client.query(`SELECT id FROM services WHERE code = 'LAIN_LAIN'`)).rows[0].id;
    const srvKomplain = (await client.query(`SELECT id FROM services WHERE code = 'KOMPLAIN'`)).rows[0].id;

    const srcWeb = (await client.query(`SELECT id FROM lead_sources WHERE code = 'WEBSITE'`)).rows[0].id;
    const srcSelf = (await client.query(`SELECT id FROM lead_sources WHERE code = 'SELF_SOURCED' OR code = 'MARKETING_SELF_SOURCED'`)).rows[0].id;

    // Clean up any existing test customers with these WhatsApp numbers
    const phase1WhatsApps = "'6281200000001', '6281200000002', '6281200000003', '6281200000004'";
    await client.query(`
      DELETE FROM follow_ups WHERE lead_id IN (SELECT id FROM leads WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${phase1WhatsApps})));
      DELETE FROM bookings WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${phase1WhatsApps}));
      DELETE FROM lead_reassignments WHERE lead_id IN (SELECT id FROM leads WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${phase1WhatsApps})));
      DELETE FROM cs_tickets WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${phase1WhatsApps}));
      DELETE FROM leads WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${phase1WhatsApps}));
      DELETE FROM customers WHERE whatsapp IN (${phase1WhatsApps});
    `);

    // Create Test Customers
    // Customer 1: Will have lead assigned to Marketing A
    const cust1Res = await client.query(`
      INSERT INTO customers (company_name, contact_name, whatsapp, customer_type)
      VALUES ('PT Alpha Solusi (Mkt A)', 'Bpk Hendra', '6281200000001', 'CORPORATE')
      RETURNING id;
    `);
    const cust1Id = cust1Res.rows[0].id;

    // Customer 2: Will have lead assigned to Marketing B
    const cust2Res = await client.query(`
      INSERT INTO customers (company_name, contact_name, whatsapp, customer_type)
      VALUES ('PT Beta Nusantara (Mkt B)', 'Ibu Dewi', '6281200000002', 'CORPORATE')
      RETURNING id;
    `);
    const cust2Id = cust2Res.rows[0].id;

    // Customer 3: Out of scope (No leads or bookings)
    const cust3Res = await client.query(`
      INSERT INTO customers (company_name, contact_name, whatsapp, customer_type)
      VALUES ('PT Gamma Global (Out of scope)', 'Bpk Surya', '6281200000003', 'CORPORATE')
      RETURNING id;
    `);
    const cust3Id = cust3Res.rows[0].id;

    // Customer 4: CS Scope only
    const cust4Res = await client.query(`
      INSERT INTO customers (company_name, contact_name, whatsapp, customer_type)
      VALUES ('PT Delta Logistik (CS Scope)', 'Bpk Rudi CS', '6281200000004', 'CORPORATE')
      RETURNING id;
    `);
    const cust4Id = cust4Res.rows[0].id;

    // Create Lead for Customer 1 assigned to Marketing A
    const lead1Res = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, created_by, stage)
      VALUES ($1, $2, $3, 'DIGITAL_MARKETING', $4, $5, 'LEAD')
      RETURNING id;
    `, [cust1Id, srvCW, srcWeb, marketingA.id, adminLeads.id]);
    const lead1Id = lead1Res.rows[0].id;

    // Create Lead for Customer 2 assigned to Marketing B
    const lead2Res = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, created_by, stage)
      VALUES ($1, $2, $3, 'DIGITAL_MARKETING', $4, $5, 'LEAD')
      RETURNING id;
    `, [cust2Id, srvCW, srcWeb, marketingB.id, adminLeads.id]);
    const lead2Id = lead2Res.rows[0].id;

    // Create CS Ticket for Customer 4
    await client.query(`
      INSERT INTO cs_tickets (ticket_number, customer_id, service_id, category, subject, description, created_by)
      VALUES ('CS-TEST-0001', $1, $2, 'KOMPLAIN', 'Komplain AC Bus', 'AC kurang dingin', $3);
    `, [cust4Id, srvKomplain, csUser.id]);

    // Create Booking for Lead 1
    const bookingRes = await client.query(`
      INSERT INTO bookings (booking_number, lead_id, customer_id, service_id, booking_date, service_date, booked_value, status, created_by)
      VALUES ('BK-2026-SECTST', $1, $2, $3, CURRENT_DATE, CURRENT_DATE, 5000000, 'CONFIRMED', $4)
      RETURNING id;
    `, [lead1Id, cust1Id, srvCW, marketingA.id]);
    const bookingId = bookingRes.rows[0].id;

    console.log('[SETUP] Test baseline seeded successfully.\n');

    // =========================================================================
    // TEST EXECUTION
    // =========================================================================

    // AUTH-01: Unauthenticated request to protected API
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/auth/me',
      });
      const passed = res.status === 401;
      testResults.push({
        id: 'AUTH-01',
        name: 'Unauthenticated request to protected API',
        requestAction: 'GET /auth/me without Authorization header',
        expected: 'HTTP 401 Unauthorized',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // AUTH-02: Authenticated active user can access permitted endpoint
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/auth/me',
        headers: { 'x-user-id': marketingA.id },
      });
      const passed = res.status === 200 && res.data.user.email === marketingA.email && res.data.user.roleId === 'MARKETING';
      testResults.push({
        id: 'AUTH-02',
        name: 'Authenticated active user can access permitted endpoint',
        requestAction: 'GET /auth/me with active Marketing A user session',
        expected: 'HTTP 200 with user identity and database-driven permissions',
        actual: `HTTP ${res.status} (Role: ${res.data?.user?.roleId})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `user_id=${res.data?.user?.id}, role=${res.data?.user?.roleId}, perms_count=${res.data?.user?.permissions?.length}`,
      });
    }

    // AUTH-03: Inactive user denied
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/auth/me',
        headers: { 'x-user-id': inactiveUser.id },
      });
      const passed = res.status === 403 || res.status === 401;
      testResults.push({
        id: 'AUTH-03',
        name: 'Inactive user denied',
        requestAction: 'GET /auth/me with is_active = false user session',
        expected: 'HTTP 403 Forbidden / Access Denied',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-01: Marketing has lead:create_self
    {
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/leads',
        headers: { 'x-user-id': marketingA.id },
        body: {
          customerId: cust1Id,
          serviceId: srvCW,
          sourceId: srcSelf,
          needDescription: 'Prospecting canvassing bus wisata',
        },
      });
      const passed = res.status === 201 && res.data.data.originType === 'MARKETING_SELF_SOURCED' && res.data.data.assignedTo === marketingA.id;
      testResults.push({
        id: 'RBAC-01',
        name: 'Marketing has lead:create_self',
        requestAction: 'POST /api/leads by Marketing A',
        expected: 'HTTP 201 Created with origin_type locked to MARKETING_SELF_SOURCED',
        actual: `HTTP ${res.status} (origin: ${res.data?.data?.originType}, assignedTo: ${res.data?.data?.assignedTo})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Lead ID=${res.data?.data?.id}`,
      });
    }

    // RBAC-02: Marketing tries lead:create_all_sources
    {
      // Attempting to select DIGITAL_MARKETING origin as Marketing user
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/leads',
        headers: { 'x-user-id': marketingA.id },
        body: {
          customerId: cust1Id,
          serviceId: srvCW,
          sourceId: srcWeb,
          originType: 'DIGITAL_MARKETING', // Marketing trying to forge digital marketing lead
        },
      });
      // In our secure implementation, Marketing choosing digital source is rejected with 403 or locked to MARKETING_SELF_SOURCED
      const isLocked = res.status === 403 || res.data?.data?.originType === 'MARKETING_SELF_SOURCED';
      testResults.push({
        id: 'RBAC-02',
        name: 'Marketing tries lead:create_all_sources / forge DIGITAL_MARKETING',
        requestAction: 'POST /api/leads by Marketing A specifying origin_type=DIGITAL_MARKETING',
        expected: 'Backend overrides/enforces origin_type to MARKETING_SELF_SOURCED (No digital marketing attribution allowed)',
        actual: `HTTP ${res.status} with enforced origin: ${res.data?.data?.originType}`,
        result: isLocked ? 'PASSED' : 'FAILED',
        evidence: `Forced origin: ${res.data?.data?.originType}`,
      });
    }

    // RBAC-03: Admin Leads has lead:create_all_sources
    {
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/leads',
        headers: { 'x-user-id': adminLeads.id },
        body: {
          customerId: cust1Id,
          serviceId: srvCW,
          sourceId: srcWeb,
          originType: 'DIGITAL_MARKETING',
          assignedTo: marketingA.id,
          needDescription: 'Lead website dari inbound campaign',
        },
      });
      const passed = res.status === 201 && res.data.data.originType === 'DIGITAL_MARKETING';
      testResults.push({
        id: 'RBAC-03',
        name: 'Admin Leads has lead:create_all_sources',
        requestAction: 'POST /api/leads by Admin Leads with DIGITAL_MARKETING origin',
        expected: 'HTTP 201 Created with DIGITAL_MARKETING origin allowed',
        actual: `HTTP ${res.status} (origin: ${res.data?.data?.originType})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Lead ID=${res.data?.data?.id}`,
      });
    }

    // RBAC-04: Admin Leads tries lead:create_self
    {
      // Admin Leads does not have lead:create_self in permission matrix
      const permCheck = await client.query(`
        SELECT permissions FROM roles WHERE id = 'ADMIN_LEADS';
      `);
      const perms: string[] = permCheck.rows[0].permissions;
      const hasCreateSelf = perms.includes('lead:create_self');
      testResults.push({
        id: 'RBAC-04',
        name: 'Admin Leads cannot use lead:create_self',
        requestAction: 'Database & Middleware inspection of Admin Leads permissions',
        expected: 'lead:create_self NOT present in Admin Leads permissions',
        actual: `has lead:create_self = ${hasCreateSelf}`,
        result: !hasCreateSelf ? 'PASSED' : 'FAILED',
        evidence: `Permissions: [${perms.join(', ')}]`,
      });
    }

    // RBAC-05: Customer Service tries lead:create_self
    {
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/leads',
        headers: { 'x-user-id': csUser.id },
        body: {
          customerId: cust4Id,
          serviceId: srvCW,
          sourceId: srcSelf,
        },
      });
      const passed = res.status === 403;
      testResults.push({
        id: 'RBAC-05',
        name: 'Customer Service tries lead:create_self',
        requestAction: 'POST /api/leads by Customer Service user',
        expected: 'HTTP 403 Forbidden',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-06: Marketing has lead:view_assigned
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/leads',
        headers: { 'x-user-id': marketingA.id },
      });
      const allAssignedToMe = res.data.data.every((l: any) => l.assignedTo === marketingA.id);
      const passed = res.status === 200 && allAssignedToMe && res.data.data.length > 0;
      testResults.push({
        id: 'RBAC-06',
        name: 'Marketing has lead:view_assigned',
        requestAction: 'GET /api/leads by Marketing A',
        expected: 'HTTP 200, only leads where assigned_to = Marketing A returned',
        actual: `HTTP ${res.status}, count: ${res.data.count}, allAssignedToMe: ${allAssignedToMe}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Returned ${res.data.count} leads, all belonging to ${marketingA.id}`,
      });
    }

    // RBAC-07: Marketing attempts to access another marketer's lead by ID
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/leads/${lead2Id}`, // lead2 is assigned to Marketing B
        headers: { 'x-user-id': marketingA.id },
      });
      const passed = res.status === 403 || res.status === 404;
      testResults.push({
        id: 'RBAC-07',
        name: "Marketing attempts to access another marketer's lead by ID",
        requestAction: `GET /api/leads/${lead2Id} (owned by Marketing B) as Marketing A`,
        expected: 'HTTP 403 Forbidden',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-08: Marketing attempts pagination enumeration of all leads
    {
      // Attempting parameter injection to override assigned_to
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/leads?assigned_to=${marketingB.id}&page=1&limit=50`,
        headers: { 'x-user-id': marketingA.id },
      });
      // The backend must force assigned_to to Marketing A, ignoring Marketing B parameter!
      const leakedOther = res.data.data.some((l: any) => l.assignedTo === marketingB.id);
      const passed = res.status === 200 && !leakedOther;
      testResults.push({
        id: 'RBAC-08',
        name: 'Marketing attempts pagination enumeration of all leads via ?assigned_to injection',
        requestAction: `GET /api/leads?assigned_to=${marketingB.id} as Marketing A`,
        expected: 'No data leakage; parameter ignored, returns only Marketing A leads',
        actual: `HTTP ${res.status}, leakedOther: ${leakedOther}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Zero leads of Marketing B exposed to Marketing A`,
      });
    }

    // RBAC-09: Marketing attempts customer enumeration
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/customers',
        headers: { 'x-user-id': marketingA.id },
      });
      const visibleIds = res.data.data.map((c: any) => c.id);
      const seesOwn = visibleIds.includes(cust1Id);
      const seesOther = visibleIds.includes(cust2Id) || visibleIds.includes(cust3Id);
      const passed = res.status === 200 && seesOwn && !seesOther;
      testResults.push({
        id: 'RBAC-09',
        name: 'Marketing attempts customer enumeration',
        requestAction: 'GET /api/customers as Marketing A',
        expected: 'Only assigned scope returned (Customer 1 only; Customers 2 & 3 hidden)',
        actual: `HTTP ${res.status}, seesOwn=${seesOwn}, seesOther=${seesOther}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Visible customers: [${visibleIds.join(', ')}]`,
      });
    }

    // RBAC-10: Marketing attempts GET /api/customers/:id for out-of-scope customer
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/customers/${cust2Id}`, // Customer 2 belongs to Marketing B
        headers: { 'x-user-id': marketingA.id },
      });
      const passed = res.status === 403 || res.status === 404;
      testResults.push({
        id: 'RBAC-10',
        name: 'Marketing attempts GET /api/customers/:id for out-of-scope customer',
        requestAction: `GET /api/customers/${cust2Id} as Marketing A`,
        expected: 'HTTP 403 Forbidden / Out of scope',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-11: Admin Leads can access customer global scope
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/customers',
        headers: { 'x-user-id': adminLeads.id },
      });
      const visibleIds = res.data.data.map((c: any) => c.id);
      const hasAll = visibleIds.includes(cust1Id) && visibleIds.includes(cust2Id) && visibleIds.includes(cust3Id);
      const passed = res.status === 200 && hasAll;
      testResults.push({
        id: 'RBAC-11',
        name: 'Admin Leads can access customer global scope',
        requestAction: 'GET /api/customers as Admin Leads',
        expected: 'HTTP 200 with global access across all customers',
        actual: `HTTP ${res.status}, count: ${res.data.count}, hasAll: ${hasAll}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Admin Leads sees all customer records in organization`,
      });
    }

    // RBAC-12: Master Admin can access global lead/customer scope
    {
      const resCust = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/customers',
        headers: { 'x-user-id': masterAdmin.id },
      });
      const resLeads = await makeRequest(testPort, {
        method: 'GET',
        path: '/api/leads',
        headers: { 'x-user-id': masterAdmin.id },
      });
      const passed = resCust.status === 200 && resLeads.status === 200 && resCust.data.count >= 4;
      testResults.push({
        id: 'RBAC-12',
        name: 'Master Admin can access global lead/customer scope',
        requestAction: 'GET /api/customers and GET /api/leads as Master Admin',
        expected: 'HTTP 200 with global scope',
        actual: `Cust status: ${resCust.status}, Leads status: ${resLeads.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Master Admin accessed ${resCust.data.count} customers and ${resLeads.data.count} leads`,
      });
    }

    // RBAC-13: Customer Service can access CS-scoped customer data
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/customers/${cust4Id}`, // Customer 4 has CS ticket
        headers: { 'x-user-id': csUser.id },
      });
      const passed = res.status === 200 && res.data.data.id === cust4Id;
      testResults.push({
        id: 'RBAC-13',
        name: 'Customer Service can access CS-scoped customer data',
        requestAction: `GET /api/customers/${cust4Id} as Customer Service`,
        expected: 'HTTP 200 allowed for customer with CS ticket',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Customer ${cust4Id} successfully retrieved by CS`,
      });
    }

    // RBAC-14: Customer Service cannot access global customer database
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/customers/${cust1Id}`, // Customer 1 has no CS ticket
        headers: { 'x-user-id': csUser.id },
      });
      const passed = res.status === 403 || res.status === 404;
      testResults.push({
        id: 'RBAC-14',
        name: 'Customer Service cannot access global customer database (unscoped customer)',
        requestAction: `GET /api/customers/${cust1Id} as Customer Service`,
        expected: 'HTTP 403 Forbidden',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-15: Marketing attempts service:select_lain_lain
    {
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/leads',
        headers: { 'x-user-id': marketingA.id },
        body: {
          customerId: cust1Id,
          serviceId: srvLainLain, // LAIN_LAIN service
          sourceId: srcSelf,
        },
      });
      const passed = res.status === 403 && res.data.code === 'FORBIDDEN_SERVICE_LAIN_LAIN';
      testResults.push({
        id: 'RBAC-15',
        name: 'Marketing attempts service:select_lain_lain',
        requestAction: 'POST /api/leads with LAIN_LAIN service by Marketing A',
        expected: 'HTTP 403 Forbidden (Service LAIN_LAIN is restricted)',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-16: Admin Leads uses service:select_lain_lain
    {
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: '/api/leads',
        headers: { 'x-user-id': adminLeads.id },
        body: {
          customerId: cust1Id,
          serviceId: srvLainLain, // LAIN_LAIN service
          sourceId: srcWeb,
          originType: 'OTHER',
          needDescription: 'Kebutuhan khusus rute luar kota',
        },
      });
      const passed = res.status === 201 && res.data.data.serviceId === srvLainLain;
      testResults.push({
        id: 'RBAC-16',
        name: 'Admin Leads uses service:select_lain_lain',
        requestAction: 'POST /api/leads with LAIN_LAIN service by Admin Leads',
        expected: 'HTTP 201 Created (Admin Leads is authorized)',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Lead created with service_id=${srvLainLain}`,
      });
    }

    // RBAC-17: Marketing attempts booking:void
    {
      const res = await makeRequest(testPort, {
        method: 'POST',
        path: `/api/bookings/${bookingId}/void`,
        headers: { 'x-user-id': marketingA.id },
        body: { reason: 'Marketing trying to void booking' },
      });
      const passed = res.status === 403 && res.data.code === 'FORBIDDEN_PERMISSION';
      testResults.push({
        id: 'RBAC-17',
        name: 'Marketing attempts booking:void',
        requestAction: `POST /api/bookings/${bookingId}/void as Marketing A`,
        expected: 'HTTP 403 Forbidden (booking:void missing)',
        actual: `HTTP ${res.status} (code: ${res.data?.code})`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-18: Unauthorized origin modification
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/leads/${lead1Id}/origin`,
        headers: { 'x-user-id': marketingA.id },
        body: { newOriginType: 'OTHER', reason: 'Marketing trying to override origin' },
      });
      const passed = res.status === 403;
      testResults.push({
        id: 'RBAC-18',
        name: 'Unauthorized origin modification (Marketing attempts origin override)',
        requestAction: `PATCH /api/leads/${lead1Id}/origin as Marketing A`,
        expected: 'HTTP 403 Forbidden (lead:modify_origin_type missing)',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // RBAC-19: Master Admin origin modification & Audit Log generated
    {
      const res = await makeRequest(testPort, {
        method: 'PATCH',
        path: `/api/leads/${lead1Id}/origin`,
        headers: { 'x-user-id': masterAdmin.id },
        body: { newOriginType: 'OTHER', reason: 'Koreksi penugasan oleh Master Admin' },
      });
      
      // Verify audit log entry in database
      const auditRes = await client.query(`
        SELECT * FROM audit_logs 
        WHERE entity = 'leads' AND entity_id = $1 AND action = 'OVERRIDE_LEAD_ATTRIBUTION'
        ORDER BY timestamp DESC LIMIT 1;
      `, [lead1Id]);

      const auditFound = auditRes.rows.length === 1 && auditRes.rows[0].user_id === masterAdmin.id;
      const passed = res.status === 200 && res.data.data.originType === 'OTHER' && auditFound;

      testResults.push({
        id: 'RBAC-19',
        name: 'Master Admin origin modification & Audit Log verification',
        requestAction: `PATCH /api/leads/${lead1Id}/origin as Master Admin`,
        expected: 'HTTP 200 and immutable audit_logs row created',
        actual: `HTTP ${res.status}, Audit row created: ${auditFound}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: `Audit ID=${auditRes.rows[0]?.id}, action=${auditRes.rows[0]?.action}, user=${auditRes.rows[0]?.user_id}`,
      });
    }

    // RBAC-20: Unauthenticated request cannot bypass authorization through query parameters
    {
      const res = await makeRequest(testPort, {
        method: 'GET',
        path: `/api/leads?assigned_to=${marketingA.id}&role=MASTER_ADMIN&is_admin=true`,
      });
      const passed = res.status === 401;
      testResults.push({
        id: 'RBAC-20',
        name: 'Unauthenticated request cannot bypass authorization through query parameters',
        requestAction: 'GET /api/leads with query spoofing (?role=MASTER_ADMIN&is_admin=true)',
        expected: 'HTTP 401 Unauthorized (Strict backend rejection)',
        actual: `HTTP ${res.status}`,
        result: passed ? 'PASSED' : 'FAILED',
        evidence: JSON.stringify(res.data),
      });
    }

    // -------------------------------------------------------------
    // PRINT DETAILED RESULTS TABLE
    // -------------------------------------------------------------
    console.log('---------------------------------------------------------------------------------------------------------');
    console.log('| TEST ID | STATUS  | EXPECTED                         | ACTUAL RESULT                           |');
    console.log('---------------------------------------------------------------------------------------------------------');
    for (const t of testResults) {
      const padId = t.id.padEnd(7);
      const padStatus = t.result === 'PASSED' ? '✓ PASS ' : '✗ FAIL ';
      const padExp = t.expected.slice(0, 32).padEnd(32);
      const padAct = t.actual.slice(0, 40).padEnd(40);
      console.log(`| ${padId} | ${padStatus} | ${padExp} | ${padAct} |`);
    }
    console.log('---------------------------------------------------------------------------------------------------------\n');

    const totalPassed = testResults.filter((t) => t.result === 'PASSED').length;
    const totalFailed = testResults.filter((t) => t.result === 'FAILED').length;

    console.log(`TOTAL TESTS: ${testResults.length}`);
    console.log(`PASSED: ${totalPassed}`);
    console.log(`FAILED: ${totalFailed}`);

    if (totalFailed === 0) {
      console.log('\n>>> PHASE 1 STATUS = PASS <<<');
    } else {
      console.error('\n>>> PHASE 1 STATUS = FAILED <<<');
    }
  } catch (error) {
    console.error('Fatal error during security test execution:', error);
  } finally {
    server.close();
    client.release();
    await pool.end();
  }
}

runSecurityTests();
