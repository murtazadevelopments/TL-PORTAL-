const crypto = require('crypto');

function signingSecret() {
  return (
    String(process.env.FILE_SIGNING_SECRET || '').trim() ||
    String(process.env.JWT_SECRET || '').trim()
  );
}

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromB64url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64');
}

/**
 * HMAC signed file grant (60s). Prefer cookie auth for same-origin <img>/<a>.
 * Payload: fileKey|userId|exp
 */
function signFileAccess({ fileKey, userId, ttlSeconds = 60 }) {
  const secret = signingSecret();
  if (!secret) throw new Error('FILE_SIGNING_SECRET (or JWT_SECRET) is required');
  const exp = Math.floor(Date.now() / 1000) + Math.max(15, Number(ttlSeconds) || 60);
  const body = `${String(fileKey)}|${Number(userId)}|${exp}`;
  const sig = b64url(crypto.createHmac('sha256', secret).update(body).digest());
  return { sig, exp, fileKey: String(fileKey), userId: Number(userId) };
}

function verifyFileAccess({ fileKey, userId, exp, sig }) {
  const secret = signingSecret();
  if (!secret) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  const body = `${String(fileKey)}|${Number(userId)}|${expNum}`;
  const expected = b64url(crypto.createHmac('sha256', secret).update(body).digest());
  const a = Buffer.from(String(sig || ''));
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

module.exports = {
  signFileAccess,
  verifyFileAccess,
  fromB64url,
};
