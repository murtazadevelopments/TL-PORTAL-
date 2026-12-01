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

export default function OfficeMaintenancePerson({
  userId,
  backTo = '/office-maintenance',
  basePath = '/office-maintenance',
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [assignee, setAssignee] = useState(null);
  const [places, setPlaces] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [meta, setMeta] = useState({ today: '', week_start: '', week_end: '' });
  const [savingFreq, setSavingFreq] = useState(false);
  const [placeName, setPlaceName] = useState('');
  const [placeFreq, setPlaceFreq] = useState('daily');
  const [savingPlace, setSavingPlace] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [personRes, placesRes] = await Promise.all([
        api.get(`/api/office-maintenance/assignees/${userId}`),
        api.get(`/api/office-maintenance/assignees/${userId}/places`),
      ]);
      setAssignee(personRes.data.assignee || null);
      setPlaces(Array.isArray(placesRes.data.places) ? placesRes.data.places : []);
      setCanManage(
        Boolean(personRes.data.can_manage || placesRes.data.can_manage)
      );
      setMeta({
        today: personRes.data.today || placesRes.data.today || '',
        week_start: personRes.data.week_start || placesRes.data.week_start || '',
        week_end: personRes.data.week_end || placesRes.data.week_end || '',
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load dashboard.');
      setAssignee(null);
      setPlaces([]);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleFrequencyChange(next) {
    if (!canManage || !assignee) return;
    setSavingFreq(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.patch(`/api/office-maintenance/assignees/${userId}`, {
        check_frequency: next,
      });
      if (data.assignee) setAssignee(data.assignee);
      setSuccess(data.message || 'Frequency updated.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update frequency.');
    } finally {
      setSavingFreq(false);
    }
  }

  async function handleAddPlace(e) {
    e.preventDefault();
    if (!canManage) return;
    const name = placeName.trim();
    if (!name) {
      setError('Enter a place or item name.');
      return;
    }
    setSavingPlace(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.post(
        `/api/office-maintenance/assignees/${userId}/places`,
        {
          name,
          check_frequency: placeFreq,
        }
      );
      setSuccess(data.message || 'Place added.');
      setPlaceName('');
      setPlaceFreq('daily');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add place.');
    } finally {
      setSavingPlace(false);
    }
  }

  return (
    <div className="petty-page">
      <p className="petty-sub">
        <Link to={backTo}>← All office maintenance</Link>
      </p>
      <h1>{assignee?.name || 'Office maintenance'}</h1>
      <p className="petty-sub">
        Cleanliness &amp; office maintenance checks
        {assignee?.branch ? ` · ${assignee.branch}` : ''}
        {assignee?.employee_id ? ` · ID ${assignee.employee_id}` : ''}
      </p>

      {error ? <p className="error">{error}</p> : null}
      {success ? <p className="om-success">{success}</p> : null}

      {loading ? (
        <p className="petty-empty">Loading…</p>
      ) : !assignee ? (
        <p className="petty-empty">Employee not found.</p>
      ) : (
        <>
          <div className="petty-tabs" aria-label="Check status">
            <div className="petty-tab active">
              <span className="petty-tab-label">Name</span>
              <span className="petty-tab-amount" style={{ fontSize: '1.1rem' }}>
                {assignee.name}
              </span>
            </div>
            <div className="petty-tab">
              <span className="petty-tab-label">Check type</span>
              <span className="petty-tab-amount" style={{ fontSize: '1.1rem' }}>
                {assignee.check_frequency === 'weekly' ? 'Weekly' : 'Daily'}
              </span>
            </div>
            <div className="petty-tab">
              <span className="petty-tab-label">This period</span>
              <span className={`petty-tab-amount ${statusClass(assignee.status)}`}>
                {assignee.status}
              </span>
            </div>
          </div>

          <p className="petty-formula">
            {assignee.check_frequency === 'weekly'
              ? `Weekly window ${meta.week_start || '—'} → ${meta.week_end || '—'} (Asia/Karachi). No check in this week = Missed.`
              : `Daily check for ${meta.today || 'today'} (Asia/Karachi). No check today = Missed.`}
          </p>

          {canManage ? (
            <div className="om-freq-box">
              <span>Frequency</span>
              <select
                value={assignee.check_frequency || 'daily'}
                disabled={savingFreq}
                onChange={(e) => handleFrequencyChange(e.target.value)}
              >
                <option value="daily">Daily check</option>
                <option value="weekly">Weekly check</option>
              </select>
            </div>
          ) : null}

          {canManage ? (
            <section className="petty-table-section om-enroll">
              <h2 className="petty-section-title">Add place or item</h2>
              <form className="om-enroll-row" onSubmit={handleAddPlace}>
                <label>
                  Name
                  <input
                    type="text"
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="e.g. Lobby, Kitchen, Washroom"
                    maxLength={160}
                    required
                  />
                </label>
                <label>
                  Check type
                  <select
                    value={placeFreq}
                    onChange={(e) => setPlaceFreq(e.target.value)}
                  >
                    <option value="daily">Daily check</option>
                    <option value="weekly">Weekly check</option>
                  </select>
                </label>
                <div className="om-enroll-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={savingPlace}
                  >
                    {savingPlace ? 'Saving…' : 'Add'}
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          <section className="petty-table-section">
            <h2 className="petty-section-title">Places &amp; items</h2>
            {places.length === 0 ? (
              <p className="petty-empty">
                {canManage
                  ? 'No places yet for this person. Add a place or item above.'
                  : 'No places have been assigned to you yet.'}
              </p>
            ) : (
              <div className="petty-holders">
                {places.map((row) => (
                  <Link
                    key={row.id}
                    className="petty-holder-card"
                    to={`${basePath}/place/${row.id}`}
                  >
                    <div>
                      <div className="petty-holder-name">{row.name}</div>
                      <div className="petty-holder-meta">
                        {row.check_frequency === 'weekly' ? 'Weekly' : 'Daily'}
                        {` · Last check ${formatWhen(row.last_check_at)}`}
                        {row.check_count
                          ? ` · ${row.check_count} logged`
                          : ' · No checks yet'}
                      </div>
                    </div>
                    <div className={statusClass(row.status)}>{row.status}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
