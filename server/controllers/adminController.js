const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { attachReadableUrls, withProfileApiUrl } = require('../utils/storageUrls');
const { deleteRelativeFile, saveUserFile } = require('../services/localStorage');
const {
  notifyEmployeeAdminUpdated,
  notifyAccountApproved,
  summarizeChanges,
  queueCeoBranchManagerNotice,
} = require('../services/notifications');
const { writeAuditLog } = require('../utils/auditLog');
const {
  loadAdminPermissions,
  loadAdminPermissionAccess,
} = require('../middleware/permissions');
const {
  employeeMatchesScope,
  normalizeScope,
  employmentAccessWhere,
} = require('../utils/employeeScope');
const {
  ensureBlockedColumn,
  invalidateAccountStatus,
  RESIGNED_REASON,
  TERMINATED_REASON,
  isResignedAccount,
  isTerminatedAccount,
  isClosedAccount,
} = require('../utils/accountStatus');
const { invalidateRequestUser } = require('../utils/requestUserCache');
const { ensureUsersBranchNotEnumLocked } = require('../utils/usersBranchConstraint');
const {
  missingEmployeePortalFields,
  formatFieldList,
  ensureProfileAlertColumns,
  profileAlertCooldown,
  photoAlertCooldown,
  photoAlertCount,
  isPhotoAlertLocked,
  PHOTO_ALERT_SUBJECT,
  PHOTO_ALERT_BODY,
  withDocumentPresence,
  profileAlertCount,
  PROFILE_ALERT_MAX,
  PHOTO_ALERT_MAX,
  isProfileLockExempt,
} = require('../utils/profileCompleteness');
const {
  ensureEmploymentTypeColumn,
  normalizeEmploymentType,
} = require('../utils/employmentType');
const { ensureAttendanceTables } = require('../utils/attendanceSchema');
const { normalizeWorkHours } = require('../utils/workHours');
const { findShiftName } = require('./shiftsController');
const { findDesignationName } = require('./designationsController');
const {
  ensureStaffKindColumn,
  ensureLowerStaffExtraColumns,
  isLowerStaff,
} = require('../utils/staffKind');
const { deliverOneMessage } = require('./messagesController');
const { notifyAfterResponse } = require('../utils/notifyAfterResponse');
const { ensureSalaryColumn } = require('../utils/ensureSalaryColumn');
const { findIdentityConflict } = require('../utils/identityUniqueness');
const {
  CNIC_INVALID_MESSAGE,
  ensureCnicFormatted,
  normalizeCnicForStorage,
} = require('../utils/cnicFormat');
const {
  toEmployeeListDto,
  toEmployeeDetailDto,
} = require('../utils/sensitiveFields');
const {
  CONTACT_INVALID_MESSAGE,
  ensureContactFormatted,
  formatContactDisplay,
  normalizeContactForStorage,
} = require('../utils/contactFormat');

const USERNAME_REGEX = /^[a-z0-9._]+$/;
const LAST_JOB_STATUSES = new Set([
  'still_employed',
  'still_employed',
  'resigned',
  'terminated',
  'fresh_graduate',
  'fresh_graduate',
  'other',
]);

/** List payload — no transfer history, no document bytes/URLs, no alert timestamps (lazy on detail). */
const LIST_COLUMNS = `
  id, employee_id, username, name, email, contact_number, cnic_number,
  department, designation, status, branch, shift, salary, date_of_joining,
  education, last_job_status, employment_type, staff_kind, profile_picture_url, created_at, is_active,
  failed_login_attempts, locked_at, blocked_at, blocked_reason, last_day_in_office, resigned_at,
  terminated_at, exit_remarks,
  bank_name, account_title, iban, account_number,
  emergency_contact_name, emergency_contact_number,
  reference_person AS reference_person_name,
  profile_alert_count, photo_alert_count,
  staff_extra_1_kind, staff_extra_1_label, staff_extra_1_text,
  staff_extra_2_kind, staff_extra_2_label, staff_extra_2_text,
  (NULLIF(TRIM(COALESCE(profile_picture_url, '')), '') IS NOT NULL) AS profile_picture_on_file,
  (NULLIF(TRIM(COALESCE(cnic_front_url, '')), '') IS NOT NULL) AS cnic_front_on_file,
  (NULLIF(TRIM(COALESCE(cnic_back_url, '')), '') IS NOT NULL) AS cnic_back_on_file,
  (NULLIF(TRIM(COALESCE(cv_url, '')), '') IS NOT NULL) AS cv_on_file
`;

const DETAIL_COLUMNS = `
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
  staff_extra_1_kind, staff_extra_1_label, staff_extra_1_text, staff_extra_1_url,
  staff_extra_2_kind, staff_extra_2_label, staff_extra_2_text, staff_extra_2_url
`;

const ALLOWED_UPDATE_FIELDS = [
  'employee_id',
  'status',
  'department',
  'designation',
  'branch',
  'shift',
  'date_of_joining',
  'employment_type',
  'work_start_hour',
  'work_end_hour',
  'cnic_number',
];

const REQUIRED_ADMIN_FIELDS = [
  'employee_id',
  'status',
  'department',
  'designation',
  'branch',
  'shift',
  'date_of_joining',
  'cnic_number',
];

function isEmptyValue(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

function isSalaryMissing(value) {
  if (isEmptyValue(value)) return true;
  const n = Number(value);
  return !Number.isFinite(n) || n <= 0;
}

function canManageLowerStaff(req) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'ceo' || role === 'manager') return true;
  const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  // Subordinate staff is a dedicated grant — do not imply it from HR add-employee.
  return perms.includes('staff:subordinate') || perms.includes('*');
}

function canAddPortalEmployees(req) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'ceo' || role === 'manager') return true;
  const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  return perms.includes('hr:add_employee') || perms.includes('*');
}

function directoryAccess(req) {
  const role = String(req.user?.role || '').toLowerCase();
  const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  const ceo = role === 'ceo' || role === 'manager' || perms.includes('*');
  return {
    ceo,
    // Portal employee directory — not granted by staff:subordinate alone.
    canOnsiteDirectory:
      ceo || perms.includes('employees:view') || perms.includes('hr:add_employee'),
    canRemoteDirectory: ceo || perms.includes('employees:remote'),
    canEditOnsite: ceo || perms.includes('employees:edit') || perms.includes('hr:add_employee'),
    canEditRemote: ceo || perms.includes('employees:remote'),
  };
}

function isRemoteEmployment(value) {
  return String(value || '').trim().toLowerCase() === 'remote';
}

function slugLowerStaffUsername(name) {
  const base = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 18);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `ls.${base || 'staff'}.${suffix}`;
}

function getMulterFile(req, field) {
  return req.files?.[field]?.[0] || null;
}

function parseExtraKind(value) {
  const key = String(value || '')
    .trim()
    .toLowerCase();
  return key === 'text' || key === 'file' ? key : null;
}

function extraSlotFromBody(body, slot) {
  const kind = parseExtraKind(body[`extra_${slot}_kind`]);
  const label = String(body[`extra_${slot}_label`] || '').trim() || null;
  const text = String(body[`extra_${slot}_text`] || '').trim() || null;
  return { kind, label, text };
}

async function saveLowerStaffUploads(user, req) {
  const patch = {};
  const cnicFront = getMulterFile(req, 'cnic_front');
  const cnicBack = getMulterFile(req, 'cnic_back');
  const extra1 = getMulterFile(req, 'extra_1_file');
  const extra2 = getMulterFile(req, 'extra_2_file');
  if (cnicFront) patch.cnic_front_url = await saveUserFile(user, 'cnic_front', cnicFront);
  if (cnicBack) patch.cnic_back_url = await saveUserFile(user, 'cnic_back', cnicBack);
  if (extra1) patch.staff_extra_1_url = await saveUserFile(user, 'staff_extra_1', extra1);
  if (extra2) patch.staff_extra_2_url = await saveUserFile(user, 'staff_extra_2', extra2);
  return patch;
}

function redactSalary(row, canSee) {
  if (!row) return row;
  const salaryOnFile = !isSalaryMissing(row.salary);
  if (canSee) {
    return { ...row, salary_hidden: false, salary_on_file: salaryOnFile };
  }
  const copy = { ...row };
  delete copy.salary;
  copy.salary_hidden = true;
  copy.salary_on_file = salaryOnFile;
  return copy;
}

function storagePathFromUrl(value) {
  if (!value) return null;
  const v = String(value);
  if (v.startsWith('http://') || v.startsWith('https://')) return null;
  return v;
}

async function withListUrls(row) {
  return withProfileApiUrl(row);
}

async function resolvePermissionScopes(req) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'ceo' || role === 'manager') return {};
  if (req.user?.permissionScopes && typeof req.user.permissionScopes === 'object') {
    return req.user.permissionScopes;
  }
  if (role === 'admin' && req.user?.id) {
    const access = await loadAdminPermissionAccess(req.user.id);
    req.user.permissions = access.permissions;
    req.user.permissionScopes = access.scopes;
    return access.scopes;
  }
  return {};
}

function scopeForPermission(scopes, key) {
  return normalizeScope(scopes?.[key]);
}

/**
 * Directory search/filter clauses. CNIC is matched on full digits in SQL but
 * responses still go through toEmployeeListDto (masked). Requires the same
 * employees:view / remote / subordinate permission as the list itself.
 */
