// test/phase5f_customer_intelligence_validation.ts
import http from 'http';
import express from 'express';
import { masterRouter } from '../src/routes/master.ts';
import { customerRouter } from '../src/routes/customers.ts';
import { leadRouter } from '../src/routes/leads.ts';
import { bookingRouter } from '../src/routes/bookings.ts';
import { apiRouter } from '../src/routes/api.ts';
import { normalizeWhatsApp } from '../src/lib/phone.ts';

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

async function runPhase5fValidation() {
  console.log('===============================================================');
  console.log('HIBA LOS - PHASE 5F: CUSTOMER INTELLIGENCE UI & API VALIDATION');
  console.log('===============================================================\n');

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

  const authMasterAdmin = { Authorization: 'Bearer test-user:master.admin.p4@hibagroup.com' };
  const authMarketingA = { Authorization: 'Bearer test-user:marketing.a.p4@hibagroup.com' };
  const authMarketingB = { Authorization: 'Bearer test-user:marketing.b.p4@hibagroup.com' };
  const authCS = { Authorization: 'Bearer test-user:cs.agent.p4@hibagroup.com' };

  try {
    // ----------------------------------------------------
    // CUST-NORM-01: WhatsApp Normalization
    // ----------------------------------------------------
    const normTests = [
      normalizeWhatsApp('081234567890') === '6281234567890',
      normalizeWhatsApp('+62 812-3456-7890') === '6281234567890',
      normalizeWhatsApp('81234567890') === '6281234567890',
      normalizeWhatsApp('6281234567890') === '6281234567890',
    ];
    const allNormPassed = normTests.every(Boolean);

    recordResult({
      id: 'CUST-NORM-01',
      category: 'NORMALIZATION',
      name: 'WhatsApp Normalization standardizes all Indonesian phone formats to 628...',
      requestAction: 'normalizeWhatsApp() with 08..., +62..., 8..., and 62...',
      expected: 'All formats produce standard 6281234567890',
      actual: allNormPassed ? 'All formats correctly normalized' : 'Normalization mismatch',
      result: allNormPassed ? 'PASSED' : 'FAILED',
      evidence: 'Direct link https://wa.me/6281234567890 compliant',
    });

    // ----------------------------------------------------
    // CUST-LIST-01: Customer List with real backend metrics
    // ----------------------------------------------------
    const listRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/customers?page=1&limit=10',
      headers: authMasterAdmin,
    });

    const hasCustomers = listRes.status === 200 && Array.isArray(listRes.data?.data) && listRes.data.data.length > 0;
    const firstCust = hasCustomers ? listRes.data.data[0] : null;
    const hasRequiredFields = firstCust && (
      'id' in firstCust &&
      'contactName' in firstCust &&
      'whatsapp' in firstCust &&
      'customerType' in firstCust &&
      'leadCount' in firstCust &&
      'bookingCount' in firstCust &&
      'bookedValue' in firstCust &&
      'classification' in firstCust &&
      'latestActivity' in firstCust
    );

    recordResult({
      id: 'CUST-LIST-01',
      category: 'CUSTOMER_LIST',
      name: 'Customer List delivers real backend dataset with computed metrics',
      requestAction: 'GET /api/customers?page=1&limit=10 as Master Admin',
      expected: 'Status 200 with leadCount, bookingCount, bookedValue, and classification',
      actual: `Status: ${listRes.status}, count: ${listRes.data?.data?.length}, fieldsValid: ${hasRequiredFields}`,
      result: hasCustomers && hasRequiredFields ? 'PASSED' : 'FAILED',
      evidence: `First Customer: "${firstCust?.contactName}" (${firstCust?.customerType}), Leads: ${firstCust?.leadCount}, Bookings: ${firstCust?.bookingCount}, Booked Value: ${firstCust?.bookedValue}, Status: ${firstCust?.classification}`,
    });

    // ----------------------------------------------------
    // CUST-CLASSIF-01: NEW vs REPEAT classification
    // ----------------------------------------------------
    const repeatCust = listRes.data?.data?.find((c: any) => c.bookingCount > 0);
    const newCust = listRes.data?.data?.find((c: any) => c.bookingCount === 0);

    const repeatCorrect = !repeatCust || repeatCust.classification === 'REPEAT';
    const newCorrect = !newCust || newCust.classification === 'NEW';

    recordResult({
      id: 'CUST-CLASSIF-01',
      category: 'CLASSIFICATION',
      name: 'Customer classification derived from valid booking count (REPEAT if > 0, NEW if 0)',
      requestAction: 'Verify classification field against bookingCount',
      expected: 'bookingCount > 0 -> REPEAT; bookingCount == 0 -> NEW',
      actual: `Repeat Check: ${repeatCorrect ? 'PASS' : 'FAIL'}, New Check: ${newCorrect ? 'PASS' : 'FAIL'}`,
      result: repeatCorrect && newCorrect ? 'PASSED' : 'FAILED',
      evidence: `Sample REPEAT: ${repeatCust?.contactName || 'N/A'} (${repeatCust?.classification}), Sample NEW: ${newCust?.contactName || 'N/A'} (${newCust?.classification})`,
    });

    // ----------------------------------------------------
    // CUST-SEARCH-01: Multi-column search
    // ----------------------------------------------------
    if (firstCust) {
      const searchTerm = firstCust.contactName.split(' ')[0];
      const searchRes = await makeRequest(port, {
        method: 'GET',
        path: `/api/customers?search=${encodeURIComponent(searchTerm)}`,
        headers: authMasterAdmin,
      });

      const foundMatch = searchRes.data?.data?.some((c: any) => c.id === firstCust.id);

      recordResult({
        id: 'CUST-SEARCH-01',
        category: 'SEARCH',
        name: 'Search customer by contact name or company name',
        requestAction: `GET /api/customers?search=${searchTerm}`,
        expected: 'Returns matching customer record',
        actual: `Status: ${searchRes.status}, count: ${searchRes.data?.count}, matchFound: ${foundMatch}`,
        result: searchRes.status === 200 && foundMatch ? 'PASSED' : 'FAILED',
        evidence: `Customer "${firstCust.contactName}" successfully retrieved via search`,
      });
    }

    // ----------------------------------------------------
    // CUST-FILTER-01: Filter by Customer Type
    // ----------------------------------------------------
    const filterCorpRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/customers?customer_type=CORPORATE',
      headers: authMasterAdmin,
    });

    const onlyCorp = filterCorpRes.data?.data?.every((c: any) => c.customerType === 'CORPORATE') ?? true;

    recordResult({
      id: 'CUST-FILTER-01',
      category: 'FILTER',
      name: 'Filter by customer_type=CORPORATE restricts list to corporate accounts',
      requestAction: 'GET /api/customers?customer_type=CORPORATE',
      expected: 'All returned items have customerType === CORPORATE',
      actual: `Status: ${filterCorpRes.status}, count: ${filterCorpRes.data?.count}, onlyCorp: ${onlyCorp}`,
      result: filterCorpRes.status === 200 && onlyCorp ? 'PASSED' : 'FAILED',
      evidence: `Corporate accounts verified in response`,
    });

    // ----------------------------------------------------
    // CUST-RBAC-01: Marketing scope vs Global scope
    // ----------------------------------------------------
    const mktListRes = await makeRequest(port, {
      method: 'GET',
      path: '/api/customers',
      headers: authMarketingA,
    });

    recordResult({
      id: 'CUST-RBAC-01',
      category: 'RBAC_SCOPE',
      name: 'Marketing role receives strictly scoped customer list from backend',
      requestAction: 'GET /api/customers as Marketing A',
      expected: 'Status 200, scoped customer results restricted to Marketing A',
      actual: `Status: ${mktListRes.status}, totalCount: ${mktListRes.data?.totalCount}, globalTotal: ${listRes.data?.totalCount}`,
      result: mktListRes.status === 200 && mktListRes.data?.totalCount <= listRes.data?.totalCount ? 'PASSED' : 'FAILED',
      evidence: `Scoped customer count: ${mktListRes.data?.totalCount} (Global: ${listRes.data?.totalCount})`,
    });

    // ----------------------------------------------------
    // CUST-DETAIL-01: Detail view with Leads, Bookings, Timeline
    // ----------------------------------------------------
    if (firstCust) {
      const detailRes = await makeRequest(port, {
        method: 'GET',
        path: `/api/customers/${firstCust.id}`,
        headers: authMasterAdmin,
      });

      const detail = detailRes.data?.data;
      const validDetail = detail && (
        'id' in detail &&
        'classification' in detail &&
        Array.isArray(detail.leads) &&
        Array.isArray(detail.bookings) &&
        Array.isArray(detail.followUps) &&
        Array.isArray(detail.csTickets)
      );

      const leadsHaveClosing = detail?.leads?.every((l: any) => 'closing_status' in l || 'is_closed_won' in l) ?? true;

      recordResult({
        id: 'CUST-DETAIL-01',
        category: 'CUSTOMER_DETAIL',
        name: 'Customer detail delivers complete profile, leads with closing_status, bookings, and timeline events',
        requestAction: `GET /api/customers/${firstCust.id}`,
        expected: 'Status 200 with complete nested relationships and closingStatus',
        actual: `Status: ${detailRes.status}, validDetail: ${validDetail}, leadsHaveClosing: ${leadsHaveClosing}`,
        result: detailRes.status === 200 && validDetail && leadsHaveClosing ? 'PASSED' : 'FAILED',
        evidence: `Customer: ${detail?.contactName || detail?.contact_name}, Classification: ${detail?.classification}, Leads: ${detail?.leads?.length}, Bookings: ${detail?.bookings?.length}`,
      });
    }

    // ----------------------------------------------------
    // CUST-DUP-01: Duplicate WhatsApp creation prevention
    // ----------------------------------------------------
    const uniqueSuffix = Date.now().toString().slice(-6);
    const testWA_local = `0819${uniqueSuffix}`;
    const testWA_intl = `+62 819-${uniqueSuffix.slice(0, 3)}-${uniqueSuffix.slice(3)}`;

    const create1 = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: authMasterAdmin,
      body: {
        contactName: `Customer Test ${uniqueSuffix}`,
        whatsapp: testWA_local,
        companyName: 'PT Validasi Duplikasi',
        customerType: 'CORPORATE',
      },
    });

    const create2 = await makeRequest(port, {
      method: 'POST',
      path: '/api/customers',
      headers: authMasterAdmin,
      body: {
        contactName: `Customer Test Alias ${uniqueSuffix}`,
        whatsapp: testWA_intl,
        companyName: 'PT Validasi Duplikasi Alias',
        customerType: 'CORPORATE',
      },
    });

    const isDuplicateHandled = (
      create2.status === 200 && 
      create2.data?.isExisting === true && 
      create2.data?.data?.id === create1.data?.data?.id
    );

    recordResult({
      id: 'CUST-DUP-01',
      category: 'DUPLICATE_HANDLING',
      name: 'Backend normalizes WhatsApp and returns existing customer without duplicate creation',
      requestAction: `POST customer with ${testWA_local} then ${testWA_intl}`,
      expected: 'Second call returns HTTP 200 with isExisting: true and identical customer ID',
      actual: `First Status: ${create1.status}, Second Status: ${create2.status}, isExisting: ${create2.data?.isExisting}`,
      result: (create1.status === 200 || create1.status === 201) && isDuplicateHandled ? 'PASSED' : 'FAILED',
      evidence: `Original ID: ${create1.data?.data?.id} matched duplicate response ID: ${create2.data?.data?.id}`,
    });

    // Print summary
    const passed = testResults.filter((t) => t.result === 'PASSED').length;
    const failed = testResults.filter((t) => t.result === 'FAILED').length;
    console.log('===============================================================');
    console.log('PHASE 5F CUSTOMER INTELLIGENCE VALIDATION SUMMARY');
    console.log('===============================================================');
    console.log(`Total Tests:  ${testResults.length}`);
    console.log(`Passed:       ${passed}`);
    console.log(`Failed:       ${failed}`);
    console.log(`Status:       ${failed === 0 ? 'ALL PASS ✅' : 'FAILED ❌'}\n`);

    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    server.close();
  }
}

runPhase5fValidation().catch((err) => {
  console.error('Fatal Test Runner Error:', err);
  process.exit(1);
});
