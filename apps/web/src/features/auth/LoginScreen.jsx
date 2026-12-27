import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth, resolveHomeRoute } from '../../context/AuthContext.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { readApiError } from '../../lib/apiMessage.js';

export default function LoginScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, verify2FA } = useAuth();

  // Credentials State
  const [email, setEmail] = useState(() => location.state?.email || '');
  const notice = location.state?.notice || '';
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  // 2FA Challenge State
  const [step, setStep] = useState('CREDENTIALS'); // 'CREDENTIALS' | 'OTP'
  const [otpCode, setOtpCode] = useState(['', '', '', '', '', '']);
  const [challengeToken, setChallengeToken] = useState('');
  const [isEnrolled, setIsEnrolled] = useState(true);
  const [setupData, setSetupData] = useState(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [trialDays, setTrialDays] = useState(14);

  // Live Real Telemetry States
  const [nodeRegion, setNodeRegion] = useState('SYNCING...');
  const [isSystemOperational, setIsSystemOperational] = useState(true);
  const [cipherSuite, setCipherSuite] = useState('TLS 1.3 / AES-256-GCM');

  const returnTo = location.state?.from?.pathname;

  useEffect(() => {
    apiClient.get('/auth/plan-catalog')
      .then((response) => {
        const days = Number(response.data?.data?.trialDays);
        if (days > 0) setTrialDays(days);
      })
      .catch(() => {});
  }, []);

  // Real Health & Region Detection Hook
  useEffect(() => {
    let isMounted = true;

    const detectRealTelemetry = async () => {
      try {
        const res = await apiClient.get('/health', { timeout: 3500 }).catch(() => null);
        
        if (res && res.status === 200 && isMounted) {
          setIsSystemOperational(true);
          if (res.data?.nodeRegion) {
            setNodeRegion(res.data.nodeRegion);
          } else {
            // Region inference if not provided in JSON
            const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
            setNodeRegion(userTz.includes('Karachi') || userTz.includes('Asia') ? 'AP-SOUTH-01' : 'US-EAST-01');
          }
          if (res.data?.tlsStandard) {
            setCipherSuite(res.data.tlsStandard);
          }
        } else if (isMounted) {
          setIsSystemOperational(false);
          setNodeRegion('Unavailable');
        }
      } catch {
        if (isMounted) {
          setIsSystemOperational(false);
          setNodeRegion('OFFLINE');
        }
      }
    };

    detectRealTelemetry();

    return () => {
      isMounted = false;
    };
  }, []);

  // Step 1: Submit Credentials & Handle 2FA Challenge
  const handleCredentialsSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setLoading(true);

    try {
      const sanitizedEmail = email.trim().toLowerCase();
      const res = await login(sanitizedEmail, password, rememberMe);

      // Multi-factor detection
      if (res?.requires2FA) {
        setChallengeToken(res.challengeToken || '');
        setIsEnrolled(res.isEnrolled !== false);
        setStep('OTP');

        if (res.isEnrolled === false) {
          setSetupLoading(true);
          try {
            const setupResponse = await apiClient.post(
              '/auth/2fa/setup',
              { challengeToken: res.challengeToken },
              { headers: { Authorization: `Bearer ${res.challengeToken}` } }
            );
            const setupPayload = setupResponse.data?.data || setupResponse.data || {};
            setSetupData(setupPayload);
          } catch (setupError) {
            setErrorMessage(
              setupError.response?.data?.message ||
              'Two-factor setup could not start. Sign in again and retry.'
            );
          } finally {
            setSetupLoading(false);
          }
        }

        setLoading(false);
        return;
      }

      // Successful direct authentication: route cleanly
      const targetDestination = returnTo || res?.homeRoute || resolveHomeRoute(res?.user);
      navigate(targetDestination, { replace: true });
    } catch (err) {
      console.error('Authentication Error:', err);
      const errPayload = err.response?.data?.data || err.response?.data;
      const possibleToken = errPayload?.challengeToken || errPayload?.tempToken;

      if (errPayload?.requires2FA || possibleToken) {
        setChallengeToken(possibleToken || '');
        setStep('OTP');
      } else {
        setErrorMessage(err.response?.status === 401
          ? (err.response?.data?.message || 'Email or password is incorrect. Check both and try again.')
          : readApiError(err, 'Sign-in could not be completed. Check your email and password, then try again.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index, value) => {
    if (!/^\d*$/.test(value)) return;

    const newOtp = [...otpCode];
    newOtp[index] = value.slice(-1);
    setOtpCode(newOtp);

    if (value && index < 5) {
      const nextInput = document.getElementById(`otp-${index + 1}`);
      if (nextInput) nextInput.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpCode[index] && index > 0) {
      const prevInput = document.getElementById(`otp-${index - 1}`);
      if (prevInput) prevInput.focus();
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').trim().replace(/\D/g, '').slice(0, 6);
    if (pasted.length === 6) {
      setOtpCode(pasted.split(''));
    }
  };

  // Step 2: Verify OTP (or recovery code) via AuthContext Engine
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const enteredOtp = otpCode.join('');
    const enteredRecovery = recoveryCode.trim();

    if (useRecoveryCode) {
      if (!enteredRecovery) {
        setErrorMessage('Enter a one-time recovery code.');
        return;
      }
    } else if (enteredOtp.length < 6) {
      setErrorMessage('Please enter the full 6-digit verification code.');
      return;
    }

    setErrorMessage('');
    setLoading(true);

    try {
      const res = await verify2FA(
        challengeToken,
        enteredOtp,
        isEnrolled,
        useRecoveryCode ? enteredRecovery : null
      );
      const targetDestination = returnTo || res?.homeRoute || resolveHomeRoute(res?.user || res);
      navigate(targetDestination, { replace: true });
    } catch (err) {
      console.error('2FA Verification Error:', err);
      setErrorMessage(
        err.response?.data?.message || err.message || 'Invalid or expired 2FA code. Please retry.'
      );
    } finally {
      setLoading(false);
    }
  };

  const regenerateSetup = async () => {
    setSetupLoading(true);
    setErrorMessage('');
    try {
      await apiClient.post(
        '/auth/2fa/reset',
        { challengeToken }
      );
      const setupResponse = await apiClient.post(
        '/auth/2fa/setup',
        { challengeToken }
      );
      setSetupData(setupResponse.data?.data || setupResponse.data || {});
      setOtpCode(['', '', '', '', '', '']);
    } catch (error) {
      setErrorMessage(error.response?.data?.message || 'A new authenticator QR code could not be created. Sign in again and retry.');
    } finally {
      setSetupLoading(false);
    }
  };

  return (
    <div className="auth-screen min-h-screen bg-[#F4F7FB] text-[#101828] lg:grid lg:grid-cols-[minmax(320px,0.92fr)_minmax(420px,1.08fr)]">
      <aside className="hidden lg:flex flex-col justify-between bg-[#0B1220] px-12 py-12 text-white">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1570EF] text-sm font-semibold">OD</div>
            <div>
              <p className="text-sm font-semibold tracking-tight">OpsDeck</p>
              <p className="text-xs text-[#98A2B3]">People, time, and pay</p>
            </div>
          </div>
          <h2 className="mt-16 max-w-md text-4xl font-semibold leading-tight tracking-tight">
            One workspace for attendance, leave, and payroll.
          </h2>
          <p className="mt-4 max-w-sm text-sm leading-6 text-[#D0D5DD]">
            Sign in with your company account. Your role decides which desks you can open.
          </p>
        </div>
        <div className="space-y-3 text-sm text-[#D0D5DD]">
          <p>Attendance stays tied to the company day.</p>
          <p>Leave and expenses follow manager, then HR.</p>
          <p>Payslips open only after payroll is approved.</p>
        </div>
      </aside>

      <div className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-8">
      <div className="w-full max-w-[440px] rounded-2xl border border-[#E4E7EC] bg-white p-6 shadow-[0_18px_50px_rgba(16,24,40,0.08)] sm:p-8">
        <div className="space-y-5">
          <div className="flex items-center justify-between lg:hidden">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1570EF] text-sm font-semibold text-white">OD</div>
              <div>
                <p className="text-sm font-semibold">OpsDeck</p>
                <p className="text-xs text-[#667085]">People, time, and pay</p>
              </div>
            </div>
          </div>

          <div>
            <h1 className="text-[28px] font-semibold tracking-tight text-[#101828]">
              {step === 'OTP' ? 'Enter security code' : 'Sign in'}
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#475467]">
              {step === 'OTP'
                ? `Enter the 6-digit code from your authenticator app for ${email}.`
                : 'Use your organization email and password.'}
            </p>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-[#F8FAFC] px-3.5 py-3 text-sm leading-5 text-[#475467]">
            {step === 'OTP'
              ? 'The code refreshes every 30 seconds.'
              : 'A second verification step may appear after your password.'}
          </div>

          {notice && !errorMessage && (
            <div role="status" className="p-3 bg-[#1570EF]/10 border border-[#1570EF]/30 rounded text-xs text-[#175CD3]">
              {notice}
            </div>
          )}

          {errorMessage && (
            <div className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] p-3 text-sm text-[#B42318]">
              {errorMessage}
            </div>
          )}

          {/* Step 1: Credentials Form */}
          {step === 'CREDENTIALS' && (
            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-[#344054]">
                  Work email
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-[#475467]">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@organization.com"
                    className="w-full rounded-xl border border-[#D0D5DD] bg-white py-3 pl-10 pr-3.5 text-sm text-[#101828] placeholder-[#98A2B3] outline-none transition focus:border-[#1570EF] focus:ring-4 focus:ring-[#1570EF]/15"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-sm font-medium text-[#344054]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => navigate('/forgot-password')}
                    className="text-xs font-medium text-[#1570EF] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-[#475467]">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                    </svg>
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full rounded-xl border border-[#D0D5DD] bg-white py-3 pl-10 pr-10 text-sm text-[#101828] placeholder-[#98A2B3] outline-none transition focus:border-[#1570EF] focus:ring-4 focus:ring-[#1570EF]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 text-[#475467] hover:text-[#101828] cursor-pointer"
                  >
                    {showPassword ? (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  id="remember"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-[#E4E7EC] text-[#1570EF] focus:ring-[#1570EF] cursor-pointer"
                />
                <label htmlFor="remember" className="text-xs text-[#475467] cursor-pointer select-none">
                  Keep me signed in on this device (30 days)
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 flex w-full cursor-pointer items-center justify-center rounded-xl bg-[#1570EF] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#175CD3] disabled:opacity-60"
              >
                {loading ? 'Signing in...' : 'Sign in'}
              </button>
              <button
                type="button"
                onClick={() => navigate('/signup')}
                className="mt-2 w-full rounded-xl border border-[#D0D5DD] bg-white px-4 py-3 text-sm font-semibold text-[#344054] hover:bg-[#F8FAFC]"
              >
                Start {trialDays}-day free trial
              </button>
            </form>
          )}

          {/* Step 2: OTP Verification */}
          {step === 'OTP' && (
            <form onSubmit={handleVerifyOtp} className="space-y-6">
              <div>
                <label className="mb-3 block text-center text-sm font-medium text-[#344054]">
                  {isEnrolled ? 'Authentication code' : 'Confirm authenticator setup'}
                </label>
                {!isEnrolled && (
                  <div className="mb-4 space-y-3 rounded-md border border-[#FFEFCF] bg-[#FFFFFF] p-3 text-[11px] font-mono text-[#AB570A]">
                    <p>{setupLoading ? 'Preparing your authenticator setup...' : 'Scan this QR code with your authenticator app, then enter the generated code below.'}</p>
                    {setupData?.qrCodeUrl && (
                      <img src={setupData.qrCodeUrl} alt="Two-factor authentication setup QR code" className="mx-auto h-40 w-40" />
                    )}
                    {setupData?.secret && <p className="break-all">Manual setup key: {setupData.secret}</p>}
                    {setupData?.serverTime && (
                      <p className="text-center">Server time: {new Date(setupData.serverTime).toLocaleTimeString()}</p>
                    )}
                    {Array.isArray(setupData?.recoveryCodes) && setupData.recoveryCodes.length > 0 && (
                      <div>
                        <p className="font-bold">Save these one-time recovery codes:</p>
                        <p className="mt-1 break-words">{setupData.recoveryCodes.join('  ')}</p>
                      </div>
                    )}
                    <button type="button" onClick={regenerateSetup} disabled={setupLoading} className="text-[#1570EF] underline">
                      Regenerate QR code
                    </button>
                  </div>
                )}
                {!useRecoveryCode ? (
                  <div
                    onPaste={handleOtpPaste}
                    className="flex justify-between gap-2 max-w-[340px] mx-auto"
                  >
                    {otpCode.map((digit, idx) => (
                      <input
                        key={idx}
                        id={`otp-${idx}`}
                        type="text"
                        inputMode="numeric"
                        maxLength={1}
                        value={digit}
                        onChange={(e) => handleOtpChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="w-11 h-12 text-center text-lg font-mono font-bold text-[#101828] bg-white border border-[#E4E7EC] rounded-md focus:border-[#1570EF] focus:ring-1 focus:ring-[#1570EF] focus:outline-none"
                      />
                    ))}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder="One-time recovery code"
                    className="w-full rounded-md border border-[#E4E7EC] bg-white px-3 py-3 text-sm font-mono text-[#101828] outline-none focus:border-[#1570EF]"
                  />
                )}
                {isEnrolled ? (
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecoveryCode((prev) => !prev);
                      setErrorMessage('');
                    }}
                    className="mt-3 w-full text-center text-[11px] font-mono text-[#1570EF] underline"
                  >
                    {useRecoveryCode ? 'Use authenticator code instead' : 'Lost phone? Use a recovery code'}
                  </button>
                ) : null}
              </div>

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={
                    loading
                    || setupLoading
                    || (useRecoveryCode ? !recoveryCode.trim() : otpCode.some((d) => !d))
                  }
                  className="flex w-full cursor-pointer items-center justify-center rounded-xl bg-[#1570EF] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#175CD3] disabled:opacity-50"
                >
                  <span>{loading ? 'Verifying...' : isEnrolled ? 'Verify and continue' : 'Enable 2FA and continue'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep('CREDENTIALS');
                    setOtpCode(['', '', '', '', '', '']);
                    setRecoveryCode('');
                    setUseRecoveryCode(false);
                    setErrorMessage('');
                  }}
                  className="w-full cursor-pointer py-2 text-sm font-medium text-[#475467] hover:text-[#101828]"
                >
                  Back to sign in
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-[#F2F4F7] pt-4 text-xs text-[#667085]">
          <span className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${isSystemOperational ? 'bg-[#12B76A]' : 'bg-[#F04438]'}`} />
            {isSystemOperational ? 'System operational' : 'Service unavailable'}
          </span>
          <span>{nodeRegion}</span>
        </div>
      </div>
      </div>
    </div>
  );
}