import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const STATUSES = ['pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'];

export default function OrdersPanel() {
  const { token, user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const canPay = ['admin', 'manager', 'cashier'].includes(user.role);

  const load = useCallback(() => api('/orders', { token }).then(setOrders).catch((e) => setError(e.message)), [token]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  const update = async (id, body) => {
    try { await api(`/orders/${id}`, { method: 'PUT', token, body }); load(); } catch (e) { setError(e.message); }
  };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {orders.length === 0 && <p className="muted">No orders yet.</p>}
      {orders.map((o) => (
        <div className="panel" key={o._id}>
          <div className="row">
            <strong>{o.reference}</strong>
            <span className="badge">{o.source}</span>
            <span className="badge">{o.orderType}</span>
            <span>Rs. {o.total}</span>
          </div>
          <p>{o.customer.name} · {o.customer.phone}{o.customer.address ? ` · ${o.customer.address}` : ''}</p>
          <ul>{o.items.map((i, n) => <li key={n}>{i.quantity} x {i.name}</li>)}</ul>
          {o.notes && <p className="muted">Note: {o.notes}</p>}
          <div className="row">
            <label>Status
              <select value={o.status} onChange={(e) => update(o._id, { status: e.target.value })}>
                {STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            {canPay && (
              <label>Payment ({o.payment.status})
                <select value={o.payment.method} onChange={(e) => update(o._id, { payment: { method: e.target.value, status: e.target.value === 'unpaid' ? 'unpaid' : 'paid' } })}>
                  <option value="unpaid">unpaid</option><option value="cash">cash</option><option value="card">card</option>
                </select>
              </label>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
