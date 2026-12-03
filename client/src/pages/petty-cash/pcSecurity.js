/**
 * Petty Cash URL security helpers (client).
 * Raw numeric ids must never appear in admin petty-cash browser paths.
 */

export function looksLikeRawPcId(value) {
  return /^\d+$/.test(String(value || '').trim());
}

export function looksLikePcRef(value) {
  const raw = String(value || '').trim();
  if (!raw || looksLikeRawPcId(raw)) return false;
  return raw.includes('.') && raw.length >= 12;
}

/**
 * Tamper / unauthorized access → hard logout.
 * @param {{ logout: Function, navigate?: Function }} auth
 */
export function forcePcSecurityLogout(auth) {
  try {
    auth?.logout?.({ clearPush: false });
  } catch {
    try {
      auth?.navigate?.('/', { replace: true });
    } catch {
      /* ignore */
    }
  }
}
