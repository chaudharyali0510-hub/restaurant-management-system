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

  const showBill = async (id) => {
    try {
      const b = await api(`/orders/${id}/bill`, { token });
      const w = window.open('', '_blank', 'width=380,height=600');
      const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      w.document.write(`<pre style="font-family:monospace">${esc(b.restaurant.name)}\n${esc(b.restaurant.address || '')}\n${esc(b.restaurant.phone || '')}\n--------------------------------\nOrder: ${esc(b.reference)}\n${new Date(b.date).toLocaleString()}\n${esc(b.orderType)}\n--------------------------------\n${b.lines.map((l) => `${l.quantity} x ${esc(l.name)}  @${l.price} = ${l.amount}`).join('\n')}\n--------------------------------\nTOTAL: Rs. ${b.total}\nPayment: ${esc(b.payment.method)} (${esc(b.payment.status)})</pre>`);
      w.document.close();
      w.print();
    } catch (e) { setError(e.message); }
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
            {o.table && <span className="badge">Table {o.table.number}</span>}
            {o.waiter && <span className="badge">Waiter: {o.waiter.name}</span>}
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
            <button className="sm" onClick={() => showBill(o._id)}>Bill</button>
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

