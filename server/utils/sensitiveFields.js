/**
 * Mask / strip bank, CNIC, and home address for list/detail responses.
 * Full banking values go through GET /api/payroll/employees/:id/banking only.
 */

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function maskTail(value, keep = 4) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const digits = digitsOnly(raw);
  if (digits.length >= keep) {
    return `****${digits.slice(-keep)}`;
  }
  if (raw.length <= keep) return '****';
  return `****${raw.slice(-keep)}`;
}

function maskCnic(value) {
  const digits = digitsOnly(value);
  if (!digits) return null;
  if (digits.length >= 13) {
    return `*****-*******-${digits.slice(-1)}`;
  }
  return maskTail(digits, Math.min(4, digits.length));
}

function maskAddress(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  return '••••';
}

const SENSITIVE_KEYS = [
  'cnic_number',
  'address',
  'bank_name',
  'account_title',
  'iban',
  'account_number',
];

/**
 * List DTO: never expose full bank/CNIC/address.
 * Keeps masked hints the UI can show.
 */
function hasText(value) {
  return Boolean(String(value || '').trim());
}

function toEmployeeListDto(row) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  out.cnic_number = maskCnic(row.cnic_number);
  out.cnic_masked = true;
  out.address = maskAddress(row.address);
  out.address_masked = hasText(row.address);
  // Presence flags so incomplete-profile UI still works without full values.
  out.bank_name_on_file = hasText(row.bank_name);
  out.account_title_on_file = hasText(row.account_title);
  out.iban_on_file = hasText(row.iban);
  out.account_number_on_file = hasText(row.account_number);
  out.bank_name = null;
  out.account_title = null;
  out.iban = maskTail(row.iban, 4);
  out.account_number = maskTail(row.account_number, 4);
  out.banking_masked = true;
  return out;
}

/**
 * Detail DTO for admin directory.
 * @param {object} row
 * @param {{ includeIdentity?: boolean }} opts
 *   includeIdentity — full CNIC + address for HR edit (employees:edit / hr:add_employee)
 */
function toEmployeeDetailDto(row, opts = {}) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  const includeIdentity = Boolean(opts.includeIdentity);

  if (includeIdentity) {
    out.cnic_number = row.cnic_number || null;
    out.address = row.address || null;
    out.cnic_masked = false;
    out.address_masked = false;
  } else {
    out.cnic_number = maskCnic(row.cnic_number);
    out.address = maskAddress(row.address);
    out.cnic_masked = true;
    out.address_masked = Boolean(row.address);
  }

  // Banking always masked on detail — use dedicated banking endpoint for full values.
  out.bank_name_on_file = hasText(row.bank_name);
  out.account_title_on_file = hasText(row.account_title);
  out.iban_on_file = hasText(row.iban);
  out.account_number_on_file = hasText(row.account_number);
  out.bank_name = row.bank_name ? String(row.bank_name) : null; // institution name OK
  out.account_title = row.account_title ? '••••' : null;
  out.iban = maskTail(row.iban, 4);
  out.account_number = maskTail(row.account_number, 4);
  out.banking_masked = true;
  return out;
}

function bankingPayload(row) {
  return {
    id: row.id,
    employee_id: row.employee_id || null,
    name: row.name || null,
    bank_name: row.bank_name || null,
    account_title: row.account_title || null,
    iban: row.iban || null,
    account_number: row.account_number || null,
  };
}

/** Strip sensitive columns from export row objects (full values removed). */
function stripSensitiveForExport(row) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  out.cnic_number = maskCnic(row.cnic_number) || '';
  out.address = row.address ? '••••' : '';
  out.bank_name = '';
  out.account_title = '';
  out.iban = maskTail(row.iban, 4) || '';
  out.account_number = maskTail(row.account_number, 4) || '';
  return out;
}

module.exports = {
  SENSITIVE_KEYS,
  maskTail,
  maskCnic,
  maskAddress,
  toEmployeeListDto,
  toEmployeeDetailDto,
  bankingPayload,
  stripSensitiveForExport,
};
