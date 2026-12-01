/**
 * Onsite attendance schema is applied via server/migrations (024+).
 * Runtime ALTER/CREATE removed.
 */
async function ensureOnsiteAttendanceSchema() {
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;
}

module.exports = { ensureOnsiteAttendanceSchema };
