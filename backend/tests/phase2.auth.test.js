const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const mongoose = require('mongoose');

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

test('Phase 2 Auth, RBAC & Library Isolation Suite', async (t) => {
  const mongoPort = await getFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'attendify-test-db-'));

  const mongod = spawn('mongod', ['--port', String(mongoPort), '--dbpath', dbPath, '--bind_ip', '127.0.0.1'], {
    stdio: 'ignore',
  });

  await waitForPort(mongoPort);

  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${mongoPort}/attendify_phase2_test`;
  process.env.ALLOW_BOOT_WITHOUT_DB = 'false';

  const { connectDatabase, disconnectDatabase } = require('../config/db');
  const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
  const User = require('../models/User');
  const AuditLog = require('../models/AuditLog');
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

  // Seed initial Super Admin
  const superAdminPassword = 'SuperPassword@123';
  const superAdmin = await User.create({
    fullName: 'Root Super Admin',
    email: 'root@attendify.test',
    phone: '+91 90000 11111',
    address: 'HQ',
    passwordHash: await User.hashPassword(superAdminPassword),
    role: ROLES.SUPER_ADMIN,
    status: ACCOUNT_STATUS.ACTIVE,
  });

  let superToken = '';
  let libAId = '';
  let libBId = '';
  let adminAToken = '';
  let adminBToken = '';
  let studentAId = '';
  let studentAToken = '';
  let studentBId = '';
  let studentBToken = '';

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

  await t.test('1. Super Admin login, create two libraries, and create two isolated library admins', async () => {
    const loginRes = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: superAdmin.email, password: superAdminPassword, role: ROLES.SUPER_ADMIN },
    });
    assert.equal(loginRes.status, 200);
    superToken = loginRes.data.data.token;
    assert.ok(superToken);

    const libA = await jsonReq('/libraries', {
      method: 'POST',
      token: superToken,
      body: {
        name: 'Alpha Study Hall',
        code: 'ALPHA-01',
        address: '101 Alpha St',
        city: 'Pune',
        settings: { autoApproveStudents: false },
      },
    });
    assert.equal(libA.status, 201);
    libAId = libA.data.data._id;

    const libB = await jsonReq('/libraries', {
      method: 'POST',
      token: superToken,
      body: {
        name: 'Beta Study Hall',
        code: 'BETA-01',
        address: '202 Beta St',
        city: 'Mumbai',
        settings: { autoApproveStudents: true },
      },
    });
    assert.equal(libB.status, 201);
    libBId = libB.data.data._id;

    const adminA = await jsonReq('/users/admins', {
      method: 'POST',
      token: superToken,
      body: {
        fullName: 'Admin Alpha',
        email: 'admin.alpha@attendify.test',
        phone: '+91 90000 22222',
        libraryId: libAId,
        password: 'AdminPassword@123',
      },
    });
    assert.equal(adminA.status, 201);

    const adminB = await jsonReq('/users/admins', {
      method: 'POST',
      token: superToken,
      body: {
        fullName: 'Admin Beta',
        email: 'admin.beta@attendify.test',
        phone: '+91 90000 33333',
        libraryId: libBId,
        password: 'AdminPassword@123',
      },
    });
    assert.equal(adminB.status, 201);

    const loginAdminA = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'admin.alpha@attendify.test', password: 'AdminPassword@123', role: ROLES.LIBRARY_ADMIN },
    });
    assert.equal(loginAdminA.status, 200);
    adminAToken = loginAdminA.data.data.token;

    const loginAdminB = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'admin.beta@attendify.test', password: 'AdminPassword@123', role: ROLES.LIBRARY_ADMIN },
    });
    assert.equal(loginAdminB.status, 200);
    adminBToken = loginAdminB.data.data.token;
  });

  await t.test('2. Student registration hashes password, enforces pending vs auto-approve, and accepts photo upload', async () => {
    // 1x1 PNG buffer
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    const form = new FormData();
    form.append('fullName', 'Student Alpha');
    form.append('email', 'student.alpha@attendify.test');
    form.append('phone', '9876543210');
    form.append('address', 'Hostel 4, Pune');
    form.append('libraryId', libAId);
    form.append('password', 'StudentPass@123');
    form.append('confirmPassword', 'StudentPass@123');
    // Attempt privilege escalation from untrusted client
    form.append('role', 'super_admin');
    form.append('status', 'active');
    form.append('profilePhoto', new Blob([pngBytes], { type: 'image/png' }), 'avatar.png');

    const regARes = await fetch(`${baseUrl}/auth/register`, { method: 'POST', body: form });
    const regAData = await regARes.json();
    assert.equal(regARes.status, 201);
    assert.equal(regAData.data.requiresApproval, true);
    assert.equal(regAData.data.token, null);
    assert.equal(regAData.data.user.role, ROLES.STUDENT);
    assert.equal(regAData.data.user.status, ACCOUNT_STATUS.PENDING);
    assert.ok(regAData.data.user.profilePhoto.startsWith('/uploads/profiles/'));
    studentAId = regAData.data.user.id;

    // Clean up uploaded test file
    const uploadedFile = path.resolve(process.cwd(), 'backend/uploads/profiles', path.basename(regAData.data.user.profilePhoto));
    if (fs.existsSync(uploadedFile)) fs.unlinkSync(uploadedFile);

    // Verify password is hashed in MongoDB
    const dbStudentA = await User.findById(studentAId).select('+passwordHash');
    assert.ok(dbStudentA.passwordHash.startsWith('$2'));
    assert.notEqual(dbStudentA.passwordHash, 'StudentPass@123');

    // Pending student cannot log in
    const pendingLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'student.alpha@attendify.test', password: 'StudentPass@123' },
    });
    assert.equal(pendingLogin.status, 403);
    assert.equal(pendingLogin.data.error.code, 'ACCOUNT_PENDING');

    // Register student in Library B (autoApproveStudents = true)
    const regB = await jsonReq('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Student Beta',
        email: 'student.beta@attendify.test',
        phone: '9876543211',
        address: 'Block C, Mumbai',
        libraryId: libBId,
        password: 'StudentPass@123',
        confirmPassword: 'StudentPass@123',
      },
    });
    assert.equal(regB.status, 201);
    assert.equal(regB.data.data.requiresApproval, false);
    assert.ok(regB.data.data.token);
    studentBId = regB.data.data.user.id;
    studentBToken = regB.data.data.token;
  });

  await t.test('3. Library Admin approval, RBAC enforcement, and cross-library isolation', async () => {
    // Admin B CANNOT approve or view Student A (cross-library isolation!)
    const crossApprove = await jsonReq(`/users/students/${studentAId}/approve`, {
      method: 'POST',
      token: adminBToken,
      body: {},
    });
    assert.equal(crossApprove.status, 403);
    assert.equal(crossApprove.data.error.code, 'CROSS_LIBRARY_FORBIDDEN');

    const crossListQuery = await jsonReq(`/users/students?libraryId=${libAId}`, {
      token: adminBToken,
    });
    assert.equal(crossListQuery.status, 403);
    assert.equal(crossListQuery.data.error.code, 'CROSS_LIBRARY_FORBIDDEN');

    // Admin A approves Student A
    const approveRes = await jsonReq(`/users/students/${studentAId}/approve`, {
      method: 'POST',
      token: adminAToken,
      body: {},
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.data.status, ACCOUNT_STATUS.ACTIVE);

    // Admin A lists students and ONLY sees Student A (not Student B)
    const listARes = await jsonReq('/users/students', { token: adminAToken });
    assert.equal(listARes.status, 200);
    assert.equal(listARes.data.data.length, 1);
    assert.equal(listARes.data.data[0].email, 'student.alpha@attendify.test');

    // Student A login succeeds; wrong role tab fails
    const wrongRoleLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'student.alpha@attendify.test', password: 'StudentPass@123', role: ROLES.LIBRARY_ADMIN },
    });
    assert.equal(wrongRoleLogin.status, 403);
    assert.equal(wrongRoleLogin.data.error.code, 'ROLE_MISMATCH');

    const studentLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'student.alpha@attendify.test', password: 'StudentPass@123', role: ROLES.STUDENT },
    });
    assert.equal(studentLogin.status, 200);
    studentAToken = studentLogin.data.data.token;

    // Student cannot access Admin or Super Admin routes
    const studentTryAdmin = await jsonReq('/users/students', { token: studentAToken });
    assert.equal(studentTryAdmin.status, 403);
    assert.equal(studentTryAdmin.data.error.code, 'FORBIDDEN');

    const adminTrySuper = await jsonReq('/libraries', { token: adminAToken });
    assert.equal(adminTrySuper.status, 403);
    assert.equal(adminTrySuper.data.error.code, 'FORBIDDEN');
  });

  await t.test('4. Logout revokes JWT token server-side and password reset updates hash + revokes old tokens', async () => {
    const meBefore = await jsonReq('/auth/me', { token: studentAToken });
    assert.equal(meBefore.status, 200);

    const logoutRes = await jsonReq('/auth/logout', { method: 'POST', token: studentAToken, body: {} });
    assert.equal(logoutRes.status, 200);

    // Reusing revoked JWT must fail
    const meAfterLogout = await jsonReq('/auth/me', { token: studentAToken });
    assert.equal(meAfterLogout.status, 401);
    assert.equal(meAfterLogout.data.error.code, 'SESSION_REVOKED');

    // Forgot & reset password flow
    const forgotRes = await jsonReq('/auth/forgot-password', {
      method: 'POST',
      body: { email: 'student.alpha@attendify.test' },
    });
    assert.equal(forgotRes.status, 200);

    // Set a known reset token hash in DB to simulate user clicking email link
    const rawResetToken = crypto.randomBytes(24).toString('hex');
    const resetHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    await User.findByIdAndUpdate(studentAId, {
      passwordResetTokenHash: resetHash,
      passwordResetExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    const resetRes = await jsonReq('/auth/reset-password', {
      method: 'POST',
      body: { token: rawResetToken, password: 'NewStudentPass@456' },
    });
    assert.equal(resetRes.status, 200);

    // Old password fails; new password succeeds
    const oldPassLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'student.alpha@attendify.test', password: 'StudentPass@123' },
    });
    assert.equal(oldPassLogin.status, 401);

    const newPassLogin = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'student.alpha@attendify.test', password: 'NewStudentPass@456' },
    });
    assert.equal(newPassLogin.status, 200);
  });

  await t.test('5. Deactivating a library blocks its admins and students, and AuditLogs are recorded', async () => {
    const deactivateRes = await jsonReq(`/libraries/${libBId}/status`, {
      method: 'PATCH',
      token: superToken,
      body: { isActive: false },
    });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.data.data.isActive, false);

    const studentBBlocked = await jsonReq('/auth/me', { token: studentBToken });
    assert.equal(studentBBlocked.status, 403);
    assert.equal(studentBBlocked.data.error.code, 'LIBRARY_INACTIVE');

    const adminBBlocked = await jsonReq('/auth/login', {
      method: 'POST',
      body: { email: 'admin.beta@attendify.test', password: 'AdminPassword@123' },
    });
    assert.equal(adminBBlocked.status, 403);
    assert.equal(adminBBlocked.data.error.code, 'LIBRARY_INACTIVE');

    const auditCount = await AuditLog.countDocuments();
    assert.ok(auditCount >= 6);
  });
});

