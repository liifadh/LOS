// test/phase2_master_data_validation.ts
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

async function runPhase2Validation() {
  console.log('===============================================================');
  console.log('HIBA LOS PHASE 2 — MASTER DATA FOUNDATION VERIFICATION SUITE');
  console.log('Testing against Cloud SQL PostgreSQL and Express Master API');
  console.log('===============================================================\n');

  const client = await pool.connect();
  const testPort = 3998;
  const app = express();
  app.use(express.json());
  app.use(apiRouter);
  app.use(masterRouter);

  const server = app.listen(testPort, '127.0.0.1');

  try {
    // -------------------------------------------------------------
    // SETUP: Run Idempotent Seeds & Fetch Test Users
    // -------------------------------------------------------------
    console.log('[SETUP] Running idempotent seed functions...');
    await runAllSeeds(pool);

    console.log('[SETUP] Fetching or creating test users for each role...');

    // Master Admin
    const adminRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.master.admin@hibagroup.com', 'Test Master Admin', 'MASTER_ADMIN', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'MASTER_ADMIN'
      RETURNING id, role_id, email;
    `);
    const masterAdmin = adminRes.rows[0];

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

    // Customer Service
    const csUserRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.cs@hibagroup.com', 'Test CS Officer', 'CUSTOMER_SERVICE', true)
      ON CONFLICT (email) DO UPDATE SET is_active = true, role_id = 'CUSTOMER_SERVICE'
      RETURNING id, role_id, email;
    `);
    const customerService = csUserRes.rows[0];

    // Inactive User
    const inactiveUserRes = await client.query(`
      INSERT INTO users (email, name, role_id, is_active)
      VALUES ('test.inactive.user@hibagroup.com', 'Test Inactive Employee', 'MARKETING', false)
      ON CONFLICT (email) DO UPDATE SET is_active = false, role_id = 'MARKETING'
      RETURNING id, role_id, email;
    `);
    const inactiveUser = inactiveUserRes.rows[0];

    // Fetch master lookup IDs
    const cwSrv = (await client.query("SELECT id, code, category FROM services WHERE code = 'CW'")).rows[0];
    const lainLainSrv = (await client.query("SELECT id, code, category FROM services WHERE code = 'LAIN_LAIN'")).rows[0];
    const akapSrv = (await client.query("SELECT id, code, category FROM services WHERE code = 'AKAP'")).rows[0];
    const websiteSrc = (await client.query("SELECT id, code, default_origin_type FROM lead_sources WHERE code = 'WEBSITE'")).rows[0];
    const referralSrc = (await client.query("SELECT id, code, default_origin_type FROM lead_sources WHERE code = 'REFERRAL'")).rows[0];
    const selfSrc = (await client.query("SELECT id, code, default_origin_type FROM lead_sources WHERE code = 'SELF_SOURCED'")).rows[0];

    // Customer for lead creation tests
    const custRes = await client.query(`
      INSERT INTO customers (contact_name, company_name, phone, whatsapp, email)
      VALUES ('Master Test Contact', 'Master Test Customer Corp', '08129990001', '628129990001', 'master.cust@example.com')
      ON CONFLICT DO NOTHING
      RETURNING id;
    `);
    const customerId = custRes.rows[0]?.id || (await client.query("SELECT id FROM customers WHERE email = 'master.cust@example.com'")).rows[0].id;

    console.log('[SETUP] Complete. Starting 23 verification test cases...\n');

    // =========================================================================
    // SECTION 1: MASTER SERVICES VERIFICATION (Tests 1 - 7)
    // =========================================================================

    // Test 1: Active Services Seed Count & Categories
    const srvCountRes = await client.query(`
      SELECT category, count(*) as cnt 
      FROM services 
      WHERE is_active = true 
      GROUP BY category 
      ORDER BY category;
    `);
    const categoryCounts: Record<string, number> = {};
    srvCountRes.rows.forEach(r => categoryCounts[r.category] = parseInt(r.cnt));

    const totalActiveServices = Object.values(categoryCounts).reduce((a, b) => a + b, 0);
    const pass1 = totalActiveServices >= 10 && categoryCounts['SALES'] === 5 && categoryCounts['NON_SALES_CS'] === 4 && categoryCounts['SPECIAL'] === 1;
    recordResult({
      id: 'SEC-MD-01',
      name: 'Verify Master Services Seed & Category Structure in Cloud SQL',
      requestAction: 'SQL SELECT category, count(*) FROM services WHERE is_active = true GROUP BY category',
      expected: '10 services total (5 SALES: CW, AJK, HRC, HILOG, HAM; 4 NON_SALES_CS: AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN; 1 SPECIAL: LAIN_LAIN)',
      actual: `${totalActiveServices} services (SALES: ${categoryCounts['SALES']}, NON_SALES_CS: ${categoryCounts['NON_SALES_CS']}, SPECIAL: ${categoryCounts['SPECIAL']})`,
      result: pass1 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(categoryCounts),
    });

    // Test 2: Unique Constraint on services.code
    let pass2 = false;
    let err2 = '';
    try {
      await client.query(`
        INSERT INTO services (code, name, category, is_active)
        VALUES ('CW', 'Duplicate Carter Wisata', 'SALES', true);
      `);
    } catch (e: any) {
      pass2 = e.message.includes('duplicate key') || e.message.includes('unique constraint') || e.code === '23505';
      err2 = e.message;
    }
    recordResult({
      id: 'SEC-MD-02',
      name: 'Verify Database Unique Constraint on services.code',
      requestAction: "INSERT INTO services (code, name, category) VALUES ('CW', ...)",
      expected: 'PostgreSQL rejects with unique constraint violation (code 23505)',
      actual: pass2 ? 'Rejected duplicate code successfully' : 'Allowed duplicate or failed improperly',
      result: pass2 ? 'PASSED' : 'FAILED',
      evidence: err2,
    });

    // Test 3: Unauthenticated Access to GET /api/master/services
    const res3 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/services',
    });
    const pass3 = res3.status === 401;
    recordResult({
      id: 'SEC-MD-03',
      name: 'Reject Unauthenticated Access to Master Services Endpoint',
      requestAction: 'GET /api/master/services (No Auth Header)',
      expected: 'HTTP 401 Unauthorized',
      actual: `HTTP ${res3.status}`,
      result: pass3 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(res3.data),
    });

    // Test 4: Master Admin / Admin Leads Full Services Visibility
    const res4 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/services',
      headers: { 'x-user-id': masterAdmin.id },
    });
    const adminSrvCodes = (res4.data.data || []).map((s: any) => s.code);
    const pass4 = res4.status === 200 && adminSrvCodes.includes('LAIN_LAIN') && adminSrvCodes.includes('CW') && adminSrvCodes.includes('AKAP');
    recordResult({
      id: 'SEC-MD-04',
      name: 'Admin Leads & Master Admin View All Services (Including LAIN_LAIN)',
      requestAction: `GET /api/master/services [User: ${masterAdmin.email}]`,
      expected: 'HTTP 200 with all services including LAIN_LAIN, SALES, and NON_SALES_CS',
      actual: `HTTP ${res4.status}, count: ${res4.data.count}`,
      result: pass4 ? 'PASSED' : 'FAILED',
      evidence: `Codes returned: ${adminSrvCodes.join(', ')}`,
    });

    // Test 5: Marketing Restricted to SALES Services (Strictly Exclude LAIN_LAIN & NON_SALES_CS)
    const res5 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/services',
      headers: { 'x-user-id': marketingA.id },
    });
    const mktSrvCodes = (res5.data.data || []).map((s: any) => s.code);
    const pass5 = res5.status === 200 &&
      mktSrvCodes.length === 5 &&
      !mktSrvCodes.includes('LAIN_LAIN') &&
      !mktSrvCodes.includes('AKAP') &&
      mktSrvCodes.includes('CW') &&
      mktSrvCodes.includes('AJK');
    recordResult({
      id: 'SEC-MD-05',
      name: 'Marketing Scoped to SALES Services Only (Exclude LAIN_LAIN & CS)',
      requestAction: `GET /api/master/services [User: ${marketingA.email}]`,
      expected: 'HTTP 200 with only 5 SALES services (CW, AJK, HRC, HILOG, HAM); NO LAIN_LAIN; NO CS',
      actual: `HTTP ${res5.status}, count: ${res5.data.count}, codes: ${mktSrvCodes.join(', ')}`,
      result: pass5 ? 'PASSED' : 'FAILED',
      evidence: `Returned: [${mktSrvCodes.join(', ')}]`,
    });

    // Test 6: Customer Service Scoped to NON_SALES_CS Services (Strictly Exclude SALES & LAIN_LAIN)
    const res6 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/services',
      headers: { 'x-user-id': customerService.id },
    });
    const csSrvCodes = (res6.data.data || []).map((s: any) => s.code);
    const pass6 = res6.status === 200 &&
      csSrvCodes.length === 4 &&
      !csSrvCodes.includes('CW') &&
      !csSrvCodes.includes('LAIN_LAIN') &&
      csSrvCodes.includes('AKAP') &&
      csSrvCodes.includes('KOMPLAIN');
    recordResult({
      id: 'SEC-MD-06',
      name: 'Customer Service Scoped to NON_SALES_CS Services Only',
      requestAction: `GET /api/master/services [User: ${customerService.email}]`,
      expected: 'HTTP 200 with only 4 NON_SALES_CS services (AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN)',
      actual: `HTTP ${res6.status}, count: ${res6.data.count}, codes: ${csSrvCodes.join(', ')}`,
      result: pass6 ? 'PASSED' : 'FAILED',
      evidence: `Returned: [${csSrvCodes.join(', ')}]`,
    });

    // Test 7: Marketing Attempting to Select LAIN_LAIN in Lead Creation Blocked
    const res7 = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: { 'x-user-id': marketingA.id },
      body: {
        customerId,
        serviceId: lainLainSrv.id,
        sourceId: selfSrc.id,
        needDescription: 'Marketing trying to create lead under LAIN_LAIN',
      },
    });
    const pass7 = res7.status === 403 && res7.data.code === 'FORBIDDEN_SERVICE_LAIN_LAIN';
    recordResult({
      id: 'SEC-MD-07',
      name: 'Reject Marketing Attempt to Create Lead with Restricted LAIN_LAIN Service',
      requestAction: `POST /api/leads with service_id = LAIN_LAIN [User: ${marketingA.email}]`,
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_SERVICE_LAIN_LAIN',
      actual: `HTTP ${res7.status} (code: ${res7.data.code})`,
      result: pass7 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(res7.data),
    });

    // =========================================================================
    // SECTION 2: MASTER LEAD SOURCES & ATTRIBUTION INTEGRITY (Tests 8 - 14)
    // =========================================================================

    // Test 8: Lead Sources Count & Categorization in Database
    const srcDbRes = await client.query(`
      SELECT default_origin_type, count(*) as cnt 
      FROM lead_sources 
      WHERE is_active = true 
      GROUP BY default_origin_type 
      ORDER BY default_origin_type;
    `);
    const originCounts: Record<string, number> = {};
    srcDbRes.rows.forEach(r => originCounts[r.default_origin_type] = parseInt(r.cnt));

    const totalSources = Object.values(originCounts).reduce((a, b) => a + b, 0);
    const pass8 = totalSources === 11 &&
      originCounts['DIGITAL_MARKETING'] === 7 &&
      originCounts['OTHER'] === 3 &&
      originCounts['MARKETING_SELF_SOURCED'] === 1;
    recordResult({
      id: 'SEC-MD-08',
      name: 'Verify Master Lead Sources Seed & Default Origin Mapping in Cloud SQL',
      requestAction: 'SQL SELECT default_origin_type, count(*) FROM lead_sources GROUP BY default_origin_type',
      expected: '11 sources (7 DIGITAL_MARKETING, 3 OTHER: REFERRAL, PARTNER, OFFLINE; 1 MARKETING_SELF_SOURCED: SELF_SOURCED)',
      actual: `${totalSources} sources (DIGITAL: ${originCounts['DIGITAL_MARKETING']}, OTHER: ${originCounts['OTHER']}, SELF: ${originCounts['MARKETING_SELF_SOURCED']})`,
      result: pass8 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(originCounts),
    });

    // Test 9: Unique Constraint on lead_sources.code
    let pass9 = false;
    let err9 = '';
    try {
      await client.query(`
        INSERT INTO lead_sources (code, name, default_origin_type, is_active)
        VALUES ('WEBSITE', 'Duplicate Website Source', 'DIGITAL_MARKETING', true);
      `);
    } catch (e: any) {
      pass9 = e.message.includes('duplicate key') || e.message.includes('unique constraint') || e.code === '23505';
      err9 = e.message;
    }
    recordResult({
      id: 'SEC-MD-09',
      name: 'Verify Database Unique Constraint on lead_sources.code',
      requestAction: "INSERT INTO lead_sources (code, name) VALUES ('WEBSITE', ...)",
      expected: 'PostgreSQL rejects with unique constraint violation (code 23505)',
      actual: pass9 ? 'Rejected duplicate code successfully' : 'Allowed duplicate or failed improperly',
      result: pass9 ? 'PASSED' : 'FAILED',
      evidence: err9,
    });

    // Test 10: GET /api/master/lead-sources Role Access (Marketing vs CS)
    const res10a = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/lead-sources',
      headers: { 'x-user-id': marketingA.id },
    });
    const res10b = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/lead-sources',
      headers: { 'x-user-id': customerService.id },
    });
    const pass10 = res10a.status === 200 && res10b.status === 403;
    recordResult({
      id: 'SEC-MD-10',
      name: 'Verify Lead Sources RBAC (Marketing: 200 OK, CS: 403 Forbidden)',
      requestAction: 'GET /api/master/lead-sources for Marketing vs CS Officer',
      expected: 'Marketing receives HTTP 200 (11 sources); CS receives HTTP 403 Forbidden',
      actual: `Marketing: HTTP ${res10a.status}, CS: HTTP ${res10b.status}`,
      result: pass10 ? 'PASSED' : 'FAILED',
      evidence: `Marketing count: ${res10a.data.count}, CS error code: ${res10b.data.code}`,
    });

    // Test 11: Attribution Integrity - Digital Source Enforces DIGITAL_MARKETING
    const res11 = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: { 'x-user-id': adminLeads.id },
      body: {
        customerId,
        serviceId: cwSrv.id,
        sourceId: websiteSrc.id, // WEBSITE has default DIGITAL_MARKETING
        originType: 'OTHER', // Frontend attempts to spoof originType as OTHER
        needDescription: 'Testing digital attribution override',
      },
    });
    const pass11 = res11.status === 201 && res11.data.data.originType === 'DIGITAL_MARKETING';
    recordResult({
      id: 'SEC-MD-11',
      name: 'Attribution Integrity: Website Source Enforces DIGITAL_MARKETING (Backend Ignores Frontend Spoof)',
      requestAction: `POST /api/leads with source=WEBSITE and spoofed originType='OTHER' [User: ${adminLeads.email}]`,
      expected: 'Created lead has origin_type = DIGITAL_MARKETING (Backend overrides spoof)',
      actual: `origin_type in DB = '${res11.data?.data?.originType}'`,
      result: pass11 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(res11.data?.data),
    });

    // Test 12: Attribution Integrity - Referral / Offline Enforces OTHER
    const res12 = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: { 'x-user-id': adminLeads.id },
      body: {
        customerId,
        serviceId: cwSrv.id,
        sourceId: referralSrc.id, // REFERRAL has default OTHER
        originType: 'DIGITAL_MARKETING', // Frontend attempts to spoof as DIGITAL_MARKETING
        needDescription: 'Testing referral attribution override',
      },
    });
    const pass12 = res12.status === 201 && res12.data.data.originType === 'OTHER';
    recordResult({
      id: 'SEC-MD-12',
      name: 'Attribution Integrity: Referral Source Enforces OTHER (Backend Overrides Spoof)',
      requestAction: `POST /api/leads with source=REFERRAL and spoofed originType='DIGITAL_MARKETING'`,
      expected: 'Created lead has origin_type = OTHER',
      actual: `origin_type in DB = '${res12.data?.data?.originType}'`,
      result: pass12 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(res12.data?.data),
    });

    // Test 13: Attribution Integrity - Marketing Canvassing Enforces MARKETING_SELF_SOURCED & Locked
    const res13 = await makeRequest(testPort, {
      method: 'POST',
      path: '/api/leads',
      headers: { 'x-user-id': marketingA.id },
      body: {
        customerId,
        serviceId: cwSrv.id,
        sourceId: selfSrc.id,
        originType: 'DIGITAL_MARKETING', // Marketing tries to claim digital attribution
        assignedTo: adminLeads.id, // Marketing tries to assign to someone else
        needDescription: 'Marketing self prospecting',
      },
    });
    const lead13 = res13.data?.data;
    const pass13 = res13.status === 201 &&
      lead13.originType === 'MARKETING_SELF_SOURCED' &&
      lead13.assignedTo === marketingA.id;
    recordResult({
      id: 'SEC-MD-13',
      name: 'Attribution Integrity: Marketing Lead Locked to MARKETING_SELF_SOURCED and Auto-Assigned',
      requestAction: `POST /api/leads by Marketing with spoofed originType='DIGITAL_MARKETING' and external assignee`,
      expected: 'origin_type = MARKETING_SELF_SOURCED, assigned_to = marketingA.id (Locked)',
      actual: `origin_type = '${lead13?.originType}', assigned_to = '${lead13?.assignedTo}'`,
      result: pass13 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(lead13),
    });

    // Test 14: Marketing Attempting to Override Origin Type via PATCH Blocked
    const res14 = await makeRequest(testPort, {
      method: 'PATCH',
      path: `/api/leads/${lead13.id}/origin`,
      headers: { 'x-user-id': marketingA.id },
      body: {
        originType: 'DIGITAL_MARKETING',
        reason: 'Marketing attempting to change origin to get digital credit',
      },
    });
    const pass14 = res14.status === 403;
    recordResult({
      id: 'SEC-MD-14',
      name: 'Reject Marketing Attempt to Modify Lead Attribution via PATCH Endpoint',
      requestAction: `PATCH /api/leads/${lead13.id}/origin [User: ${marketingA.email}]`,
      expected: 'HTTP 403 Forbidden (requires lead:modify_origin_type)',
      actual: `HTTP ${res14.status} (code: ${res14.data.code})`,
      result: pass14 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(res14.data),
    });

    // =========================================================================
    // SECTION 3: PIPELINE STAGES & CLOSING ARCHITECTURE (Tests 15 - 19)
    // =========================================================================

    // Test 15: Pipeline Stages Seed in Cloud SQL
    const stagesDbRes = await client.query(`
      SELECT code, name, stage_order, is_active 
      FROM pipeline_stages 
      ORDER BY stage_order;
    `);
    const stageCodes = stagesDbRes.rows.map(r => r.code);
    const pass15 = stagesDbRes.rows.length === 4 &&
      stageCodes[0] === 'LEAD' &&
      stageCodes[1] === 'PELUANG' &&
      stageCodes[2] === 'PENAWARAN' &&
      stageCodes[3] === 'NEGOSIASI';
    recordResult({
      id: 'SEC-MD-15',
      name: 'Verify Pipeline Stages Seed Sequence (1: LEAD, 2: PELUANG, 3: PENAWARAN, 4: NEGOSIASI)',
      requestAction: 'SQL SELECT code, stage_order FROM pipeline_stages ORDER BY stage_order',
      expected: 'Exact 4 stages: LEAD (1), PELUANG (2), PENAWARAN (3), NEGOSIASI (4)',
      actual: `${stagesDbRes.rows.length} stages: [${stageCodes.join(', ')}]`,
      result: pass15 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(stagesDbRes.rows),
    });

    // Test 16: Unique Constraint on pipeline_stages.code
    let pass16 = false;
    let err16 = '';
    try {
      await client.query(`
        INSERT INTO pipeline_stages (id, code, name, stage_order)
        VALUES ('LEAD_DUP', 'LEAD', 'Duplicate Lead Stage', 5);
      `);
    } catch (e: any) {
      pass16 = e.message.includes('duplicate key') || e.message.includes('unique constraint') || e.code === '23505';
      err16 = e.message;
    }
    recordResult({
      id: 'SEC-MD-16',
      name: 'Verify Database Unique Constraint on pipeline_stages.code',
      requestAction: "INSERT INTO pipeline_stages (code, name) VALUES ('LEAD', ...)",
      expected: 'PostgreSQL rejects with unique constraint violation (code 23505)',
      actual: pass16 ? 'Rejected duplicate stage code successfully' : 'Allowed duplicate or failed improperly',
      result: pass16 ? 'PASSED' : 'FAILED',
      evidence: err16,
    });

    // Test 17: GET /api/master/pipeline-stages API Response & Order
    const res17 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/pipeline-stages',
      headers: { 'x-user-id': marketingA.id },
    });
    const returnedStages = res17.data.data || [];
    const returnedCodes = returnedStages.map((s: any) => s.code);
    const pass17 = res17.status === 200 &&
      returnedStages.length === 4 &&
      returnedCodes.join(',') === 'LEAD,PELUANG,PENAWARAN,NEGOSIASI';
    recordResult({
      id: 'SEC-MD-17',
      name: 'Verify GET /api/master/pipeline-stages API Ordering and Active Status',
      requestAction: `GET /api/master/pipeline-stages [User: ${marketingA.email}]`,
      expected: 'HTTP 200 with stages ordered by stage_order 1..4',
      actual: `HTTP ${res17.status}, stages: [${returnedCodes.join(', ')}]`,
      result: pass17 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(returnedStages),
    });

    // Test 18: CLOSED_WON Absence in Master Pipeline Stages (Must NEVER be a manual stage)
    const closedWonInMaster = returnedCodes.includes('CLOSED_WON');
    const dbCheckClosedWon = await client.query("SELECT id FROM pipeline_stages WHERE code = 'CLOSED_WON'");
    const pass18 = !closedWonInMaster && dbCheckClosedWon.rows.length === 0;
    recordResult({
      id: 'SEC-MD-18',
      name: 'Verify CLOSED_WON is NOT in Master Pipeline Stages (Architecture Rule: Derived State Only)',
      requestAction: "SELECT * FROM pipeline_stages WHERE code = 'CLOSED_WON'",
      expected: 'CLOSED_WON not present in master stages table or API list',
      actual: pass18 ? 'Correctly absent (Derived transaction state only)' : 'Found in master stages (Defect)',
      result: pass18 ? 'PASSED' : 'FAILED',
      evidence: `In API: ${closedWonInMaster}, In DB: ${dbCheckClosedWon.rows.length > 0}`,
    });

    // Test 19: Customer Service Blocked from Accessing Sales Pipeline Stages
    const res19 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/pipeline-stages',
      headers: { 'x-user-id': customerService.id },
    });
    const pass19 = res19.status === 403;
    recordResult({
      id: 'SEC-MD-19',
      name: 'Reject Customer Service Access to Sales Pipeline Stages',
      requestAction: `GET /api/master/pipeline-stages [User: ${customerService.email}]`,
      expected: 'HTTP 403 Forbidden (CS does not handle sales pipeline)',
      actual: `HTTP ${res19.status} (code: ${res19.data.code})`,
      result: pass19 ? 'PASSED' : 'FAILED',
      evidence: JSON.stringify(res19.data),
    });

    // =========================================================================
    // SECTION 4: MASTER USERS ENDPOINTS & IDEMPOTENT INTEGRITY (Tests 20 - 23)
    // =========================================================================

    // Test 20: GET /api/master/users/marketing Active Filter
    const res20 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/users/marketing',
      headers: { 'x-user-id': adminLeads.id },
    });
    const mktList = res20.data.data || [];
    const allActiveMarketing = mktList.every((u: any) => u.roleId === 'MARKETING' && u.isActive === true);
    const inactiveIncluded = mktList.some((u: any) => u.id === inactiveUser.id);
    const pass20 = res20.status === 200 && allActiveMarketing && !inactiveIncluded && mktList.length >= 1;
    recordResult({
      id: 'SEC-MD-20',
      name: 'Verify Active Marketing Users Endpoint (Strictly is_active = true)',
      requestAction: `GET /api/master/users/marketing [User: ${adminLeads.email}]`,
      expected: 'HTTP 200 returning only active Marketing users; Inactive excluded',
      actual: `HTTP ${res20.status}, count: ${res20.data.count}, inactive included: ${inactiveIncluded}`,
      result: pass20 ? 'PASSED' : 'FAILED',
      evidence: `Found active users: ${mktList.map((u: any) => u.name).join(', ')}`,
    });

    // Test 21: GET /api/master/users/admin-leads Scoped RBAC
    const res21a = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/users/admin-leads',
      headers: { 'x-user-id': masterAdmin.id },
    });
    const res21b = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/users/admin-leads',
      headers: { 'x-user-id': customerService.id },
    });
    const pass21 = res21a.status === 200 && res21b.status === 403;
    recordResult({
      id: 'SEC-MD-21',
      name: 'Verify Admin Leads Users Listing RBAC (Master Admin: 200, CS: 403)',
      requestAction: 'GET /api/master/users/admin-leads for Master Admin vs CS',
      expected: 'Master Admin: HTTP 200; CS: HTTP 403 Forbidden',
      actual: `Master Admin: HTTP ${res21a.status}, CS: HTTP ${res21b.status}`,
      result: pass21 ? 'PASSED' : 'FAILED',
      evidence: `Admin leads count: ${res21a.data.count}, CS error: ${res21b.data.code}`,
    });

    // Test 22: GET /api/master/users/customer-service Access
    const res22 = await makeRequest(testPort, {
      method: 'GET',
      path: '/api/master/users/customer-service',
      headers: { 'x-user-id': customerService.id },
    });
    const csList = res22.data.data || [];
    const pass22 = res22.status === 200 && csList.every((u: any) => u.roleId === 'CUSTOMER_SERVICE');
    recordResult({
      id: 'SEC-MD-22',
      name: 'Verify Customer Service Users Listing (CS Officer can view CS peers)',
      requestAction: `GET /api/master/users/customer-service [User: ${customerService.email}]`,
      expected: 'HTTP 200 returning active Customer Service users',
      actual: `HTTP ${res22.status}, count: ${res22.data.count}`,
      result: pass22 ? 'PASSED' : 'FAILED',
      evidence: `Found CS users: ${csList.map((u: any) => u.name).join(', ')}`,
    });

    // Test 23: Master Data Seed Idempotency (Re-running seeds causes NO duplicates or failures)
    let pass23 = false;
    let err23 = '';
    try {
      await runAllSeeds(pool);
      // Verify total count hasn't doubled
      const srvAfter = (await client.query("SELECT count(*) as cnt FROM services")).rows[0].cnt;
      const srcAfter = (await client.query("SELECT count(*) as cnt FROM lead_sources")).rows[0].cnt;
      const stgAfter = (await client.query("SELECT count(*) as cnt FROM pipeline_stages")).rows[0].cnt;
      pass23 = parseInt(srvAfter) === 10 && parseInt(srcAfter) === 11 && parseInt(stgAfter) === 4;
    } catch (e: any) {
      err23 = e.message;
    }
    recordResult({
      id: 'SEC-MD-23',
      name: 'Verify Master Data Seed Idempotency (Zero Side-Effects on Repeated Execution)',
      requestAction: 'Execute runAllSeeds(pool) consecutively',
      expected: 'Seed executes cleanly with NO duplicate rows or key errors (services=10, lead_sources=11, pipeline_stages=4)',
      actual: pass23 ? 'Cleanly idempotent (services=10, lead_sources=11, stages=4)' : `Failed or duplicated rows: ${err23}`,
      result: pass23 ? 'PASSED' : 'FAILED',
      evidence: `Services=10, Sources=11, Stages=4 verified after consecutive seed runs`,
    });

    // -------------------------------------------------------------
    // FINAL SUMMARY
    // -------------------------------------------------------------
    const passedCount = testResults.filter(t => t.result === 'PASSED').length;
    const failedCount = testResults.filter(t => t.result === 'FAILED').length;

    console.log('===============================================================');
    console.log(`PHASE 2 VALIDATION RESULT: ${passedCount} PASSED, ${failedCount} FAILED`);
    console.log(`COMPLIANCE RATE: ${((passedCount / testResults.length) * 100).toFixed(1)}%`);
    console.log('===============================================================');

    if (failedCount > 0) {
      console.error('\nFAILED TESTS DETECTED:');
      testResults.filter(t => t.result === 'FAILED').forEach(t => {
        console.error(`- [${t.id}] ${t.name}: ${t.evidence}`);
      });
      process.exit(1);
    } else {
      console.log('\nALL 23 MASTER DATA SECURITY & INTEGRITY TESTS PASSED SUCCESSFULLY.');
      process.exit(0);
    }

  } catch (error: any) {
    console.error('Fatal error running Phase 2 validation:', error);
    process.exit(1);
  } finally {
    client.release();
    server.close();
  }
}

runPhase2Validation();
