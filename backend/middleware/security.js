const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// Never hardcode a static secret in production; generate ephemeral dev secret if unset
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || crypto.randomBytes(32).toString('hex');

const ROLES = ['Super Admin', 'Admin', 'Reliability Engineer', 'Maintenance Engineer', 'Operator', 'Viewer'];
const revokedTokens = new Set();

function sanitizeObject(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeObject);
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('$') || k.includes('.')) continue; // Prevent NoSQL operator injection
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
  const payload = { id: user.id, email: user.email, role: user.role, name: user.name };
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '2h' });
  const refreshToken = jwt.sign({ id: user.id, type: 'refresh' }, REFRESH_SECRET, { expiresIn: '7d' });
  return { token, refreshToken };
}

function verifyAccessToken(token) {
  if (!token || revokedTokens.has(token)) return null;
  return jwt.verify(token, JWT_SECRET);
}

function verifyRefreshToken(token) {
  if (!token || revokedTokens.has(token)) return null;
  return jwt.verify(token, REFRESH_SECRET);
}

function revokeToken(token) {
  if (token) revokedTokens.add(token);
}

function requireAuth(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const decoded = verifyAccessToken(token);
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
  db.auditLogs = db.auditLogs.slice(0, 200);
  saveDb();
}

module.exports = {
  JWT_SECRET,
  ROLES,
  sanitizeInput,
  issueTokens,
  verifyAccessToken,
  verifyRefreshToken,
  revokeToken,
  requireAuth,
  requireRole,
  recordAudit
};
