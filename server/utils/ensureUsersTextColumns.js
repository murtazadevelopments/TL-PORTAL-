/**
 * Signup text columns are widened via migrations (027_widen_users_signup_text.sql).
 * Runtime ALTER removed — ACCESS EXCLUSIVE locks froze attendance/dashboard.
 */
async function ensureUsersTextColumns() {
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;
}

module.exports = { ensureUsersTextColumns };
