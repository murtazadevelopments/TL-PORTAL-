/**
 * CSRF defense for cookie auth: require a custom header on state-changing requests.
 * SameSite=Strict already blocks most cross-site POSTs; this stops naive form POSTs.
 *
 * Safe methods (GET/HEAD/OPTIONS) are skipped.
 * Header: X-Requested-With: XMLHttpRequest (or any non-empty value).
 */
function csrfHeader(req, res, next) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  // Only enforce when a session cookie is present (anonymous auth routes stay open).
  const hasSessionCookie = Boolean(req.cookies?.tl_session);
  if (!hasSessionCookie) return next();

  const header = req.get('x-requested-with') || req.get('X-Requested-With');
  if (!header || !String(header).trim()) {
    return res.status(403).json({
      message: 'Missing X-Requested-With header.',
      code: 'CSRF_HEADER_REQUIRED',
    });
  }
  return next();
}

module.exports = { csrfHeader };
