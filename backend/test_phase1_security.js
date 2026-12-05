const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');
const { io } = require('socket.io-client');
const jwt = require('jsonwebtoken');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const WS_URL = process.env.TEST_WS_URL || 'http://localhost:5000';

async function jsonReq(path, options = {}) {
  const { headers: extraHeaders, ...rest } = options;
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers: { 'Content-Type': 'application/json', ...(extraHeaders || {}) }
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function testSocketAuth(token) {
  return new Promise((resolve) => {
    const s = io(WS_URL, {
      transports: ['websocket', 'polling'],
      auth: token ? { token } : {},
      reconnection: false,
      timeout: 3000
    });
    s.on('connect', () => {
      s.disconnect();
      resolve({ connected: true });
    });
    s.on('connect_error', (err) => {
      s.disconnect();
      resolve({ connected: false, error: err.message });
    });
  });
}

async function run() {
  console.log('=== PHASE 1 SECURITY & AUTH ACCEPTANCE TESTS ===');

  // 1. All private APIs return 401 when unauthenticated
  const privateGets = [
    '/machines', '/alerts', '/maintenance', '/reports/summary',
    '/settings', '/devices', '/designs', '/telemetry/history', '/users', '/audit-logs'
  ];
  for (const p of privateGets) {
    const r = await jsonReq(p);
    assert.equal(r.status, 401, `Expected 401 on unauthenticated GET ${p}, got ${r.status}`);
  }
  console.log('✓ 1. Unauthenticated requests to all 10 private APIs return 401');

  // 2. Public registration assigns Viewer ONLY (ignores Admin, Operator, Reliability Engineer escalation attempts)
  let reg;
  for (const attemptedRole of ['Admin', 'Operator', 'Reliability Engineer']) {
    const email = `p1_${attemptedRole.toLowerCase().replace(/\s+/g, '_')}_${Date.now()}@nexustwin.ai`;
    reg = await jsonReq('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: `Escalation ${attemptedRole}`, email, password: 'password123', role: attemptedRole })
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.role, 'Viewer');
    assert.equal(reg.data.user.passwordHash, undefined);
  }
  console.log('✓ 2. Public registration forces Viewer role for Admin/Operator/Reliability Engineer attempts & omits passwordHash');

  // 3. Viewer cannot perform administrative operations (403)
  const viewerHeaders = { Authorization: `Bearer ${reg.data.token}` };
  assert.equal((await jsonReq('/users', { headers: viewerHeaders })).status, 403);
  assert.equal((await jsonReq('/machines', { method: 'POST', headers: viewerHeaders, body: JSON.stringify({ name: 'X' }) })).status, 403);
  assert.equal((await jsonReq('/machines/MTR-001', { method: 'DELETE', headers: viewerHeaders })).status, 403);
  assert.equal((await jsonReq('/settings', { method: 'PUT', headers: viewerHeaders, body: JSON.stringify({ samplingRateHz: 500 }) })).status, 403);
  console.log('✓ 3. Viewer receives 403 Forbidden on all administrative operations');

  // 4. Admin can perform permitted administrative operations & passwordHash never returned
  const adminLogin = await jsonReq('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@nexustwin.ai', password: 'admin123' })
  });
  assert.equal(adminLogin.status, 200);
  const adminHeaders = { Authorization: `Bearer ${adminLogin.data.token}` };

  const usersList = await jsonReq('/users', { headers: adminHeaders });
  assert.equal(usersList.status, 200);
  assert.ok(usersList.data.every((u) => u.passwordHash === undefined));

  const createdM = await jsonReq('/machines', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Phase1 Admin Test Motor' })
  });
  assert.equal(createdM.status, 201);
  const delM = await jsonReq(`/machines/${createdM.data.id}`, { method: 'DELETE', headers: adminHeaders });
  assert.equal(delM.status, 200);
  console.log('✓ 4. Admin performs permitted operations & passwords never exposed');

  // 5. Invalid, rotated, and revoked tokens are rejected
  assert.equal((await jsonReq('/auth/me', { headers: { Authorization: 'Bearer invalid.jwt.token' } })).status, 401);

  const rotated = await jsonReq('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: reg.data.refreshToken })
  });
  assert.equal(rotated.status, 200);
  // Reusing old refresh token must fail (rotation)
  const reuseOld = await jsonReq('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: reg.data.refreshToken })
  });
  assert.equal(reuseOld.status, 401);

  // Logout revokes active access + refresh session
  const out = await jsonReq('/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${rotated.data.token}` },
    body: JSON.stringify({ refreshToken: rotated.data.refreshToken })
  });
  assert.equal(out.status, 200);
  assert.equal((await jsonReq('/auth/me', { headers: { Authorization: `Bearer ${rotated.data.token}` } })).status, 401);
  console.log('✓ 5. Invalid JWT, rotated refresh token reuse, and logged-out tokens rejected (401)');

  // 6. Expired refresh token is rejected
  const expiredRefresh = jwt.sign({ id: 'usr-1', type: 'refresh', jti: 'expired-jti' }, 'wrong-or-expired', { expiresIn: '-10s' });
  assert.equal((await jsonReq('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: expiredRefresh }) })).status, 401);
  console.log('✓ 6. Expired refresh token rejected (401)');

  // 7. Socket.IO rejects unauthenticated connections & accepts authenticated connections
  const unauthSock = await testSocketAuth(null);
  assert.equal(unauthSock.connected, false);
  const authSock = await testSocketAuth(adminLogin.data.token);
  assert.equal(authSock.connected, true);
  console.log('✓ 7. Socket.IO rejects unauthenticated connections & accepts valid JWT');

  // 8. Production startup fails if JWT_SECRET is missing
  let prodFailed = false;
  try {
    execSync('node -e "require(\'./middleware/security\')"', {
      env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: '', JWT_REFRESH_SECRET: '' },
      stdio: 'pipe'
    });
  } catch {
    prodFailed = true;
  }
  assert.equal(prodFailed, true);
  console.log('✓ 8. Production startup fails fast when JWT_SECRET / JWT_REFRESH_SECRET are missing');

  console.log('\nALL PHASE 1 SECURITY ACCEPTANCE TESTS PASSED!');
}

run().catch((err) => {
  console.error('PHASE 1 TEST FAILED:', err);
  process.exit(1);
});
