import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';

const COLORS = { available: '#2e7d32', occupied: '#b00020', reserved: '#e68a00' };

export default function TablesPanel() {
  const { token, user } = useAuth();
  const [tables, setTables] = useState([]);
  const [form, setForm] = useState({ number: '', seats: 4 });
  const [error, setError] = useState('');
  const canManage = ['admin', 'manager'].includes(user.role);

  const load = useCallback(() => api('/tables', { token }).then(setTables).catch((e) => setError(e.message)), [token]);
  useEffect(() => {
    load();
    const socket = getSocket();
    socket.on('tables:changed', load);
    socket.on('orders:changed', load);
    const t = setInterval(load, 30000);
    return () => {
      socket.off('tables:changed', load);
      socket.off('orders:changed', load);
      clearInterval(t);
    };
  }, [load]);
  const run = async (fn) => { setError(''); try { await fn(); await load(); } catch (e) { setError(e.message); } };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {canManage && (
        <form className="panel row" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/tables', { method: 'POST', token, body: { number: Number(form.number), seats: Number(form.seats) } }); setForm({ number: '', seats: 4 }); }); }}>
          <input type="number" min="1" placeholder="Table no." required value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} />
          <input type="number" min="1" placeholder="Seats" required value={form.seats} onChange={(e) => setForm({ ...form, seats: e.target.value })} />
          <button>Add table</button>
        </form>
      )}
      <div className="grid">
        {tables.map((t) => (
          <div className="card" key={t._id} style={{ borderTop: `4px solid ${COLORS[t.status]}` }}>
            <h3>Table {t.number}</h3>
            <p className="muted">{t.seats} seats · <strong style={{ color: COLORS[t.status] }}>{t.status}</strong></p>
            {t.currentOrder && <p>Order {t.currentOrder.reference}</p>}
            <div className="row">
              {t.status === 'available' && <button className="sm" onClick={() => run(() => api(`/tables/${t._id}/status`, { method: 'PATCH', token, body: { status: 'reserved' } }))}>Reserve</button>}
              {t.status === 'reserved' && <button className="sm" onClick={() => run(() => api(`/tables/${t._id}/status`, { method: 'PATCH', token, body: { status: 'available' } }))}>Release</button>}
              {canManage && t.status !== 'occupied' && <button className="sm danger" onClick={() => window.confirm('Delete table?') && run(() => api(`/tables/${t._id}`, { method: 'DELETE', token }))}>Delete</button>}
            </div>
          </div>
        ))}
        {tables.length === 0 && <p className="muted">No tables yet.</p>}
      </div>
    </div>
  );
}
