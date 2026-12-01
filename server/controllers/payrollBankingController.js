const pool = require('../config/db');
const { writeAuditLog } = require('../utils/auditLog');
const {
  normalizeScope,
  employeeMatchesScope,
} = require('../utils/employeeScope');
const {
  loadAdminPermissionAccess,
  isCeoOrManagerRole,
} = require('../middleware/permissions');
const { bankingPayload } = require('../utils/sensitiveFields');

/**
 * GET /api/payroll/employees/:id/banking
 * Full bank fields for payroll:banking (or CEO/manager). Audited on every access.
 */
async function getEmployeeBanking(req, res) {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid employee id.' });
    }

    const { rows } = await pool.query(
      `
        SELECT id, employee_id, name, department, branch, employment_type, staff_kind,
               bank_name, account_title, iban, account_number, is_active
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [id]
    );
    const row = rows[0];
    if (!row || row.is_active === false) {
      return res.status(404).json({ message: 'Employee not found.' });
    }

    if (!isCeoOrManagerRole(req.user?.role)) {
      let scopes = req.user?.permissionScopes;
      if (!scopes || typeof scopes !== 'object') {
        const access = await loadAdminPermissionAccess(req.user.id);
        req.user.permissions = access.permissions;
        req.user.permissionScopes = access.scopes;
        scopes = access.scopes;
      }
      const remote =
        String(row.employment_type || '')
          .trim()
          .toLowerCase() === 'remote';
      const rawScope = remote
        ? scopes?.['employees:remote']
        : scopes?.['employees:view'];
      const scope = normalizeScope(rawScope);
      // Admins with payroll:banking but no view scope: treat as all for banking.
      if (scope.type !== 'all' && rawScope && !employeeMatchesScope(row, scope)) {
        return res.status(403).json({
          message: 'This employee is outside your assigned scope.',
        });
      }
    }

    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username,
        action: 'payroll_banking_view',
        targetTable: 'users',
        targetId: row.id,
        reason: `Viewed banking details for ${row.name || row.employee_id || row.id}`,
      });
    } catch (auditErr) {
      console.warn('payroll_banking_view audit failed:', auditErr.message || auditErr);
    }

    return res.json(bankingPayload(row));
  } catch (err) {
    console.error('getEmployeeBanking error:', err);
    return res.status(500).json({ message: 'Server error fetching banking details.' });
  }
}

module.exports = { getEmployeeBanking };
