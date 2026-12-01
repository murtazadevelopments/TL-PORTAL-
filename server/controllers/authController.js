const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { attachReadableUrls } = require('../utils/storageUrls');
const { saveUserFile } = require('../services/localStorage');
const {
  notifyDesignatedNewSignup,
  notifyUserSignup,
  notifyUsernameReminder,
  notifyPasswordReset,
} = require('../services/notifications');
const { recordSuccessfulLogin } = require('../services/loginActivity');
const { writeAuditLog } = require('../utils/auditLog');
const { frontendBaseUrl } = require('../utils/frontendUrl');
const {
  ensureEmploymentTypeColumn,
  normalizeEmploymentType,
} = require('../utils/employmentType');
const { ensureUsersTextColumns } = require('../utils/ensureUsersTextColumns');
const { notifyAfterResponse } = require('../utils/notifyAfterResponse');
const { blockedLoginMessage, invalidateAccountStatus } = require('../utils/accountStatus');
const { invalidateRequestUser } = require('../utils/requestUserCache');
const {
  findIdentityConflict,
  preferOpenAccounts,
  digitsOnly,
} = require('../utils/identityUniqueness');
const {
  CNIC_INVALID_MESSAGE,
  ensureCnicFormatted,
  normalizeCnicForStorage,
} = require('../utils/cnicFormat');
const {
  CONTACT_INVALID_MESSAGE,
  ensureContactFormatted,
  normalizeContactForStorage,
} = require('../utils/contactFormat');

const INVALID_CNIC_MESSAGE = CNIC_INVALID_MESSAGE;

const MAX_FAILED_LOGINS = 5;

const USER_PUBLIC_COLUMNS = `
  id, employee_id, username, name, email, contact_number,
  address, cnic_number, cnic_front_url, cnic_back_url, cv_url,
  profile_picture_url, role, department, education, last_job_status,
  employment_type,
  bank_name, account_title, iban, account_number,
  date_joined, created_at, updated_at
`;

/** Login / token user row — explicit columns (no SELECT *). Includes password for bcrypt. */
const USER_AUTH_COLUMNS = `
  id, employee_id, username, name, email, contact_number,
  address, cnic_number, cnic_front_url, cnic_back_url, cv_url, employment_form_url, profile_picture_url,
  role, department, designation, status, branch, shift, salary,
  education, last_job_status, employment_type, staff_kind, date_of_birth,
  date_of_joining, date_joined, created_at, updated_at, is_active,
  work_start_hour, work_end_hour,
  bank_name, account_title, iban, account_number,
  emergency_contact_name, emergency_contact_number,
  reference_person AS reference_person_name,
  failed_login_attempts, locked_at, blocked_at, blocked_reason, last_day_in_office, resigned_at,
  terminated_at, exit_remarks,
  profile_alert_at, profile_alert_sent_at, photo_alert_sent_at, photo_alert_count, photo_alert_locked_at,
  profile_alert_count, profile_incomplete_locked_at,
  password
`;

const USERNAME_REGEX = /^[a-z0-9._]+$/;

const LAST_JOB_STATUSES = new Set([
  'still_employed',
  'resigned',
  'terminated',
  'fresh_graduate',
  'other',
]);

const {
  createAuthSession,
  revokeSession,
  revokeAllUserSessions,
  clearSessionCookie,
} = require('../utils/authSessions');

function omitPassword(row) {
  if (!row) return null;
  const { password, salary, ...safe } = row;
  safe.salary_hidden = true;
  return safe;
}

function getFile(req, field) {
  return req.files?.[field]?.[0] || null;
}

function sendSignupNotifications(user) {
  return notifyAfterResponse('signup-notify', user?.id, async () => {
    await notifyUserSignup(user);
    await notifyDesignatedNewSignup(user);
  });
}

async function signupIdentityTaken({ username, email, contactNumber, cnicNumber }) {
  const conflict = await findIdentityConflict({
    username,
    email,
    contactNumber,
    cnicNumber,
  });
  return Boolean(conflict);
}

function parseSignupDateOfBirth(value) {
  const raw = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [year, month, day] = raw.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (date.getTime() > todayUtc) return null;
  return raw;
}

/**
 * POST /api/auth/signup
 * employee_id is NOT set here — admin assigns it later in the admin panel.
 */
