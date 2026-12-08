const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

process.env.NODE_ENV = 'test';
process.env.ALLOW_BOOT_WITHOUT_DB = 'true';

const app = require('../app');

const startTestServer = () =>
  new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });

test('Phase 1 Backend & Frontend Smoke Suite', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  await t.test('GET /api/v1 returns API manifest', async () => {
    const res = await fetch(`${baseUrl}/api/v1`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.data.phase >= 1);
  });

  await t.test('GET /api/v1/health returns health payload', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.data.serverTime);
    assert.ok(body.data.database);
  });

  await t.test('Unknown /api route triggers centralized 404 JSON error handler', async () => {
    const res = await fetch(`${baseUrl}/api/v1/nonexistent-endpoint`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'ROUTE_NOT_FOUND');
  });

  await t.test('Malformed JSON payload triggers centralized 400 error handler', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"invalid":',
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'INVALID_JSON');
  });

  await t.test('Static frontend HTML pages and CSS/JS assets are served', async () => {
    const paths = [
      '/',
      '/login.html',
      '/register.html',
      '/reset-password.html',
      '/super-admin/dashboard.html',
      '/admin/dashboard.html',
      '/admin/users.html',
      '/admin/rooms.html',
      '/admin/seats.html',
      '/admin/memberships.html',
      '/admin/fees.html',
      '/admin/qr-management.html',
      '/admin/attendance.html',
      '/admin/notifications.html',
      '/admin/reports.html',
      '/admin/settings.html',
      '/student/dashboard.html',
      '/student/scan-attendance.html',
      '/student/attendance.html',
      '/student/membership.html',
      '/student/payments.html',
      '/student/todo.html',
      '/student/goals.html',
      '/student/notifications.html',
      '/student/profile.html',
      '/assets/css/variables.css',
      '/assets/js/api.js',
    ];
    for (const p of paths) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.equal(res.status, 200, `Expected 200 for ${p}`);
    }
  });
});

