const pool = require('../config/db');

let ensured = false;

async function ensureLeaveRequestsSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = { ensureLeaveRequestsSchema };
