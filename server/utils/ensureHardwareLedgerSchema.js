const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

async function runEnsureHardwareLedgerSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function ensureHardwareLedgerSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = { ensureHardwareLedgerSchema };
