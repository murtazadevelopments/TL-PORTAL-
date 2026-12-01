import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import api from '../../api/client';
import '../petty-cash/PettyCashDashboard.css';
import './OfficeMaintenance.css';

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
  return 'om-status';
}

export default function OfficeMaintenancePlace({
  placeId,
  backTo = '/office-maintenance',
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [place, setPlace] = useState(null);
  const [checks, setChecks] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [meta, setMeta] = useState({ today: '', week_start: '', week_end: '' });
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const captureId = useId();
  const uploadId = useId();
  const captureRef = useRef(null);
  const uploadRef = useRef(null);

  function pickPhoto(file) {
    setPhoto(file || null);
    setError('');
  }

  function clearPhotoInputs() {
    if (captureRef.current) captureRef.current.value = '';
    if (uploadRef.current) uploadRef.current.value = '';
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(`/api/office-maintenance/places/${placeId}`);
      setPlace(data.place || null);
      setChecks(Array.isArray(data.checks) ? data.checks : []);
      setCanManage(Boolean(data.can_manage));
      setMeta({
        today: data.today || '',
        week_start: data.week_start || '',
        week_end: data.week_end || '',
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load place.');
      setPlace(null);
      setChecks([]);
    } finally {
      setLoading(false);
    }
  }, [placeId]);

  useEffect(() => {
    load();
  }, [load]);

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

  async function handleLogCheck(e) {
    e.preventDefault();
    if (!photo) {
      setError('Photo is required for a cleanliness check.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const body = new FormData();
      body.append('photo', photo);
      if (notes.trim()) body.append('notes', notes.trim());
      const { data } = await api.post(
        `/api/office-maintenance/places/${placeId}/checks`,
        body
      );
      setSuccess(data.message || 'Check saved.');
      setNotes('');
      setPhoto(null);
      clearPhotoInputs();
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save check.');
    } finally {
      setSaving(false);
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

  const personBack =
    place?.owner_user_id != null
      ? `${backTo}/${place.owner_user_id}`
      : backTo;

  return (
    <div className="petty-page">
      <p className="petty-sub">
        <Link to={personBack}>← Back to person dashboard</Link>
      </p>
      <h1>{place?.name || 'Place / item'}</h1>
      <p className="petty-sub">Cleanliness check for this place or item</p>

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
              ? `Weekly window ${meta.week_start || '—'} → ${meta.week_end || '—'}. No check this week = Missed.`
              : `Daily check for ${meta.today || 'today'}. No check today = Missed.`}
          </p>

          {canManage ? (
            <div className="om-freq-box">
              <label>
                Name
                <input
                  type="text"
                  defaultValue={place.name}
                  key={`name-${place.id}-${place.name}`}
                  disabled={savingMeta}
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
                  disabled={savingMeta}
                  onChange={(e) => handleUpdate({ check_frequency: e.target.value })}
                >
                  <option value="daily">Daily check</option>
                  <option value="weekly">Weekly check</option>
                </select>
              </label>
            </div>
          ) : null}

          <section className="petty-fund-section">
            <h2 className="petty-section-title">Log cleanliness check</h2>
            <form className="petty-form om-check-form" onSubmit={handleLogCheck}>
              <div className="om-photo-field">
                <span className="om-photo-label">Photo *</span>
                <div className="om-photo-actions">
                  <label htmlFor={captureId} className="btn btn-ghost om-photo-btn">
                    Capture
                  </label>
                  <label htmlFor={uploadId} className="btn btn-ghost om-photo-btn">
                    Upload
                  </label>
                  <input
                    id={captureId}
                    ref={captureRef}
                    className="om-photo-input"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => pickPhoto(e.target.files?.[0] || null)}
                  />
                  <input
                    id={uploadId}
                    ref={uploadRef}
                    className="om-photo-input"
                    type="file"
                    accept="image/*"
                    onChange={(e) => pickPhoto(e.target.files?.[0] || null)}
                  />
                </div>
                <span className="om-photo-hint">
                  {photo
                    ? photo.name
                    : 'On mobile: Capture opens the camera. Upload picks from gallery.'}
                </span>
                {photo ? (
                  <button
                    type="button"
                    className="btn btn-ghost om-photo-clear"
                    onClick={() => {
                      setPhoto(null);
                      clearPhotoInputs();
                    }}
                  >
                    Clear photo
                  </button>
                ) : null}
              </div>
              <label>
                Notes
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={1000}
                  placeholder="Optional"
                />
              </label>
              <div className="petty-form-actions">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save check'}
                </button>
              </div>
            </form>
          </section>

          <section className="petty-fund-section">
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
