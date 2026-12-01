const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

async function ensureAttendanceReviewEmailColumn() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

/** Disabled: "Your attendance was reviewed" emails are not sent to anyone. */
async function notifyRemoteAttendanceOpened() {
  return { sent: false, reason: 'disabled' };
}

module.exports = {
  ensureAttendanceReviewEmailColumn,
  notifyRemoteAttendanceOpened,
};
