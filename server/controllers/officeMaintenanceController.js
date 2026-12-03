const path = require('path');
const { randomUUID } = require('crypto');
const fsp = require('fs/promises');
const pool = require('../config/db');
const {
  isCeoOrManagerRole,
  loadAdminPermissionAccess,
} = require('../middleware/permissions');
const {
  writeRelativeFile,
  absoluteFromRelative,
  prepareFileBuffer,
} = require('../services/localStorage');
const { extFromFile } = require('../middleware/uploadMiddleware');
const {
  personRef,
  placeRef,
  verifyPersonRef,
  verifyPlaceRef,
} = require('../utils/omRefs');

const OFFICE_MAINTENANCE_KEY = 'office:maintenance';
const FREQUENCIES = new Set(['daily', 'weekly']);

function normalizeRole(role) {
  return String(role || '')
    .trim()
    .toLowerCase();
}

function karachiToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
}

/** Monday (inclusive) of the Karachi week containing YYYY-MM-DD. */
function weekStartMonday(dayKey) {
  const [y, m, d] = String(dayKey)
    .split('-')
    .map((n) => Number(n));
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dow = utc.getUTCDay(); // 0 Sun .. 6 Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  utc.setUTCDate(utc.getUTCDate() + offset);
  return utc.toISOString().slice(0, 10);
}

function weekEndSunday(dayKey) {
  const start = weekStartMonday(dayKey);
  const [y, m, d] = start.split('-').map((n) => Number(n));
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + 6);
  return utc.toISOString().slice(0, 10);
}

function parseFrequency(raw) {
  const key = String(raw || '')
    .trim()
    .toLowerCase();
  return FREQUENCIES.has(key) ? key : null;
}

function parseUserId(raw) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

async function userCanAccessFeature(userId, role) {
  if (isCeoOrManagerRole(role)) return true;
  if (normalizeRole(role) !== 'admin') return false;
  const access = await loadAdminPermissionAccess(userId);
  return access.permissions.includes(OFFICE_MAINTENANCE_KEY);
}

function canManageEnrollment(role) {
  return isCeoOrManagerRole(role);
}

/** Normalize to YYYY-MM-DD; invalid → null. */
function normalizeDayKey(raw) {
  const day = String(raw || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** Add N calendar days to YYYY-MM-DD using UTC (matches weekStartMonday math). */
function addDays(dayKey, delta) {
  const key = normalizeDayKey(dayKey);
  if (!key) return null;
  const [y, m, d] = key.split('-').map((n) => Number(n));
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + Number(delta || 0));
  return utc.toISOString().slice(0, 10);
}

/**
 * Unique sorted set of photo-check days (YYYY-MM-DD).
 * Days without a photo never count toward Checked.
 */
function normalizePhotoCheckDays(checkDays) {
  const set = new Set();
  if (!Array.isArray(checkDays)) return set;
  for (const raw of checkDays) {
    const day = normalizeDayKey(raw);
    if (day) set.add(day);
  }
  return set;
}

function periodLabel(frequency, asOf = karachiToday()) {
  const todayKey = normalizeDayKey(asOf) || karachiToday();
  if (frequency === 'weekly') {
    const start = weekStartMonday(todayKey);
    const end = weekEndSunday(todayKey);
    return `${start} → ${end}`;
  }
  return todayKey;
}

/**
 * Strict Karachi period status (photo checks only).
 * - Daily: Checked iff asOf day has a photo check; else Missed.
 * - Weekly: Checked iff any photo check falls in Mon–Sun week containing asOf; else Missed.
 */
function computePeriodStatus(frequency, checkDays, asOf = karachiToday()) {
  const freq = frequency === 'weekly' ? 'weekly' : 'daily';
  const todayKey = normalizeDayKey(asOf) || karachiToday();
  const days = normalizePhotoCheckDays(checkDays);

  if (freq === 'daily') {
    return days.has(todayKey) ? 'Checked' : 'Missed';
  }

  const start = weekStartMonday(todayKey);
  const end = weekEndSunday(todayKey);
  for (const day of days) {
    if (day >= start && day <= end) return 'Checked';
  }
  return 'Missed';
}

/** YYYY-MM from a day key or raw month string. */
function normalizeMonthKey(raw, fallbackDay = karachiToday()) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  const day = normalizeDayKey(s) || normalizeDayKey(fallbackDay) || karachiToday();
  return day.slice(0, 7);
}

function monthStartDay(monthKey) {
  const key = normalizeMonthKey(monthKey);
  return `${key}-01`;
}

function monthEndDay(monthKey) {
  const key = normalizeMonthKey(monthKey);
  const [y, m] = key.split('-').map((n) => Number(n));
  const utc = new Date(Date.UTC(y, m, 0)); // last day of month
  return utc.toISOString().slice(0, 10);
}

function shiftMonth(monthKey, delta) {
  const key = normalizeMonthKey(monthKey);
  const [y, m] = key.split('-').map((n) => Number(n));
  const utc = new Date(Date.UTC(y, m - 1 + Number(delta || 0), 1));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  return `${yy}-${mm}`;
}

function monthLabel(monthKey) {
  const start = monthStartDay(monthKey);
  const [y, m, d] = start.split('-').map((n) => Number(n));
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.toLocaleString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Last N calendar days inclusive of `toDay` (default today). */
function buildDailyHistory(checkDays, dayCount = 30, toDay = karachiToday()) {
  const days = normalizePhotoCheckDays(checkDays);
  const end = normalizeDayKey(toDay) || karachiToday();
  const count = Math.max(1, Math.min(Number(dayCount) || 30, 90));
  const out = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const day = addDays(end, -i);
    out.push({
      day,
      status: days.has(day) ? 'Checked' : 'Missed',
      has_photo: days.has(day),
    });
  }
  return out;
}

