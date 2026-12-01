/** Pakistani CNIC display/storage format: XXXXX-XXXXXXX-X (13 digits). */
const CNIC_FORMAT_PATTERN = /^\d{5}-\d{7}-\d$/;
const CNIC_FORMAT_HINT = 'XXXXX-XXXXXXX-X';
const CNIC_INVALID_MESSAGE = 'CNIC must be in format XXXXX-XXXXXXX-X.';

let formatEnsured = false;
let formatEnsurePromise = null;

function cnicDigits(value) {
  return String(value || '')
    .replace(/\D/g, '')
    .slice(0, 13);
}

/** Formats while typing or converts stored digits to XXXXX-XXXXXXX-X without changing digits. */
function formatCnic(value) {
  const digits = cnicDigits(value);
  if (!digits) return '';
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12, 13)}`;
}

function isCompleteCnic(value) {
  return CNIC_FORMAT_PATTERN.test(String(value || '').trim()) || cnicDigits(value).length === 13;
}

/** Returns XXXXX-XXXXXXX-X when 13 digits are present; otherwise null. */
function normalizeCnicForStorage(value) {
  const digits = cnicDigits(value);
  if (digits.length !== 13) return null;
  return formatCnic(digits);
}

/**
 * One-time (per process) convert of existing 13-digit CNIC values to XXXXX-XXXXXXX-X.
 * Digits are unchanged; only dashes are inserted.
 */
async function ensureCnicFormatted() {
  /* runtime data migration disabled — use server/migrations */
  return;

  
}

module.exports = {
  CNIC_FORMAT_PATTERN,
  CNIC_FORMAT_HINT,
  CNIC_INVALID_MESSAGE,
  cnicDigits,
  formatCnic,
  isCompleteCnic,
  normalizeCnicForStorage,
  ensureCnicFormatted,
};
