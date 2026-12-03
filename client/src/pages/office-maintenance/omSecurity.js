/**
 * Office Maintenance URL security helpers (client).
 * Raw numeric ids must never appear in OM browser paths.
 */

export function looksLikeRawOmId(value) {
  return /^\d+$/.test(String(value || '').trim());
}

export function looksLikeOmRef(value) {
  const raw = String(value || '').trim();
  if (!raw || looksLikeRawOmId(raw)) return false;
  return raw.includes('.') && raw.length >= 12;
}

/**
 * Tamper / unauthorized access → hard logout.
 * @param {{ logout: Function, navigate?: Function }} auth
 */
export function forceOmSecurityLogout(auth) {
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