/** Every calendar day in YYYY-MM (Karachi month bounds via UTC date keys). */
function buildMonthDailyHistory(checkDays, monthKey, asOf = karachiToday()) {
  const days = normalizePhotoCheckDays(checkDays);
  const month = normalizeMonthKey(monthKey, asOf);
  const start = monthStartDay(month);
  const end = monthEndDay(month);
  const today = normalizeDayKey(asOf) || karachiToday();
  const out = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    // Future days in the current month: not yet due
    if (day > today) {
      out.push({ day, status: 'Upcoming', has_photo: false });
      continue;
    }
    out.push({
      day,
      status: days.has(day) ? 'Checked' : 'Missed',
      has_photo: days.has(day),
    });
  }
  return out;
}

/** Last N Mon–Sun weeks inclusive of the week containing `asOf`. */
function buildWeeklyHistory(checkDays, weekCount = 12, asOf = karachiToday()) {
  const days = normalizePhotoCheckDays(checkDays);
  const todayKey = normalizeDayKey(asOf) || karachiToday();
  const count = Math.max(1, Math.min(Number(weekCount) || 12, 52));
  const thisStart = weekStartMonday(todayKey);
  const out = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const start = addDays(thisStart, -7 * i);
    const end = weekEndSunday(start);
    let checkDay = null;
    for (const day of days) {
      if (day >= start && day <= end) {
        checkDay = day;
        break;
      }
    }
    out.push({
      week_start: start,
      week_end: end,
      status: checkDay ? 'Checked' : 'Missed',
      check_day: checkDay,
      has_photo: Boolean(checkDay),
    });
  }
  return out;
}

/** Weeks that overlap YYYY-MM (Mon–Sun windows intersecting the month). */
function buildMonthWeeklyHistory(checkDays, monthKey, asOf = karachiToday()) {
  const days = normalizePhotoCheckDays(checkDays);
  const month = normalizeMonthKey(monthKey, asOf);
  const monthStart = monthStartDay(month);
  const monthEnd = monthEndDay(month);
  const today = normalizeDayKey(asOf) || karachiToday();
  const out = [];
  let start = weekStartMonday(monthStart);
  while (start <= monthEnd) {
    const end = weekEndSunday(start);
    if (end >= monthStart) {
      let checkDay = null;
      for (const day of days) {
        if (day >= start && day <= end) {
          checkDay = day;
          break;
        }
      }
      let status;
      if (start > today) status = 'Upcoming';
      else if (checkDay) status = 'Checked';
      else status = 'Missed';
      out.push({
        week_start: start,
        week_end: end,
        status,
        check_day: checkDay,
        has_photo: Boolean(checkDay),
      });
    }
    start = addDays(start, 7);
  }
  return out;
}

function mapAssigneeRow(row, checkDays = []) {
  const frequency = row.check_frequency === 'weekly' ? 'weekly' : 'daily';
  const status = computePeriodStatus(frequency, checkDays);
  const userId = Number(row.user_id);
  return {
    id: userId,
    user_id: userId,
    ref: personRef(userId),
    name: row.name || row.username || 'Unnamed',
    username: row.username || null,
    employee_id: row.employee_id || null,
    branch: row.branch || null,
    check_frequency: frequency,
    is_active: row.is_active !== false,
    status,
    last_check_at: row.last_check_at || null,
    last_check_day: row.last_check_day || null,
    check_count: Number(row.check_count) || 0,
  };
}

function mapCheckRow(row) {
  return {
    id: Number(row.id),
    assignee_user_id: Number(row.assignee_user_id),
    checked_by: row.checked_by != null ? Number(row.checked_by) : null,
    checked_by_name: row.checked_by_name || null,
    checked_at: row.checked_at || null,
    check_day: row.check_day
      ? String(row.check_day).slice(0, 10)
      : null,
    notes: row.notes || null,
    has_photo: Boolean(row.photo_path),
  };
}

async function saveCheckPhoto(assigneeUserId, file) {
  if (!file?.buffer) return null;
  const mime = String(file.mimetype || '').toLowerCase();
  if (!mime.startsWith('image/')) return null;
  const prepared = await prepareFileBuffer(file, { asImage: true });
  const relativePath = path.posix.join(
    'office-maintenance',
    String(assigneeUserId),
    `${randomUUID()}${prepared.ext || extFromFile(file, '.jpg') || '.jpg'}`
  );
  await writeRelativeFile(relativePath, prepared.buffer);
  return {
    relativePath,
    contentType: prepared.contentType || mime || 'image/jpeg',
  };
}

async function loadCheckDaysForAssignees(userIds) {
  const map = new Map();
  if (!userIds.length) return map;
  const today = karachiToday();
  const weekStart = weekStartMonday(today);
  const { rows } = await pool.query(
    `
      SELECT assignee_user_id, check_day::text AS check_day
      FROM office_maintenance_checks
      WHERE assignee_user_id = ANY($1::int[])
        AND check_day >= $2::date
        AND photo_path IS NOT NULL
        AND BTRIM(photo_path) <> ''
    `,
    [userIds, weekStart]
  );
  for (const row of rows) {
    const id = Number(row.assignee_user_id);
    const list = map.get(id) || [];
    const day = normalizeDayKey(row.check_day);
    if (day) list.push(day);
    map.set(id, list);
  }
  return map;
}

