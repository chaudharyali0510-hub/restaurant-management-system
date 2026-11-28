import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ReceiptIcon } from '../../components/Icons';

export default function OrdersPanel() {
  const { token, user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const canPay = ['admin', 'manager', 'cashier'].includes(user.role);
  const canManageStatus = ['admin', 'manager', 'cashier'].includes(user.role);

  const load = useCallback(() => api('/orders', { token }).then(setOrders).catch((e) => setError(e.message)), [token]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const update = async (id, body, order) => {
    setError('');
    if (body.status === 'completed' && order && (order.payment?.status !== 'paid' || !['cash', 'card'].includes(order.payment?.method))) {
      setError(`Order ${order.reference}: please select a payment method (cash or card) before marking it completed.`);
      return;
    }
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
      {orders.map((o) => {
        const isPaid = o.payment?.status === 'paid' && ['cash', 'card'].includes(o.payment?.method);
        const isFinal = ['completed', 'cancelled'].includes(o.status);
        return (
          <div className="panel order-card" key={o._id}>
            <div className="order-header">
              <div className="order-meta">
                <strong className="order-ref">{o.reference}</strong>
                <div className="order-tags">
                  <span className="order-tag tag-source">{o.source.toUpperCase()}</span>
                  <span className="order-tag tag-type">{o.orderType}</span>
                  <span className="order-tag tag-waiter">Status: {o.status}</span>
                  {o.table && <span className="order-tag tag-table">Table {o.table.number}</span>}
                  {o.waiter && <span className="order-tag tag-waiter">Waiter: {o.waiter.name}</span>}
                  {o.rider && <span className="order-tag tag-waiter">Rider: {o.rider.name}</span>}
                </div>
              </div>
              <strong className="order-total">Rs. {o.total}</strong>
            </div>

            {(o.customer?.name || o.customer?.phone) && (
              <p className="muted" style={{ margin: '10px 0 6px' }}>
                {[o.customer.name, o.customer.phone, o.customer.address].filter(Boolean).join(' · ')}
              </p>
            )}
            <ul className="order-items">
              {o.items.map((i, n) => (
                <li key={n}>
                  <strong>{i.quantity} &times;</strong> {i.name}
                  {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                  {i.addons?.length > 0 && <span className="muted"> (+ {i.addons.join(', ')})</span>}
                </li>
              ))}
            </ul>
            {o.notes && <p className="note">Note: {o.notes}</p>}

            <div className="order-actions">
              <div className="row" style={{ gap: 10 }}>
                {canManageStatus && o.status === 'pending' && (
                  <button
                    className="bill-btn"
                    style={{ background: 'var(--emerald)', color: '#fff' }}
                    onClick={() => update(o._id, { status: 'confirmed' }, o)}
                  >
                    Confirm Order
                  </button>
                )}
                {canManageStatus && !isFinal && o.status !== 'pending' && (
                  <button
                    className="bill-btn"
                    style={{ background: 'var(--emerald)', color: '#fff' }}
                    disabled={o.status !== 'ready' || !isPaid}
                    title={
                      o.status !== 'ready'
                        ? 'Order must be marked ready by the kitchen first'
                        : isPaid
                          ? 'Mark order completed'
                          : 'Select payment method first'
                    }
                    onClick={() => update(o._id, { status: 'completed' }, o)}
                  >
                    {o.status !== 'ready'
                      ? 'Waiting for Kitchen (Ready)'
                      : isPaid
                        ? 'Mark Completed'
                        : 'Complete (Select Payment First)'}
                  </button>
                )}
                {canManageStatus && !isFinal && !isPaid && (
                  <button
                    className="bill-btn danger"
                    style={{ background: 'var(--terracotta)', color: '#fff' }}
                    onClick={() => window.confirm(`Cancel order ${o.reference}?`) && update(o._id, { status: 'cancelled' }, o)}
                  >
                    Cancel Order
                  </button>
                )}
              </div>

              <button className="bill-btn" onClick={() => showBill(o._id)}>
                <ReceiptIcon /> Print Bill
              </button>

              {canPay && (
                <label className="order-control">
                  <span>Payment ({o.payment.status})</span>
                  <select
                    value={o.payment.method}
                    onChange={(e) => update(o._id, { payment: { method: e.target.value, status: e.target.value === 'unpaid' ? 'unpaid' : 'paid' } }, o)}
                  >
                    <option value="unpaid">unpaid</option>
                    <option value="cash">cash</option>
                    <option value="card">card</option>
                  </select>
                </label>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
