const STAFF_KINDS = new Set(['portal', 'lower']);

async function ensureStaffKindColumn() {
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;
}

async function ensureLowerStaffExtraColumns() {
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;
}

function normalizeStaffKind(value) {
  const key = String(value || '')
    .trim()
    .toLowerCase();
  return STAFF_KINDS.has(key) ? key : null;
}

function isLowerStaff(row) {
  return String(row?.staff_kind || '').toLowerCase() === 'lower';
}

module.exports = {
  STAFF_KINDS,
  ensureStaffKindColumn,
  ensureLowerStaffExtraColumns,
  normalizeStaffKind,
  isLowerStaff,
};