async function getAccess(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    const ok = await userCanAccessFeature(req.user.id, role);
    if (!ok) {
      return res.status(403).json({
        message: 'Office maintenance is only available to persons assigned this permission.',
      });
    }
    return res.json({
      ok: true,
      can_manage: canManageEnrollment(role),
      today: karachiToday(),
      week_start: weekStartMonday(karachiToday()),
      week_end: weekEndSunday(karachiToday()),
      self_ref: personRef(req.user.id),
    });
  } catch (err) {
    console.error('officeMaintenance getAccess error:', err);
    return res.status(500).json({ message: 'Failed to check access.' });
  }
}

async function resolvePersonRef(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }
    const userId = verifyPersonRef(req.params.personRef);
    if (!userId) {
      return res.status(400).json({ message: 'Invalid person link.' });
    }
    if (!canManageEnrollment(role) && Number(req.user.id) !== Number(userId)) {
      return res.status(403).json({ message: 'Access denied.' });
    }
    if (!(await userHasOfficeMaintenanceRole(userId)) && !canManageEnrollment(role)) {
      return res.status(404).json({ message: 'Person not found.' });
    }
    return res.json({ user_id: userId, ref: personRef(userId) });
  } catch (err) {
    console.error('officeMaintenance resolvePersonRef error:', err);
    return res.status(500).json({ message: 'Failed to resolve person link.' });
  }
}

async function resolvePlaceRef(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }
    const placeId = verifyPlaceRef(req.params.placeRef);
    if (!placeId) {
      return res.status(400).json({ message: 'Invalid place link.' });
    }
    const { rows } = await pool.query(
      `
        SELECT id, owner_user_id, is_active
        FROM office_maintenance_places
        WHERE id = $1
        LIMIT 1
      `,
      [placeId]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'Place not found.' });
    }
    const ownerId = Number(rows[0].owner_user_id);
    if (!(await assertCanViewOwnerPlaces(req, ownerId))) {
      return res.status(403).json({ message: 'Access denied.' });
    }
    return res.json({
      place_id: placeId,
      owner_user_id: ownerId,
      ref: placeRef(placeId),
      owner_ref: personRef(ownerId),
    });
  } catch (err) {
    console.error('officeMaintenance resolvePlaceRef error:', err);
    return res.status(500).json({ message: 'Failed to resolve place link.' });
  }
}

/** People assigned Office maintenance via Assign Roles. */
async function listRoleAssignedUserIds() {
  const { rows } = await pool.query(
    `
      SELECT u.id
      FROM admin_permissions ap
      INNER JOIN users u ON u.id = ap.user_id
      WHERE ap.permission_key = $1
        AND COALESCE(u.is_active, true) = true
        AND u.blocked_at IS NULL
    `,
    [OFFICE_MAINTENANCE_KEY]
  );
  return rows.map((r) => Number(r.id));
}

async function ensureAssigneeSettings(userId, createdBy = null) {
  await pool.query(
    `
      INSERT INTO office_maintenance_assignees
        (user_id, check_frequency, is_active, created_by, updated_at)
      VALUES ($1, 'daily', TRUE, $2, NOW())
      ON CONFLICT (user_id) DO UPDATE
        SET is_active = TRUE,
            updated_at = office_maintenance_assignees.updated_at
    `,
    [userId, createdBy]
  );
}

async function userHasOfficeMaintenanceRole(userId) {
  const { rows } = await pool.query(
    `
      SELECT 1
      FROM admin_permissions ap
      INNER JOIN users u ON u.id = ap.user_id
      WHERE ap.user_id = $1
        AND ap.permission_key = $2
        AND COALESCE(u.is_active, true) = true
        AND u.blocked_at IS NULL
      LIMIT 1
    `,
    [userId, OFFICE_MAINTENANCE_KEY]
  );
  return Boolean(rows[0]);
}

async function listAssignees(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const overseer = canManageEnrollment(role);
    // CEO/manager: every admin assigned via Assign Roles.
    // Assigned admin: only their own card on the first page.
    let scopedIds = await listRoleAssignedUserIds();
    if (!overseer) {
      scopedIds = scopedIds.filter((id) => id === Number(req.user.id));
    }

    for (const id of scopedIds) {
      await ensureAssigneeSettings(id, req.user.id);
    }

    if (!scopedIds.length) {
      return res.json({
        assignees: [],
        today: karachiToday(),
        week_start: weekStartMonday(karachiToday()),
        week_end: weekEndSunday(karachiToday()),
        can_manage: overseer,
      });
    }

    const { rows } = await pool.query(
      `
        SELECT
          u.id AS user_id,
          COALESCE(a.check_frequency, 'daily') AS check_frequency,
          COALESCE(a.is_active, TRUE) AS is_active,
          a.created_at,
          a.updated_at,
          u.name,
          u.username,
          u.employee_id,
          u.branch,
          (
            SELECT c.checked_at
            FROM office_maintenance_checks c
            WHERE c.assignee_user_id = u.id
            ORDER BY c.check_day DESC, c.id DESC
            LIMIT 1
          ) AS last_check_at,
          (
            SELECT c.check_day
            FROM office_maintenance_checks c
            WHERE c.assignee_user_id = u.id
            ORDER BY c.check_day DESC, c.id DESC
            LIMIT 1
          ) AS last_check_day,
          (
            SELECT COUNT(*)::int
            FROM office_maintenance_checks c
            WHERE c.assignee_user_id = u.id
          ) AS check_count
        FROM users u
        LEFT JOIN office_maintenance_assignees a ON a.user_id = u.id
        WHERE u.id = ANY($1::int[])
        ORDER BY LOWER(COALESCE(u.name, u.username, '')) ASC
      `,
      [scopedIds]
    );

    const ids = rows.map((r) => Number(r.user_id));
    const dayMap = await loadCheckDaysForAssignees(ids);
    const assignees = rows.map((row) =>
      mapAssigneeRow(row, dayMap.get(Number(row.user_id)) || [])
    );

    return res.json({
      assignees,
      today: karachiToday(),
      week_start: weekStartMonday(karachiToday()),
      week_end: weekEndSunday(karachiToday()),
      can_manage: overseer,
    });
  } catch (err) {
    console.error('officeMaintenance listAssignees error:', err);
    return res.status(500).json({ message: 'Failed to load office maintenance list.' });
  }
}

