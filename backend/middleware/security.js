const crypto = require('crypto');
const {
  findUserById,
  findActiveSession
} = require('../sessionStore');

const IS_PROD = process.env.NODE_ENV === 'production' && !process.env.VERCEL_DEV;
const SESSION_COOKIE_NAME = 'nexustwin_sid';

const ROLES = [
  'Super Admin',
  'Admin',
  'Reliability Engineer',
  'Maintenance Engineer',
  'Operator',
  'Viewer'
];

function validateSecurityConfig() {
  const missing = [];
  const sessionSecret = process.env.APP_SESSION_SECRET || '';
  const isWeakSecret = !sessionSecret || sessionSecret.includes('replace_with') || sessionSecret.length < 32;

  if (IS_PROD) {
    if (isWeakSecret) missing.push('APP_SESSION_SECRET (min 32 chars)');
    if (!process.env.CF_ACCESS_TEAM_DOMAIN) missing.push('CF_ACCESS_TEAM_DOMAIN');
    if (!process.env.CF_ACCESS_AUD) missing.push('CF_ACCESS_AUD');
    if (missing.length > 0) {
      throw new Error(`[SECURITY FATAL] Missing required production configuration: ${missing.join(', ')}`);
    }
  }
  return {
    valid: missing.length === 0,
    missing
  };
}

function getSessionSecret() {
  validateSecurityConfig();
  const configured = process.env.APP_SESSION_SECRET;
  if (configured && configured.length >= 32 && !configured.includes('replace_with')) {
    return configured;
  }
  // Development-only ephemeral secret (never reached in production due to validateSecurityConfig)
  if (!getSessionSecret._devSecret) {
    getSessionSecret._devSecret = crypto.randomBytes(32).toString('hex');
  }
  return getSessionSecret._devSecret;
}

function signSessionId(sid) {
  const secret = getSessionSecret();
  const sig = crypto.createHmac('sha256', secret).update(String(sid)).digest('hex');
  return `${sid}.${sig}`;
}

function verifySignedSessionCookie(cookieValue) {
  if (!cookieValue || typeof cookieValue !== 'string') return null;
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return null;
  const sid = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!sid || !sig) return null;

  const expected = crypto.createHmac('sha256', getSessionSecret()).update(sid).digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return sid;
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = decodeURIComponent(part.slice(eq + 1).trim());
    if (key) result[key] = val;
  }
  return result;
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getCookieOptions(maxAgeMs = 8 * 60 * 60 * 1000) {
  const isHttps = IS_PROD || String(process.env.APP_BASE_URL || '').startsWith('https://');
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs
  };
}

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

async function resolveSessionFromCookieValue(rawCookie) {
  const sid = verifySignedSessionCookie(rawCookie);
  if (!sid) return null;
  const session = await findActiveSession(sid);
  if (!session) return null;
  const user = await findUserById(session.userId);
  if (!user) return null;
  if (user.isActive === false) {
    return { disabled: true, user, session };
  }
  if (user.isDemo && user.demoExpiresAt && new Date(user.demoExpiresAt).getTime() <= Date.now()) {
    return { expiredDemo: true, user, session };
  }
  return { disabled: false, user, session };
}

async function requireAuth(req, res, next) {
  try {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawCookie) {
      return res.status(401).json({ error: 'Cloudflare Access authentication required.' });
    }
    const resolved = await resolveSessionFromCookieValue(rawCookie);
    if (!resolved) {
      return res.status(401).json({ error: 'Application session expired.' });
    }
    if (resolved.disabled) {
      return res.status(403).json({ error: 'Application user account disabled.' });
    }
    if (resolved.expiredDemo) {
      return res.status(401).json({ error: 'Demo account has expired.' });
    }

    // CSRF protection for state-changing requests authenticated via HttpOnly session cookie
    const method = String(req.method || 'GET').toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const csrfHeader = req.headers['x-csrf-token'];
      if (!safeEqual(String(csrfHeader || ''), String(resolved.session.csrfToken || ''))) {
        return res.status(403).json({ error: 'Invalid or missing CSRF token.' });
      }
    }

    req.user = sanitizeUser(resolved.user);
    req.session = resolved.session;
    req.csrfToken = resolved.session.csrfToken;
    next();
  } catch (err) {
    const status = err.status || 401;
    res.status(status).json({ error: err.message || 'Authentication failed.' });
  }
}

async function verifySocketSession(cookieHeader) {
  const cookies = parseCookies(cookieHeader);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (!rawCookie) return null;
  const resolved = await resolveSessionFromCookieValue(rawCookie);
  if (!resolved || resolved.disabled || resolved.expiredDemo) return null;
  return { user: sanitizeUser(resolved.user), session: resolved.session };
}

function requireNonDemo(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
  if (req.user.isDemo || req.user.provider === 'demo') {
    return res.status(403).json({ error: 'Demo Environment: production infrastructure and security changes are disabled.' });
  }
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Cloudflare Access authentication required.' });
    if (req.user.role === 'Super Admin' || allowedRoles.includes(req.user.role)) {
      return next();
    }
    return res.status(403).json({ error: `Forbidden: requires role [${allowedRoles.join(', ')}]` });
  };
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, _id, __v, ...safe } = user;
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
  SESSION_COOKIE_NAME,
  ROLES,
  validateSecurityConfig,
  getSessionSecret,
  signSessionId,
  verifySignedSessionCookie,
  parseCookies,
  getCookieOptions,
  sanitizeInput,
  resolveSessionFromCookieValue,
  verifySocketSession,
  requireAuth,
  requireNonDemo,
  requireRole,
  sanitizeUser,
  recordAudit
};
