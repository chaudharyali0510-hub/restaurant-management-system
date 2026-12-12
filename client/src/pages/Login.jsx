import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

const GSI_SCRIPT_ID = 'google-identity-services';

export default function Login() {
  const { login, signup, loginWithGoogle } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('login'); // login | signup | forgot
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '' });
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
    if (!googleClientId || !googleBtnRef.current) return undefined;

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
  }, [googleClientId, loginWithGoogle]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setBusy(true);
    try {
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

      const user = mode === 'login'
        ? await login(form.email, form.password)
        : await signup(form);
      redirectUser(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel narrow">
      <div className="chips" style={{ marginTop: 0 }}>
        <button type="button" className={mode === 'login' ? 'chip on' : 'chip'} onClick={() => { setMode('login'); setError(''); setInfoMsg(''); setResetStep(1); }}>Login</button>
        <button type="button" className={mode === 'signup' ? 'chip on' : 'chip'} onClick={() => { setMode('signup'); setError(''); setInfoMsg(''); setResetStep(1); }}>Sign up</button>
      </div>
      {notice && <p className="muted">{notice}</p>}
      {infoMsg && <div className="prof-success" style={{ marginBottom: 12 }}>{infoMsg}</div>}
      <form onSubmit={submit}>
        <h2>
          {mode === 'login' ? 'Login' : mode === 'signup' ? 'Create customer account' : 'Reset Password'}
        </h2>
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
            <input
              type="password"
              minLength={mode === 'login' ? undefined : 8}
              required
              value={form.password}
              onChange={set('password')}
            />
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
                  ? 'Sign up'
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
      </form>

      {googleClientId && mode !== 'forgot' && (
        <div className="google-auth-wrap">
          <div className="google-auth-divider"><span>or</span></div>
          <div className="google-auth-btn" ref={googleBtnRef} />
        </div>
      )}
    </div>
  );
}
