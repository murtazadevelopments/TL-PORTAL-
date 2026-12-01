/**
 * Permission scopes the CEO can grant to admins.
 * Keys map to features that exist in the app today.
 */
const PERMISSIONS_CATALOG = [
  {
    key: 'employees:view',
    label: 'View employees',
    description:
      'List and open employee profiles (scope: all employees, a branch, or a team)',
  },
  {
    key: 'employees:edit',
    label: 'Edit employees',
    description:
      'Update employee ID, status, department, designation, branch, shift, date of joining (scope: all, a branch, or a team).',
  },
  {
    key: 'employees:remote',
    label: 'Remote employees',
    description:
      'View and edit remote employees. Without this grant, remote staff are hidden. CEO always has access; assign this to the person who manages remote staff.',
  },
  {
    key: 'sales:targets',
    label: 'Sales targets (supervisor)',
    description:
      'Named sales supervisor: PIN-locked board for sales executives and team leaders on assigned teams only. Those people see My Target under My Account.',
  },
  {
    key: 'petty:cash',
    label: 'Petty cash',
    description:
      'Dedicated personal petty cash ledger for the assigned admin only. Add total amounts and expense items with date/time, upload receipts, and download Excel/PDF for the selected month. Other admins cannot see this ledger. CEO and manager can open every assigned person’s dashboard by name. This is separate from Subordinate staff.',
  },
  {
    key: 'hardware:ledger',
    label: 'Hardware ledger',
    description:
      'Hardware vendor ledger for assigned persons only. Add vendors; each vendor has its own records of total amounts and paid amounts with date/time, and shows Total, Paid and Pending amounts. Not visible to other admins without this permission. CEO and managers always have access.',
  },
  {
    key: 'office:maintenance',
    label: 'Office maintenance',
    description:
      'Assign from Assign Roles. That person can open Office Maintenance and log photo checks. CEO and managers also add places/items (each with its own daily or weekly check), see every assigned admin and place status on the overview, and open each dashboard.'
  },
  {
    key: 'staff:subordinate',
    label: 'Subordinate staff',
    description:
      'Dedicated subordinate staff access: add and edit subordinate staff records, manage salary advances/loans, mark salary paid, and download subordinate salary Excel/PDF. This is separate from Petty cash and does not grant portal employee HR access.',
  },
  {
    key: 'hr:followup',
    label: 'HR assignee',
    description:
      'Named HR person: see every incomplete employee profile and follow up until details are filled',
  },
  {
    key: 'hr:add_employee',
    label: 'Add employees (HR)',
    description:
      'For HR: create portal employees, manage shifts, and see onsite employees attendance. Does not include subordinate staff (use Subordinate staff) or petty cash (use Petty cash).',
  },
  {
    key: 'attendance:view',
    label: 'View attendance (yesterday & today)',
    description:
      'See onsite attendance for the assigned scope (all, a branch, or a team), limited to yesterday and today unless Full month attendance is also granted. Does not include remote employees.',
  },
  {
    key: 'attendance:edit',
    label: 'Edit attendance',
    description:
      'Mark and override onsite attendance for the assigned scope (yesterday & today unless Full month attendance is also granted). Remote attendance is only for people granted Remote employees.',
  },
  {
    key: 'attendance:month',
    label: 'Full month attendance',
    description:
      'See whole-month attendance history and pick any date. Without this, attendance viewers/editors are limited to yesterday and today. CEO and manager always have full history.',
  },
  {
    key: 'employees:deactivate',
    label: 'Deactivate employees',
    description:
      'Soft-delete employees and immediately end their session (keep records). Also block/unblock accounts so they cannot sign in.',
  },
  {
    key: 'employees:export',
    label: 'Export employee data',
    description:
      'Download employee records as Excel or PDF for an assigned branch, team, or all employees. Does not include documents. CEO always has this; other admins only if assigned.',
  },
  {
    key: 'payroll:banking',
    label: 'View banking details (payroll)',
    description:
      'Reveal full bank account number, IBAN, and account title for employees. Directory lists only show masked values. Every access is audit-logged. Assign only to payroll/accountant roles.',
  },
  {
    key: 'attendance:export',
    label: 'Export attendance records',
    description:
      'Download monthly attendance records as Excel or PDF for onsite and remote employees. CEO always has this; other admins only if assigned by CEO.',
  },
  {
    key: 'documents:view',
    label: 'View documents',
    description: 'View/download CV and employment forms on employee profiles',
  },
  {
    key: 'documents:employment_form',
    label: 'Upload employment forms',
    description:
      'Scan and upload employment form PDFs onto employee profiles (assign only to the person who handles this)',
  },
  {
    key: 'notifications:signup_recipient',
    label: 'New signup notifications',
    description: 'Receive an email when a new employee signs up',
  },
  {
    key: 'teams:create',
    label: 'Manage teams / departments',
    description: 'Add or delete teams/departments used in the employee Department dropdown',
  },
  {
    key: 'branches:create',
    label: 'Manage branches',
    description:
      'Add or delete offices/branches. Office IPs for onsite check-in can be viewed and edited by the CEO or a manager.',
  },
  {
    key: 'accounts:unlock',
    label: 'Unlock locked accounts',
    description:
      'View and unlock accounts locked after too many failed login attempts (does not override an admin block)',
  },
  {
    key: 'messages:send',
    label: 'Send messages',
    description: 'Compose portal and/or email messages to employees from the admin panel',
  },
];

const PERMISSION_KEYS = new Set(PERMISSIONS_CATALOG.map((p) => p.key));
const SALES_TARGETS_KEY = 'sales:targets';

function managerPermissionKeys() {
  return PERMISSIONS_CATALOG.map((p) => p.key).filter((key) => key !== SALES_TARGETS_KEY);
}

function assignablePermissionsCatalog() {
  return PERMISSIONS_CATALOG;
}

function normalizePermissionKeys(input) {
  if (!Array.isArray(input)) return [];
  const unique = [];
  const seen = new Set();
  for (const raw of input) {
    const key = String(raw || '').trim();
    if (!key || !PERMISSION_KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    unique.push(key);
  }
  return unique;
}

module.exports = {
  PERMISSIONS_CATALOG,
  PERMISSION_KEYS,
  SALES_TARGETS_KEY,
  managerPermissionKeys,
  assignablePermissionsCatalog,
  normalizePermissionKeys,
};
