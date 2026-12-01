const pool = require('../config/db');

let ensured = false;

function safeIdent(name) {
  const n = String(name || '');
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : null;
}

/**
 * users.branch used to be a fixed CHECK list (Head Office / Unit / Branch / Amir Chamber).
 * The branches catalog can add offices now, so any UPDATE that writes a newer name
 * fails with: new row violates check constraint "users_branch_check".
 */
async function ensureUsersBranchNotEnumLocked() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = { ensureUsersBranchNotEnumLocked };