async function updateAssignee(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!canManageEnrollment(role)) {
      return res.status(403).json({
        message: 'Only the CEO or a manager can update office maintenance settings.',
      });
    }

    const userId = parseUserId(req.params.userId);
    if (!userId) {
      return res.status(400).json({ message: 'Invalid employee.' });
    }

    const frequencyRaw = req.body?.check_frequency ?? req.body?.frequency;
    const frequency =
      frequencyRaw != null && String(frequencyRaw).trim() !== ''
        ? parseFrequency(frequencyRaw)
        : null;
    if (frequencyRaw != null && String(frequencyRaw).trim() !== '' && !frequency) {
      return res.status(400).json({ message: 'Frequency must be daily or weekly.' });
    }

    let isActive = null;
    if (req.body?.is_active != null || req.body?.isActive != null) {
      const raw = req.body?.is_active ?? req.body?.isActive;
      isActive = raw === true || raw === 'true' || raw === 1 || raw === '1';
    }

    if (frequency == null && isActive == null) {
      return res.status(400).json({ message: 'Nothing to update.' });
    }

    if (!(await userHasOfficeMaintenanceRole(userId))) {
      return res.status(404).json({
        message: 'This person is not assigned Office maintenance in Assign Roles.',
      });
    }

    await ensureAssigneeSettings(userId, req.user.id);

    const { rows } = await pool.query(
      `
        UPDATE office_maintenance_assignees
        SET
          check_frequency = COALESCE($2::text, check_frequency),
          is_active = COALESCE($3::boolean, is_active),
          updated_at = NOW()
        WHERE user_id = $1
        RETURNING user_id, check_frequency, is_active, created_at, updated_at
      `,
      [userId, frequency, isActive]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'Settings not found.' });
    }

    const { rows: userRows } = await pool.query(
      `
        SELECT name, username, employee_id, branch
        FROM users WHERE id = $1 LIMIT 1
      `,
      [userId]
    );
    const dayMap = await loadCheckDaysForAssignees([userId]);
    const assignee = mapAssigneeRow(
      {
        ...rows[0],
        ...(userRows[0] || {}),
      },
      dayMap.get(userId) || []
    );

    return res.json({
      assignee,
      message: 'Office maintenance settings updated.',
    });
  } catch (err) {
    console.error('officeMaintenance updateAssignee error:', err);
    return res.status(500).json({ message: 'Failed to update settings.' });
  }
}

async function getAssigneeDashboard(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const userId = parseUserId(req.params.userId);
    if (!userId) {
      return res.status(400).json({ message: 'Invalid employee.' });
    }

    if (!(await userHasOfficeMaintenanceRole(userId))) {
      return res.status(404).json({
        message: 'This person is not assigned Office maintenance in Assign Roles.',
      });
    }
    // Assigned admins only open their own dashboard; CEO/manager can open any.
    if (!canManageEnrollment(role) && Number(req.user.id) !== userId) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    await ensureAssigneeSettings(userId, req.user.id);

    const { rows: assigneeRows } = await pool.query(
      `
        SELECT
          u.id AS user_id,
          COALESCE(a.check_frequency, 'daily') AS check_frequency,
          COALESCE(a.is_active, TRUE) AS is_active,
          a.created_at,
          a.updated_at,
          u.name,
          u.username,
          u.employee_id,
          u.branch
        FROM users u
        LEFT JOIN office_maintenance_assignees a ON a.user_id = u.id
        WHERE u.id = $1
        LIMIT 1
      `,
      [userId]
    );
    if (!assigneeRows[0]) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const { rows: checkRows } = await pool.query(
      `
        SELECT
          c.id,
          c.assignee_user_id,
          c.checked_by,
          c.checked_at,
          c.check_day,
          c.notes,
          c.photo_path,
          checker.name AS checked_by_name
        FROM office_maintenance_checks c
        LEFT JOIN users checker ON checker.id = c.checked_by
        WHERE c.assignee_user_id = $1
        ORDER BY c.check_day DESC, c.id DESC
        LIMIT 90
      `,
      [userId]
    );

    const dayMap = await loadCheckDaysForAssignees([userId]);
    const checks = checkRows.map(mapCheckRow);
    const assignee = mapAssigneeRow(
      {
        ...assigneeRows[0],
        last_check_at: checks[0]?.checked_at || null,
        last_check_day: checks[0]?.check_day || null,
        check_count: checks.length,
      },
      dayMap.get(userId) || []
    );

    return res.json({
      assignee,
      checks,
      today: karachiToday(),
      week_start: weekStartMonday(karachiToday()),
      week_end: weekEndSunday(karachiToday()),
      can_manage: canManageEnrollment(role),
      can_log_check: true,
    });
  } catch (err) {
    console.error('officeMaintenance getAssigneeDashboard error:', err);
    return res.status(500).json({ message: 'Failed to load dashboard.' });
  }
}

