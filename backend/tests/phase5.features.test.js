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

test('Phase 5 Seats, Todos, Goals, Notifications, Analytics & Reports Suite', async (t) => {
  const mongoPort = await getFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'attendify-p5-db-'));

  const mongod = spawn('mongod', ['--port', String(mongoPort), '--dbpath', dbPath, '--bind_ip', '127.0.0.1'], {
    stdio: 'ignore',
  });

  await waitForPort(mongoPort);

  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${mongoPort}/attendify_phase5_test`;
  process.env.ALLOW_BOOT_WITHOUT_DB = 'false';

  const { connectDatabase, disconnectDatabase } = require('../config/db');
  const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
  const User = require('../models/User');
  const Library = require('../models/Library');
  const Room = require('../models/Room');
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

  const [libA, libB] = await Library.create([
    { name: 'Pine Study Hub', code: 'PINE-A', address: '10 Pine Rd', isActive: true },
    { name: 'Birch Study Hub', code: 'BIRCH-B', address: '20 Birch Rd', isActive: true },
  ]);

  const pwdHash = await User.hashPassword('Pass@12345');
  const [adminA, adminB, stu1, stu2, stuB] = await User.create([
    {
      fullName: 'Pine Admin',
      email: 'pine.admin@test.com',
      phone: '9000002001',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Birch Admin',
      email: 'birch.admin@test.com',
      phone: '9000002002',
      libraryId: libB._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Ananya Sen',
      email: 'ananya@test.com',
      phone: '9000002003',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-P01',
    },
    {
      fullName: 'Vikram Rao',
      email: 'vikram@test.com',
      phone: '9000002004',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-P02',
    },
    {
      fullName: 'Meera Joshi',
      email: 'meera@test.com',
      phone: '9000002005',
      libraryId: libB._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-B01',
    },
  ]);

  const roomA = await Room.create({
    libraryId: libA._id,
    name: 'Focus Hall',
    code: 'FOCUS-1',
    capacity: 5,
  });

  // Seed an attendance record for Student 1 today (120 min = 2 hrs)
  const now = new Date();
  await Attendance.create({
    libraryId: libA._id,
    roomId: roomA._id,
    studentId: stu1._id,
    qrType: 'static',
    dateKey: now.toISOString().slice(0, 10),
    checkInTime: new Date(now.getTime() - 2 * 60 * 60 * 1000),
    checkOutTime: now,
    durationMinutes: 120,
    status: 'checked_out',
  });

  const login = async (email) => {
    const r = await jsonReq('/auth/login', { method: 'POST', body: { email, password: 'Pass@12345' } });
    assert.equal(r.status, 200);
    return r.data.data.token;
  };

  const adminAToken = await login(adminA.email);
  const adminBToken = await login(adminB.email);
  const stu1Token = await login(stu1.email);
  const stu2Token = await login(stu2.email);
  const stuBToken = await login(stuB.email);

  let seatIds = [];

  await t.test('1. Seat & Room Management: bulk create, capacity guard, assignment/reassignment & cross-library block', async () => {
    // Exceeding capacity (5) is blocked
    const overCap = await jsonReq('/seats/bulk', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomA._id, prefix: 'A-', startNumber: 1, count: 6 },
    });
    assert.equal(overCap.status, 400);
    assert.equal(overCap.data.error.code, 'CAPACITY_EXCEEDED');

    // Create 5 seats cleanly
    const bulkRes = await jsonReq('/seats/bulk', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomA._id, prefix: 'A-', startNumber: 1, count: 5 },
    });
    assert.equal(bulkRes.status, 201);
    seatIds = bulkRes.data.data.map((s) => s._id);

    // Assign A-01 to Student 1
    const assign1 = await jsonReq(`/seats/${seatIds[0]}/assign`, {
      method: 'POST',
      token: adminAToken,
      body: { studentId: stu1._id, status: 'occupied' },
    });
    assert.equal(assign1.status, 200);
    assert.equal(assign1.data.data.status, 'occupied');

    // Reassign Student 1 to A-02 -> A-01 automatically becomes available
    const assign2 = await jsonReq(`/seats/${seatIds[1]}/assign`, {
      method: 'POST',
      token: adminAToken,
      body: { studentId: stu1._id, status: 'reserved' },
    });
    assert.equal(assign2.status, 200);

    const mySeat = await jsonReq('/seats/my', { token: stu1Token });
    assert.equal(mySeat.status, 200);
    assert.equal(mySeat.data.data.seatNumber, 'A-02');

    // Mark A-03 as maintenance and verify assignment fails
    const maint = await jsonReq(`/seats/${seatIds[2]}/status`, {
      method: 'PATCH',
      token: adminAToken,
      body: { status: 'maintenance' },
    });
    assert.equal(maint.status, 200);

    const assignMaint = await jsonReq(`/seats/${seatIds[2]}/assign`, {
      method: 'POST',
      token: adminAToken,
      body: { studentId: stu2._id },
    });
    assert.equal(assignMaint.status, 400);
    assert.equal(assignMaint.data.error.code, 'SEAT_IN_MAINTENANCE');

    // Cross-library admin cannot access Library A's seat
    const crossSeat = await jsonReq(`/seats/${seatIds[0]}/status`, {
      method: 'PATCH',
      token: adminBToken,
      body: { status: 'available' },
    });
    assert.equal(crossSeat.status, 403);
    assert.equal(crossSeat.data.error.code, 'CROSS_LIBRARY_FORBIDDEN');
  });

  await t.test('2. Student To-Do Lists & Study Goals with strict student privacy and attendance sync', async () => {
    const t1 = await jsonReq('/todos', {
      method: 'POST',
      token: stu1Token,
      body: { title: 'Revise DBMS normalization', priority: 'high' },
    });
    assert.equal(t1.status, 201);
    const todoId = t1.data.data._id;

    // Complete task
    const tDone = await jsonReq(`/todos/${todoId}`, {
      method: 'PATCH',
      token: stu1Token,
      body: { completed: true },
    });
    assert.equal(tDone.status, 200);
    assert.equal(tDone.data.data.completed, true);

    const list1 = await jsonReq('/todos', { token: stu1Token });
    assert.equal(list1.data.data.summary.completionPercentage, 100);

    // Student 2 CANNOT see or edit Student 1's tasks
    const list2 = await jsonReq('/todos', { token: stu2Token });
    assert.equal(list2.data.data.tasks.length, 0);

    const hackEdit = await jsonReq(`/todos/${todoId}`, {
      method: 'PATCH',
      token: stu2Token,
      body: { title: 'Tampered' },
    });
    assert.equal(hackEdit.status, 404);

    // Student 1 creates Weekly Study Goal synced with attendance (2h already logged)
    const g1 = await jsonReq('/goals', {
      method: 'POST',
      token: stu1Token,
      body: { title: 'Weekly 10h Focus', periodType: 'weekly', targetHours: 10, syncWithAttendance: true },
    });
    assert.equal(g1.status, 201);
    const goalId = g1.data.data._id;

    const goalsList = await jsonReq('/goals', { token: stu1Token });
    assert.equal(goalsList.status, 200);
    assert.equal(goalsList.data.data.totalStudyHours, 2);
    assert.equal(goalsList.data.data.goals[0].attendanceHoursInWindow, 2);
    assert.equal(goalsList.data.data.goals[0].progressPercent, 20);

    // Student 2 cannot delete Student 1's goal
    const hackDelGoal = await jsonReq(`/goals/${goalId}`, { method: 'DELETE', token: stu2Token });
    assert.equal(hackDelGoal.status, 404);
  });

  await t.test('3. Notification Center broadcasts & cross-tenant protection', async () => {
    // Cross-library targeting blocked
    const crossSend = await jsonReq('/notifications/send', {
      method: 'POST',
      token: adminAToken,
      body: {
        title: 'Test',
        message: 'Cross tenant',
        targetScope: 'individual',
        recipientIds: [stuB._id],
      },
    });
    assert.equal(crossSend.status, 403);
    assert.equal(crossSend.data.error.code, 'CROSS_LIBRARY_FORBIDDEN');

    // Broadcast to all active students in Library A
    const broadcast = await jsonReq('/notifications/send', {
      method: 'POST',
      token: adminAToken,
      body: {
        title: 'Quiet Hours Policy',
        message: 'Please keep mobile phones on silent inside Focus Hall.',
        targetScope: 'all_students',
      },
    });
    assert.equal(broadcast.status, 201);
    assert.equal(broadcast.data.data.sentCount, 2);

    const stu1Notifs = await jsonReq('/notifications', { token: stu1Token });
    assert.ok(stu1Notifs.data.data.notifications.some((n) => n.title === 'Quiet Hours Policy'));

    const stuBNotifs = await jsonReq('/notifications', { token: stuBToken });
    assert.equal(stuBNotifs.data.data.notifications.length, 0);
  });

  await t.test('4. Student Calendar, Admin Analytics Charts & PDF/Excel Report Exports', async () => {
    const calRes = await jsonReq('/attendance/my/calendar', { token: stu1Token });
    assert.equal(calRes.status, 200);
    assert.equal(calRes.data.data.presentDays, 1);

    const analyticsA = await jsonReq('/reports/analytics?range=this_month', { token: adminAToken });
    assert.equal(analyticsA.status, 200);
    assert.equal(analyticsA.data.data.kpis.totalStudents, 2);
    assert.equal(analyticsA.data.data.kpis.todayAttendance, 1);
    assert.equal(analyticsA.data.data.charts.dailyAttendanceSeries.length, 14);
    assert.equal(analyticsA.data.data.charts.peakHoursSeries.length, 17);

    // Library B sees isolated empty stats
    const analyticsB = await jsonReq('/reports/analytics?range=this_month', { token: adminBToken });
    assert.equal(analyticsB.status, 200);
    assert.equal(analyticsB.data.data.kpis.totalStudents, 1);
    assert.equal(analyticsB.data.data.kpis.todayAttendance, 0);

    // Admin PDF & Excel exports across report types
    for (const type of ['attendance', 'fees', 'memberships', 'seats', 'activity']) {
      const pdfRes = await fetch(`${baseUrl}/reports/generate?type=${type}&format=pdf`, {
        headers: { Authorization: `Bearer ${adminAToken}` },
      });
      assert.equal(pdfRes.status, 200);
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      assert.equal(pdfBuf.subarray(0, 4).toString('utf8'), '%PDF');

      const xlsxRes = await fetch(`${baseUrl}/reports/generate?type=${type}&format=xlsx`, {
        headers: { Authorization: `Bearer ${adminAToken}` },
      });
      assert.equal(xlsxRes.status, 200);
      const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
      assert.equal(xlsxBuf.subarray(0, 2).toString('utf8'), 'PK');
    }

    // Student personal attendance export
    const stuPdf = await fetch(`${baseUrl}/reports/my-attendance?format=pdf`, {
      headers: { Authorization: `Bearer ${stu1Token}` },
    });
    assert.equal(stuPdf.status, 200);
    assert.equal(Buffer.from(await stuPdf.arrayBuffer()).subarray(0, 4).toString('utf8'), '%PDF');
  });
});

