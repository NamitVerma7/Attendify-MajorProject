const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });

const waitForPort = (port, timeoutMs = 15000) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    const attempt = () => {
      const sock = net.createConnection({ port, host: '127.0.0.1' }, () => {
        sock.destroy();
        resolve();
      });
      sock.on('error', () => {
        sock.destroy();
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`MongoDB did not start within ${timeoutMs}ms`));
        } else {
          setTimeout(attempt, 150);
        }
      });
    };
    attempt();
  });

test('Phase 4 Billing, Invoices, Manual Payments, Reminders & Revenue Analytics Suite', async (t) => {
  const mongoPort = await getFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'attendify-p4-db-'));

  const mongod = spawn('mongod', ['--port', String(mongoPort), '--dbpath', dbPath, '--bind_ip', '127.0.0.1'], {
    stdio: 'ignore',
  });

  await waitForPort(mongoPort);

  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${mongoPort}/attendify_phase4_test`;
  process.env.ALLOW_BOOT_WITHOUT_DB = 'false';

  const { connectDatabase, disconnectDatabase } = require('../config/db');
  const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
  const User = require('../models/User');
  const Library = require('../models/Library');
  const app = require('../app');

  await connectDatabase();

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port: apiPort } = server.address();
  const baseUrl = `http://127.0.0.1:${apiPort}/api/v1`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
    mongod.kill('SIGTERM');
    await new Promise((resolve) => mongod.once('exit', resolve));
    fs.rmSync(dbPath, { recursive: true, force: true });
  });

  const jsonReq = async (endpoint, { method = 'GET', body = null, token = null } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  };

  const [libA, libB] = await Library.create([
    { name: 'Cedar Library', code: 'CEDAR-A', address: '1 Cedar Ln', isActive: true },
    { name: 'Maple Library', code: 'MAPLE-B', address: '2 Maple Ln', isActive: true },
  ]);

  const pwdHash = await User.hashPassword('Pass@12345');
  const [adminA, adminB, stu1, stu2] = await User.create([
    {
      fullName: 'Cedar Admin',
      email: 'cedar.admin@test.com',
      phone: '9000001001',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Maple Admin',
      email: 'maple.admin@test.com',
      phone: '9000001002',
      libraryId: libB._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Riya Kapoor',
      email: 'riya@test.com',
      phone: '9000001003',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-C01',
    },
    {
      fullName: 'Kabir Verma',
      email: 'kabir@test.com',
      phone: '9000001004',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-C02',
    },
  ]);

  const login = async (email) => {
    const r = await jsonReq('/auth/login', { method: 'POST', body: { email, password: 'Pass@12345' } });
    assert.equal(r.status, 200);
    return r.data.data.token;
  };

  const adminAToken = await login(adminA.email);
  const adminBToken = await login(adminB.email);
  const stu1Token = await login(stu1.email);
  const stu2Token = await login(stu2.email);

  let planId = '';
  let invoice1Id = '';
  let payment1Id = '';
  let payment2Id = '';

  await t.test('1. Membership assignment generates server-validated invoice and initial partial payment', async () => {
    const planRes = await jsonReq('/memberships/plans', {
      method: 'POST',
      token: adminAToken,
      body: { name: 'Monthly Pro', durationType: 'monthly', durationDays: 30, price: 1800 },
    });
    assert.equal(planRes.status, 201);
    planId = planRes.data.data._id;

    // Initial payment exceeding plan price is rejected
    const overInit = await jsonReq('/memberships/assign', {
      method: 'POST',
      token: adminAToken,
      body: { studentId: stu1._id, planId, amountPaid: 2500 },
    });
    assert.equal(overInit.status, 400);
    assert.equal(overInit.data.error.code, 'INVALID_PAYMENT_AMOUNT');

    // Assign with ₹600 initial cash payment
    const assignRes = await jsonReq('/memberships/assign', {
      method: 'POST',
      token: adminAToken,
      body: { studentId: stu1._id, planId, amountPaid: 600, paymentMethod: 'cash' },
    });
    assert.equal(assignRes.status, 201);

    const { membership, invoice, payment } = assignRes.data.data;
    assert.equal(membership.totalFee, 1800);
    assert.equal(membership.amountPaid, 600);
    assert.equal(invoice.totalAmount, 1800);
    assert.equal(invoice.amountPaid, 600);
    assert.equal(invoice.remainingBalance, 1200);
    assert.equal(invoice.status, 'partial');
    assert.equal(payment.amount, 600);
    assert.equal(payment.status, 'verified');

    invoice1Id = invoice._id;
    payment1Id = payment._id;
  });

  await t.test('2. Manual UPI payment, overpayment rejection, RBAC & cross-library isolation', async () => {
    // Student cannot record manual payments
    const stuTryPay = await jsonReq('/payments/manual', {
      method: 'POST',
      token: stu1Token,
      body: { invoiceId: invoice1Id, amount: 1200, paymentMethod: 'upi' },
    });
    assert.equal(stuTryPay.status, 403);

    // Cross-library admin cannot record payment on Library A's invoice
    const crossPay = await jsonReq('/payments/manual', {
      method: 'POST',
      token: adminBToken,
      body: { invoiceId: invoice1Id, amount: 1200, paymentMethod: 'upi' },
    });
    assert.equal(crossPay.status, 403);
    assert.equal(crossPay.data.error.code, 'CROSS_LIBRARY_FORBIDDEN');

    // Overpayment (> ₹1200 remaining) is rejected
    const overPay = await jsonReq('/payments/manual', {
      method: 'POST',
      token: adminAToken,
      body: { invoiceId: invoice1Id, amount: 1500, paymentMethod: 'upi' },
    });
    assert.equal(overPay.status, 400);
    assert.equal(overPay.data.error.code, 'OVERPAYMENT_NOT_ALLOWED');

    // Settle remaining ₹1200 via UPI
    const settlePay = await jsonReq('/payments/manual', {
      method: 'POST',
      token: adminAToken,
      body: {
        invoiceId: invoice1Id,
        amount: 1200,
        paymentMethod: 'upi',
        referenceNumber: 'UTR99887766',
      },
    });
    assert.equal(settlePay.status, 201);
    assert.equal(settlePay.data.data.invoice.remainingBalance, 0);
    assert.equal(settlePay.data.data.invoice.status, 'paid');
    payment2Id = settlePay.data.data.payment._id;

    // Additional payment on already paid invoice is rejected
    const extraPay = await jsonReq('/payments/manual', {
      method: 'POST',
      token: adminAToken,
      body: { invoiceId: invoice1Id, amount: 100, paymentMethod: 'cash' },
    });
    assert.equal(extraPay.status, 409);
    assert.equal(extraPay.data.error.code, 'INVOICE_ALREADY_PAID');
  });

  await t.test('3. PDF receipt download, Excel export, and student receipt isolation', async () => {
    // Student 1 downloads own receipt
    const pdfRes = await fetch(`${baseUrl}/payments/${payment2Id}/receipt`, {
      headers: { Authorization: `Bearer ${stu1Token}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 4).toString('utf8'), '%PDF');

    // Student 2 CANNOT download Student 1's receipt
    const otherStuPdf = await fetch(`${baseUrl}/payments/${payment1Id}/receipt`, {
      headers: { Authorization: `Bearer ${stu2Token}` },
    });
    assert.equal(otherStuPdf.status, 403);

    // Cross-library admin CANNOT download Library A's receipt
    const crossPdf = await fetch(`${baseUrl}/payments/${payment1Id}/receipt`, {
      headers: { Authorization: `Bearer ${adminBToken}` },
    });
    assert.equal(crossPdf.status, 403);

    // Admin A exports Excel workbook
    const xlsxRes = await fetch(`${baseUrl}/fees/export`, {
      headers: { Authorization: `Bearer ${adminAToken}` },
    });
    assert.equal(xlsxRes.status, 200);
    const xlsxBytes = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBytes.subarray(0, 2).toString('utf8'), 'PK');
  });

  await t.test('4. Overdue invoices, automated due-date reminder sweep, student fee dashboard & notifications', async () => {
    const yesterdayIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const invRes = await jsonReq('/fees/invoices', {
      method: 'POST',
      token: adminAToken,
      body: {
        studentId: stu2._id,
        title: 'Seat Locker Fee',
        totalAmount: 500,
        dueDate: yesterdayIso,
      },
    });
    assert.equal(invRes.status, 201);
    assert.equal(invRes.data.data.status, 'overdue');

    const sweepRes = await jsonReq('/fees/reminders/run-sweep', {
      method: 'POST',
      token: adminAToken,
      body: {},
    });
    assert.equal(sweepRes.status, 200);
    assert.ok(sweepRes.data.data.feeRemindersSent >= 1);

    // Student 2 fee dashboard reflects exact dues
    const stu2Dash = await jsonReq('/fees/my-dashboard', { token: stu2Token });
    assert.equal(stu2Dash.status, 200);
    assert.equal(stu2Dash.data.data.summary.totalFee, 500);
    assert.equal(stu2Dash.data.data.summary.remainingBalance, 500);

    // Student 2 sees unread fee reminder notification and marks it read
    const notifRes = await jsonReq('/notifications', { token: stu2Token });
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.data.data.unreadCount >= 1);
    const reminderNotif = notifRes.data.data.notifications.find((n) => n.type === 'fee_reminder');
    assert.ok(reminderNotif);

    const readRes = await jsonReq(`/notifications/${reminderNotif._id}/read`, {
      method: 'PATCH',
      token: stu2Token,
      body: {},
    });
    assert.equal(readRes.status, 200);
    assert.equal(readRes.data.data.isRead, true);
  });

  await t.test('5. Admin revenue analytics aggregates real payments and maintains library isolation', async () => {
    const analyticsA = await jsonReq('/fees/analytics?range=this_month', { token: adminAToken });
    assert.equal(analyticsA.status, 200);
    assert.equal(analyticsA.data.data.periodRevenue, 1800);
    assert.equal(analyticsA.data.data.totalCollected, 1800);
    assert.equal(analyticsA.data.data.pendingDues, 500);
    assert.equal(analyticsA.data.data.overdueDues, 500);
    assert.equal(analyticsA.data.data.overdueCount, 1);
    assert.equal(analyticsA.data.data.monthlyRevenueSeries.length, 6);

    const analyticsB = await jsonReq('/fees/analytics?range=this_month', { token: adminBToken });
    assert.equal(analyticsB.status, 200);
    assert.equal(analyticsB.data.data.periodRevenue, 0);
    assert.equal(analyticsB.data.data.pendingDues, 0);
  });
});

