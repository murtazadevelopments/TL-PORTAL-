import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import api from '../../api/client';
import '../petty-cash/PettyCashDashboard.css';
import './OfficeMaintenance.css';

function statusClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'checked') return 'om-status om-status-ok';
  if (s === 'missed') return 'om-status om-status-missed';
  return 'om-status';
}

function formatWhen(value) {
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Karachi' });
}

export default function OfficeMaintenanceOverview({ basePath = '/office-maintenance' }) {
  const [assignees, setAssignees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [canManage, setCanManage] = useState(false);
  const [meta, setMeta] = useState({ today: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/office-maintenance/assignees');
      setAssignees(Array.isArray(data.assignees) ? data.assignees : []);
      setCanManage(Boolean(data.can_manage));
      setMeta({ today: data.today || '' });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load office maintenance.');
      setAssignees([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="petty-page">
      <h1>Office Maintenance</h1>
      <p className="petty-sub">
        {canManage
          ? 'Open an assigned admin to add places/items and review their checks. Assignments come from Administration → Assign Roles.'
          : 'Your office maintenance checks. Open your dashboard to log places/items and photos.'}
        {meta.today ? ` Today (Karachi): ${meta.today}.` : ''}
      </p>

      {error ? <p className="error">{error}</p> : null}

      {loading ? (
        <p className="petty-empty">Loading…</p>
      ) : (
        <section className="petty-fund-section">
          <h2 className="petty-section-title">
            {canManage ? 'Assigned admins' : 'My checks'}
          </h2>
          {assignees.length === 0 ? (
            <p className="petty-empty">
              {canManage
                ? 'No one has Office maintenance yet. Assign it from Administration → Assign Roles.'
                : 'Your Office maintenance assignment is not active.'}
            </p>
          ) : (
              <div className="petty-holders">
              {assignees.map((row) => (
                <Link
                  key={row.ref || row.id}
                  className="petty-holder-card"
                  to={
                    row.ref
                      ? `${basePath}/person/${encodeURIComponent(row.ref)}`
                      : basePath
                  }
                >
                  <div>
                    <div className="petty-holder-name">{row.name}</div>
                    <div className="petty-holder-meta">
                      {row.employee_id ? `ID ${row.employee_id} · ` : ''}
                      {row.check_frequency === 'weekly' ? 'Weekly' : 'Daily'}
                      {row.branch ? ` · ${row.branch}` : ''}
                      {` · Last check ${formatWhen(row.last_check_at)}`}
                    </div>
                  </div>
                  <div className={statusClass(row.status)}>{row.status}</div>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
