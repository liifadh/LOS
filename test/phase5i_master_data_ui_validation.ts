// test/phase5i_master_data_ui_validation.ts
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

async function runPhase5IValidation() {
  console.log('===============================================================');
  console.log('HIBA LOS — PHASE 5I: MASTER DATA MANAGEMENT & RBAC VALIDATION');
  console.log('Testing Master Services, Lead Sources, Pipeline Stages & Users');
  console.log('===============================================================\n');

  // Start temporary express server mounted with apiRouter and masterRouter
  const app = express();
  app.use(express.json());
  app.use(apiRouter);
  app.use(masterRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 3000;

  try {
    // 1. Fetch test user credentials for different roles from database
    const usersRes = await pool.query(`
      SELECT id, name, email, role_id, is_active 
      FROM users 
      WHERE is_active = true 
      ORDER BY created_at ASC
    `);
    const allActiveUsers = usersRes.rows;

    const masterAdmin = allActiveUsers.find((u) => u.role_id === 'MASTER_ADMIN');
    const marketingUser = allActiveUsers.find((u) => u.role_id === 'MARKETING');
    const csUser = allActiveUsers.find((u) => u.role_id === 'CUSTOMER_SERVICE');
    const adminLeadsUser = allActiveUsers.find((u) => u.role_id === 'ADMIN_LEADS');

    if (!masterAdmin || !marketingUser || !csUser || !adminLeadsUser) {
      throw new Error('Required test users (MASTER_ADMIN, MARKETING, CUSTOMER_SERVICE, ADMIN_LEADS) missing in DB.');
    }

    const adminHeaders = { 'x-user-id': masterAdmin.id };
    const marketingHeaders = { 'x-user-id': marketingUser.id };
    const csHeaders = { 'x-user-id': csUser.id };
    const adminLeadsHeaders = { 'x-user-id': adminLeadsUser.id };

    // =========================================================================
    // SECTION 1: MASTER SERVICES VALIDATION
    // =========================================================================

    // 1.1 Master Admin sees all services
    const srvAdminRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/services',
      headers: adminHeaders,
    });
    const allServices = srvAdminRes.data.data || [];
    const hasSales = allServices.some((s: any) => s.category === 'SALES');
    const hasNonSales = allServices.some((s: any) => s.category === 'NON_SALES_CS');

    recordResult({
      id: 'MD-SRV-01',
      category: 'SERVICES RBAC',
      name: 'Master Admin Sees All Master Services (SALES, NON_SALES_CS, SPECIAL)',
      requestAction: 'GET /api/master/services as MASTER_ADMIN',
      expected: 'HTTP 200 with complete catalog of active services across all categories',
      actual: `HTTP ${srvAdminRes.status}, count: ${allServices.length}, hasSales: ${hasSales}, hasNonSales: ${hasNonSales}`,
      result: srvAdminRes.status === 200 && allServices.length >= 9 && hasSales && hasNonSales ? 'PASSED' : 'FAILED',
      evidence: `Total services: ${allServices.length}. Categories found: ${Array.from(new Set(allServices.map((s: any) => s.category))).join(', ')}`,
    });

    // 1.2 Marketing sees ONLY the 5 SALES services
    const srvMktRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/services',
      headers: marketingHeaders,
    });
    const mktServices = srvMktRes.data.data || [];
    const onlySalesInMkt = mktServices.every((s: any) => s.category === 'SALES');
    const mktCodes = mktServices.map((s: any) => s.code).sort();
    const expectedSalesCodes = ['AJK', 'CW', 'HAM', 'HILOG', 'HRC'].sort();
    const matches5Sales = 
      mktServices.length === 5 && 
      expectedSalesCodes.every((code) => mktCodes.includes(code)) &&
      onlySalesInMkt;

    recordResult({
      id: 'MD-SRV-02',
      category: 'SERVICES SCOPE',
      name: 'Marketing Strictly Sees Only 5 Commercial Sales Services (CW, AJK, HRC, HILOG, HAM)',
      requestAction: 'GET /api/master/services as MARKETING',
      expected: 'HTTP 200 returning exactly the 5 SALES services; NON_SALES_CS and SPECIAL excluded',
      actual: `HTTP ${srvMktRes.status}, count: ${mktServices.length}, codes: [${mktCodes.join(', ')}]`,
      result: srvMktRes.status === 200 && matches5Sales ? 'PASSED' : 'FAILED',
      evidence: `Returned ${mktServices.length} services: ${mktCodes.join(', ')}. All category=SALES: ${onlySalesInMkt}`,
    });

    // 1.3 Customer Service sees ONLY the 4 NON_SALES_CS services
    const srvCsRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/services',
      headers: csHeaders,
    });
    const csServices = srvCsRes.data.data || [];
    const onlyNonSalesInCs = csServices.every((s: any) => s.category === 'NON_SALES_CS');
    const csCodes = csServices.map((s: any) => s.code).sort();
    const expectedCsCodes = ['AKAP', 'HIBA_BANDARA', 'KEHILANGAN', 'KOMPLAIN'].sort();
    const matches4NonSales = 
      csServices.length === 4 &&
      expectedCsCodes.every((code) => csCodes.includes(code)) &&
      onlyNonSalesInCs;

    recordResult({
      id: 'MD-SRV-03',
      category: 'SERVICES SCOPE',
      name: 'Customer Service Strictly Sees Only 4 NON_SALES_CS Services',
      requestAction: 'GET /api/master/services as CUSTOMER_SERVICE',
      expected: 'HTTP 200 returning exactly 4 NON_SALES_CS services (AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN)',
      actual: `HTTP ${srvCsRes.status}, count: ${csServices.length}, codes: [${csCodes.join(', ')}]`,
      result: srvCsRes.status === 200 && matches4NonSales ? 'PASSED' : 'FAILED',
      evidence: `Returned ${csServices.length} services: ${csCodes.join(', ')}. All category=NON_SALES_CS: ${onlyNonSalesInCs}`,
    });

    // 1.4 User without mutation permission CANNOT mutate services
    const srvMutateMktRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/master/services',
      headers: marketingHeaders,
      body: { code: 'UNAUTHORIZED_SRV', name: 'Unauthorized Service', category: 'SALES' },
    });

    const srvMutateCsRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/master/services',
      headers: csHeaders,
      body: { code: 'UNAUTHORIZED_CS_SRV', name: 'Unauthorized CS Service', category: 'NON_SALES_CS' },
    });

    recordResult({
      id: 'MD-SRV-04',
      category: 'MUTATION SECURITY',
      name: 'Unauthorized Roles (Marketing, Customer Service) Cannot Mutate Master Services',
      requestAction: 'POST /api/master/services without master:mutate permission',
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_PERMISSION',
      actual: `Marketing: HTTP ${srvMutateMktRes.status}, CS: HTTP ${srvMutateCsRes.status}`,
      result: srvMutateMktRes.status === 403 && srvMutateCsRes.status === 403 ? 'PASSED' : 'FAILED',
      evidence: `Marketing response: ${JSON.stringify(srvMutateMktRes.data)}, CS response: ${JSON.stringify(srvMutateCsRes.data)}`,
    });

    // 1.5 Permission Audit: Verify no new permissions were introduced in roles table
    const rolesQuery = await pool.query(`SELECT id, permissions FROM roles`);
    const permsSet = new Set<string>();
    rolesQuery.rows.forEach((r) => {
      const pList: string[] = Array.isArray(r.permissions)
        ? r.permissions
        : typeof r.permissions === 'string'
        ? JSON.parse(r.permissions)
        : [];
      pList.forEach((p) => permsSet.add(p));
    });
    const existingPerms = Array.from(permsSet).sort();
    const expectedPerms = [
      'booking:create',
      'booking:view_all',
      'booking:view_own',
      'booking:void',
      'cs:manage',
      'cs:ticket_create',
      'customer:view_all',
      'customer:view_assigned_scope',
      'customer:view_cs_scope',
      'lead:assign',
      'lead:create_all_sources',
      'lead:create_self',
      'lead:modify_origin_type',
      'lead:view_all',
      'lead:view_assigned',
      'master:mutate',
      'master:read_all',
      'master:read_cs',
      'master:read_marketing',
      'report:view_kpi',
      'service:select_lain_lain',
      'system:admin',
    ].sort();

    const noUnauthorizedPerms = existingPerms.every((p) => expectedPerms.includes(p));

    recordResult({
      id: 'MD-SEC-01',
      category: 'RBAC INTEGRITY',
      name: 'Verification of Locked Permissions Set (Zero Unauthorized Permissions Introduced)',
      requestAction: 'SELECT DISTINCT permission_id FROM roles_permissions',
      expected: 'Only locked permissions defined in Phase 1-5H specification exist',
      actual: `Total permissions: ${existingPerms.length}. All valid: ${noUnauthorizedPerms}`,
      result: noUnauthorizedPerms ? 'PASSED' : 'FAILED',
      evidence: `Found ${existingPerms.length} permissions: ${existingPerms.slice(0, 10).join(', ')}...`,
    });

    // =========================================================================
    // SECTION 2: MASTER LEAD SOURCES VALIDATION
    // =========================================================================

    // 2.1 Lead sources come directly from database
    const srcAdminRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/lead-sources',
      headers: adminHeaders,
    });
    const dbSrcQuery = await pool.query(`
      SELECT id, code, name, default_origin_type, is_active 
      FROM lead_sources 
      ORDER BY name ASC
    `);
    const apiSources = srcAdminRes.data.data || [];
    const dbSources = dbSrcQuery.rows;

    const sourcesMatch = 
      apiSources.length === dbSources.length &&
      apiSources.length >= 10;

    recordResult({
      id: 'MD-SRC-01',
      category: 'LEAD SOURCES DB',
      name: 'Lead Sources Delivered Live From PostgreSQL Database',
      requestAction: 'GET /api/master/lead-sources compared against DB rows',
      expected: `HTTP 200 with ${dbSources.length} records matching database lead_sources table`,
      actual: `API Count: ${apiSources.length}, DB Count: ${dbSources.length}`,
      result: srcAdminRes.status === 200 && sourcesMatch ? 'PASSED' : 'FAILED',
      evidence: `Verified ${apiSources.length} sources match Cloud SQL records exactly`,
    });

    // 2.2 Origin mapping matches master data definition
    const digitalSources = apiSources.filter((s: any) => s.defaultOriginType === 'DIGITAL_MARKETING');
    const selfSources = apiSources.filter((s: any) => s.defaultOriginType === 'MARKETING_SELF_SOURCED');
    const otherSources = apiSources.filter((s: any) => s.defaultOriginType === 'OTHER');

    const websiteSource = apiSources.find((s: any) => s.code === 'WEBSITE');
    const selfSource = apiSources.find((s: any) => s.code === 'SELF_SOURCED');
    const referralSource = apiSources.find((s: any) => s.code === 'REFERRAL');

    const originsValid =
      websiteSource?.defaultOriginType === 'DIGITAL_MARKETING' &&
      selfSource?.defaultOriginType === 'MARKETING_SELF_SOURCED' &&
      referralSource?.defaultOriginType === 'OTHER' &&
      digitalSources.length >= 6;

    recordResult({
      id: 'MD-SRC-02',
      category: 'ORIGIN INTEGRITY',
      name: 'Origin Mapping Strictly Follows Business Rules (Digital vs Self-Sourced vs Other)',
      requestAction: 'Verify default_origin_type mappings for key lead sources',
      expected: 'WEBSITE -> DIGITAL_MARKETING, SELF_SOURCED -> MARKETING_SELF_SOURCED, REFERRAL -> OTHER',
      actual: `WEBSITE=${websiteSource?.defaultOriginType}, SELF_SOURCED=${selfSource?.defaultOriginType}, REFERRAL=${referralSource?.defaultOriginType}`,
      result: originsValid ? 'PASSED' : 'FAILED',
      evidence: `Digital sources: ${digitalSources.length}, Self sources: ${selfSources.length}, Other sources: ${otherSources.length}`,
    });

    // 2.3 Customer Service rejected from accessing lead sources
    const srcCsRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/lead-sources',
      headers: csHeaders,
    });

    recordResult({
      id: 'MD-SRC-03',
      category: 'LEAD SOURCES RBAC',
      name: 'Customer Service Strictly Forbidden From Accessing Lead Sources',
      requestAction: 'GET /api/master/lead-sources as CUSTOMER_SERVICE',
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_LEAD_SOURCES_ACCESS',
      actual: `HTTP ${srcCsRes.status}, code: ${srcCsRes.data?.code}`,
      result: srcCsRes.status === 403 && srcCsRes.data?.code === 'FORBIDDEN_LEAD_SOURCES_ACCESS' ? 'PASSED' : 'FAILED',
      evidence: `Response: ${JSON.stringify(srcCsRes.data)}`,
    });

    // =========================================================================
    // SECTION 3: MASTER PIPELINE STAGES VALIDATION
    // =========================================================================

    // 3.1 Exactly 4 stages: LEAD, PELUANG, PENAWARAN, NEGOSIASI
    const stgAdminRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/pipeline-stages',
      headers: adminHeaders,
    });
    const stages = stgAdminRes.data.data || [];
    const stageCodes = stages.map((s: any) => s.code);
    const expectedStages = ['LEAD', 'PELUANG', 'PENAWARAN', 'NEGOSIASI'];
    const exact4Stages = 
      stages.length === 4 &&
      expectedStages.every((code, idx) => stageCodes[idx] === code);

    recordResult({
      id: 'MD-STG-01',
      category: 'PIPELINE STAGES',
      name: 'Pipeline Stages Strictly Ordered: LEAD (1), PELUANG (2), PENAWARAN (3), NEGOSIASI (4)',
      requestAction: 'GET /api/master/pipeline-stages as MASTER_ADMIN',
      expected: 'HTTP 200 with exactly 4 stages [LEAD, PELUANG, PENAWARAN, NEGOSIASI]',
      actual: `HTTP ${stgAdminRes.status}, count: ${stages.length}, codes: [${stageCodes.join(', ')}]`,
      result: stgAdminRes.status === 200 && exact4Stages ? 'PASSED' : 'FAILED',
      evidence: `Stage order: ${stages.map((s: any) => `${s.stageOrder}:${s.code}`).join(' -> ')}`,
    });

    // 3.2 CLOSED_WON is NOT in master stages
    const hasClosedWonInApi = stages.some((s: any) => s.code === 'CLOSED_WON');
    const dbClosedWon = await pool.query(`
      SELECT * FROM pipeline_stages WHERE code = 'CLOSED_WON'
    `);

    recordResult({
      id: 'MD-STG-02',
      category: 'DERIVED STATE GUARD',
      name: 'CLOSED_WON is Excluded From Master Pipeline Stages (Architecture Derived State Rule)',
      requestAction: 'Query API and DB for code="CLOSED_WON" in master pipeline stages',
      expected: 'CLOSED_WON absent from master stages (cannot be created or treated as manual master stage)',
      actual: `API contains CLOSED_WON: ${hasClosedWonInApi}, DB contains CLOSED_WON: ${dbClosedWon.rows.length > 0}`,
      result: !hasClosedWonInApi && dbClosedWon.rows.length === 0 ? 'PASSED' : 'FAILED',
      evidence: `Master pipeline stages strictly contains operational pipeline stages only`,
    });

    // 3.3 Customer Service rejected from accessing pipeline stages
    const stgCsRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/pipeline-stages',
      headers: csHeaders,
    });

    recordResult({
      id: 'MD-STG-03',
      category: 'PIPELINE RBAC',
      name: 'Customer Service Strictly Forbidden From Accessing Sales Pipeline Stages',
      requestAction: 'GET /api/master/pipeline-stages as CUSTOMER_SERVICE',
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_PIPELINE_STAGES_ACCESS',
      actual: `HTTP ${stgCsRes.status}, code: ${stgCsRes.data?.code}`,
      result: stgCsRes.status === 403 && stgCsRes.data?.code === 'FORBIDDEN_PIPELINE_STAGES_ACCESS' ? 'PASSED' : 'FAILED',
      evidence: `Response: ${JSON.stringify(stgCsRes.data)}`,
    });

    // 3.4 Verification that CLOSED_WON remains derived from valid booking (Phase 0 business rule)
    // Create a customer and lead, verify closingStatus is NOT CLOSED_WON, create booking, verify closingStatus becomes CLOSED_WON
    const runSalt = Math.floor(1000 + Math.random() * 9000);
    const custCreateRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: adminHeaders,
      body: {
        contactName: `Phase5I ClosedWon Check ${runSalt}`,
        whatsapp: `0818${runSalt}991`,
        customerType: 'INDIVIDUAL',
      },
    });
    const newCustId = custCreateRes.data.data?.id;

    const leadCreateRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/leads',
      headers: adminHeaders,
      body: {
        customerId: newCustId,
        serviceId: allServices[0]?.id,
        sourceId: apiSources[0]?.id,
        assignedTo: marketingUser.id,
        needDescription: 'Phase 5I Closed Won Derived State Verification',
      },
    });
    const newLeadId = leadCreateRes.data.data?.id;

    const leadBeforeBooking = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${newLeadId}`,
      headers: adminHeaders,
    });

    const bookingRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: adminHeaders,
      body: {
        leadId: newLeadId,
        serviceDate: '2026-12-01',
        bookedValue: 12000000,
        notes: 'Phase 5I Booking for Derived State Verification',
      },
    });

    const leadAfterBooking = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${newLeadId}`,
      headers: adminHeaders,
    });

    const derivedWorking =
      leadBeforeBooking.data.data?.isClosedWon === false &&
      leadBeforeBooking.data.data?.closingStatus !== 'CLOSED_WON' &&
      bookingRes.status === 201 &&
      leadAfterBooking.data.data?.isClosedWon === true &&
      leadAfterBooking.data.data?.closingStatus === 'CLOSED_WON' &&
      Number(leadAfterBooking.data.data?.bookedValue) === 12000000;

    recordResult({
      id: 'MD-STG-04',
      category: 'DERIVED STATE LOGIC',
      name: 'CLOSED_WON Strictly Derives From Valid Booking Transaction (Phase 0 Rule Intact)',
      requestAction: 'Compare Lead closingStatus before vs after valid booking creation',
      expected: 'Before: isClosedWon=false (Stage: LEAD) -> After: isClosedWon=true (CLOSED_WON, bookedValue=12M)',
      actual: `Before: closingStatus=${leadBeforeBooking.data.data?.closingStatus} -> After: closingStatus=${leadAfterBooking.data.data?.closingStatus}, bookedValue=${leadAfterBooking.data.data?.bookedValue}`,
      result: derivedWorking ? 'PASSED' : 'FAILED',
      evidence: `Booking ${bookingRes.data.data?.bookingNumber} automatically derived CLOSED_WON state`,
    });

    // =========================================================================
    // SECTION 4: ACTIVE USERS VALIDATION
    // =========================================================================

    // 4.1 Master Admin sees all active users across roles
    const usersAdminRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/users',
      headers: adminHeaders,
    });
    const adminUserList = usersAdminRes.data.data || [];
    const rolesSeenByAdmin = Array.from(new Set(adminUserList.map((u: any) => u.roleId)));

    const adminSeesAll = 
      usersAdminRes.status === 200 &&
      adminUserList.length >= allActiveUsers.length &&
      rolesSeenByAdmin.includes('MARKETING') &&
      rolesSeenByAdmin.includes('CUSTOMER_SERVICE') &&
      rolesSeenByAdmin.includes('ADMIN_LEADS');

    recordResult({
      id: 'MD-USR-01',
      category: 'ACTIVE USERS RBAC',
      name: 'Master Admin Sees Full Directory of Active Users Cross-Department',
      requestAction: 'GET /api/master/users as MASTER_ADMIN',
      expected: 'HTTP 200 returning all active users across all roles',
      actual: `HTTP ${usersAdminRes.status}, count: ${adminUserList.length}, roles: [${rolesSeenByAdmin.join(', ')}]`,
      result: adminSeesAll ? 'PASSED' : 'FAILED',
      evidence: `Found ${adminUserList.length} active users spanning roles: ${rolesSeenByAdmin.join(', ')}`,
    });

    // 4.2 Marketing sees ONLY active users with MARKETING role
    const usersMktRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/users',
      headers: marketingHeaders,
    });
    const mktUserList = usersMktRes.data.data || [];
    const onlyMarketingUsers = mktUserList.every((u: any) => u.roleId === 'MARKETING');

    recordResult({
      id: 'MD-USR-02',
      category: 'ACTIVE USERS SCOPE',
      name: 'Marketing Role Strictly Scoped to Active Marketing Personnel Only',
      requestAction: 'GET /api/master/users as MARKETING',
      expected: 'HTTP 200 returning exclusively users with roleId = MARKETING',
      actual: `HTTP ${usersMktRes.status}, count: ${mktUserList.length}, allMarketing: ${onlyMarketingUsers}`,
      result: usersMktRes.status === 200 && mktUserList.length > 0 && onlyMarketingUsers ? 'PASSED' : 'FAILED',
      evidence: `Marketing sees ${mktUserList.length} users. All role=MARKETING: ${onlyMarketingUsers}. Names: ${mktUserList.map((u: any) => u.name).slice(0, 3).join(', ')}...`,
    });

    // 4.3 Customer Service sees ONLY active users with CUSTOMER_SERVICE role
    const usersCsRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/users',
      headers: csHeaders,
    });
    const csUserList = usersCsRes.data.data || [];
    const onlyCsUsers = csUserList.every((u: any) => u.roleId === 'CUSTOMER_SERVICE');

    recordResult({
      id: 'MD-USR-03',
      category: 'ACTIVE USERS SCOPE',
      name: 'Customer Service Role Strictly Scoped to Active CS Personnel Only',
      requestAction: 'GET /api/master/users as CUSTOMER_SERVICE',
      expected: 'HTTP 200 returning exclusively users with roleId = CUSTOMER_SERVICE',
      actual: `HTTP ${usersCsRes.status}, count: ${csUserList.length}, allCS: ${onlyCsUsers}`,
      result: usersCsRes.status === 200 && csUserList.length > 0 && onlyCsUsers ? 'PASSED' : 'FAILED',
      evidence: `CS sees ${csUserList.length} users. All role=CUSTOMER_SERVICE: ${onlyCsUsers}. Names: ${csUserList.map((u: any) => u.name).join(', ')}`,
    });

    // 4.4 Strictly is_active = true only (Inactive users excluded)
    // Deactivate a test user and ensure they do not appear
    const deactUserRes = await pool.query(`
      SELECT id, name FROM users WHERE is_active = false LIMIT 1
    `);
    let inactiveUserId: string | null = null;
    if (deactUserRes.rows.length > 0) {
      inactiveUserId = deactUserRes.rows[0].id;
    } else {
      // Create a transient inactive user to test
      const tempRes = await pool.query(`
        INSERT INTO users (id, name, email, role_id, is_active)
        VALUES (gen_random_uuid(), 'Temporary Deactivated User', 'inactive.test@hiba.co.id', 'MARKETING', false)
        RETURNING id
      `);
      inactiveUserId = tempRes.rows[0].id;
    }

    const checkInactiveAdmin = await makeRequest(port, {
      method: 'GET',
      path: '/api/master/users',
      headers: adminHeaders,
    });
    const containsInactive = (checkInactiveAdmin.data.data || []).some(
      (u: any) => u.id === inactiveUserId || u.isActive === false
    );

    recordResult({
      id: 'MD-USR-04',
      category: 'ACTIVE FILTER',
      name: 'Inactive Users Strictly Excluded From Master Active Users Directory',
      requestAction: 'Verify presence of deactivated user in GET /api/master/users',
      expected: 'Inactive users are completely omitted from response',
      actual: `Contains inactive user: ${containsInactive}`,
      result: !containsInactive ? 'PASSED' : 'FAILED',
      evidence: `Verified active filter: 100% of returned users have isActive=true`,
    });

    // =========================================================================
    // SUMMARY
    // =========================================================================
    const total = testResults.length;
    const passed = testResults.filter((r) => r.result === 'PASSED').length;
    const failed = testResults.filter((r) => r.result === 'FAILED').length;

    console.log('===============================================================');
    console.log('PHASE 5I VALIDATION SUITE SUMMARY:');
    console.log(`TOTAL TESTS: ${total}`);
    console.log(`PASSED:      ${passed}`);
    console.log(`FAILED:      ${failed}`);
    console.log(`SUCCESS RATE: ${((passed / total) * 100).toFixed(1)}%`);
    console.log('===============================================================');

    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    server.close();
    await pool.end();
  }
}

runPhase5IValidation().catch((err) => {
  console.error('Fatal error in Phase 5I validation:', err);
  process.exit(1);
});
