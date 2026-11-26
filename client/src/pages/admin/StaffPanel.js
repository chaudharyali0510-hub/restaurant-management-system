import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const ROLES = ['admin', 'manager', 'cashier', 'waiter', 'kitchen', 'rider'];
const emptyEmp = { name: '', email: '', password: '', role: 'waiter', position: '', phone: '' };
const emptyReq = { action: 'add', targetUser: '', name: '', email: '', role: 'waiter', position: '', phone: '', reason: '' };

export default function StaffPanel({ onChange }) {
  const { token, user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [users, setUsers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [form, setForm] = useState(emptyEmp);
  const [reqForm, setReqForm] = useState(emptyReq);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setR = (k) => (e) => setReqForm({ ...reqForm, [k]: e.target.value });

  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([
        api('/employees', { token }),
        api('/employees/requests', { token }),
      ]);
      setUsers(u);
      setRequests(r);
    } catch (e) {
      setError(e.message);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const run = async (fn, successMsg) => {
    setError('');
    setMsg('');
    try {
      await fn();
      if (successMsg) setMsg(successMsg);
      await load();
      if (onChange) onChange();
    } catch (e) {
      setError(e.message);
    }
  };

  const submitRequest = (e) => {
    e.preventDefault();
    const payload = reqForm.action === 'add'
      ? { name: reqForm.name, email: reqForm.email, role: reqForm.role, position: reqForm.position, phone: reqForm.phone }
      : reqForm.action === 'role'
        ? { role: reqForm.role }
        : {};
    run(async () => {
      await api('/employees/requests', {
        method: 'POST',
        token,
        body: {
          action: reqForm.action,
          targetUser: reqForm.action === 'add' ? undefined : reqForm.targetUser,
          payload,
          reason: reqForm.reason,
        },
      });
      setReqForm(emptyReq);
    }, 'Request sent to Admin for approval.');
  };

  const reviewRequest = (sr, decision) => {
    let password;
    if (decision === 'approved' && sr.action === 'add') {
      password = window.prompt(`Enter initial password (min 8 chars) for ${sr.payload?.name}:`);
      if (!password) return;
    }
    const reviewNote = window.prompt(`Optional note for ${decision}:`) || '';
    run(
      () => api(`/employees/requests/${sr._id}`, { method: 'PATCH', token, body: { decision, reviewNote, password } }),
      `Request ${decision}.`
    );
  };

  const describeReq = (sr) => {
    if (sr.action === 'add') return `Add ${sr.payload?.name} (${sr.payload?.email}) as ${sr.payload?.role}`;
    const who = sr.targetUser ? `${sr.targetUser.name} (${sr.targetUser.email})` : 'employee';
    if (sr.action === 'role') return `Change role of ${who} to ${sr.payload?.role}`;
    return `${sr.action.toUpperCase()} ${who}`;
  };

  const pending = requests.filter((r) => r.status === 'pending');

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {msg && <p>{msg}</p>}

      {isAdmin ? (
        <>
          {pending.length > 0 && (
            <div className="panel" style={{ borderLeft: '4px solid #e68a00' }}>
              <h3>Pending manager requests ({pending.length})</h3>
              {pending.map((sr) => (
                <div className="row line" key={sr._id}>
                  <span>
                    <strong>{describeReq(sr)}</strong>
                    <br />
                    <span className="muted">
                      Requested by {sr.requestedBy?.name}{sr.reason ? ` · Reason: ${sr.reason}` : ''}
                    </span>
                  </span>
                  <span className="row">
                    <button className="sm" onClick={() => reviewRequest(sr, 'approved')}>Approve</button>
                    <button className="sm danger" onClick={() => reviewRequest(sr, 'rejected')}>Reject</button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <form className="panel" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/employees', { method: 'POST', token, body: form }); setForm(emptyEmp); }, 'Employee created.'); }}>
            <h3>Create employee account (Admin)</h3>
            <label>Name<input required value={form.name} onChange={set('name')} /></label>
            <label>Email<input type="email" required value={form.email} onChange={set('email')} /></label>
            <label>Password (min 8)<input type="password" minLength={8} required value={form.password} onChange={set('password')} /></label>
            <label>Role<select value={form.role} onChange={set('role')}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
            <label>Position<input value={form.position} onChange={set('position')} /></label>
            <label>Phone<input value={form.phone} onChange={set('phone')} /></label>
            <button>Create</button>
          </form>
        </>
      ) : (
        <form className="panel" onSubmit={submitRequest}>
          <h3>Request staff change (Admin approval required)</h3>
          <p className="muted">Staff directory is read-only for Managers. Submit a request below so the Admin can approve and apply it.</p>
          <label>Action
            <select value={reqForm.action} onChange={setR('action')}>
              <option value="add">Add new staff member</option>
              <option value="role">Change staff role</option>
              <option value="deactivate">Deactivate staff</option>
              <option value="activate">Activate staff</option>
              <option value="delete">Remove / delete staff</option>
            </select>
          </label>
          {reqForm.action === 'add' ? (
            <>
              <label>Name<input required value={reqForm.name} onChange={setR('name')} /></label>
              <label>Email<input type="email" required value={reqForm.email} onChange={setR('email')} /></label>
              <label>Role<select value={reqForm.role} onChange={setR('role')}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
              <label>Position<input value={reqForm.position} onChange={setR('position')} /></label>
              <label>Phone<input value={reqForm.phone} onChange={setR('phone')} /></label>
            </>
          ) : (
            <>
              <label>Employee
                <select required value={reqForm.targetUser} onChange={setR('targetUser')}>
                  <option value="">Select employee...</option>
                  {users.map((u) => <option key={u._id} value={u._id}>{u.name} ({u.role})</option>)}
                </select>
              </label>
              {reqForm.action === 'role' && (
                <label>New role<select value={reqForm.role} onChange={setR('role')}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
              )}
            </>
          )}
          <label>Reason / note<input value={reqForm.reason} onChange={setR('reason')} placeholder="Why is this change needed?" /></label>
          <button>Send request to Admin</button>
        </form>
      )}

      <h3>Staff directory {!isAdmin && <span className="badge">Read-only</span>}</h3>
      {users.map((u) => (
        <div className="panel row" key={u._id}>
          <span><strong>{u.name}</strong> · {u.email} · <span className="badge">{u.role}</span> {u.position && `· ${u.position}`} {u.phone && `· ${u.phone}`} {!u.isActive && '(inactive)'}</span>
          {isAdmin && u._id !== user._id && (
            <span className="row">
              <select value={u.role} onChange={(e) => run(() => api(`/employees/${u._id}`, { method: 'PUT', token, body: { role: e.target.value } }))}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
              <button className="sm" onClick={() => run(() => api(`/employees/${u._id}`, { method: 'PUT', token, body: { isActive: !u.isActive } }))}>{u.isActive ? 'Deactivate' : 'Activate'}</button>
              <button className="sm danger" onClick={() => window.confirm(`Delete ${u.name}?`) && run(() => api(`/employees/${u._id}`, { method: 'DELETE', token }), 'Employee deleted.')}>Delete</button>
            </span>
          )}
        </div>
      ))}

      {requests.length > 0 && (
        <div className="panel">
          <h3>Staff request history</h3>
          {requests.map((sr) => (
            <div className="row line" key={sr._id}>
              <span>
                {describeReq(sr)} <span className="badge">{sr.status}</span>
                {sr.reviewNote && <span className="muted"> · Admin note: {sr.reviewNote}</span>}
              </span>
              <span className="muted">by {sr.requestedBy?.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
