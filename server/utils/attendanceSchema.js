const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

function compactName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function workHourColumns() {
  const { rows } = await pool.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'users'
  `);
  const startCols = [];
  const endCols = [];
  for (const row of rows) {
    const compact = compactName(row.column_name);
    if (!compact.includes('work') || !compact.includes('hour')) continue;
    if (compact.includes('start')) startCols.push(row.column_name);
    else if (compact.includes('end')) endCols.push(row.column_name);
  }
  return { startCols, endCols };
}

async function persistUserWorkHours(userId, start, end) {
  // Columns come from migrations — do not ALTER at request time.
  const { startCols, endCols } = await workHourColumns();
  const sets = [];
  const params = [];
  for (const col of startCols) {
    params.push(start);
    sets.push(`"${col}" = $${params.length}`);
  }
  for (const col of endCols) {
    params.push(end);
    sets.push(`"${col}" = $${params.length}`);
  }
  if (!sets.length) {
    throw new Error('Working hour columns are missing on users.');
  }
  params.push(userId);
  await pool.query(
    `UPDATE users SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`,
    params
  );
}

async function persistRemoteCheckCount(userId, checkCount) {
  const { checkCountFromUser } = require('./remoteCheckWindows');
  const count = checkCountFromUser({ remote_check_count: checkCount });
  await pool.query(
    `UPDATE users SET remote_check_count = $2, updated_at = NOW() WHERE id = $1`,
    [userId, count]
  );
  return count;
}

async function ensureAttendanceTables() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function runEnsureAttendanceTables() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

module.exports = { ensureAttendanceTables, persistUserWorkHours, persistRemoteCheckCount };
