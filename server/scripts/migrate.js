#!/usr/bin/env node
/**
 * Apply server/migrations/*.sql once, tracked in schema_migrations.
 * Uses a Postgres advisory lock so concurrent boots don't race.
 *
 * Usage:
 *   node scripts/migrate.js              (or npm run migrate)
 *   MIGRATE_BASELINE_THROUGH=070 node scripts/migrate.js
 *     → mark every migration filename <= 070 as applied WITHOUT running SQL,
 *       then apply any newer files (e.g. 071+). Use on production DBs that
 *       already have schema from historical deploys / runtime ensures.
 *
 * Fresh database: leave MIGRATE_BASELINE_THROUGH unset so 001…N all run.
 * Production (schema already present): set MIGRATE_BASELINE_THROUGH=070 once,
 * restart / run migrate, then unset the env var.
 *
 * Also invoked from index.js before app.listen.
 */
const path = require('path');
const fs = require('fs');
require('dotenv').config({
  path: path.join(__dirname, '..', '.env'),
  override: true,
});

const { Pool } = require('pg');

const ADVISORY_LOCK_KEY = 88442201;
const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

function migrationFiles() {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d+.+\.sql$/i.test(name))
    .sort((a, b) => a.localeCompare(b, 'en'));
}

/** Numeric prefix of "071_foo.sql" → 71 */
function migrationNumber(filename) {
  const m = String(filename).match(/^(\d+)/);
  return m ? Number(m[1]) : NaN;
}

function baselineThrough() {
  const raw = String(process.env.MIGRATE_BASELINE_THROUGH || '').trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(
      `MIGRATE_BASELINE_THROUGH must be a non-negative number (got "${raw}")`
    );
  }
  return Math.floor(n);
}

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id          BIGSERIAL PRIMARY KEY,
      filename    TEXT NOT NULL UNIQUE,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function appliedSet(client) {
  const { rows } = await client.query(
    `SELECT filename FROM schema_migrations ORDER BY filename`
  );
  return new Set(rows.map((r) => r.filename));
}

async function markBaseline(client, files, through) {
  let marked = 0;
  for (const file of files) {
    const num = migrationNumber(file);
    if (!Number.isFinite(num) || num > through) continue;
    const result = await client.query(
      `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
      [file]
    );
    if (result.rowCount > 0) {
      marked += 1;
      console.log(`[migrate] baselined (skipped SQL): ${file}`);
    }
  }
  return marked;
}

async function applyMigration(client, filename) {
  const full = path.join(MIGRATIONS_DIR, filename);
  const sql = fs.readFileSync(full, 'utf8');
  console.log(`[migrate] applying ${filename}…`);
  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query(
      `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
      [filename]
    );
    await client.query('COMMIT');
    console.log(`[migrate] applied ${filename}`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

async function runMigrations({ pool } = {}) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run migrations.');
  }

  const ownPool = !pool;
  const db =
    pool ||
    new Pool({
      connectionString: databaseUrl,
      ssl:
        process.env.DATABASE_SSL === '0'
          ? false
          : { rejectUnauthorized: false },
      max: 1,
    });

  const client = await db.connect();
  let locked = false;
  try {
    const lock = await client.query(`SELECT pg_try_advisory_lock($1) AS ok`, [
      ADVISORY_LOCK_KEY,
    ]);
    if (!lock.rows[0]?.ok) {
      console.log('[migrate] another process holds the advisory lock — waiting…');
      await client.query(`SELECT pg_advisory_lock($1)`, [ADVISORY_LOCK_KEY]);
    }
    locked = true;

    await ensureMigrationsTable(client);
    const files = migrationFiles();
    const through = baselineThrough();

    if (through != null) {
      console.log(
        `[migrate] MIGRATE_BASELINE_THROUGH=${through} — marking matching files as applied without running SQL`
      );
      const marked = await markBaseline(client, files, through);
      console.log(`[migrate] baselined ${marked} file(s) through ${through}`);
    }

    const done = await appliedSet(client);
    let applied = 0;
    for (const file of files) {
      if (done.has(file)) continue;
      // After baseline, done set is stale for newly marked rows — re-check number
      if (through != null) {
        const num = migrationNumber(file);
        if (Number.isFinite(num) && num <= through) continue;
      }
      await applyMigration(client, file);
      applied += 1;
    }
    if (applied === 0) {
      console.log(`[migrate] up to date (${files.length} files tracked)`);
    } else {
      console.log(`[migrate] finished — ${applied} new migration(s)`);
    }
    return { applied, total: files.length, baselineThrough: through };
  } finally {
    if (locked) {
      try {
        await client.query(`SELECT pg_advisory_unlock($1)`, [ADVISORY_LOCK_KEY]);
      } catch {
        /* ignore */
      }
    }
    client.release();
    if (ownPool) await db.end();
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[migrate] failed:', err.message || err);
      process.exit(1);
    });
}

module.exports = { runMigrations };
