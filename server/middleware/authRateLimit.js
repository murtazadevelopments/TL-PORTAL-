const rateLimit = require('express-rate-limit');

/**
 * Auth rate-limit defaults (env overrides):
 *
 * AUTH_RATE_LIMIT_WINDOW_MS          900000  (15 min) — login user+IP + IP ceiling window
 * AUTH_RATE_LIMIT_MAX                20      — failed attempts per IP+username (login / WebAuthn)
 * AUTH_IP_RATE_LIMIT_MAX             50      — failed attempts per IP across all usernames
 * AUTH_LOOSE_RATE_LIMIT_WINDOW_MS    900000  (15 min)
 * AUTH_LOOSE_RATE_LIMIT_MAX          100     — signup, OTP request, WebAuthn options, etc.
 *
 * Per-account lockout (failed_login_attempts) remains the 5-attempt control.
 * Shared office public IPs must not be locked by a global 5/IP rule.
 */

function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

const WINDOW_MS = envInt('AUTH_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000);
const USER_IP_MAX = envInt('AUTH_RATE_LIMIT_MAX', 20);
const IP_CEILING_MAX = envInt('AUTH_IP_RATE_LIMIT_MAX', 50);
const LOOSE_WINDOW_MS = envInt('AUTH_LOOSE_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000);
const LOOSE_MAX = envInt('AUTH_LOOSE_RATE_LIMIT_MAX', 100);

function retryAfterSeconds(req, res, windowMs) {
  const reset = res.getHeader('RateLimit-Reset') || res.getHeader('X-RateLimit-Reset');
  const resetNum = Number(reset);
  if (Number.isFinite(resetNum) && resetNum > 1e9) {
    return Math.max(1, Math.ceil(resetNum - Date.now() / 1000));
  }
  if (Number.isFinite(resetNum) && resetNum > 0) {
    return Math.max(1, Math.ceil(resetNum));
  }
  return Math.max(1, Math.ceil((windowMs || WINDOW_MS) / 1000));
}

function rateLimitHandler(windowMs) {
  return function handler(req, res /*, next, options */) {
    const seconds = retryAfterSeconds(req, res, windowMs);
    res.setHeader('Retry-After', String(Math.ceil(seconds)));
    return res.status(429).json({
      message: 'Too many attempts from this network. Please wait and try again.',
      code: 'RATE_LIMITED',
      retryAfterSeconds: Math.ceil(seconds),
    });
  };
}

function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

function normalizedUsername(req) {
  const raw =
    req.body?.username ??
    req.query?.username ??
    req.body?.email ??
    req.query?.email ??
    '';
  return String(raw).trim().toLowerCase() || 'unknown';
}

const commonOpts = {
  standardHeaders: true,
  legacyHeaders: false,
  // trust proxy set in index.js; custom keys include req.ip ourselves
  validate: { trustProxy: false, keyGeneratorIpFallback: false },
};

/**
 * Login / WebAuthn verify: key = IP + normalized username.
 * Caps spray against one account from one office IP without locking everyone else.
 */
const authLoginUserLimiter = rateLimit({
  ...commonOpts,
  windowMs: WINDOW_MS,
  max: USER_IP_MAX,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${clientIp(req)}:${normalizedUsername(req)}`,
  handler: rateLimitHandler(WINDOW_MS),
});

/**
 * IP-only ceiling across all login usernames (default 50 failed / 15 min).
 */
const authIpCeilingLimiter = rateLimit({
  ...commonOpts,
  windowMs: WINDOW_MS,
  max: IP_CEILING_MAX,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => clientIp(req),
  handler: rateLimitHandler(WINDOW_MS),
});

/** Apply both login layers: user+IP then IP ceiling. */
const authCredentialLimiter = [authLoginUserLimiter, authIpCeilingLimiter];

/**
 * Password reset / OTP verify: IP + identifier when present, else IP.
 * Uses the same numeric caps as login user+IP (not the old 5/IP).
 */
const authResetLimiter = rateLimit({
  ...commonOpts,
  windowMs: WINDOW_MS,
  max: USER_IP_MAX,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const id =
      req.body?.email ||
      req.body?.username ||
      req.body?.cnic ||
      req.body?.cnic_number ||
      '';
    const part = String(id).trim().toLowerCase();
    return part ? `${clientIp(req)}:${part}` : clientIp(req);
  },
  handler: rateLimitHandler(WINDOW_MS),
});

/** Looser limiter for signup, forgot-username, OTP request/resend, WebAuthn options. */
const authLooseLimiter = rateLimit({
  ...commonOpts,
  windowMs: LOOSE_WINDOW_MS,
  max: LOOSE_MAX,
  keyGenerator: (req) => clientIp(req),
  handler: rateLimitHandler(LOOSE_WINDOW_MS),
});

/** T-Pin / sales PIN OTP verify — IP keyed with login-scale max (authenticated). */
const pinOtpVerifyLimiter = rateLimit({
  ...commonOpts,
  windowMs: WINDOW_MS,
  max: USER_IP_MAX,
  skipSuccessfulRequests: true,
  keyGenerator: (req) =>
    `${clientIp(req)}:uid:${req.user?.id || normalizedUsername(req)}`,
  handler: rateLimitHandler(WINDOW_MS),
});

/** T-Pin / sales PIN OTP request — loose. */
const pinOtpRequestLimiter = authLooseLimiter;

module.exports = {
  authCredentialLimiter,
  authLoginUserLimiter,
  authIpCeilingLimiter,
  authResetLimiter,
  authLooseLimiter,
  pinOtpVerifyLimiter,
  pinOtpRequestLimiter,
  // exported for docs/tests
  DEFAULTS: {
    AUTH_RATE_LIMIT_WINDOW_MS: WINDOW_MS,
    AUTH_RATE_LIMIT_MAX: USER_IP_MAX,
    AUTH_IP_RATE_LIMIT_MAX: IP_CEILING_MAX,
    AUTH_LOOSE_RATE_LIMIT_WINDOW_MS: LOOSE_WINDOW_MS,
    AUTH_LOOSE_RATE_LIMIT_MAX: LOOSE_MAX,
  },
};
