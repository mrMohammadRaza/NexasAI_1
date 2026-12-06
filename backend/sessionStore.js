const crypto = require('crypto');
const mongoose = require('mongoose');
const models = require('./models');
const { getDb, saveDb } = require('./store');

const IS_PROD = process.env.NODE_ENV === 'production' && !process.env.VERCEL_DEV;

function isMongoReady() {
  return mongoose.connection && mongoose.connection.readyState === 1;
}

function assertDurableStoreAvailable() {
  if (IS_PROD && !isMongoReady()) {
    const err = new Error('Durable database unavailable in production (MONGODB_URI required).');
    err.status = 503;
    throw err;
  }
}

async function findUserByEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return null;
  if (isMongoReady()) {
    return await models.User.findOne({ email: normalized }).lean();
  }
  assertDurableStoreAvailable();
  return (getDb().users || []).find((u) => String(u.email || '').toLowerCase() === normalized) || null;
}

async function findUserById(id) {
  if (!id) return null;
  if (isMongoReady()) {
    return await models.User.findOne({ id }).lean();
  }
  assertDurableStoreAvailable();
  return (getDb().users || []).find((u) => u.id === id) || null;
}

async function listUsers() {
  if (isMongoReady()) {
    return await models.User.find({}, { _id: 0, __v: 0 }).sort({ createdAt: 1 }).lean();
  }
  assertDurableStoreAvailable();
  return getDb().users || [];
}

async function createViewerUser({ email, name, cloudflareSubject }) {
  const normalized = String(email || '').trim().toLowerCase();
  const displayName = String(name || normalized.split('@')[0] || 'Viewer').trim();
  const doc = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    email: normalized,
    name: displayName,
    role: 'Viewer',
    provider: 'cloudflare-access',
    cloudflareSubject: cloudflareSubject || null,
    isActive: true,
    lastLoginAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };

  if (isMongoReady()) {
    const created = await models.User.create(doc);
    return created.toObject();
  }
  assertDurableStoreAvailable();
  const db = getDb();
  if (!db.users) db.users = [];
  db.users.push(doc);
  saveDb();
  return doc;
}

async function updateUserLoginMeta(userId, { cloudflareSubject } = {}) {
  const now = new Date();
  if (isMongoReady()) {
    const update = { lastLoginAt: now };
    if (cloudflareSubject) update.cloudflareSubject = cloudflareSubject;
    return await models.User.findOneAndUpdate({ id: userId }, { $set: update }, { new: true }).lean();
  }
  assertDurableStoreAvailable();
  const db = getDb();
  const user = (db.users || []).find((u) => u.id === userId);
  if (user) {
    user.lastLoginAt = now.toISOString();
    if (cloudflareSubject) user.cloudflareSubject = cloudflareSubject;
    saveDb();
  }
  return user || null;
}

async function updateUserRole(userId, role) {
  if (isMongoReady()) {
    return await models.User.findOneAndUpdate({ id: userId }, { $set: { role } }, { new: true }).lean();
  }
  assertDurableStoreAvailable();
  const db = getDb();
  const user = (db.users || []).find((u) => u.id === userId);
  if (!user) return null;
  user.role = role;
  saveDb();
  return user;
}

async function updateUserStatus(userId, isActive) {
  if (isMongoReady()) {
    return await models.User.findOneAndUpdate({ id: userId }, { $set: { isActive: Boolean(isActive) } }, { new: true }).lean();
  }
  assertDurableStoreAvailable();
  const db = getDb();
  const user = (db.users || []).find((u) => u.id === userId);
  if (!user) return null;
  user.isActive = Boolean(isActive);
  saveDb();
  return user;
}

async function createSession({ user, ttlMs = 8 * 60 * 60 * 1000 }) {
  const sid = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + ttlMs);
  const sessionDoc = {
    sid,
    userId: user.id,
    email: user.email,
    role: user.role,
    provider: user.provider || 'cloudflare-access',
    isDemo: Boolean(user.isDemo),
    csrfToken,
    expiresAt,
    revokedAt: null
  };

  if (isMongoReady()) {
    await models.Session.create(sessionDoc);
    return sessionDoc;
  }
  assertDurableStoreAvailable();
  const db = getDb();
  if (!db.sessions) db.sessions = [];
  db.sessions.push({ ...sessionDoc, expiresAt: expiresAt.toISOString(), createdAt: new Date().toISOString() });
  saveDb();
  return sessionDoc;
}

