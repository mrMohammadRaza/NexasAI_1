const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { isSupabaseConfigured, verifySupabaseToken } = require('../supabaseClient');

const IS_PROD = process.env.NODE_ENV === 'production' && !process.env.VERCEL_DEV;
const IS_VERCEL_SERVERLESS = process.env.VERCEL === '1' || process.env.VERCEL === 'true';

function resolveSecret(envName) {
  const val = process.env[envName];
  const isPlaceholder = !val || val.includes('change_this') || val.length < 16;

  // Vercel production uses Supabase Auth and blocks legacy JWT login/registration.
  // A per-instance fallback is safe for verification fallback only; it is not a
  // persistent signing key and must never be used for production legacy sessions.
  if (IS_PROD && isPlaceholder && !IS_VERCEL_SERVERLESS) {
    throw new Error(`[SECURITY FATAL] Missing or weak required environment variable in production: ${envName}`);
  }

  return isPlaceholder ? crypto.randomBytes(32).toString('hex') : val;
}

const JWT_SECRET = resolveSecret('JWT_SECRET');
const REFRESH_SECRET = resolveSecret('JWT_REFRESH_SECRET');

const ROLES = [
  'Super Admin',
  'Admin',
  'Reliability Engineer',
  'Maintenance Engineer',
  'Operator',
  'Viewer'
];

// In-memory session & revocation stores
const revokedAccessTokens = new Set();
const activeRefreshSessions = new Map(); // jti -> { userId, expiresAt }

function sanitizeObject(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeObject);
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('$') || k.includes('.')) continue;
    clean[k] = sanitizeObject(v);
  }
  return clean;
}

function sanitizeInput(req, _res, next) {
  if (req.body && typeof req.body === 'object') req.body = sanitizeObject(req.body);
  if (req.query && typeof req.query === 'object') req.query = sanitizeObject(req.query);
  next();
}

function issueTokens(user) {
  const accessJti = crypto.randomUUID();
  const refreshJti = crypto.randomUUID();
  const payload = { id: user.id, email: user.email, role: user.role, name: user.name, jti: accessJti };
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
  const refreshToken = jwt.sign({ id: user.id, type: 'refresh', jti: refreshJti }, REFRESH_SECRET, { expiresIn: '7d' });

  activeRefreshSessions.set(refreshJti, {
    userId: user.id,
    expiresAt: Date.now() + 7 * 86400000
  });
  return { token, refreshToken };
}

function verifyAccessToken(token) {
  if (!token || revokedAccessTokens.has(token)) return null;
  const decoded = jwt.verify(token, JWT_SECRET);
  if (decoded?.jti && revokedAccessTokens.has(decoded.jti)) return null;
  return decoded;
}

function rotateRefreshToken(oldRefreshToken, findUserById) {
  const decoded = jwt.verify(oldRefreshToken, REFRESH_SECRET);
  if (!decoded || decoded.type !== 'refresh' || !decoded.jti) return null;
  const session = activeRefreshSessions.get(decoded.jti);
  if (!session || session.expiresAt < Date.now()) {
    activeRefreshSessions.delete(decoded.jti);
    return null;
  }
  activeRefreshSessions.delete(decoded.jti);
  const user = findUserById(decoded.id);
  if (!user) return null;
  return { user, ...issueTokens(user) };
}

function revokeSession(accessToken, refreshToken, userId) {
  if (accessToken) {
    revokedAccessTokens.add(accessToken);
    try {
      const dec = jwt.decode(accessToken);
      if (dec?.jti) revokedAccessTokens.add(dec.jti);
    } catch { /* ignore */ }
  }
  if (refreshToken) {
    try {
      const dec = jwt.decode(refreshToken);
      if (dec?.jti) activeRefreshSessions.delete(dec.jti);
    } catch { /* ignore */ }
  }
  if (userId) {
    for (const [jti, sess] of activeRefreshSessions.entries()) {
      if (sess.userId === userId) activeRefreshSessions.delete(jti);
    }
  }
}

async function verifyAnyToken(token) {
  if (!token || revokedAccessTokens.has(token)) return null;
  try {
    const decoded = verifyAccessToken(token);
    if (decoded) return decoded;
  } catch {
    // Fall through to Supabase JWT verification
  }
  if (isSupabaseConfigured()) {
    return await verifySupabaseToken(token);
  }
  return null;
}

async function requireAuth(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const decoded = await verifyAnyToken(token);
    if (!decoded) return res.status(401).json({ error: 'Token revoked or invalid' });
    req.user = decoded;
    req.token = token;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (req.user.role === 'Super Admin' || allowedRoles.includes(req.user.role)) {
      return next();
    }
    return res.status(403).json({ error: `Forbidden: requires role [${allowedRoles.join(', ')}]` });
  };
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

function recordAudit(db, saveDb, user, action, target, details = '') {
  if (!db.auditLogs) db.auditLogs = [];
  db.auditLogs.unshift({
    id: `AUD-${Date.now().toString().slice(-6)}`,
    timestamp: new Date().toISOString(),
    actor: user?.email || 'system',
    role: user?.role || 'system',
    action,
    target,
    details
  });
  db.auditLogs = db.auditLogs.slice(0, 300);
  saveDb();
}

module.exports = {
  IS_PROD,
  JWT_SECRET,
  REFRESH_SECRET,
  ROLES,
  sanitizeInput,
  issueTokens,
  verifyAccessToken,
  verifyAnyToken,
  rotateRefreshToken,
  revokeSession,
  requireAuth,
  requireRole,
  sanitizeUser,
  recordAudit
};
