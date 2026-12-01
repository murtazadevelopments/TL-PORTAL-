import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import api from '../api/client';
import Navbar from '../components/Navbar';
import PasswordInput from '../components/PasswordInput';
import SignupWelcomeModal from '../components/SignupWelcomeModal';
import logo from '../assets/logo.webp';
import { useFlashSuccess } from '../utils/successPopup';
import {
  CNIC_FORMAT_HINT,
  CNIC_INVALID_MESSAGE,
  formatCnic,
  normalizeCnicForSubmit,
} from '../utils/cnicFormat';
import { clearSignedIn } from '../utils/session';
import {
  CONTACT_FORMAT_HINT,
  CONTACT_INVALID_MESSAGE,
  formatContactNumber,
  normalizeContactForSubmit,
} from '../utils/contactFormat';

const LAST_JOB_OPTIONS = [
  { value: 'still_employed', label: 'Still employed elsewhere' },
  { value: 'resigned', label: 'Resigned' },
  { value: 'terminated', label: 'Terminated' },
  { value: 'fresh_graduate', label: 'Fresh graduate' },
  { value: 'other', label: 'Other' },
];

const EMPLOYMENT_TYPE_OPTIONS = [
  { value: 'onsite', label: 'Onsite' },
  { value: 'remote', label: 'Remote' },
];

const INITIAL = {
  username: '',
  name: '',
  email: '',
  password: '',
  contact_number: '',
  address: '',
  date_of_birth: '',
  cnic_number: '',
  education: '',
  last_job_status: '',
  employment_type: '',
  team: '',
  bank_name: '',
  account_title: '',
  account_number: '',
  iban: '',
};

function todayISODate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function LabelText({ children, required: isRequired }) {
  return (
    <span>
      {children}
      {isRequired ? (
        <span className="req-mark" aria-hidden="true">
          *
        </span>
      ) : null}
    </span>
  );
}

const USERNAME_REGEX = /^[a-z0-9._]+$/;

