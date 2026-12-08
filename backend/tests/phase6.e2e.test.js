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

test('Phase 6 End-to-End SaaS Journey, AI Features & Security Suite', async (t) => {
  const mongoPort = await getFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'attendify-p6-db-'));

  const mongod = spawn('mongod', ['--port', String(mongoPort), '--dbpath', dbPath, '--bind_ip', '127.0.0.1'], {
    stdio: 'ignore',
  });

  await waitForPort(mongoPort);

  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${mongoPort}/attendify_phase6_e2e`;
  process.env.ALLOW_BOOT_WITHOUT_DB = 'false';

  const { connectDatabase, disconnectDatabase } = require('../config/db');
  const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
  const User = require('../models/User');
  const Attendance = require('../models/Attendance');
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

  // Seed Root Super Admin
  await User.create({
    fullName: 'Root Admin',
    email: 'root@e2e.test',
    phone: '9000090001',
    passwordHash: await User.hashPassword('Root@12345'),
    role: ROLES.SUPER_ADMIN,
    status: ACCOUNT_STATUS.ACTIVE,
  });

  let superToken = '';
  let libId = '';
  let adminToken = '';
  let stuId = '';
  let stuToken = '';
  let roomId = '';

  await t.test('1. Unauthenticated access to protected endpoints is rejected (401)', async () => {
    const protectedEndpoints = [
      ['GET', '/auth/me'],
      ['GET', '/users/students'],
      ['GET', '/rooms'],
      ['GET', '/seats'],
      ['GET', '/memberships'],
      ['GET', '/fees/invoices'],
      ['GET', '/payments'],
      ['GET', '/todos'],
      ['GET', '/goals'],
      ['GET', '/reports/analytics'],
      ['GET', '/ai/status'],
      ['GET', '/ai/admin-insights'],
    ];
    for (const [method, ep] of protectedEndpoints) {
      const r = await jsonReq(ep, { method });
      assert.equal(r.status, 401, `Expected 401 for ${method} ${ep}`);
    }
  });

  await t.test('2. Full E2E flow: Super Admin -> Library -> Admin -> Room/Seats -> Plan -> Student -> QR -> Billing -> AI', async () => {
    // Super Admin login
    const saLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'root@e2e.test', password: 'Root@12345', role: ROLES.SUPER_ADMIN },
    });
    assert.equal(saLogin.status, 200);
    superToken = saLogin.data.data.token;

    // Create Library
    const libRes = await jsonReq('/libraries', {
      method: 'POST',
      token: superToken,
      body: { name: 'Willow Study Center', code: 'WILLOW-1', address: '12 Willow Ave', city: 'Delhi' },
    });
    assert.equal(libRes.status, 201);
    libId = libRes.data.data._id;

    // Create Library Admin
    const admCreate = await jsonReq('/users/admins', {
      method: 'POST',
      token: superToken,
      body: {
        fullName: 'Willow Admin',
        email: 'admin@willow.test',
        phone: '9000090002',
        libraryId: libId,
        password: 'Admin@12345',
      },
    });
    assert.equal(admCreate.status, 201);

    const admLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'admin@willow.test', password: 'Admin@12345', role: ROLES.LIBRARY_ADMIN },
    });
    assert.equal(admLogin.status, 200);
    adminToken = admLogin.data.data.token;

    // Create Room & Seats
    const roomRes = await jsonReq('/rooms', {
      method: 'POST',
      token: adminToken,
      body: { name: 'North Hall', code: 'NORTH', capacity: 10 },
    });
    assert.equal(roomRes.status, 201);
    roomId = roomRes.data.data._id;

    const seatsRes = await jsonReq('/seats/bulk', {
      method: 'POST',
      token: adminToken,
      body: { roomId, prefix: 'N-', startNumber: 1, count: 4 },
    });
    assert.equal(seatsRes.status, 201);
    const seatId = seatsRes.data.data[0]._id;

    // Create Membership Plan
    const planRes = await jsonReq('/memberships/plans', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Monthly Plus', durationType: 'monthly', durationDays: 30, price: 2000 },
    });
    assert.equal(planRes.status, 201);
    const planId = planRes.data.data._id;

    // Student Registers (Pending) -> Admin Approves
    const regRes = await jsonReq('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Priya Nair',
        email: 'priya@willow.test',
        phone: '9876500001',
        address: 'Sector 12',
        libraryId: libId,
        password: 'Student@12345',
        confirmPassword: 'Student@12345',
      },
    });
    assert.equal(regRes.status, 201);
    stuId = regRes.data.data.user.id;

    const approveRes = await jsonReq(`/users/students/${stuId}/approve`, {
      method: 'POST',
      token: adminToken,
      body: {},
    });
    assert.equal(approveRes.status, 200);

    // Assign Membership (₹1000 Cash initial) & Assign Seat
    const assignMem = await jsonReq('/memberships/assign', {
      method: 'POST',
      token: adminToken,
      body: { studentId: stuId, planId, amountPaid: 1000, paymentMethod: 'cash' },
    });
    assert.equal(assignMem.status, 201);

    const assignSeat = await jsonReq(`/seats/${seatId}/assign`, {
      method: 'POST',
      token: adminToken,
      body: { studentId: stuId, status: 'occupied' },
    });
    assert.equal(assignSeat.status, 200);

    // Student Login
    const stuLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'priya@willow.test', password: 'Student@12345', role: ROLES.STUDENT },
    });
    assert.equal(stuLogin.status, 200);
    stuToken = stuLogin.data.data.token;

    // Dynamic QR Check-In & Check-Out
    const dyn1 = await jsonReq('/qr-codes/dynamic/start', {
      method: 'POST',
      token: adminToken,
      body: { roomId },
    });
    assert.equal(dyn1.status, 200);

    const scanIn = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stuToken,
      body: { qrToken: dyn1.data.data.token },
    });
    assert.equal(scanIn.status, 200);
    assert.equal(scanIn.data.data.action, 'check_in');

    const dyn2 = await jsonReq('/qr-codes/dynamic/refresh', {
      method: 'POST',
      token: adminToken,
      body: { roomId },
    });
    const scanOut = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stuToken,
      body: { qrToken: dyn2.data.data.token },
    });
    assert.equal(scanOut.status, 200);
    assert.equal(scanOut.data.data.action, 'check_out');

    // Create To-Do Task
    await jsonReq('/todos', {
      method: 'POST',
      token: stuToken,
      body: { title: 'Finish Algorithms Sheet', priority: 'high' },
    });

    // Student downloads personal Fee Report PDF & Excel
    const stuFeePdf = await fetch(`${baseUrl}/reports/my-fees?format=pdf`, {
      headers: { Authorization: `Bearer ${stuToken}` },
    });
    assert.equal(stuFeePdf.status, 200);
    assert.equal(Buffer.from(await stuFeePdf.arrayBuffer()).subarray(0, 4).toString('utf8'), '%PDF');

    const stuFeeXlsx = await fetch(`${baseUrl}/reports/my-fees?format=xlsx`, {
      headers: { Authorization: `Bearer ${stuToken}` },
    });
    assert.equal(stuFeeXlsx.status, 200);
    assert.equal(Buffer.from(await stuFeeXlsx.arrayBuffer()).subarray(0, 2).toString('utf8'), 'PK');
  });

  await t.test('3. AI Student Assistant & Admin Attendance Insights (data accuracy, RBAC & graceful fallback)', async () => {
    const statusRes = await jsonReq('/ai/status', { token: stuToken });
    assert.equal(statusRes.status, 200);
    assert.equal(typeof statusRes.data.data.configured, 'boolean');

    // Student asks about pending fees (₹1000 remaining from ₹2000 plan)
    const feeQ = await jsonReq('/ai/student-assistant', {
      method: 'POST',
      token: stuToken,
      body: { question: 'What are my pending fees?' },
    });
    assert.equal(feeQ.status, 200);
    assert.ok(feeQ.data.data.answer.includes('1000'));
    assert.equal(feeQ.data.data.contextSummary.remainingBalance, 1000);

    // Student asks about attendance days
    const attQ = await jsonReq('/ai/student-assistant', {
      method: 'POST',
      token: stuToken,
      body: { question: 'How many days did I attend this month?' },
    });
    assert.equal(attQ.status, 200);
    assert.equal(attQ.data.data.contextSummary.monthDaysPresent, 1);

    // Student asks about remaining tasks
    const todoQ = await jsonReq('/ai/student-assistant', {
      method: 'POST',
      token: stuToken,
      body: { question: 'What tasks are remaining?' },
    });
    assert.equal(todoQ.status, 200);
    assert.equal(todoQ.data.data.contextSummary.pendingTasksCount, 1);

    // Admin cannot call student-assistant; Student cannot call admin-insights
    const admTryStuAi = await jsonReq('/ai/student-assistant', {
      method: 'POST',
      token: adminToken,
      body: { question: 'Hello' },
    });
    assert.equal(admTryStuAi.status, 403);

    const stuTryAdmAi = await jsonReq('/ai/admin-insights', { token: stuToken });
    assert.equal(stuTryAdmAi.status, 403);

    // Seed historical attendance 20 days ago so declining attendance detector triggers
    const twentyDaysAgo = new Date(Date.now() - 20 * 86400000);
    await Attendance.create([
      {
        libraryId: libId,
        roomId,
        studentId: stuId,
        qrType: 'static',
        dateKey: twentyDaysAgo.toISOString().slice(0, 10),
        checkInTime: twentyDaysAgo,
        checkOutTime: new Date(twentyDaysAgo.getTime() + 3600000),
        durationMinutes: 60,
        status: 'checked_out',
      },
      {
        libraryId: libId,
        roomId,
        studentId: stuId,
        qrType: 'static',
        dateKey: new Date(twentyDaysAgo.getTime() + 86400000).toISOString().slice(0, 10),
        checkInTime: new Date(twentyDaysAgo.getTime() + 86400000),
        checkOutTime: new Date(twentyDaysAgo.getTime() + 86400000 + 3600000),
        durationMinutes: 60,
        status: 'checked_out',
      },
    ]);

    const insightsRes = await jsonReq('/ai/admin-insights', { token: adminToken });
    assert.equal(insightsRes.status, 200);
    assert.ok(insightsRes.data.data.summary.length > 20);
    assert.equal(insightsRes.data.data.metrics.decliningStudentsCount, 1);
    assert.equal(insightsRes.data.data.metrics.decliningStudents[0].fullName, 'Priya Nair');
  });
});

