import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import api from '../../api/client';
import { useAuthUser } from '../../context/AuthUserContext';
import AssignRoleModal from '../../components/AssignRoleModal';
import TeamFilterSelect from '../../components/TeamFilterSelect';
import { matchesTeamFilter } from '../../utils/teamNames';
import { canAssignRoles } from '../../utils/permissions';
import {
  describeEmployeeScope,
  isScopedEmployeePermission,
} from '../../utils/employeeScope';
import './AdminDashboard.css';
import '../../components/AssignRoleModal.css';
import { clearSignedIn } from '../../utils/session';


function fullName(row) {
  return row?.name || '—';
}

const PERMISSION_LABELS = {
  'petty:cash': 'Petty cash',
  'hardware:ledger': 'Hardware ledger',
  'office:maintenance': 'Office maintenance',
  'staff:subordinate': 'Subordinate staff',
  'hr:add_employee': 'Add employees (HR)',
  'hr:followup': 'HR assignee',
  'employees:remote': 'Remote employees',
  'employees:view': 'View employees',
  'employees:edit': 'Edit employees',
  'employees:export': 'Export employee data',
  'employees:deactivate': 'Deactivate employees',
  'attendance:view': 'View attendance',
  'attendance:edit': 'Edit attendance',
  'attendance:month': 'Full month attendance',
  'attendance:export': 'Export attendance',
  'sales:targets': 'Sales targets',
  'documents:view': 'View documents',
  'documents:employment_form': 'Upload employment forms',
  'notifications:signup_recipient': 'New signup notifications',
  'teams:create': 'Manage teams',
  'branches:create': 'Manage branches',
  'accounts:unlock': 'Unlock locked accounts',
  'messages:send': 'Send messages',
};

function permissionChipLabel(key, scope) {
  const base = PERMISSION_LABELS[key] || key;
  if (isScopedEmployeePermission(key) && scope) {
    return `${base} · ${describeEmployeeScope(scope)}`;
  }
  return base;
}

