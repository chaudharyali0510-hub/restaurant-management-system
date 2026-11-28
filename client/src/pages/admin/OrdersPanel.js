import { useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ReceiptIcon } from '../../components/Icons';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

export default function OrdersPanel() {
  const { token, user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [tax, setTax] = useState({ cash: 0, card: 0 });
  const [error, setError] = useState('');
  const canPay = ['admin', 'manager', 'cashier'].includes(user.role);
  const canManageStatus = ['admin', 'manager', 'cashier'].includes(user.role);

  const load = useCallback(() => {
    api('/orders', { token }).then(setOrders).catch((e) => setError(e.message));
    api('/settings').then((s) => setTax({ cash: s.tax?.cash || 0, card: s.tax?.card || 0 })).catch(() => {});
  }, [token]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const visibleOrders = useMemo(() => {
    if (filter === 'all') return orders;
    if (filter === 'active') return orders.filter((o) => !['completed', 'cancelled'].includes(o.status));
    return orders.filter((o) => o.status === filter);
  }, [orders, filter]);

  const selected = useMemo(
    () => visibleOrders.find((o) => o._id === selectedId) || visibleOrders[0] || null,
    [visibleOrders, selectedId]
  );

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

  const isPaid = Boolean(selected && selected.payment?.status === 'paid' && ['cash', 'card'].includes(selected.payment?.method));
  const isFinal = Boolean(selected && ['completed', 'cancelled'].includes(selected.status));

  const renderDetailContent = (showClose) => {
    if (!selected) return null;
    return (
      <>
        <div className="order-header">
          <div className="order-meta">
            <strong className="order-ref" style={{ fontSize: '1.2rem' }}>{selected.reference}</strong>
            <div className="order-tags">
              <span className="order-tag tag-source">{selected.source.toUpperCase()}</span>
              <span className="order-tag tag-type">{selected.orderType}</span>
              <span className="order-tag tag-waiter">Status: {selected.status}</span>
              {isPaid && <span className="order-tag tag-source">Paid: {selected.payment.method.toUpperCase()}</span>}
              {selected.table && <span className="order-tag tag-table">Table {selected.table.number}</span>}
              {selected.waiter && <span className="order-tag tag-waiter">Waiter: {selected.waiter.name}</span>}
              {selected.rider && <span className="order-tag tag-waiter">Rider: {selected.rider.name}</span>}
            </div>
          </div>
          <div className="row" style={{ gap: 10 }}>
            <strong className="order-total" style={{ fontSize: '1.35rem' }}>Rs. {selected.total}</strong>
            {showClose && (
              <button
                type="button"
                className="sm danger modal-close-btn"
                aria-label="Close order details"
                onClick={() => setMobileOpen(false)}
              >
                &times;
              </button>
            )}
          </div>
        </div>

        <p className="muted" style={{ fontSize: '0.85rem', margin: '8px 0 0' }}>
          Placed {new Date(selected.createdAt).toLocaleString()}
        </p>

        {(selected.customer?.name || selected.customer?.phone || selected.customer?.address) && (
          <div className="detail-section">
            <strong>Customer</strong>
            <p style={{ margin: '4px 0 0' }}>
              {[selected.customer.name, selected.customer.phone].filter(Boolean).join(' · ')}
            </p>
            {selected.customer.address && (
              <p className="muted" style={{ margin: '2px 0 0' }}>Address: {selected.customer.address}</p>
            )}
          </div>
        )}

        <div className="detail-section">
          <strong>Items</strong>
          {selected.items.map((i, n) => (
            <div className="row line" key={n}>
              <span>
                <strong>{i.quantity} &times;</strong> {i.name}
                {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                {i.addons?.length > 0 && <div className="muted" style={{ fontSize: '0.82rem' }}>+ {i.addons.join(', ')}</div>}
              </span>
              <span>Rs. {i.price * i.quantity}</span>
            </div>
          ))}
          {selected.notes && <p className="note" style={{ marginTop: 8 }}>Note: {selected.notes}</p>}
        </div>

        <div className="detail-section">
          <div className="row"><span>Subtotal</span><span>Rs. {selected.subtotal}</span></div>
          {selected.deliveryFee > 0 && <div className="row"><span>Delivery Fee</span><span>Rs. {selected.deliveryFee}</span></div>}
          {selected.taxAmount > 0 && (
            <div className="row"><span>Tax ({selected.taxRate}%)</span><span>Rs. {selected.taxAmount}</span></div>
          )}
          <div className="row" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <strong>Total</strong>
            <strong className="order-total">Rs. {selected.total}</strong>
          </div>
        </div>

        <div className="order-actions">
          <div className="row" style={{ gap: 10 }}>
            {canManageStatus && selected.status === 'pending' && (
              <button
                className="bill-btn"
                style={{ background: 'var(--emerald)', color: '#fff' }}
                onClick={() => update(selected._id, { status: 'confirmed' }, selected)}
              >
                Confirm Order
              </button>
            )}
            {canManageStatus && !isFinal && selected.status !== 'pending' && (
              <button
                className="bill-btn"
                style={{ background: 'var(--emerald)', color: '#fff' }}
                disabled={selected.status !== 'ready' || !isPaid}
                title={
                  selected.status !== 'ready'
                    ? 'Order must be marked ready by the kitchen first'
                    : isPaid
                      ? 'Mark order completed'
                      : 'Select Cash or Card payment first'
                }
                onClick={() => update(selected._id, { status: 'completed' }, selected)}
              >
                {selected.status !== 'ready'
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
                onClick={() => window.confirm(`Cancel order ${selected.reference}?`) && update(selected._id, { status: 'cancelled' }, selected)}
              >
                Cancel Order
              </button>
            )}
          </div>

          <button className="bill-btn" onClick={() => showBill(selected._id)}>
            <ReceiptIcon /> Print Bill
          </button>

          {canPay && !isFinal && (
            <div className="row" style={{ gap: 10 }}>
              <button
                className="bill-btn"
                style={{
                  background: selected.payment?.method === 'cash' && isPaid ? 'var(--forest)' : 'var(--emerald)',
                  color: '#fff',
                }}
                onClick={() => update(selected._id, { payment: { method: 'cash', status: 'paid' } }, selected)}
              >
                {selected.payment?.method === 'cash' && isPaid ? '✓ Paid Cash' : `Pay Cash${tax.cash > 0 ? ` (${tax.cash}% tax)` : ''}`}
              </button>
              <button
                className="bill-btn"
                style={{
                  background: selected.payment?.method === 'card' && isPaid ? 'var(--forest)' : 'var(--gold)',
                  color: selected.payment?.method === 'card' && isPaid ? '#fff' : 'var(--forest)',
                }}
                onClick={() => update(selected._id, { payment: { method: 'card', status: 'paid' } }, selected)}
              >
                {selected.payment?.method === 'card' && isPaid ? '✓ Paid Card' : `Pay Card${tax.card > 0 ? ` (${tax.card}% tax)` : ''}`}
              </button>
            </div>
          )}
        </div>
      </>
    );
  };

  return (
    <div>
      {error && <p className="error">{error}</p>}

      <div className="chips" style={{ marginTop: 0 }}>
        {FILTERS.map((f) => (
          <button key={f.key} className={filter === f.key ? 'chip on' : 'chip'} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>

      {visibleOrders.length === 0 ? (
        <p className="muted">No orders match this filter.</p>
      ) : (
        <div className="orders-split">
          {/* Left column: clickable order summary cards */}
          <div className="orders-list">
            {visibleOrders.map((o) => {
              const active = selected && selected._id === o._id;
              const paid = o.payment?.status === 'paid' && ['cash', 'card'].includes(o.payment?.method);
              const itemCount = o.items.reduce((s, i) => s + i.quantity, 0);
              return (
                <button
                  type="button"
                  key={o._id}
                  className={active ? 'order-summary-card active' : 'order-summary-card'}
                  onClick={() => { setSelectedId(o._id); setMobileOpen(true); }}
                >
                  <div className="row" style={{ marginBottom: 6 }}>
                    <strong className="order-ref">{o.reference}</strong>
                    <strong className="order-total" style={{ fontSize: '1.02rem' }}>Rs. {o.total}</strong>
                  </div>
                  <div className="order-tags" style={{ marginBottom: 8 }}>
                    <span className="order-tag tag-source">{o.source.toUpperCase()}</span>
                    <span className="order-tag tag-type">{o.orderType}</span>
                    <span className="order-tag tag-waiter">{o.status}</span>
                    {o.table && <span className="order-tag tag-table">T{o.table.number}</span>}
                    {paid && <span className="order-tag tag-source">Paid</span>}
                  </div>
                  <div className="row muted" style={{ fontSize: '0.84rem' }}>
                    <span>{o.customer?.name || 'Walk-in'} · {itemCount} item{itemCount === 1 ? '' : 's'}</span>
                    <span>{new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right column (desktop): selected order full details & actions */}
          {selected && (
            <div className="panel order-card orders-detail orders-detail-desktop">
              {renderDetailContent(false)}
            </div>
          )}
        </div>
      )}

      {/* Popup modal (small screens only) with cross close button */}
      {mobileOpen && selected && (
        <div className="modal-backdrop orders-detail-modal" onClick={() => setMobileOpen(false)}>
          <div className="modal-box order-card" onClick={(e) => e.stopPropagation()}>
            {renderDetailContent(true)}
          </div>
        </div>
      )}
    </div>
  );
}
