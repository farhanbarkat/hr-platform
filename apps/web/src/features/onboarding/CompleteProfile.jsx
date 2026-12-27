import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth, resolveHomeRoute } from '../../context/AuthContext.jsx';
import ProfileForm from './ProfileForm.jsx';
import { fieldErrorsFrom, mergeProfile } from './profileFormUtils.js';

/**
 * Shown to signed-in staff whose employee profile is still incomplete
 * (e.g. accounts created before activation required a profile).
 */
export default function CompleteProfile() {
  const navigate = useNavigate();
  const { user, refreshUser, logout } = useAuth();
  const [data, setData] = useState(null);
  const [profile, setProfile] = useState(mergeProfile());
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient
      .get('/employees/me/complete-profile')
      .then((res) => {
        if (!active) return;
        setData(res.data?.data);
        setProfile(mergeProfile(res.data?.data?.profile));
      })
      .catch((err) => {
        if (active) setFormError(err.response?.data?.message || 'Your profile could not be loaded. Refresh the page and try again.');
      });
    return () => {
      active = false;
    };
  }, []);

  const role = String(user?.role || '').toUpperCase();
  if (user && (user.profileComplete !== false || ['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(role))) {
    return <Navigate to={resolveHomeRoute(user)} replace />;
  }

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError('');
    try {
      await apiClient.put('/employees/me/complete-profile', { profile });
      const fresh = await refreshUser();
      navigate(resolveHomeRoute(fresh || { ...user, profileComplete: true }), { replace: true });
    } catch (err) {
      setErrors(fieldErrorsFrom(err));
      setFormError(err.response?.data?.message || 'Your profile could not be saved. Check the details and try again.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="auth-screen min-h-screen bg-[#F4F7FB] px-4 py-10">
      <form onSubmit={submit} className="mx-auto w-full max-w-3xl space-y-6" noValidate>
        <header className="flex items-start justify-between gap-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#475467]">One more step</span>
            <h1 className="text-2xl font-bold text-[#101828]">Complete your employee profile</h1>
            <p className="text-sm text-[#475467]">
              {data?.company?.name || 'Your company'} needs these details for attendance, payroll and emergencies before you continue.
            </p>
          </div>
          <button type="button" onClick={logout} className="text-xs font-semibold text-[#475467] underline">
            Sign out
          </button>
        </header>

        {data?.job && (
          <div className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 text-sm sm:grid-cols-3">
            <div><span className="block text-[10px] font-mono uppercase text-[#666666]">Employee ID</span>{data.job.employeeCode || '—'}</div>
            <div><span className="block text-[10px] font-mono uppercase text-[#666666]">Designation</span>{data.job.designation || '—'}</div>
            <div><span className="block text-[10px] font-mono uppercase text-[#666666]">Department</span>{data.job.department || '—'}</div>
          </div>
        )}

        {formError && (
          <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{formError}</div>
        )}

        <div className="rounded-lg border border-[#E4E7EC] bg-white p-5">
          <ProfileForm value={profile} onChange={setProfile} errors={errors} country={data?.company?.country} />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || !data}
            className="rounded bg-[#101828] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save & go to my dashboard'}
          </button>
        </div>
      </form>
    </main>
  );
}
