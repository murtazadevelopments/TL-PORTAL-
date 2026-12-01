const { rejectIfAccountDisabled } = require('../utils/accountStatus');
const {
  attachVerifiedSession,
  clearSessionCookie,
} = require('../utils/authSessions');

/**
 * Protects routes via httpOnly session cookie (JWT + auth_sessions row).
 * Legacy Authorization Bearer still accepted briefly so in-flight clients fail cleanly.
 * Attaches decoded payload to req.user → { id, email, role, jti, … }.
 */
async function authMiddleware(req, res, next) {
  try {
    await attachVerifiedSession(req, { allowBearer: true, allowQueryToken: false });
  } catch (err) {
    if (err.status === 401) {
      clearSessionCookie(res);
      return res.status(401).json({
        message: err.message || 'Invalid or expired token.',
        code: err.code || 'UNAUTHORIZED',
      });
    }
    console.error('authMiddleware verify:', err);
    return res.status(500).json({ message: 'Server error verifying session.' });
  }

  try {
    const denied = await rejectIfAccountDisabled(req.user.id, res);
    if (denied) return;
    return next();
  } catch (err) {
    console.error('authMiddleware account gate:', err);
    return res.status(500).json({ message: 'Server error verifying account.' });
  }
}

module.exports = authMiddleware;