async function createCheck(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const userId = parseUserId(req.params.userId);
    if (!userId) {
      return res.status(400).json({ message: 'Invalid employee.' });
    }

    if (!(await userHasOfficeMaintenanceRole(userId))) {
      return res.status(404).json({
        message: 'This person is not assigned Office maintenance in Assign Roles.',
      });
    }
    if (!canManageEnrollment(role) && Number(req.user.id) !== userId) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    await ensureAssigneeSettings(userId, req.user.id);
    const { rows: assigneeRows } = await pool.query(
      `
        SELECT user_id, is_active
        FROM office_maintenance_assignees
        WHERE user_id = $1
        LIMIT 1
      `,
      [userId]
    );
    if (!assigneeRows[0] || assigneeRows[0].is_active === false) {
      return res.status(404).json({
        message: 'Office maintenance is inactive for this person.',
      });
    }

    if (!req.file?.buffer) {
      return res.status(400).json({ message: 'Photo is required for a cleanliness check.' });
    }

    const notes = String(req.body?.notes || '')
      .trim()
      .slice(0, 1000) || null;
    const checkDay = karachiToday();

    const saved = await saveCheckPhoto(userId, req.file);
    if (!saved?.relativePath) {
      return res.status(400).json({ message: 'Could not save photo. Use an image file.' });
    }

    try {
      const { rows } = await pool.query(
        `
          INSERT INTO office_maintenance_checks
            (assignee_user_id, checked_by, checked_at, check_day, notes, photo_path, photo_mime)
          VALUES ($1, $2, NOW(), $3::date, $4, $5, $6)
          RETURNING id, assignee_user_id, checked_by, checked_at, check_day, notes, photo_path
        `,
        [
          userId,
          req.user.id,
          checkDay,
          notes,
          saved.relativePath,
          saved.contentType,
        ]
      );

      const { rows: nameRows } = await pool.query(
        `SELECT name, username FROM users WHERE id = $1 LIMIT 1`,
        [req.user.id]
      );

      return res.status(201).json({
        check: mapCheckRow({
          ...rows[0],
          checked_by_name: nameRows[0]?.name || nameRows[0]?.username || null,
        }),
        message: 'Cleanliness check saved.',
      });
    } catch (err) {
      if (err && err.code === '23505') {
        return res.status(409).json({
          message: 'A check for today already exists for this employee.',
        });
      }
      throw err;
    }
  } catch (err) {
    console.error('officeMaintenance createCheck error:', err);
    return res.status(500).json({ message: 'Failed to save check.' });
  }
}

async function getCheckPhoto(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const userId = parseUserId(req.params.userId);
    const checkId = parseUserId(req.params.checkId);
    if (!userId || !checkId) {
      return res.status(400).json({ message: 'Invalid request.' });
    }
    if (!(await assertCanViewOwnerPlaces(req, userId))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const { rows } = await pool.query(
      `
        SELECT photo_path, photo_mime
        FROM office_maintenance_checks
        WHERE id = $1 AND assignee_user_id = $2
        LIMIT 1
      `,
      [checkId, userId]
    );
    if (!rows[0]?.photo_path) {
      return res.status(404).json({ message: 'Photo not found.' });
    }

    const abs = absoluteFromRelative(rows[0].photo_path);
    try {
      await fsp.access(abs);
    } catch {
      return res.status(404).json({ message: 'Photo file missing.' });
    }

    res.setHeader(
      'Content-Type',
      rows[0].photo_mime || 'image/jpeg'
    );
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(abs);
  } catch (err) {
    console.error('officeMaintenance getCheckPhoto error:', err);
    return res.status(500).json({ message: 'Failed to open photo.' });
  }
}

function mapPlaceRow(row, checkDays = []) {
  const frequency = row.check_frequency === 'weekly' ? 'weekly' : 'daily';
  const today = karachiToday();
  const status = computePeriodStatus(frequency, checkDays, today);
  const id = Number(row.id);
  const ownerUserId =
    row.owner_user_id != null ? Number(row.owner_user_id) : null;
  return {
    id,
    ref: placeRef(id),
    owner_user_id: ownerUserId,
    owner_ref: ownerUserId != null ? personRef(ownerUserId) : null,
    name: String(row.name || '').trim() || 'Untitled',
    check_frequency: frequency,
    is_active: row.is_active !== false,
    status,
    period_label: periodLabel(frequency, today),
    last_check_at: row.last_check_at || null,
    last_check_day: row.last_check_day || null,
    check_count: Number(row.check_count) || 0,
    created_at: row.created_at || null,
  };
}

async function assertCanViewOwnerPlaces(req, ownerUserId) {
  const role = normalizeRole(req.user?.role);
  if (!(await userCanAccessFeature(req.user.id, role))) return false;
  if (canManageEnrollment(role)) return true;
  return Number(req.user.id) === Number(ownerUserId);
}

function mapPlaceCheckRow(row) {
  return {
    id: Number(row.id),
    place_id: Number(row.place_id),
    checked_by: row.checked_by != null ? Number(row.checked_by) : null,
    checked_by_name: row.checked_by_name || null,
    checked_at: row.checked_at || null,
    check_day: row.check_day ? String(row.check_day).slice(0, 10) : null,
    notes: row.notes || null,
    has_photo: Boolean(row.photo_path),
  };
}

/**
 * Load photo-check days for places.
 * @param {number[]} placeIds
 * @param {{ sinceDay?: string }} [opts] — default: start of current Karachi week
 */
