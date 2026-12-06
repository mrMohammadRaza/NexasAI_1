const { createRemoteJWKSet, jwtVerify } = require('jose');

const ALLOWED_ALGORITHMS = ['RS256', 'ES256'];
const DEFAULT_JWKS_TIMEOUT_MS = 5000;
const DEFAULT_JWKS_COOLDOWN_MS = 30000;

function normalizeTeamDomain(rawDomain) {
  if (!rawDomain || typeof rawDomain !== 'string') return '';
  const trimmed = rawDomain.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.startsWith('https://') ? trimmed : `https://${trimmed.replace(/^http:\/\//, '')}`;
}

function extractCloudflareToken(req) {
  const headerToken = req.headers['cf-access-jwt-assertion'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookieToken = req.cookies?.CF_Authorization;
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ') && auth.slice(7).trim()) {
    return auth.slice(7).trim();
  }
  return null;
}

/**
 * Creates a Cloudflare Access JWT verification middleware.
 * Validates signature against https://<team-domain>/cdn-cgi/access/certs,
 * accepted algorithms, exp, iat, iss, aud, and required email claim.
 */
function createCloudflareAccessVerifier(options = {}) {
  const teamDomain = normalizeTeamDomain(options.teamDomain ?? process.env.CF_ACCESS_TEAM_DOMAIN);
  const audience = String(options.audience ?? process.env.CF_ACCESS_AUD ?? '').trim();
  const timeoutMs = Number(options.timeoutMs ?? process.env.CF_ACCESS_JWKS_TIMEOUT_MS ?? DEFAULT_JWKS_TIMEOUT_MS);
  const cooldownMs = Number(options.cooldownMs ?? process.env.CF_ACCESS_JWKS_COOLDOWN_MS ?? DEFAULT_JWKS_COOLDOWN_MS);

  let jwks = options.jwksResolver || null;

  function getJwks() {
    if (jwks) return jwks;
    if (!teamDomain) return null;
    const certsUrl = new URL('/cdn-cgi/access/certs', teamDomain);
    jwks = createRemoteJWKSet(certsUrl, {
      timeoutDuration: timeoutMs,
      cooldownDuration: cooldownMs,
      cacheMaxAge: 300000
    });
    return jwks;
  }

  async function verifyToken(token) {
    if (!teamDomain || !audience) {
      const err = new Error('Cloudflare identity verification unavailable: missing configuration');
      err.status = 503;
      err.code = 'CF_ACCESS_NOT_CONFIGURED';
      throw err;
    }
    if (!token || typeof token !== 'string') {
      const err = new Error('Cloudflare Access authentication required.');
      err.status = 401;
      err.code = 'CF_TOKEN_MISSING';
      throw err;
    }

    const keyResolver = getJwks();
    if (!keyResolver) {
      const err = new Error('Cloudflare identity verification unavailable.');
      err.status = 503;
      err.code = 'CF_JWKS_UNAVAILABLE';
      throw err;
    }

    let verified;
    try {
      verified = await jwtVerify(token, keyResolver, {
        issuer: teamDomain,
        audience,
        algorithms: ALLOWED_ALGORITHMS,
        clockTolerance: 5
      });
    } catch (err) {
      const name = err?.name || '';
      const code = err?.code || '';
      if (
        code === 'ERR_JWKS_TIMEOUT' ||
        code === 'ERR_JWK_FETCH_FAILED' ||
        name === 'AbortError' ||
        /fetch|network|timeout|ECONNREFUSED|ENOTFOUND/i.test(err?.message || '')
      ) {
        const infraErr = new Error('Cloudflare identity verification unavailable.');
        infraErr.status = 503;
        infraErr.code = 'CF_JWKS_UNAVAILABLE';
        throw infraErr;
      }
      const authErr = new Error('Invalid or expired Cloudflare identity token.');
      authErr.status = 401;
      authErr.code = 'CF_TOKEN_INVALID';
      throw authErr;
    }

    const payload = verified?.payload || {};
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) {
      const err = new Error('Invalid or expired Cloudflare identity token.');
      err.status = 401;
      err.code = 'CF_EMAIL_MISSING';
      throw err;
    }

    return {
      email,
      provider: 'cloudflare-access',
      cloudflareSubject: typeof payload.sub === 'string' ? payload.sub : null,
      exp: typeof payload.exp === 'number' ? payload.exp : null,
      authenticated: true
    };
  }

  async function middleware(req, res, next) {
    try {
      const token = extractCloudflareToken(req);
      const identity = await verifyToken(token);
      req.cfIdentity = identity;
      next();
    } catch (err) {
      const status = err.status || 401;
      res.status(status).json({ error: err.message });
    }
  }

  return {
    verifyToken,
    middleware,
    teamDomain,
    audience
  };
}

module.exports = {
  normalizeTeamDomain,
  extractCloudflareToken,
  createCloudflareAccessVerifier
};
