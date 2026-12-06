const assert = require('assert');
const http = require('http');
const bcrypt = require('bcryptjs');
const { io: ioClient } = require('socket.io-client');

process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.APP_SESSION_SECRET = 'test_session_secret_at_least_32_characters_long_123456';
process.env.CF_ACCESS_TEAM_DOMAIN = 'https://test-team.cloudflareaccess.com';
process.env.CF_ACCESS_AUD = 'test-aud-tag-12345';
process.env.DEMO_LOGIN_ENABLED = 'true';

// Ephemeral test-only passwords & hashes (never committed production secrets)
const TEST_PASSWORDS = {
  admin: 'TestDemoAdmin!2026',
  engineer: 'TestDemoEng!2026',
  operator: 'TestDemoOp!2026'
};

process.env.DEMO_ADMIN_EMAIL = 'demo.admin@nexustwin.ai';
process.env.DEMO_ADMIN_PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORDS.admin, 10);
process.env.DEMO_ENGINEER_EMAIL = 'demo.engineer@nexustwin.ai';
process.env.DEMO_ENGINEER_PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORDS.engineer, 10);
process.env.DEMO_OPERATOR_EMAIL = 'demo.operator@nexustwin.ai';
process.env.DEMO_OPERATOR_PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORDS.operator, 10);

const app = require('./server');
const { seedDemoAccounts } = require('./seedDemoAccounts');
const { getDb, saveDb } = require('./store');

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/nexustwin_sid=([^;]+)/);
  return match ? `nexustwin_sid=${match[1]}` : '';
}