async function loadCheckDaysForPlaces(placeIds, opts = {}) {
  const map = new Map();
  if (!placeIds.length) return map;
  const sinceDay =
    normalizeDayKey(opts.sinceDay) || weekStartMonday(karachiToday());
  const { rows } = await pool.query(
    `
      SELECT place_id, check_day::text AS check_day
      FROM office_maintenance_place_checks
      WHERE place_id = ANY($1::bigint[])
        AND check_day >= $2::date
        AND photo_path IS NOT NULL
        AND BTRIM(photo_path) <> ''
    `,
    [placeIds, sinceDay]
  );
  for (const row of rows) {
    const id = Number(row.place_id);
    const list = map.get(id) || [];
    const day = normalizeDayKey(row.check_day);
    if (day) list.push(day);
    map.set(id, list);
  }
  return map;
}

async function savePlaceCheckPhoto(placeId, file) {
  if (!file?.buffer) return null;
  const mime = String(file.mimetype || '').toLowerCase();
  if (!mime.startsWith('image/')) return null;
  const prepared = await prepareFileBuffer(file, { asImage: true });
  const relativePath = path.posix.join(
    'office-maintenance',
    'places',
    String(placeId),
    `${randomUUID()}${prepared.ext || extFromFile(file, '.jpg') || '.jpg'}`
  );
  await writeRelativeFile(relativePath, prepared.buffer);
  return {
    relativePath,
    contentType: prepared.contentType || mime || 'image/jpeg',
  };
}

async function listPlaces(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    const ownerUserId = parseUserId(
      req.params.userId ?? req.query.owner_user_id ?? req.query.ownerUserId
    );
    if (!ownerUserId) {
      return res.status(400).json({ message: 'Person is required for places.' });
    }
    if (!(await assertCanViewOwnerPlaces(req, ownerUserId))) {
      return res.status(403).json({ message: 'Access denied.' });
    }
    if (!(await userHasOfficeMaintenanceRole(ownerUserId))) {
      return res.status(404).json({
        message: 'This person is not assigned Office maintenance in Assign Roles.',
      });
    }

    const includeInactive = String(req.query.inactive || '') === '1';
    const freqFilter = parseFrequency(req.query.frequency);
    const { rows } = await pool.query(
      `
        SELECT
          p.id,
          p.owner_user_id,
          p.name,
          p.check_frequency,
          p.is_active,
          p.created_at,
          p.updated_at,
          (
            SELECT c.checked_at
            FROM office_maintenance_place_checks c
            WHERE c.place_id = p.id
              AND c.photo_path IS NOT NULL
              AND BTRIM(c.photo_path) <> ''
            ORDER BY c.check_day DESC, c.id DESC
            LIMIT 1
          ) AS last_check_at,
          (
            SELECT c.check_day
            FROM office_maintenance_place_checks c
            WHERE c.place_id = p.id
              AND c.photo_path IS NOT NULL
              AND BTRIM(c.photo_path) <> ''
            ORDER BY c.check_day DESC, c.id DESC
            LIMIT 1
          ) AS last_check_day,
          (
            SELECT COUNT(*)::int
            FROM office_maintenance_place_checks c
            WHERE c.place_id = p.id
              AND c.photo_path IS NOT NULL
              AND BTRIM(c.photo_path) <> ''
          ) AS check_count
        FROM office_maintenance_places p
        WHERE p.owner_user_id = $1
          AND ($2::boolean OR p.is_active = TRUE)
          AND ($3::text IS NULL OR p.check_frequency = $3::text)
        ORDER BY LOWER(p.name) ASC, p.id ASC
      `,
      [ownerUserId, includeInactive, freqFilter]
    );

    const ids = rows.map((r) => Number(r.id));
    const dayMap = await loadCheckDaysForPlaces(ids);
    const places = rows.map((row) =>
      mapPlaceRow(row, dayMap.get(Number(row.id)) || [])
    );

    const today = karachiToday();
    return res.json({
      places,
      owner_user_id: ownerUserId,
      today,
      week_start: weekStartMonday(today),
      week_end: weekEndSunday(today),
      can_manage: canManageEnrollment(role),
      frequency_filter: freqFilter,
    });
  } catch (err) {
    console.error('officeMaintenance listPlaces error:', err);
    return res.status(500).json({ message: 'Failed to load places.' });
  }
}

async function createPlace(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!canManageEnrollment(role)) {
      return res.status(403).json({
        message: 'Only the CEO or a manager can add places or items.',
      });
    }

    const ownerUserId = parseUserId(
      req.params.userId ?? req.body?.owner_user_id ?? req.body?.ownerUserId
    );
    if (!ownerUserId) {
      return res.status(400).json({ message: 'Select a person first.' });
    }
    if (!(await userHasOfficeMaintenanceRole(ownerUserId))) {
      return res.status(404).json({
        message: 'This person is not assigned Office maintenance in Assign Roles.',
      });
    }

    const name = String(req.body?.name || '')
      .trim()
      .slice(0, 160);
    const frequency =
      parseFrequency(req.body?.check_frequency ?? req.body?.frequency) || 'daily';
    if (!name) {
      return res.status(400).json({ message: 'Enter a place or item name.' });
    }

    const { rows } = await pool.query(
      `
        INSERT INTO office_maintenance_places
          (owner_user_id, name, check_frequency, is_active, created_by, updated_at)
        VALUES ($1, $2, $3, TRUE, $4, NOW())
        RETURNING id, owner_user_id, name, check_frequency, is_active, created_at, updated_at
      `,
      [ownerUserId, name, frequency, req.user.id]
    );

    return res.status(201).json({
      place: mapPlaceRow({ ...rows[0], check_count: 0 }),
      message: 'Place added.',
    });
  } catch (err) {
    console.error('officeMaintenance createPlace error:', err);
    return res.status(500).json({ message: 'Failed to add place.' });
  }
}