function appendDirectorySearchFilters(whereSql, baseParams, query) {
  const params = [...baseParams];
  let sql = whereSql;
  let i = params.length + 1;

  const qRaw = String(query.q || query.search || '').trim();
  const q = qRaw.toLowerCase();
  const qDigits = qRaw.replace(/\D/g, '');

  const department = String(query.department || query.team || '').trim();
  const branch = String(query.branch || '').trim();
  const shift = String(query.shift || '').trim();

  if (department && department.toLowerCase() !== 'all') {
    sql += ` AND LOWER(COALESCE(TRIM(department), '')) = LOWER($${i})`;
    params.push(department);
    i += 1;
  }
  if (branch && branch.toLowerCase() !== 'all') {
    sql += ` AND COALESCE(TRIM(branch), '') = $${i}`;
    params.push(branch);
    i += 1;
  }
  if (shift && shift.toLowerCase() !== 'all') {
    sql += ` AND COALESCE(TRIM(shift), '') = $${i}`;
    params.push(shift);
    i += 1;
  }

  const status = String(query.status || '').trim().toLowerCase();
  if (status && status !== 'all') {
    if (status === 'locked') {
      sql += ` AND locked_at IS NOT NULL AND blocked_at IS NULL`;
    } else if (status === 'resigned') {
      sql += ` AND (LOWER(COALESCE(TRIM(status), '')) = 'resigned' OR resigned_at IS NOT NULL)`;
    } else if (status === 'terminated') {
      sql += ` AND (LOWER(COALESCE(TRIM(status), '')) = 'terminated' OR terminated_at IS NOT NULL)`;
    } else if (status === 'pending') {
      sql += ` AND LOWER(COALESCE(TRIM(status), '')) NOT IN ('active', 'resigned', 'terminated')
               AND blocked_at IS NULL AND resigned_at IS NULL AND terminated_at IS NULL`;
    } else {
      sql += ` AND LOWER(COALESCE(TRIM(status), '')) = $${i}`;
      params.push(status);
      i += 1;
    }
  }

  if (q) {
    const like = `%${q}%`;
    params.push(like);
    const likeIdx = i;
    i += 1;
    let digitClause = 'FALSE';
    if (qDigits.length >= 3) {
      params.push(`%${qDigits}%`);
      digitClause = `
        regexp_replace(COALESCE(cnic_number, ''), '[^0-9]', '', 'g') LIKE $${i}
        OR regexp_replace(COALESCE(contact_number, ''), '[^0-9]', '', 'g') LIKE $${i}
      `;
      i += 1;
    }
    sql += `
      AND (
        LOWER(COALESCE(name, '')) LIKE $${likeIdx}
        OR LOWER(COALESCE(username, '')) LIKE $${likeIdx}
        OR LOWER(COALESCE(employee_id, '')) LIKE $${likeIdx}
        OR LOWER(COALESCE(email, '')) LIKE $${likeIdx}
        OR LOWER(COALESCE(department, '')) LIKE $${likeIdx}
        OR LOWER(COALESCE(designation, '')) LIKE $${likeIdx}
        OR LOWER(COALESCE(branch, '')) LIKE $${likeIdx}
        OR LOWER(COALESCE(contact_number, '')) LIKE $${likeIdx}
        OR (${digitClause})
      )
    `;
  }

  return { whereSql: sql, baseParams: params };
}

async function listEmployees(req, res) {
  try {
    await ensureBlockedColumn();
    await ensureProfileAlertColumns();
    await ensureEmploymentTypeColumn();
    await ensureStaffKindColumn();
    await ensureLowerStaffExtraColumns();
    await ensureSalaryColumn();
    await ensureCnicFormatted();
    await ensureContactFormatted();
    const scopes = await resolvePermissionScopes(req);
    const access = directoryAccess(req);
    const canSeeLower = canManageLowerStaff(req);
    const hasPortalDirectory = access.canOnsiteDirectory || access.canRemoteDirectory;

    if (!hasPortalDirectory && !canSeeLower) {
      return res.status(403).json({
        message:
          'You do not have permission to view employees. Ask the CEO to grant View employees, Remote employees, Subordinate staff, or Add employees (HR).',
      });
    }

    // Pagination only when ?page= or ?limit= is sent (new SPA).
    // Bare GET /api/admin/employees and ?legacy=1 stay a full array for older clients.
    // Search/filters: ?q=&department=&branch=&shift=&status=&sort=
    const legacy = String(req.query.legacy || '') === '1';
    const pageRaw = req.query.page;
    const limitRaw = req.query.limit;
    const wantsPage =
      pageRaw != null && String(pageRaw).trim() !== '' ||
      limitRaw != null && String(limitRaw).trim() !== '';
    const paged = !legacy && wantsPage;
    const page = Math.max(1, Number(pageRaw) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitRaw) || 25));
    const offset = (page - 1) * limit;
    const sort = String(req.query.sort || 'created_at').trim().toLowerCase();
    const orderSql =
      sort === 'name'
        ? `ORDER BY LOWER(COALESCE(name, '')) ASC NULLS LAST, id ASC`
        : sort === 'employee_id'
          ? `ORDER BY COALESCE(employee_id, '') ASC NULLS LAST, id ASC`
          : `ORDER BY created_at DESC NULLS LAST, id DESC`;

    let whereSql;
    let baseParams;
    if (!hasPortalDirectory && canSeeLower) {
      // Assigned Subordinate staff only — never return portal employees.
      whereSql = `
        WHERE is_active = true
          AND COALESCE(staff_kind, 'portal') = 'lower'
      `;
      baseParams = [];
    } else {
      const filter = employmentAccessWhere({
        canOnsite: access.canOnsiteDirectory,
        canRemote: access.canRemoteDirectory,
        onsiteScope: scopeForPermission(scopes, 'employees:view'),
        remoteScope: scopeForPermission(scopes, 'employees:remote'),
        startIndex: 1,
      });
      const nextIndex = filter.params.length + 1;
      whereSql = `
        WHERE is_active = true
        ${filter.sql}
        AND (COALESCE(staff_kind, 'portal') <> 'lower' OR $${nextIndex}::boolean)
      `;
      baseParams = [...filter.params, canSeeLower];
    }

    ({ whereSql, baseParams } = appendDirectorySearchFilters(
      whereSql,
      baseParams,
      req.query || {}
    ));

    let total = null;
    if (paged) {
      const { rows: countRows } = await pool.query(
        `SELECT COUNT(*)::int AS total FROM users ${whereSql}`,
        baseParams
      );
      total = countRows[0]?.total || 0;
    }

    const listParams = paged ? [...baseParams, limit, offset] : baseParams;
    const limitSql = paged
      ? `LIMIT $${baseParams.length + 1} OFFSET $${baseParams.length + 2}`
      : '';

    const { rows } = await pool.query(
      `
        SELECT ${LIST_COLUMNS}
        FROM users
        ${whereSql}
        ${orderSql}
        ${limitSql}
      `,
      listParams
    );

    const employees = await Promise.all(
      rows.map(async (row) => {
        let withUrls =
          isLowerStaff(row) && canSeeLower
            ? await attachReadableUrls(row)
            : await withListUrls(row);
        withUrls = withDocumentPresence(withUrls);
        // List never exposes document download URLs (presence flags only).
        withUrls = {
          ...withUrls,
          cnic_front_url: null,
          cnic_back_url: null,
          cv_url: null,
          employment_form_url: null,
          staff_extra_1_url: null,
          staff_extra_2_url: null,
        };
        const redacted = redactSalary(withUrls, isLowerStaff(row) && canSeeLower);
        return toEmployeeListDto(redacted);
      })
    );

    if (!paged) {
      return res.json(employees);
    }

    return res.json({
      items: employees,
      employees, // backward-compatible alias
      total: total || 0,
      page,
      limit,
      pagination: {
        page,
        limit,
        total: total || 0,
        totalPages: Math.max(1, Math.ceil((total || 0) / limit)),
      },
    });
  } catch (err) {
    console.error('listEmployees error:', err);
    return res.status(500).json({ message: 'Server error fetching employees.' });
  }
}

async function getEmployeeById(req, res) {
  try {
    await ensureBlockedColumn();
    await ensureProfileAlertColumns();
    await ensureEmploymentTypeColumn();
    await ensureLowerStaffExtraColumns();
    await ensureSalaryColumn();
    await ensureAttendanceTables();
    const { id } = req.params;

    const { rows } = await pool.query(
      `
        SELECT ${DETAIL_COLUMNS},
               attendance_enabled, remote_check_count, flexible_hours
        FROM users
        WHERE id = $1 AND is_active = true
        LIMIT 1
      `,
      [id]
    );

    if (!rows[0]) {
      return res.status(404).json({ message: 'Employee not found.' });
    }

    if (isLowerStaff(rows[0])) {
      if (!canManageLowerStaff(req)) {
        return res.status(404).json({ message: 'Employee not found.' });
      }
    } else {
      const scopes = await resolvePermissionScopes(req);
      const access = directoryAccess(req);
      const remote = isRemoteEmployment(rows[0].employment_type);
      if (remote && !access.canRemoteDirectory) {
        return res.status(404).json({ message: 'Employee not found.' });
      }
      if (!remote && !access.canOnsiteDirectory) {
        return res.status(404).json({ message: 'Employee not found.' });
      }
      const viewScope = remote
        ? scopeForPermission(scopes, 'employees:remote')
        : scopeForPermission(scopes, 'employees:view');
      if (!employeeMatchesScope(rows[0], viewScope)) {
        return res.status(403).json({
          message: 'This employee is outside your assigned view scope.',
        });
      }
    }

    const withDocs = withDocumentPresence(await attachReadableUrls(rows[0]));
    let employee = redactSalary(withDocs, true);
    employee.profile_picture_on_file = Boolean(withDocs.profile_picture_on_file);
    employee.cnic_front_on_file = Boolean(withDocs.cnic_front_on_file);
    employee.cnic_back_on_file = Boolean(withDocs.cnic_back_on_file);
    employee.cv_on_file = Boolean(withDocs.cv_on_file);

    // Redact CNIC/CV unless CEO or admin has documents:view
    const role = String(req.user?.role || '').toLowerCase();
    let canViewDocs = role === 'ceo' || role === 'manager';
    let perms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    if (!canViewDocs && role === 'admin') {
      if (!perms.length) {
        perms = await loadAdminPermissions(req.user.id);
      }
      canViewDocs = perms.includes('documents:view') || perms.includes('*');
    }
    if (!canViewDocs && !(isLowerStaff(rows[0]) && canManageLowerStaff(req))) {
      employee.cnic_front_url = null;
      employee.cnic_back_url = null;
      employee.cv_url = null;
      employee.employment_form_url = null;
      employee.documents_redacted = true;
    } else if (!isLowerStaff(rows[0])) {
      employee.cnic_front_url = null;
      employee.cnic_back_url = null;
    }

    // Full CNIC/address only for HR editors; banking always masked (use /api/payroll/.../banking).
    const canEditIdentity =
      role === 'ceo' ||
      role === 'manager' ||
      perms.includes('employees:edit') ||
      perms.includes('hr:add_employee') ||
      perms.includes('*') ||
      (isLowerStaff(rows[0]) && canManageLowerStaff(req));
    employee = toEmployeeDetailDto(employee, { includeIdentity: canEditIdentity });

    return res.json(employee);
  } catch (err) {
    console.error('getEmployeeById error:', err);
    return res.status(500).json({ message: 'Server error fetching employee.' });
  }
}

