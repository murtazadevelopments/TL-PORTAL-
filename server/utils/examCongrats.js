const pool = require('../config/db');

let ensured = false;
let ensurePromise = null;

async function runEnsureExamCongratsSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function ensureExamCongratsSchema() {
  
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;

}

async function pendingExamCongrats(userId) {
  await ensureExamCongratsSchema();
  const { rows } = await pool.query(
    `
      SELECT id, exam_label
      FROM exam_congratulations
      WHERE user_id = $1 AND seen_at IS NULL
      ORDER BY created_at ASC
      LIMIT 1
    `,
    [userId]
  );
  if (!rows[0]) return null;
  return { id: rows[0].id, exam_label: rows[0].exam_label };
}

async function acknowledgeExamCongrats(userId, congratsId) {
  await ensureExamCongratsSchema();
  const { rowCount } = await pool.query(
    `
      UPDATE exam_congratulations
      SET seen_at = NOW()
      WHERE id = $1 AND user_id = $2 AND seen_at IS NULL
    `,
    [congratsId, userId]
  );
  return rowCount > 0;
}

module.exports = {
  ensureExamCongratsSchema,
  pendingExamCongrats,
  acknowledgeExamCongrats,
};
