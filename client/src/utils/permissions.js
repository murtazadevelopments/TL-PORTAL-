/** Frontend UI helpers only — backend requireRole / requirePermission is authoritative. */

function normalizeRole(role) {
  return String(role || '')
    .trim()
    .toLowerCase();
}

export function isCeo(role) {
  return normalizeRole(role) === 'ceo';
}

export function isAdmin(role) {
  return normalizeRole(role) === 'admin';
}

export function isManager(role) {
  return normalizeRole(role) === 'manager';
}

export function isCeoOrManager(role) {
  return isCeo(role) || isManager(role);
}

/** Flip to true when face check photos should show again. */
export const FACE_CHECK_FEATURE_ENABLED = false;

/** Face-check capture, photos, and per-day review — CEO or manager. */
export function canUseFaceCheck(role) {
  if (!FACE_CHECK_FEATURE_ENABLED) return false;
  return isCeoOrManager(role);
}

/** Administration: assign roles, login logs, export logs. */
export function canAssignRoles(role) {
  return isCeoOrManager(role);
}

export function isTeamLeader(role) {
  return normalizeRole(role) === 'team_leader';
}

/** Admin panel / admin nav — CEO and manager always included. */
export function canAccessAdmin(role) {
  const r = normalizeRole(role);
  return r === 'ceo' || r === 'admin' || r === 'manager';
}

/**
 * Permission check for UI.
 * CEO and manager have full access except sales targets.
 * Admins use keys from /api/users/me.permissions ('*' = all).
 */
export function hasPermission(permissions, key, role) {
  if (isCeo(role) || isManager(role)) {
    if (!key) return true;
    return key !== 'sales:targets';
  }
  if (!key) return false;
  if (!Array.isArray(permissions)) return false;
  if (permissions.includes('*') && key !== 'sales:targets') return true;
  if (key === 'sales:targets') return false;
  return permissions.includes(key);
}

/** Convenience: CEO bypass + permission key in one call. */
export function can(role, permissions, key) {
  return hasPermission(permissions, key, role);
}

/** Incomplete-employee inbox is only for people the CEO named as HR. */
export function isHrAssignee(user) {
  return Boolean(user?.is_hr);
}

/** CEO-assigned attendance permission (Assign Roles). */
export function hasCeoAssignedAttendance(permissions, role) {
  return (
    hasPermission(permissions, 'attendance:view', role) ||
    hasPermission(permissions, 'attendance:edit', role)
  );
}

/** Remote employees (directory + remote attendance): CEO or this grant. */
export function canManageRemoteEmployees(role, permissions) {
  return hasPermission(permissions, 'employees:remote', role);
}

/** Remote team attendance: CEO or Assign Roles “Remote employees” only. Not HR, not other admins. */
export function canViewRemoteTeamAttendance(role, permissions) {
  if (isCeo(role) || isManager(role)) return true;
  const keys = Array.isArray(permissions) ? permissions : [];
  return keys.includes('employees:remote');
}

/** Onsite team attendance: CEO, HR, assigned attendance, or employee directory access. */
export function canViewOnsiteTeamAttendance(role, permissions) {
  if (isCeoOrManager(role)) return true;
  if (hasPermission(permissions, 'hr:add_employee', role)) return true;
  if (hasCeoAssignedAttendance(permissions, role)) return true;
  return (
    hasPermission(permissions, 'employees:view', role) ||
    hasPermission(permissions, 'employees:edit', role)
  );
}

export function canViewTeamAttendance(role, permissions) {
  return (
    canViewRemoteTeamAttendance(role, permissions) ||
    canViewOnsiteTeamAttendance(role, permissions)
  );
}

/**
 * Whole-month / any-date attendance history.
 * Without this grant, admins with attendance access only see yesterday + today.
 * CEO and manager always have full history.
 */
export function canViewFullAttendanceHistory(role, permissions) {
  if (isCeoOrManager(role)) return true;
  return hasPermission(permissions, 'attendance:month', role);
}

/** Sales supervisor board is CEO-only. */
export function canManageSalesTargets(role) {
  return isCeo(role);
}

/** Personal petty cash ledger — assigned admins only (not CEO/manager overview). */
export function canUsePettyCash(role, permissions) {
  if (isCeoOrManager(role)) return false;
  return hasPermission(permissions, 'petty:cash', role);
}

/**
 * Office maintenance (assignee view) — admins granted office:maintenance only.
 * CEO/manager use the Administration overview instead.
 */
export function canUseOfficeMaintenance(role, permissions) {
  if (isCeoOrManager(role)) return false;
  return hasPermission(permissions, 'office:maintenance', role);
}

/** CEO/manager: enroll employees and open every maintenance dashboard. */
export function canOverseeOfficeMaintenance(role) {
  return isCeoOrManager(role);
}

/** Hardware vendor ledger — CEO, managers, and admins assigned the permission. */
export function canUseHardwareLedger(role, permissions) {
  if (isCeoOrManager(role)) return true;
  return hasPermission(permissions, 'hardware:ledger', role);
}

/** Subordinate staff records + salary (separate from portal HR / petty cash). */
export function canManageSubordinateStaff(role, permissions) {
  return hasPermission(permissions, 'staff:subordinate', role);
}

/** Full bank account / IBAN reveal (payroll). Directory lists only show masked values. */
export function canViewPayrollBanking(role, permissions) {
  return hasPermission(permissions, 'payroll:banking', role);
}

/** CEO/manager can open every assigned petty cash dashboard by name. */
export function canOverseePettyCash(role) {
  return isCeoOrManager(role);
}

/** Flip to true when leave requests should show in the portal UI again. */
export const LEAVE_FEATURE_ENABLED = false;

/** Leave request review: CEO, manager, or HR (follow-up / add-employee). */
export function canReviewLeaveRequests(role, permissions) {
  if (!LEAVE_FEATURE_ENABLED) return false;
  if (isCeoOrManager(role)) return true;
  return (
    hasPermission(permissions, 'hr:followup', role) ||
    hasPermission(permissions, 'hr:add_employee', role)
  );
}
