const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

async function ensureAutoReminderColumn() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

/** Default on so existing remote staff keep random check-in emails. */
function userAutoReminder(user) {
  return user?.auto_reminder !== false;
}

async function setUserAutoReminder(userId, enabled) {
  await ensureAutoReminderColumn();
  const on = Boolean(enabled);
  const { rows } = await pool.query(
    `
      UPDATE users
      SET auto_reminder = $2
      WHERE id = $1
      RETURNING id, auto_reminder
    `,
    [userId, on]
  );
  return rows[0] || null;
}

module.exports = {
  ensureAutoReminderColumn,
  userAutoReminder,
  setUserAutoReminder,
};
