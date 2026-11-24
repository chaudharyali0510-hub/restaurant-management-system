import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const ROLES = ['admin', 'manager', 'cashier', 'waiter', 'kitchen'];
const empty = { name: '', email: '', password: '', role: 'waiter', position: '', phone: '' };

export default function StaffPanel() {
  const { token, user } = useAuth();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(() => api('/employees', { token }).then(setUsers).catch((e) => setError(e.message)), [token]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setError(''); try { await fn(); await load(); } catch (e) { setError(e.message); } };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      <form className="panel" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/employees', { method: 'POST', token, body: form }); setForm(empty); }); }}>
        <h3>Create employee account</h3>
        <label>Name<input required value={form.name} onChange={set('name')} /></label>
        <label>Email<input type="email" required value={form.email} onChange={set('email')} /></label>
        <label>Password (min 8)<input type="password" minLength={8} required value={form.password} onChange={set('password')} /></label>
        <label>Role<select value={form.role} onChange={set('role')}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
        <label>Position<input value={form.position} onChange={set('position')} /></label>
        <label>Phone<input value={form.phone} onChange={set('phone')} /></label>
        <button>Create</button>
      </form>
      {users.map((u) => (
        <div className="panel row" key={u._id}>
          <span><strong>{u.name}</strong> · {u.email} · <span className="badge">{u.role}</span> {u.position && `· ${u.position}`} {u.phone && `· ${u.phone}`} {!u.isActive && '(inactive)'}</span>
          {u._id !== user._id && (
            <span className="row">
              <select value={u.role} onChange={(e) => run(() => api(`/employees/${u._id}`, { method: 'PUT', token, body: { role: e.target.value } }))}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
              <button className="sm" onClick={() => run(() => api(`/employees/${u._id}`, { method: 'PUT', token, body: { isActive: !u.isActive } }))}>{u.isActive ? 'Deactivate' : 'Activate'}</button>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
