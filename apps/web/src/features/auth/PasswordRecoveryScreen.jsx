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
        'Unable to complete password recovery. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-[#FAFAFA] flex items-center justify-center p-4 font-sans text-[#171717]">
      <div className="w-full max-w-[460px] overflow-hidden rounded-lg border border-[#EBEBEB] bg-white shadow-sm">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#171717] via-[#0070F3] to-[#171717]" />
        <div className="space-y-6 p-8 sm:p-10">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded bg-[#171717] text-white">
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm3-10V7a3 3 0 016 0v4" />
              </svg>
            </div>
            <div>
              <h2 className="text-xs font-bold tracking-wider text-[#171717]">OPSDECK</h2>
              <span className="mt-1 block text-[10px] font-mono uppercase tracking-wider text-[#4D4D4D]">PEOPLE / TIME / PAY</span>
            </div>
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">{copy.title}</h1>
            <p className="text-xs leading-relaxed text-[#4D4D4D]">{copy.description}</p>
          </div>

          {errorMessage && (
            <div className="rounded border border-[#EE0000]/30 bg-[#EE0000]/10 p-3 text-xs text-[#EE0000]">
              {errorMessage}
            </div>
          )}
          {status && (
            <div className="rounded border border-[#0070F3]/30 bg-[#0070F3]/10 p-3 text-xs leading-relaxed text-[#0070F3]">
              {status}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'request' ? (
              <div className="space-y-1.5">
                <label htmlFor="reset-email" className="block text-[11px] font-mono font-semibold uppercase text-[#4D4D4D]">
                  WORK EMAIL
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@organization.com"
                  className="w-full rounded-md border border-[#EBEBEB] bg-white px-3.5 py-2.5 text-xs font-mono focus:border-[#0070F3] focus:outline-none focus:ring-1 focus:ring-[#0070F3]"
                />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="new-password" className="block text-[11px] font-mono font-semibold uppercase text-[#4D4D4D]">
                    NEW PASSWORD
                  </label>
                  <input
                    id="new-password"
                    type="password"
                    required
                    minLength={10}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="w-full rounded-md border border-[#EBEBEB] bg-white px-3.5 py-2.5 text-xs font-mono focus:border-[#0070F3] focus:outline-none focus:ring-1 focus:ring-[#0070F3]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="confirm-password" className="block text-[11px] font-mono font-semibold uppercase text-[#4D4D4D]">
                    CONFIRM PASSWORD
                  </label>
                  <input
                    id="confirm-password"
                    type="password"
                    required
                    minLength={10}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    className="w-full rounded-md border border-[#EBEBEB] bg-white px-3.5 py-2.5 text-xs font-mono focus:border-[#0070F3] focus:outline-none focus:ring-1 focus:ring-[#0070F3]"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-[#0070F3] px-4 py-3 text-xs font-mono font-semibold text-white transition-all hover:bg-[#0761D1] disabled:opacity-60"
            >
              {loading ? 'Processing...' : mode === 'request' ? 'Email reset link' : 'Set new password'}
            </button>
          </form>

          <Link to="/login" className="block text-center text-xs font-medium text-[#0070F3] hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
