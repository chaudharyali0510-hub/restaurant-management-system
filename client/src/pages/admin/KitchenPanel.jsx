import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';

const COLS = [
  { status: 'confirmed', title: 'Received', next: 'preparing', label: 'Start preparing' },
  { status: 'preparing', title: 'Preparing', next: 'ready', label: 'Mark ready' },
  { status: 'ready', title: 'Ready', next: null },
];

export default function KitchenPanel() {
  const { token, user } = useAuth();
  const isKitchen = user?.role === 'kitchen';
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(() => api('/kitchen/orders', { token }).then(setOrders).catch((e) => setError(e.message)), [token]);
  useEffect(() => {
    load();
    const socket = getSocket();
    socket.on('orders:changed', load);
    const t = setInterval(load, 30000);
    return () => {
      socket.off('orders:changed', load);
      clearInterval(t);
    };
  }, [load]);

  const move = async (id, status) => {
    setError('');
    try { await api(`/kitchen/orders/${id}/status`, { method: 'PATCH', token, body: { status } }); load(); } catch (e) { setError(e.message); }
  };

  return (
    <div>
      {!isKitchen && (
        <div className="panel notice-banner">
          <strong>Live Kitchen Queue (Read-only)</strong> — Only Kitchen Staff can mark orders as Preparing or Ready.
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="kitchen">
        {COLS.map((c) => (
          <div key={c.status}>
            <h3>{c.title} ({orders.filter((o) => o.status === c.status).length})</h3>
            {orders.filter((o) => o.status === c.status).map((o) => (
              <div className="panel" key={o._id}>
                <div className="row">
                  <strong>{o.reference.slice(-6)}</strong>
                  <span className="badge">{o.source}</span>
                  <span className="badge">{o.orderType}{o.table ? ` · T${o.table.number}` : ''}</span>
                </div>
                <ul>
                  {o.items.map((i, n) => (
                    <li key={n}>
                      <strong>{i.quantity} x</strong> {i.name}
                      {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                      {i.addons?.length > 0 && <div className="muted" style={{ fontSize: '0.84rem' }}>+ {i.addons.join(', ')}</div>}
                    </li>
                  ))}
                </ul>
                {o.notes && <p className="note">Note: {o.notes}</p>}
                <p className="muted">{new Date(o.createdAt).toLocaleTimeString()}</p>
                {isKitchen && c.next && <button onClick={() => move(o._id, c.next)}>{c.label}</button>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
