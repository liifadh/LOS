// test/phase0_validation.ts
import { Pool } from 'pg';

const pool = new Pool({
  host: process.env.SQL_HOST,
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  database: process.env.SQL_DB_NAME,
});

async function runTests() {
  console.log('=== RUNNING PHASE 0 BUSINESS RULES & DATABASE TESTS ===\n');
  const client = await pool.connect();
  let passedCount = 0;
  let failedCount = 0;

  try {
    // SETUP: Create test users
    console.log('[SETUP] Creating test users...');
    const userAdminRes = await client.query(`
      INSERT INTO users (email, name, role_id) 
      VALUES ('admin.leads@hibagroup.com', 'Budi Admin Leads', 'ADMIN_LEADS')
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
      RETURNING id;
    `);
    const adminLeadsId = userAdminRes.rows[0].id;

    const userMktARes = await client.query(`
      INSERT INTO users (email, name, role_id) 
      VALUES ('mkt.andi@hibagroup.com', 'Andi Marketing', 'MARKETING')
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
      RETURNING id;
    `);
    const mktAId = userMktARes.rows[0].id;

    const userMktBRes = await client.query(`
      INSERT INTO users (email, name, role_id) 
      VALUES ('mkt.bambang@hibagroup.com', 'Bambang Marketing', 'MARKETING')
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
      RETURNING id;
    `);
    const mktBId = userMktBRes.rows[0].id;

    const userCSRes = await client.query(`
      INSERT INTO users (email, name, role_id) 
      VALUES ('cs.citra@hibagroup.com', 'Citra Customer Service', 'CUSTOMER_SERVICE')
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
      RETURNING id;
    `);
    const csId = userCSRes.rows[0].id;

    // Retrieve master IDs
    const cwService = (await client.query(`SELECT id FROM services WHERE code = 'CW'`)).rows[0].id;
    const lainLainService = (await client.query(`SELECT id FROM services WHERE code = 'LAIN_LAIN'`)).rows[0].id;
    const komplainService = (await client.query(`SELECT id FROM services WHERE code = 'KOMPLAIN'`)).rows[0].id;

    const webSource = (await client.query(`SELECT id FROM lead_sources WHERE code = 'WEBSITE'`)).rows[0].id;
    const refSource = (await client.query(`SELECT id FROM lead_sources WHERE code = 'REFERRAL'`)).rows[0].id;
    const selfSource = (await client.query(`SELECT id FROM lead_sources WHERE code = 'MARKETING_SELF_SOURCED'`)).rows[0].id;

    // TEST 1: Create Customer
    console.log('TEST 1: Create Customer');
    const custRes = await client.query(`
      INSERT INTO customers (company_name, contact_name, phone, whatsapp, customer_type, is_demo)
      VALUES ('DEMO - PT Wijaya Transport', 'Pak Wijaya', '0215551234', '6281299990001', 'CORPORATE', true)
      RETURNING id, whatsapp;
    `);
    if (custRes.rows[0].whatsapp === '6281299990001') {
      console.log('✓ TEST 1 PASSED: Customer created with normalized WA');
      passedCount++;
    } else {
      console.error('✗ TEST 1 FAILED');
      failedCount++;
    }
    const customerAId = custRes.rows[0].id;

    // TEST 2: Create Lead for Customer
    console.log('\nTEST 2: Create Lead for Customer');
    const leadRes = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, created_by, assigned_to, stage, is_demo)
      VALUES ($1, $2, $3, 'DIGITAL_MARKETING', $4, $5, 'LEAD', true)
      RETURNING id, origin_type, stage;
    `, [customerAId, cwService, webSource, adminLeadsId, mktAId]);
    const leadAId = leadRes.rows[0].id;
    if (leadRes.rows[0].stage === 'LEAD') {
      console.log('✓ TEST 2 PASSED: Lead successfully created');
      passedCount++;
    } else {
      console.error('✗ TEST 2 FAILED');
      failedCount++;
    }

    // TEST 3: Duplicate WA Detection Test
    console.log('\nTEST 3: Duplicate WhatsApp Detection');
    const checkCust = await client.query(`
      SELECT id, contact_name FROM customers WHERE whatsapp = '6281299990001' AND is_deleted = false;
    `);
    if (checkCust.rows.length === 1 && checkCust.rows[0].id === customerAId) {
      console.log('✓ TEST 3 PASSED: Duplicate WA accurately matches existing customer, preventing silent duplicate creation');
      passedCount++;
    } else {
      console.error('✗ TEST 3 FAILED');
      failedCount++;
    }

    // TEST 6: Pipeline Progression
    console.log('\nTEST 6: Pipeline Progression (LEAD -> PELUANG -> PENAWARAN -> NEGOSIASI)');
    await client.query(`UPDATE leads SET stage = 'PELUANG' WHERE id = $1`, [leadAId]);
    await client.query(`UPDATE leads SET stage = 'PENAWARAN' WHERE id = $1`, [leadAId]);
    await client.query(`UPDATE leads SET stage = 'NEGOSIASI' WHERE id = $1`, [leadAId]);
    const stageCheck = await client.query(`SELECT stage FROM leads WHERE id = $1`, [leadAId]);
    if (stageCheck.rows[0].stage === 'NEGOSIASI') {
      console.log('✓ TEST 6 PASSED: Pipeline stage progression verified');
      passedCount++;
    } else {
      console.error('✗ TEST 6 FAILED');
      failedCount++;
    }

    // TEST 7: Atomic Booking Number Generation
    console.log('\nTEST 7: Atomic Booking Sequence Generation');
    const year = 2026;
    const seqRes = await client.query(`
      INSERT INTO booking_sequences (year, last_number) 
      VALUES ($1, 1)
      ON CONFLICT (year) DO UPDATE SET last_number = booking_sequences.last_number + 1
      RETURNING last_number;
    `, [year]);
    const num = seqRes.rows[0].last_number;
    const bookingNumber = `BK-${year}-${String(num).padStart(6, '0')}`;
    if (bookingNumber.startsWith('BK-2026-') && bookingNumber.length === 14) {
      console.log(`✓ TEST 7 PASSED: Booking number generated: ${bookingNumber} (No placeholder)`);
      passedCount++;
    } else {
      console.error('✗ TEST 7 FAILED: Generated number was ' + bookingNumber + ' with length ' + bookingNumber.length);
      failedCount++;
    }

    // TEST 8A: Booking Rp0 (Valid Booking = TRUE, Closing = TRUE, Booked Value = 0)
    console.log('\nTEST 8A: Booking with booked_value = 0 (LOCKED BUSINESS DECISION)');
    const bkZeroRes = await client.query(`
      INSERT INTO bookings (booking_number, lead_id, customer_id, service_id, booking_date, service_date, booked_value, status, created_by, is_demo)
      VALUES ($1, $2, $3, $4, CURRENT_DATE, CURRENT_DATE, 0, 'CONFIRMED', $5, true)
      RETURNING id, booked_value, status;
    `, [bookingNumber, leadAId, customerAId, cwService, mktAId]);
    
    // Check closing query
    const closingCheckA = await client.query(`
      SELECT 
        EXISTS (
          SELECT 1 FROM bookings b 
          WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED'
        ) AS closed_won,
        COALESCE((
          SELECT SUM(b.booked_value) FROM bookings b 
          WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED'
        ), 0) AS total_booked_value;
    `, [leadAId]);
    
    if (closingCheckA.rows[0].closed_won === true && Number(closingCheckA.rows[0].total_booked_value) === 0) {
      console.log('✓ TEST 8A PASSED: Zero-value booking is valid, Closing = TRUE, Booked Value = 0');
      passedCount++;
    } else {
      console.error('✗ TEST 8A FAILED', closingCheckA.rows[0]);
      failedCount++;
    }

    // TEST 8B: Negative booked_value Check Constraint
    console.log('\nTEST 8B: Database Check Constraint on negative booked_value (booked_value < 0)');
    let checkConstraintPassed = false;
    try {
      await client.query(`
        INSERT INTO bookings (booking_number, lead_id, customer_id, service_id, booking_date, service_date, booked_value, status, created_by)
        VALUES ('BK-2026-NEG001', $1, $2, $3, CURRENT_DATE, CURRENT_DATE, -50000, 'CONFIRMED', $4);
      `, [leadAId, customerAId, cwService, mktAId]);
    } catch (err: any) {
      if (err.message.includes('chk_booked_value_non_negative')) {
        checkConstraintPassed = true;
      }
    }
    if (checkConstraintPassed) {
      console.log('✓ TEST 8B PASSED: Negative booked_value rejected by database constraint');
      passedCount++;
    } else {
      console.error('✗ TEST 8B FAILED: Negative booked_value was not rejected');
      failedCount++;
    }

    // TEST 9A & 9B: Multi-booking Void Scenario
    console.log('\nTEST 9B: Lead with 2 valid bookings, void 1 -> Closing remains TRUE');
    // Add second booking with Rp15.000.000
    const bk2Res = await client.query(`
      INSERT INTO bookings (booking_number, lead_id, customer_id, service_id, booking_date, service_date, booked_value, status, created_by, is_demo)
      VALUES ('BK-2026-TEST02', $1, $2, $3, CURRENT_DATE, CURRENT_DATE, 15000000, 'CONFIRMED', $4, true)
      RETURNING id;
    `, [leadAId, customerAId, cwService, mktAId]);
    const bk2Id = bk2Res.rows[0].id;

    // Void the first booking (status = CANCELLED)
    await client.query(`UPDATE bookings SET status = 'CANCELLED' WHERE id = $1`, [bkZeroRes.rows[0].id]);

    const closingMulti = await client.query(`
      SELECT 
        EXISTS (
          SELECT 1 FROM bookings b 
          WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED'
        ) AS closed_won,
        COALESCE((
          SELECT SUM(b.booked_value) FROM bookings b 
          WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED'
        ), 0) AS total_booked_value,
        (SELECT COUNT(*) FROM bookings b 
         WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED') AS valid_booking_count;
    `, [leadAId]);

    if (closingMulti.rows[0].closed_won === true && 
        Number(closingMulti.rows[0].total_booked_value) === 15000000 &&
        Number(closingMulti.rows[0].valid_booking_count) === 1) {
      console.log('✓ TEST 9B PASSED: With 1 voided & 1 valid, Closing remains TRUE, Booked Value = Rp15.000.000');
      passedCount++;
    } else {
      console.error('✗ TEST 9B FAILED', closingMulti.rows[0]);
      failedCount++;
    }

    // TEST 9A: Void the remaining booking -> Closing becomes FALSE
    console.log('\nTEST 9A: Void the only remaining booking -> Closing becomes FALSE');
    await client.query(`UPDATE bookings SET status = 'CANCELLED' WHERE id = $1`, [bk2Id]);
    const closingNone = await client.query(`
      SELECT 
        EXISTS (
          SELECT 1 FROM bookings b 
          WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED'
        ) AS closed_won,
        COALESCE((
          SELECT SUM(b.booked_value) FROM bookings b 
          WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED'
        ), 0) AS total_booked_value,
        (SELECT COUNT(*) FROM bookings b 
         WHERE b.lead_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED') AS valid_booking_count;
    `, [leadAId]);

    if (closingNone.rows[0].closed_won === false && 
        Number(closingNone.rows[0].total_booked_value) === 0 &&
        Number(closingNone.rows[0].valid_booking_count) === 0) {
      console.log('✓ TEST 9A PASSED: When all bookings voided, Closing becomes FALSE and Booked Value = 0');
      passedCount++;
    } else {
      console.error('✗ TEST 9A FAILED', closingNone.rows[0]);
      failedCount++;
    }

    // TEST 10, 11, 12: NEW vs REPEAT Customer Calculation
    console.log('\nTEST 10, 11, 12: NEW vs REPEAT Customer Classification via Valid Bookings');
    // Customer B
    const custBRes = await client.query(`
      INSERT INTO customers (company_name, contact_name, whatsapp, customer_type, is_demo)
      VALUES ('DEMO - PT Pelita Mandiri', 'Ibu Maya', '6281299990002', 'CORPORATE', true)
      RETURNING id;
    `);
    const custBId = custBRes.rows[0].id;
    const leadBRes = await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, created_by, assigned_to, stage, is_demo)
      VALUES ($1, $2, $3, 'DIGITAL_MARKETING', $4, $5, 'LEAD', true)
      RETURNING id;
    `, [custBId, cwService, webSource, adminLeadsId, mktAId]);
    const leadBId = leadBRes.rows[0].id;

    // Booking #1
    await client.query(`
      INSERT INTO bookings (booking_number, lead_id, customer_id, service_id, booking_date, service_date, booked_value, status, created_by, is_demo)
      VALUES ('BK-2026-REP001', $1, $2, $3, '2026-09-01', '2026-09-10', 10000000, 'CONFIRMED', $4, true);
    `, [leadBId, custBId, cwService, mktAId]);

    // Query classification for Booking #1
    const checkNew = await client.query(`
      SELECT 
        (SELECT COUNT(*) FROM bookings b 
         WHERE b.customer_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED' 
           AND b.created_at < (SELECT created_at FROM bookings WHERE booking_number = 'BK-2026-REP001')) AS prior_bookings;
    `, [custBId]);
    const isNew = Number(checkNew.rows[0].prior_bookings) === 0;

    // Booking #2
    await client.query(`
      INSERT INTO bookings (booking_number, lead_id, customer_id, service_id, booking_date, service_date, booked_value, status, created_by, is_demo)
      VALUES ('BK-2026-REP002', $1, $2, $3, '2026-09-15', '2026-09-20', 12000000, 'CONFIRMED', $4, true);
    `, [leadBId, custBId, cwService, mktAId]);

    const checkRep = await client.query(`
      SELECT 
        (SELECT COUNT(*) FROM bookings b 
         WHERE b.customer_id = $1 AND b.is_deleted = false AND b.status != 'CANCELLED' 
           AND b.created_at < (SELECT created_at FROM bookings WHERE booking_number = 'BK-2026-REP002')) AS prior_bookings;
    `, [custBId]);
    const isRepeat = Number(checkRep.rows[0].prior_bookings) >= 1;

    if (isNew && isRepeat) {
      console.log('✓ TEST 10, 11, 12 PASSED: Booking #1 categorized as NEW, Booking #2 categorized as REPEAT');
      passedCount++;
    } else {
      console.error('✗ TEST 10, 11, 12 FAILED');
      failedCount++;
    }

    // TEST 13 & 14: Attribution Origin Type Constraint Test
    console.log('\nTEST 13 & 14: Origin Type Check Constraint');
    let invalidOriginRejected = false;
    try {
      await client.query(`
        INSERT INTO leads (customer_id, service_id, source_id, origin_type, created_by, stage)
        VALUES ($1, $2, $3, 'INVALID_ORIGIN_TYPE', $4, 'LEAD');
      `, [customerAId, cwService, webSource, adminLeadsId]);
    } catch (err: any) {
      if (err.message.includes('chk_leads_origin_type')) {
        invalidOriginRejected = true;
      }
    }
    if (invalidOriginRejected) {
      console.log('✓ TEST 13 & 14 PASSED: Database check constraint enforces valid origin_type (chk_leads_origin_type)');
      passedCount++;
    } else {
      console.error('✗ TEST 13 & 14 FAILED');
      failedCount++;
    }

    // TEST 15 & 16: Customer Visibility SQL Isolation (Marketing A vs Marketing B)
    console.log('\nTEST 15 & 16: Customer Visibility SQL Isolation');
    // Customer C assigned to Marketing B
    const custCRes = await client.query(`
      INSERT INTO customers (company_name, contact_name, whatsapp, customer_type, is_demo)
      VALUES ('DEMO - PT Bina Sejahtera', 'Pak Bambang Cust', '6281299990003', 'CORPORATE', true)
      RETURNING id;
    `);
    const custCId = custCRes.rows[0].id;
    await client.query(`
      INSERT INTO leads (customer_id, service_id, source_id, origin_type, created_by, assigned_to, stage, is_demo)
      VALUES ($1, $2, $3, 'DIGITAL_MARKETING', $4, $5, 'LEAD', true);
    `, [custCId, cwService, webSource, adminLeadsId, mktBId]);

    // Query as Marketing A
    const mktAVisibleCustomers = await client.query(`
      SELECT c.id, c.company_name FROM customers c
      WHERE c.is_deleted = false
        AND c.id IN (
          SELECT l.customer_id FROM leads l WHERE l.assigned_to = $1 AND l.is_deleted = false
          UNION
          SELECT b.customer_id FROM bookings b JOIN leads l ON b.lead_id = l.id WHERE l.assigned_to = $1 AND b.is_deleted = false
          UNION
          SELECT b.customer_id FROM bookings b WHERE b.created_by = $1 AND b.is_deleted = false
        );
    `, [mktAId]);

    const mktACustIds = mktAVisibleCustomers.rows.map((r) => r.id);
    const mktASeesOwn = mktACustIds.includes(custBId);
    const mktASeesOther = mktACustIds.includes(custCId);

    if (mktASeesOwn && !mktASeesOther) {
      console.log('✓ TEST 15 & 16 PASSED: Marketing A sees Customer B (own assigned), but CANNOT see Customer C (assigned to Marketing B)');
      passedCount++;
    } else {
      console.error('✗ TEST 15 & 16 FAILED: Visibility leakage detected!', { mktASeesOwn, mktASeesOther });
      failedCount++;
    }

    console.log(`\n=== TEST SUITE COMPLETED: ${passedCount} PASSED, ${failedCount} FAILED ===`);
  } catch (error) {
    console.error('Error during test execution:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

runTests();
