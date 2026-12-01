import api from '../api/client';

function apiBase() {
  return String(api.defaults.baseURL || '').replace(/\/+$/, '');
}

function isOurDocumentsUrl(raw, base) {
  if (/^\/api\/documents\//i.test(raw)) return true;
  if (!base || !/^https?:\/\//i.test(raw)) return false;
  try {
    const u = new URL(raw);
    const b = new URL(base);
    return u.origin === b.origin && /^\/api\/documents\//i.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * Turn API document paths into browser-loadable URLs.
 * Same-origin <img>/<a> send the httpOnly session cookie — no ?token= JWT.
 *
 * @param {string|null|undefined} url
 * @param {string|number} [cacheKey] optional bust key (e.g. updated_at)
 */
export function withAuthDocumentUrl(url, cacheKey) {
  if (!url) return null;
  const raw = String(url).trim();
  const base = apiBase();

  // Legacy Supabase / external https — leave alone
  if (/^https?:\/\//i.test(raw) && !isOurDocumentsUrl(raw, base)) {
    return raw;
  }

  let path;
  if (isOurDocumentsUrl(raw, base) && /^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      path = `${u.pathname}${u.search || ''}`;
    } catch {
      path = raw;
    }
  } else {
    path = raw.startsWith('/') ? raw : `/${raw}`;
  }

  if (!path.startsWith('/api/')) {
    return null;
  }

  const params = new URLSearchParams();
  try {
    const existing = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
    const pathname = path.includes('?') ? path.slice(0, path.indexOf('?')) : path;
    const old = new URLSearchParams(existing);
    old.forEach((v, k) => {
      // Strip legacy master JWT query tokens
      if (k !== 'token' && k !== '_cb') params.set(k, v);
    });
    path = pathname;
  } catch {
    /* ignore */
  }

  if (cacheKey != null && String(cacheKey)) {
    params.set('_cb', String(cacheKey).replace(/\W/g, '').slice(-16));
  }

  const qs = params.toString();
  return `${base}${path}${qs ? `?${qs}` : ''}`;
}
