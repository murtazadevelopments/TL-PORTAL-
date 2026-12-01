const pool = require('../config/db');

const EMPLOYMENT_TYPES = new Set(['onsite', 'remote']);

let ensured = false;

async function ensureEmploymentTypeColumn() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

function normalizeEmploymentType(value) {
  const key = String(value || '')
    .trim()
    .toLowerCase();
  return EMPLOYMENT_TYPES.has(key) ? key : null;
}

module.exports = {
  EMPLOYMENT_TYPES,
  ensureEmploymentTypeColumn,
  normalizeEmploymentType,
};