async function signup(req, res) {
  try {
    await ensureEmploymentTypeColumn();
    await ensureUsersTextColumns();
    await ensureCnicFormatted();
    await ensureContactFormatted();

    const {
      username,
      name,
      email,
      password,
      contact_number,
      address,
      date_of_birth,
      cnic_number,
      education,
      last_job_status,
      employment_type,
      team,
      department,
      bank_name,
      account_title,
      account_number,
      iban,
    } = req.body;

    const cnicFront = getFile(req, 'cnic_front');
    const cnicBack = getFile(req, 'cnic_back');
    const cv = getFile(req, 'cv');
    const profilePicture = getFile(req, 'profile_picture');

    if (
      !username ||
      !name ||
      !email ||
      !password ||
      !contact_number ||
      !address ||
      !date_of_birth ||
      !cnic_number ||
      !education ||
      !last_job_status ||
      !employment_type ||
      !bank_name ||
      !account_title ||
      !account_number ||
      !iban
    ) {
      return res.status(400).json({
        message:
          'username, name, email, password, contact_number, address, date_of_birth, cnic_number, education, last_job_status, employment_type, bank_name, account_title, account_number, and iban are required.',
      });
    }

    const normalizedDob = parseSignupDateOfBirth(date_of_birth);
    if (!normalizedDob) {
      return res.status(400).json({
        message: 'date_of_birth must be a valid date (YYYY-MM-DD) and cannot be in the future.',
      });
    }

    const normalizedContact = normalizeContactForStorage(contact_number);
    if (!normalizedContact) {
      return res.status(400).json({ message: CONTACT_INVALID_MESSAGE });
    }

    const normalizedCnic = normalizeCnicForStorage(cnic_number);
    if (!normalizedCnic) {
      return res.status(400).json({ message: INVALID_CNIC_MESSAGE });
    }

    const teamName = String(team || department || '').trim();
    if (!teamName) {
      return res.status(400).json({
        message: 'Team is required.',
      });
    }
    if (teamName.length > 120) {
      return res.status(400).json({
        message: 'Team must be 120 characters or fewer.',
      });
    }

    const normalizedUsername = String(username).trim().toLowerCase();

    if (normalizedUsername.length < 3 || normalizedUsername.length > 30) {
      return res.status(400).json({
        message: 'Username must be between 3 and 30 characters.',
      });
    }

    if (!USERNAME_REGEX.test(normalizedUsername)) {
      return res.status(400).json({
        message:
          'Username may only contain lowercase letters, numbers, dots, and underscores.',
      });
    }

    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    if (!LAST_JOB_STATUSES.has(String(last_job_status).trim())) {
      return res.status(400).json({
        message:
          'last_job_status must be one of: still_employed, resigned, terminated, fresh_graduate, other.',
      });
    }

    const normalizedEmploymentType = normalizeEmploymentType(employment_type);
    if (!normalizedEmploymentType) {
      return res.status(400).json({
        message: 'employment_type must be one of: onsite, remote.',
      });
    }

    // Profile picture required; CV and CNIC files optional
    if (!profilePicture) {
      return res.status(400).json({
        message: 'profile_picture is required.',
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (
      await signupIdentityTaken({
        username: normalizedUsername,
        email: normalizedEmail,
        contactNumber: normalizedContact,
        cnicNumber: normalizedCnic,
      })
    ) {
      return res.status(409).json({ message: 'account already exists' });
    }
    const hashedPassword = await bcrypt.hash(password, 10);

    // Insert first (null file paths) so we can store under u{id}/
    const insertQuery = `
      INSERT INTO users (
        employee_id, username, name, email, password,
        contact_number, address, cnic_number, date_of_birth,
        cnic_front_url, cnic_back_url, cv_url, profile_picture_url,
        role, department, education, last_job_status, employment_type,
        bank_name, account_title, account_number, iban,
        status, date_joined
      )
      VALUES (
        NULL, $1, $2, $3, $4,
        $5, $6, $7, $8::date,
        NULL, NULL, NULL, NULL,
        $9, $10, $11, $12, $13,
        $14, $15, $16, $17,
        'inactive', NOW()
      )
      RETURNING ${USER_PUBLIC_COLUMNS}
    `;

    const { rows } = await pool.query(insertQuery, [
      normalizedUsername,
      String(name).trim(),
      normalizedEmail,
      hashedPassword,
      normalizedContact,
      String(address).trim(),
      normalizedCnic,
      normalizedDob,
      'employee',
      teamName,
      String(education).trim(),
      String(last_job_status).trim(),
      normalizedEmploymentType,
      String(bank_name).trim(),
      String(account_title).trim(),
      String(account_number).trim(),
      String(iban).trim(),
    ]);

    let userRow = rows[0];

    try {
      const [cv_url, profile_picture_url, cnic_front_url, cnic_back_url] = await Promise.all([
        cv ? saveUserFile(userRow, 'cv', cv) : Promise.resolve(null),
        saveUserFile(userRow, 'profile', profilePicture),
        cnicFront ? saveUserFile(userRow, 'cnic_front', cnicFront) : Promise.resolve(null),
        cnicBack ? saveUserFile(userRow, 'cnic_back', cnicBack) : Promise.resolve(null),
      ]);

      const { rows: updated } = await pool.query(
        `
          UPDATE users
          SET cv_url = $1,
              profile_picture_url = $2,
              cnic_front_url = $3,
              cnic_back_url = $4,
              updated_at = NOW()
          WHERE id = $5
          RETURNING ${USER_PUBLIC_COLUMNS}
        `,
        [cv_url, profile_picture_url, cnic_front_url, cnic_back_url, userRow.id]
      );
      userRow = updated[0];
    } catch (uploadErr) {
      console.error('signup local upload failed:', uploadErr.message || uploadErr);
      // Keep the account; admin can ask user to re-upload docs after approval
    }

    const user = await attachReadableUrls(userRow);

    // Send mail before the HTTP response so Hostinger cannot freeze the
    // isolate after res.json and drop the SMTP send.
    await sendSignupNotifications(user);

    return res.status(201).json({
      user,
      pendingApproval: true,
      message:
        'Your account has been created and is pending admin approval. You will be able to sign in once an administrator activates your account.',
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ message: 'account already exists' });
    }

    console.error('signup error:', err);
    if (err.code === '22001') {
      return res.status(400).json({
        message:
          'One of the fields is too long for the database. Please shorten the text and try again, or contact an administrator.',
      });
    }
    return res.status(err.status || 500).json({
      message: 'Unable to create account. Check your internet connection and try again.',
    });
  }
}

async function login(req, res) {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required.' });
    }

    const normalizedUsername = String(username).trim().toLowerCase();

    const { rows } = await pool.query(
      `SELECT ${USER_AUTH_COLUMNS} FROM users WHERE lower(trim(username)) = $1 LIMIT 1`,
      [normalizedUsername]
    );

    const user = rows[0];
    if (!user) {
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    if (String(user.staff_kind || '').toLowerCase() === 'lower') {
      return res.status(403).json({
        message: 'This is a payroll record only. Subordinate staff cannot sign in to the portal.',
        code: 'LOWER_STAFF_NO_LOGIN',
      });
    }

    if (user.is_active === false) {
      return res.status(403).json({
        message: 'This account has been deactivated. Contact an administrator.',
        code: 'ACCOUNT_DEACTIVATED',
      });
    }

    if (user.blocked_at) {
      return res.status(403).json(blockedLoginMessage(user));
    }

    const accountStatus = String(user.status || '')
      .trim()
      .toLowerCase();
    if (accountStatus === 'resigned' || accountStatus === 'terminated') {
      return res.status(403).json(blockedLoginMessage(user));
    }
    const role = String(user.role || '')
      .trim()
      .toLowerCase();
    // Signup-approval / employment-status gate: employees only.
    // CEO and admin always retain portal access when is_active (CEO has all access by default).
    if (role === 'employee' && accountStatus !== 'active') {
      return res.status(403).json({
        message: 'Your account is pending admin approval.',
        pendingApproval: true,
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.password);
    if (!passwordMatches) {
      const prevFails = Number(user.failed_login_attempts) || 0;
      const nextFails = prevFails + 1;
      if (nextFails >= MAX_FAILED_LOGINS) {
        await pool.query(
          `
            UPDATE users
            SET failed_login_attempts = $1, locked_at = NOW(), updated_at = NOW()
            WHERE id = $2
          `,
          [nextFails, user.id]
        );
        invalidateAccountStatus(user.id);
        try {
          await writeAuditLog({
            actorId: user.id,
            actorUsername: user.username,
            action: 'account_locked',
            targetTable: 'users',
            targetId: user.id,
            reason: `${nextFails} consecutive failed login attempts`,
          });
        } catch (auditErr) {
          console.warn('account_locked audit failed:', auditErr.message || auditErr);
        }
        return res.status(403).json({
          message:
            'Account locked due to too many failed attempts. Contact your admin.',
          accountLocked: true,
        });
      }

      await pool.query(
        `
          UPDATE users
          SET failed_login_attempts = $1, updated_at = NOW()
          WHERE id = $2
        `,
        [nextFails, user.id]
      );
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    // Successful password login — clear lockout counters
    if ((Number(user.failed_login_attempts) || 0) > 0 || user.locked_at) {
      await pool.query(
        `
          UPDATE users
          SET failed_login_attempts = 0, locked_at = NULL, updated_at = NOW()
          WHERE id = $1
        `,
        [user.id]
      );
      invalidateAccountStatus(user.id);
    }

    const safeUser = await attachReadableUrls(omitPassword(user));

    await createAuthSession(req, res, user);

    // Best-effort login log + email — never block the response
    void recordSuccessfulLogin(req, user);

    // Token lives in httpOnly cookie — not returned in JSON body.
    return res.json({
      user: safeUser,
      session: true,
    });
  } catch (err) {
    console.error('login error:', err);
    return res.status(500).json({ message: 'Server error during login.' });
  }
}

/**
 * POST /api/auth/logout — revoke current session + clear cookie.
 */
async function logout(req, res) {
  try {
    if (req.sessionId) {
      await revokeSession(req.sessionId);
    } else if (req.user?.id) {
      await revokeAllUserSessions(req.user.id);
    }
  } catch (err) {
    console.warn('logout revoke failed:', err.message || err);
  }
  clearSessionCookie(res);
  return res.json({ message: 'Signed out.' });
}

function recoveryEmail(body) {
  return String(body?.email || '').trim().toLowerCase();
}

function recoveryUsername(body) {
  return String(body?.username || '').trim().toLowerCase();
}

async function findRecoveryUsers(email, username, cnic) {
  const cnicDigits = digitsOnly(cnic);
  if ((!email && !username) || !cnicDigits) return [];
  const params = [];
  const parts = [];
  if (email) {
    params.push(email);
    parts.push(`lower(trim(email)) = $${params.length}`);
  }
  if (username) {
    params.push(username);
    parts.push(`lower(trim(username)) = $${params.length}`);
  }
  params.push(cnicDigits);
  const cnicSql = `regexp_replace(COALESCE(cnic_number, ''), '[^0-9]', '', 'g') = $${params.length}`;
  const { rows } = await pool.query(
    `
      SELECT id, name, username, email, is_active, blocked_at, role,
             status, resigned_at, terminated_at, blocked_reason
      FROM users
      WHERE (${parts.join(' OR ')})
        AND ${cnicSql}
        AND NULLIF(TRIM(username), '') IS NOT NULL
      ORDER BY (is_active IS TRUE) DESC, id DESC
      LIMIT 8
    `,
    params
  );
  return preferOpenAccounts(rows).filter((row) => !row.blocked_at);
}

function recoveryIdentity(body) {
  const email = recoveryEmail(body);
  const username = recoveryUsername(body);
  const identifier = String(body?.identifier || '').trim().toLowerCase();
  if (email || username) return { email, username };
  if (!identifier) return { email: '', username: '' };
  if (identifier.includes('@')) return { email: identifier, username: '' };
  return { email: '', username: identifier };
}

/**
 * POST /api/auth/forgot-username  { email, username, cnic }
 */
async function forgotUsername(req, res) {
  try {
    const { email, username } = recoveryIdentity(req.body);
    if (!email && !username) {
      return res.status(400).json({ message: 'Email or username is required.' });
    }

    const users = await findRecoveryUsers(email, username, req.body?.cnic || req.body?.cnic_number);
    const user = users[0];
    if (!user) {
      return res.status(400).json({ message: INVALID_CNIC_MESSAGE });
    }

    console.log(`[forgot-username] email=${user.email} username=${user.username} id=${user.id}`);
    await notifyAfterResponse('forgot-username', user.id, () => notifyUsernameReminder(users));
    return res.json({ message: 'We sent your username to your registered email.' });
  } catch (err) {
    console.error('forgotUsername error:', err);
    return res.status(500).json({ message: 'Unable to process request.' });
  }
}

/**
 * POST /api/auth/forgot-password  { email, username, cnic }
 */
async function forgotPassword(req, res) {
  try {
    const { email, username } = recoveryIdentity(req.body);
    if (!email && !username) {
      return res.status(400).json({ message: 'Email or username is required.' });
    }

    const users = await findRecoveryUsers(email, username, req.body?.cnic || req.body?.cnic_number);
    const user = users[0];
    if (!user) {
      return res.status(400).json({ message: INVALID_CNIC_MESSAGE });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expiresAt]
    );

    const resetUrl = `${frontendBaseUrl()}/reset-password?token=${rawToken}`;
    console.log(
      `[forgot-password] sending username=${user.username} id=${user.id} to=${user.email}`
    );
    await notifyAfterResponse('forgot-password', user.id, () =>
      notifyPasswordReset(user, resetUrl)
    );
    return res.json({ message: 'We sent a password reset link to your registered email.' });
  } catch (err) {
    console.error('forgotPassword error:', err);
    return res.status(500).json({ message: 'Unable to process request.' });
  }
}

/**
 * POST /api/auth/reset-password  { token, password }
 */
async function resetPassword(req, res) {
  try {
    const { token, password } = req.body || {};

    if (!token || !password) {
      return res.status(400).json({ message: 'Token and new password are required.' });
    }

    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');

    const { rows } = await pool.query(
      `
        SELECT id, user_id, expires_at, used_at
        FROM password_reset_tokens
        WHERE token_hash = $1
        LIMIT 1
      `,
      [tokenHash]
    );

    const row = rows[0];
    if (!row || row.used_at || new Date(row.expires_at) < new Date()) {
      return res.status(400).json({ message: 'Invalid or expired reset token.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await pool.query('BEGIN');
    try {
      await pool.query(`UPDATE users SET password = $1, updated_at = NOW() WHERE id = $2`, [
        hashedPassword,
        row.user_id,
      ]);
      invalidateRequestUser(row.user_id);
      await pool.query(
        `UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1`,
        [row.id]
      );
      // Invalidate any other unused tokens for this user
      await pool.query(
        `
          UPDATE password_reset_tokens
          SET used_at = NOW()
          WHERE user_id = $1 AND used_at IS NULL AND id <> $2
        `,
        [row.user_id, row.id]
      );
      await pool.query('COMMIT');
    } catch (e) {
      await pool.query('ROLLBACK');
      throw e;
    }

    try {
      await revokeAllUserSessions(row.user_id);
    } catch (revErr) {
      console.warn('resetPassword session revoke failed:', revErr.message || revErr);
    }
    clearSessionCookie(res);

    return res.json({ message: 'Password updated. You can sign in with your new password.' });
  } catch (err) {
    console.error('resetPassword error:', err);
    return res.status(500).json({ message: 'Server error resetting password.' });
  }
}

/**
 * POST /api/auth/change-password  (authenticated)
 * { current_password, new_password }
 */
async function changePassword(req, res) {
  try {
    const { current_password, new_password } = req.body || {};

    if (!current_password || !new_password) {
      return res.status(400).json({
        message: 'current_password and new_password are required.',
      });
    }

    if (typeof new_password !== 'string' || new_password.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters.' });
    }

    const { rows } = await pool.query(`SELECT id, password FROM users WHERE id = $1 LIMIT 1`, [
      req.user.id,
    ]);

    const user = rows[0];
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const ok = await bcrypt.compare(String(current_password), user.password);
    if (!ok) {
      return res.status(401).json({ message: 'Current password is incorrect.' });
    }

    const hashedPassword = await bcrypt.hash(String(new_password), 10);
    await pool.query(`UPDATE users SET password = $1, updated_at = NOW() WHERE id = $2`, [
      hashedPassword,
      user.id,
    ]);
    invalidateRequestUser(user.id);

    try {
      await revokeAllUserSessions(user.id);
    } catch (revErr) {
      console.warn('changePassword session revoke failed:', revErr.message || revErr);
    }
    clearSessionCookie(res);

    return res.json({
      message: 'Password changed successfully. Please sign in again.',
      reauth: true,
    });
  } catch (err) {
    console.error('changePassword error:', err);
    return res.status(500).json({ message: 'Server error changing password.' });
  }
}

module.exports = {
  signup,
  login,
  logout,
  forgotUsername,
  forgotPassword,
  resetPassword,
  changePassword,
};
