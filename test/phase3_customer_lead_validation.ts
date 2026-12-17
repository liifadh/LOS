// test/phase3_customer_lead_validation.ts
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

    req.on('error', (err) => reject(err));
    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

async function runPhase3Validation() {
  console.log('===============================================================');
  console.log('HIBA LOS PHASE 3 — CUSTOMER + LEAD MANAGEMENT VERIFICATION SUITE');
  console.log('Testing against Cloud SQL PostgreSQL and Express Backend');
  console.log('===============================================================\n');

  const client = await pool.connect();
  const testPort = 3997;
  const app = express();
  app.use(express.json());
  app.use(apiRouter);
  app.use(masterRouter);

  const server = app.listen(testPort, '127.0.0.1');

  try {
    // -------------------------------------------------------------
    // SETUP: Master seeds & Test users
    // -------------------------------------------------------------
    await runAllSeeds(pool);

    // Master Admin
    const adminRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('phase3.admin@hibagroup.com', 'Phase 3 Master Admin', 'MASTER_ADMIN', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'MASTER_ADMIN'
      RETURNING id, role_id, email;
    `);
    const masterAdmin = adminRes.rows[0];

    // Admin Leads
    const adminLeadsRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('phase3.admin.leads@hibagroup.com', 'Phase 3 Admin Leads', 'ADMIN_LEADS', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'ADMIN_LEADS'
      RETURNING id, role_id, email;
    `);
    const adminLeads = adminLeadsRes.rows[0];

    // Marketing A
    const mktARes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('phase3.mkt.a@hibagroup.com', 'Phase 3 Marketing A', 'MARKETING', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'MARKETING'
      RETURNING id, role_id, email;
    `);
    const marketingA = mktARes.rows[0];

    // Marketing B
    const mktBRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('phase3.mkt.b@hibagroup.com', 'Phase 3 Marketing B', 'MARKETING', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'MARKETING'
      RETURNING id, role_id, email;
    `);
    const marketingB = mktBRes.rows[0];

    // Customer Service
    const csRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('phase3.cs@hibagroup.com', 'Phase 3 CS Officer', 'CUSTOMER_SERVICE', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'CUSTOMER_SERVICE'
      RETURNING id, role_id, email;
    `);
    const customerService = csRes.rows[0];

    // Inactive Marketing user
    const inactRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('phase3.inactive.mkt@hibagroup.com', 'Phase 3 Inactive Marketer', 'MARKETING', false)
      ON CONFLICT (email) DO UPDATE SET is_active = false, role_id = 'MARKETING'
      RETURNING id, role_id, email;
    `);
    const inactiveMarketer = inactRes.rows[0];

    // Services
    const cwService = (await client.query("SELECT id, code, category FROM services WHERE code = 'CW'")).rows[0];
    const akapService = (await client.query("SELECT id, code, category FROM services WHERE code = 'AKAP'")).rows[0];
    const lainService = (await client.query("SELECT id, code, category FROM services WHERE code = 'LAIN_LAIN'")).rows[0];

    // Sources
    const webSource = (await client.query("SELECT id, code, default_origin_type FROM lead_sources WHERE code = 'WEBSITE'")).rows[0];
    const selfSource = (await client.query("SELECT id, code, default_origin_type FROM lead_sources WHERE code = 'SELF_SOURCED'")).rows[0];

    const adminHeader = { 'x-user-id': masterAdmin.id };
    const adminLeadsHeader = { 'x-user-id': adminLeads.id };
    const mktAHeader = { 'x-user-id': marketingA.id };
    const mktBHeader = { 'x-user-id': marketingB.id };
    const csHeader = { 'x-user-id': customerService.id };
    const inactHeader = { 'x-user-id': inactiveMarketer.id };

    console.log('[SETUP] Seed data and users initialized successfully.\n');

    // =========================================================================
    // 1. CUSTOMER TESTS (CUSTOMER-01 to CUSTOMER-07)
    // =========================================================================

    const testWa1 = '08123456701';
    const normWa1 = '628123456701';

    // Clean up test customer phone numbers first to ensure fresh test runs
    const testWhatsApps = `'${normWa1}', '628123456702', '628123456703', '628123456704', '628123456705'`;
    await client.query(`
      DELETE FROM follow_ups WHERE lead_id IN (SELECT id FROM leads WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${testWhatsApps})));
      DELETE FROM bookings WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${testWhatsApps}));
      DELETE FROM lead_reassignments WHERE lead_id IN (SELECT id FROM leads WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${testWhatsApps})));
      DELETE FROM cs_tickets WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${testWhatsApps}));
      DELETE FROM leads WHERE customer_id IN (SELECT id FROM customers WHERE whatsapp IN (${testWhatsApps}));
      DELETE FROM customers WHERE whatsapp IN (${testWhatsApps});
    `);

    // CUSTOMER-01: Create customer with normalization
    const c1Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/customers',
      headers: adminLeadsHeader,
      body: {
        contactName: 'Budi Santoso',
        companyName: 'PT Maju Bersama',
        whatsapp: testWa1,
        city: 'Jakarta',
      },
    });

    const cust1 = c1Res.data.data;
    recordResult({
      id: 'CUSTOMER-01',
      category: 'Customer Management',
      name: 'Customer Creation with WhatsApp Normalization',
      requestAction: `POST /api/customers with whatsapp: ${testWa1}`,
      expected: `Status 201, stored whatsapp: ${normWa1}`,
      actual: `Status ${c1Res.status}, stored whatsapp: ${cust1?.whatsapp}`,
      result: c1Res.status === 201 && cust1?.whatsapp === normWa1 ? 'PASSED' : 'FAILED',
      evidence: `Customer ID: ${cust1?.id}, Normalized WhatsApp: ${cust1?.whatsapp}`,
    });

    // CUSTOMER-02: Duplicate detection with formatted phone string (+62 812-3456-701)
    const c2Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/customers',
      headers: adminLeadsHeader,
      body: {
        contactName: 'Budi Duplicate Attempt',
        companyName: 'PT Maju Clone',
        whatsapp: '+62 812-3456-701',
      },
    });

    const countWa1 = (await client.query(`SELECT COUNT(*)::int as cnt FROM customers WHERE whatsapp = '${normWa1}' AND is_deleted = false`)).rows[0].cnt;
    recordResult({
      id: 'CUSTOMER-02',
      category: 'Duplicate Detection',
      name: 'Duplicate Active Customer WhatsApp Detection',
      requestAction: 'POST /api/customers with formatted duplicate: +62 812-3456-701',
      expected: 'Status 200, isExisting: true, existing customer returned, 0 duplicate rows created',
      actual: `Status ${c2Res.status}, isExisting: ${c2Res.data.isExisting}, matching rows in DB: ${countWa1}`,
      result: c2Res.status === 200 && c2Res.data.isExisting === true && countWa1 === 1 ? 'PASSED' : 'FAILED',
      evidence: `Returned ID: ${c2Res.data.data?.id} matches original Customer ID: ${cust1?.id}`,
    });

    // CUSTOMER-03: Format variant duplicate detection (e.g. 0812-3456-702 vs 628123456702)
    const testWa2 = '628123456702';
    const c3Init = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/customers',
      headers: adminLeadsHeader,
      body: {
        contactName: 'Citra Dewi',
        whatsapp: '0812-3456-702',
      },
    });
    const c3Dup = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/customers',
      headers: adminLeadsHeader,
      body: {
        contactName: 'Citra Variant',
        whatsapp: '628123456702',
      },
    });
    const countWa2 = (await client.query(`SELECT COUNT(*)::int as cnt FROM customers WHERE whatsapp = '${testWa2}' AND is_deleted = false`)).rows[0].cnt;
    recordResult({
      id: 'CUSTOMER-03',
      category: 'Duplicate Detection',
      name: 'Format Variant Duplicate Prevention',
      requestAction: 'POST /api/customers with 0812-3456-702 then 628123456702',
      expected: 'Returns existing customer, total rows with normalized number = 1',
      actual: `Initial status: ${c3Init.status}, Duplicate status: ${c3Dup.status}, DB rows count: ${countWa2}`,
      result: c3Dup.status === 200 && c3Dup.data.isExisting === true && countWa2 === 1 ? 'PASSED' : 'FAILED',
      evidence: `Initial ID: ${c3Init.data.data?.id}, Duplicate ID: ${c3Dup.data.data?.id}`,
    });

    // CUSTOMER-04: Soft-deleted customer duplicate check (Must not silently resurrect or duplicate)
    const testWa3 = '628123456703';
    const delCustRes = await client.query(`
      INSERT INTO customers (contact_name, whatsapp, is_deleted, deleted_at)
      VALUES ('Deleted User', '${testWa3}', true, NOW())
      RETURNING id;
    `);
    const deletedCustId = delCustRes.rows[0].id;

    const c4Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/customers',
      headers: adminLeadsHeader,
      body: {
        contactName: 'Resurrection Attempt',
        whatsapp: '0812-3456-703',
      },
    });
    const countWa3 = (await client.query(`SELECT COUNT(*)::int as cnt FROM customers WHERE whatsapp = '${testWa3}'`)).rows[0].cnt;
    recordResult({
      id: 'CUSTOMER-04',
      category: 'Customer Lifecycle',
      name: 'Soft-deleted Customer Duplicate Protection',
      requestAction: 'POST /api/customers for previously soft-deleted customer',
      expected: 'Status 409 CUSTOMER_DELETED, no new active customer created',
      actual: `Status ${c4Res.status}, error code: ${c4Res.data.code}, total DB rows: ${countWa3}`,
      result: c4Res.status === 409 && c4Res.data.code === 'CUSTOMER_DELETED' && countWa3 === 1 ? 'PASSED' : 'FAILED',
      evidence: `Rejected resurrection of soft-deleted customer ID: ${deletedCustId}`,
    });

    // CUSTOMER-05: Scoped listing (Marketing sees assigned scope, Admin Leads sees all)
    // Setup: Customer for Marketing A, Customer for Marketing B
    const custARes = await client.query(`
      INSERT INTO customers (contact_name, whatsapp, is_deleted)
      VALUES ('Customer Of Marketing A', '628123456704', false)
      RETURNING id;
    `);
    const custAId = custARes.rows[0].id;
    // Assign lead of CustA to Marketing A
    await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, created_by, stage)
      VALUES ('${custAId}', '${cwService.id}', '${selfSource.id}', 'MARKETING_SELF_SOURCED', '${marketingA.id}', '${marketingA.id}', 'LEAD');
    `);

    const custBRes = await client.query(`
      INSERT INTO customers (contact_name, whatsapp, is_deleted)
      VALUES ('Customer Of Marketing B', '628123456705', false)
      RETURNING id;
    `);
    const custBId = custBRes.rows[0].id;
    // Assign lead of CustB to Marketing B
    await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, assigned_to, created_by, stage)
      VALUES ('${custBId}', '${cwService.id}', '${selfSource.id}', 'MARKETING_SELF_SOURCED', '${marketingB.id}', '${marketingB.id}', 'LEAD');
    `);

    const mktAList = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/customers',
      headers: mktAHeader,
    });
    const adminList = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/customers',
      headers: adminLeadsHeader,
    });

    const mktASeesCustA = mktAList.data.data?.some((c: any) => c.id === custAId);
    const mktASeesCustB = mktAList.data.data?.some((c: any) => c.id === custBId);
    const adminSeesBoth = adminList.data.data?.some((c: any) => c.id === custAId) && adminList.data.data?.some((c: any) => c.id === custBId);

    recordResult({
      id: 'CUSTOMER-05',
      category: 'Customer RBAC Scope',
      name: 'Marketing Scoped Customer Listing vs Admin Leads Global Listing',
      requestAction: 'GET /api/customers as Marketing A vs Admin Leads',
      expected: 'Marketing A sees CustA but NOT CustB; Admin Leads sees both',
      actual: `Marketing A sees CustA: ${mktASeesCustA}, CustB: ${mktASeesCustB}. Admin sees both: ${adminSeesBoth}`,
      result: mktASeesCustA && !mktASeesCustB && adminSeesBoth ? 'PASSED' : 'FAILED',
      evidence: `Marketing A list count: ${mktAList.data.count}, Admin Leads list count: ${adminList.data.count}`,
    });

    // CUSTOMER-06: Direct access to out-of-scope customer detail
    const mktABAccess = await makeRequest(testPort, {
      method: 'GET',
      path: `/api/customers/${custBId}`,
      headers: mktAHeader,
    });
    recordResult({
      id: 'CUSTOMER-06',
      category: 'Customer RBAC Scope',
      name: 'Direct Access Prevention to Out-of-Scope Customer',
      requestAction: `GET /api/customers/${custBId} as Marketing A`,
      expected: 'Status 403 Forbidden (CUSTOMER_OUT_OF_SCOPE)',
      actual: `Status ${mktABAccess.status}, code: ${mktABAccess.data.code}`,
      result: mktABAccess.status === 403 && mktABAccess.data.code === 'CUSTOMER_OUT_OF_SCOPE' ? 'PASSED' : 'FAILED',
      evidence: `Protected Cust B ID: ${custBId} from Marketing A (${marketingA.name})`,
    });

    // CUSTOMER-07: Customer Classification (NEW vs REPEAT based on booking history)
    // CustA currently has 0 bookings -> classification must be 'NEW'
    const custADetailBeforeBooking = await makeRequest(testPort, {
      method: 'GET',
      path: `/api/customers/${custAId}`,
      headers: adminLeadsHeader,
    });

    // Now insert confirmed booking for CustA
    const leadARes = await client.query(`SELECT id FROM leads WHERE customer_id = '${custAId}' LIMIT 1`);
    const leadAId = leadARes.rows[0].id;
    await client.query(`
      INSERT INTO bookings (booking_number, lead_id, customer_id, service_id, booking_date, service_date, booked_value, status, created_by)
      VALUES ('BK-2026-TEST01', '${leadAId}', '${custAId}', '${cwService.id}', CURRENT_DATE, CURRENT_DATE, '15000000', 'CONFIRMED', '${masterAdmin.id}');
    `);

    const custADetailAfterBooking = await makeRequest(testPort, {
      method: 'GET',
      path: `/api/customers/${custAId}`,
      headers: adminLeadsHeader,
    });

    const classBefore = custADetailBeforeBooking.data.data?.classification;
    const classAfter = custADetailAfterBooking.data.data?.classification;

    recordResult({
      id: 'CUSTOMER-07',
      category: 'Customer Classification',
      name: 'Derived Customer Classification (NEW vs REPEAT)',
      requestAction: `GET /api/customers/${custAId} before and after confirmed booking`,
      expected: "Before booking: 'NEW', After booking: 'REPEAT'",
      actual: `Before booking: '${classBefore}', After booking: '${classAfter}'`,
      result: classBefore === 'NEW' && classAfter === 'REPEAT' ? 'PASSED' : 'FAILED',
      evidence: `Customer ${custAId} classified dynamically without static flags`,
    });

    // =========================================================================
    // 2. LEAD TESTS (LEAD-01 to LEAD-10)
    // =========================================================================

    // LEAD-01: Admin Leads creates digital marketing lead
    const l1Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: adminLeadsHeader,
      body: {
        customerId: cust1.id,
        serviceId: cwService.id,
        sourceId: webSource.id,
        needDescription: 'Wisata Bandung 3 hari',
        budget: 12000000,
      },
    });
    const lead1 = l1Res.data.data;
    recordResult({
      id: 'LEAD-01',
      category: 'Lead Attribution',
      name: 'Admin Leads Creates Digital Marketing Lead',
      requestAction: 'POST /api/leads with WEBSITE source as Admin Leads',
      expected: "Status 201, origin_type: 'DIGITAL_MARKETING', stage: 'LEAD'",
      actual: `Status ${l1Res.status}, origin_type: '${lead1?.originType}', stage: '${lead1?.stage}'`,
      result: l1Res.status === 201 && lead1?.originType === 'DIGITAL_MARKETING' && lead1?.stage === 'LEAD' ? 'PASSED' : 'FAILED',
      evidence: `Lead ID: ${lead1?.id}, Derived Origin: ${lead1?.originType}`,
    });

    // LEAD-02: Marketing creates self-sourced lead
    const l2Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: mktAHeader,
      body: {
        customerId: custAId,
        serviceId: cwService.id,
        sourceId: selfSource.id,
        needDescription: 'Carter Bus Bali gathering',
        budget: 45000000,
      },
    });
    const lead2 = l2Res.data.data;
    recordResult({
      id: 'LEAD-02',
      category: 'Lead Attribution',
      name: 'Marketing Creates Self-Sourced Lead',
      requestAction: 'POST /api/leads with SELF_SOURCED source as Marketing A',
      expected: `Status 201, origin_type: 'MARKETING_SELF_SOURCED', assigned_to: ${marketingA.id}`,
      actual: `Status ${l2Res.status}, origin_type: '${lead2?.originType}', assigned_to: ${lead2?.assignedTo}`,
      result: l2Res.status === 201 && lead2?.originType === 'MARKETING_SELF_SOURCED' && lead2?.assignedTo === marketingA.id ? 'PASSED' : 'FAILED',
      evidence: `Self-sourced Lead ID: ${lead2?.id} bound to Marketer ${marketingA.id}`,
    });

    // LEAD-03: Marketing attempting to create lead with digital source (WEBSITE) is forbidden
    const l3Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: mktAHeader,
      body: {
        customerId: custAId,
        serviceId: cwService.id,
        sourceId: webSource.id,
      },
    });
    recordResult({
      id: 'LEAD-03',
      category: 'Lead RBAC',
      name: 'Marketing Inbound Digital Source Restriction',
      requestAction: 'POST /api/leads with WEBSITE source as Marketing A',
      expected: 'Status 403 Forbidden (FORBIDDEN_SOURCE_SELECTION)',
      actual: `Status ${l3Res.status}, code: ${l3Res.data.code}`,
      result: l3Res.status === 403 && l3Res.data.code === 'FORBIDDEN_SOURCE_SELECTION' ? 'PASSED' : 'FAILED',
      evidence: `Blocked Marketing from claiming inbound website lead source`,
    });

    // LEAD-04: Client attempts to spoof origin_type (Admin Leads creates WEBSITE lead, but body specifies MARKETING_SELF_SOURCED)
    const l4Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: adminLeadsHeader,
      body: {
        customerId: cust1.id,
        serviceId: cwService.id,
        sourceId: webSource.id,
        originType: 'MARKETING_SELF_SOURCED', // Client spoofing attempt
      },
    });
    const lead4 = l4Res.data.data;
    recordResult({
      id: 'LEAD-04',
      category: 'Lead Attribution Integrity',
      name: 'Server Overrides Client Spoofed origin_type',
      requestAction: 'POST /api/leads with source: WEBSITE, client spoofed originType: MARKETING_SELF_SOURCED',
      expected: "Backend enforces origin_type = 'DIGITAL_MARKETING' (ignores spoofed input)",
      actual: `Stored originType: '${lead4?.originType}'`,
      result: l4Res.status === 201 && lead4?.originType === 'DIGITAL_MARKETING' ? 'PASSED' : 'FAILED',
      evidence: `Server-side master rule enforced: Lead ${lead4?.id} saved as DIGITAL_MARKETING`,
    });

    // LEAD-05: Non-sales CS service (AKAP) forbidden from sales lead creation
    const l5Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: adminLeadsHeader,
      body: {
        customerId: cust1.id,
        serviceId: akapService.id,
        sourceId: webSource.id,
      },
    });
    recordResult({
      id: 'LEAD-05',
      category: 'Service Boundary',
      name: 'Non-Sales CS Service Lead Creation Restriction',
      requestAction: 'POST /api/leads with service: AKAP',
      expected: 'Status 403 Forbidden (FORBIDDEN_SERVICE_SELECTION)',
      actual: `Status ${l5Res.status}, code: ${l5Res.data.code}`,
      result: l5Res.status === 403 && l5Res.data.code === 'FORBIDDEN_SERVICE_SELECTION' ? 'PASSED' : 'FAILED',
      evidence: 'CS service AKAP rejected from sales lead pipeline',
    });

    // LEAD-06: Service LAIN_LAIN permission restriction
    const l6Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: mktAHeader,
      body: {
        customerId: custAId,
        serviceId: lainService.id,
        sourceId: selfSource.id,
      },
    });
    recordResult({
      id: 'LEAD-06',
      category: 'Service Boundary',
      name: 'Service LAIN_LAIN Restricted from Regular Marketing',
      requestAction: 'POST /api/leads with service: LAIN_LAIN as Marketing A',
      expected: 'Status 403 Forbidden (FORBIDDEN_SERVICE_LAIN_LAIN)',
      actual: `Status ${l6Res.status}, code: ${l6Res.data.code}`,
      result: l6Res.status === 403 && l6Res.data.code === 'FORBIDDEN_SERVICE_LAIN_LAIN' ? 'PASSED' : 'FAILED',
      evidence: 'LAIN_LAIN strictly gated by service:select_lain_lain',
    });

    // LEAD-07: Marketing lead list scope enforcement
    const l7MktA = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/leads',
      headers: mktAHeader,
    });
    const allAssignedToA = l7MktA.data.data?.every((l: any) => l.assignedTo === marketingA.id);
    recordResult({
      id: 'LEAD-07',
      category: 'Lead RBAC Scope',
      name: 'Marketing Lead List Scoped Strictly to Current Marketer',
      requestAction: 'GET /api/leads as Marketing A',
      expected: '100% of returned leads belong to Marketing A',
      actual: `Total returned: ${l7MktA.data.count}, All assigned to Marketing A: ${allAssignedToA}`,
      result: l7MktA.status === 200 && allAssignedToA ? 'PASSED' : 'FAILED',
      evidence: `Zero leakage of unassigned or other marketers' leads`,
    });

    // LEAD-08: Lead detail access control (Marketing A accessing Marketing B's lead)
    const l8Res = await makeRequest(testPort, {
      method: 'GET',
      path: `/api/leads/${leadARes.rows[0].id}`, // Assigned to A, try access as B
      headers: mktBHeader,
    });
    recordResult({
      id: 'LEAD-08',
      category: 'Lead RBAC Scope',
      name: 'Resource-Level Access Control on Lead Detail',
      requestAction: `GET /api/leads/${leadARes.rows[0].id} as Marketing B`,
      expected: 'Status 403 Forbidden (FORBIDDEN_LEAD_RESOURCE)',
      actual: `Status ${l8Res.status}, code: ${l8Res.data.code}`,
      result: l8Res.status === 403 && l8Res.data.code === 'FORBIDDEN_LEAD_RESOURCE' ? 'PASSED' : 'FAILED',
      evidence: 'Forbidden access across different marketers',
    });

    // LEAD-09: Lead SLA status computation
    const l9Res = await makeRequest(testPort, {
      method: 'GET',
      path: `/api/leads/${lead1.id}`,
      headers: adminLeadsHeader,
    });
    const slaInfo = l9Res.data.data;
    recordResult({
      id: 'LEAD-09',
      category: 'Lead SLA',
      name: 'Lead Response SLA Computation',
      requestAction: `GET /api/leads/${lead1.id}`,
      expected: "ageMinutes >= 0, slaStatus in ['ON_TIME', 'DUE_SOON', 'OVERDUE']",
      actual: `ageMinutes: ${slaInfo?.ageMinutes}, ageHours: ${slaInfo?.ageHours}, slaStatus: ${slaInfo?.slaStatus}`,
      result: typeof slaInfo?.ageMinutes === 'number' && ['ON_TIME', 'DUE_SOON', 'OVERDUE'].includes(slaInfo?.slaStatus) ? 'PASSED' : 'FAILED',
      evidence: `SLA status dynamically calculated: ${slaInfo?.slaStatus}`,
    });

    // LEAD-10: Derived closing status (isClosedWon and closingStatus = CLOSED_WON)
    const l10Detail = await makeRequest(testPort, {
      method: 'GET',
      path: `/api/leads/${leadAId}`, // Has confirmed booking BK-2026-TEST01
      headers: adminLeadsHeader,
    });
    recordResult({
      id: 'LEAD-10',
      category: 'Lead Closing Status',
      name: 'Automatic Derived CLOSED_WON Closing Status from Booking',
      requestAction: `GET /api/leads/${leadAId} with confirmed booking`,
      expected: "isClosedWon: true, closingStatus: 'CLOSED_WON'",
      actual: `isClosedWon: ${l10Detail.data.data?.isClosedWon}, closingStatus: '${l10Detail.data.data?.closingStatus}'`,
      result: l10Detail.data.data?.isClosedWon === true && l10Detail.data.data?.closingStatus === 'CLOSED_WON' ? 'PASSED' : 'FAILED',
      evidence: `Lead ${leadAId} successfully derived CLOSED_WON from booking transactions`,
    });

    // =========================================================================
    // 3. LEAD ASSIGNMENT TESTS (ASSIGN-01 to ASSIGN-06)
    // =========================================================================

    // ASSIGN-01: Admin Leads assigns unassigned lead to active Marketing A
    const assign1Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead1.id}/assign`,
      headers: adminLeadsHeader,
      body: {
        assigneeId: marketingA.id,
        reason: 'Assignment to Marketing A for carter wisata inquiry',
      },
    });
    const updatedLead1 = assign1Res.data.data;
    recordResult({
      id: 'ASSIGN-01',
      category: 'Lead Assignment',
      name: 'Admin Leads Assigns Inbound Lead to Active Marketing User',
      requestAction: `POST /api/leads/${lead1.id}/assign with assignee: ${marketingA.id}`,
      expected: `Status 200, assigned_to: ${marketingA.id}, assigned_at populated`,
      actual: `Status ${assign1Res.status}, assigned_to: ${updatedLead1?.assignedTo}, assigned_at: ${updatedLead1?.assignedAt}`,
      result: assign1Res.status === 200 && updatedLead1?.assignedTo === marketingA.id && Boolean(updatedLead1?.assignedAt) ? 'PASSED' : 'FAILED',
      evidence: `Lead assigned to ${marketingA.name}`,
    });

    // ASSIGN-02: Marketing attempting to assign or reassign lead receives 403
    const assign2Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead1.id}/assign`,
      headers: mktAHeader,
      body: {
        assigneeId: marketingB.id,
      },
    });
    recordResult({
      id: 'ASSIGN-02',
      category: 'Lead Assignment RBAC',
      name: 'Marketing Prevented from Assigning Leads',
      requestAction: `POST /api/leads/${lead1.id}/assign as Marketing A`,
      expected: 'Status 403 Forbidden (missing lead:assign)',
      actual: `Status ${assign2Res.status}, code: ${assign2Res.data.code}`,
      result: assign2Res.status === 403 && assign2Res.data.code === 'FORBIDDEN_PERMISSION' ? 'PASSED' : 'FAILED',
      evidence: 'Assignment strictly restricted to Admin Leads / Supervisor / Master Admin',
    });

    // ASSIGN-03: Assignment to inactive user is rejected with 400
    const assign3Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead1.id}/assign`,
      headers: adminLeadsHeader,
      body: {
        assigneeId: inactiveMarketer.id,
      },
    });
    recordResult({
      id: 'ASSIGN-03',
      category: 'Lead Assignment Safety',
      name: 'Lead Assignment to Inactive User Rejection',
      requestAction: `POST /api/leads/${lead1.id}/assign with inactive user: ${inactiveMarketer.id}`,
      expected: 'Status 400 ASSIGNEE_INACTIVE',
      actual: `Status ${assign3Res.status}, code: ${assign3Res.data.code}`,
      result: assign3Res.status === 400 && assign3Res.data.code === 'ASSIGNEE_INACTIVE' ? 'PASSED' : 'FAILED',
      evidence: 'Prevented dead-drop lead assignment to deactivated employee',
    });

    // ASSIGN-04: Assignment to non-marketing role is rejected with 400
    const assign4Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead1.id}/assign`,
      headers: adminLeadsHeader,
      body: {
        assigneeId: customerService.id,
      },
    });
    recordResult({
      id: 'ASSIGN-04',
      category: 'Lead Assignment Safety',
      name: 'Lead Assignment to Non-Marketing Role Rejection',
      requestAction: `POST /api/leads/${lead1.id}/assign with Customer Service user`,
      expected: 'Status 400 INVALID_ASSIGNEE_ROLE',
      actual: `Status ${assign4Res.status}, code: ${assign4Res.data.code}`,
      result: assign4Res.status === 400 && assign4Res.data.code === 'INVALID_ASSIGNEE_ROLE' ? 'PASSED' : 'FAILED',
      evidence: 'Leads can only be assigned to MARKETING role personnel',
    });

    // ASSIGN-05: Reassignment audit history recorded in lead_reassignments
    const assign5Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead1.id}/assign`,
      headers: adminLeadsHeader,
      body: {
        assigneeId: marketingB.id,
        reason: 'Workload balancing transfer to Marketing B',
      },
    });
    const reassignLog = (await client.query(`
      SELECT * FROM lead_reassignments WHERE lead_id = '${lead1.id}' ORDER BY created_at DESC LIMIT 1
    `)).rows[0];

    recordResult({
      id: 'ASSIGN-05',
      category: 'Lead Assignment History',
      name: 'Lead Reassignment History Logging',
      requestAction: `POST /api/leads/${lead1.id}/assign from Marketing A to Marketing B`,
      expected: `History record: previous_assignee = ${marketingA.id}, new_assignee = ${marketingB.id}`,
      actual: `Status ${assign5Res.status}, prev: ${reassignLog?.previous_assignee_id}, new: ${reassignLog?.new_assignee_id}, reason: ${reassignLog?.reason}`,
      result: assign5Res.status === 200 && reassignLog?.previous_assignee_id === marketingA.id && reassignLog?.new_assignee_id === marketingB.id ? 'PASSED' : 'FAILED',
      evidence: `Reassignment history captured with reason: ${reassignLog?.reason}`,
    });

    // ASSIGN-06: Self-sourced lead reassignment restriction
    const assign6Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead2.id}/assign`, // MARKETING_SELF_SOURCED lead
      headers: adminLeadsHeader,
      body: {
        assigneeId: marketingB.id,
      },
    });
    recordResult({
      id: 'ASSIGN-06',
      category: 'Lead Assignment Safety',
      name: 'Self-Sourced Lead Reassignment Protection',
      requestAction: `POST /api/leads/${lead2.id}/assign for MARKETING_SELF_SOURCED lead`,
      expected: 'Status 400 CANNOT_REASSIGN_SELF_SOURCED_LEAD',
      actual: `Status ${assign6Res.status}, code: ${assign6Res.data.code}`,
      result: assign6Res.status === 400 && assign6Res.data.code === 'CANNOT_REASSIGN_SELF_SOURCED_LEAD' ? 'PASSED' : 'FAILED',
      evidence: 'Protected self-sourced relationship from being hijacked or reassigned',
    });

    // =========================================================================
    // 4. PIPELINE STAGE TESTS (STAGE-01 to STAGE-05)
    // =========================================================================

    // STAGE-01: Marketing progresses assigned lead through stages: LEAD -> PELUANG -> PENAWARAN -> NEGOSIASI
    const stage1A = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead2.id}/stage`,
      headers: mktAHeader,
      body: { stage: 'PELUANG' },
    });
    const stage1B = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead2.id}/stage`,
      headers: mktAHeader,
      body: { stage: 'PENAWARAN' },
    });
    const stage1C = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead2.id}/stage`,
      headers: mktAHeader,
      body: { stage: 'NEGOSIASI' },
    });

    recordResult({
      id: 'STAGE-01',
      category: 'Pipeline Management',
      name: 'Pipeline Stage Progression (LEAD -> PELUANG -> PENAWARAN -> NEGOSIASI)',
      requestAction: `PATCH /api/leads/${lead2.id}/stage sequentially`,
      expected: 'Status 200 on all transitions, final stage NEGOSIASI',
      actual: `Status A: ${stage1A.status}, B: ${stage1B.status}, C: ${stage1C.status}, Final stage: ${stage1C.data.data?.stage}`,
      result: stage1A.status === 200 && stage1B.status === 200 && stage1C.status === 200 && stage1C.data.data?.stage === 'NEGOSIASI' ? 'PASSED' : 'FAILED',
      evidence: `Lead ${lead2.id} progressed cleanly to NEGOSIASI`,
    });

    // STAGE-02: Marketing attempting to update other marketer's lead stage
    const stage2Res = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead2.id}/stage`,
      headers: mktBHeader, // Marketing B trying to change Marketing A's lead
      body: { stage: 'PELUANG' },
    });
    recordResult({
      id: 'STAGE-02',
      category: 'Pipeline RBAC',
      name: 'Stage Progression Boundary on Other Marketers Leads',
      requestAction: `PATCH /api/leads/${lead2.id}/stage as Marketing B`,
      expected: 'Status 403 Forbidden (FORBIDDEN_LEAD_RESOURCE)',
      actual: `Status ${stage2Res.status}, code: ${stage2Res.data.code}`,
      result: stage2Res.status === 403 && stage2Res.data.code === 'FORBIDDEN_LEAD_RESOURCE' ? 'PASSED' : 'FAILED',
      evidence: 'Forbidden stage manipulation across marketer boundaries',
    });

    // STAGE-03: Attempting to manually set stage to CLOSED_WON is rejected
    const stage3Res = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead2.id}/stage`,
      headers: mktAHeader,
      body: { stage: 'CLOSED_WON' },
    });
    recordResult({
      id: 'STAGE-03',
      category: 'Pipeline Integrity',
      name: 'Manual CLOSED_WON Setting Restriction',
      requestAction: 'PATCH /api/leads/:id/stage with stage: CLOSED_WON',
      expected: 'Status 400 CANNOT_MANUALLY_SET_CLOSED_WON',
      actual: `Status ${stage3Res.status}, code: ${stage3Res.data.code}`,
      result: stage3Res.status === 400 && stage3Res.data.code === 'CANNOT_MANUALLY_SET_CLOSED_WON' ? 'PASSED' : 'FAILED',
      evidence: 'CLOSED_WON can strictly only be derived from a confirmed booking',
    });

    // STAGE-04: Invalid stage value rejection
    const stage4Res = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead2.id}/stage`,
      headers: mktAHeader,
      body: { stage: 'INVALID_STAGE_NAME' },
    });
    recordResult({
      id: 'STAGE-04',
      category: 'Pipeline Validation',
      name: 'Invalid Pipeline Stage Rejection',
      requestAction: 'PATCH /api/leads/:id/stage with invalid stage name',
      expected: 'Status 400 INVALID_STAGE',
      actual: `Status ${stage4Res.status}, code: ${stage4Res.data.code}`,
      result: stage4Res.status === 400 && stage4Res.data.code === 'INVALID_STAGE' ? 'PASSED' : 'FAILED',
      evidence: 'Input validation rejects arbitrary string stages',
    });

    // STAGE-05: Stage change audit event
    const stageAudit = (await client.query(`
      SELECT * FROM audit_logs WHERE action = 'PIPELINE_STAGE_CHANGE' AND entity_id = '${lead2.id}' ORDER BY timestamp DESC LIMIT 1
    `)).rows[0];
    recordResult({
      id: 'STAGE-05',
      category: 'Pipeline Audit',
      name: 'Pipeline Stage Change Audit Log Generation',
      requestAction: 'Check audit_logs for PIPELINE_STAGE_CHANGE',
      expected: 'Audit log exists with previous stage and new stage',
      actual: `Action: ${stageAudit?.action}, Old: ${JSON.stringify(stageAudit?.old_value)}, New: ${JSON.stringify(stageAudit?.new_value)}`,
      result: Boolean(stageAudit) && stageAudit?.action === 'PIPELINE_STAGE_CHANGE' ? 'PASSED' : 'FAILED',
      evidence: `Audit log ID: ${stageAudit?.id}, by User: ${stageAudit?.user_id}`,
    });

    // =========================================================================
    // 5. FOLLOW-UP TESTS (FOLLOWUP-01 to FOLLOWUP-05)
    // =========================================================================

    // FOLLOWUP-01: Marketing records follow-up activity
    const fu1Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead2.id}/follow-ups`,
      headers: mktAHeader,
      body: {
        activityType: 'WHATSAPP',
        note: 'Sent bus catalog and negotiated 35-seat vs 45-seat bus options',
        nextAction: 'Follow up on date confirmation and deposit terms',
        dueDate: '2026-09-20',
      },
    });
    const fu1 = fu1Res.data.data;
    recordResult({
      id: 'FOLLOWUP-01',
      category: 'Follow-up Management',
      name: 'Marketing Records Follow-up Activity',
      requestAction: `POST /api/leads/${lead2.id}/follow-ups as Marketing A`,
      expected: `Status 201, activity_type: 'WHATSAPP', note recorded`,
      actual: `Status ${fu1Res.status}, activity_type: ${fu1?.activityType}, note: ${fu1?.note}`,
      result: fu1Res.status === 201 && fu1?.activityType === 'WHATSAPP' && Boolean(fu1?.id) ? 'PASSED' : 'FAILED',
      evidence: `Follow-up ID: ${fu1?.id}, User: ${fu1?.userId}`,
    });

    // FOLLOWUP-02: Marketing cannot create follow-up on other marketer's lead
    const fu2Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead2.id}/follow-ups`,
      headers: mktBHeader,
      body: {
        activityType: 'PHONE_CALL',
        note: 'Sneaky follow-up attempt',
      },
    });
    recordResult({
      id: 'FOLLOWUP-02',
      category: 'Follow-up RBAC',
      name: 'Follow-up Creation Boundary Enforcement',
      requestAction: `POST /api/leads/${lead2.id}/follow-ups as Marketing B`,
      expected: 'Status 403 Forbidden (FORBIDDEN_FOLLOW_UP_ACCESS)',
      actual: `Status ${fu2Res.status}, code: ${fu2Res.data.code}`,
      result: fu2Res.status === 403 && fu2Res.data.code === 'FORBIDDEN_FOLLOW_UP_ACCESS' ? 'PASSED' : 'FAILED',
      evidence: 'Forbidden follow-up logging on unassigned leads',
    });

    // FOLLOWUP-03: First follow-up sets first_response_at on lead
    const leadAfterFu = (await client.query(`SELECT first_response_at FROM leads WHERE id = '${lead2.id}'`)).rows[0];
    recordResult({
      id: 'FOLLOWUP-03',
      category: 'Follow-up SLA',
      name: 'First Response Timestamp Automatically Recorded',
      requestAction: `Check first_response_at on lead ${lead2.id} after follow-up`,
      expected: 'first_response_at is NOT NULL',
      actual: `first_response_at: ${leadAfterFu?.first_response_at}`,
      result: Boolean(leadAfterFu?.first_response_at) ? 'PASSED' : 'FAILED',
      evidence: `First touch timestamp stamped: ${leadAfterFu?.first_response_at}`,
    });

    // FOLLOWUP-04: Follow-up timeline returned in chronological order
    // Add 2nd follow-up
    await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead2.id}/follow-ups`,
      headers: mktAHeader,
      body: {
        activityType: 'PHONE_CALL',
        note: 'Customer confirmed Bandung route, waiting for internal PO',
      },
    });

    const fuListRes = await makeRequest(testPort, {
      method: 'GET',
      path: `/api/leads/${lead2.id}/follow-ups`,
      headers: mktAHeader,
    });
    const items = fuListRes.data.data;
    const isChronological = items?.length >= 2 && new Date(items[0].createdAt).getTime() <= new Date(items[1].createdAt).getTime();

    recordResult({
      id: 'FOLLOWUP-04',
      category: 'Follow-up Timeline',
      name: 'Chronological Follow-up Timeline Delivery',
      requestAction: `GET /api/leads/${lead2.id}/follow-ups`,
      expected: 'Status 200, items sorted chronologically (ASC)',
      actual: `Status ${fuListRes.status}, count: ${items?.length}, isChronological: ${isChronological}`,
      result: fuListRes.status === 200 && isChronological ? 'PASSED' : 'FAILED',
      evidence: `Retrieved ${items?.length} follow-ups in proper timeline order`,
    });

    // FOLLOWUP-05: Empty note rejected
    const fu5Res = await makeRequest(testPort, {
      method: 'POST',
      path: `/api/leads/${lead2.id}/follow-ups`,
      headers: mktAHeader,
      body: {
        activityType: 'EMAIL',
        note: '   ',
      },
    });
    recordResult({
      id: 'FOLLOWUP-05',
      category: 'Follow-up Validation',
      name: 'Empty Follow-up Note Rejection',
      requestAction: 'POST /api/leads/:id/follow-ups with empty note',
      expected: 'Status 400 NOTE_REQUIRED',
      actual: `Status ${fu5Res.status}, code: ${fu5Res.data.code}`,
      result: fu5Res.status === 400 && fu5Res.data.code === 'NOTE_REQUIRED' ? 'PASSED' : 'FAILED',
      evidence: 'Whitespace-only notes safely rejected',
    });

    // =========================================================================
    // 6. SECURITY & AUDIT TESTS (SECURITY-01 to SECURITY-06)
    // =========================================================================

    // SECURITY-01: Unauthenticated request to /api/customers
    const s1Res = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/customers',
    });
    recordResult({
      id: 'SECURITY-01',
      category: 'Authentication Security',
      name: 'Unauthenticated Request Rejection',
      requestAction: 'GET /api/customers without auth headers',
      expected: 'Status 401 Unauthorized',
      actual: `Status ${s1Res.status}`,
      result: s1Res.status === 401 ? 'PASSED' : 'FAILED',
      evidence: 'Protected API endpoints reject anonymous calls',
    });

    // SECURITY-02: Inactive user request rejection
    const s2Res = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/customers',
      headers: inactHeader,
    });
    recordResult({
      id: 'SECURITY-02',
      category: 'Authentication Security',
      name: 'Deactivated User Request Rejection',
      requestAction: 'GET /api/customers as Inactive Marketer',
      expected: 'Status 403 Forbidden (USER_INACTIVE)',
      actual: `Status ${s2Res.status}, code: ${s2Res.data.code}`,
      result: s2Res.status === 403 && s2Res.data.code === 'USER_INACTIVE' ? 'PASSED' : 'FAILED',
      evidence: 'Deactivated user blocked by requireAuth middleware',
    });

    // SECURITY-03: Customer Service attempting to create sales lead
    const s3Res = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: csHeader,
      body: {
        customerId: cust1.id,
        serviceId: cwService.id,
        sourceId: webSource.id,
      },
    });
    recordResult({
      id: 'SECURITY-03',
      category: 'Role Segregation',
      name: 'Customer Service Forbidden from Creating Sales Leads',
      requestAction: 'POST /api/leads as Customer Service officer',
      expected: 'Status 403 Forbidden (FORBIDDEN_LEAD_CREATE)',
      actual: `Status ${s3Res.status}, code: ${s3Res.data.code}`,
      result: s3Res.status === 403 && s3Res.data.code === 'FORBIDDEN_LEAD_CREATE' ? 'PASSED' : 'FAILED',
      evidence: 'Strict role segregation between CS and Sales',
    });

    // SECURITY-04: Master Admin overrides lead origin type with audit log
    const s4Res = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead1.id}/origin`,
      headers: adminHeader,
      body: {
        newOriginType: 'OTHER',
        reason: 'Contract reattribution approved by Management',
      },
    });
    const s4Audit = (await client.query(`
      SELECT * FROM audit_logs WHERE action = 'OVERRIDE_LEAD_ATTRIBUTION' AND entity_id = '${lead1.id}' ORDER BY timestamp DESC LIMIT 1
    `)).rows[0];
    recordResult({
      id: 'SECURITY-04',
      category: 'Attribution Governance',
      name: 'Master Admin Override of Lead Origin Type with Audit Log',
      requestAction: `PATCH /api/leads/${lead1.id}/origin as Master Admin`,
      expected: 'Status 200, originType updated to OTHER, audit log generated',
      actual: `Status ${s4Res.status}, originType: ${s4Res.data.data?.originType}, audit action: ${s4Audit?.action}`,
      result: s4Res.status === 200 && s4Res.data.data?.originType === 'OTHER' && Boolean(s4Audit) ? 'PASSED' : 'FAILED',
      evidence: `Attribution audit recorded with reason: ${JSON.stringify(s4Audit?.new_value)}`,
    });

    // SECURITY-05: Marketing attempting to override lead origin type
    const s5Res = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead1.id}/origin`,
      headers: mktAHeader,
      body: {
        newOriginType: 'MARKETING_SELF_SOURCED',
      },
    });
    recordResult({
      id: 'SECURITY-05',
      category: 'Attribution Governance',
      name: 'Marketing Blocked from Overriding Attribution',
      requestAction: `PATCH /api/leads/${lead1.id}/origin as Marketing A`,
      expected: 'Status 403 Forbidden (missing lead:modify_origin_type)',
      actual: `Status ${s5Res.status}, code: ${s5Res.data.code}`,
      result: s5Res.status === 403 && s5Res.data.code === 'FORBIDDEN_PERMISSION' ? 'PASSED' : 'FAILED',
      evidence: 'Attribution overrides strictly restricted to Master Admin',
    });

    // SECURITY-06: Customer phone update: updating WhatsApp to an existing customer's number triggers 409 duplicate conflict
    const s6Res = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/customers/${custAId}`,
      headers: adminLeadsHeader,
      body: {
        whatsapp: normWa1, // Already belongs to cust1
      },
    });
    recordResult({
      id: 'SECURITY-06',
      category: 'Data Integrity',
      name: 'Duplicate WhatsApp Conflict on Customer Update',
      requestAction: `PATCH /api/customers/${custAId} with existing WhatsApp ${normWa1}`,
      expected: 'Status 409 DUPLICATE_WHATSAPP',
      actual: `Status ${s6Res.status}, code: ${s6Res.data.code}`,
      result: s6Res.status === 409 && s6Res.data.code === 'DUPLICATE_WHATSAPP' ? 'PASSED' : 'FAILED',
      evidence: `Collision detected and prevented from corrupting master customer records`,
    });

    // -------------------------------------------------------------
    // FINAL SUMMARY
    // -------------------------------------------------------------
    console.log('===============================================================');
    console.log('PHASE 3 VALIDATION TEST SUITE SUMMARY');
    console.log('===============================================================');
    const totalTests = testResults.length;
    const passedTests = testResults.filter((t) => t.result === 'PASSED').length;
    const failedTests = testResults.filter((t) => t.result === 'FAILED').length;

    console.log(`Total Test Cases: ${totalTests}`);
    console.log(`Passed:           ${passedTests}`);
    console.log(`Failed:           ${failedTests}`);
    console.log(`Status:           ${failedTests === 0 ? 'ALL PASS ✅' : 'FAILURES DETECTED ❌'}\n`);

    if (failedTests > 0) {
      console.log('Failed Tests:');
      testResults.filter((t) => t.result === 'FAILED').forEach((f) => {
        console.log(`- [${f.id}] ${f.name} (Expected: ${f.expected}, Got: ${f.actual})`);
      });
      process.exitCode = 1;
    } else {
      console.log('🎉 All Phase 3 test cases PASSED with 100% compliance against locked business rules!');
    }

  } catch (err) {
    console.error('Test execution error:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    server.close();
    await pool.end();
  }
}

runPhase3Validation();
