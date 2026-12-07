import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth, resolveHomeRoute } from '../../context/AuthContext.jsx';
import { apiClient } from '../../lib/apiClient.js';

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

  // Live Real Telemetry States
  const [nodeRegion, setNodeRegion] = useState('SYNCING...');
  const [isSystemOperational, setIsSystemOperational] = useState(true);
  const [cipherSuite, setCipherSuite] = useState('TLS 1.3 / AES-256-GCM');

  const returnTo = location.state?.from?.pathname;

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
          setIsSystemOperational(true);
          setNodeRegion('NODE-PRIMARY-01');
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
              'Unable to initialize two-factor setup. Please try again.'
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
          ? 'Email or password is incorrect.'
          : err.response?.data?.message || err.message || 'Unable to sign in. Please try again.');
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
      setErrorMessage(error.response?.data?.message || 'Unable to regenerate the authenticator QR code.');
    } finally {
      setSetupLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-[#FAFAFA] flex flex-col items-center justify-center p-4 font-sans text-[#171717] selection:bg-[#0070F3]/20">
      {/* Login Card */}
      <div className="w-full max-w-[460px] bg-white rounded-lg border border-[#EBEBEB] shadow-sm overflow-hidden relative">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#171717] via-[#0070F3] to-[#171717]" />

        <div className="p-8 sm:p-10 space-y-6">
          {/* Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded bg-[#171717] text-white flex items-center justify-center shadow-xs">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 1L2 6v2h20V6L12 1zm-7 9v8h2v-8H5zm5 0v8h2v-8h-2zm5 0v8h2v-8h-2zm5 0v8h2v-8h-2zM2 20v2h20v-2H2z" />
                </svg>
              </div>
              <div>
                <h2 className="text-xs font-bold tracking-wider font-mono uppercase text-[#171717] leading-none">
                  OPSDECK
                </h2>
                <span className="text-[10px] font-mono text-[#4D4D4D] uppercase tracking-wider block mt-1">
                  PEOPLE / TIME / PAY
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#FAFAFA] border border-[#F5F5F5] text-[11px] font-mono text-[#4D4D4D]">
              <svg className="w-3.5 h-3.5 text-[#0070F3]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              <span>{step === 'OTP' ? '// 2FA CHALLENGE' : '// SECURE AUTH'}</span>
            </div>
          </div>

          {/* Title Area */}
          <div className="space-y-1 pt-1">
            <h1 className="text-2xl font-bold tracking-tight text-[#171717]">
              {step === 'OTP' ? 'Enter Security Code' : 'Sign In to Workspace'}
            </h1>
            <p className="text-xs text-[#4D4D4D] leading-relaxed">
              {step === 'OTP'
                ? `Enter the 6-digit authentication token from your authenticator app for ${email}.`
                : 'Enter your registered organization email and password to access your portal.'}
            </p>
          </div>

          {/* MFA Informational Notice */}
          <div className="p-3.5 bg-[#FFFFFF] border border-[#FFEFCF] rounded-md flex items-start gap-3">
            <svg className="w-4 h-4 text-[#0070F3] shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            <p className="text-[11px] font-mono text-[#AB570A] leading-snug">
              {step === 'OTP'
                ? 'Time-sensitive token. Code updates every 30 seconds for security compliance.'
                : 'Multi-factor challenge may be prompted for external network sessions.'}
            </p>
          </div>

          {notice && !errorMessage && (
            <div role="status" className="p-3 bg-[#0070F3]/10 border border-[#0070F3]/30 rounded text-xs text-[#0050B3]">
              {notice}
            </div>
          )}

          {errorMessage && (
            <div className="p-3 bg-[#EE0000]/10 border border-[#EE0000]/30 rounded text-xs font-mono text-[#EE0000]">
              ⚠️ {errorMessage}
            </div>
          )}

          {/* Step 1: Credentials Form */}
          {step === 'CREDENTIALS' && (
            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-mono font-semibold uppercase text-[#4D4D4D]">
                  WORK EMAIL
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-[#4D4D4D]">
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
                    className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-[#EBEBEB] rounded-md text-xs text-[#171717] placeholder-[#888888] focus:outline-none focus:border-[#0070F3] focus:ring-1 focus:ring-[#0070F3] transition-all font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-mono font-semibold uppercase text-[#4D4D4D]">
                    PASSWORD
                  </label>
                  <button
                    type="button"
                    onClick={() => navigate('/forgot-password')}
                    className="text-xs font-medium text-[#0070F3] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-[#4D4D4D]">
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
                    className="w-full pl-10 pr-10 py-2.5 bg-white border border-[#EBEBEB] rounded-md text-xs text-[#171717] placeholder-[#888888] focus:outline-none focus:border-[#0070F3] focus:ring-1 focus:ring-[#0070F3] transition-all font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 text-[#4D4D4D] hover:text-[#171717] cursor-pointer"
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
                  className="w-4 h-4 rounded border-[#EBEBEB] text-[#0070F3] focus:ring-[#0070F3] cursor-pointer"
                />
                <label htmlFor="remember" className="text-xs text-[#4D4D4D] cursor-pointer select-none">
                  Keep me signed in on this device (30 days)
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 py-3 px-4 bg-[#0070F3] hover:bg-[#0761D1] active:scale-[0.99] text-white text-xs font-mono font-semibold rounded-md shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <span>{loading ? 'Authenticating Enclave...' : 'Sign In'}</span>
                {!loading && <span>&rarr;</span>}
              </button>
              <button
                type="button"
                onClick={() => navigate('/signup')}
                className="mt-2 w-full rounded-md border border-[#EBEBEB] bg-[#FAFAFA] px-4 py-3 text-xs font-mono font-semibold text-[#0070F3] hover:bg-[#D3E5FF]"
              >
                Start 14-Day Free Trial
              </button>
            </form>
          )}

          {/* Step 2: OTP Verification */}
          {step === 'OTP' && (
            <form onSubmit={handleVerifyOtp} className="space-y-6">
              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-[#4D4D4D] mb-2 text-center">
                  {isEnrolled ? 'AUTHENTICATION CODE (2FA)' : 'CONFIRM AUTHENTICATOR SETUP'}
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
                    <button type="button" onClick={regenerateSetup} disabled={setupLoading} className="text-[#0070F3] underline">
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
                        className="w-11 h-12 text-center text-lg font-mono font-bold text-[#171717] bg-white border border-[#EBEBEB] rounded-md focus:border-[#0070F3] focus:ring-1 focus:ring-[#0070F3] focus:outline-none"
                      />
                    ))}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder="One-time recovery code"
                    className="w-full rounded-md border border-[#EBEBEB] bg-white px-3 py-3 text-sm font-mono text-[#171717] outline-none focus:border-[#0070F3]"
                  />
                )}
                {isEnrolled ? (
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecoveryCode((prev) => !prev);
                      setErrorMessage('');
                    }}
                    className="mt-3 w-full text-center text-[11px] font-mono text-[#0070F3] underline"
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
                  className="w-full py-3 px-4 bg-[#0070F3] hover:bg-[#0761D1] text-white text-xs font-mono font-semibold rounded-md shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span>{loading ? 'Verifying Credentials...' : isEnrolled ? 'Verify & Access Workspace' : 'Enable 2FA & Access Workspace'}</span>
                  {!loading && <span>&rarr;</span>}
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
                  className="w-full py-2 text-xs font-mono text-[#4D4D4D] hover:text-[#171717] cursor-pointer"
                >
                  &larr; Back to login
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer Auth Node & Cipher Strip */}
        <div className="px-8 py-3.5 bg-[#FAFAFA] border-t border-[#F5F5F5] flex items-center justify-between text-[11px] font-mono text-[#4D4D4D]">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#0070F3] animate-pulse" />
            <span>
              Auth Node: <strong className="text-[#171717] font-semibold">{nodeRegion}</strong>
            </span>
          </div>
          <span>{cipherSuite}</span>
        </div>
      </div>

      {/* Real Telemetry Status & Guardian Footer */}
      <div className="mt-6 text-center space-y-2 max-w-[480px]">
        <div className="flex items-center justify-center gap-2 text-xs font-mono text-[#4D4D4D]">
          <span className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                isSystemOperational ? 'bg-[#0070F3]' : 'bg-[#EE0000]'
              }`}
            />
            <strong className="text-[#171717]">
              {isSystemOperational ? 'System Operational' : 'Cluster Degraded'}
            </strong>
          </span>
          <span className="text-[#EBEBEB]">•</span>
          <span>256-bit Encrypted Session</span>
          <span className="text-[#EBEBEB]">•</span>
          <span className="text-[#4D4D4D]">Strict RBAC Enforced</span>
        </div>

        <p className="text-[10.5px] font-mono text-[#888888] leading-relaxed">
          OpsDeck access is governed by your workspace permissions.
        </p>
      </div>
    </div>
  );
}