import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ReceiptIcon } from '../../components/Icons';

export default function OrdersPanel() {
  const { token, user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [tax, setTax] = useState({ cash: 0, card: 0 });
  const [error, setError] = useState('');
  const canPay = ['admin', 'manager', 'cashier'].includes(user.role);
  const canManageStatus = ['admin', 'manager', 'cashier'].includes(user.role);

  const load = useCallback(() => {
    api('/orders', { token }).then(setOrders).catch((e) => setError(e.message));
    api('/settings').then((s) => setTax({ cash: s.tax?.cash || 0, card: s.tax?.card || 0 })).catch(() => {});
  }, [token]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const update = async (id, body, order) => {
    setError('');
    if (body.status === 'completed' && order && (order.payment?.status !== 'paid' || !['cash', 'card'].includes(order.payment?.method))) {
      setError(`Order ${order.reference}: please select Cash or Card payment before marking it completed.`);
      return;
    }
    try { await api(`/orders/${id}`, { method: 'PUT', token, body }); load(); } catch (e) { setError(e.message); }
  };

  const showBill = async (id) => {
    try {
      const b = await api(`/orders/${id}/bill`, { token });
      const w = window.open('', '_blank', 'width=380,height=600');
      const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const feeLine = b.deliveryFee > 0 ? `Delivery: Rs. ${b.deliveryFee}\n` : '';
      const taxLine = b.taxAmount > 0 ? `Tax (${b.taxRate}%): Rs. ${b.taxAmount}\n` : '';
      w.document.write(`<pre style="font-family:monospace">${esc(b.restaurant.name)}\n${esc(b.restaurant.address || '')}\n${esc(b.restaurant.phone || '')}\n--------------------------------\nOrder: ${esc(b.reference)}\n${new Date(b.date).toLocaleString()}\n${esc(b.orderType)}\n--------------------------------\n${b.lines.map((l) => `${l.quantity} x ${esc(l.name)}  @${l.price} = ${l.amount}`).join('\n')}\n--------------------------------\nSubtotal: Rs. ${b.subtotal}\n${feeLine}${taxLine}TOTAL: Rs. ${b.total}\nPayment: ${esc(b.payment.method)} (${esc(b.payment.status)})</pre>`);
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
                  {isPaid && <span className="order-tag tag-source">Paid: {o.payment.method.toUpperCase()}</span>}
                  {o.table && <span className="order-tag tag-table">Table {o.table.number}</span>}
                  {o.waiter && <span className="order-tag tag-waiter">Waiter: {o.waiter.name}</span>}
                  {o.rider && <span className="order-tag tag-waiter">Rider: {o.rider.name}</span>}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <strong className="order-total">Rs. {o.total}</strong>
                {o.taxAmount > 0 && (
                  <div className="muted" style={{ fontSize: '0.8rem' }}>
                    Subtotal Rs. {o.subtotal} + Tax ({o.taxRate}%) Rs. {o.taxAmount}
                  </div>
                )}
              </div>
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
                          : 'Select Cash or Card payment first'
                    }
                    onClick={() => update(o._id, { status: 'completed' }, o)}
                  >
                    {o.status !== 'ready'
                      ? 'Waiting for Kitchen (Ready)'
                      : isPaid
                        ? 'Mark Completed'
                        : 'Complete (Pay First)'}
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

              {canPay && !isFinal && (
                <div className="row" style={{ gap: 10 }}>
                  <button
                    className="bill-btn"
                    style={{
                      background: o.payment?.method === 'cash' && isPaid ? 'var(--forest)' : 'var(--emerald)',
                      color: '#fff',
                    }}
                    onClick={() => update(o._id, { payment: { method: 'cash', status: 'paid' } }, o)}
                  >
                    {o.payment?.method === 'cash' && isPaid ? '✓ Paid Cash' : `Pay Cash${tax.cash > 0 ? ` (${tax.cash}% tax)` : ''}`}
                  </button>
                  <button
                    className="bill-btn"
                    style={{
                      background: o.payment?.method === 'card' && isPaid ? 'var(--forest)' : 'var(--gold)',
                      color: o.payment?.method === 'card' && isPaid ? '#fff' : 'var(--forest)',
                    }}
                    onClick={() => update(o._id, { payment: { method: 'card', status: 'paid' } }, o)}
                  >
                    {o.payment?.method === 'card' && isPaid ? '✓ Paid Card' : `Pay Card${tax.card > 0 ? ` (${tax.card}% tax)` : ''}`}
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
