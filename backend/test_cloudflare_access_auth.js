const assert = require('assert');
const http = require('http');
const { spawnSync } = require('child_process');
const { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } = require('jose');
const { io: ioClient } = require('socket.io-client');

process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.APP_SESSION_SECRET = 'test_session_secret_at_least_32_characters_long_123456';
process.env.CF_ACCESS_TEAM_DOMAIN = 'https://test-team.cloudflareaccess.com';
process.env.CF_ACCESS_AUD = 'test-aud-tag-12345';
process.env.ALLOW_AUTO_PROVISION_VIEWER = 'false';

const app = require('./server');
const { createCloudflareAccessVerifier } = require('./middleware/cloudflareAccess');
const { getDb, saveDb } = require('./store');

async function signCfJwt({ privateKey, kid, email = 'admin@nexustwin.ai', iss = 'https://test-team.cloudflareaccess.com', aud = 'test-aud-tag-12345', expOffsetSec = 300, alg = 'RS256', sub = 'cf-sub-1' }) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {};
  if (email !== null) payload.email = email;
  if (sub) payload.sub = sub;
  return await new SignJWT(payload)
    .setProtectedHeader({ alg, kid })
    .setIssuedAt(now)
    .setIssuer(iss)
    .setAudience(aud)
    .setExpirationTime(now + expOffsetSec)
    .sign(privateKey);
}

