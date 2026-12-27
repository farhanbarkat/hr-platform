import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import authService from '../../services/authService.js';

const shellCopy = {
  request: {
    title: 'Recover your account',
    description: 'Enter your work email and we will send a secure reset link.',
  },
  reset: {
    title: 'Create a new password',
    description: 'Choose a strong password for your employee or administrator account.',
  },
};

export default function PasswordRecoveryScreen({ mode = 'request' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const resetToken = useMemo(() => searchParams.get('token') || '', [searchParams]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [status, setStatus] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const copy = shellCopy[mode] || shellCopy.request;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setStatus(null);

    if (mode === 'reset' && !resetToken) {
      setErrorMessage('This reset link is missing its security token.');
      return;
    }
    if (mode === 'reset' && password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    if (mode === 'reset' && password.length < 10) {
      setErrorMessage('Password must be at least 10 characters.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'request') {
        await authService.requestPasswordReset(email);
        setStatus('If an active account matches that email, a reset link has been sent.');
        setEmail('');
      } else {
        await authService.resetPassword(resetToken, password);
        navigate('/login', {
          replace: true,
          state: { passwordReset: true },
        });
      }
    } catch (error) {
      setErrorMessage(
        error.response?.data?.message ||
        error.message ||
        'The password could not be reset. Request a new reset link and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-screen flex min-h-screen w-screen items-center justify-center bg-[#F4F7FB] p-4 font-sans text-[#101828]">
      <div className="w-full max-w-[440px] rounded-2xl border border-[#E4E7EC] bg-white p-6 shadow-[0_18px_50px_rgba(16,24,40,0.08)] sm:p-8">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1570EF] text-sm font-semibold text-white">OD</div>
            <div>
              <h2 className="text-sm font-semibold text-[#101828]">OpsDeck</h2>
              <span className="mt-0.5 block text-xs text-[#667085]">People, time, and pay</span>
            </div>
          </div>

          <div className="space-y-1">
            <h1 className="text-[28px] font-semibold tracking-tight text-[#101828]">{copy.title}</h1>
            <p className="text-sm leading-6 text-[#475467]">{copy.description}</p>
          </div>

          {errorMessage && (
            <div className="rounded border border-[#EE0000]/30 bg-[#EE0000]/10 p-3 text-xs text-[#EE0000]">
              {errorMessage}
            </div>
          )}
          {status && (
            <div className="rounded border border-[#1570EF]/30 bg-[#1570EF]/10 p-3 text-xs leading-relaxed text-[#1570EF]">
              {status}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'request' ? (
              <div className="space-y-1.5">
                <label htmlFor="reset-email" className="block text-sm font-medium text-[#344054]">
                  Work email
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@organization.com"
                  className="w-full rounded-xl border border-[#D0D5DD] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#1570EF] focus:ring-4 focus:ring-[#1570EF]/15"
                />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="new-password" className="block text-sm font-medium text-[#344054]">
                    New password
                  </label>
                  <input
                    id="new-password"
                    type="password"
                    required
                    minLength={10}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="w-full rounded-xl border border-[#D0D5DD] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#1570EF] focus:ring-4 focus:ring-[#1570EF]/15"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="confirm-password" className="block text-sm font-medium text-[#344054]">
                    Confirm password
                  </label>
                  <input
                    id="confirm-password"
                    type="password"
                    required
                    minLength={10}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    className="w-full rounded-xl border border-[#D0D5DD] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#1570EF] focus:ring-4 focus:ring-[#1570EF]/15"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#1570EF] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#175CD3] disabled:opacity-60"
            >
              {loading ? 'Processing...' : mode === 'request' ? 'Email reset link' : 'Set new password'}
            </button>
          </form>

          <Link to="/login" className="block text-center text-xs font-medium text-[#1570EF] hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
