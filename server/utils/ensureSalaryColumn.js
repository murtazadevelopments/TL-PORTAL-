const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

async function runEnsureSalaryColumn() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function ensureSalaryColumn() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = { ensureSalaryColumn };