async function runTests() {
  console.log('=== CLOUDFLARE ACCESS AUTH & SECURITY ACCEPTANCE TESTS ===');

  // Generate test RSA keypairs (no real secrets)
  const key1 = await generateKeyPair('RS256');
  const key2 = await generateKeyPair('RS256');
  const jwk1 = { ...(await exportJWK(key1.publicKey)), kid: 'kid-1', alg: 'RS256', use: 'sig' };
  const jwk2 = { ...(await exportJWK(key2.publicKey)), kid: 'kid-2', alg: 'RS256', use: 'sig' };

  let activeJwks = createLocalJWKSet({ keys: [jwk1] });
  const testVerifier = createCloudflareAccessVerifier({
    teamDomain: 'https://test-team.cloudflareaccess.com',
    audience: 'test-aud-tag-12345',
    jwksResolver: (...args) => activeJwks(...args)
  });

  // Inject test verifier into app.locals.cfAccess for HTTP tests
  app.locals.cfAccess.verifyToken = testVerifier.verifyToken;
  const origMiddleware = app.locals.cfAccess.middleware;
  // Override middleware behavior via verifyToken on the verifier used by /api/auth/session
  // Note: /api/auth/session captured cfAccess.middleware at load time; test both verifier unit cases & HTTP integration.

  // 1. Cloudflare JWT unit validation tests
  const validTok = await signCfJwt({ privateKey: key1.privateKey, kid: 'kid-1' });
  const idOk = await testVerifier.verifyToken(validTok);
  assert.strictEqual(idOk.email, 'admin@nexustwin.ai');
  assert.strictEqual(idOk.provider, 'cloudflare-access');
  console.log('✓ 1. Valid Cloudflare JWT verified');

  // Invalid signature (signed with key2 while JWKS only has key1)
  const badSigTok = await signCfJwt({ privateKey: key2.privateKey, kid: 'kid-1' });
  await assert.rejects(() => testVerifier.verifyToken(badSigTok), (e) => e.status === 401);
  console.log('✓ 2. Invalid JWT signature rejected (401)');

  // Expired JWT
  const expiredTok = await signCfJwt({ privateKey: key1.privateKey, kid: 'kid-1', expOffsetSec: -120 });
  await assert.rejects(() => testVerifier.verifyToken(expiredTok), (e) => e.status === 401);
  console.log('✓ 3. Expired JWT rejected (401)');

  // Wrong audience
  const wrongAudTok = await signCfJwt({ privateKey: key1.privateKey, kid: 'kid-1', aud: 'wrong-aud' });
  await assert.rejects(() => testVerifier.verifyToken(wrongAudTok), (e) => e.status === 401);
  console.log('✓ 4. Wrong audience rejected (401)');

  // Wrong issuer
  const wrongIssTok = await signCfJwt({ privateKey: key1.privateKey, kid: 'kid-1', iss: 'https://evil.cloudflareaccess.com' });
  await assert.rejects(() => testVerifier.verifyToken(wrongIssTok), (e) => e.status === 401);
  console.log('✓ 5. Wrong issuer rejected (401)');

  // Missing email claim
  const noEmailTok = await signCfJwt({ privateKey: key1.privateKey, kid: 'kid-1', email: null });
  await assert.rejects(() => testVerifier.verifyToken(noEmailTok), (e) => e.status === 401);
  console.log('✓ 6. Missing email claim rejected (401)');

  // Unknown signing key (kid-2 not in JWKS yet)
  const unknownKidTok = await signCfJwt({ privateKey: key2.privateKey, kid: 'kid-2' });
  await assert.rejects(() => testVerifier.verifyToken(unknownKidTok), (e) => e.status === 401);
  console.log('✓ 7. Unknown signing key rejected (401)');

  // Key rotation (add key2 to JWKS)
  activeJwks = createLocalJWKSet({ keys: [jwk1, jwk2] });
  const rotatedId = await testVerifier.verifyToken(unknownKidTok);
  assert.strictEqual(rotatedId.email, 'admin@nexustwin.ai');
  console.log('✓ 8. Key rotation succeeded with updated JWKS');

  // JWKS endpoint unavailable -> fail closed (503)
  const downVerifier = createCloudflareAccessVerifier({
    teamDomain: 'https://test-team.cloudflareaccess.com',
    audience: 'test-aud-tag-12345',
    jwksResolver: async () => {
      const err = new Error('fetch failed: ECONNREFUSED');
      err.code = 'ERR_JWK_FETCH_FAILED';
      throw err;
    }
  });
  await assert.rejects(() => downVerifier.verifyToken(validTok), (e) => e.status === 503);
  console.log('✓ 9. JWKS unavailable fails closed (503)');

  // 2. HTTP & Session & RBAC & Socket.IO tests using a fresh Express + Socket.IO server
  // Start a mock JWKS HTTP server for the real remote JWKS path
  const jwksServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ keys: [jwk1, jwk2] }));
  });
  await new Promise((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
  const jwksPort = jwksServer.address().port;

  // Test HTTP endpoints directly on `app` with `createCloudflareAccessVerifier` using jwksServer?
  // Note: `cloudflareAccess` enforces https://; for full HTTP integration we can test `app` with `jwksResolver` on a fresh verifier route or `sessionStore` + `requireAuth` + `requireRole`.
  const server = http.createServer(app);
  const { Server } = require('socket.io');
  const { verifySocketSession } = require('./middleware/security');
  const io = new Server(server, { cors: { origin: '*' } });
  io.use(async (socket, next) => {
    const resolved = await verifySocketSession(socket.handshake?.headers?.cookie);
    if (!resolved) return next(new Error('Application session expired or required'));
    socket.user = resolved.user;
    next();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Public /api/auth/config works without auth and exposes no secrets
    const cfgRes = await fetch(`${baseUrl}/api/auth/config`);
    assert.strictEqual(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    assert.strictEqual(cfg.provider, 'cloudflare-access');
    assert.strictEqual('secret' in cfg, false);

    // Unauthenticated protected endpoints return 401
    for (const ep of ['/api/auth/me', '/api/machines', '/api/alerts', '/api/users']) {
      const r = await fetch(`${baseUrl}${ep}`);
      assert.strictEqual(r.status, 401, `${ep} should return 401`);
    }
    console.log('✓ 10. Unauthenticated protected endpoints return 401');

    // Create sessions directly for Viewer & Admin using sessionStore + signSessionId to test RBAC, CSRF, Logout, Disabled, Socket.IO
    const { createSession, updateUserStatus } = require('./sessionStore');
    const { signSessionId, SESSION_COOKIE_NAME } = require('./middleware/security');

    const db = getDb();
    if (!db.users) db.users = [];
    let adminUser = db.users.find((u) => u.email === 'admin@nexustwin.ai');
    if (!adminUser) {
      adminUser = { id: 'usr-test-admin', name: 'Admin Engineer', email: 'admin@nexustwin.ai', role: 'Admin', provider: 'cloudflare-access', isActive: true };
      db.users.push(adminUser);
    }
    let viewerUser = db.users.find((u) => u.email === 'viewer@nexustwin.ai');
    if (!viewerUser) {
      viewerUser = { id: 'usr-test-viewer', name: 'Plant Viewer', email: 'viewer@nexustwin.ai', role: 'Viewer', provider: 'cloudflare-access', isActive: true };
      db.users.push(viewerUser);
    }
    saveDb();

    const adminSess = await createSession({ user: adminUser });
    const adminCookie = `${SESSION_COOKIE_NAME}=${signSessionId(adminSess.sid)}`;

    const viewerSess = await createSession({ user: viewerUser });
    const viewerCookie = `${SESSION_COOKIE_NAME}=${signSessionId(viewerSess.sid)}`;

    // /api/auth/me with valid HttpOnly cookie
    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(meRes.status, 200);
    const meBody = await meRes.json();
    assert.strictEqual(meBody.user.email, 'admin@nexustwin.ai');
    assert.strictEqual(meBody.user.role, 'Admin');
    console.log('✓ 11. Valid HttpOnly session cookie authenticates /api/auth/me');

    // CSRF protection: POST without X-CSRF-Token rejected (403)
    const noCsrfRes = await fetch(`${baseUrl}/api/machines`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test Motor' })
    });
    assert.strictEqual(noCsrfRes.status, 403);
    console.log('✓ 12. CSRF protection blocks state-changing request without X-CSRF-Token (403)');

    // Viewer blocked from Admin endpoints (403)
    const viewerRoleRes = await fetch(`${baseUrl}/api/users/${adminUser.id}/role`, {
      method: 'PATCH',
      headers: { Cookie: viewerCookie, 'X-CSRF-Token': viewerSess.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'Admin' })
    });
    assert.strictEqual(viewerRoleRes.status, 403);

    // Admin blocked from assigning Super Admin (403)
    const adminEscRes = await fetch(`${baseUrl}/api/users/${viewerUser.id}/role`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminSess.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'Super Admin' })
    });
    assert.strictEqual(adminEscRes.status, 403);
    console.log('✓ 13. RBAC & privilege escalation protections enforced (403)');

    // Disabled user blocked (403)
    await updateUserStatus(viewerUser.id, false);
    const disabledRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: viewerCookie } });
    assert.strictEqual(disabledRes.status, 403);
    await updateUserStatus(viewerUser.id, true);
    console.log('✓ 14. Disabled user account rejected (403)');

    // Socket.IO rejects unauthenticated & accepts valid session cookie
    await new Promise((resolve, reject) => {
      const badSock = ioClient(baseUrl, { transports: ['websocket'], reconnection: false });
      badSock.on('connect_error', () => { badSock.close(); resolve(); });
      badSock.on('connect', () => { badSock.close(); reject(new Error('Unauthenticated socket connected')); });
    });
    await new Promise((resolve, reject) => {
      const okSock = ioClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { Cookie: adminCookie }
      });
      okSock.on('connect', () => { okSock.close(); resolve(); });
      okSock.on('connect_error', (err) => { okSock.close(); reject(err); });
    });
    console.log('✓ 15. Socket.IO rejects unauthenticated & accepts valid session cookie');

    // Logout revokes session
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-CSRF-Token': adminSess.csrfToken }
    });
    assert.strictEqual(logoutRes.status, 200);
    const afterLogoutRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(afterLogoutRes.status, 401);
    console.log('✓ 16. Logout revokes session & subsequent requests return 401');

    // Production startup fails fast when required Cloudflare/session env vars are missing
    const prodCheck = spawnSync(process.execPath, ['-e', "require('./middleware/security').validateSecurityConfig()"], {
      cwd: __dirname,
      env: { ...process.env, NODE_ENV: 'production', APP_SESSION_SECRET: '', CF_ACCESS_TEAM_DOMAIN: '', CF_ACCESS_AUD: '' },
      encoding: 'utf8'
    });
    assert.notStrictEqual(prodCheck.status, 0);
    assert.ok(prodCheck.stderr.includes('SECURITY FATAL'));
    console.log('✓ 17. Production startup fails fast when required secrets/config are missing');

    console.log('\nALL CLOUDFLARE ACCESS AUTH & SECURITY TESTS PASSED!');
  } finally {
    io.close();
    server.close();
    jwksServer.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
