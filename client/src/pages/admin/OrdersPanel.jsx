import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ReceiptIcon, SearchIcon, CartIcon, PlayIcon, CheckCircleIcon, XCircleIcon, QrIcon } from '../../components/Icons';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

export default function OrdersPanel({ onNewOrder, onAssignRider }) {
  const { token, user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('latest');
  const [tax, setTax] = useState({ cash: 0, card: 0 });
  const [qrModal, setQrModal] = useState(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const canPay = ['admin', 'manager', 'cashier'].includes(user.role);
  const canManageStatus = ['admin', 'manager', 'cashier'].includes(user.role);

  const load = useCallback(() => {
    api('/orders', { token }).then(setOrders).catch((e) => setError(e.message));
    api('/settings').then((s) => setTax({ cash: s.tax?.cash || 0, card: s.tax?.card || 0 })).catch(() => {});
  }, [token]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const counts = useMemo(() => {
    const active = orders.filter((o) => !['completed', 'cancelled'].includes(o.status)).length;
    const completed = orders.filter((o) => o.status === 'completed').length;
    const cancelled = orders.filter((o) => o.status === 'cancelled').length;
    return { total: orders.length, active, completed, cancelled };
  }, [orders]);

  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = orders;
    if (filter === 'active') list = list.filter((o) => !['completed', 'cancelled'].includes(o.status));
    else if (filter !== 'all') list = list.filter((o) => o.status === filter);
    if (q) {
      list = list.filter(
        (o) =>
          (o.reference || '').toLowerCase().includes(q) ||
          (o.customer?.name || '').toLowerCase().includes(q) ||
          (o.customer?.phone || '').toLowerCase().includes(q)
      );
    }
    const sorted = [...list];
    if (sortBy === 'oldest') sorted.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    else if (sortBy === 'highest') sorted.sort((a, b) => (b.total || 0) - (a.total || 0));
    else sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return sorted;
  }, [orders, filter, search, sortBy]);

  const selected = useMemo(
    () => visibleOrders.find((o) => o._id === selectedId) || visibleOrders[0] || null,
    [visibleOrders, selectedId]
  );

  const detailRef = useRef(null);

  // Bi-directional sticky scroll for tall order details:
  // scrolling down scrolls the detail card to its bottom and pins it there;
  // scrolling up immediately brings the top of the detail card back into view and pins it at the top.
  useEffect(() => {
    const card = detailRef.current;
    if (!card) return;
    const TOP_OFFSET = 82;
    const BOTTOM_GAP = 20;
    let currentTop = TOP_OFFSET;
    let lastScrollY = window.scrollY;
    card.style.top = `${TOP_OFFSET}px`;

    const clampCurrent = () => {
      const minTop = Math.min(TOP_OFFSET, window.innerHeight - card.offsetHeight - BOTTOM_GAP);
      if (minTop >= TOP_OFFSET) {
        currentTop = TOP_OFFSET;
      } else {
        currentTop = Math.max(minTop, Math.min(TOP_OFFSET, currentTop));
      }
      card.style.top = `${currentTop}px`;
    };

    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastScrollY;
      lastScrollY = y;
      if (delta === 0) return;

      const splitRect = card.parentElement ? card.parentElement.getBoundingClientRect() : null;
      const minTop = Math.min(TOP_OFFSET, window.innerHeight - card.offsetHeight - BOTTOM_GAP);

      if (minTop >= TOP_OFFSET || (splitRect && splitRect.top >= TOP_OFFSET)) {
        currentTop = TOP_OFFSET;
      } else {
        const rectTop = card.getBoundingClientRect().top;
        const base = Math.max(minTop, Math.min(TOP_OFFSET, rectTop));
        currentTop = Math.max(minTop, Math.min(TOP_OFFSET, base - delta));
      }
      card.style.top = `${currentTop}px`;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', clampCurrent);
    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(clampCurrent);
      ro.observe(card);
    }

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', clampCurrent);
      if (ro) ro.disconnect();
    };
  }, [selected?._id]);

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
      const w = window.open('', '_blank', 'width=380,height=720');
      const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const feeLine = b.deliveryFee > 0 ? `Delivery: Rs. ${b.deliveryFee}\n` : '';
      const taxLine = b.taxAmount > 0 ? `Tax (${b.taxRate}%): Rs. ${b.taxAmount}\n` : '';
      const qrBlock = b.feedback?.qrDataUrl
        ? `<div style="text-align:center;margin-top:14px;padding-top:12px;border-top:1px dashed #666;font-family:monospace">
            <div style="font-size:12px;font-weight:bold;margin-bottom:6px">Enjoyed your meal?</div>
            <img src="${b.feedback.qrDataUrl}" alt="Feedback QR" style="width:150px;height:150px" />
            <div style="font-size:11px;margin-top:4px">Scan to share your feedback</div>
          </div>`
        : '';
      w.document.write(`<pre style="font-family:monospace">${esc(b.restaurant.name)}\n${esc(b.restaurant.address || '')}\n${esc(b.restaurant.phone || '')}\n--------------------------------\nOrder: ${esc(b.reference)}\n${new Date(b.date).toLocaleString()}\n${esc(b.orderType)}\n--------------------------------\n${b.lines.map((l) => `${l.quantity} x ${esc(l.name)}  @${l.price} = ${l.amount}`).join('\n')}\n--------------------------------\nSubtotal: Rs. ${b.subtotal}\n${feeLine}${taxLine}TOTAL: Rs. ${b.total}\nPayment: ${esc(b.payment.method)} (${esc(b.payment.status)})</pre>${qrBlock}`);
      w.document.close();
      w.print();
    } catch (e) { setError(e.message); }
  };

  const showFeedbackQr = async (id) => {
    setError('');
    setCopied(false);
    try {
      const data = await api(`/orders/${id}/feedback-qr`, { token });
      setQrModal(data);
    } catch (e) {
      setError(e.message);
    }
  };

  const copyFeedbackLink = async () => {
    if (!qrModal?.url) return;
    try {
      await navigator.clipboard.writeText(qrModal.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy link');
    }
  };

  const isPaid = Boolean(selected && selected.payment?.status === 'paid' && ['cash', 'card'].includes(selected.payment?.method));
  const isFinal = Boolean(selected && ['completed', 'cancelled'].includes(selected.status));
  const isWebsiteDelivery = Boolean(selected && selected.source === 'website' && selected.orderType === 'delivery');

  const renderDetailContent = (isModal) => {
    if (!selected) return null;
    return (
      <>
        <div className="detail-header-bar">
          <strong>Order Details</strong>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="detail-bar-btn"
              title="Print Bill"
              aria-label="Print Bill"
              onClick={() => showBill(selected._id)}
            >
              <ReceiptIcon />
            </button>
            {selected.orderType === 'dine-in' && selected.status !== 'cancelled' && (
              <button
                type="button"
                className="detail-bar-btn"
                title="Show Dine-in Feedback QR"
                aria-label="Show Dine-in Feedback QR"
                onClick={() => showFeedbackQr(selected._id)}
              >
                <QrIcon />
              </button>
            )}
            {isModal && (
              <button
                type="button"
                className="detail-bar-btn detail-bar-close"
                aria-label="Close order details"
                onClick={() => setMobileOpen(false)}
              >
                &times;
              </button>
            )}
          </div>
        </div>

        <div className="detail-body">
          <div className="row" style={{ alignItems: 'flex-start', marginBottom: 6 }}>
            <strong className="order-ref" style={{ fontSize: '1.12rem' }}>{selected.reference}</strong>
            <span className={`status-dot-pill status-${selected.status}`}>{selected.status}</span>
          </div>

          <div className="row" style={{ marginBottom: 14 }}>
            <strong className="order-total" style={{ fontSize: '1.3rem' }}>Rs. {selected.total}</strong>
            <span className="muted" style={{ fontSize: '0.8rem' }}>
              Placed: {new Date(selected.createdAt).toLocaleString()}
            </span>
          </div>

          <div className="detail-section">
            <div className="detail-label">Order Information</div>
            <div className="order-tags" style={{ marginTop: 6 }}>
              <span className="order-tag tag-source">{selected.source.toUpperCase()}</span>
              <span className="order-tag tag-type">{selected.orderType}</span>
              {isPaid ? (
                <span className="order-tag tag-source">Paid: {selected.payment.method.toUpperCase()}</span>
              ) : isWebsiteDelivery && ['cash', 'card'].includes(selected.payment?.method) ? (
                <span className="order-tag tag-type">Customer chose: {selected.payment.method.toUpperCase()}</span>
              ) : null}
              {selected.table && <span className="order-tag tag-table">Table {selected.table.number}</span>}
              {selected.waiter && <span className="order-tag tag-waiter">Waiter: {selected.waiter.name}</span>}
              {selected.rider && <span className="order-tag tag-waiter">Rider: {selected.rider.name}</span>}
            </div>
          </div>

          {(selected.customer?.name || selected.customer?.phone || selected.customer?.address) && (
            <div className="detail-section">
              <div className="detail-label">Customer</div>
              <p style={{ margin: '4px 0 0', fontWeight: 500 }}>
                {[selected.customer.name, selected.customer.phone].filter(Boolean).join(' · ')}
              </p>
              {selected.customer.address && (
                <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.86rem' }}>
                  {selected.customer.address}
                </p>
              )}
            </div>
          )}

          <div className="detail-section">
            <div className="detail-label">Items ({selected.items.reduce((s, i) => s + i.quantity, 0)})</div>
            {selected.items.map((i, n) => (
              <div className="row line" key={n}>
                <span>
                  <strong>{i.name}</strong>
                  {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                  <span className="muted"> &times;{i.quantity}</span>
                  {i.addons?.length > 0 && <div className="muted" style={{ fontSize: '0.8rem' }}>+ {i.addons.join(', ')}</div>}
                </span>
                <strong>Rs. {i.price * i.quantity}</strong>
              </div>
            ))}
            {selected.notes && <p className="note" style={{ marginTop: 8 }}>Note: {selected.notes}</p>}
          </div>

          <div className="detail-total-box">
            <div className="row" style={{ fontSize: '0.88rem' }}><span>Subtotal</span><span>Rs. {selected.subtotal}</span></div>
            {selected.deliveryFee > 0 && (
              <div className="row" style={{ fontSize: '0.88rem' }}><span>Delivery Fee</span><span>Rs. {selected.deliveryFee}</span></div>
            )}
            {selected.taxAmount > 0 && (
              <div className="row" style={{ fontSize: '0.88rem' }}><span>Tax ({selected.taxRate}%)</span><span>Rs. {selected.taxAmount}</span></div>
            )}
            <div className="row" style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
              <strong>Total Amount</strong>
              <strong style={{ fontSize: '1.12rem', color: 'var(--forest)' }}>Rs. {selected.total}</strong>
            </div>
          </div>

          {canPay && !isFinal && !isWebsiteDelivery && (
            <div className="detail-pay-row">
              <button
                type="button"
                className={selected.payment?.method === 'cash' && isPaid ? 'pay-pill active' : 'pay-pill'}
                onClick={() => update(selected._id, { payment: { method: 'cash', status: 'paid' } }, selected)}
              >
                {selected.payment?.method === 'cash' && isPaid ? '✓ Paid Cash' : `Pay Cash${tax.cash > 0 ? ` (${tax.cash}%)` : ''}`}
              </button>
              <button
                type="button"
                className={selected.payment?.method === 'card' && isPaid ? 'pay-pill active' : 'pay-pill gold-pill'}
                onClick={() => update(selected._id, { payment: { method: 'card', status: 'paid' } }, selected)}
              >
                {selected.payment?.method === 'card' && isPaid ? '✓ Paid Card' : `Pay Card${tax.card > 0 ? ` (${tax.card}%)` : ''}`}
              </button>
            </div>
          )}

          <div className="detail-footer-actions">
            <button type="button" className="btn-outline" onClick={() => showBill(selected._id)}>
              <ReceiptIcon /> Print Bill
            </button>

            {selected.orderType === 'dine-in' && selected.status !== 'cancelled' && (
              <button type="button" className="btn-outline" onClick={() => showFeedbackQr(selected._id)}>
                <QrIcon /> {selected.feedbackSubmitted ? 'QR (Reviewed)' : 'Feedback QR'}
              </button>
            )}

            {canManageStatus && selected.status === 'pending' && (
              <button
                type="button"
                className="btn-amber"
                onClick={() => update(selected._id, { status: 'confirmed' }, selected)}
              >
                Confirm Order
              </button>
            )}

            {canManageStatus && !isFinal && selected.status !== 'pending' && (
              isWebsiteDelivery ? (
                selected.rider ? (
                  <button type="button" className="btn-amber" disabled title="Rider will complete this delivery">
                    Rider: {selected.rider.name}
                  </button>
                ) : onAssignRider ? (
                  <button type="button" className="btn-amber" onClick={onAssignRider}>
                    Assign to Rider
                  </button>
                ) : (
                  <button type="button" className="btn-amber" disabled>
                    Awaiting Rider
                  </button>
                )
              ) : (
                <button
                  type="button"
                  className="btn-amber"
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
                    ? 'Waiting: Ready'
                    : isPaid
                      ? '✓ Mark Completed'
                      : 'Pay First'}
                </button>
              )
            )}
          </div>

          {canManageStatus && !isFinal && !isPaid && (
            <button
              type="button"
              className="btn-cancel-full"
              onClick={() => window.confirm(`Cancel order ${selected.reference}?`) && update(selected._id, { status: 'cancelled' }, selected)}
            >
              Cancel Order
            </button>
          )}
        </div>
      </>
    );
  };

  return (
    <div>
      {/* Top Page Title + Search + New Order */}
      <div className="page-head">
        <div>
          <h1 className="page-title">Orders</h1>
          <p className="page-sub">Manage and track all your restaurant orders</p>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div className="search-box" style={{ minWidth: 250 }}>
            <SearchIcon />
            <input
              type="search"
              placeholder="Search by Order ID, Customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {onNewOrder && (
            <button type="button" onClick={onNewOrder}>+ New Order</button>
          )}
        </div>
      </div>

      {/* 4 KPI Stat Cards */}
      <div className="kpi-grid">
        <div className="kpi-card kpi-emerald">
          <div className="kpi-icon"><CartIcon /></div>
          <div>
            <div className="kpi-num">{counts.total}</div>
            <div className="kpi-label">Total Orders</div>
          </div>
        </div>
        <div className="kpi-card kpi-teal">
          <div className="kpi-icon"><PlayIcon /></div>
          <div>
            <div className="kpi-num">{counts.active}</div>
            <div className="kpi-label">Active Orders</div>
          </div>
        </div>
        <div className="kpi-card kpi-green">
          <div className="kpi-icon"><CheckCircleIcon /></div>
          <div>
            <div className="kpi-num">{counts.completed}</div>
            <div className="kpi-label">Completed</div>
          </div>
        </div>
        <div className="kpi-card kpi-coral">
          <div className="kpi-icon"><XCircleIcon /></div>
          <div>
            <div className="kpi-num">{counts.cancelled}</div>
            <div className="kpi-label">Cancelled</div>
          </div>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {/* Filter Pills + Sort */}
      <div className="row" style={{ marginBottom: 18 }}>
        <div className="chips" style={{ margin: 0 }}>
          {FILTERS.map((f) => (
            <button key={f.key} className={filter === f.key ? 'chip on' : 'chip'} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
        <select
          className="sort-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          aria-label="Sort orders"
        >
          <option value="latest">Sort by: Latest First</option>
          <option value="oldest">Sort by: Oldest First</option>
          <option value="highest">Sort by: Highest Total</option>
        </select>
      </div>

      {visibleOrders.length === 0 ? (
        <div className="panel"><p className="muted" style={{ margin: 0 }}>No orders match this filter.</p></div>
      ) : (
        <div className="orders-split">
          <div className="orders-list">
            {visibleOrders.map((o) => {
              const active = selected && selected._id === o._id;
              const paid = o.payment?.status === 'paid' && ['cash', 'card'].includes(o.payment?.method);
              return (
                <button
                  type="button"
                  key={o._id}
                  className={active ? 'order-summary-card active' : 'order-summary-card'}
                  onClick={() => { setSelectedId(o._id); setMobileOpen(true); }}
                >
                  <div className="row" style={{ marginBottom: 10 }}>
                    <strong className="order-ref">{o.reference}</strong>
                    <strong className="order-total" style={{ fontSize: '1.05rem' }}>Rs. {o.total}</strong>
                  </div>
                  <div className="order-tags" style={{ marginBottom: 12 }}>
                    <span className="order-tag tag-source">{o.source}</span>
                    <span className="order-tag tag-type">{o.orderType}</span>
                    <span className="order-tag tag-waiter">{o.status}</span>
                    {o.table && <span className="order-tag tag-table">T{o.table.number}</span>}
                    {paid && <span className="order-tag tag-source">Paid</span>}
                  </div>
                  <div className="row muted" style={{ fontSize: '0.84rem' }}>
                    <span>
                      {o.customer?.name || 'Walk-in'} &nbsp;&middot;&nbsp;{' '}
                      {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="card-chevron">&rsaquo;</span>
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <div ref={detailRef} className="orders-detail-card orders-detail-desktop">
              {renderDetailContent(false)}
            </div>
          )}
        </div>
      )}

      {mobileOpen && selected && (
        <div className="modal-backdrop orders-detail-modal" onClick={() => setMobileOpen(false)}>
          <div className="modal-box orders-detail-card" style={{ padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ maxHeight: '88vh', overflowY: 'auto' }}>
              {renderDetailContent(true)}
            </div>
          </div>
        </div>
      )}

      {qrModal && (
        <div className="modal-backdrop" onClick={() => setQrModal(null)}>
          <div className="modal-box" style={{ maxWidth: 380, textAlign: 'center', padding: 24 }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ marginBottom: 12 }}>
              <strong>Dine-in Feedback QR</strong>
              <button type="button" className="detail-bar-btn detail-bar-close" aria-label="Close QR modal" onClick={() => setQrModal(null)}>
                &times;
              </button>
            </div>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: '0.88rem' }}>
              Order <strong>{qrModal.reference}</strong>
              {qrModal.tableNumber ? ` · Table ${qrModal.tableNumber}` : ''}
            </p>
            <img
              src={qrModal.qrDataUrl}
              alt={`Feedback QR for ${qrModal.reference}`}
              style={{ width: 220, height: 220, borderRadius: 10, border: '1px solid #eee', padding: 8, background: '#fff' }}
            />
            <p className="muted" style={{ fontSize: '0.82rem', margin: '10px 0 14px' }}>
              {qrModal.submitted
                ? '✓ Customer has already submitted feedback for this order.'
                : 'Have the customer scan this QR code to rate their dine-in experience.'}
            </p>
            <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
              <button type="button" className="btn-outline" onClick={copyFeedbackLink}>
                {copied ? '✓ Copied Link' : 'Copy Link'}
              </button>
              <a
                href={qrModal.url}
                target="_blank"
                rel="noreferrer"
                className="btn-outline"
                style={{ textDecoration: 'none' }}
              >
                Open Form
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
