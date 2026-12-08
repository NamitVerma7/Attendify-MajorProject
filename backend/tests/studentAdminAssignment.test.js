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

test('Student-to-Admin Assignment (2 Admins, 3 Students, Isolation & Immutability)', async (t) => {
  const mongoPort = await getFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'attendify-assign-db-'));

  const mongod = spawn('mongod', ['--port', String(mongoPort), '--dbpath', dbPath, '--bind_ip', '127.0.0.1'], {
    stdio: 'ignore',
  });

  await waitForPort(mongoPort);

  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${mongoPort}/attendify_assign_test`;
  process.env.ALLOW_BOOT_WITHOUT_DB = 'false';

  const { connectDatabase, disconnectDatabase } = require('../config/db');
  const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
  const User = require('../models/User');
  const Library = require('../models/Library');
  const app = require('../app');

  await connectDatabase();
  await User.syncIndexes();

  await User.create({
    fullName: 'Root Super Admin',
    email: 'root@emerald.test',
    phone: '9000080000',
    passwordHash: await User.hashPassword('AdminPass@123'),
    role: ROLES.SUPER_ADMIN,
    status: ACCOUNT_STATUS.ACTIVE,
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port: apiPort } = server.address();
  const origin = `http://127.0.0.1:${apiPort}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
    mongod.kill('SIGTERM');
    await new Promise((resolve) => mongod.once('exit', resolve));
    fs.rmSync(dbPath, { recursive: true, force: true });
  });

  const jsonReq = async (pathUrl, { method = 'GET', body = null, token = null } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${origin}${pathUrl}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  };

  // Create a shared library & two distinct admins (proving adminId isolation even within same library)
  const lib = await Library.create({
    name: 'Emerald Reading Campus',
    code: 'EMERALD-1',
    address: '45 Campus Rd',
    city: 'Pune',
    isActive: true,
    settings: { autoApproveStudents: true },
  });

  const pwdHash = await User.hashPassword('AdminPass@123');
  const [admin1, admin2, inactiveAdmin] = await User.create([
    {
      fullName: 'Admin One',
      email: 'admin1@emerald.test',
      phone: '9000080001',
      libraryId: lib._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Admin Two',
      email: 'admin2@emerald.test',
      phone: '9000080002',
      libraryId: lib._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    },
    {
      fullName: 'Inactive Admin',
      email: 'inactive@emerald.test',
      phone: '9000080003',
      libraryId: lib._id,
      passwordHash: pwdHash,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.SUSPENDED,
    },
  ]);

  assert.ok(admin1.joinCode.startsWith('LIB-'));
  assert.ok(admin2.joinCode.startsWith('LIB-'));
  assert.notEqual(admin1.joinCode, admin2.joinCode);

  const login = async (email, password) => {
    const res = await jsonReq('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(res.status, 200);
    return res.data.data.token;
  };

  const admin1Token = await login(admin1.email, 'AdminPass@123');
  const admin2Token = await login(admin2.email, 'AdminPass@123');

  let stu1Id = '';
  let stu1Token = '';
  let stu3Token = '';

  await t.test('1. Admin joining code, registration QR endpoint, /register route, and code verification', async () => {
    const code1 = await jsonReq('/api/admin/join-code', { token: admin1Token });
    assert.equal(code1.status, 200);
    assert.equal(code1.data.data.joinCode, admin1.joinCode);
    assert.ok(code1.data.data.registrationUrl.includes(`/register?code=${admin1.joinCode}`));

    const qr1 = await jsonReq('/api/admin/registration-qr', { method: 'POST', token: admin1Token, body: {} });
    assert.equal(qr1.status, 200);
    assert.ok(qr1.data.data.qrDataUrl.startsWith('data:image/png;base64,'));

    // /register?code=... serves registration HTML
    const pageRes = await fetch(`${origin}/register?code=${admin1.joinCode}`);
    assert.equal(pageRes.status, 200);

    // Verify valid code
    const verifyOk = await jsonReq(`/api/auth/verify-join-code/${admin1.joinCode}`);
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.data.data.libraryName, 'Emerald Reading Campus');
    assert.equal(verifyOk.data.data.adminName, 'Admin One');

    // Invalid and inactive codes rejected
    const verifyBad = await jsonReq('/api/auth/verify-join-code/LIB-INVALID1');
    assert.equal(verifyBad.status, 404);

    const verifyInactive = await jsonReq(`/api/auth/verify-join-code/${inactiveAdmin.joinCode}`);
    assert.equal(verifyInactive.status, 403);
  });

  await t.test('2. Register 3 students across 2 admins; verify password hashing & reject spoofed adminId', async () => {
    // Student 1 registers with Admin 1's joinCode while attempting to spoof adminId: admin2._id
    const reg1 = await jsonReq('/api/auth/student/register', {
      method: 'POST',
      body: {
        fullName: 'Student One',
        email: 'student1@emerald.test',
        phone: '9876543001',
        password: 'StudentPass@123',
        joinCode: admin1.joinCode,
        adminId: admin2._id.toString(),
      },
    });
    assert.equal(reg1.status, 201);
    assert.equal(reg1.data.data.user.adminId.toString(), admin1._id.toString());
    stu1Id = reg1.data.data.user.id;
    stu1Token = reg1.data.data.token;

    // Student 2 also registers with Admin 1's joinCode
    const reg2 = await jsonReq('/api/auth/student/register', {
      method: 'POST',
      body: {
        fullName: 'Student Two',
        email: 'student2@emerald.test',
        phone: '9876543002',
        password: 'StudentPass@123',
        joinCode: admin1.joinCode,
      },
    });
    assert.equal(reg2.status, 201);
    assert.equal(reg2.data.data.user.adminId.toString(), admin1._id.toString());

    // Student 3 registers with Admin 2's joinCode
    const reg3 = await jsonReq('/api/auth/student/register', {
      method: 'POST',
      body: {
        fullName: 'Student Three',
        email: 'student3@emerald.test',
        phone: '9876543003',
        password: 'StudentPass@123',
        joinCode: admin2.joinCode,
      },
    });
    assert.equal(reg3.status, 201);
    assert.equal(reg3.data.data.user.adminId.toString(), admin2._id.toString());
    stu3Token = reg3.data.data.token;

    // Student 1 cannot re-register under Admin 2
    const dupCrossAdmin = await jsonReq('/api/auth/student/register', {
      method: 'POST',
      body: {
        fullName: 'Student One',
        email: 'student1@emerald.test',
        phone: '9876543001',
        password: 'StudentPass@123',
        joinCode: admin2.joinCode,
      },
    });
    assert.equal(dupCrossAdmin.status, 409);

    // Password is hashed in MongoDB
    const dbStu1 = await User.findById(stu1Id).select('+passwordHash');
    assert.ok(dbStu1.passwordHash.startsWith('$2'));
  });

  await t.test('3. Admin isolation: each admin sees ONLY their own assigned students', async () => {
    const list1 = await jsonReq('/api/admin/students', { token: admin1Token });
    assert.equal(list1.status, 200);
    assert.equal(list1.data.data.length, 2);
    const emails1 = list1.data.data.map((s) => s.email).sort();
    assert.deepEqual(emails1, ['student1@emerald.test', 'student2@emerald.test']);

    const list2 = await jsonReq('/api/admin/students', { token: admin2Token });
    assert.equal(list2.status, 200);
    assert.equal(list2.data.data.length, 1);
    assert.equal(list2.data.data[0].email, 'student3@emerald.test');

    // Admin 2 cannot view Student 1's individual profile
    const crossProfile = await jsonReq(`/api/v1/users/students/${stu1Id}`, { token: admin2Token });
    assert.equal(crossProfile.status, 403);
    assert.equal(crossProfile.data.error.code, 'CROSS_ADMIN_FORBIDDEN');
  });

  await t.test('4. Student assigned-admin endpoint & adminId immutability protection', async () => {
    const myAdmin1 = await jsonReq('/api/student/my-admin', { token: stu1Token });
    assert.equal(myAdmin1.status, 200);
    assert.equal(myAdmin1.data.data.admin.fullName, 'Admin One');
    assert.equal(myAdmin1.data.data.library.name, 'Emerald Reading Campus');

    const myAdmin3 = await jsonReq('/api/student/my-admin', { token: stu3Token });
    assert.equal(myAdmin3.status, 200);
    assert.equal(myAdmin3.data.data.admin.fullName, 'Admin Two');

    // Admin cannot access student-only endpoint
    const adminTry = await jsonReq('/api/student/my-admin', { token: admin1Token });
    assert.equal(adminTry.status, 403);

    // Student cannot modify adminId via profile update
    const tamperRes = await jsonReq('/api/auth/me', {
      method: 'PATCH',
      token: stu1Token,
      body: { fullName: 'Tamper Attempt', adminId: admin2._id.toString() },
    });
    assert.equal(tamperRes.status, 403);
    assert.equal(tamperRes.data.error.code, 'IMMUTABLE_FIELD');

    // Direct Mongoose save mutation on adminId is also blocked
    const stuDoc = await User.findById(stu1Id);
    stuDoc.adminId = admin2._id;
    await assert.rejects(() => stuDoc.save(), /Assigned admin cannot be changed/);
  });
});
