const crypto = require('crypto');

/**
 * Opaque signed refs for Office Maintenance browser URLs.
 * Never put raw users.id / places.id in the address bar.
 */

function secret() {
  const raw = String(process.env.JWT_SECRET || process.env.OM_REF_SECRET || '')
    .trim();
  if (!raw) {
    throw new Error('JWT_SECRET is required to sign office-maintenance refs.');
  }
  return raw;
}

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromB64url(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, 'base64');
}

function sign(kind, id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return null;
  const body = b64url(JSON.stringify({ k: kind, i: Math.trunc(n) }));
  const mac = crypto
    .createHmac('sha256', secret())
    .update(`om:${kind}:${Math.trunc(n)}`)
    .digest();
  return `${body}.${b64url(mac).slice(0, 24)}`;
}

function verify(token, expectedKind) {
  const raw = String(token || '').trim();
  if (!raw || raw.includes('/')) return null;
  // Reject bare numeric ids (old URLs / tampering).
  if (/^\d+$/.test(raw)) return null;
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  let parsed;
  try {
    parsed = JSON.parse(fromB64url(parts[0]).toString('utf8'));
  } catch {
    return null;
  }
  const kind = String(parsed?.k || '');
  const id = Number(parsed?.i);
  if (expectedKind && kind !== expectedKind) return null;
  if (!Number.isFinite(id) || id <= 0) return null;
  const expected = sign(kind, id);
  if (!expected || expected !== raw) return null;
  return { kind, id: Math.trunc(id) };
}

function personRef(userId) {
  return sign('person', userId);
}

function placeRef(placeId) {
  return sign('place', placeId);
}

function verifyPersonRef(token) {
  const hit = verify(token, 'person');
  return hit ? hit.id : null;
}

function verifyPlaceRef(token) {
  const hit = verify(token, 'place');
  return hit ? hit.id : null;
}

module.exports = {
  personRef,
  placeRef,
  verifyPersonRef,
  verifyPlaceRef,
  verify,
};
