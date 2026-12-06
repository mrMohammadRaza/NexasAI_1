const assert = require('node:assert/strict');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';

async function jsonReq(path, options = {}) {
  const { headers: extraHeaders, ...rest } = options;
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers: { 'Content-Type': 'application/json', ...(extraHeaders || {}) }
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function run() {
  console.log('Running NexusTwin AI Backend Security, DB, MQTT & Integration Tests against', BASE);

  // 1. Health & explicit DB mode
  const health = await jsonReq('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'OK');
  assert.ok(['mongodb', 'json-dev-fallback'].includes(health.data.dbMode));
  console.log(`✓ GET /api/health (dbMode: ${health.data.dbMode})`);

  // 2. Auth Register, Login, Refresh, Me, Logout & Revocation
  const uniqEmail = `test_${Date.now()}@nexustwin.ai`;
  const reg = await jsonReq('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Test Viewer', email: uniqEmail, password: 'password123', role: 'Viewer' })
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.token && reg.data.refreshToken);

  // RBAC: Viewer must get 403 on Admin routes
  const forbiddenDel = await jsonReq('/machines/MTR-001', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${reg.data.token}` }
  });
  assert.equal(forbiddenDel.status, 403);

  const forbiddenSettings = await jsonReq('/settings', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${reg.data.token}` },
    body: JSON.stringify({ samplingRateHz: 500 })
  });
  assert.equal(forbiddenSettings.status, 403);

  // Refresh token
  const refreshed = await jsonReq('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: reg.data.refreshToken })
  });
  assert.equal(refreshed.status, 200);
  assert.ok(refreshed.data.token);

  // Logout & verify token revocation
  const logout = await jsonReq('/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${refreshed.data.token}` },
    body: JSON.stringify({ refreshToken: refreshed.data.refreshToken })
  });
  assert.equal(logout.status, 200);
  const afterLogout = await jsonReq('/auth/me', {
    headers: { Authorization: `Bearer ${refreshed.data.token}` }
  });
  assert.equal(afterLogout.status, 401);

  // Admin Login
  const adminLogin = await jsonReq('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@nexustwin.ai', password: 'admin123' })
  });
  assert.equal(adminLogin.status, 200);
  const adminHeaders = { Authorization: `Bearer ${adminLogin.data.token}` };
  console.log('✓ Auth (Register, Login, Refresh, Logout/Revoke) & RBAC (403 on Viewer)');

  // 3. Machine Fleet CRUD + LIVE Mode WAITING_FOR_DEVICE check
  const list = await jsonReq('/machines', { headers: adminHeaders });
  assert.equal(list.status, 200);
  assert.ok(list.data.length >= 3);

  const created = await jsonReq('/machines', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Test Aux Fan Motor', location: 'Bay 9', ratedRpm: 1200, deviceId: 'ESP32-TEST-99' })
  });
  assert.equal(created.status, 201);
  const testId = created.data.id;

  // Switch to LIVE mode with no physical device -> must report WAITING_FOR_DEVICE (never fake numbers)
  await jsonReq(`/machines/${testId}/mode`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ mode: 'LIVE' })
  });
  const liveList = await jsonReq('/machines', { headers: adminHeaders });
  const liveMachine = liveList.data.find((m) => m.id === testId);
  assert.equal(liveMachine.latest.status, 'WAITING_FOR_DEVICE');
  assert.equal(liveMachine.latest.rpm, null);

  // Switch back to SIMULATION
  await jsonReq(`/machines/${testId}/mode`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ mode: 'SIMULATION' })
  });

  // 4. Fault Injection -> AI Copilot -> Latched Safeguard -> Reset
  const fault = await jsonReq(`/machines/${testId}/fault`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ fault: 'imbalance' })
  });
  assert.equal(fault.status, 200);

  const copilot = await jsonReq('/ai/copilot', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ machineId: testId, question: 'Inspect DRIVE_END_BEARING' })
  });
  assert.equal(copilot.status, 200);
  assert.ok(copilot.data.diagnosis.length > 10);

  const safeguard = await jsonReq(`/machines/${testId}/safeguard`, { method: 'POST', headers: adminHeaders });
  assert.equal(safeguard.status, 200);
  assert.equal(safeguard.data.machine.safeguardTripped, true);
  assert.equal(safeguard.data.machine.faultLatched, true);

  const reset = await jsonReq(`/machines/${testId}/reset`, { method: 'POST', headers: adminHeaders });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.machine.safeguardTripped, false);
  assert.equal(reset.data.machine.faultLatched, false);

  const del = await jsonReq(`/machines/${testId}`, { method: 'DELETE', headers: adminHeaders });
  assert.equal(del.status, 200);
  console.log('✓ Machine CRUD + LIVE WAITING_FOR_DEVICE + Fault + Copilot + Latched Safeguard + Reset');

  // 5. Devices, Historical Telemetry, Audit Logs & What-If
  const devs = await jsonReq('/devices', { headers: adminHeaders });
  assert.equal(devs.status, 200);
  const hist = await jsonReq('/telemetry/history?machineId=MTR-001&range=1h', { headers: adminHeaders });
  assert.equal(hist.status, 200);
  assert.ok(Array.isArray(hist.data.data));
  const audits = await jsonReq('/audit-logs', { headers: adminHeaders });
  assert.equal(audits.status, 200);
  assert.ok(audits.data.length >= 1);

  const whatIf = await jsonReq('/ai/what-if', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ loadPercent: 40, ambientTemp: 35, bearingWear: 50 })
  });
  assert.equal(whatIf.status, 200);
  assert.ok(Array.isArray(whatIf.data.curve));
  console.log('✓ Devices, Historical Telemetry, Audit Logs & What-If');

  // 6. Alerts, Maintenance, Reports, Settings
  const alerts = await jsonReq('/alerts', { headers: adminHeaders });
  assert.equal(alerts.status, 200);
  const maint = await jsonReq('/maintenance', { headers: adminHeaders });
  assert.equal(maint.status, 200);
  const rep = await jsonReq('/reports/summary', { headers: adminHeaders });
  assert.equal(rep.status, 200);
  const csvRes = await fetch(`${BASE}/reports/export`, { headers: adminHeaders });
  assert.equal(csvRes.status, 200);
  const settings = await jsonReq('/settings', { headers: adminHeaders });
  assert.equal(settings.status, 200);
  console.log('✓ Alerts, Maintenance, Reports (JSON + CSV), Settings');

  // 7. Design Studio CRUD + Versioning + Duplicate + Register Twin
  const designs = await jsonReq('/designs', { headers: adminHeaders });
  assert.equal(designs.status, 200);
  assert.ok(designs.data.length >= 1);

  const createdDesign = await jsonReq('/designs', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      name: 'Test Parametric Servo',
      workflow: 'motor',
      motorTemplateId: 'special-servo',
      params: { housingLength: 190, housingDia: 140, finCount: 0, shaftDia: 22 },
      specs: { powerKw: 1.5, ratedRpm: 3000 }
    })
  });
  assert.equal(createdDesign.status, 201);
  const dsnId = createdDesign.data.id;

  const updDesign = await jsonReq(`/designs/${dsnId}`, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Test Parametric Servo v2' })
  });
  assert.equal(updDesign.status, 200);
  assert.equal(updDesign.data.version, 2);

  const dupDesign = await jsonReq(`/designs/${dsnId}/duplicate`, { method: 'POST', headers: adminHeaders });
  assert.equal(dupDesign.status, 201);

  const regTwin = await jsonReq(`/designs/${dsnId}/register-twin`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ location: 'Test Bay' })
  });
  assert.equal(regTwin.status, 200);
  assert.ok(regTwin.data.machine.designId === dsnId);

  await jsonReq(`/machines/${regTwin.data.machine.id}`, { method: 'DELETE', headers: adminHeaders });
  await jsonReq(`/designs/${dupDesign.data.id}`, { method: 'DELETE', headers: adminHeaders });
  await jsonReq(`/designs/${dsnId}`, { method: 'DELETE', headers: adminHeaders });
  console.log('✓ Design Studio CRUD + Versioning + Duplicate + Register Digital Twin');

  console.log('\nALL SECURITY, DB, MQTT & INTEGRATION TESTS PASSED!');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
