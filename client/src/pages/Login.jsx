import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login, signup } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const notice = location.state?.message;
  const from = location.state?.from;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = mode === 'login'
        ? await login(form.email, form.password)
        : await signup(form);
      if (user.role === 'customer') {
        nav(from && from !== '/staff' ? from : '/', { replace: true });
      } else {
        nav('/staff', { replace: true });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel narrow">
      <div className="chips" style={{ marginTop: 0 }}>
        <button type="button" className={mode === 'login' ? 'chip on' : 'chip'} onClick={() => { setMode('login'); setError(''); }}>Login</button>
        <button type="button" className={mode === 'signup' ? 'chip on' : 'chip'} onClick={() => { setMode('signup'); setError(''); }}>Sign up</button>
      </div>
      {notice && <p className="muted">{notice}</p>}
      <form onSubmit={submit}>
        <h2>{mode === 'login' ? 'Login' : 'Create customer account'}</h2>
        {mode === 'signup' && (
          <>
            <label>Name<input required value={form.name} onChange={set('name')} /></label>
            <label>Phone<input required placeholder="+923001234567" value={form.phone} onChange={set('phone')} /></label>
          </>
        )}
        <label>Email<input type="email" required value={form.email} onChange={set('email')} /></label>
        <label>Password {mode === 'signup' && '(min 8)'}<input type="password" minLength={mode === 'signup' ? 8 : undefined} required value={form.password} onChange={set('password')} /></label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Please wait...' : mode === 'login' ? 'Log in' : 'Sign up'}</button>
      </form>
    </div>
  );
}