async function createLowerStaff(req, res, body) {
  await ensureLowerStaffExtraColumns();
  await ensureUsersBranchNotEnumLocked();
  await ensureSalaryColumn();
  if (!canManageLowerStaff(req)) {
    return res.status(403).json({
      message: 'Only admins with Subordinate staff permission can add subordinate staff.',
    });
  }

  const name = String(body.name || '').trim();
  const salary = Number(body.salary);
  const branch = String(body.branch || '').trim();
  const shift = String(body.shift || '').trim() || null;
  const designation = String(body.designation || '').trim() || null;
  if (!name) {
    return res.status(400).json({ message: 'Name is required.' });
  }
  if (!Number.isFinite(salary) || salary <= 0) {
    return res.status(400).json({ message: 'Salary is required and must be greater than 0.' });
  }
  if (!branch) {
    return res.status(400).json({ message: 'Branch is required.' });
  }

  const extra1 = extraSlotFromBody(body, 1);
  const extra2 = extraSlotFromBody(body, 2);
  const username = slugLowerStaffUsername(name);
  const email = `${username}@lowerstaff.local`;
  const hashedPassword = await bcrypt.hash(crypto.randomBytes(18).toString('hex'), 10);
  const employeeId = `LS-${Date.now().toString(36).toUpperCase()}`;

  const { rows } = await pool.query(
    `
      INSERT INTO users (
        employee_id, username, name, email, password, contact_number,
        role, status, salary, branch, shift, designation, staff_kind, employment_type,
        staff_extra_1_kind, staff_extra_1_label, staff_extra_1_text,
        staff_extra_2_kind, staff_extra_2_label, staff_extra_2_text,
        is_active, date_joined
      )
      VALUES (
        $1, $2, $3, $4, $5, '',
        'employee', 'active', $6, $7, $8, $9, 'lower', 'onsite',
        $10, $11, $12,
        $13, $14, $15,
        true, NOW()
      )
      RETURNING ${DETAIL_COLUMNS}
    `,
    [
      employeeId,
      username,
      name,
      email,
      hashedPassword,
      salary,
      branch,
      shift,
      designation,
      extra1.kind,
      extra1.label,
      extra1.kind === 'text' ? extra1.text : null,
      extra2.kind,
      extra2.label,
      extra2.kind === 'text' ? extra2.text : null,
    ]
  );

  let row = rows[0];
  const filePatch = await saveLowerStaffUploads(row, req);
  if (Object.keys(filePatch).length) {
    const { rows: updated } = await pool.query(
      `
        UPDATE users
        SET
          cnic_front_url = COALESCE($2, cnic_front_url),
          cnic_back_url = COALESCE($3, cnic_back_url),
          staff_extra_1_url = COALESCE($4, staff_extra_1_url),
          staff_extra_2_url = COALESCE($5, staff_extra_2_url),
          updated_at = NOW()
        WHERE id = $1
        RETURNING ${DETAIL_COLUMNS}
      `,
      [
        row.id,
        filePatch.cnic_front_url || null,
        filePatch.cnic_back_url || null,
        filePatch.staff_extra_1_url || null,
        filePatch.staff_extra_2_url || null,
      ]
    );
    row = updated[0];
  }

  const employee = redactSalary(await attachReadableUrls(row), true);
  try {
    await writeAuditLog({
      actorId: req.user.id,
      actorUsername: req.user.username,
      action: 'lower_staff_created',
      targetTable: 'users',
      targetId: employee.id,
      reason: `HR added subordinate staff ${employee.name}`,
    });
  } catch (auditErr) {
    console.warn('lower_staff_created audit failed:', auditErr.message || auditErr);
  }

  res.status(201).json(employee);
  queueCeoBranchManagerNotice(req, {
    action: 'Added subordinate staff',
    targetName: employee.name || employee.username,
    targetId: employee.id,
  });
  return;
}

async function updateLowerStaff(req, res) {
  try {
    await ensureStaffKindColumn();
    await ensureLowerStaffExtraColumns();
    await ensureUsersBranchNotEnumLocked();
    await ensureSalaryColumn();
    if (!canManageLowerStaff(req)) {
      return res.status(403).json({
        message: 'Only admins with Subordinate staff permission can edit subordinate staff.',
      });
    }

    const { id } = req.params;
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const salary = Number(body.salary);
    const branch = String(body.branch || '').trim();
    const shift = String(body.shift || '').trim() || null;
    const designation = String(body.designation || '').trim() || null;
    if (!name) {
      return res.status(400).json({ message: 'Name is required.' });
    }
    if (!Number.isFinite(salary) || salary <= 0) {
      return res.status(400).json({ message: 'Salary is required and must be greater than 0.' });
    }
    if (!branch) {
      return res.status(400).json({ message: 'Branch is required.' });
    }

    const extra1 = extraSlotFromBody(body, 1);
    const extra2 = extraSlotFromBody(body, 2);

    const { rows: existingRows } = await pool.query(
      `
        SELECT ${DETAIL_COLUMNS}
        FROM users
        WHERE id = $1 AND is_active = true
        LIMIT 1
      `,
      [id]
    );
    const existing = existingRows[0];
    if (!existing || !isLowerStaff(existing)) {
      return res.status(404).json({ message: 'Subordinate staff record not found.' });
    }

    const filePatch = await saveLowerStaffUploads(existing, req);
    const extra1Url =
      extra1.kind === 'file'
        ? filePatch.staff_extra_1_url || existing.staff_extra_1_url
        : null;
    const extra2Url =
      extra2.kind === 'file'
        ? filePatch.staff_extra_2_url || existing.staff_extra_2_url
        : null;

    const { rows } = await pool.query(
      `
        UPDATE users
        SET
          name = $1,
          salary = $2,
          branch = $3,
          shift = $4,
          designation = $5,
          cnic_front_url = COALESCE($6, cnic_front_url),
          cnic_back_url = COALESCE($7, cnic_back_url),
          staff_extra_1_kind = $8,
          staff_extra_1_label = $9,
          staff_extra_1_text = $10,
          staff_extra_1_url = $11,
          staff_extra_2_kind = $12,
          staff_extra_2_label = $13,
          staff_extra_2_text = $14,
          staff_extra_2_url = $15,
          updated_at = NOW()
        WHERE id = $16 AND is_active = true AND COALESCE(staff_kind, 'portal') = 'lower'
        RETURNING ${DETAIL_COLUMNS}
      `,
      [
        name,
        salary,
        branch,
        shift,
        designation,
        filePatch.cnic_front_url || null,
        filePatch.cnic_back_url || null,
        extra1.kind,
        extra1.label,
        extra1.kind === 'text' ? extra1.text : null,
        extra1Url,
        extra2.kind,
        extra2.label,
        extra2.kind === 'text' ? extra2.text : null,
        extra2Url,
        id,
      ]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'Subordinate staff record not found.' });
    }

    const employee = redactSalary(await attachReadableUrls(rows[0]), true);
    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username,
        action: 'lower_staff_updated',
        targetTable: 'users',
        targetId: employee.id,
        reason: `HR updated subordinate staff ${employee.name}`,
      });
    } catch (auditErr) {
      console.warn('lower_staff_updated audit failed:', auditErr.message || auditErr);
    }

    res.json(employee);
    queueCeoBranchManagerNotice(req, {
      action: 'Updated subordinate staff',
      targetName: employee.name || employee.username,
      targetId: employee.id,
    });
    return;
  } catch (err) {
    console.error('updateLowerStaff error:', err);
    return res.status(500).json({ message: 'Server error updating subordinate staff.' });
  }
}

