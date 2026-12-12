import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

const GSI_SCRIPT_ID = 'google-identity-services';

export default function Login() {
  const { login, signup, verifyEmail, loginWithGoogle } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('login'); // login | signup | verify | forgot
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resetCode, setResetCode] = useState('');
  const [resetStep, setResetStep] = useState(1); // 1 = email, 2 = code + new password
  const [devCodeHint, setDevCodeHint] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const googleBtnRef = useRef(null);

  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const notice = location.state?.message;
  const from = location.state?.from;

  const redirectUser = (user) => {
    if (user.role === 'customer') {
      nav(from && from !== '/staff' ? from : '/', { replace: true });
    } else {
      nav('/staff', { replace: true });
    }
  };

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current || mode === 'forgot' || mode === 'verify') return undefined;

    let cancelled = false;

    const handleCredential = async (response) => {
      if (cancelled || !response?.credential) return;
      setError('');
      setBusy(true);
      try {
        const user = await loginWithGoogle(response.credential);
        if (!cancelled) redirectUser(user);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setBusy(false);
      }
    };

    const renderButton = () => {
      if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: handleCredential,
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'continue_with',
        width: 320,
      });
    };

    const existing = document.getElementById(GSI_SCRIPT_ID);
    if (existing) {
      if (window.google?.accounts?.id) renderButton();
      else existing.addEventListener('load', renderButton);
      return () => {
        cancelled = true;
        existing.removeEventListener('load', renderButton);
      };
    }

    const script = document.createElement('script');
    script.id = GSI_SCRIPT_ID;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderButton;
    document.body.appendChild(script);

    return () => {
      cancelled = true;
    };
  }, [googleClientId, loginWithGoogle, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || !form.email) return;
    setError('');
    setBusy(true);
    try {
      const res = await api('/auth/resend-otp', { method: 'POST', body: { email: form.email } });
      setInfoMsg(res.message);
      setDevCodeHint(res.devOtp || '');
      setResendCooldown(60);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setBusy(true);
    try {
      if (mode === 'verify') {
        const user = await verifyEmail(form.email, otpCode);
        redirectUser(user);
        return;
      }

      if (mode === 'forgot') {
        if (resetStep === 1) {
          const res = await api('/auth/forgot-password', { method: 'POST', body: { email: form.email } });
          setInfoMsg(res.message);
          setDevCodeHint(res.devResetCode || '');
          setResetStep(2);
        } else {
          const res = await api('/auth/reset-password', {
            method: 'POST',
            body: { email: form.email, code: resetCode, newPassword: form.password },
          });
          setInfoMsg(res.message);
          setMode('login');
          setResetStep(1);
          setResetCode('');
          setDevCodeHint('');
          setForm((f) => ({ ...f, password: '' }));
        }
        return;
      }

      if (mode === 'signup') {
        const res = await signup(form);
        if (res?.requiresVerification) {
          setForm((f) => ({ ...f, email: res.email || f.email }));
          setInfoMsg(res.message || 'Please enter the 6-digit verification code sent to your email.');
          setDevCodeHint(res.devOtp || '');
          setOtpCode('');
          setResendCooldown(60);
          setMode('verify');
          return;
        }
        redirectUser(res);
        return;
      }

      const user = await login(form.email, form.password);
      redirectUser(user);
    } catch (err) {
      if (/verify your email/i.test(err.message) && form.email) {
        setMode('verify');
        setInfoMsg('Your email is not verified yet. Enter your 6-digit OTP or click Resend OTP.');
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel narrow">
      <div className="chips" style={{ marginTop: 0 }}>
        <button type="button" className={mode === 'login' ? 'chip on' : 'chip'} onClick={() => { setMode('login'); setError(''); setInfoMsg(''); setDevCodeHint(''); setResetStep(1); }}>Login</button>
        <button type="button" className={mode === 'signup' || mode === 'verify' ? 'chip on' : 'chip'} onClick={() => { setMode('signup'); setError(''); setInfoMsg(''); setDevCodeHint(''); setResetStep(1); }}>Sign up</button>
      </div>
      {notice && <p className="muted">{notice}</p>}
      {infoMsg && <div className="prof-success" style={{ marginBottom: 12 }}>{infoMsg}</div>}

      <form onSubmit={submit}>
        <h2>
          {mode === 'login'
            ? 'Login'
            : mode === 'signup'
              ? 'Create customer account'
              : mode === 'verify'
                ? 'Verify your email'
                : 'Reset Password'}
        </h2>

        {mode === 'verify' ? (
          <>
            <p className="muted" style={{ fontSize: '0.88rem' }}>
              Enter the 6-digit OTP sent to <strong>{form.email}</strong>.
            </p>
            {devCodeHint && (
              <div className="prof-dev-hint">Local dev OTP: <strong>{devCodeHint}</strong></div>
            )}
            <label>
              6-Digit Verification Code
              <input
                required
                inputMode="numeric"
                maxLength={6}
                placeholder="123456"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                style={{ letterSpacing: '0.25em', fontSize: '1.15rem', textAlign: 'center', fontWeight: 700 }}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <button disabled={busy || otpCode.length !== 6}>
                {busy ? 'Verifying...' : 'Verify & Continue'}
              </button>
              <button
                type="button"
                className="mm-link-btn"
                disabled={busy || resendCooldown > 0}
                onClick={handleResendOtp}
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
              </button>
            </div>
          </>
        ) : (
          <>
            {mode === 'signup' && (
              <>
                <label>Name<input required value={form.name} onChange={set('name')} /></label>
                <label>Phone<input required placeholder="+923001234567" value={form.phone} onChange={set('phone')} /></label>
              </>
            )}
            <label>Email<input type="email" required value={form.email} onChange={set('email')} /></label>

            {mode === 'forgot' && resetStep === 2 && (
              <>
                {devCodeHint && (
                  <div className="prof-dev-hint">Local dev reset code: <strong>{devCodeHint}</strong></div>
                )}
                <label>
                  6-Digit Reset Code
                  <input required maxLength={6} placeholder="123456" value={resetCode} onChange={(e) => setResetCode(e.target.value)} />
                </label>
              </>
            )}

            {(mode !== 'forgot' || resetStep === 2) && (
              <label>
                {mode === 'forgot' ? 'New Password (min 8)' : `Password ${mode === 'signup' ? '(min 8)' : ''}`}
                <div className="pw-input-wrap">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    minLength={mode === 'login' ? undefined : 8}
                    required
                    value={form.password}
                    onChange={set('password')}
                  />
                  <button
                    type="button"
                    className="pw-toggle-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </label>
            )}

            {error && <p className="error">{error}</p>}
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <button disabled={busy}>
                {busy
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Log in'
                    : mode === 'signup'
                      ? 'Send Verification OTP'
                      : resetStep === 1
                        ? 'Send reset code'
                        : 'Reset password'}
              </button>
              {mode === 'login' && (
                <button
                  type="button"
                  className="mm-link-btn"
                  onClick={() => {
                    setMode('forgot');
                    setResetStep(1);
                    setError('');
                    setInfoMsg('');
                    setDevCodeHint('');
                  }}
                >
                  Forgot password?
                </button>
              )}
              {mode === 'forgot' && (
                <button type="button" className="mm-link-btn" onClick={() => { setMode('login'); setResetStep(1); setError(''); }}>
                  Back to login
                </button>
              )}
            </div>
          </>
        )}
      </form>

      {googleClientId && mode !== 'forgot' && mode !== 'verify' && (
        <div className="google-auth-wrap">
          <div className="google-auth-divider"><span>or</span></div>
          <div className="google-auth-btn" ref={googleBtnRef} />
        </div>
      )}
    </div>
  );
}
