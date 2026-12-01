import axios from 'axios';
import { sanitizePublicError, sanitizePublicPayload, attachNetworkErrorMessage } from '../utils/sanitizePublicError';
import { showSuccess } from '../utils/successPopup';
import { clearSignedIn } from '../utils/session';

/**
 * Backend origin (no trailing slash). App paths are always `/api/...`.
 * Production: empty so the browser calls the current origin (texturedlab.org).
 * Dev: empty uses the Vite proxy to localhost:5001.
 */
function normalizeBaseUrl(value) {
  if (value === undefined || value === null) return '';
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

function resolveBaseUrl() {
  if (!import.meta.env.DEV) return '';
  return normalizeBaseUrl(
    import.meta.env.VITE_API_BASE_URL ?? import.meta.env.VITE_API_URL
  );
}

const baseURL = resolveBaseUrl();

const api = axios.create({
  baseURL,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  // Cookie session + CSRF custom header (required on state-changing requests when signed in).
  config.headers['X-Requested-With'] = 'XMLHttpRequest';
  // Ensure request path starts with a single leading slash when joining baseURL
  if (typeof config.url === 'string' && config.url.length > 0 && !config.url.startsWith('http')) {
    config.url = `/${config.url.replace(/^\/+/, '')}`;
  }
  return config;
});

const SESSION_ENDED_CODES = new Set([
  'ACCOUNT_BLOCKED',
  'ACCOUNT_DEACTIVATED',
  'ACCOUNT_LOCKED',
  'ACCOUNT_RESIGNED',
  'SESSION_REVOKED',
  'SESSION_REQUIRED',
]);

const STAY_SIGNED_IN_CODES = new Set([
  'TPIN_INVALID',
  'TPIN_REQUIRED',
  'TPIN_NOT_SET',
  'SALES_PIN_INVALID',
  'SALES_PIN_PASSWORD_REQUIRED',
  'SALES_PIN_OTP_INVALID',
  'TL_VIEW_PIN_INVALID',
  'TL_VIEW_PIN_REQUIRED',
  'TL_VIEW_PIN_NOT_SET',
  'TL_VIEW_PIN_PASSWORD_REQUIRED',
  'TL_VIEW_PIN_OTP_INVALID',
]);

const SUCCESS_SKIP =
  /\/api\/auth\/(login|signin|logout)|\/api\/users\/me$|unread-count|\/api\/push\//;

function maybeShowSuccessPopup(response) {
  const method = String(response.config?.method || '').toLowerCase();
  if (!['post', 'put', 'patch', 'delete'].includes(method)) return;
  const url = String(response.config?.url || '');
  if (SUCCESS_SKIP.test(url)) return;
  if (response.config?.skipSuccessPopup) return;
  const message = response.data?.message;
  if (typeof message !== 'string' || !message.trim()) return;
  const status = response.status;
  if (status < 200 || status >= 300) return;
  showSuccess(message.trim());
}

api.interceptors.response.use(
  (response) => {
    if (response.data) sanitizePublicPayload(response.data);
    maybeShowSuccessPopup(response);
    return response;
  },
  (error) => {
    attachNetworkErrorMessage(error);
    const status = error.response?.status;
    const code = error.response?.data?.code;
    const url = String(error.config?.url || '');
    const isPublicAuth = /\/api\/auth\//.test(url);
    const isAttendanceCheckIn = /\/api\/attendance\/(check-in|break\/)/.test(url);

    if (error.response?.data) {
      error.response.data = sanitizePublicPayload(error.response.data);
    }
    if (typeof error.message === 'string') {
      error.message = sanitizePublicError(error.message);
    }

    if (
      !isPublicAuth &&
      !isAttendanceCheckIn &&
      !STAY_SIGNED_IN_CODES.has(code) &&
      (status === 401 || (status === 403 && SESSION_ENDED_CODES.has(code)))
    ) {
      clearSignedIn();
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.location.assign('/');
      }
    }

    return Promise.reject(error);
  }
);

export default api;
