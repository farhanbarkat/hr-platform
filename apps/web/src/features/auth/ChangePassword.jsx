import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function ChangePassword() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [form, setForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.newPassword.length < 10) {
      setError('New password must be at least 10 characters.');
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    try {
      setSaving(true);
      await apiClient.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
        confirmPassword: form.confirmPassword,
      });
      await logout();
      navigate('/login', {
        replace: true,
        state: { notice: 'Password updated. Sign in with your new password.' },
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to change password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAFAFA] px-4 py-10 font-sans">
      <form onSubmit={submit} className="mx-auto w-full max-w-md space-y-5 rounded-lg border border-[#EBEBEB] bg-white p-6 shadow-sm">
        <header>
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#4D4D4D]">Security</span>
          <h1 className="text-xl font-bold text-[#171717]">Set a new password</h1>
          <p className="mt-1 text-sm text-[#4D4D4D]">
            {user?.email
              ? `Your account (${user.email}) must use a personal password before continuing.`
              : 'Your account must use a personal password before continuing.'}
          </p>
        </header>

        {error ? (
          <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 text-xs text-[#EE0000]">{error}</div>
        ) : null}

        <label className="block text-xs font-mono font-bold uppercase text-[#4D4D4D]">
          Current password
          <input
            type="password"
            required
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
            className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-sm font-sans normal-case outline-none focus:border-[#0070F3]"
          />
        </label>

        <label className="block text-xs font-mono font-bold uppercase text-[#4D4D4D]">
          New password
          <input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
            className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-sm font-sans normal-case outline-none focus:border-[#0070F3]"
          />
        </label>

        <label className="block text-xs font-mono font-bold uppercase text-[#4D4D4D]">
          Confirm new password
          <input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
            className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-sm font-sans normal-case outline-none focus:border-[#0070F3]"
          />
        </label>

        <div className="flex items-center justify-between gap-3 pt-2">
          <button type="button" onClick={logout} className="text-xs text-[#4D4D4D] underline">
            Sign out
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded bg-[#0070F3] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Update password'}
          </button>
        </div>
      </form>
    </main>
  );
}