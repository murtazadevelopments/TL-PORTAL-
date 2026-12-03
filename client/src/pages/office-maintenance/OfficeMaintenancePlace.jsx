import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import api from '../../api/client';
import { useAuthUser } from '../../context/AuthUserContext';
import '../petty-cash/PettyCashDashboard.css';
import './OfficeMaintenance.css';
import { forceOmSecurityLogout } from './omSecurity';

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Karachi' });
}

function statusClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'checked') return 'om-status om-status-ok';
  if (s === 'missed') return 'om-status om-status-missed';
  if (s === 'upcoming') return 'om-status om-status-upcoming';
  return 'om-status';
}

export default function OfficeMaintenancePlace({
  placeId,
  backTo = '/office-maintenance',
  personBack = null,
}) {
  const navigate = useNavigate();
  const { logout } = useAuthUser();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [place, setPlace] = useState(null);
  const [checks, setChecks] = useState([]);
  const [history, setHistory] = useState([]);
  const [historyKind, setHistoryKind] = useState('daily');
  const [historyMonth, setHistoryMonth] = useState('');
  const [historyMonthLabel, setHistoryMonthLabel] = useState('');
  const [historyMonthPrev, setHistoryMonthPrev] = useState('');
  const [historyMonthNext, setHistoryMonthNext] = useState('');
  const [canManage, setCanManage] = useState(false);
  const [meta, setMeta] = useState({ today: '', week_start: '', week_end: '' });
  const [savingMeta, setSavingMeta] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async (monthOverride) => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      const month = monthOverride || historyMonth;
      if (month) params.month = month;
      const { data } = await api.get(`/api/office-maintenance/places/${placeId}`, {
        params,
      });
      setPlace(data.place || null);
      setChecks(Array.isArray(data.checks) ? data.checks : []);
      setHistory(Array.isArray(data.history) ? data.history : []);
      setHistoryKind(data.history_kind === 'weekly' ? 'weekly' : 'daily');
      setHistoryMonth(data.history_month || '');
      setHistoryMonthLabel(data.history_month_label || data.history_month || '');
      setHistoryMonthPrev(data.history_month_prev || '');
      setHistoryMonthNext(data.history_month_next || '');
      setCanManage(Boolean(data.can_manage));
      setMeta({
        today: data.today || '',
        week_start: data.week_start || '',
        week_end: data.week_end || '',
      });
    } catch (err) {
      if (err.response?.status === 403 || err.response?.status === 401) {
        forceOmSecurityLogout({ logout });
        return;
      }
      setError(err.response?.data?.message || 'Failed to load place.');
      setPlace(null);
      setChecks([]);
      setHistory([]);
    } finally {
      setLoading(false);
    }
  }, [placeId, historyMonth, logout]);

  useEffect(() => {
    load();
  }, [placeId]); // eslint-disable-line react-hooks/exhaustive-deps — month changes via nav buttons

  async function handleUpdate(patch) {
    if (!canManage || !place) return;
    setSavingMeta(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.patch(`/api/office-maintenance/places/${placeId}`, patch);
      if (data.place) setPlace(data.place);
      setSuccess(data.message || 'Place updated.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update place.');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleDelete() {
    if (!canManage || !place || deleting) return;
    const label = place.name || 'this place';
    if (
      !window.confirm(
        `Delete “${label}”? All check history and photos for it will be removed.`
      )
    ) {
      return;
    }
    setDeleting(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.delete(`/api/office-maintenance/places/${placeId}`);
      const ownerRef = data.owner_ref || place.owner_ref;
      navigate(
        ownerRef
          ? `${backTo}/person/${encodeURIComponent(ownerRef)}`
          : personBack || backTo,
        { replace: true }
      );
    } catch (err) {
      setError(err.response?.data?.message || 'Could not delete place.');
      setDeleting(false);
    }
  }

  async function openPhoto(check) {
    if (!check?.has_photo) return;
    try {
      const { data } = await api.get(
        `/api/office-maintenance/places/${placeId}/checks/${check.id}/photo`,
        { responseType: 'blob' }
      );
      const url = URL.createObjectURL(data);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not open photo.');
    }
  }

  const backHref =
    personBack ||
    (place?.owner_ref
      ? `${backTo}/person/${encodeURIComponent(place.owner_ref)}`
      : backTo);

  return (
    <div className="petty-page">
      <p className="petty-sub">
        <Link to={backHref}>← Back to person dashboard</Link>
      </p>
      <h1>{place?.name || 'Place / item'}</h1>
      <p className="petty-sub">Cleanliness history for this place or item</p>

      {error ? <p className="error">{error}</p> : null}
      {success ? <p className="om-success">{success}</p> : null}

      {loading ? (
        <p className="petty-empty">Loading…</p>
      ) : !place ? (
        <p className="petty-empty">Place not found.</p>
      ) : (
        <>
          <div className="petty-tabs" aria-label="Place status">
            <div className="petty-tab active">
              <span className="petty-tab-label">Name</span>
              <span className="petty-tab-amount" style={{ fontSize: '1.1rem' }}>
                {place.name}
              </span>
            </div>
            <div className="petty-tab">
              <span className="petty-tab-label">Check type</span>
              <span className="petty-tab-amount" style={{ fontSize: '1.1rem' }}>
                {place.check_frequency === 'weekly' ? 'Weekly' : 'Daily'}
              </span>
            </div>
            <div className="petty-tab">
              <span className="petty-tab-label">This period</span>
              <span className={`petty-tab-amount ${statusClass(place.status)}`}>
                {place.status}
              </span>
            </div>
          </div>

          <p className="petty-formula">
            {place.check_frequency === 'weekly'
              ? `This week ${place.period_label || `${meta.week_start || '—'} → ${meta.week_end || '—'}`}. Photo check in the week = Checked; otherwise Missed.`
              : `Today ${place.period_label || meta.today || '—'}. Photo check today = Checked; otherwise Missed.`}
          </p>

          <section className="petty-table-section">
            <div className="om-month-nav">
              <h2 className="petty-section-title">
                {historyKind === 'weekly' ? 'Monthly weekly status' : 'Monthly daily status'}
              </h2>
              <div className="om-month-nav-controls">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={!historyMonthPrev || loading}
                  onClick={() => load(historyMonthPrev)}
                >
                  ← Prev
                </button>
                <span className="om-month-label">
                  {historyMonthLabel || historyMonth || '—'}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={
                    !historyMonthNext ||
                    loading ||
                    (meta.today && historyMonthNext > String(meta.today).slice(0, 7))
                  }
                  onClick={() => load(historyMonthNext)}
                >
                  Next →
                </button>
              </div>
            </div>
            {history.length === 0 ? (
              <p className="petty-empty">No status rows for this month.</p>
            ) : (
              <div className="petty-table-wrap">
                <table className="petty-table">
                  <thead>
                    <tr>
                      {historyKind === 'weekly' ? (
                        <>
                          <th>Week</th>
                          <th>Check day</th>
                        </>
                      ) : (
                        <th>Day</th>
                      )}
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row) => (
                      <tr
                        key={
                          historyKind === 'weekly'
                            ? row.week_start
                            : row.day
                        }
                      >
                        {historyKind === 'weekly' ? (
                          <>
                            <td>
                              {row.week_start || '—'} → {row.week_end || '—'}
                            </td>
                            <td>{row.check_day || '—'}</td>
                          </>
                        ) : (
                          <td>{row.day || '—'}</td>
                        )}
                        <td>
                          <span className={statusClass(row.status)}>
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {canManage ? (
            <div className="om-freq-box">
              <label>
                Name
                <input
                  type="text"
                  defaultValue={place.name}
                  key={`name-${place.id}-${place.name}`}
                  disabled={savingMeta || deleting}
                  onBlur={(e) => {
                    const next = e.target.value.trim();
                    if (next && next !== place.name) handleUpdate({ name: next });
                  }}
                />
              </label>
              <label>
                Frequency
                <select
                  value={place.check_frequency || 'daily'}
                  disabled={savingMeta || deleting}
                  onChange={(e) => handleUpdate({ check_frequency: e.target.value })}
                >
                  <option value="daily">Daily check</option>
                  <option value="weekly">Weekly check</option>
                </select>
              </label>
              <div className="om-enroll-actions">
                <button
                  type="button"
                  className="btn btn-ghost om-delete-btn"
                  disabled={deleting || savingMeta}
                  onClick={handleDelete}
                >
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          ) : null}

          <section className="petty-table-section">
            <h2 className="petty-section-title">Check history</h2>
            {checks.length === 0 ? (
              <p className="petty-empty">No checks logged yet for this place.</p>
            ) : (
              <div className="petty-table-wrap">
                <table className="petty-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Checked at</th>
                      <th>By</th>
                      <th>Notes</th>
                      <th>Photo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.map((row) => (
                      <tr key={row.id}>
                        <td>{row.check_day || '—'}</td>
                        <td>{formatDateTime(row.checked_at)}</td>
                        <td>{row.checked_by_name || '—'}</td>
                        <td>{row.notes || '—'}</td>
                        <td>
                          {row.has_photo ? (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              onClick={() => openPhoto(row)}
                            >
                              View
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