async function updatePlace(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!canManageEnrollment(role)) {
      return res.status(403).json({
        message: 'Only the CEO or a manager can update places.',
      });
    }

    const placeId = parseUserId(req.params.placeId);
    if (!placeId) {
      return res.status(400).json({ message: 'Invalid place.' });
    }

    const nameRaw = req.body?.name;
    const name =
      nameRaw != null && String(nameRaw).trim() !== ''
        ? String(nameRaw).trim().slice(0, 160)
        : null;

    const frequencyRaw = req.body?.check_frequency ?? req.body?.frequency;
    const frequency =
      frequencyRaw != null && String(frequencyRaw).trim() !== ''
        ? parseFrequency(frequencyRaw)
        : null;
    if (frequencyRaw != null && String(frequencyRaw).trim() !== '' && !frequency) {
      return res.status(400).json({ message: 'Frequency must be daily or weekly.' });
    }

    let isActive = null;
    if (req.body?.is_active != null || req.body?.isActive != null) {
      const raw = req.body?.is_active ?? req.body?.isActive;
      isActive = raw === true || raw === 'true' || raw === 1 || raw === '1';
    }

    if (name == null && frequency == null && isActive == null) {
      return res.status(400).json({ message: 'Nothing to update.' });
    }

    const { rows } = await pool.query(
      `
        UPDATE office_maintenance_places
        SET
          name = COALESCE($2::text, name),
          check_frequency = COALESCE($3::text, check_frequency),
          is_active = COALESCE($4::boolean, is_active),
          updated_at = NOW()
        WHERE id = $1
        RETURNING id, owner_user_id, name, check_frequency, is_active, created_at, updated_at
      `,
      [placeId, name, frequency, isActive]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'Place not found.' });
    }

    const dayMap = await loadCheckDaysForPlaces([placeId]);
    return res.json({
      place: mapPlaceRow(rows[0], dayMap.get(placeId) || []),
      message: 'Place updated.',
    });
  } catch (err) {
    console.error('officeMaintenance updatePlace error:', err);
    return res.status(500).json({ message: 'Failed to update place.' });
  }
}

async function deletePlace(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!canManageEnrollment(role)) {
      return res.status(403).json({
        message: 'Only the CEO or a manager can delete places.',
      });
    }

    const placeId = parseUserId(req.params.placeId);
    if (!placeId) {
      return res.status(400).json({ message: 'Invalid place.' });
    }

    const { rows: placeRows } = await pool.query(
      `
        SELECT id, owner_user_id, name
        FROM office_maintenance_places
        WHERE id = $1
        LIMIT 1
      `,
      [placeId]
    );
    if (!placeRows[0]) {
      return res.status(404).json({ message: 'Place not found.' });
    }

    const { rows: photoRows } = await pool.query(
      `
        SELECT photo_path
        FROM office_maintenance_place_checks
        WHERE place_id = $1
          AND photo_path IS NOT NULL
      `,
      [placeId]
    );

    await pool.query(`DELETE FROM office_maintenance_places WHERE id = $1`, [
      placeId,
    ]);

    for (const row of photoRows) {
      try {
        const abs = absoluteFromRelative(row.photo_path);
        await fsp.unlink(abs);
      } catch {
        /* best-effort cleanup */
      }
    }
    try {
      const dir = absoluteFromRelative(
        path.posix.join('office-maintenance', 'places', String(placeId))
      );
      await fsp.rm(dir, { recursive: true, force: true });
    } catch {
      /* best-effort cleanup */
    }

    const ownerUserId =
      placeRows[0].owner_user_id != null
        ? Number(placeRows[0].owner_user_id)
        : null;
    return res.json({
      deleted: true,
      id: placeId,
      owner_user_id: ownerUserId,
      owner_ref: ownerUserId != null ? personRef(ownerUserId) : null,
      message: `Deleted “${placeRows[0].name || 'place'}”.`,
    });
  } catch (err) {
    console.error('officeMaintenance deletePlace error:', err);
    return res.status(500).json({ message: 'Failed to delete place.' });
  }
}

async function getPlaceDashboard(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const placeId = parseUserId(req.params.placeId);
    if (!placeId) {
      return res.status(400).json({ message: 'Invalid place.' });
    }

    const { rows: placeRows } = await pool.query(
      `
        SELECT id, owner_user_id, name, check_frequency, is_active, created_at, updated_at
        FROM office_maintenance_places
        WHERE id = $1
        LIMIT 1
      `,
      [placeId]
    );
    if (!placeRows[0]) {
      return res.status(404).json({ message: 'Place not found.' });
    }
    if (
      !(await assertCanViewOwnerPlaces(req, placeRows[0].owner_user_id))
    ) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const frequency =
      placeRows[0].check_frequency === 'weekly' ? 'weekly' : 'daily';
    const today = karachiToday();
    const month = normalizeMonthKey(req.query.month, today);
    const historySince = weekStartMonday(monthStartDay(month));

    const { rows: checkRows } = await pool.query(
      `
        SELECT
          c.id,
          c.place_id,
          c.checked_by,
          c.checked_at,
          c.check_day,
          c.notes,
          c.photo_path,
          checker.name AS checked_by_name
        FROM office_maintenance_place_checks c
        LEFT JOIN users checker ON checker.id = c.checked_by
        WHERE c.place_id = $1
        ORDER BY c.check_day DESC, c.id DESC
        LIMIT 120
      `,
      [placeId]
    );

    const dayMap = await loadCheckDaysForPlaces([placeId], {
      sinceDay: historySince,
    });
    const photoDays = dayMap.get(placeId) || [];
    const checks = checkRows.map(mapPlaceCheckRow);
    const photoChecks = checks.filter((c) => c.has_photo);
    const place = mapPlaceRow(
      {
        ...placeRows[0],
        last_check_at: photoChecks[0]?.checked_at || null,
        last_check_day: photoChecks[0]?.check_day || null,
        check_count: photoChecks.length,
      },
      photoDays
    );

    const history =
      frequency === 'weekly'
        ? buildMonthWeeklyHistory(photoDays, month, today)
        : buildMonthDailyHistory(photoDays, month, today);

    return res.json({
      place,
      checks: photoChecks,
      history,
      history_kind: frequency === 'weekly' ? 'weekly' : 'daily',
      history_month: month,
      history_month_label: monthLabel(month),
      history_month_prev: shiftMonth(month, -1),
      history_month_next: shiftMonth(month, 1),
      today,
      week_start: weekStartMonday(today),
      week_end: weekEndSunday(today),
      can_manage: canManageEnrollment(role),
      can_log_check: true,
    });
  } catch (err) {
    console.error('officeMaintenance getPlaceDashboard error:', err);
    return res.status(500).json({ message: 'Failed to load place dashboard.' });
  }
}

