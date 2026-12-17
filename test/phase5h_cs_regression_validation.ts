// test/phase5h_cs_regression_validation.ts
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
  endpoint: string;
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
  console.log(`   Endpoint: ${test.endpoint}`);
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

async function runPhase5HValidation() {
  console.log('===================================================================');
  console.log('HIBA LOS — PHASE 5H: CUSTOMER SERVICE & COMPLAINTS REGRESSION SUITE');
  console.log('Real Verification against PostgreSQL (Cloud SQL) & Backend API');
  console.log('===================================================================\n');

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
    // 1. Resolve test users
    const usersRes = await pool.query(`
      SELECT id, name, email, role_id, is_active 
      FROM users 
      WHERE is_active = true 
      ORDER BY created_at ASC
    `);
    const allUsers = usersRes.rows;

    const masterAdmin = allUsers.find((u) => u.role_id === 'MASTER_ADMIN');
    const csUser = allUsers.find((u) => u.role_id === 'CUSTOMER_SERVICE');
    const csUser2 = allUsers.filter((u) => u.role_id === 'CUSTOMER_SERVICE')[1] || csUser;
    const marketingUser = allUsers.find((u) => u.role_id === 'MARKETING');

    if (!masterAdmin || !csUser || !marketingUser) {
      throw new Error('Required test users (MASTER_ADMIN, CUSTOMER_SERVICE, MARKETING) missing in DB.');
    }

    const adminHeaders = { 'x-user-id': masterAdmin.id };
    const csHeaders = { 'x-user-id': csUser.id };
    const mktHeaders = { 'x-user-id': marketingUser.id };

    // Resolve master services
    const servicesRes = await pool.query(`
      SELECT id, code, name, category FROM services WHERE is_active = true
    `);
    const allServices = servicesRes.rows;
    const akapSrv = allServices.find((s) => s.code === 'AKAP');
    const hibaBandaraSrv = allServices.find((s) => s.code === 'HIBA_BANDARA');
    const komplainSrv = allServices.find((s) => s.code === 'KOMPLAIN');
    const kehilanganSrv = allServices.find((s) => s.code === 'KEHILANGAN');
    const salesCwSrv = allServices.find((s) => s.code === 'CW');
    const salesAjkSrv = allServices.find((s) => s.code === 'AJK');

    if (!akapSrv || !komplainSrv || !kehilanganSrv || !salesCwSrv) {
      throw new Error('Required test services missing in DB.');
    }

    const runSalt = Math.floor(1000 + Math.random() * 9000);

    // Create a customer for CS tests
    const createCustRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: adminHeaders,
      body: {
        contactName: `CS Customer ${runSalt}`,
        whatsapp: `0817${runSalt}001`,
        customerType: 'INDIVIDUAL',
        city: 'Jakarta Timur',
      },
    });
    const csCustId = createCustRes.data.data?.id;

    // Create a pure sales customer (no CS tickets) to test CS customer scope isolation
    const createSalesCustRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: adminHeaders,
      body: {
        contactName: `Pure Sales Customer ${runSalt}`,
        whatsapp: `0817${runSalt}002`,
        customerType: 'CORPORATE',
        companyName: `PT Pure Sales ${runSalt}`,
      },
    });
    const pureSalesCustId = createSalesCustRes.data.data?.id;

    // Attach a sales lead to pureSalesCustId
    const srcRes = await pool.query(`SELECT id FROM lead_sources LIMIT 1`);
    await makeRequest(port, {
      method: 'POST',
      path: '/api/leads',
      headers: adminHeaders,
      body: {
        customerId: pureSalesCustId,
        serviceId: salesCwSrv.id,
        sourceId: srcRes.rows[0].id,
        assignedTo: marketingUser.id,
        needDescription: 'Sales inquiry without any CS tickets',
      },
    });

    // =========================================================================
    // ITEM 1: CS TICKET CREATION
    // =========================================================================
    const createTicketRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/cs/tickets',
      headers: csHeaders,
      body: {
        customerId: csCustId,
        serviceId: komplainSrv.id,
        category: 'KOMPLAIN',
        subject: 'Keluhan AC Bus Tidak Dingin',
        description: 'Pelanggan melaporkan AC di unit bus AKAP kurang dingin pada perjalanan sore hari.',
        priority: 'HIGH',
      },
    });

    const ticketData = createTicketRes.data.data;
    const ticketNumber = ticketData?.ticketNumber;
    const isTicketPattern = /^CS-\d{4}-\d{6}$/.test(ticketNumber || '');
    const ticketId = ticketData?.id;

    recordResult({
      id: 'CS-01',
      category: 'TICKET CREATION',
      name: 'CS Ticket Creation with Auto-Generated Number Format CS-YYYY-XXXXXX',
      endpoint: 'POST /api/cs/tickets',
      requestAction: `Create KOMPLAIN ticket for customer ${csCustId}`,
      expected: 'HTTP 201 Created with status=NEW, priority=HIGH, format CS-YYYY-XXXXXX',
      actual: `HTTP ${createTicketRes.status}, ticketNumber: ${ticketNumber}, status: ${ticketData?.status}`,
      result: createTicketRes.status === 201 && isTicketPattern && ticketData?.status === 'NEW' ? 'PASSED' : 'FAILED',
      evidence: `Created ticket ID: ${ticketId}, number: ${ticketNumber}, status: ${ticketData?.status}`,
    });

    // =========================================================================
    // ITEM 2: CS CUSTOMER SCOPE ISOLATION
    // =========================================================================
    // 2.1 CS can see customer with CS ticket
    const custCsRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/customers/${csCustId}`,
      headers: csHeaders,
    });

    // 2.2 CS cannot see customer without any CS ticket (out of scope)
    const pureSalesCustCsRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/customers/${pureSalesCustId}`,
      headers: csHeaders,
    });

    recordResult({
      id: 'CS-02',
      category: 'CUSTOMER SCOPE',
      name: 'CS Customer Scope Strictly Restricted to Customers Having CS Tickets',
      endpoint: 'GET /api/customers/:id',
      requestAction: 'CS requests customer with CS ticket vs pure sales customer without CS ticket',
      expected: 'CS customer: HTTP 200; Pure sales customer: HTTP 403 (CUSTOMER_OUT_OF_SCOPE)',
      actual: `With CS Ticket: HTTP ${custCsRes.status}; Pure Sales: HTTP ${pureSalesCustCsRes.status} (${pureSalesCustCsRes.data?.code})`,
      result: custCsRes.status === 200 && pureSalesCustCsRes.status === 403 && pureSalesCustCsRes.data?.code === 'CUSTOMER_OUT_OF_SCOPE' ? 'PASSED' : 'FAILED',
      evidence: `CS customer accessible. Pure sales customer blocked with code: ${pureSalesCustCsRes.data?.code}`,
    });

    // =========================================================================
    // ITEM 3: SERVICE RESTRICTION (AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN)
    // =========================================================================
    // 3.1 Try creating ticket with SALES service (CW) -> must be rejected
    const rejectSalesSrvRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/cs/tickets',
      headers: csHeaders,
      body: {
        customerId: csCustId,
        serviceId: salesCwSrv.id,
        category: 'KOMPLAIN',
        subject: 'Unauthorized Sales Service Ticket',
        description: 'Attempting to create CS ticket for commercial Carter Wisata',
      },
    });

    // 3.2 Try creating ticket with valid CS service (KEHILANGAN) -> must succeed
    const validKehilanganRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/cs/tickets',
      headers: csHeaders,
      body: {
        customerId: csCustId,
        serviceId: kehilanganSrv.id,
        category: 'KEHILANGAN',
        subject: 'Tas Tertinggal di Bagasi Bus',
        description: 'Tas ransel hitam tertinggal di bagasi bus AKAP rute Bandung.',
        priority: 'MEDIUM',
      },
    });

    recordResult({
      id: 'CS-03',
      category: 'SERVICE RESTRICTION',
      name: 'CS Tickets Strictly Restricted to AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN (Reject Sales Services)',
      endpoint: 'POST /api/cs/tickets',
      requestAction: 'Create ticket for CW (Sales) vs KEHILANGAN (Non-Sales CS)',
      expected: 'Sales service: HTTP 403 FORBIDDEN_CS_SERVICE; Kehilangan: HTTP 201 Created',
      actual: `CW (Sales): HTTP ${rejectSalesSrvRes.status} (${rejectSalesSrvRes.data?.code}); Kehilangan: HTTP ${validKehilanganRes.status}`,
      result: rejectSalesSrvRes.status === 403 && rejectSalesSrvRes.data?.code === 'FORBIDDEN_CS_SERVICE' && validKehilanganRes.status === 201 ? 'PASSED' : 'FAILED',
      evidence: `Forbidden response: ${JSON.stringify(rejectSalesSrvRes.data)}. Valid ticket created: ${validKehilanganRes.data.data?.ticketNumber}`,
    });

    // =========================================================================
    // ITEM 4: MARKETING CANNOT ACCESS CS MODULE
    // =========================================================================
    // 4.1 Marketing cannot view CS ticket list
    const mktGetTicketsRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/cs/tickets',
      headers: mktHeaders,
    });

    // 4.2 Marketing cannot create CS ticket
    const mktCreateTicketRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/cs/tickets',
      headers: mktHeaders,
      body: {
        customerId: csCustId,
        serviceId: komplainSrv.id,
        subject: 'Marketing Injected Ticket',
      },
    });

    // 4.3 Marketing cannot update CS ticket
    const mktPatchTicketRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/cs/tickets/${ticketId}`,
      headers: mktHeaders,
      body: {
        status: 'IN_PROGRESS',
      },
    });

    recordResult({
      id: 'CS-04',
      category: 'RBAC BOUNDARY',
      name: 'Marketing Role Strictly Forbidden From All CS Operations (View, Create, Update)',
      endpoint: 'GET/POST/PATCH /api/cs/tickets',
      requestAction: 'Marketing user performs GET, POST, and PATCH on CS tickets',
      expected: 'HTTP 403 Forbidden across all operations',
      actual: `GET: HTTP ${mktGetTicketsRes.status} (${mktGetTicketsRes.data?.code}); POST: HTTP ${mktCreateTicketRes.status}; PATCH: HTTP ${mktPatchTicketRes.status}`,
      result: mktGetTicketsRes.status === 403 && mktCreateTicketRes.status === 403 && mktPatchTicketRes.status === 403 ? 'PASSED' : 'FAILED',
      evidence: `Marketing blocked: GET code=${mktGetTicketsRes.data?.code}, POST code=${mktCreateTicketRes.data?.code}, PATCH code=${mktPatchTicketRes.data?.code}`,
    });

    // =========================================================================
    // ITEM 5: TICKET STATUS LIFECYCLE (NEW -> IN_PROGRESS -> RESOLVED -> CLOSED)
    // =========================================================================
    // 5.1 Transition to IN_PROGRESS
    const toInProgressRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/cs/tickets/${ticketId}`,
      headers: csHeaders,
      body: {
        status: 'IN_PROGRESS',
      },
    });

    // 5.2 Transition to RESOLVED without resolution -> must fail with 400 RESOLUTION_REQUIRED
    const failResolvedRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/cs/tickets/${ticketId}`,
      headers: csHeaders,
      body: {
        status: 'RESOLVED',
        resolution: '',
      },
    });

    // 5.3 Transition to RESOLVED with resolution -> must succeed and set resolvedAt
    const toResolvedRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/cs/tickets/${ticketId}`,
      headers: csHeaders,
      body: {
        status: 'RESOLVED',
        resolution: 'AC bus telah diservis oleh tim teknisi pool dan berfungsi normal dengan suhu optimal.',
      },
    });

    // 5.4 Transition to CLOSED
    const toClosedRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/cs/tickets/${ticketId}`,
      headers: csHeaders,
      body: {
        status: 'CLOSED',
      },
    });

    const lifecyclePassed =
      toInProgressRes.status === 200 &&
      toInProgressRes.data.data?.status === 'IN_PROGRESS' &&
      failResolvedRes.status === 400 &&
      failResolvedRes.data?.code === 'RESOLUTION_REQUIRED' &&
      toResolvedRes.status === 200 &&
      toResolvedRes.data.data?.status === 'RESOLVED' &&
      !!toResolvedRes.data.data?.resolvedAt &&
      toClosedRes.status === 200 &&
      toClosedRes.data.data?.status === 'CLOSED';

    recordResult({
      id: 'CS-05',
      category: 'STATUS LIFECYCLE',
      name: 'Ticket Status Lifecycle (NEW -> IN_PROGRESS -> RESOLVED -> CLOSED) with Resolution Enforcement',
      endpoint: 'PATCH /api/cs/tickets/:id',
      requestAction: 'Progress ticket sequentially through statuses and test resolution validation',
      expected: 'IN_PROGRESS: 200; Empty resolution on RESOLVED: 400 RESOLUTION_REQUIRED; RESOLVED: 200; CLOSED: 200',
      actual: `IN_PROGRESS: ${toInProgressRes.status}; Empty Res: ${failResolvedRes.status}; RESOLVED: ${toResolvedRes.status} (resolvedAt=${!!toResolvedRes.data.data?.resolvedAt}); CLOSED: ${toClosedRes.status}`,
      result: lifecyclePassed ? 'PASSED' : 'FAILED',
      evidence: `Lifecycle transitions confirmed. Final status: ${toClosedRes.data.data?.status}, resolvedAt: ${toResolvedRes.data.data?.resolvedAt}`,
    });

    // =========================================================================
    // ITEM 6: ASSIGNMENT AND RESOLUTION NOTES
    // =========================================================================
    // Create new ticket and assign to another CS user
    const assignTestTicket = await makeRequest(port, {
      method: 'POST',
      path: '/api/cs/tickets',
      headers: csHeaders,
      body: {
        customerId: csCustId,
        serviceId: akapSrv.id,
        category: 'INFORMASI',
        subject: 'Pertanyaan Rute & Tiket Bus AKAP',
        description: 'Pelanggan menanyakan ketersediaan jadwal bus AKAP Jakarta-Surabaya.',
        assignedTo: csUser2.id,
      },
    });
    const assignedTicketId = assignTestTicket.data.data?.id;

    const getAssignedDetail = await makeRequest(port, {
      method: 'GET',
      path: `/api/cs/tickets/${assignedTicketId}`,
      headers: csHeaders,
    });

    const assignPassed =
      assignTestTicket.status === 201 &&
      assignTestTicket.data.data?.status === 'ASSIGNED' &&
      assignTestTicket.data.data?.assignedTo === csUser2.id &&
      getAssignedDetail.data.data?.assignedToName === csUser2.name;

    recordResult({
      id: 'CS-06',
      category: 'ASSIGNMENT & NOTES',
      name: 'Ticket Assignment with Auto Status ASSIGNED and Assignee Name Resolution',
      endpoint: 'POST & GET /api/cs/tickets/:id',
      requestAction: `Create ticket with assignedTo=${csUser2.id}`,
      expected: 'HTTP 201 status=ASSIGNED, assignedTo populated, GET detail returns assignedToName',
      actual: `Created status: ${assignTestTicket.data.data?.status}, assignedToName: ${getAssignedDetail.data.data?.assignedToName}`,
      result: assignPassed ? 'PASSED' : 'FAILED',
      evidence: `Assigned to: ${getAssignedDetail.data.data?.assignedToName} (${csUser2.id}), status: ${assignTestTicket.data.data?.status}`,
    });

    // =========================================================================
    // ITEM 7: AUDIT LOG CREATE_CS_TICKET & UPDATE_CS_TICKET
    // =========================================================================
    const auditRes = await pool.query(`
      SELECT action, entity, entity_id, old_value, new_value, user_id 
      FROM audit_logs 
      WHERE entity = 'cs_tickets' AND entity_id = $1 
      ORDER BY timestamp ASC
    `, [ticketId]);

    const auditActions = auditRes.rows.map((r) => r.action);
    const hasCreateAudit = auditActions.includes('CREATE_CS_TICKET');
    const hasUpdateAudit = auditActions.includes('UPDATE_CS_TICKET');

    const createAuditRow = auditRes.rows.find((r) => r.action === 'CREATE_CS_TICKET');
    const updateAuditRow = auditRes.rows.find((r) => r.action === 'UPDATE_CS_TICKET');

    const auditPassed =
      hasCreateAudit &&
      hasUpdateAudit &&
      createAuditRow?.new_value?.ticketNumber === ticketNumber &&
      createAuditRow?.user_id === csUser.id;

    recordResult({
      id: 'CS-07',
      category: 'AUDIT TRAIL',
      name: 'Immutable Audit Log Verification for CREATE_CS_TICKET and UPDATE_CS_TICKET',
      endpoint: 'audit_logs database table',
      requestAction: `Verify audit logs for ticket ${ticketId}`,
      expected: 'audit_logs table contains CREATE_CS_TICKET and UPDATE_CS_TICKET entries with actor and payload',
      actual: `Actions found: [${auditActions.join(', ')}], createActor: ${createAuditRow?.user_id}`,
      result: auditPassed ? 'PASSED' : 'FAILED',
      evidence: `CREATE_CS_TICKET: ${JSON.stringify(createAuditRow?.new_value)}. UPDATE_CS_TICKET count: ${auditActions.filter((a) => a === 'UPDATE_CS_TICKET').length}`,
    });

    // =========================================================================
    // ITEM 8: DASHBOARD CS FILTERING / NAVIGATION
    // =========================================================================
    // 8.1 Filter by status=CLOSED
    const filterStatusRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/cs/tickets?status=CLOSED',
      headers: csHeaders,
    });
    const closedTickets = filterStatusRes.data.data || [];
    const allClosed = closedTickets.every((t: any) => t.status === 'CLOSED');

    // 8.2 Filter by search keyword
    const filterSearchRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/cs/tickets?search=Dingin',
      headers: csHeaders,
    });
    const searchTickets = filterSearchRes.data.data || [];
    const searchFound = searchTickets.some((t: any) => t.id === ticketId);

    // 8.3 Filter by category=KEHILANGAN
    const filterCatRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/cs/tickets?category=KEHILANGAN',
      headers: csHeaders,
    });
    const catTickets = filterCatRes.data.data || [];
    const allKehilangan = catTickets.every((t: any) => t.category === 'KEHILANGAN');

    const filtersPassed =
      filterStatusRes.status === 200 &&
      allClosed &&
      filterSearchRes.status === 200 &&
      searchFound &&
      filterCatRes.status === 200 &&
      allKehilangan &&
      typeof filterStatusRes.data.totalCount === 'number';

    recordResult({
      id: 'CS-08',
      category: 'FILTERING & QUERY',
      name: 'CS Tickets Filter by Status, Category, and Full-Text Search with Pagination Metadata',
      endpoint: 'GET /api/cs/tickets?status=...&category=...&search=...',
      requestAction: 'Query tickets filtered by status=CLOSED, category=KEHILANGAN, and search="Dingin"',
      expected: 'HTTP 200 with matching records and totalCount pagination metadata',
      actual: `Closed match: ${allClosed}, Search match: ${searchFound}, Category match: ${allKehilangan}`,
      result: filtersPassed ? 'PASSED' : 'FAILED',
      evidence: `Found ${closedTickets.length} closed, search returned ticket ${ticketId}, category KEHILANGAN verified`,
    });

    // =========================================================================
    // ITEM 9: CUSTOMER DETAIL -> CS TICKETS INTEGRATION
    // =========================================================================
    const custDetailRes = await makeRequest(port, {
      method: 'GET',
      path: `/api/customers/${csCustId}`,
      headers: csHeaders,
    });

    const custDetailTickets = custDetailRes.data.data?.csTickets || [];
    const containsCreatedTicket = custDetailTickets.some((t: any) => t.id === ticketId);

    recordResult({
      id: 'CS-09',
      category: 'CUSTOMER DETAIL LINK',
      name: 'Customer Detail Delivers Associated CS Tickets Sub-Collection',
      endpoint: 'GET /api/customers/:id',
      requestAction: `Fetch customer detail for ${csCustId} and inspect csTickets array`,
      expected: 'Customer detail contains csTickets array with previously created ticket',
      actual: `Tickets count in customer detail: ${custDetailTickets.length}, contains created ticket: ${containsCreatedTicket}`,
      result: custDetailRes.status === 200 && containsCreatedTicket ? 'PASSED' : 'FAILED',
      evidence: `Customer detail includes ${custDetailTickets.length} CS tickets: ${custDetailTickets.map((t: any) => t.ticketNumber).join(', ')}`,
    });

    // =========================================================================
    // ITEM 10: RBAC UNAUTHORIZED ACCESS ENFORCEMENT
    // =========================================================================
    // 10.1 Anonymous request (no auth headers) -> 401
    const unauthRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/cs/tickets',
    });

    // 10.2 Inactive user request -> 403 USER_INACTIVE
    const inactiveUserRes = await pool.query(`
      SELECT id FROM users WHERE is_active = false LIMIT 1
    `);
    let inactiveUserId = inactiveUserRes.rows[0]?.id;
    if (!inactiveUserId) {
      const deactRes = await pool.query(`
        INSERT INTO users (id, name, email, role_id, is_active)
        VALUES (gen_random_uuid(), 'Deactivated CS Agent', 'inactive.cs@hiba.co.id', 'CUSTOMER_SERVICE', false)
        RETURNING id
      `);
      inactiveUserId = deactRes.rows[0].id;
    }

    const inactiveReqRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/cs/tickets',
      headers: { 'x-user-id': inactiveUserId },
    });

    const rbacPassed =
      unauthRes.status === 401 &&
      inactiveReqRes.status === 403 &&
      inactiveReqRes.data?.code === 'USER_INACTIVE';

    recordResult({
      id: 'CS-10',
      category: 'AUTHENTICATION & INTEGRITY',
      name: 'Strict Security Enforcement on CS API (Anonymous 401, Inactive User 403)',
      endpoint: 'GET /api/cs/tickets without auth / as inactive user',
      requestAction: 'Request /api/cs/tickets anonymously and using inactive user token',
      expected: 'Anonymous: HTTP 401 AUTH_TOKEN_MISSING; Inactive user: HTTP 403 USER_INACTIVE',
      actual: `Anonymous: HTTP ${unauthRes.status} (${unauthRes.data?.code}); Inactive: HTTP ${inactiveReqRes.status} (${inactiveReqRes.data?.code})`,
      result: rbacPassed ? 'PASSED' : 'FAILED',
      evidence: `Anonymous error: ${JSON.stringify(unauthRes.data)}, Inactive error: ${JSON.stringify(inactiveReqRes.data)}`,
    });

    // =========================================================================
    // SUMMARY
    // =========================================================================
    const total = testResults.length;
    const passed = testResults.filter((r) => r.result === 'PASSED').length;
    const failed = testResults.filter((r) => r.result === 'FAILED').length;

    console.log('===================================================================');
    console.log('PHASE 5H CS REGRESSION VALIDATION SUMMARY:');
    console.log(`TOTAL TESTS: ${total}`);
    console.log(`PASSED:      ${passed}`);
    console.log(`FAILED:      ${failed}`);
    console.log(`COMPLIANCE RATE: ${((passed / total) * 100).toFixed(1)}%`);
    console.log('===================================================================');

    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    server.close();
    await pool.end();
  }
}

runPhase5HValidation().catch((err) => {
  console.error('Fatal error in Phase 5H CS validation:', err);
  process.exit(1);
});
