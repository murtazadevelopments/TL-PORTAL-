/**
 * UI session flag only — the real auth credential is an httpOnly cookie.
 * Legacy localStorage `token` (JWT) is cleared on mark/clear and must not be used.
 */
const FLAG = 'tl_signed_in';
const LEGACY_TOKEN = 'token';

export function markSignedIn() {
  try {
    localStorage.setItem(FLAG, '1');
    localStorage.removeItem(LEGACY_TOKEN);
  } catch {
    /* private mode */
  }
}

export function clearSignedIn() {
  try {
    localStorage.removeItem(FLAG);
    localStorage.removeItem(LEGACY_TOKEN);
  } catch {
    /* private mode */
  }
}

export function isSignedIn() {
  try {
    if (localStorage.getItem(FLAG) === '1') return true;
    // One-time migration: old JWT in storage without cookie → treat as signed out
    if (localStorage.getItem(LEGACY_TOKEN)) {
      localStorage.removeItem(LEGACY_TOKEN);
    }
  } catch {
    /* ignore */
  }
  return false;
}