function HrPeoplePicker({ onSaved }) {
  const [people, setPeople] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [team, setTeam] = useState('all');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/admin/hr-people');
      const list = Array.isArray(data?.people) ? data.people : [];
      setPeople(list);
      setSelected(new Set(list.filter((p) => p.is_hr).map((p) => String(p.id))));
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load people.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people.filter((p) => {
      if (!matchesTeamFilter(p, team)) return false;
      if (!q) return true;
      const hay = `${p.name || ''} ${p.employee_id || ''} ${p.designation || ''} ${p.department || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [people, query, team]);

  function toggle(id) {
    const key = String(id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/api/admin/hr-people', {
        user_ids: [...selected].map((id) => Number(id)),
      });
      await load();
      onSaved?.(data?.message || 'HR people saved.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save HR people.');
    } finally {
      setSaving(false);
    }
  }

  const named = people.filter((p) => selected.has(String(p.id)));

  return (
    <section className="hr-people-card">
      <div className="hr-people-head">
        <div>
          <h2>HR people</h2>
          <p className="muted" style={{ margin: 0 }}>
            Tick names. Those people can add new employees, fill details, and see the incomplete list. Other admins cannot add employees.
          </p>
        </div>
        <button type="button" className="btn btn-primary" disabled={saving || loading} onClick={save}>
          {saving ? 'Saving…' : 'Save HR people'}
        </button>
      </div>
      {named.length > 0 && (
        <p className="hr-people-selected">
          Selected: {named.map((p) => p.name || 'Unnamed').join(', ')}
        </p>
      )}
      <div className="admin-toolbar filters-toolbar">
        <input
          type="search"
          className="admin-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name…"
          aria-label="Search people to assign as HR"
        />
        <TeamFilterSelect
          value={team}
          onChange={setTeam}
          allLabel="Team: All"
        />
      </div>
      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading names…</p>
      ) : (
        <ul className="hr-people-list">
          {filtered.map((person) => {
            const id = String(person.id);
            return (
              <li key={id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(id)}
                    onChange={() => toggle(person.id)}
                  />
                  <span>
                    <strong>{person.name || 'Unnamed'}</strong>
                    <em>
                      {[person.employee_id, person.designation, person.department]
                        .filter(Boolean)
                        .join(' · ') || 'No ID'}
                    </em>
                  </span>
                </label>
              </li>
            );
          })}
          {filtered.length === 0 && <li className="muted">No matching names.</li>}
        </ul>
      )}
    </section>
  );
}

export default function RolesPage() {
  const navigate = useNavigate();
  const { user: authUser, loading: authLoading } = useAuthUser();
  const [role, setRole] = useState(null);
  const [checking, setChecking] = useState(true);
  const [roleHolders, setRoleHolders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignInitial, setAssignInitial] = useState(null);
  const [viewPermsRow, setViewPermsRow] = useState(null);
  const [banner, setBanner] = useState('');

  const loadHolders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/admin/role-holders');
      setRoleHolders(Array.isArray(data?.holders) ? data.holders : []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load current admins.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return undefined;
    let active = true;
    async function verify() {
      try {
        const data = authUser;
        if (!data) {
          if (active) navigate('/', { replace: true });
          return;
        }
        if (!active) return;
        if (!canAssignRoles(data.role)) {
          navigate('/dashboard', { replace: true });
          return;
        }
        setRole(data.role);
      } catch {
        if (!active) return;
        clearSignedIn();
        navigate('/', { replace: true });
      } finally {
        if (active) setChecking(false);
      }
    }
    verify();
    return () => {
      active = false;
    };
  }, [navigate, authLoading, authUser]);

  useEffect(() => {
    if (!checking && canAssignRoles(role)) loadHolders();
  }, [checking, role, loadHolders]);

  if (checking) {
    return (
      <div className="admin-page page-panel">
        <div className="admin-loading">
          <div className="spinner" />
          Checking access…
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="admin-page page-panel">
        <div className="admin-toolbar" style={{ marginTop: 0 }}>
          <div>
            <h1>Assign Roles</h1>
            <p className="muted" style={{ margin: 0 }}>
              People with CEO, Manager, or Admin access. Manager has complete access except Sales
              Targets, which only the CEO can see.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-ghost" disabled={loading} onClick={loadHolders}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setAssignInitial(null);
                setAssignOpen(true);
              }}
            >
              Assign Role
            </button>
          </div>
        </div>

        {banner && (
          <p className="success assign-banner" role="status">
            {banner}
          </p>
        )}
        {error && <p className="error">{error}</p>}

        <HrPeoplePicker
          onSaved={(message) => {
            setBanner(message);
            loadHolders();
            window.setTimeout(() => setBanner(''), 5000);
          }}
        />

        {loading && roleHolders.length === 0 && (
          <div className="admin-loading">
            <div className="spinner" />
            Loading role holders…
          </div>
        )}

        {!loading && roleHolders.length === 0 && !error && (
          <div className="admin-empty">No CEO, Manager, or Admin accounts found.</div>
        )}

        {roleHolders.length > 0 && (
          <div className="table-shell">
            <table className="admin-table role-holders-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Employee ID</th>
                  <th>Role</th>
                  <th>Branch</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {roleHolders.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-name">{fullName(row)}</td>
                    <td>{row.employee_id || '—'}</td>
                    <td>
                      <span
                        className={`status-pill ${
                          String(row.role || '').toLowerCase() === 'ceo' ||
                          String(row.role || '').toLowerCase() === 'manager'
                            ? 'active'
                            : 'unset'
                        }`}
                      >
                        {String(row.role || '').toLowerCase() || row.role}
                      </span>
                    </td>
                    <td>{row.branch || '—'}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => setViewPermsRow(row)}
                        >
                          View permissions
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            setAssignInitial(row);
                            setAssignOpen(true);
                          }}
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AssignRoleModal
        open={assignOpen}
        actorRole={role}
        initialUser={assignInitial}
        onClose={() => {
          setAssignOpen(false);
          setAssignInitial(null);
        }}
        onSuccess={({ message }) => {
          setBanner(message);
          loadHolders();
          window.setTimeout(() => setBanner(''), 5000);
        }}
      />

      {viewPermsRow ? (
        <div
          className="modal-backdrop modal-backdrop-stack"
          onClick={() => setViewPermsRow(null)}
          role="presentation"
        >
          <div
            className="modal-panel modal-panel-center"
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-perms-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="view-perms-title">
                Permissions · {fullName(viewPermsRow)}
              </h2>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setViewPermsRow(null)}
              >
                Close
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0 }}>
              Role:{' '}
              {String(viewPermsRow.role || '').toLowerCase() || viewPermsRow.role || '—'}
            </p>
            {String(viewPermsRow.role || '').toLowerCase() === 'ceo' ? (
              <div className="role-perms-list">
                <div className="role-perms-item role-perms-item-summary">
                  Full access (all permissions)
                </div>
              </div>
            ) : String(viewPermsRow.role || '').toLowerCase() === 'manager' ? (
              <div className="role-perms-list">
                <div className="role-perms-item role-perms-item-summary">
                  Full access except Sales Targets
                </div>
              </div>
            ) : Array.isArray(viewPermsRow.permissions) &&
              viewPermsRow.permissions.length > 0 ? (
              <ul className="role-perms-list">
                {viewPermsRow.permissions.map((key) => {
                  const scope = viewPermsRow.scopes?.[key];
                  const label = permissionChipLabel(key, scope);
                  return (
                    <li key={key} className="role-perms-item" title={label}>
                      <span className="role-perms-dot" aria-hidden="true" />
                      <span className="role-perms-label">{label}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="role-perms-list">
                <div className="role-perms-item role-perms-item-empty">None</div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
