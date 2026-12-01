const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const COOKIE_NAME = 'tl_session';
const SESSION_HOURS = Math.max(
  1,
  Number(process.env.AUTH_SESSION_HOURS) || 12
);
const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;

function isProduction() {
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.COOKIE_SECURE === '1' ||
    String(process.env.FORCE_SECURE_COOKIES || '').trim() === '1'
  );
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_MS,
  };
}

function clearCookieOptions() {
  return {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'strict',
    path: '/',
  };
}

function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').slice(0, 120) || null;
}

function clientUa(req) {
  return String(req.get('user-agent') || '').slice(0, 500) || null;
}

/**
 * Create a DB session + JWT (jti = session id). Sets httpOnly cookie.
 * @returns {{ token: string, sessionId: string, expiresAt: Date }}
 */
async function createAuthSession(req, res, user) {
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_MS);

  await pool.query(
    `
      INSERT INTO auth_sessions (id, user_id, expires_at, user_agent, ip)
      VALUES ($1::uuid, $2, $3, $4, $5)
    `,
    [sessionId, user.id, expiresAt, clientUa(req), clientIp(req)]
  );

  const token = jwt.sign(
    {
      id: user.id,
      employee_id: user.employee_id,
      username: user.username,
      email: user.email,
      role: user.role,
      jti: sessionId,
    },
    process.env.JWT_SECRET,
    { expiresIn: `${SESSION_HOURS}h` }
  );

  res.cookie(COOKIE_NAME, token, cookieOptions());
  return { token, sessionId, expiresAt };
}

function readSessionToken(req) {
  const fromCookie = req.cookies?.[COOKIE_NAME];
  if (fromCookie) return { token: String(fromCookie), via: 'cookie' };

  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return { token: header.slice(7), via: 'header' };
  }

  if (req.query?.token) {
    return { token: String(req.query.token), via: 'query' };
  }

  return { token: null, via: null };
}

/**
 * Verify JWT and that the session row is active. Attaches req.user + req.sessionId.
 * @param {{ allowQueryToken?: boolean, allowBearer?: boolean }} [opts]
 */
async function attachVerifiedSession(req, opts = {}) {
  const allowQueryToken = opts.allowQueryToken === true;
  const allowBearer = opts.allowBearer !== false;
  const raw = readSessionToken(req);

  if (!raw.token) {
    const err = new Error('Access denied. No token provided.');
    err.status = 401;
    throw err;
  }
  if (raw.via === 'query' && !allowQueryToken) {
    const err = new Error('Access denied. No token provided.');
    err.status = 401;
    throw err;
  }
  if (raw.via === 'header' && !allowBearer) {
    const err = new Error('Access denied. No token provided.');
    err.status = 401;
    throw err;
  }

  let payload;
  try {
    payload = jwt.verify(raw.token, process.env.JWT_SECRET);
  } catch {
    const err = new Error('Invalid or expired token.');
    err.status = 401;
    throw err;
  }

  const jti = payload.jti ? String(payload.jti) : null;
  if (!jti) {
    // Legacy JWTs without jti — reject so everyone re-logins onto session cookies.
    const err = new Error('Invalid or expired token.');
    err.status = 401;
    err.code = 'SESSION_REQUIRED';
    throw err;
  }

  const { rows } = await pool.query(
    `
      SELECT id, user_id, expires_at, revoked_at
      FROM auth_sessions
      WHERE id = $1::uuid
      LIMIT 1
    `,
    [jti]
  );
  const session = rows[0];
  if (
    !session ||
    session.revoked_at ||
    new Date(session.expires_at) < new Date() ||
    Number(session.user_id) !== Number(payload.id)
  ) {
    const err = new Error('Invalid or expired token.');
    err.status = 401;
    err.code = 'SESSION_REVOKED';
    throw err;
  }

  req.user = payload;
  req.sessionId = jti;
  req.authVia = raw.via;
  return payload;
}

async function revokeSession(sessionId) {
  if (!sessionId) return;
  await pool.query(
    `
      UPDATE auth_sessions
      SET revoked_at = NOW()
      WHERE id = $1::uuid AND revoked_at IS NULL
    `,
    [sessionId]
  );
}

async function revokeAllUserSessions(userId) {
  if (!userId) return;
  await pool.query(
    `
      UPDATE auth_sessions
      SET revoked_at = NOW()
      WHERE user_id = $1 AND revoked_at IS NULL
    `,
    [userId]
  );
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, clearCookieOptions());
}

module.exports = {
  COOKIE_NAME,
  SESSION_HOURS,
  createAuthSession,
  attachVerifiedSession,
  revokeSession,
  revokeAllUserSessions,
  clearSessionCookie,
  readSessionToken,
};