async function deleteLowerStaff(req, res) {
  try {
    await ensureStaffKindColumn();
    if (!canManageLowerStaff(req)) {
      return res.status(403).json({
        message: 'Only admins with Subordinate staff permission can delete subordinate staff.',
      });
    }

    const { id } = req.params;
    if (String(id) === String(req.user.id)) {
      return res.status(400).json({ message: 'You cannot delete your own account.' });
    }

    const { rows } = await pool.query(
      `
        SELECT id, name, staff_kind
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [id]
    );
    const existing = rows[0];
    if (!existing || !isLowerStaff(existing)) {
      return res.status(404).json({ message: 'Subordinate staff record not found.' });
    }

    await pool.query(`DELETE FROM users WHERE id = $1 AND COALESCE(staff_kind, 'portal') = 'lower'`, [
      id,
    ]);

    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username,
        action: 'lower_staff_deleted',
        targetTable: 'users',
        targetId: existing.id,
        reason: `HR deleted subordinate staff ${existing.name}`,
      });
    } catch (auditErr) {
      console.warn('lower_staff_deleted audit failed:', auditErr.message || auditErr);
    }

    res.json({ message: 'Subordinate staff record deleted.' });
    queueCeoBranchManagerNotice(req, {
      action: 'Deleted subordinate staff',
      targetName: existing.name || existing.username,
      targetId: existing.id,
    });
    return;
  } catch (err) {
    console.error('deleteLowerStaff error:', err);
    return res.status(500).json({ message: 'Server error deleting subordinate staff.' });
  }
}

async function createEmployee(req, res) {
  try {
    await ensureEmploymentTypeColumn();
    await ensureAttendanceTables();
    await ensureStaffKindColumn();
    await ensureLowerStaffExtraColumns();
    await ensureUsersBranchNotEnumLocked();
    await ensureSalaryColumn();
    const body = req.body || {};

    if (String(body.staff_kind || '').trim().toLowerCase() === 'lower') {
      return createLowerStaff(req, res, body);
    }

    if (!canAddPortalEmployees(req)) {
      return res.status(403).json({
        message: 'Only HR with Add employees permission can create portal employees.',
      });
    }

    const username = String(body.username || '')
      .trim()
      .toLowerCase();
    const name = String(body.name || '').trim();
    const email = String(body.email || '')
      .trim()
      .toLowerCase();
    const password = String(body.password || '');
    const contactNumberRaw = String(body.contact_number || '').trim();
    const contactNumber = contactNumberRaw
      ? normalizeContactForStorage(contactNumberRaw)
      : null;
    const employeeId = String(body.employee_id || '').trim();
    const status = String(body.status || 'inactive')
      .trim()
      .toLowerCase();
    const department = String(body.department || '').trim();
    const designation = String(body.designation || '').trim();
    const branch = String(body.branch || '').trim();
    const shift = String(body.shift || '').trim();
    const employmentType = normalizeEmploymentType(body.employment_type) || 'onsite';

    if (!username || !name || !email || !password || !contactNumberRaw) {
      return res.status(400).json({
        message: 'Username, name, email, password, and contact number are required.',
      });
    }
    if (!contactNumber) {
      return res.status(400).json({ message: CONTACT_INVALID_MESSAGE });
    }
    if (username.length < 3 || username.length > 30 || !USERNAME_REGEX.test(username)) {
      return res.status(400).json({
        message:
          'Username must be 3–30 characters and use lowercase letters, numbers, dots, and underscores only.',
      });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }
    if (!employeeId || !department || !designation || !branch || !shift) {
      return res.status(400).json({
        message: 'Employee ID, department, designation, branch, and shift are required.',
      });
    }
    const catalogDesignation = await findDesignationName(designation);
    if (!catalogDesignation) {
      return res.status(400).json({
        message: 'Designation must be chosen from the list.',
      });
    }
    const catalogShift = (await findShiftName(shift)) || String(shift || '').trim();
    if (!['active', 'inactive'].includes(status)) {
      return res.status(400).json({ message: 'Status must be "active" or "inactive" for a new employee.' });
    }

    const lastJobStatus = body.last_job_status
      ? String(body.last_job_status).trim()
      : null;
    if (lastJobStatus && !LAST_JOB_STATUSES.has(lastJobStatus)) {
      return res.status(400).json({
        message:
          'last_job_status must be one of: still_employed, resigned, terminated, fresh_graduate, other.',
      });
    }

    const hours = normalizeWorkHours(body.work_start_hour, body.work_end_hour);
    let cnicNumber = null;
    if (body.cnic_number != null && String(body.cnic_number).trim() !== '') {
      cnicNumber = normalizeCnicForStorage(body.cnic_number);
      if (!cnicNumber) {
        return res.status(400).json({ message: CNIC_INVALID_MESSAGE });
      }
    }
    const identityConflict = await findIdentityConflict({
      username,
      email,
      contactNumber,
      cnicNumber,
      employeeId,
    });
    if (identityConflict) {
      return res.status(409).json({ message: identityConflict.message });
    }
    if (employmentType === 'remote' && !directoryAccess(req).canEditRemote) {
      return res.status(403).json({
        message: 'You need Remote employees permission to add remote staff.',
      });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const dateOfJoining =
      body.date_of_joining === undefined ||
      body.date_of_joining === null ||
      String(body.date_of_joining).trim() === ''
        ? null
        : String(body.date_of_joining).trim().slice(0, 10);

    const { rows } = await pool.query(
      `
        INSERT INTO users (
          employee_id, username, name, email, password,
          contact_number, address, cnic_number,
          role, department, designation, status, branch, shift, salary,
          education, last_job_status, employment_type,
          date_of_joining, work_start_hour, work_end_hour,
          bank_name, account_title, iban, account_number,
          emergency_contact_name, emergency_contact_number,
          reference_person,
          is_active, date_joined, staff_kind
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8,
          'employee', $9, $10, $11, $12, $13, $14,
          $15, $16, $17,
          $18, $19, $20,
          $21, $22, $23, $24,
          $25, $26,
          $27,
          true, NOW(), 'portal'
        )
        RETURNING ${DETAIL_COLUMNS}
      `,
      [
        employeeId,
        username,
        name,
        email,
        hashedPassword,
        contactNumber,
        String(body.address || '').trim() || null,
        cnicNumber,
        department,
        catalogDesignation,
        status,
        branch,
        catalogShift,
        null,
        String(body.education || '').trim() || null,
        lastJobStatus,
        employmentType,
        dateOfJoining,
        hours.start,
        hours.end,
        String(body.bank_name || '').trim() || null,
        String(body.account_title || '').trim() || null,
        String(body.iban || '').trim() || null,
        String(body.account_number || '').trim() || null,
        String(body.emergency_contact_name || '').trim() || null,
        String(body.emergency_contact_number || '').trim() || null,
        String(body.reference_person_name || body.reference_person || '').trim() || null,
      ]
    );

    const employee = redactSalary(await attachReadableUrls(rows[0]), true);
    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username,
        action: 'employee_created',
        targetTable: 'users',
        targetId: employee.id,
        reason: `HR created employee ${employee.username} (${employee.employee_id})`,
      });
    } catch (auditErr) {
      console.warn('employee_created audit failed:', auditErr.message || auditErr);
    }

    res.status(201).json(
      toEmployeeDetailDto(employee, { includeIdentity: true })
    );
    queueCeoBranchManagerNotice(req, {
      action: 'Created employee',
      targetName: employee.name || employee.username,
      targetId: employee.id,
    });
    return;
  } catch (err) {
    if (err.code === '23505') {
      const detail = String(err.detail || err.message || '').toLowerCase();
      if (detail.includes('username')) {
        return res.status(409).json({ message: 'This username is already taken.' });
      }
      if (detail.includes('email')) {
        return res.status(409).json({ message: 'An account with this email already exists.' });
      }
      if (detail.includes('cnic')) {
        return res.status(409).json({ message: 'An account with this CNIC number already exists.' });
      }
      if (detail.includes('employee_id')) {
        return res.status(409).json({
          message: 'This employee ID is already in use and cannot be reused.',
        });
      }
      return res.status(409).json({ message: 'A user with these details already exists.' });
    }
    console.error('createEmployee error:', err);
    return res.status(500).json({ message: 'Server error creating employee.' });
  }
}

async function updateEmployee(req, res) {
  try {
    await ensureAttendanceTables();
    await ensureUsersBranchNotEnumLocked();
    const { id } = req.params;
    const body = req.body || {};
    delete body.salary;
    const keys = Object.keys(body);

    if (keys.length === 0) {
      return res.status(400).json({
        message:
          'Required fields: employee_id, status, department, designation, branch, shift, date_of_joining, cnic_number, and employment_type.',
      });
    }

    const rejected = keys.filter((key) => !ALLOWED_UPDATE_FIELDS.includes(key));
    if (rejected.length > 0) {
      return res.status(400).json({
        message: `Field(s) not allowed: ${rejected.join(', ')}. Only employee_id, status, department, designation, branch, shift, date_of_joining, employment_type, working hours, and cnic_number can be updated.`,
      });
    }

    const missing = REQUIRED_ADMIN_FIELDS.filter((key) => isEmptyValue(body[key]));
    if (missing.length > 0) {
      return res.status(400).json({
        message: `All fields are required before saving. Missing: ${missing.join(', ')}.`,
        missing,
      });
    }

    const { rows: existingRows } = await pool.query(
      `SELECT ${DETAIL_COLUMNS} FROM users WHERE id = $1 AND is_active = true LIMIT 1`,
      [id]
    );

    if (!existingRows[0]) {
      return res.status(404).json({ message: 'Employee not found.' });
    }

    const before = existingRows[0];
    const access = directoryAccess(req);
    const wasRemote = isRemoteEmployment(before.employment_type);

    const scopes = await resolvePermissionScopes(req);
    const editScope = wasRemote
      ? scopeForPermission(scopes, 'employees:remote')
      : scopeForPermission(scopes, 'employees:edit');
    if (!employeeMatchesScope(before, editScope)) {
      return res.status(403).json({
        message: 'This employee is outside your assigned edit scope.',
      });
    }
    if (wasRemote && !access.canEditRemote) {
      return res.status(403).json({
        message: 'You need Remote employees permission to edit remote staff.',
      });
    }
    if (!wasRemote && !access.canEditOnsite) {
      return res.status(403).json({
        message: 'You do not have permission to edit this employee.',
      });
    }

    const next = {
      employee_id: String(body.employee_id).trim(),
      status: String(body.status).trim().toLowerCase(),
      department: String(body.department).trim(),
      designation: String(body.designation).trim(),
      branch: String(body.branch).trim(),
      shift: String(body.shift).trim(),
      salary: before.salary,
      date_of_joining:
        body.date_of_joining === undefined
          ? before.date_of_joining
          : body.date_of_joining === null || String(body.date_of_joining).trim() === ''
            ? null
            : String(body.date_of_joining).trim().slice(0, 10),
      employment_type:
        body.employment_type === undefined || String(body.employment_type).trim() === ''
          ? before.employment_type || 'onsite'
          : normalizeEmploymentType(body.employment_type),
      cnic_number:
        body.cnic_number === undefined
          ? before.cnic_number
          : body.cnic_number === null || String(body.cnic_number).trim() === ''
            ? null
            : normalizeCnicForStorage(body.cnic_number),
    };
    const hours = normalizeWorkHours(
      body.work_start_hour ?? before.work_start_hour,
      body.work_end_hour ?? before.work_end_hour
    );
    next.work_start_hour = hours.start;
    next.work_end_hour = hours.end;

    if (!['active', 'inactive', 'resigned', 'terminated'].includes(next.status)) {
      return res.status(400).json({
        message: 'Status must be "active", "inactive", "resigned", or "terminated".',
      });
    }
    if (isClosedAccount(before) && next.status !== String(before.status || '').trim().toLowerCase()) {
      return res.status(400).json({
        message: isTerminatedAccount(before)
          ? 'This employee was terminated. Status cannot be changed, and they cannot sign in.'
          : 'This employee resigned. Status cannot be changed, and they cannot sign in.',
      });
    }
    if (next.status === 'resigned' && !isResignedAccount(before)) {
      return res.status(400).json({
        message: 'To set status to resigned, use Resign and enter the last day in office.',
      });
    }
    if (next.status === 'terminated' && !isTerminatedAccount(before)) {
      return res.status(400).json({
        message: 'To set status to terminated, use Terminate and enter the last day in office.',
      });
    }

    const catalogDesignation = await findDesignationName(next.designation, {
      current: before.designation,
    });
    if (!catalogDesignation) {
      return res.status(400).json({
        message: 'Designation must be chosen from the list.',
      });
    }
    next.designation = catalogDesignation;

    if (!next.employee_id) {
      return res.status(400).json({ message: 'Employee ID is required.' });
    }
    const normalizedCnic = normalizeCnicForStorage(next.cnic_number);
    if (!normalizedCnic) {
      return res.status(400).json({ message: CNIC_INVALID_MESSAGE });
    }
    next.cnic_number = normalizedCnic;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(next.date_of_joining || ''))) {
      return res.status(400).json({
        message: 'Date of joining is required.',
      });
    }

    const beforeCnicDigits = String(before.cnic_number || '').replace(/\D/g, '');
    const nextCnicDigits = String(next.cnic_number || '').replace(/\D/g, '');
    const identityConflict = await findIdentityConflict({
      employeeId: next.employee_id,
      cnicNumber: nextCnicDigits && nextCnicDigits !== beforeCnicDigits ? next.cnic_number : undefined,
      excludeUserId: id,
    });
    if (identityConflict) {
      return res.status(409).json({ message: identityConflict.message });
    }

    if (!next.employment_type) {
      return res.status(400).json({ message: 'employment_type must be "onsite" or "remote".' });
    }
    if (isRemoteEmployment(next.employment_type) && !access.canEditRemote) {
      return res.status(403).json({
        message: 'You need Remote employees permission to set work location to remote.',
      });
    }
    if (!isRemoteEmployment(next.employment_type) && wasRemote && !access.canEditOnsite) {
      return res.status(403).json({
        message: 'You do not have permission to change this person to onsite.',
      });
    }

    next.shift = (await findShiftName(next.shift)) || String(next.shift || '').trim();

    const { rows } = await pool.query(
      `
        UPDATE users
        SET
          employee_id = $1,
          status = $2,
          department = $3,
          designation = $4,
          branch = $5,
          shift = $6,
          salary = $7,
          date_of_joining = $8,
          employment_type = $9,
          work_start_hour = $10,
          work_end_hour = $11,
          cnic_number = $12,
          updated_at = NOW()
        WHERE id = $13 AND is_active = true
        RETURNING ${DETAIL_COLUMNS}
      `,
      [
        next.employee_id,
        next.status,
        next.department,
        next.designation,
        next.branch,
        next.shift,
        next.salary,
        next.date_of_joining,
        next.employment_type,
        next.work_start_hour,
        next.work_end_hour,
        next.cnic_number,
        id,
      ]
    );

    const employee = await attachReadableUrls(rows[0]);
    const changed = summarizeChanges(before, employee, ALLOWED_UPDATE_FIELDS);

    const beforeStatus = String(before.status || '')
      .trim()
      .toLowerCase();
    const afterStatus = String(employee.status || '')
      .trim()
      .toLowerCase();
    const becameActive = beforeStatus !== 'active' && afterStatus === 'active';
    if (becameActive) {
      try {
        await writeAuditLog({
          actorId: req.user.id,
          actorUsername: req.user.username,
          action: 'account_approved',
          targetTable: 'users',
          targetId: employee.id,
          reason: `Status changed from ${beforeStatus || 'unset'} to active`,
        });
      } catch (auditErr) {
        console.warn('[account_approved] audit failed:', auditErr.message || auditErr);
      }
    }

    res.json(
      toEmployeeDetailDto(redactSalary(employee, true), { includeIdentity: true })
    );
    invalidateAccountStatus(employee.id);
    if (changed.length) {
      await notifyAfterResponse('employee-admin-updated', employee.id, () =>
        notifyEmployeeAdminUpdated(employee, changed)
      );
    }
    if (becameActive) {
      await notifyAfterResponse('account-approved', employee.id, () =>
        notifyAccountApproved(employee)
      );
    }
    queueCeoBranchManagerNotice(req, {
      action: becameActive ? 'Approved employee' : 'Edited employee profile',
      targetName: employee.name || employee.username,
      targetId: employee.id,
      details: changed,
    });
    return;
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({
        message: 'This employee ID is already in use and cannot be reused.',
      });
    }
    if (err.code === '23514') {
      const constraint = String(err.constraint || err.message || '');
      console.error('updateEmployee check constraint:', constraint, err.detail || err.message);
      if (/branch/i.test(constraint)) {
        return res.status(400).json({
          message:
            'This office cannot be saved yet. Save again — newer branches are now allowed.',
        });
      }
      return res.status(400).json({
        message:
          'This save is not allowed. Check office, shift, and work location, then try again.',
      });
    }
    console.error('updateEmployee error:', err);
    return res.status(500).json({ message: 'Server error updating employee.' });
  }
}

/**
 * DELETE /api/admin/employees/:id
 * Soft-delete: set is_active = false (admin + CEO).
 */
async function deactivateEmployee(req, res) {
  try {
    const { id } = req.params;

    if (String(id) === String(req.user.id)) {
      return res.status(400).json({ message: 'You cannot deactivate your own account.' });
    }

    const { rows: existingRows } = await pool.query(
      `
        SELECT id, branch, department, is_active, employment_type, role
        FROM users
        WHERE id = $1 AND is_active = true
        LIMIT 1
      `,
      [id]
    );
    if (!existingRows[0]) {
      return res.status(404).json({ message: 'Employee not found or already deactivated.' });
    }
    if (normalizeRoleName(existingRows[0].role) === 'ceo') {
      return res.status(403).json({ message: 'CEO accounts cannot be deactivated.' });
    }

    const scopes = await resolvePermissionScopes(req);
    const access = directoryAccess(req);
    const remote = isRemoteEmployment(existingRows[0].employment_type);
    if (remote && !access.canRemoteDirectory) {
      return res.status(404).json({ message: 'Employee not found or already deactivated.' });
    }
    const editScope = remote
      ? scopeForPermission(scopes, 'employees:remote')
      : scopes['employees:edit']
        ? scopeForPermission(scopes, 'employees:edit')
        : scopeForPermission(scopes, 'employees:view');
    if (!employeeMatchesScope(existingRows[0], editScope)) {
      return res.status(403).json({
        message: 'This employee is outside your assigned scope.',
      });
    }

    const { rows } = await pool.query(
      `
        UPDATE users
        SET is_active = false, updated_at = NOW()
        WHERE id = $1 AND is_active = true
          AND LOWER(TRIM(COALESCE(role, ''))) <> 'ceo'
        RETURNING id, employee_id, username, name, email, role, is_active
      `,
      [id]
    );

    if (!rows[0]) {
      return res.status(404).json({ message: 'Employee not found or already deactivated.' });
    }

    invalidateAccountStatus(rows[0].id);
    try {
      const { revokeAllUserSessions } = require('../utils/authSessions');
      await revokeAllUserSessions(rows[0].id);
    } catch (revErr) {
      console.warn('deactivate session revoke failed:', revErr.message || revErr);
    }
    res.json({
      message: 'Employee deactivated.',
      user: rows[0],
    });
    queueCeoBranchManagerNotice(req, {
      action: 'Deactivated employee',
      targetName: rows[0].name || rows[0].username,
      targetId: rows[0].id,
    });
    return;
  } catch (err) {
    console.error('deactivateEmployee error:', err);
    return res.status(500).json({ message: 'Server error deactivating employee.' });
  }
}

/**
 * PUT /api/admin/employees/:id/restore
 * Soft-restore: set is_active = true (admin + CEO with employees:deactivate).
 */
async function restoreEmployee(req, res) {
  try {
    const { id } = req.params;

    const { rows: existingRows } = await pool.query(
      `
        SELECT id, branch, department, is_active
        FROM users
        WHERE id = $1 AND is_active = false
        LIMIT 1
      `,
      [id]
    );
    if (!existingRows[0]) {
      return res.status(404).json({ message: 'Deactivated employee not found.' });
    }

    const scopes = await resolvePermissionScopes(req);
    const editScope = scopes['employees:edit']
      ? scopeForPermission(scopes, 'employees:edit')
      : scopeForPermission(scopes, 'employees:view');
    if (!employeeMatchesScope(existingRows[0], editScope)) {
      return res.status(403).json({
        message: 'This employee is outside your assigned scope.',
      });
    }

    const { rows } = await pool.query(
      `
        UPDATE users
        SET is_active = true, updated_at = NOW()
        WHERE id = $1 AND is_active = false
        RETURNING id, employee_id, username, name, email, role, is_active
      `,
      [id]
    );

    if (!rows[0]) {
      return res.status(404).json({ message: 'Deactivated employee not found.' });
    }

    invalidateAccountStatus(rows[0].id);
    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username || null,
        action: 'restore',
        targetTable: 'users',
        targetId: id,
        reason: `Restored ${rows[0].username || rows[0].name || id}`,
      });
    } catch (auditErr) {
      console.warn('restore audit failed:', auditErr.message || auditErr);
    }

    res.json({
      message: 'Employee restored.',
      user: rows[0],
    });
    queueCeoBranchManagerNotice(req, {
      action: 'Restored employee',
      targetName: rows[0].name || rows[0].username,
      targetId: rows[0].id,
    });
    return;
  } catch (err) {
    console.error('restoreEmployee error:', err);
    return res.status(500).json({ message: 'Server error restoring employee.' });
  }
}

/**
 * DELETE /api/admin/employees/:id/purge
 * Hard-delete: permanent removal (CEO or manager). Body: { reason }
 */
async function purgeEmployee(req, res) {
  try {
    const { id } = req.params;
    const reason =
      String(req.body?.reason || '').trim() || 'Permanent delete from deactivated list';

    if (String(id) === String(req.user.id)) {
      return res.status(400).json({ message: 'You cannot purge your own account.' });
    }

    const { rows } = await pool.query(
      `
        SELECT id, role, username, name, cnic_front_url, cnic_back_url, cv_url, employment_form_url, profile_picture_url
        FROM users WHERE id = $1 LIMIT 1
      `,
      [id]
    );

    const employee = rows[0];
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found.' });
    }
    if (normalizeRoleName(employee.role) === 'ceo') {
      return res.status(403).json({ message: 'CEO accounts cannot be permanently deleted.' });
    }

    await writeAuditLog({
      actorId: req.user.id,
      actorUsername: req.user.username || null,
      action: 'purge',
      targetTable: 'users',
      targetId: id,
      reason,
    });

    await Promise.all([
      deleteRelativeFile(storagePathFromUrl(employee.cnic_front_url)),
      deleteRelativeFile(storagePathFromUrl(employee.cnic_back_url)),
      deleteRelativeFile(storagePathFromUrl(employee.cv_url)),
      deleteRelativeFile(storagePathFromUrl(employee.employment_form_url)),
      deleteRelativeFile(storagePathFromUrl(employee.profile_picture_url)),
    ]);

    await pool.query(`DELETE FROM users WHERE id = $1`, [id]);
    invalidateRequestUser(id);

    res.json({ message: 'Employee permanently purged.' });
    queueCeoBranchManagerNotice(req, {
      action: 'Permanently deleted employee',
      targetName: employee.name || employee.username,
      targetId: employee.id,
    });
    return;
  } catch (err) {
    console.error('purgeEmployee error:', err);
    return res.status(500).json({ message: 'Server error purging employee.' });
  }
}

/**
 * GET /api/admin/deactivated
 * Soft-deleted users for admin review.
 */
async function listDeactivated(req, res) {
  try {
    const { rows } = await pool.query(
      `
        SELECT ${LIST_COLUMNS}
        FROM users
        WHERE is_active = false
        ORDER BY updated_at DESC NULLS LAST, id DESC
      `
    );

    const employees = await Promise.all(
      rows.map(async (row) =>
        toEmployeeListDto(
          redactSalary(await withListUrls(row), isLowerStaff(row) && canManageLowerStaff(req))
        )
      )
    );
    return res.json({
      users: employees,
      // Reserved for future soft-deletable resources (documents, tasks, etc.)
      documents: [],
      tasks: [],
      team_assignments: [],
    });
  } catch (err) {
    console.error('listDeactivated error:', err);
    return res.status(500).json({ message: 'Server error fetching deactivated records.' });
  }
}

/**
 * GET /api/admin/locked-accounts
 * Failed-login lockouts and admin-blocked accounts.
 */
async function listLockedAccounts(req, res) {
  try {
    await ensureBlockedColumn();
    const { rows } = await pool.query(
      `
        SELECT
          id, employee_id, username, name, email, role, status, department, branch,
          failed_login_attempts, locked_at, blocked_at, blocked_reason,
          last_day_in_office, resigned_at, terminated_at, exit_remarks,
          is_active, created_at
        FROM users
        WHERE locked_at IS NOT NULL OR blocked_at IS NOT NULL
        ORDER BY
          COALESCE(blocked_at, locked_at) DESC NULLS LAST,
          id DESC
      `
    );
    return res.json(rows);
  } catch (err) {
    console.error('listLockedAccounts error:', err);
    return res.status(500).json({ message: 'Server error fetching locked accounts.' });
  }
}

/**
 * PUT /api/admin/accounts/:userId/unlock
 * Clears lockout counters (requires accounts:unlock).
 */
async function unlockAccount(req, res) {
  try {
    const { userId } = req.params;
    const { rows } = await pool.query(
      `
        UPDATE users
        SET failed_login_attempts = 0, locked_at = NULL, updated_at = NOW()
        WHERE id = $1
        RETURNING id, employee_id, username, name, email, role, status,
                  failed_login_attempts, locked_at, blocked_at, is_active
      `,
      [userId]
    );

    if (!rows[0]) {
      return res.status(404).json({ message: 'User not found.' });
    }

    invalidateAccountStatus(rows[0].id);
    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username || null,
        action: 'account_unlocked',
        targetTable: 'users',
        targetId: rows[0].id,
        reason: `Unlocked account ${rows[0].username}`,
      });
    } catch (auditErr) {
      console.warn('account_unlocked audit failed:', auditErr.message || auditErr);
    }

    res.json({
      message: 'Account unlocked.',
      user: rows[0],
    });
    queueCeoBranchManagerNotice(req, {
      action: 'Unlocked account',
      targetName: rows[0].name || rows[0].username,
      targetId: rows[0].id,
    });
    return;
  } catch (err) {
    console.error('unlockAccount error:', err);
    return res.status(500).json({ message: 'Server error unlocking account.' });
  }
}

function normalizeRoleName(role) {
  return String(role || '')
    .trim()
    .toLowerCase();
}

/**
 * PUT /api/admin/accounts/:userId/block
 * Immediately ends the user's session; they cannot sign in again until unblocked.
 */
async function blockAccount(req, res) {
  try {
    await ensureBlockedColumn();
    const { userId } = req.params;
    const reason = String(req.body?.reason || '').trim() || null;

    if (String(userId) === String(req.user.id)) {
      return res.status(400).json({ message: 'You cannot block your own account.' });
    }

    const { rows: existingRows } = await pool.query(
      `
        SELECT id, username, name, role, branch, department, is_active, blocked_at
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [userId]
    );
    const target = existingRows[0];
    if (!target || target.is_active === false) {
      return res.status(404).json({ message: 'Employee not found.' });
    }
    if (normalizeRoleName(target.role) === 'ceo') {
      return res.status(403).json({ message: 'CEO accounts cannot be blocked.' });
    }

    const scopes = await resolvePermissionScopes(req);
    const editScope = scopes['employees:edit']
      ? scopeForPermission(scopes, 'employees:edit')
      : scopeForPermission(scopes, 'employees:view');
    if (!employeeMatchesScope(target, editScope)) {
      return res.status(403).json({
        message: 'This employee is outside your assigned scope.',
      });
    }

    if (target.blocked_at) {
      return res.json({
        message: 'Account is already blocked.',
        user: target,
      });
    }

    const { rows } = await pool.query(
      `
        UPDATE users
        SET blocked_at = NOW(), blocked_reason = $2, updated_at = NOW()
        WHERE id = $1
          AND LOWER(TRIM(COALESCE(role, ''))) <> 'ceo'
        RETURNING id, employee_id, username, name, email, role, status,
                  failed_login_attempts, locked_at, blocked_at, blocked_reason, is_active
      `,
      [userId, reason]
    );

    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username || null,
        action: 'account_blocked',
        targetTable: 'users',
        targetId: rows[0].id,
        reason: reason || `Blocked account ${rows[0].username}`,
      });
    } catch (auditErr) {
      console.warn('account_blocked audit failed:', auditErr.message || auditErr);
    }

    invalidateAccountStatus(rows[0].id);
    try {
      const { revokeAllUserSessions } = require('../utils/authSessions');
      await revokeAllUserSessions(rows[0].id);
    } catch (revErr) {
      console.warn('block session revoke failed:', revErr.message || revErr);
    }
    res.json({
      message: 'Account blocked. They are signed out and cannot sign in.',
      user: rows[0],
    });
    queueCeoBranchManagerNotice(req, {
      action: 'Blocked account',
      targetName: rows[0].name || rows[0].username,
      targetId: rows[0].id,
    });
    return;
  } catch (err) {
    console.error('blockAccount error:', err);
    return res.status(500).json({ message: 'Server error blocking account.' });
  }
}