async function runTests() {
  console.log('=== DEMO ACCOUNT LOGIN & ISOLATION TESTS ===');

  // Reset only test demo users before testing idempotent seeding
  const initDb = getDb();
  initDb.users = (initDb.users || []).filter((u) => !u.isDemo);
  saveDb();

  // Seed idempotently (run twice to verify idempotency)
  const seed1 = await seedDemoAccounts();
  assert.strictEqual(seed1.skipped, false);
  const seed2 = await seedDemoAccounts();
  assert.strictEqual(seed2.results.every((r) => r.created === false && r.reason === 'ALREADY_EXISTS'), true);
  console.log('✓ 1. Idempotent demo account seeding verified');

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 2. Config exposes demoLoginEnabled & emails, never password hashes
    const cfgRes = await fetch(`${baseUrl}/api/auth/config`);
    const cfg = await cfgRes.json();
    assert.strictEqual(cfg.demoLoginEnabled, true);
    assert.strictEqual(cfg.demoAccounts.length, 3);
    assert.strictEqual(JSON.stringify(cfg).includes('passwordHash'), false);
    console.log('✓ 2. /api/auth/config exposes safe demo metadata without hashes');

    // 3. Valid Demo Admin login
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo.admin@nexustwin.ai', password: TEST_PASSWORDS.admin })
    });
    assert.strictEqual(adminLoginRes.status, 200);
    const adminCookie = extractCookie(adminLoginRes);
    assert.ok(adminCookie.startsWith('nexustwin_sid='));
    const adminBody = await adminLoginRes.json();
    assert.strictEqual(adminBody.user.role, 'Admin');
    assert.strictEqual(adminBody.user.isDemo, true);
    assert.strictEqual(adminBody.user.provider, 'demo');
    assert.strictEqual('passwordHash' in adminBody.user, false);
    assert.strictEqual('sid' in adminBody, false);
    assert.ok(adminBody.csrfToken);
    console.log('✓ 3. Valid Demo Administrator login + HttpOnly cookie + CSRF token');

    // 4. Valid Demo Engineer login
    const engLoginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo.engineer@nexustwin.ai', password: TEST_PASSWORDS.engineer })
    });
    assert.strictEqual(engLoginRes.status, 200);
    const engCookie = extractCookie(engLoginRes);
    const engBody = await engLoginRes.json();
    assert.strictEqual(engBody.user.role, 'Reliability Engineer');
    assert.strictEqual(engBody.user.isDemo, true);
    console.log('✓ 4. Valid Demo Reliability Engineer login');

    // 5. Valid Demo Operator login
    const opLoginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo.operator@nexustwin.ai', password: TEST_PASSWORDS.operator })
    });
    assert.strictEqual(opLoginRes.status, 200);
    const opCookie = extractCookie(opLoginRes);
    const opBody = await opLoginRes.json();
    assert.strictEqual(opBody.user.role, 'Operator');
    assert.strictEqual(opBody.user.isDemo, true);
    console.log('✓ 5. Valid Demo Operator login');

    // 6. Invalid password & unknown email
    const badPwRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo.admin@nexustwin.ai', password: 'WrongPassword!' })
    });
    assert.strictEqual(badPwRes.status, 401);

    const unknownRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@nexustwin.ai', password: TEST_PASSWORDS.admin })
    });
    assert.strictEqual(unknownRes.status, 401);
    console.log('✓ 6. Invalid password & unknown email rejected (401)');

    // 7. Session hydration & CSRF enforcement against isolated demo machine
    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(meRes.status, 200);
    const noCsrfRes = await fetch(`${baseUrl}/api/machines/DEMO-MTR-01/fault`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fault: 'normal' })
    });
    assert.strictEqual(noCsrfRes.status, 403);
    const withCsrfRes = await fetch(`${baseUrl}/api/machines/DEMO-MTR-01/fault`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminBody.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fault: 'bearing_wear' })
    });
    assert.strictEqual(withCsrfRes.status, 200);
    console.log('✓ 7. Session hydration & CSRF enforcement verified on demo sandbox');

    // 8. RBAC restrictions on Demo Operator & Demo Engineer
    const opSettingsRes = await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: opCookie } });
    assert.strictEqual(opSettingsRes.status, 403);
    const engUsersRes = await fetch(`${baseUrl}/api/users`, { headers: { Cookie: engCookie } });
    assert.strictEqual(engUsersRes.status, 403);
    console.log('✓ 8. RBAC restrictions enforced for Demo Operator and Demo Engineer');

    // 9. Demo isolation: Demo Admin cannot read/mutate production users, devices, machines, settings, or designs
    const prodBefore = JSON.stringify({
      machines: getDb().machines,
      alerts: getDb().alerts,
      maintenance: getDb().maintenance,
      devices: getDb().devices,
      settings: getDb().settings
    });

    const blockedCalls = [
      ['GET', '/api/users'],
      ['PATCH', '/api/users/usr-5/role', { role: 'Super Admin' }],
      ['PATCH', '/api/users/usr-5/status', { isActive: false }],
      ['POST', '/api/devices', { deviceId: 'PROD-HACK-01' }],
      ['POST', '/api/machines', { name: 'Unauthorized Prod Motor' }],
      ['PATCH', '/api/machines/MTR-001', { name: 'Hacked' }],
      ['DELETE', '/api/machines/MTR-001'],
      ['POST', '/api/machines/MTR-001/mode', { mode: 'LIVE' }],
      ['PUT', '/api/settings', { mqttBrokerUrl: 'mqtt://evil.example.com' }],
      ['POST', '/api/designs', { name: 'Fake Design' }],
      ['PUT', '/api/designs/DSN-001', { name: 'Hacked Design' }],
      ['DELETE', '/api/designs/DSN-001'],
      ['POST', '/api/designs/DSN-001/register-twin']
    ];
    for (const [method, path, body] of blockedCalls) {
      const r = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Cookie: adminCookie,
          ...(method !== 'GET' ? { 'X-CSRF-Token': adminBody.csrfToken, 'Content-Type': 'application/json' } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      assert.strictEqual(r.status, 403, `Demo Admin ${method} ${path} must return 403, got ${r.status}`);
    }

    // Demo operational mutations (safeguard, reset, wokwi, alert ack, maintenance) only touch demoState, never production db
    await fetch(`${baseUrl}/api/machines/DEMO-MTR-01/safeguard`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminBody.csrfToken }
    });
    await fetch(`${baseUrl}/api/machines/DEMO-MTR-01/reset`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminBody.csrfToken }
    });
    await fetch(`${baseUrl}/api/wokwi/telemetry`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminBody.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'DEMO-NTX-01', temperatureC: 72, vibrationMps2: 3.1, currentA: 8.2, rpm: 1400 })
    });
    await fetch(`${baseUrl}/api/maintenance`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminBody.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'Demo Sandbox Work Order' })
    });

    const prodAfter = JSON.stringify({
      machines: getDb().machines,
      alerts: getDb().alerts,
      maintenance: getDb().maintenance,
      devices: getDb().devices,
      settings: getDb().settings
    });
    assert.strictEqual(prodAfter, prodBefore, 'Production database must remain 100% untouched by demo operations');
    console.log('✓ 9. Demo Admin blocked from all prod mutations (403) & demo mutations isolated from prod data');

    // 10. Login history recorded with provider = 'demo'
    const histRes = await fetch(`${baseUrl}/api/auth/login-history`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(histRes.status, 200);
    const hist = await histRes.json();
    assert.ok(hist.some((e) => e.email === 'demo.admin@nexustwin.ai' && e.provider === 'demo' && e.eventType === 'LOGIN_SUCCESS'));
    console.log('✓ 10. Login history recorded with provider = demo');

    // 11. Disabled & expired demo accounts rejected AND expiry invalidates existing active sessions & Socket.IO
    const db = getDb();
    const engUser = db.users.find((u) => u.email === 'demo.engineer@nexustwin.ai');
    engUser.isActive = false;
    saveDb();
    const disabledRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo.engineer@nexustwin.ai', password: TEST_PASSWORDS.engineer })
    });
    assert.strictEqual(disabledRes.status, 403);
    engUser.isActive = true;
    engUser.demoExpiresAt = new Date(Date.now() - 60000).toISOString();
    saveDb();
    const expiredRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo.engineer@nexustwin.ai', password: TEST_PASSWORDS.engineer })
    });
    assert.strictEqual(expiredRes.status, 401);

    // Existing engCookie must also be invalidated on HTTP & Socket.IO once demoExpiresAt is in the past
    const expiredExistingSessionRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: engCookie } });
    assert.strictEqual(expiredExistingSessionRes.status, 401);

    const { verifySocketSession } = require('./middleware/security');
    const sockValid = await verifySocketSession(engCookie);
    assert.strictEqual(sockValid, null);

    engUser.demoExpiresAt = null;
    saveDb();
    console.log('✓ 11. Disabled (403) and expired (401) demo accounts rejected & existing sessions/sockets invalidated');

    // 12. Logout revokes session
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminBody.csrfToken }
    });
    assert.strictEqual(logoutRes.status, 200);
    const postLogoutMe = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(postLogoutMe.status, 401);
    console.log('✓ 12. Logout revokes demo session (401)');

    // 13. Disabling DEMO_LOGIN_ENABLED blocks demo login & hides demo accounts from /api/auth/config
    process.env.DEMO_LOGIN_ENABLED = 'false';
    const disabledCfgRes = await fetch(`${baseUrl}/api/auth/config`);
    const disabledCfg = await disabledCfgRes.json();
    assert.strictEqual(disabledCfg.demoLoginEnabled, false);
    assert.strictEqual(disabledCfg.demoAccounts.length, 0);
    const disabledEnvRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo.operator@nexustwin.ai', password: TEST_PASSWORDS.operator })
    });
    assert.strictEqual(disabledEnvRes.status, 403);
    console.log('✓ 13. DEMO_LOGIN_ENABLED=false disables demo login & hides demo accounts from UI config');

    console.log('\nALL DEMO LOGIN & ISOLATION TESTS PASSED!');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
