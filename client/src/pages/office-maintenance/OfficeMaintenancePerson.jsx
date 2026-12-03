import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import api from '../../api/client';
import { useAuthUser } from '../../context/AuthUserContext';
import '../petty-cash/PettyCashDashboard.css';
import './OfficeMaintenance.css';
import { forceOmSecurityLogout } from './omSecurity';

function statusClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'checked') return 'om-status om-status-ok';
  if (s === 'missed') return 'om-status om-status-missed';
  return 'om-status';
}

export default function OfficeMaintenancePerson({
  userId,
  backTo = '/office-maintenance',
  basePath = '/office-maintenance',
  hideBack = false,
}) {
  const { user, logout } = useAuthUser();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [assignee, setAssignee] = useState(null);
  const [places, setPlaces] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [meta, setMeta] = useState({ today: '', week_start: '', week_end: '' });
  const [placeName, setPlaceName] = useState('');
  const [placeFreq, setPlaceFreq] = useState('daily');
  const [savingPlace, setSavingPlace] = useState(false);
  const [deletingPlaceId, setDeletingPlaceId] = useState(null);
  const [tab, setTab] = useState('daily');

  const [checkPlace, setCheckPlace] = useState(null);
  const [checkNotes, setCheckNotes] = useState('');
  const [checkPhoto, setCheckPhoto] = useState(null);
  const [checkError, setCheckError] = useState('');
  const [savingCheck, setSavingCheck] = useState(false);
  const [renamePlace, setRenamePlace] = useState(null);
  const [renameName, setRenameName] = useState('');
  const [renameError, setRenameError] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const captureId = useId();
  const uploadId = useId();
  const captureRef = useRef(null);
  const uploadRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [personRes, placesRes] = await Promise.all([
        api.get(`/api/office-maintenance/assignees/${userId}`),
        api.get(`/api/office-maintenance/assignees/${userId}/places`),
      ]);
      const manage = Boolean(
        personRes.data.can_manage || placesRes.data.can_manage
      );
      if (
        user?.id != null &&
        Number(user.id) !== Number(userId) &&
        !manage
      ) {
        forceOmSecurityLogout({ logout });
        return;
      }
      setAssignee(personRes.data.assignee || null);
      setPlaces(Array.isArray(placesRes.data.places) ? placesRes.data.places : []);
      setCanManage(manage);
      setMeta({
        today: placesRes.data.today || personRes.data.today || '',
        week_start: placesRes.data.week_start || personRes.data.week_start || '',
        week_end: placesRes.data.week_end || personRes.data.week_end || '',
      });
    } catch (err) {
      if (err.response?.status === 403 || err.response?.status === 401) {
        forceOmSecurityLogout({ logout });
        return;
      }
      setError(err.response?.data?.message || 'Failed to load dashboard.');
      setAssignee(null);
      setPlaces([]);
    } finally {
      setLoading(false);
    }
  }, [userId, user?.id, logout]);

  useEffect(() => {
    load();
  }, [load]);

  const dailyPlaces = useMemo(
    () => places.filter((p) => p.check_frequency !== 'weekly'),
    [places]
  );
  const weeklyPlaces = useMemo(
    () => places.filter((p) => p.check_frequency === 'weekly'),
    [places]
  );
  const visiblePlaces = tab === 'weekly' ? weeklyPlaces : dailyPlaces;

  function clearCheckPhotoInputs() {
    if (captureRef.current) captureRef.current.value = '';
    if (uploadRef.current) uploadRef.current.value = '';
  }

  function openCheckModal(place) {
    if (!place?.id) return;
    setCheckPlace(place);
    setCheckNotes('');
    setCheckPhoto(null);
    setCheckError('');
    clearCheckPhotoInputs();
  }

  function closeCheckModal() {
    if (savingCheck) return;
    setCheckPlace(null);
    setCheckNotes('');
    setCheckPhoto(null);
    setCheckError('');
    clearCheckPhotoInputs();
  }

  function pickCheckPhoto(file) {
    setCheckPhoto(file || null);
    setCheckError('');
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
      const nextTab = placeFreq === 'weekly' ? 'weekly' : 'daily';
      setPlaceName('');
      setTab(nextTab);
      setPlaceFreq(nextTab);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add place.');
    } finally {
      setSavingPlace(false);
    }
  }

  function openRenameModal(place) {
    if (!canManage || !place?.id) return;
    setRenamePlace(place);
    setRenameName(String(place.name || '').trim());
    setRenameError('');
  }

  function closeRenameModal() {
    if (savingRename) return;
    setRenamePlace(null);
    setRenameName('');
    setRenameError('');
  }

  async function handleRenamePlace(e) {
    e.preventDefault();
    if (!canManage || !renamePlace?.id) return;
    const name = renameName.trim();
    if (!name) {
      setRenameError('Enter a place or item name.');
      return;
    }
    if (name === String(renamePlace.name || '').trim()) {
      closeRenameModal();
      return;
    }
    setSavingRename(true);
    setRenameError('');
    setError('');
    setSuccess('');
    try {
      const { data } = await api.patch(
        `/api/office-maintenance/places/${renamePlace.id}`,
        { name }
      );
      setSuccess(data.message || `Renamed to “${name}”.`);
      setRenamePlace(null);
      setRenameName('');
      await load();
    } catch (err) {
      setRenameError(err.response?.data?.message || 'Could not rename place.');
    } finally {
      setSavingRename(false);
    }
  }

  async function handleDeletePlace(place) {
    if (!canManage || !place?.id || deletingPlaceId != null) return;
    const label = place.name || 'this place';
    if (
      !window.confirm(
        `Delete “${label}”? All check history and photos for it will be removed.`
      )
    ) {
      return;
    }
    setDeletingPlaceId(place.id);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.delete(
        `/api/office-maintenance/places/${place.id}`
      );
      setSuccess(data.message || 'Place deleted.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not delete place.');
    } finally {
      setDeletingPlaceId(null);
    }
  }

  async function handleSaveCheck(e) {
    e.preventDefault();
    if (!checkPlace?.id) return;
    if (!checkPhoto) {
      setCheckError('Photo is required for a cleanliness check.');
      return;
    }
    setSavingCheck(true);
    setCheckError('');
    try {
      const body = new FormData();
      body.append('photo', checkPhoto);
      if (checkNotes.trim()) body.append('notes', checkNotes.trim());
      const { data } = await api.post(
        `/api/office-maintenance/places/${checkPlace.id}/checks`,
        body
      );
      setSuccess(data.message || `Check saved for ${checkPlace.name}.`);
      setCheckPlace(null);
      setCheckNotes('');
      setCheckPhoto(null);
      clearCheckPhotoInputs();
      await load();
    } catch (err) {
      setCheckError(err.response?.data?.message || 'Could not save check.');
    } finally {
      setSavingCheck(false);
    }
  }

  return (
    <div className="petty-page">
      {hideBack ? null : (
        <p className="petty-sub">
          <Link to={backTo}>← All office maintenance</Link>
        </p>
      )}
      <h1>{assignee?.name || 'Office maintenance'}</h1>
      <p className="petty-sub">
        Places &amp; items for this person
        {assignee?.branch ? ` · ${assignee.branch}` : ''}
        {assignee?.employee_id ? ` · ID ${assignee.employee_id}` : ''}
        {meta.today ? ` · Today (Karachi): ${meta.today}` : ''}
      </p>

      {error ? <p className="error">{error}</p> : null}
      {success ? <p className="om-success">{success}</p> : null}

      {loading ? (
        <p className="petty-empty">Loading…</p>
      ) : !assignee ? (
        <p className="petty-empty">Employee not found.</p>
      ) : (
        <>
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

          <div className="om-check-tabs" role="tablist" aria-label="Check frequency">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'daily'}
              className={`om-check-tab${tab === 'daily' ? ' is-active' : ''}`}
              onClick={() => setTab('daily')}
            >
              Daily Checks
              <span className="om-check-tab-count">{dailyPlaces.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'weekly'}
              className={`om-check-tab${tab === 'weekly' ? ' is-active' : ''}`}
              onClick={() => setTab('weekly')}
            >
              Weekly Checks
              <span className="om-check-tab-count">{weeklyPlaces.length}</span>
            </button>
          </div>

          <p className="petty-formula">
            {tab === 'weekly'
              ? `This week ${meta.week_start || '—'} → ${meta.week_end || '—'} (Asia/Karachi). One photo check in the week = Checked; otherwise Missed.`
              : `Today ${meta.today || '—'} (Asia/Karachi). Photo check today = Checked; otherwise Missed.`}
          </p>

          <section className="petty-table-section">
            <h2 className="petty-section-title">
              {tab === 'weekly' ? 'Weekly places & items' : 'Daily places & items'}
            </h2>
            {visiblePlaces.length === 0 ? (
              <p className="petty-empty">
                {canManage
                  ? `No ${tab} places yet. Add one above.`
                  : `No ${tab} places assigned yet.`}
              </p>
            ) : (
              <div className="petty-holders">
                {visiblePlaces.map((row) => (
                  <div key={row.id} className="petty-holder-card om-place-card">
                    <div className="om-place-card-main">
                      <div>
                        <div className="petty-holder-name">{row.name}</div>
                        <div className="petty-holder-meta">
                          {row.period_label
                            ? `Period ${row.period_label}`
                            : tab === 'weekly'
                              ? 'This week'
                              : 'Today'}
                        </div>
                      </div>
                      <div className={statusClass(row.status)}>{row.status}</div>
                    </div>
                    <div className="om-place-card-actions">
                      {String(row.status || '').toLowerCase() !== 'checked' ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => openCheckModal(row)}
                        >
                          Check
                        </button>
                      ) : null}
                      <Link
                        className="btn btn-ghost"
                        to={
                          row.ref
                            ? `${basePath}/item/${encodeURIComponent(row.ref)}`
                            : basePath
                        }
                      >
                        View detail
                      </Link>
                      {canManage ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => openRenameModal(row)}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost om-delete-btn"
                            disabled={deletingPlaceId === row.id}
                            onClick={() => handleDeletePlace(row)}
                          >
                            {deletingPlaceId === row.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {renamePlace ? (
        <div
          className="petty-modal-backdrop"
          onClick={closeRenameModal}
          role="presentation"
        >
          <div
            className="petty-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="om-rename-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="petty-modal-header">
              <h2 id="om-rename-modal-title">Rename place</h2>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={closeRenameModal}
                disabled={savingRename}
              >
                Close
              </button>
            </div>
            {renameError ? <p className="error">{renameError}</p> : null}
            <form
              className="petty-form petty-form-modal"
              onSubmit={handleRenamePlace}
            >
              <label>
                Name
                <input
                  type="text"
                  value={renameName}
                  onChange={(e) => setRenameName(e.target.value)}
                  maxLength={160}
                  required
                  autoFocus
                  placeholder="Place or item name"
                />
              </label>
              <div className="petty-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeRenameModal}
                  disabled={savingRename}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingRename}
                >
                  {savingRename ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {checkPlace ? (
        <div
          className="petty-modal-backdrop"
          onClick={closeCheckModal}
          role="presentation"
        >
          <div
            className="petty-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="om-check-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="petty-modal-header">
              <h2 id="om-check-modal-title">
                Log check · {checkPlace.name || 'Place'}
              </h2>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={closeCheckModal}
                disabled={savingCheck}
              >
                Close
              </button>
            </div>
            {checkError ? <p className="error">{checkError}</p> : null}
            <form className="petty-form petty-form-modal om-check-form" onSubmit={handleSaveCheck}>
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
                    onChange={(e) => pickCheckPhoto(e.target.files?.[0] || null)}
                  />
                  <input
                    id={uploadId}
                    ref={uploadRef}
                    className="om-photo-input"
                    type="file"
                    accept="image/*"
                    onChange={(e) => pickCheckPhoto(e.target.files?.[0] || null)}
                  />
                </div>
                <span className="om-photo-hint">
                  {checkPhoto
                    ? checkPhoto.name
                    : 'On mobile: Capture opens the camera. Upload picks from gallery.'}
                </span>
                {checkPhoto ? (
                  <button
                    type="button"
                    className="btn btn-ghost om-photo-clear"
                    onClick={() => {
                      setCheckPhoto(null);
                      clearCheckPhotoInputs();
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
                  value={checkNotes}
                  onChange={(e) => setCheckNotes(e.target.value)}
                  maxLength={1000}
                  placeholder="Optional"
                />
              </label>
              <div className="petty-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeCheckModal}
                  disabled={savingCheck}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingCheck}>
                  {savingCheck ? 'Saving…' : 'Save check'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