/**
 * PUT /api/admin/accounts/:userId/unblock
 * Clears an admin block (does not clear failed-login lockout).
 */
async function unblockAccount(req, res) {
  try {
    await ensureBlockedColumn();
    const { userId } = req.params;

    const { rows: existingRows } = await pool.query(
      `
        SELECT id, username, role, branch, department, is_active, blocked_at, blocked_reason,
               resigned_at, terminated_at, status
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [userId]
    );
    const target = existingRows[0];
    if (!target || target.is_active === false) {
      return res.status(404).json({ message: 'Employee not found.' });
    }

    if (isClosedAccount(target)) {
      return res.status(400).json({
        message: isTerminatedAccount(target)
          ? 'This employee was terminated. The account stays blocked and cannot be unblocked.'
          : 'This employee resigned. The account stays blocked and cannot be unblocked.',
      });
    }

    const scopes = await resolvePermissionScopes(req);
    const editScope = scopes['employees:edit']
      ? scopeForPermission(scopes, 'employees:edit')
      : scopeForPermission(scopes, 'employees:view');
    if (!employeeMatchesScope(target, editScope)) {
      return res.status(403).json({
        message: 'This employee is outside your assigned scope.',
      });
    }

    const { rows } = await pool.query(
      `
        UPDATE users
        SET blocked_at = NULL, blocked_reason = NULL, updated_at = NOW()
        WHERE id = $1
        RETURNING id, employee_id, username, name, email, role, status,
                  failed_login_attempts, locked_at, blocked_at, blocked_reason, is_active
      `,
      [userId]
    );

    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username || null,
        action: 'account_unblocked',
        targetTable: 'users',
        targetId: rows[0].id,
        reason: `Unblocked account ${rows[0].username}`,
      });
    } catch (auditErr) {
      console.warn('account_unblocked audit failed:', auditErr.message || auditErr);
    }

    invalidateAccountStatus(rows[0].id);
    res.json({
      message: 'Account unblocked. They can sign in again.',
      user: rows[0],
    });
    queueCeoBranchManagerNotice(req, {
      action: 'Unblocked account',
      targetName: rows[0].name || rows[0].username,
      targetId: rows[0].id,
    });
    return;
  } catch (err) {
    console.error('unblockAccount error:', err);
    return res.status(500).json({ message: 'Server error unblocking account.' });
  }
}

function parseLastDayInOffice(value) {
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
  return raw;
}

function parseExitRemarks(value) {
  const remarks = String(value ?? '').trim();
  if (!remarks) return { remarks: null };
  if (remarks.length > 500) {
    return { error: 'Remarks must be 500 characters or fewer.' };
  }
  return { remarks };
}

/**
 * PUT /api/admin/employees/:id/resign | /terminate
 * Records last day in office (and optional remarks), then blocks the ID.
 */
async function markEmployeeExit(req, res, kind) {
  const isTerminate = kind === 'terminated';
  const reason = isTerminate ? TERMINATED_REASON : RESIGNED_REASON;
  const label = isTerminate ? 'terminated' : 'resigned';
  try {
    await ensureBlockedColumn();
    const { id } = req.params;
    const lastDay = parseLastDayInOffice(req.body?.last_day_in_office);
    const remarksResult = parseExitRemarks(req.body?.remarks ?? req.body?.exit_remarks);

    if (!lastDay) {
      return res.status(400).json({ message: 'Last day in office is required (YYYY-MM-DD).' });
    }
    if (remarksResult.error) {
      return res.status(400).json({ message: remarksResult.error });
    }

    if (String(id) === String(req.user.id)) {
      return res.status(400).json({
        message: `You cannot mark your own account as ${label}.`,
      });
    }

    const { rows: existingRows } = await pool.query(
      `
        SELECT id, username, name, role, branch, department, is_active, staff_kind,
               blocked_at, blocked_reason, resigned_at, terminated_at, last_day_in_office, status
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [id]
    );
    const target = existingRows[0];
    if (!target || target.is_active === false) {
      return res.status(404).json({ message: 'Employee not found.' });
    }
    if (normalizeRoleName(target.role) === 'ceo') {
      return res.status(403).json({ message: `CEO accounts cannot be marked ${label}.` });
    }
    if (isClosedAccount(target)) {
      return res.status(400).json({
        message: isTerminatedAccount(target)
          ? 'This employee has already been terminated.'
          : 'This employee has already resigned.',
      });
    }

    if (isLowerStaff(target)) {
      if (!canManageLowerStaff(req)) {
        return res.status(403).json({
          message: 'Only admins with Subordinate staff permission can resign or terminate subordinate staff.',
        });
      }
    } else {
      const scopes = await resolvePermissionScopes(req);
      const editScope = scopes['employees:edit']
        ? scopeForPermission(scopes, 'employees:edit')
        : scopeForPermission(scopes, 'employees:view');
      if (!employeeMatchesScope(target, editScope)) {
        return res.status(403).json({
          message: 'This employee is outside your assigned scope.',
        });
      }
    }

    const { rows } = await pool.query(
      `
        UPDATE users
        SET last_day_in_office = $2::date,
            resigned_at = CASE WHEN $4 = 'resigned' THEN NOW() ELSE resigned_at END,
            terminated_at = CASE WHEN $4 = 'terminated' THEN NOW() ELSE terminated_at END,
            exit_remarks = $5,
            blocked_at = NOW(),
            blocked_reason = $3,
            status = $4,
            updated_at = NOW()
        WHERE id = $1
          AND LOWER(TRIM(COALESCE(role, ''))) <> 'ceo'
        RETURNING id, employee_id, username, name, email, role, status,
                  failed_login_attempts, locked_at, blocked_at, blocked_reason,
                  last_day_in_office, resigned_at, terminated_at, exit_remarks, is_active
      `,
      [id, lastDay, reason, reason, remarksResult.remarks]
    );
    if (!rows[0]) {
      return res.status(409).json({ message: `Could not mark this employee ${label}.` });
    }

    invalidateAccountStatus(rows[0].id);
    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username || null,
        action: isTerminate ? 'employee_terminated' : 'employee_resigned',
        targetTable: 'users',
        targetId: rows[0].id,
        reason: `${isTerminate ? 'Terminated' : 'Resigned'} ${rows[0].username}; last day in office ${lastDay}`,
      });
    } catch (auditErr) {
      console.warn(`${isTerminate ? 'employee_terminated' : 'employee_resigned'} audit failed:`, auditErr.message || auditErr);
    }

    res.json({
      message: isTerminate
        ? 'Employee marked terminated. The ID is blocked and cannot sign in.'
        : 'Employee marked resigned. The ID is blocked and cannot sign in.',
      user: rows[0],
    });
    queueCeoBranchManagerNotice(req, {
      action: isTerminate ? 'Marked employee terminated' : 'Marked employee resigned',
      targetName: rows[0].name || rows[0].username,
      targetId: rows[0].id,
    });
    return;
  } catch (err) {
    console.error(`markEmployee${isTerminate ? 'Terminated' : 'Resigned'} error:`, err);
    return res.status(500).json({
      message: `Server error marking employee ${label}.`,
    });
  }
}

