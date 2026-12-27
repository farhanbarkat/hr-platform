import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../lib/apiClient.js';
import SeoHead from '../components/seo/SeoHead.jsx';

/**
 * Public Play Store / store listing page — opens without login.
 * Authenticated users can also delete from the mobile Profile screen.
 */
export default function DeleteAccountPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (confirmation.trim().toUpperCase() !== 'DELETE') {
      setError('Type DELETE to confirm.');
      return;
    }

    setBusy(true);
    try {
      const login = await apiClient.post('/auth/login', {
        email: email.trim().toLowerCase(),
        password,
      });
      const payload = login?.data?.data || login?.data || {};
      if (payload.requires2FA) {
        setError(
          'This account requires two-factor authentication. Sign in on the mobile app or web, then delete from Profile / Settings, or ask your company admin to help after verifying your identity.'
        );
        return;
      }

      const token = payload.accessToken || payload.token;
      if (!token) {
        setError('Account deletion could not start. Check your email and password, then try again.');
        return;
      }

      await apiClient.post(
        '/auth/delete-account',
        { confirmation: 'DELETE' },
        { headers: { Authorization: `Bearer ${token}`, 'X-OpsDeck-Client': 'web-delete-account' } }
      );
      setDone(true);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'The account could not be deleted. Sign in again and retry.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto min-h-screen max-w-xl bg-[#F6F5F1] px-5 py-10 text-[#0E1826]">
      <SeoHead path="/delete-account" />
      <p className="text-sm font-semibold tracking-[0.14em] text-[#5B6573]">OPSDECK</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight">Delete account</h1>
      <p className="mt-3 text-[15px] leading-7 text-[#2A3340]">
        This page is public and does not require a prior session. Deleting an account disables login
        immediately. Your employer may retain payroll and statutory records.
      </p>

      {done ? (
        <div className="mt-8 rounded-2xl border border-[#CDEAD3] bg-[#F0FAF2] p-5 text-[15px] leading-7">
          Your OpsDeck login has been disabled. If you still see the account in company directories,
          ask HR — employment records can remain for legal reasons.
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-4 rounded-2xl border border-[#E4E2DC] bg-white p-5">
          <label className="block text-sm font-semibold">
            Work email
            <input
              className="mt-2 w-full rounded-xl border border-[#E4E2DC] bg-[#F6F5F1] px-3 py-3 text-[15px]"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Password
            <input
              className="mt-2 w-full rounded-xl border border-[#E4E2DC] bg-[#F6F5F1] px-3 py-3 text-[15px]"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Type DELETE to confirm
            <input
              className="mt-2 w-full rounded-xl border border-[#E4E2DC] bg-[#F6F5F1] px-3 py-3 text-[15px] uppercase"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder="DELETE"
              required
            />
          </label>
          {error ? (
            <p className="rounded-xl border border-[#F0C7C7] bg-[#FFF5F5] px-3 py-3 text-sm text-[#B42318]">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#B42318] px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy ? 'Deleting…' : 'Delete my account'}
          </button>
        </form>
      )}

      <div className="mt-10 flex flex-wrap gap-4 text-sm font-semibold">
        <Link className="text-[#2F6FED]" to="/privacy">Privacy policy</Link>
        <Link className="text-[#2F6FED]" to="/login">Sign in</Link>
        <Link className="text-[#2F6FED]" to="/">Home</Link>
      </div>
    </main>
  );
}
