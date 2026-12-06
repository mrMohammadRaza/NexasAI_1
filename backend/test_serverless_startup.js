const assert = require('node:assert/strict');

// Exercise the same production/serverless startup mode used by Vercel.
// No real Supabase network call is made by these two endpoints.
process.env.VERCEL = '1';
process.env.NODE_ENV = 'production';
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-publishable-key-for-startup-only';
delete process.env.JWT_SECRET;
delete process.env.JWT_REFRESH_SECRET;

const app = require('./server');

async function run() {
  const server = app.listen(0);
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    const { port } = server.address();
    const base = `http://127.0.0.1:${port}/api`;

    const config = await fetch(`${base}/auth/config`);
    assert.equal(config.status, 200);
    const configBody = await config.json();
    assert.equal(configBody.provider, 'supabase');
    assert.equal(configBody.serverlessProduction, true);

    const legacyRegister = await fetch(`${base}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', email: 'test@example.com', password: 'password123' })
    });
    assert.equal(legacyRegister.status, 503);

    console.log('PASS: Vercel serverless backend starts with named rateLimit middleware and Supabase-only auth.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