async function markEmployeeResigned(req, res) {
  return markEmployeeExit(req, res, 'resigned');
}

async function markEmployeeTerminated(req, res) {
  return markEmployeeExit(req, res, 'terminated');
}

/**
 * PUT /api/admin/employees/:id/restore-exit
 * Clears resigned/terminated exit state so the profile works as a normal active account again.
 */
async function restoreClosedEmployee(req, res) {
  try {
    await ensureBlockedColumn();
    const { id } = req.params;

    const { rows: existingRows } = await pool.query(
      `
        SELECT id, username, name, role, branch, department, is_active, staff_kind,
               blocked_at, blocked_reason, resigned_at, terminated_at, last_day_in_office,
               exit_remarks, status
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [id]
    );
    const target = existingRows[0];
    if (!target || target.is_active === false) {
      return res.status(404).json({ message: 'Employee not found.' });
    }
    if (!isClosedAccount(target)) {
      return res.status(400).json({
        message: 'This employee is not resigned or terminated.',
      });
    }

    if (isLowerStaff(target)) {
      if (!canManageLowerStaff(req)) {
        return res.status(403).json({
          message: 'Only admins with Subordinate staff permission can restore subordinate staff.',
        });
      }
    } else {
      const scopes = await resolvePermissionScopes(req);
      const editScope = scopes['employees:edit']
        ? scopeForPermission(scopes, 'employees:edit')
        : scopeForPermission(scopes, 'employees:view');
      if (!employeeMatchesScope(target, editScope)) {
        return res.status(403).json({
          message: 'This employee is outside your assigned scope.',
        });
      }
    }

    const wasTerminated = isTerminatedAccount(target);
    const { rows } = await pool.query(
      `
        UPDATE users
        SET status = 'active',
            resigned_at = NULL,
            terminated_at = NULL,
            last_day_in_office = NULL,
            exit_remarks = NULL,
            blocked_at = NULL,
            blocked_reason = NULL,
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, employee_id, username, name, email, role, status,
                  failed_login_attempts, locked_at, blocked_at, blocked_reason,
                  last_day_in_office, resigned_at, terminated_at, exit_remarks, is_active
      `,
      [id]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'Employee not found.' });
    }

    invalidateAccountStatus(rows[0].id);
    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username || null,
        action: 'employee_exit_restored',
        targetTable: 'users',
        targetId: rows[0].id,
        reason: `Restored ${wasTerminated ? 'terminated' : 'resigned'} account ${rows[0].username || rows[0].name || id}`,
      });
    } catch (auditErr) {
      console.warn('employee_exit_restored audit failed:', auditErr.message || auditErr);
    }

    res.json({
      message: 'Employee restored. The profile is active again and they can sign in.',
      user: rows[0],
    });
    queueCeoBranchManagerNotice(req, {
      action: wasTerminated
        ? 'Restored terminated employee'
        : 'Restored resigned employee',
      targetName: rows[0].name || rows[0].username,
      targetId: rows[0].id,
    });
    return;
  } catch (err) {
    console.error('restoreClosedEmployee error:', err);
    return res.status(500).json({ message: 'Server error restoring employee.' });
  }
}

async function loadMessageSender(req) {
  const { rows: senderRows } = await pool.query(
    `
      SELECT id, name, username, role
      FROM users
      WHERE id = $1
      LIMIT 1
    `,
    [req.user.id]
  );
  return (
    senderRows[0] || {
      id: req.user.id,
      name: req.user.name,
      username: req.user.username,
      role: req.user.role,
    }
  );
}

function profileAlertSkipReason(target) {
  if (isLowerStaff(target)) return 'lower';
  if (String(target.status || '').toLowerCase() !== 'active') return 'pending';
  const missing = missingEmployeePortalFields(withDocumentPresence(target));
  if (!missing.length) return 'complete';
  if (!isProfileLockExempt(target) && profileAlertCount(target) >= PROFILE_ALERT_MAX) return 'locked';
  const cooldown = profileAlertCooldown(target);
  if (cooldown.active) return 'cooldown';
  return null;
}

async function dispatchProfileAlert(req, target, sender) {
  const missing = missingEmployeePortalFields(withDocumentPresence(target));
  const labels = missing.map((f) => f.label);
  const fieldList = formatFieldList(missing);
  const currentCount = profileAlertCount(target);
  const nextCount = currentCount + 1;
  const lockNow = nextCount >= PROFILE_ALERT_MAX && !isProfileLockExempt(target);
  const firstName = String(target.name || target.username || 'there').split(' ')[0];
  const subject = 'Please complete your portal profile';
  const messageBody =
    `Hi ${firstName},\n\n` +
    'Please complete the following fields in your portal profile. ' +
    'These are fields you fill yourself (not assigned by admin):\n\n' +
    labels.map((l) => `• ${l}`).join('\n') +
    (lockNow
      ? `\n\nThis was reminder ${PROFILE_ALERT_MAX} of ${PROFILE_ALERT_MAX}. Until these employee fields are complete, you will only see the missing items — not the dashboard.\n\n`
      : '\n\nOpen My Account → Profile and save the missing details.\n\n') +
    '— Textured Lab Portal';

  const result = await deliverOneMessage({
    sender,
    recipient: target,
    subject,
    messageBody,
    deliveryMethod: 'both',
    isAlert: true,
    emailIfPushUndelivered: true,
    pushPayload: {
      title: lockNow ? 'Complete your profile to continue' : 'Complete your portal profile',
      body: lockNow
        ? 'Your portal is limited to missing employee fields until you finish them.'
        : `Please fill: ${labels.slice(0, 4).join(', ')}${labels.length > 4 ? '…' : ''}`,
      url: '/account',
      tag: 'profile-alert',
      urgency: 'high',
      pushOpts: { requireEnabled: false, urgency: 'high' },
    },
  });

  const sentAt = new Date();
  await pool.query(
    `
      UPDATE users
      SET profile_alert_at = NOW(),
          profile_alert_sent_at = NOW(),
          profile_alert_fields = $2,
          profile_alert_count = $3,
          profile_incomplete_locked_at = CASE WHEN $4 THEN NOW() ELSE profile_incomplete_locked_at END,
          updated_at = NOW()
      WHERE id = $1
    `,
    [target.id, JSON.stringify(labels), nextCount, lockNow]
  );
  invalidateRequestUser(target.id);

  try {
    await writeAuditLog({
      actorId: req.user.id,
      actorUsername: req.user.username || null,
      action: 'profile_alert_sent',
      targetTable: 'users',
      targetId: target.id,
      reason: `Asked ${target.username || target.name} to complete: ${fieldList} (${nextCount}/${PROFILE_ALERT_MAX})`,
    });
  } catch (auditErr) {
    console.warn('profile_alert_sent audit failed:', auditErr.message || auditErr);
  }

  const viaPush = Number(result?.pushSent) > 0;
  const viaEmail = Boolean(result?.emailSent);
  const channel = viaPush
    ? 'They got a phone notification.'
    : viaEmail
      ? 'They do not have the app, so the alert was emailed.'
      : 'They will see a banner in the portal. Email could not be sent.';
  const nextHint = lockNow
    ? 'Their portal is now limited to incomplete employee fields until they finish.'
    : `This was reminder ${nextCount} of ${PROFILE_ALERT_MAX}. Next alert is available after 24 hours.`;

  return {
    id: target.id,
    message: `Alert sent (${nextCount} of ${PROFILE_ALERT_MAX}). ${channel} ${nextHint}`,
    missingFields: labels,
    emailSent: viaEmail,
    pushSent: viaPush,
    emailError: result?.emailError || null,
    profileAlertSentAt: sentAt.toISOString(),
    profileAlertCount: nextCount,
    profileIncompleteLocked: lockNow,
    profileIncompleteLockedAt: lockNow ? sentAt.toISOString() : target.profile_incomplete_locked_at || null,
  };
}

function employeeInAlertScope(target, scopes, access) {
  const remote = isRemoteEmployment(target.employment_type);
  if (remote && !access.canRemoteDirectory) return false;
  if (!remote && !access.canOnsiteDirectory) return false;
  const viewScope = remote
    ? scopeForPermission(scopes, 'employees:remote')
    : scopeForPermission(scopes, 'employees:view');
  return employeeMatchesScope(target, viewScope);
}

/**
 * POST /api/admin/employees/:id/profile-alert
 * Notify the employee to complete portal fields they fill themselves.
 */
async function sendProfileAlert(req, res) {
  try {
    await ensureProfileAlertColumns();
    await ensureEmploymentTypeColumn();
    const { id } = req.params;

    const { rows: existingRows } = await pool.query(
      `
        SELECT ${DETAIL_COLUMNS}
        FROM users
        WHERE id = $1 AND is_active = true
        LIMIT 1
      `,
      [id]
    );
    const target = existingRows[0];
    if (!target) {
      return res.status(404).json({ message: 'Employee not found.' });
    }

    const scopes = await resolvePermissionScopes(req);
    const access = directoryAccess(req);
    if (!employeeInAlertScope(target, scopes, access)) {
      return res.status(403).json({ message: 'This employee is outside your assigned scope.' });
    }

    const skip = profileAlertSkipReason(target);
    if (skip === 'pending') {
      return res.status(400).json({
        message: 'Approve this account before sending a profile alert. Pending people cannot sign in yet.',
      });
    }
    if (skip === 'complete') {
      return res.status(400).json({
        message: 'This employee has already filled their portal fields.',
      });
    }
    if (skip === 'locked') {
      return res.status(400).json({
        message:
          `This employee already had ${PROFILE_ALERT_MAX} profile alerts. Their portal is limited to incomplete employee fields until they finish.`,
        code: 'PROFILE_ALERT_LIMIT',
        profileAlertCount: profileAlertCount(target),
      });
    }
    if (skip === 'cooldown') {
      const cooldown = profileAlertCooldown(target);
      return res.status(429).json({
        message: `Alert already sent. You can send another after ${cooldown.remainingLabel}.`,
        retryAfterMs: cooldown.remainingMs,
        retryAt: cooldown.retryAt,
        code: 'PROFILE_ALERT_COOLDOWN',
      });
    }

    const sender = await loadMessageSender(req);
    const payload = await dispatchProfileAlert(req, target, sender);
    res.json(payload);
    queueCeoBranchManagerNotice(req, {
      action: 'Sent profile alert',
      targetName: target.name || target.username,
      targetId: target.id,
    });
    return;
  } catch (err) {
    console.error('sendProfileAlert error:', err);
    return res.status(500).json({ message: 'Server error sending profile alert.' });
  }
}

/**
 * POST /api/admin/employees/profile-alert-bulk
 * One-click alert for every incomplete profile in the admin's directory.
 */
async function sendBulkProfileAlert(req, res) {
  try {
    await ensureProfileAlertColumns();
    await ensureEmploymentTypeColumn();
    await ensureStaffKindColumn();
    const scopes = await resolvePermissionScopes(req);
    const access = directoryAccess(req);
    const filter = employmentAccessWhere({
      canOnsite: access.canOnsiteDirectory,
      canRemote: access.canRemoteDirectory,
      onsiteScope: scopeForPermission(scopes, 'employees:view'),
      remoteScope: scopeForPermission(scopes, 'employees:remote'),
      startIndex: 1,
    });

    const { rows } = await pool.query(
      `
        SELECT ${LIST_COLUMNS}
        FROM users
        WHERE is_active = true
        ${filter.sql}
        AND COALESCE(staff_kind, 'portal') <> 'lower'
        ORDER BY name ASC NULLS LAST, id ASC
      `,
      filter.params
    );

    const sender = await loadMessageSender(req);
    const sent = [];
    const skipped = { pending: 0, complete: 0, locked: 0, cooldown: 0, error: 0 };
    const queue = [];

    for (const row of rows) {
      if (!employeeInAlertScope(row, scopes, access)) continue;
      const skip = profileAlertSkipReason(row);
      if (skip === 'pending') {
        skipped.pending += 1;
        continue;
      }
      if (skip === 'complete' || skip === 'lower') {
        skipped.complete += 1;
        continue;
      }
      if (skip === 'locked') {
        skipped.locked += 1;
        continue;
      }
      if (skip === 'cooldown') {
        skipped.cooldown += 1;
        continue;
      }
      queue.push(row);
    }

    const ALERT_CONCURRENCY = 5;
    let cursor = 0;
    async function sendNext() {
      while (cursor < queue.length) {
        const row = queue[cursor];
        cursor += 1;
        try {
          const payload = await dispatchProfileAlert(req, row, sender);
          sent.push({
            id: payload.id,
            profileAlertSentAt: payload.profileAlertSentAt,
            profileAlertCount: payload.profileAlertCount,
            profileIncompleteLockedAt: payload.profileIncompleteLockedAt,
          });
        } catch (err) {
          console.error('bulk profile alert failed:', row.id, err.message || err);
          skipped.error += 1;
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(ALERT_CONCURRENCY, queue.length) }, () => sendNext())
    );

    if (sent.length) {
      queueCeoBranchManagerNotice(req, {
        action: 'Sent bulk profile alert',
        targetName: `${sent.length} incomplete profile${sent.length === 1 ? '' : 's'}`,
        details: [`Sent: ${sent.length}`],
      });
    }

    const parts = [`Alert sent to ${sent.length} incomplete profile${sent.length === 1 ? '' : 's'}.`];
    if (skipped.cooldown) parts.push(`${skipped.cooldown} already alerted in the last 24 hours.`);
    if (skipped.locked) parts.push(`${skipped.locked} already at the ${PROFILE_ALERT_MAX}-alert limit.`);
    if (skipped.pending) parts.push(`${skipped.pending} still pending approval.`);
    if (skipped.error) parts.push(`${skipped.error} could not be sent.`);

    return res.json({
      message: parts.join(' '),
      sentCount: sent.length,
      skipped,
      updates: sent,
    });
  } catch (err) {
    console.error('sendBulkProfileAlert error:', err);
    return res.status(500).json({ message: 'Server error sending profile alerts.' });
  }
}

async function sendPhotoAlert(req, res) {
  try {
    await ensureProfileAlertColumns();
    await ensureEmploymentTypeColumn();
    const { id } = req.params;

    const { rows: existingRows } = await pool.query(
      `
        SELECT ${DETAIL_COLUMNS}
        FROM users
        WHERE id = $1 AND is_active = true
        LIMIT 1
      `,
      [id]
    );
    const target = existingRows[0];
    if (!target) {
      return res.status(404).json({ message: 'Employee not found.' });
    }
    if (isLowerStaff(target)) {
      return res.status(400).json({ message: 'Photo alerts are for portal employees.' });
    }

    const scopes = await resolvePermissionScopes(req);
    const access = directoryAccess(req);
    const remote = isRemoteEmployment(target.employment_type);
    if (remote && !access.canRemoteDirectory) {
      return res.status(403).json({ message: 'This employee is outside your assigned scope.' });
    }
    if (!remote && !access.canOnsiteDirectory) {
      return res.status(403).json({ message: 'This employee is outside your assigned scope.' });
    }
    const viewScope = remote
      ? scopeForPermission(scopes, 'employees:remote')
      : scopeForPermission(scopes, 'employees:view');
    if (!employeeMatchesScope(target, viewScope)) {
      return res.status(403).json({
        message: 'This employee is outside your assigned scope.',
      });
    }

    if (isPhotoAlertLocked(target)) {
      return res.status(409).json({
        message: `This employee already had ${PHOTO_ALERT_MAX} photo alerts. Their portal is limited until they upload a new profile picture.`,
        code: 'PHOTO_ALERT_LIMIT',
        photoAlertCount: photoAlertCount(target),
        photoAlertLockedAt: target.photo_alert_locked_at || null,
      });
    }

    const cooldown = photoAlertCooldown(target);
    if (cooldown.active) {
      return res.status(429).json({
        message: `Photo alert already sent. You can send another after ${cooldown.remainingLabel}.`,
        retryAfterMs: cooldown.remainingMs,
        retryAt: cooldown.retryAt,
        code: 'PHOTO_ALERT_COOLDOWN',
      });
    }

    const nextCount = Math.min(PHOTO_ALERT_MAX, photoAlertCount(target) + 1);
    const lockNow = nextCount >= PHOTO_ALERT_MAX && !isProfileLockExempt(target);
    const firstName = String(target.name || target.username || 'there').split(' ')[0];
    const subject = PHOTO_ALERT_SUBJECT;
    const lockNote = lockNow
      ? `\n\nThis was reminder ${PHOTO_ALERT_MAX} of ${PHOTO_ALERT_MAX}. Until you upload a new profile picture, you can only open Profile to change it — not the dashboard.\n\n`
      : `\n\nThis was reminder ${nextCount} of ${PHOTO_ALERT_MAX}.\n\n`;
    const messageBody =
      `Hi ${firstName},\n\n` +
      `${PHOTO_ALERT_BODY}\n` +
      lockNote +
      'Open My Account → Profile and upload a new photo.\n\n' +
      '— Textured Lab Portal';

    const { rows: senderRows } = await pool.query(
      `
        SELECT id, name, username, role
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [req.user.id]
    );
    const sender = senderRows[0] || {
      id: req.user.id,
      name: req.user.name,
      username: req.user.username,
      role: req.user.role,
    };

    const result = await deliverOneMessage({
      sender,
      recipient: target,
      subject,
      messageBody,
      deliveryMethod: 'both',
      isAlert: true,
      emailIfPushUndelivered: true,
      pushPayload: {
        title: PHOTO_ALERT_SUBJECT,
        body: PHOTO_ALERT_BODY,
        url: '/account',
        tag: 'photo-alert',
        urgency: 'high',
        pushOpts: { requireEnabled: false, urgency: 'high' },
      },
    });

    const { rows: updatedRows } = await pool.query(
      `
        UPDATE users
        SET photo_alert_sent_at = NOW(),
            photo_alert_seen_count = 0,
            photo_alert_count = $2,
            photo_alert_locked_at = CASE
              WHEN $3::boolean THEN COALESCE(photo_alert_locked_at, NOW())
              ELSE photo_alert_locked_at
            END,
            updated_at = NOW()
        WHERE id = $1
        RETURNING photo_alert_sent_at, photo_alert_count, photo_alert_locked_at
      `,
      [id, nextCount, lockNow]
    );
    invalidateRequestUser(id);

    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username || null,
        action: 'photo_alert_sent',
        targetTable: 'users',
        targetId: target.id,
        reason: `Asked ${target.username || target.name} to update their profile picture (${nextCount}/${PHOTO_ALERT_MAX})`,
      });
    } catch (auditErr) {
      console.warn('photo_alert_sent audit failed:', auditErr.message || auditErr);
    }

    const viaPush = Number(result?.pushSent) > 0;
    const viaEmail = Boolean(result?.emailSent);
    const channel = viaPush
      ? 'They got a phone notification.'
      : viaEmail
        ? 'They do not have the app, so the alert was emailed.'
        : 'They will see the message in the portal. Email could not be sent.';
    const nextHint = lockNow
      ? 'Portal is now limited until they upload a new profile picture.'
      : 'Next alert is available after 24 hours.';

    res.json({
      message: `Photo alert sent (${nextCount} of ${PHOTO_ALERT_MAX}). ${channel} ${nextHint}`,
      emailSent: viaEmail,
      pushSent: viaPush,
      emailError: result?.emailError || null,
      photoAlertSentAt: updatedRows[0]?.photo_alert_sent_at || new Date().toISOString(),
      photoAlertCount: nextCount,
      photoAlertLocked: lockNow,
      photoAlertLockedAt: updatedRows[0]?.photo_alert_locked_at || null,
    });
    voidCeoBranchManagerNotice(req, {
      action: 'Sent photo alert',
      targetName: target.name || target.username,
      targetId: target.id,
    });
    return;
  } catch (err) {
    console.error('sendPhotoAlert error:', err);
    return res.status(500).json({ message: 'Server error sending photo alert.' });
  }
}

module.exports = {
  listEmployees,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  updateLowerStaff,
  deleteLowerStaff,
  deactivateEmployee,
  restoreEmployee,
  purgeEmployee,
  listDeactivated,
  listLockedAccounts,
  unlockAccount,
  blockAccount,
  unblockAccount,
  markEmployeeResigned,
  markEmployeeTerminated,
  restoreClosedEmployee,
  sendProfileAlert,
  sendBulkProfileAlert,
  sendPhotoAlert,
};