async function findActiveSession(sid) {
  if (!sid) return null;
  const now = Date.now();
  if (isMongoReady()) {
    const sess = await models.Session.findOne({ sid, revokedAt: null }).lean();
    if (!sess || new Date(sess.expiresAt).getTime() <= now) return null;
    return sess;
  }
  assertDurableStoreAvailable();
  const db = getDb();
  const sess = (db.sessions || []).find((s) => s.sid === sid && !s.revokedAt);
  if (!sess || new Date(sess.expiresAt).getTime() <= now) return null;
  return sess;
}

async function revokeSessionById(sid) {
  if (!sid) return;
  const now = new Date();
  if (isMongoReady()) {
    await models.Session.updateOne({ sid }, { $set: { revokedAt: now } });
    return;
  }
  assertDurableStoreAvailable();
  const db = getDb();
  const sess = (db.sessions || []).find((s) => s.sid === sid);
  if (sess) {
    sess.revokedAt = now.toISOString();
    saveDb();
  }
}

async function recordLoginEvent({ userId = null, email, eventType, ipAddress = null, userAgent = null, provider = 'cloudflare-access' }) {
  const entry = {
    id: `LGN-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    email: String(email || '').toLowerCase(),
    eventType,
    ipAddress: ipAddress || null,
    userAgent: userAgent || null,
    provider,
    createdAt: new Date().toISOString()
  };
  if (isMongoReady()) {
    await models.LoginHistory.create(entry);
    return entry;
  }
  assertDurableStoreAvailable();
  const db = getDb();
  if (!db.loginHistory) db.loginHistory = [];
  db.loginHistory.unshift(entry);
  db.loginHistory = db.loginHistory.slice(0, 500);
  saveDb();
  return entry;
}

async function getLoginHistory({ userId, isAdmin, limit = 30 }) {
  if (isMongoReady()) {
    const query = isAdmin ? {} : { userId };
    return await models.LoginHistory.find(query, { _id: 0, __v: 0 }).sort({ createdAt: -1 }).limit(limit).lean();
  }
  assertDurableStoreAvailable();
  const list = getDb().loginHistory || [];
  return (isAdmin ? list : list.filter((e) => e.userId === userId)).slice(0, limit);
}

async function ensureDemoUserIfMissing({ email, name, role, passwordHash, demoExpiresAt = null }) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !passwordHash) return { created: false, reason: 'MISSING_CONFIG' };
  const allowedDemoRoles = ['Admin', 'Reliability Engineer', 'Operator'];
  const safeRole = allowedDemoRoles.includes(role) ? role : 'Operator';

  const existing = await findUserByEmail(normalized);
  if (existing) {
    return { created: false, reason: 'ALREADY_EXISTS', user: existing };
  }

  const doc = {
    id: `demo-${crypto.randomUUID().slice(0, 8)}`,
    email: normalized,
    name: String(name || normalized.split('@')[0]).trim(),
    role: safeRole,
    provider: 'demo',
    cloudflareSubject: null,
    isDemo: true,
    passwordHash,
    demoExpiresAt: demoExpiresAt ? new Date(demoExpiresAt) : null,
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date().toISOString()
  };

  if (isMongoReady()) {
    const created = await models.User.create(doc);
    return { created: true, user: created.toObject() };
  }
  assertDurableStoreAvailable();
  const db = getDb();
  if (!db.users) db.users = [];
  db.users.push(doc);
  saveDb();
  return { created: true, user: doc };
}

module.exports = {
  isMongoReady,
  assertDurableStoreAvailable,
  findUserByEmail,
  findUserById,
  listUsers,
  createViewerUser,
  ensureDemoUserIfMissing,
  updateUserLoginMeta,
  updateUserRole,
  updateUserStatus,
  createSession,
  findActiveSession,
  revokeSessionById,
  recordLoginEvent,
  getLoginHistory
};
