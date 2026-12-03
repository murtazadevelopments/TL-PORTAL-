const pool = require('../config/db');
const { notifyApp } = require('../services/notifications');
const { sendEmailSafe } = require('../services/email');
const {
  karachiToday,
  weekStartMonday,
  weekEndSunday,
  computePeriodStatus,
} = require('../controllers/officeMaintenanceController');

const OFFICE_MAINTENANCE_KEY = 'office:maintenance';

function frontendBase() {
  return String(process.env.FRONTEND_URL || 'https://texturedlab.org')
    .trim()
    .replace(/\/+$/, '');
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isKarachiMonday(dayKey) {
  const [y, m, d] = String(dayKey)
    .split('-')
    .map((n) => Number(n));
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCDay() === 1;
}

async function alreadyReminded(userId, remindDay, kind) {
  const { rows } = await pool.query(
    `
      SELECT 1
      FROM office_maintenance_reminder_log
      WHERE user_id = $1
        AND remind_day = $2::date
        AND kind = $3
      LIMIT 1
    `,
    [userId, remindDay, kind]
  );
  return Boolean(rows[0]);
}

async function markReminded(userId, remindDay, kind, placeCount) {
  await pool.query(
    `
      INSERT INTO office_maintenance_reminder_log
        (user_id, remind_day, kind, place_count)
      VALUES ($1, $2::date, $3, $4)
      ON CONFLICT (user_id, remind_day, kind) DO NOTHING
    `,
    [userId, remindDay, kind, placeCount]
  );
}

async function loadDuePlaces({ frequency, sinceDay }) {
  const { rows } = await pool.query(
    `
      SELECT
        p.id,
        p.name,
        p.owner_user_id,
        p.check_frequency,
        u.name AS owner_name,
        u.email AS owner_email,
        COALESCE(
          ARRAY_AGG(c.check_day::text)
            FILTER (
              WHERE c.check_day IS NOT NULL
                AND c.photo_path IS NOT NULL
                AND BTRIM(c.photo_path) <> ''
            ),
          '{}'::text[]
        ) AS photo_days
      FROM office_maintenance_places p
      INNER JOIN users u ON u.id = p.owner_user_id
      INNER JOIN admin_permissions ap
        ON ap.user_id = p.owner_user_id
       AND ap.permission_key = $1
      LEFT JOIN office_maintenance_place_checks c
        ON c.place_id = p.id
       AND c.check_day >= $3::date
      WHERE p.is_active = TRUE
        AND p.check_frequency = $2
        AND COALESCE(u.is_active, true) = true
        AND u.blocked_at IS NULL
      GROUP BY p.id, p.name, p.owner_user_id, p.check_frequency, u.name, u.email
      ORDER BY p.owner_user_id ASC, LOWER(p.name) ASC
    `,
    [OFFICE_MAINTENANCE_KEY, frequency, sinceDay]
  );
  return rows;
}

async function remindOwners({ kind, frequency, sinceDay, today, periodNote }) {
  const rows = await loadDuePlaces({ frequency, sinceDay });
  const byOwner = new Map();

  for (const row of rows) {
    const days = Array.isArray(row.photo_days) ? row.photo_days : [];
    const status = computePeriodStatus(frequency, days, today);
    if (status !== 'Missed') continue;
    const ownerId = Number(row.owner_user_id);
    if (!ownerId) continue;
    const list = byOwner.get(ownerId) || {
      userId: ownerId,
      name: row.owner_name || 'there',
      email: row.owner_email || null,
      places: [],
    };
    list.places.push(String(row.name || 'Untitled').trim() || 'Untitled');
    byOwner.set(ownerId, list);
  }

  let notified = 0;
  for (const owner of byOwner.values()) {
    if (await alreadyReminded(owner.userId, today, kind)) continue;

    const names = owner.places;
    const label =
      names.length === 1
        ? names[0]
        : `${names.length} places (${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''})`;
    const dashUrl = `${frontendBase()}/office-maintenance`;
    const subject =
      kind === 'weekly'
        ? `Office maintenance weekly check due — ${label}`
        : `Office maintenance daily check due — ${label}`;
    const body =
      kind === 'weekly'
        ? `Weekly photo check still needed for: ${names.join(', ')}. ${periodNote}`
        : `Daily photo check still needed for: ${names.join(', ')}. ${periodNote}`;

    try {
      await notifyApp(
        owner.userId,
        {
          title: kind === 'weekly' ? 'Weekly maintenance check' : 'Daily maintenance check',
          body,
          url: '/office-maintenance',
          tag: `om-${kind}-${today}`,
          collapse: true,
        },
        { urgency: 'high' }
      );
    } catch (err) {
      console.error(
        `[om-reminders] push failed user=${owner.userId}:`,
        err.message || err
      );
    }

    if (owner.email) {
      try {
        await sendEmailSafe({
          emailType: `office_maintenance_${kind}_reminder`,
          to: owner.email,
          subject,
          meta: { userId: String(owner.userId), remindDay: today, kind },
          text: [
            `Hi ${owner.name},`,
            '',
            body,
            '',
            `Open your dashboard: ${dashUrl}`,
            '',
            'A photo is required. Without a photo the item stays Missed.',
          ].join('\n'),
          html: `
            <p>Hi ${escapeHtml(owner.name)},</p>
            <p>${escapeHtml(body)}</p>
            <p><strong>Places:</strong></p>
            <ul>${names.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
            <p><a href="${escapeHtml(dashUrl)}">Open office maintenance</a></p>
            <p>A photo is required. Without a photo the item stays Missed.</p>
          `,
        });
      } catch (err) {
        console.error(
          `[om-reminders] email failed user=${owner.userId}:`,
          err.message || err
        );
      }
    }

    await markReminded(owner.userId, today, kind, names.length);
    notified += 1;
  }

  return { owners: byOwner.size, notified, placesDue: rows.length };
}

/**
 * Morning Office Maintenance reminders (Asia/Karachi).
 * - Daily places: every day if today still Missed
 * - Weekly places: Monday only if current week still Missed
 */
async function runOfficeMaintenanceReminders(now = new Date()) {
  const today = karachiToday();
  const weekStart = weekStartMonday(today);
  const weekEnd = weekEndSunday(today);
  const summary = { today, daily: null, weekly: null };

  summary.daily = await remindOwners({
    kind: 'daily',
    frequency: 'daily',
    sinceDay: today,
    today,
    periodNote: `Today is ${today} (Asia/Karachi).`,
  });

  if (isKarachiMonday(today)) {
    summary.weekly = await remindOwners({
      kind: 'weekly',
      frequency: 'weekly',
      sinceDay: weekStart,
      today,
      periodNote: `This week is ${weekStart} → ${weekEnd} (Asia/Karachi).`,
    });
  } else {
    summary.weekly = { skipped: true, reason: 'not_monday' };
  }

  console.log('[om-reminders]', JSON.stringify(summary));
  return summary;
}

module.exports = { runOfficeMaintenanceReminders };
