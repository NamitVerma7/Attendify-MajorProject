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

test('Phase 3 Static & 15s Dynamic QR Attendance Suite', async (t) => {
  const mongoPort = await getFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'attendify-p3-db-'));

  const mongod = spawn('mongod', ['--port', String(mongoPort), '--dbpath', dbPath, '--bind_ip', '127.0.0.1'], {
    stdio: 'ignore',
  });

  await waitForPort(mongoPort);

  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${mongoPort}/attendify_phase3_test`;
  process.env.ALLOW_BOOT_WITHOUT_DB = 'false';

  const { connectDatabase, disconnectDatabase } = require('../config/db');
  const { ROLES, ACCOUNT_STATUS, MEMBERSHIP_STATUS } = require('../config/constants');
  const User = require('../models/User');
  const Library = require('../models/Library');
  const Membership = require('../models/Membership');
  const QRCode = require('../models/QRCode');
  const AuditLog = require('../models/AuditLog');
  const { hashToken } = require('../services/qrService');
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

  // Seed two isolated libraries, admins, and students
  const [libA, libB] = await Library.create([
    {
      name: 'Greenfield Library',
      code: 'GREEN-A',
      address: '10 Park Ave',
      isActive: true,
      settings: { autoApproveStudents: true, requireActiveMembershipForAttendance: true, allowSelfCheckout: true },
    },
    {
      name: 'Oakwood Library',
      code: 'OAK-B',
      address: '20 Oak Rd',
      isActive: true,
      settings: { autoApproveStudents: true, requireActiveMembershipForAttendance: true, allowSelfCheckout: true },
    },
  ]);

  const pwdHash = await User.hashPassword('TestPass@123');
  const [adminA, adminB, student1, student2, studentLibB] = await User.create([
    {
      fullName: 'Admin A',
      email: 'admin.a@test.com',
      phone: '9000000001',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Admin B',
      email: 'admin.b@test.com',
      phone: '9000000002',
      libraryId: libB._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Student One',
      email: 'stu1@test.com',
      phone: '9000000003',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-001',
    },
    {
      fullName: 'Student Two',
      email: 'stu2@test.com',
      phone: '9000000004',
      libraryId: libA._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-002',
    },
    {
      fullName: 'Student Lib B',
      email: 'stub@test.com',
      phone: '9000000005',
      libraryId: libB._id,
      passwordHash: pwdHash,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
      studentCode: 'STU-B01',
    },
  ]);

  const loginUser = async (email) => {
    const res = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email, password: 'TestPass@123' },
    });
    assert.equal(res.status, 200);
    return res.data.data.token;
  };

  const adminAToken = await loginUser(adminA.email);
  const adminBToken = await loginUser(adminB.email);
  const stu1Token = await loginUser(student1.email);
  const stu2Token = await loginUser(student2.email);
  const stuBToken = await loginUser(studentLibB.email);

  let roomAId = '';
  let planAId = '';
  let staticQrId = '';
  let staticToken = '';
  let staticScanUrl = '';

  await t.test('1. Setup Room, MembershipPlan, and verify membership enforcement on scan', async () => {
    const roomRes = await jsonReq('/rooms', {
      method: 'POST',
      token: adminAToken,
      body: { name: 'Silent Hall 1', code: 'HALL-1', floor: '1st', capacity: 50 },
    });
    assert.equal(roomRes.status, 201);
    roomAId = roomRes.data.data._id;

    const planRes = await jsonReq('/memberships/plans', {
      method: 'POST',
      token: adminAToken,
      body: { name: 'Monthly Standard', durationType: 'monthly', durationDays: 30, price: 1200 },
    });
    assert.equal(planRes.status, 201);
    planAId = planRes.data.data._id;

    // Generate Static QR before membership assignment
    const qrRes = await jsonReq('/qr-codes/static', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomAId },
    });
    assert.equal(qrRes.status, 201);
    assert.ok(qrRes.data.data.qrDataUrl.startsWith('data:image/png;base64,'));
    staticQrId = qrRes.data.data.qr.id;
    staticToken = qrRes.data.data.token;
    staticScanUrl = qrRes.data.data.scanUrl;

    // Student without membership is denied
    const noMemScan = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: staticScanUrl },
    });
    assert.equal(noMemScan.status, 403);
    assert.equal(noMemScan.data.error.code, 'NO_ACTIVE_MEMBERSHIP');

    // Expired membership is denied and auto-marked expired
    const expiredMem = await Membership.create({
      libraryId: libA._id,
      studentId: student1._id,
      planId: planAId,
      planName: 'Old Plan',
      startDate: new Date(Date.now() - 40 * 86400000),
      expiryDate: new Date(Date.now() - 1000),
      totalFee: 1000,
      status: MEMBERSHIP_STATUS.ACTIVE,
    });
    const expScan = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: staticToken },
    });
    assert.equal(expScan.status, 403);
    assert.equal(expScan.data.error.code, 'MEMBERSHIP_EXPIRED');
    const updatedExpMem = await Membership.findById(expiredMem._id);
    assert.equal(updatedExpMem.status, MEMBERSHIP_STATUS.EXPIRED);

    // Assign active memberships to Student 1 & Student 2
    const assign1 = await jsonReq('/memberships/assign', {
      method: 'POST',
      token: adminAToken,
      body: { studentId: student1._id, planId: planAId, amountPaid: 1200 },
    });
    assert.equal(assign1.status, 201);

    const assign2 = await jsonReq('/memberships/assign', {
      method: 'POST',
      token: adminAToken,
      body: { studentId: student2._id, planId: planAId, amountPaid: 1200 },
    });
    assert.equal(assign2.status, 201);
  });

  await t.test('2. Option A Static QR: check-in, duplicate check-in prevention, check-out, cross-library block, regenerate & deactivate', async () => {
    // Student from Library B cannot scan Library A's QR
    const crossScan = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stuBToken,
      body: { qrToken: staticToken },
    });
    assert.equal(crossScan.status, 403);
    assert.equal(crossScan.data.error.code, 'CROSS_LIBRARY_FORBIDDEN');

    // Student 1 checks in via Static QR scan URL
    const checkInRes = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: staticScanUrl },
    });
    assert.equal(checkInRes.status, 200);
    assert.equal(checkInRes.data.data.action, 'check_in');
    assert.equal(checkInRes.data.data.attendance.status, 'checked_in');

    // Duplicate active check-in with explicit check_in intent is prevented
    const dupCheckIn = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: staticToken, intent: 'check_in' },
    });
    assert.equal(dupCheckIn.status, 409);
    assert.equal(dupCheckIn.data.error.code, 'DUPLICATE_CHECK_IN');

    // Student 1 checks out via Static QR
    const checkOutRes = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: staticToken },
    });
    assert.equal(checkOutRes.status, 200);
    assert.equal(checkOutRes.data.data.action, 'check_out');
    assert.equal(checkOutRes.data.data.attendance.status, 'checked_out');
    assert.ok(checkOutRes.data.data.attendance.durationMinutes >= 1);

    // Regenerating Static QR invalidates old Static QR
    const regenRes = await jsonReq('/qr-codes/static', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomAId },
    });
    assert.equal(regenRes.status, 201);
    const oldTokenTry = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: staticToken },
    });
    assert.equal(oldTokenTry.status, 400);
    assert.equal(oldTokenTry.data.error.code, 'QR_INACTIVE');

    // Deactivating new Static QR prevents scanning
    const newQrId = regenRes.data.data.qr.id;
    const newStaticToken = regenRes.data.data.token;
    const deactRes = await jsonReq(`/qr-codes/${newQrId}/deactivate`, {
      method: 'PATCH',
      token: adminAToken,
      body: {},
    });
    assert.equal(deactRes.status, 200);

    const deactScan = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: newStaticToken },
    });
    assert.equal(deactScan.status, 400);
    assert.equal(deactScan.data.error.code, 'QR_INACTIVE');
  });

  await t.test('3. Option B Dynamic QR: 15s TTL, hash-only DB storage, replay prevention, refresh invalidation, server expiry & stop', async () => {
    const startRes = await jsonReq('/qr-codes/dynamic/start', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomAId },
    });
    assert.equal(startRes.status, 200);
    const dyn1 = startRes.data.data;
    assert.equal(dyn1.qr.ttlSeconds, 15);
    assert.ok(dyn1.qrDataUrl.startsWith('data:image/png;base64,'));

    // Verify DB stores tokenHash, not plaintext token
    const storedQr = await QRCode.findById(dyn1.qr.id);
    assert.equal(storedQr.tokenHash, hashToken(dyn1.token));

    // Forged token rejected
    const forgedRes = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: 'LD1.d.0123456789abcdef0123456789abcdef.deadbeefdeadbeef' },
    });
    assert.equal(forgedRes.status, 400);
    assert.equal(forgedRes.data.error.code, 'INVALID_QR_TOKEN');

    // Student 1 checks in with Dynamic QR
    const stu1CheckIn = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: dyn1.token },
    });
    assert.equal(stu1CheckIn.status, 200);
    assert.equal(stu1CheckIn.data.data.action, 'check_in');

    // Replay attack: Student 1 tries scanning exact same Dynamic QR token again
    const replayRes = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: dyn1.token },
    });
    assert.equal(replayRes.status, 409);
    assert.equal(replayRes.data.error.code, 'QR_REPLAY_DETECTED');

    // Student 2 CAN still check in using same valid 15s Dynamic QR
    const stu2CheckIn = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu2Token,
      body: { qrToken: dyn1.token },
    });
    assert.equal(stu2CheckIn.status, 200);
    assert.equal(stu2CheckIn.data.data.action, 'check_in');

    // Admin refreshes Dynamic QR -> old token becomes invalid; Student 1 checks out with refreshed token
    const refreshRes = await jsonReq('/qr-codes/dynamic/refresh', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomAId },
    });
    assert.equal(refreshRes.status, 200);
    const dyn2 = refreshRes.data.data;

    const oldDynTry = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: dyn1.token },
    });
    assert.equal(oldDynTry.status, 400);
    assert.equal(oldDynTry.data.error.code, 'QR_INACTIVE');

    const stu1CheckOut = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: dyn2.token },
    });
    assert.equal(stu1CheckOut.status, 200);
    assert.equal(stu1CheckOut.data.data.action, 'check_out');

    // Simulate server-side expiry (>15s) on a fresh Dynamic QR
    const dyn3Res = await jsonReq('/qr-codes/dynamic/refresh', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomAId },
    });
    const dyn3 = dyn3Res.data.data;
    await QRCode.findByIdAndUpdate(dyn3.qr.id, { expiresAt: new Date(Date.now() - 2000) });

    const expiredScan = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: dyn3.token },
    });
    assert.equal(expiredScan.status, 401);
    assert.equal(expiredScan.data.error.code, 'QR_EXPIRED');

    // Admin stops Dynamic QR -> active token becomes invalid immediately
    const dyn4Res = await jsonReq('/qr-codes/dynamic/start', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomAId },
    });
    const dyn4 = dyn4Res.data.data;

    const stopRes = await jsonReq('/qr-codes/dynamic/stop', {
      method: 'POST',
      token: adminAToken,
      body: { roomId: roomAId },
    });
    assert.equal(stopRes.status, 200);

    const afterStopScan = await jsonReq('/attendance/scan', {
      method: 'POST',
      token: stu1Token,
      body: { qrToken: dyn4.token },
    });
    assert.equal(afterStopScan.status, 400);
    assert.equal(afterStopScan.data.error.code, 'QR_INACTIVE');
  });

  await t.test('4. Student history, Admin monitoring, manual checkout audit correction, and cross-library isolation', async () => {
    const stu1Status = await jsonReq('/attendance/my/status', { token: stu1Token });
    assert.equal(stu1Status.status, 200);
    assert.equal(stu1Status.data.data.checkedIn, false);

    const stu1History = await jsonReq('/attendance/my/history', { token: stu1Token });
    assert.equal(stu1History.status, 200);
    assert.equal(stu1History.data.data.records.length, 2);

    // Student 2 is still checked in; Admin A lists attendance and corrects Student 2 checkout
    const adminList = await jsonReq('/attendance?status=checked_in', { token: adminAToken });
    assert.equal(adminList.status, 200);
    assert.equal(adminList.data.data.stats.checkedInNow, 1);
    const openSessionId = adminList.data.data.records[0]._id;

    // Admin B cannot correct Library A's attendance
    const crossCorrect = await jsonReq(`/attendance/${openSessionId}/correct-checkout`, {
      method: 'PATCH',
      token: adminBToken,
      body: { reason: 'Cross library attempt' },
    });
    assert.equal(crossCorrect.status, 403);
    assert.equal(crossCorrect.data.error.code, 'CROSS_LIBRARY_FORBIDDEN');

    const correctRes = await jsonReq(`/attendance/${openSessionId}/correct-checkout`, {
      method: 'PATCH',
      token: adminAToken,
      body: { reason: 'Student forgot to scan out before closing' },
    });
    assert.equal(correctRes.status, 200);
    assert.equal(correctRes.data.data.correctedByAdmin, true);
    assert.equal(correctRes.data.data.status, 'checked_out');

    const correctionAudit = await AuditLog.findOne({ action: 'ATTENDANCE_ADMIN_CORRECTION' });
    assert.ok(correctionAudit);
  });
});

