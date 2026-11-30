const assert = require('node:assert/strict');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';

async function jsonReq(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function run() {
  console.log('Running NexusTwin AI Backend Integration Tests against', BASE);

  // 1. Health
  const health = await jsonReq('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'OK');
  console.log('✓ GET /api/health');

  // 2. Auth login + /me
  const login = await jsonReq('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@nexustwin.ai', password: 'admin123' })
  });
  assert.equal(login.status, 200);
  assert.ok(login.data.token);
  const me = await jsonReq('/auth/me', {
    headers: { Authorization: `Bearer ${login.data.token}` }
  });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, 'admin@nexustwin.ai');
  console.log('✓ POST /api/auth/login & GET /api/auth/me');

  // 3. Machine Fleet CRUD
  const list = await jsonReq('/machines');
  assert.equal(list.status, 200);
  assert.ok(list.data.length >= 3);

  const created = await jsonReq('/machines', {
    method: 'POST',
    body: JSON.stringify({ name: 'Test Aux Fan Motor', location: 'Bay 9', ratedRpm: 1200 })
  });
  assert.equal(created.status, 201);
  const testId = created.data.id;

  // 4. Fault Injection -> AI Copilot -> Safeguard -> Reset
  const fault = await jsonReq(`/machines/${testId}/fault`, {
    method: 'POST',
    body: JSON.stringify({ fault: 'imbalance' })
  });
  assert.equal(fault.status, 200);

  const copilot = await jsonReq('/ai/copilot', {
    method: 'POST',
    body: JSON.stringify({ machineId: testId, question: 'Inspect DRIVE_END_BEARING' })
  });
  assert.equal(copilot.status, 200);
  assert.ok(copilot.data.diagnosis.length > 10);

  const safeguard = await jsonReq(`/machines/${testId}/safeguard`, { method: 'POST' });
  assert.equal(safeguard.status, 200);
  assert.equal(safeguard.data.machine.safeguardTripped, true);

  const reset = await jsonReq(`/machines/${testId}/reset`, { method: 'POST' });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.machine.safeguardTripped, false);

  const del = await jsonReq(`/machines/${testId}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  console.log('✓ Machine CRUD + Fault + Copilot + Safeguard + Reset');

  // 5. What-If Simulation
  const whatIf = await jsonReq('/ai/what-if', {
    method: 'POST',
    body: JSON.stringify({ loadPercent: 40, ambientTemp: 35, bearingWear: 50 })
  });
  assert.equal(whatIf.status, 200);
  assert.ok(Array.isArray(whatIf.data.curve));
  console.log('✓ POST /api/ai/what-if');

  // 6. Alerts, Maintenance, Reports, Settings
  const alerts = await jsonReq('/alerts');
  assert.equal(alerts.status, 200);
  const maint = await jsonReq('/maintenance');
  assert.equal(maint.status, 200);
  const rep = await jsonReq('/reports/summary');
  assert.equal(rep.status, 200);
  const csvRes = await fetch(`${BASE}/reports/export`);
  assert.equal(csvRes.status, 200);
  const settings = await jsonReq('/settings');
  assert.equal(settings.status, 200);
  console.log('✓ Alerts, Maintenance, Reports (JSON + CSV), Settings');

  console.log('\nALL INTEGRATION TESTS PASSED!');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
