const pool = require('../config/db');
const {
  DESIGNATION_OPTIONS,
  TEAM_LEAD_LIKE_DESIGNATIONS,
  TEAM_LEAD_LIKE_NORMALIZED,
  normalizeDesignation,
} = require('../constants/designations');

let ensured = false;
let ensurePromise = null;
let tlAccessSet = new Set(TEAM_LEAD_LIKE_NORMALIZED);
let catalogSet = new Set(DESIGNATION_OPTIONS.map((label) => normalizeDesignation(label)));

function designationHasTlAccess(name) {
  const n = normalizeDesignation(name);
  if (!n) return false;
  if (tlAccessSet.has(n)) return true;
  return /team[\s_-]*leader/.test(n);
}

function isKnownDesignation(name) {
  return catalogSet.has(normalizeDesignation(name));
}

function applyCache(rows) {
  if (!Array.isArray(rows) || !rows.length) return;
  tlAccessSet = new Set(
    rows
      .filter((row) => row.tl_dashboard_access)
      .map((row) => normalizeDesignation(row.name))
  );
  catalogSet = new Set(rows.map((row) => normalizeDesignation(row.name)));
}

async function refreshDesignationCache() {
  const { rows } = await pool.query(
    `SELECT name, tl_dashboard_access FROM designations ORDER BY name ASC`
  );
  applyCache(rows);
  return rows;
}

async function runEnsureDesignationsSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function ensureDesignationsSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = {
  ensureDesignationsSchema,
  refreshDesignationCache,
  designationHasTlAccess,
  isKnownDesignation,
};
