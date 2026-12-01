const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

async function runEnsureSalesTargetsSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function ensureSalesTargetsSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = { ensureSalesTargetsSchema };