async function createPlaceCheck(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const placeId = parseUserId(req.params.placeId);
    if (!placeId) {
      return res.status(400).json({ message: 'Invalid place.' });
    }

    const { rows: placeRows } = await pool.query(
      `
        SELECT id, owner_user_id, is_active
        FROM office_maintenance_places
        WHERE id = $1
        LIMIT 1
      `,
      [placeId]
    );
    if (!placeRows[0] || placeRows[0].is_active === false) {
      return res.status(404).json({ message: 'Place not found or inactive.' });
    }
    if (!(await assertCanViewOwnerPlaces(req, placeRows[0].owner_user_id))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    if (!req.file?.buffer) {
      return res.status(400).json({ message: 'Photo is required for a cleanliness check.' });
    }

    const notes = String(req.body?.notes || '')
      .trim()
      .slice(0, 1000) || null;
    const checkDay = karachiToday();

    const saved = await savePlaceCheckPhoto(placeId, req.file);
    if (!saved?.relativePath) {
      return res.status(400).json({ message: 'Could not save photo. Use an image file.' });
    }

    try {
      const { rows } = await pool.query(
        `
          INSERT INTO office_maintenance_place_checks
            (place_id, checked_by, checked_at, check_day, notes, photo_path, photo_mime)
          VALUES ($1, $2, NOW(), $3::date, $4, $5, $6)
          RETURNING id, place_id, checked_by, checked_at, check_day, notes, photo_path
        `,
        [placeId, req.user.id, checkDay, notes, saved.relativePath, saved.contentType]
      );

      const { rows: nameRows } = await pool.query(
        `SELECT name, username FROM users WHERE id = $1 LIMIT 1`,
        [req.user.id]
      );

      return res.status(201).json({
        check: mapPlaceCheckRow({
          ...rows[0],
          checked_by_name: nameRows[0]?.name || nameRows[0]?.username || null,
        }),
        message: 'Cleanliness check saved.',
      });
    } catch (err) {
      if (err && err.code === '23505') {
        return res.status(409).json({
          message: 'A check for today already exists for this place.',
        });
      }
      throw err;
    }
  } catch (err) {
    console.error('officeMaintenance createPlaceCheck error:', err);
    return res.status(500).json({ message: 'Failed to save check.' });
  }
}

async function getPlaceCheckPhoto(req, res) {
  try {
    const role = normalizeRole(req.user?.role);
    if (!(await userCanAccessFeature(req.user.id, role))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const placeId = parseUserId(req.params.placeId);
    const checkId = parseUserId(req.params.checkId);
    if (!placeId || !checkId) {
      return res.status(400).json({ message: 'Invalid request.' });
    }

    const { rows: placeRows } = await pool.query(
      `
        SELECT owner_user_id
        FROM office_maintenance_places
        WHERE id = $1
        LIMIT 1
      `,
      [placeId]
    );
    if (!placeRows[0]) {
      return res.status(404).json({ message: 'Place not found.' });
    }
    if (!(await assertCanViewOwnerPlaces(req, placeRows[0].owner_user_id))) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const { rows } = await pool.query(
      `
        SELECT photo_path, photo_mime
        FROM office_maintenance_place_checks
        WHERE id = $1 AND place_id = $2
        LIMIT 1
      `,
      [checkId, placeId]
    );
    if (!rows[0]?.photo_path) {
      return res.status(404).json({ message: 'Photo not found.' });
    }

    const abs = absoluteFromRelative(rows[0].photo_path);
    try {
      await fsp.access(abs);
    } catch {
      return res.status(404).json({ message: 'Photo file missing.' });
    }

    res.setHeader('Content-Type', rows[0].photo_mime || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(abs);
  } catch (err) {
    console.error('officeMaintenance getPlaceCheckPhoto error:', err);
    return res.status(500).json({ message: 'Failed to open photo.' });
  }
}

module.exports = {
  getAccess,
  resolvePersonRef,
  resolvePlaceRef,
  listAssignees,
  updateAssignee,
  getAssigneeDashboard,
  createCheck,
  getCheckPhoto,
  listPlaces,
  createPlace,
  updatePlace,
  deletePlace,
  getPlaceDashboard,
  createPlaceCheck,
  getPlaceCheckPhoto,
  computePeriodStatus,
  periodLabel,
  buildDailyHistory,
  buildWeeklyHistory,
  buildMonthDailyHistory,
  buildMonthWeeklyHistory,
  normalizeMonthKey,
  shiftMonth,
  monthLabel,
  addDays,
  weekStartMonday,
  weekEndSunday,
  karachiToday,
};
