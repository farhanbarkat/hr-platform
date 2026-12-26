import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { brandSrc } from '../../lib/brandSrc.js';
import { useAuth } from '../../context/AuthContext.jsx';
import ProfileForm from '../onboarding/ProfileForm.jsx';
import { fieldErrorsFrom, mergeProfile } from '../onboarding/profileFormUtils.js';

const ROLE_LABELS = {
  HR: 'HR',
  MANAGER: 'Manager',
  HELPDESK: 'Helpdesk',
  EMPLOYEE: 'Employee',
};

export default function AcceptInvite() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login } = useAuth();
  const token = params.get('token');

  const [invite, setInvite] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [profile, setProfile] = useState(mergeProfile());
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    apiClient
      .post('/auth/invite/details', { token })
      .then((res) => {
        if (!active) return;
        const data = res.data?.data;
        setInvite(data);
        setProfile(mergeProfile(data?.profile));
      })
      .catch((err) => {
        if (active) setLoadError(err.response?.data?.message || 'This invite link is invalid or has expired.');
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (!token) return <Navigate to="/login" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setFormError('');
    const nextErrors = {};
    if (password.length < 10) nextErrors.password = 'Password must be at least 10 characters.';
    if (password !== confirmation) nextErrors.confirmation = 'Passwords do not match.';
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      await apiClient.post('/auth/invite/accept', { token, password, profile });
    } catch (err) {
      setErrors(fieldErrorsFrom(err));
      setFormError(err.response?.data?.message || 'We could not activate your account. Please try again.');
      setSubmitting(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Account is active: sign in straight away (2FA roles finish on the login screen).
    try {
      const result = await login(invite.email, password);
      if (result?.requires2FA) {
        navigate('/login', {
          replace: true,
          state: { email: invite.email, notice: 'Your account is active. Finish signing in with two-factor authentication.' },
        });
        return;
      }
      navigate(result?.homeRoute || '/', { replace: true });
    } catch {
      navigate('/login', {
        replace: true,
        state: { email: invite.email, notice: 'Your account is active. Please sign in.' },
      });
    }
  };

  if (loadError) {
    return (
      <main className="auth-screen flex min-h-screen items-center justify-center bg-[#F4F7FB] p-6">
        <div className="w-full max-w-md space-y-3 rounded-lg border border-[#E4E7EC] bg-white p-6 text-center">
          <h1 className="text-lg font-semibold text-[#101828]">Invite link not valid</h1>
          <p className="text-sm text-[#475467]">{loadError}</p>
          <a href="/login" className="inline-block text-sm text-[#1570EF] underline">Go to sign in</a>
        </div>
      </main>
    );
  }

  if (!invite) {
    return (
      <main className="auth-screen flex min-h-screen items-center justify-center bg-[#F4F7FB] text-sm text-[#475467]">
        Checking your invite...
      </main>
    );
  }

  return (
    <main className="auth-screen min-h-screen bg-[#F4F7FB] px-4 py-10">
      <form onSubmit={submit} className="mx-auto w-full max-w-3xl space-y-6" noValidate>
        <header className="flex items-center gap-4">
          {invite.company?.logo && (
            <img src={brandSrc(invite.company.logo, invite.company._id)} alt="" className="h-12 w-12 rounded border border-[#E4E7EC] object-contain bg-white" />
          )}
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#475467]">Account activation</span>
            <h1 className="text-2xl font-bold text-[#101828]">Welcome to {invite.company?.name || 'OpsDeck'}</h1>
            <p className="text-sm text-[#475467]">
              Complete your profile and set a password to activate your account. This takes about two minutes.
            </p>
          </div>
        </header>

        <div className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 text-sm sm:grid-cols-4">
          <div><span className="block text-[10px] font-mono uppercase text-[#666666]">Email</span>{invite.email}</div>
          <div><span className="block text-[10px] font-mono uppercase text-[#666666]">Role</span>{ROLE_LABELS[invite.role] || invite.role}</div>
          <div><span className="block text-[10px] font-mono uppercase text-[#666666]">Designation</span>{invite.job?.designation || '—'}</div>
          <div><span className="block text-[10px] font-mono uppercase text-[#666666]">Department</span>{invite.job?.department || '—'}</div>
        </div>

        {formError && (
          <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{formError}</div>
        )}

        <div className="rounded-lg border border-[#E4E7EC] bg-white p-5">
          <ProfileForm value={profile} onChange={setProfile} errors={errors} country={invite.company?.country} />
        </div>

        <fieldset className="space-y-3 rounded-lg border border-[#E4E7EC] bg-white p-5">
          <legend className="px-1 text-sm font-bold text-[#101828]">Set your password</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-[#101828]">
              Password <span className="text-red-600">*</span>
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={`mt-1 w-full rounded border p-2 text-sm ${errors.password ? 'border-red-400 bg-red-50' : 'border-[#E4E7EC]'}`}
              />
              <span className={`mt-1 block text-[11px] font-normal ${errors.password ? 'text-red-700' : 'text-[#666666]'}`}>
                {errors.password || 'At least 10 characters.'}
              </span>
            </label>
            <label className="block text-xs font-semibold text-[#101828]">
              Confirm password <span className="text-red-600">*</span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                className={`mt-1 w-full rounded border p-2 text-sm ${errors.confirmation ? 'border-red-400 bg-red-50' : 'border-[#E4E7EC]'}`}
              />
              {errors.confirmation && <span className="mt-1 block text-[11px] font-normal text-red-700">{errors.confirmation}</span>}
            </label>
          </div>
        </fieldset>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-[#101828] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {submitting ? 'Activating...' : 'Activate account & continue'}
          </button>
        </div>
      </form>
    </main>
  );
}
