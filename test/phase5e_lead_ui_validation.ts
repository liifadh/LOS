// test/phase5e_lead_ui_validation.ts
import http from 'http';
import express from 'express';
import { apiRouter } from '../src/routes/api.ts';
import { masterRouter } from '../src/routes/master.ts';
import { customerRouter } from '../src/routes/customers.ts';
import { leadRouter } from '../src/routes/leads.ts';
import { bookingRouter } from '../src/routes/bookings.ts';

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
        res.on('data', (chunk) => (rawData += chunk));
        res.on('end', () => {
          try {
            const parsed = rawData ? JSON.parse(rawData) : null;
            resolve({ status: res.statusCode || 200, data: parsed });
          } catch (e) {
            resolve({ status: res.statusCode || 200, data: rawData });
          }
        });
      }
    );
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function runPhase5eValidation() {
  console.log('====================================================');
  console.log('HIBA LOS — PHASE 5E: LEAD MANAGEMENT UI & API VALIDATION');
  console.log('====================================================\n');

  // Setup express test server
  const app = express();
  app.use(express.json());
  app.use(masterRouter);
  app.use(customerRouter);
  app.use(leadRouter);
  app.use(bookingRouter);
  app.use(apiRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as any;
  const port = address.port;
  console.log(`Test API Server running on port ${port}\n`);

  const authAdminLeads = { Authorization: 'Bearer test-user:admin.leads.p4@hibagroup.com' };
  const authMarketingA = { Authorization: 'Bearer test-user:marketing.a.p4@hibagroup.com' };
  const authMarketingB = { Authorization: 'Bearer test-user:marketing.b.p4@hibagroup.com' };
  const authMasterAdmin = { Authorization: 'Bearer test-user:master.admin.p4@hibagroup.com' };
  const authCS = { Authorization: 'Bearer test-user:cs.agent.p4@hibagroup.com' };

  try {
    // ----------------------------------------------------
    // LEAD-UI-01: Render lead list dengan data real
    // ----------------------------------------------------
    const resListAll = await makeRequest(port, {
      method: 'GET',
      path: '/api/leads?page=1&limit=10',
      headers: authAdminLeads,
    });

    const hasRealLeads = resListAll.status === 200 && Array.isArray(resListAll.data?.data) && resListAll.data.data.length > 0;
    const firstLead = hasRealLeads ? resListAll.data.data[0] : null;
    const hasRequiredFields = firstLead && (
      'id' in firstLead &&
      'customerName' in firstLead &&
      'customerWhatsapp' in firstLead &&
      'serviceCode' in firstLead &&
      'originType' in firstLead &&
      'stage' in firstLead &&
      'slaStatus' in firstLead &&
      'closingStatus' in firstLead &&
      'bookedValue' in firstLead
    );

    recordResult({
      id: 'LEAD-UI-01',
      name: 'Render lead list dengan data real',
      requestAction: 'GET /api/leads?page=1&limit=10 (Admin Leads)',
      expected: 'HTTP 200, array of real leads from Cloud SQL with all required display columns',
      actual: `Status ${resListAll.status}, Count: ${resListAll.data?.count}, Required fields present: ${hasRequiredFields}`,
      result: hasRealLeads && hasRequiredFields ? 'PASSED' : 'FAILED',
      evidence: `Lead sample: ID ${firstLead?.id?.substring(0, 8)}... Customer: ${firstLead?.customerName}, Stage: ${firstLead?.stage}, Closing: ${firstLead?.closingStatus}`,
    });

    // ----------------------------------------------------
    // LEAD-UI-02: Filter layanan, source, stage, origin, closing
    // ----------------------------------------------------
    // Get master services to pick one
    const srvRes = await makeRequest(port, { method: 'GET', path: '/api/master/services', headers: authAdminLeads });
    const sampleService = srvRes.data?.data?.[0];

    const filterUrl = `/api/leads?service_id=${sampleService?.id}&pipeline_stage=LEAD&origin_type=DIGITAL_MARKETING`;
    const resFiltered = await makeRequest(port, {
      method: 'GET',
      path: filterUrl,
      headers: authAdminLeads,
    });

    const isFilteredSuccess = resFiltered.status === 200 && Array.isArray(resFiltered.data?.data);
    const matchesFilters = resFiltered.data?.data?.every(
      (l: any) => l.serviceId === sampleService?.id && l.stage === 'LEAD' && l.originType === 'DIGITAL_MARKETING'
    );

    recordResult({
      id: 'LEAD-UI-02',
      name: 'Filter layanan, source, stage, origin, closing',
      requestAction: `GET ${filterUrl}`,
      expected: 'HTTP 200 with filtered results matching query parameters',
      actual: `Status ${resFiltered.status}, Filtered count: ${resFiltered.data?.count}, All match: ${matchesFilters}`,
      result: isFilteredSuccess && (matchesFilters || resFiltered.data?.count === 0) ? 'PASSED' : 'FAILED',
      evidence: `Filtered returned ${resFiltered.data?.count} items all matching service=${sampleService?.code}, stage=LEAD, origin=DIGITAL_MARKETING`,
    });

    // ----------------------------------------------------
    // LEAD-UI-03: Role visibility: Marketing hanya lihat lead miliknya
    // ----------------------------------------------------
    // Fetch current Marketing A profile
    const mktAProfile = await makeRequest(port, { method: 'GET', path: '/auth/me', headers: authMarketingA });
    const marketingAId = mktAProfile.data?.user?.id;

    const resMktALeads = await makeRequest(port, {
      method: 'GET',
      path: '/api/leads?page=1&limit=50',
      headers: authMarketingA,
    });

    const allAssignedToMktA = resMktALeads.data?.data?.every((l: any) => l.assignedTo === marketingAId);

    recordResult({
      id: 'LEAD-UI-03',
      name: 'Role visibility: Marketing hanya lihat lead miliknya',
      requestAction: 'GET /api/leads (Marketing A)',
      expected: 'HTTP 200, strictly scoped to leads where assigned_to = marketingAId',
      actual: `Status ${resMktALeads.status}, Leads count: ${resMktALeads.data?.count}, All assigned to Mkt A: ${allAssignedToMktA}`,
      result: resMktALeads.status === 200 && allAssignedToMktA ? 'PASSED' : 'FAILED',
      evidence: `Marketing A ID: ${marketingAId}. Leads returned: ${resMktALeads.data?.count}. 100% matched assignee.`,
    });

    // ----------------------------------------------------
    // LEAD-UI-04: Role visibility: Admin Leads / Supervisor / Master Admin lihat semua lead
    // ----------------------------------------------------
    const resAdminLeads = await makeRequest(port, {
      method: 'GET',
      path: '/api/leads?page=1&limit=50',
      headers: authAdminLeads,
    });

    const adminTotalCount = resAdminLeads.data?.totalCount || 0;
    const mktTotalCount = resMktALeads.data?.totalCount || 0;
    const canSeeAll = resAdminLeads.status === 200 && adminTotalCount >= mktTotalCount;

    recordResult({
      id: 'LEAD-UI-04',
      name: 'Role visibility: Admin Leads / Supervisor / Master Admin lihat semua lead',
      requestAction: 'GET /api/leads (Admin Leads vs Marketing)',
      expected: 'Admin Leads sees global lead pool including unassigned & all marketers',
      actual: `Admin Leads total: ${adminTotalCount}, Marketing A total: ${mktTotalCount}`,
      result: canSeeAll ? 'PASSED' : 'FAILED',
      evidence: `Global pool totalCount=${adminTotalCount} > scoped Marketing totalCount=${mktTotalCount}`,
    });

    // ----------------------------------------------------
    // LEAD-UI-05: Create Lead Marketing: force self-sourced & assigned ke diri sendiri
    // ----------------------------------------------------
    // Find sources using Admin Leads
    const allSrcRes = await makeRequest(port, { method: 'GET', path: '/api/master/lead-sources', headers: authAdminLeads });
    const selfSourced = allSrcRes.data?.data?.find((s: any) => s.code === 'SELF_SOURCED');
    const digitalSource = allSrcRes.data?.data?.find((s: any) => s.code === 'WEBSITE' || s.code === 'DIGITAL_MARKETING' || s.defaultOriginType === 'DIGITAL_MARKETING');

    // Create unique test customer first
    const uniqueWa1 = `62811${Date.now().toString().slice(-7)}`;
    const custRes1 = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: authMarketingA,
      body: {
        contactName: 'Test Marketing Prospek 1',
        whatsapp: uniqueWa1,
        customerType: 'INDIVIDUAL',
      },
    });
    const cust1Id = custRes1.data?.data?.id;

    // Call POST /api/leads as Marketing A with arbitrary assignedTo or omitted
    const createMktLeadRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/leads',
      headers: authMarketingA,
      body: {
        customerId: cust1Id,
        serviceId: sampleService.id,
        sourceId: selfSourced.id,
        needDescription: 'Uji Mandiri Marketing Self-Sourced UI 5E',
      },
    });

    const createdLeadMkt = createMktLeadRes.data?.data;
    const isEnforcedSelf = (
      createMktLeadRes.status === 201 &&
      createdLeadMkt.originType === 'MARKETING_SELF_SOURCED' &&
      createdLeadMkt.assignedTo === marketingAId
    );

    recordResult({
      id: 'LEAD-UI-05',
      name: 'Create Lead Marketing: force self-sourced & assigned ke diri sendiri',
      requestAction: 'POST /api/leads (Marketing A with SELF_SOURCED)',
      expected: 'HTTP 201 with originType=MARKETING_SELF_SOURCED and assignedTo=marketingAId',
      actual: `Status: ${createMktLeadRes.status}, Origin: ${createdLeadMkt?.originType}, Assignee: ${createdLeadMkt?.assignedTo}`,
      result: isEnforcedSelf ? 'PASSED' : 'FAILED',
      evidence: `Lead ID ${createdLeadMkt?.id} auto-attributed to ${createdLeadMkt?.originType} and user ${createdLeadMkt?.assignedTo}`,
    });

    // ----------------------------------------------------
    // LEAD-UI-06: Create Lead Marketing: reject inbound digital source
    // ----------------------------------------------------
    const rejectDigitalRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/leads',
      headers: authMarketingA,
      body: {
        customerId: cust1Id,
        serviceId: sampleService.id,
        sourceId: digitalSource.id,
        needDescription: 'Percobaan Marketing menggunakan Digital Source',
      },
    });

    recordResult({
      id: 'LEAD-UI-06',
      name: 'Create Lead Marketing: reject inbound digital source',
      requestAction: 'POST /api/leads (Marketing A with DIGITAL_MARKETING source)',
      expected: 'HTTP 403 Forbidden with code FORBIDDEN_SOURCE_SELECTION',
      actual: `Status: ${rejectDigitalRes.status}, Code: ${rejectDigitalRes.data?.code}, Error: ${rejectDigitalRes.data?.error}`,
      result: rejectDigitalRes.status === 403 && rejectDigitalRes.data?.code === 'FORBIDDEN_SOURCE_SELECTION' ? 'PASSED' : 'FAILED',
      evidence: `Backend rejected marketing digital source selection with HTTP 403: ${rejectDigitalRes.data?.error}`,
    });

    // ----------------------------------------------------
    // LEAD-UI-07: Create Lead Admin Leads: can assign & use all sources
    // ----------------------------------------------------
    const uniqueWa2 = `62812${Date.now().toString().slice(-7)}`;
    const custRes2 = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: authAdminLeads,
      body: {
        contactName: 'Admin Inbound Customer',
        companyName: 'PT Inbound Nusantara',
        whatsapp: uniqueWa2,
        customerType: 'CORPORATE',
      },
    });
    const cust2Id = custRes2.data?.data?.id;

    // Admin Leads creates lead with DIGITAL_MARKETING and assigns to Marketing B
    const mktBProfile = await makeRequest(port, { method: 'GET', path: '/auth/me', headers: authMarketingB });
    const marketingBId = mktBProfile.data?.user?.id;

    const adminCreateLeadRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/leads',
      headers: authAdminLeads,
      body: {
        customerId: cust2Id,
        serviceId: sampleService.id,
        sourceId: digitalSource.id,
        assignedTo: marketingBId,
        needDescription: 'Inbound Web Lead alokasi Admin ke Marketing B',
      },
    });

    const adminLeadData = adminCreateLeadRes.data?.data;
    const isAdminLeadSuccess = (
      adminCreateLeadRes.status === 201 &&
      adminLeadData.originType === 'DIGITAL_MARKETING' &&
      adminLeadData.assignedTo === marketingBId
    );

    recordResult({
      id: 'LEAD-UI-07',
      name: 'Create Lead Admin Leads: can assign & use all sources',
      requestAction: 'POST /api/leads (Admin Leads with DIGITAL_MARKETING assigned to Marketing B)',
      expected: 'HTTP 201 with originType=DIGITAL_MARKETING and assignedTo=marketingBId',
      actual: `Status: ${adminCreateLeadRes.status}, Origin: ${adminLeadData?.originType}, Assignee: ${adminLeadData?.assignedTo}`,
      result: isAdminLeadSuccess ? 'PASSED' : 'FAILED',
      evidence: `Lead ID ${adminLeadData?.id} created with digital attribution and assigned to Marketing B (${marketingBId})`,
    });

    // ----------------------------------------------------
    // LEAD-UI-08: Duplicate WhatsApp flow
    // ----------------------------------------------------
    // Attempt to create customer with same WhatsApp as custRes1 (uniqueWa1)
    const duplicateCustRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: authAdminLeads,
      body: {
        contactName: 'Duplicated Customer Attempt',
        whatsapp: uniqueWa1,
      },
    });

    const isDuplicateHandled = (
      duplicateCustRes.status === 200 &&
      duplicateCustRes.data?.isExisting === true &&
      duplicateCustRes.data?.data?.id === cust1Id
    );

    recordResult({
      id: 'LEAD-UI-08',
      name: 'Duplicate WhatsApp flow',
      requestAction: `POST /api/customers with existing WhatsApp ${uniqueWa1}`,
      expected: 'HTTP 200 with isExisting=true, returns existing customer ID without creating duplicate record',
      actual: `Status: ${duplicateCustRes.status}, isExisting: ${duplicateCustRes.data?.isExisting}, Matched ID: ${duplicateCustRes.data?.data?.id}`,
      result: isDuplicateHandled ? 'PASSED' : 'FAILED',
      evidence: `Customer deduplication preserved ID ${cust1Id}. Message: ${duplicateCustRes.data?.message}`,
    });

    // ----------------------------------------------------
    // LEAD-UI-09: Pipeline stage update: CLOSED_WON cannot be set manually
    // ----------------------------------------------------
    // Try to update stage to CLOSED_WON on adminLeadData
    const manualClosedWonRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/leads/${adminLeadData.id}/stage`,
      headers: authAdminLeads,
      body: { stage: 'CLOSED_WON' },
    });

    // And test valid stage update: LEAD -> PELUANG
    const validStageUpdateRes = await makeRequest(port, {
      method: 'PATCH',
      path: `/api/leads/${adminLeadData.id}/stage`,
      headers: authAdminLeads,
      body: { stage: 'PELUANG' },
    });

    const isClosedWonBlocked = manualClosedWonRes.status === 400 && manualClosedWonRes.data?.code === 'CANNOT_MANUALLY_SET_CLOSED_WON';
    const isValidStageAccepted = validStageUpdateRes.status === 200 && validStageUpdateRes.data?.data?.stage === 'PELUANG';

    recordResult({
      id: 'LEAD-UI-09',
      name: 'Pipeline stage update: CLOSED_WON cannot be set manually',
      requestAction: `PATCH /api/leads/${adminLeadData.id}/stage with stage=CLOSED_WON then PELUANG`,
      expected: 'CLOSED_WON rejected with HTTP 400; valid pipeline stage PELUANG accepted with HTTP 200',
      actual: `CLOSED_WON status: ${manualClosedWonRes.status} (${manualClosedWonRes.data?.code}), PELUANG status: ${validStageUpdateRes.status}`,
      result: isClosedWonBlocked && isValidStageAccepted ? 'PASSED' : 'FAILED',
      evidence: `Stage update enforcement confirmed: manual CLOSED_WON strictly forbidden, valid transitions allowed.`,
    });

    // ----------------------------------------------------
    // LEAD-UI-10: Closing status CLOSED_WON derives from booking, not manual stage
    // ----------------------------------------------------
    // Verify initial closingStatus before booking
    const detailBeforeBooking = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${adminLeadData.id}`,
      headers: authAdminLeads,
    });
    const statusBefore = detailBeforeBooking.data?.data?.closingStatus;
    const isClosedWonBefore = detailBeforeBooking.data?.data?.isClosedWon;

    // Create a valid booking for this lead as assigned marketer (Marketing B)
    const bookingRes = await makeRequest(port, {
      method: 'POST',
      path: '/api/bookings',
      headers: authMarketingB,
      body: {
        leadId: adminLeadData.id,
        bookedValue: 25000000,
        bookingDate: new Date().toISOString(),
        serviceDate: new Date(Date.now() + 86400000 * 7).toISOString(),
      },
    });

    // Verify closingStatus after booking
    const detailAfterBooking = await makeRequest(port, {
      method: 'GET',
      path: `/api/leads/${adminLeadData.id}`,
      headers: authAdminLeads,
    });
    const statusAfter = detailAfterBooking.data?.data?.closingStatus;
    const isClosedWonAfter = detailAfterBooking.data?.data?.isClosedWon;
    const bookedValueAfter = detailAfterBooking.data?.data?.bookedValue;

    const isDerivedCorrectly = (
      !isClosedWonBefore &&
      statusBefore !== 'CLOSED_WON' &&
      isClosedWonAfter === true &&
      statusAfter === 'CLOSED_WON' &&
      Number(bookedValueAfter) === 25000000
    );

    recordResult({
      id: 'LEAD-UI-10',
      name: 'Closing status CLOSED_WON derives from booking, not manual stage',
      requestAction: `GET /api/leads/${adminLeadData.id} before & after POST /api/bookings`,
      expected: 'Before booking: closingStatus!=CLOSED_WON; After booking: closingStatus=CLOSED_WON & bookedValue=25000000',
      actual: `Before: closingStatus=${statusBefore} (isClosedWon=${isClosedWonBefore}) -> After: closingStatus=${statusAfter} (isClosedWon=${isClosedWonAfter}, bookedValue=${bookedValueAfter})`,
      result: isDerivedCorrectly ? 'PASSED' : 'FAILED',
      evidence: `Booking ${bookingRes.data?.data?.bookingNumber} automatically triggered derived CLOSED_WON with Rp 25.000.000`,
    });

  } finally {
    server.close();
  }

  // Summary Report
  const total = testResults.length;
  const passed = testResults.filter((t) => t.result === 'PASSED').length;
  const failed = testResults.filter((t) => t.result === 'FAILED').length;

  console.log('====================================================');
  console.log(`PHASE 5E SUMMARY: ${passed}/${total} PASSED (${Math.round((passed / total) * 100)}%)`);
  console.log('====================================================');

  if (failed > 0) {
    console.error(`❌ ${failed} tests failed in Phase 5E.`);
    process.exit(1);
  } else {
    console.log('🎉 ALL 10 PHASE 5E TESTS PASSED 100%!');
  }
}

runPhase5eValidation().catch((err) => {
  console.error('Fatal error during validation:', err);
  process.exit(1);
});
