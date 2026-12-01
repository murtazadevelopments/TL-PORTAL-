const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

async function runEnsurePettyCashSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function ensurePettyCashSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = { ensurePettyCashSchema };
