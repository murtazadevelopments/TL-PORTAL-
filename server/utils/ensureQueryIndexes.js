/**
 * Query indexes live in migrations (036_query_indexes.sql, 063_perf_indexes.sql).
 * Runtime CREATE INDEX removed.
 */
async function ensureQueryIndexes() {
  /* runtime DDL disabled — use server/migrations + npm run migrate */
  return;
}

module.exports = { ensureQueryIndexes };
