/** Pakistani mobile format: 03XZ-YYYYYYY (11 digits). */
const CONTACT_FORMAT_PATTERN = /^03\d{2}-\d{7}$/;
const CONTACT_FORMAT_HINT = '03XZ-YYYYYYY';
const CONTACT_INVALID_MESSAGE = 'Contact number must be in format 03XZ-YYYYYYY.';

let formatEnsured = false;
let formatEnsurePromise = null;

function contactDigits(value) {
  return String(value || '')
    .replace(/\D/g, '')
    .slice(0, 11);
}

function formatContactNumber(value) {
  const digits = contactDigits(value);
  if (!digits) return '';
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

function normalizeContactForStorage(value) {
  const digits = contactDigits(value);
  if (!/^03\d{9}$/.test(digits)) return null;
  return formatContactNumber(digits);
}

/** Display/convert any 11-digit number to XXXX-XXXXXXX without changing digits. */
function formatContactDisplay(value) {
  const digits = contactDigits(value);
  if (!digits) return '';
  if (digits.length !== 11) return formatContactNumber(digits) || String(value || '').trim();
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

/**
 * One-time (per process) convert of existing 11-digit contact values to XXXX-XXXXXXX.
 * Digits are unchanged; only a dash is inserted after the 4th digit.
 */
async function ensureContactFormatted() {
  /* runtime data migration disabled — use server/migrations */
  return;

  
}

module.exports = {
  CONTACT_FORMAT_PATTERN,
  CONTACT_FORMAT_HINT,
  CONTACT_INVALID_MESSAGE,
  contactDigits,
  formatContactNumber,
  formatContactDisplay,
  normalizeContactForStorage,
  ensureContactFormatted,
};