function SignUp() {
  const navigate = useNavigate();
  const goToSignIn = useCallback(() => navigate('/'), [navigate]);
  const [form, setForm] = useState(INITIAL);
  const [files, setFiles] = useState({
    cnic_front: null,
    cnic_back: null,
    cv: null,
    profile_picture: null,
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useFlashSuccess(success);
  const [loading, setLoading] = useState(false);

  function handleChange(e) {
    const { name, value } = e.target;
    if (name === 'cnic_number') {
      setForm((prev) => ({
        ...prev,
        cnic_number: formatCnic(value),
      }));
      return;
    }
    if (name === 'contact_number') {
      setForm((prev) => ({
        ...prev,
        contact_number: formatContactNumber(value),
      }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      [name]: name === 'username' ? value.toLowerCase() : value,
    }));
  }

  function handleFileChange(e) {
    const { name, files: list } = e.target;
    setFiles((prev) => ({ ...prev, [name]: list?.[0] || null }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const normalizedUsername = form.username.trim().toLowerCase();
    if (
      normalizedUsername.length < 3 ||
      normalizedUsername.length > 30 ||
      !USERNAME_REGEX.test(normalizedUsername)
    ) {
      setError(
        'Username must be 3–30 characters and use lowercase letters, numbers, dots, and underscores only.'
      );
      return;
    }

    if (!form.date_of_birth) {
      setError('Date of birth is required.');
      return;
    }

    const normalizedContact = normalizeContactForSubmit(form.contact_number);
    if (!normalizedContact) {
      setError(CONTACT_INVALID_MESSAGE);
      return;
    }

    const normalizedCnic = normalizeCnicForSubmit(form.cnic_number);
    if (!normalizedCnic) {
      setError(CNIC_INVALID_MESSAGE);
      return;
    }

    if (!files.profile_picture) {
      setError('Please upload a profile picture.');
      return;
    }

    setLoading(true);

    try {
      const body = new FormData();
      Object.entries({
        ...form,
        username: normalizedUsername,
        contact_number: normalizedContact,
        cnic_number: normalizedCnic,
      }).forEach(([key, value]) => {
        if (value !== '' && value != null) body.append(key, value);
      });
      if (files.cnic_front) body.append('cnic_front', files.cnic_front);
      if (files.cnic_back) body.append('cnic_back', files.cnic_back);
      if (files.cv) body.append('cv', files.cv);
      body.append('profile_picture', files.profile_picture);

      const { data } = await api.post('/api/auth/signup', body);

      clearSignedIn();
      setSuccess(data.message || 'Account created.');
    } catch (err) {
      const status = err.response?.status;
      if (status === 409) setError('account already exists');
      else if (err.response?.data?.message) setError(err.response.data.message);
      else if (status === 503 || !err.response)
        setError('Check your internet connection.');
      else setError('Unable to create account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page">
      <Navbar />
      <main className="card wide">
        <div className="brand-hero">
          <img src={logo} alt="Textured Lab Portal" width={200} height={200} />
          <p className="brand-name">Textured Lab Portal</p>
        </div>

        <h1>Join the lab</h1>
        <p className="muted">Create your employee account and upload documents</p>

        <form onSubmit={handleSubmit} className="form" encType="multipart/form-data">
          <label>
            <LabelText required>Username</LabelText>
            <input
              type="text"
              name="username"
              value={form.username}
              onChange={handleChange}
              required
              autoComplete="username"
              minLength={3}
              maxLength={30}
              pattern="[a-z0-9._]+"
              title="lowercase letters, numbers, dots, and underscores only"
              data-input-kind="username"
            />
            <span className="field-hint">
              lowercase letters, numbers, dots, and underscores only
            </span>
          </label>

          <label>
            <LabelText required>Name</LabelText>
            <input
              type="text"
              name="name"
              value={form.name}
              onChange={handleChange}
              required
              data-input-kind="text"
            />
          </label>

          <label>
            <LabelText required>Email</LabelText>
            <input
              type="email"
              name="email"
              value={form.email}
              onChange={handleChange}
              required
              autoComplete="email"
              data-input-kind="email"
            />
          </label>

          <PasswordInput
            name="password"
            value={form.password}
            onChange={handleChange}
            required
            requiredMark
            minLength={6}
            autoComplete="new-password"
          />

          <label>
            <LabelText required>Contact number</LabelText>
            <input
              type="tel"
              name="contact_number"
              value={form.contact_number}
              onChange={handleChange}
              required
              inputMode="numeric"
              data-input-kind="contact"
              maxLength={12}
              minLength={12}
              pattern="03\d{2}-\d{7}"
              title={CONTACT_INVALID_MESSAGE}
              placeholder={CONTACT_FORMAT_HINT}
              autoComplete="tel"
            />
            <span className="field-hint">{CONTACT_FORMAT_HINT}</span>
          </label>

          <label>
            <LabelText required>Address</LabelText>
            <input
              type="text"
              name="address"
              value={form.address}
              onChange={handleChange}
              required
            />
          </label>

          <label>
            <LabelText required>Date of birth</LabelText>
            <input
              type="date"
              name="date_of_birth"
              value={form.date_of_birth}
              onChange={handleChange}
              required
              max={todayISODate()}
            />
          </label>

          <label>
            <LabelText required>Education</LabelText>
            <input
              type="text"
              name="education"
              value={form.education}
              onChange={handleChange}
              required
              placeholder="e.g. Bachelors in Computer Science"
            />
          </label>

          <label>
            <LabelText required>Last job status</LabelText>
            <select
              name="last_job_status"
              value={form.last_job_status}
              onChange={handleChange}
              required
            >
              <option value="">Select status</option>
              {LAST_JOB_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            <LabelText required>Team</LabelText>
            <input
              type="text"
              name="team"
              value={form.team}
              onChange={handleChange}
              required
              maxLength={120}
              placeholder="e.g. Production"
              autoComplete="organization-title"
            />
          </label>

          <label>
            <LabelText required>Employment type</LabelText>
            <select
              name="employment_type"
              value={form.employment_type}
              onChange={handleChange}
              required
            >
              <option value="">Select type</option>
              {EMPLOYMENT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <h2>Banking details</h2>
          <div className="grid-2">
            <label>
              <LabelText required>Bank name</LabelText>
              <input
                type="text"
                name="bank_name"
                value={form.bank_name}
                onChange={handleChange}
                required
                data-input-kind="text"
              />
            </label>
            <label>
              <LabelText required>Account title</LabelText>
              <input
                type="text"
                name="account_title"
                value={form.account_title}
                onChange={handleChange}
                required
                data-input-kind="text"
              />
            </label>
          </div>
          <div className="grid-2">
            <label>
              <LabelText required>Account number</LabelText>
              <input
                type="text"
                name="account_number"
                value={form.account_number}
                onChange={handleChange}
                required
                inputMode="numeric"
                data-input-kind="integer"
              />
            </label>
            <label>
              <LabelText required>IBAN</LabelText>
              <input type="text" name="iban" value={form.iban} onChange={handleChange} required />
            </label>
          </div>

          <label>
            <LabelText required>CNIC number</LabelText>
            <input
              type="text"
              name="cnic_number"
              value={form.cnic_number}
              onChange={handleChange}
              required
              inputMode="numeric"
              data-input-kind="cnic"
              maxLength={15}
              minLength={15}
              pattern="\d{5}-\d{7}-\d"
              title={CNIC_INVALID_MESSAGE}
              placeholder={CNIC_FORMAT_HINT}
              autoComplete="off"
            />
            <span className="field-hint">{CNIC_FORMAT_HINT}</span>
          </label>

          <div className="grid-2">
            <label>
              CNIC front (optional)
              <input
                type="file"
                name="cnic_front"
                accept="image/*"
                onChange={handleFileChange}
              />
            </label>
            <label>
              CNIC back (optional)
              <input
                type="file"
                name="cnic_back"
                accept="image/*"
                onChange={handleFileChange}
              />
            </label>
          </div>

          <div className="grid-2">
            <label>
              CV (PDF, optional)
              <input
                type="file"
                name="cv"
                accept=".pdf,application/pdf"
                onChange={handleFileChange}
              />
            </label>
            <div className="photo-picker">
              <LabelText required>Profile picture</LabelText>
              <div className="photo-picker-actions">
                <label className="btn btn-ghost photo-picker-btn">
                  Take photo
                  <input
                    type="file"
                    name="profile_picture"
                    accept="image/*"
                    capture="user"
                    onChange={handleFileChange}
                  />
                </label>
                <label className="btn btn-ghost photo-picker-btn">
                  Upload
                  <input
                    type="file"
                    name="profile_picture"
                    accept="image/*"
                    onChange={handleFileChange}
                  />
                </label>
              </div>
              <span className="field-hint">
                {files.profile_picture
                  ? files.profile_picture.name
                  : 'Take a photo or upload from your device'}
              </span>
            </div>
          </div>

          {error && <p className="error">{error}</p>}

          <button type="submit" className="btn btn-primary" disabled={loading || Boolean(success)}>
            {loading ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="muted center">
          Already registered? <Link to="/">Sign in</Link>
        </p>
      </main>
      {success ? (
        <SignupWelcomeModal name={form.name} onContinue={goToSignIn} />
      ) : null}
    </div>
  );
}

export default SignUp;
