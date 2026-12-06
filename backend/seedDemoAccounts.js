require('dotenv').config();
const mongoose = require('mongoose');
const { ensureDemoUserIfMissing } = require('./sessionStore');

function getDemoDefinitionsFromEnv() {
  const expiresAt = process.env.DEMO_ACCOUNTS_EXPIRES_AT || null;
  return [
    {
      email: process.env.DEMO_ADMIN_EMAIL || 'demo.admin@nexustwin.ai',
      name: 'Demo Administrator',
      role: 'Admin',
      passwordHash: process.env.DEMO_ADMIN_PASSWORD_HASH || '',
      demoExpiresAt: expiresAt
    },
    {
      email: process.env.DEMO_ENGINEER_EMAIL || 'demo.engineer@nexustwin.ai',
      name: 'Demo Reliability Engineer',
      role: 'Reliability Engineer',
      passwordHash: process.env.DEMO_ENGINEER_PASSWORD_HASH || '',
      demoExpiresAt: expiresAt
    },
    {
      email: process.env.DEMO_OPERATOR_EMAIL || 'demo.operator@nexustwin.ai',
      name: 'Demo Operator',
      role: 'Operator',
      passwordHash: process.env.DEMO_OPERATOR_PASSWORD_HASH || '',
      demoExpiresAt: expiresAt
    }
  ];
}

async function seedDemoAccounts() {
  if (process.env.DEMO_LOGIN_ENABLED !== 'true') {
    return { skipped: true, reason: 'DEMO_LOGIN_ENABLED is not true', results: [] };
  }

  const defs = getDemoDefinitionsFromEnv();
  const results = [];
  for (const def of defs) {
    if (!def.passwordHash || !def.passwordHash.startsWith('$2')) {
      results.push({ email: def.email, created: false, reason: 'MISSING_OR_INVALID_BCRYPT_HASH' });
      continue;
    }
    const res = await ensureDemoUserIfMissing(def);
    results.push({ email: def.email, role: def.role, created: res.created, reason: res.reason || 'OK' });
  }
  return { skipped: false, results };
}

if (require.main === module) {
  (async () => {
    try {
      if (process.env.MONGODB_URI) {
        await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
        console.log('[Seed] Connected to MongoDB');
      } else if (process.env.NODE_ENV === 'production') {
        throw new Error('MONGODB_URI is required to seed demo accounts in production');
      }
      const outcome = await seedDemoAccounts();
      console.log('[Seed] Demo account initialization result:', JSON.stringify(outcome, null, 2));
    } catch (err) {
      console.error('[Seed] Failed:', err.message);
      process.exitCode = 1;
    } finally {
      if (mongoose.connection.readyState === 1) {
        await mongoose.disconnect();
      }
    }
  })();
}

module.exports = {
  getDemoDefinitionsFromEnv,
  seedDemoAccounts
};
