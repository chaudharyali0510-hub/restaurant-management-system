import { useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';
import { ReceiptIcon, SearchIcon, CartIcon, PlayIcon, CheckCircleIcon, XCircleIcon, QrIcon } from '../../components/Icons';
import CustomizeModal from '../../components/CustomizeModal';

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
  const [stockWarning, setStockWarning] = useState(null); // { id, body, order, reasons }
  const [discType, setDiscType] = useState('amount'); // amount | percent
  const [discValue, setDiscValue] = useState('');
  const [discReason, setDiscReason] = useState('');
  const [discBusy, setDiscBusy] = useState(false);
  const [editModal, setEditModal] = useState(null); // { order, lines, notes }
  const [menuList, setMenuList] = useState([]);
  const [menuQuery, setMenuQuery] = useState('');
  const [customizingDish, setCustomizingDish] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [error, setError] = useState('');
  const canPay = ['admin', 'manager', 'cashier'].includes(user.role);
  const canManageStatus = ['admin', 'manager', 'cashier'].includes(user.role);
  const canDiscount = ['admin', 'manager'].includes(user.role);

  const load = useCallback(() => {
    api('/orders', { token }).then(setOrders).catch((e) => setError(e.message));
    api('/settings').then((s) => setTax({ cash: s.tax?.cash || 0, card: s.tax?.card || 0 })).catch(() => {});
  }, [token]);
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
    () => orders.find((o) => o._id === selectedId) || null,
    [orders, selectedId]
  );

  // Close Order Details modal on Escape (unless a child modal is open)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !editModal && !stockWarning && !qrModal) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editModal, stockWarning, qrModal]);

  const update = async (id, body, order) => {
    setError('');
    if (body.status === 'completed' && order && (order.payment?.status !== 'paid' || !['cash', 'card'].includes(order.payment?.method))) {
      setError(`Order ${order.reference}: please select Cash or Card payment before marking it completed.`);
      return;
    }
    try {
      await api(`/orders/${id}`, { method: 'PUT', token, body });
      setStockWarning(null);
      load();
    } catch (e) {
      if (e.data?.code === 'INSUFFICIENT_STOCK') {
        setStockWarning({
          id,
          body,
          order,
          reasons: Array.isArray(e.data.reasons) && e.data.reasons.length ? e.data.reasons : [e.message],
        });
      } else {
        setError(e.message);
      }
    }
  };

  const applyDiscount = async (e, overrideValue) => {
    if (e) e.preventDefault();
    if (!selected) return;
    setError('');
    setDiscBusy(true);
    try {
      const value = overrideValue !== undefined ? overrideValue : Number(discValue);
      await api(`/orders/${selected._id}/discount`, {
        method: 'PATCH',
        token,
        body: { type: overrideValue !== undefined ? 'amount' : discType, value, reason: overrideValue === 0 ? '' : discReason },
      });
      if (overrideValue === 0) {
        setDiscValue('');
        setDiscReason('');
      }
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setDiscBusy(false);
    }
  };

  useEffect(() => {
    setDiscValue(selected?.discount ? String(selected.discount) : '');
    setDiscType('amount');
    setDiscReason(selected?.discountReason || '');
  }, [selected?._id, selected?.discount, selected?.discountReason]);

  const openEditPosOrder = async (order) => {
    setError('');
    setMenuQuery('');
    if (menuList.length === 0) {
      api('/menu').then(setMenuList).catch(() => {});
    }
    setEditModal({
      order,
      notes: order.notes || '',
      lines: (order.items || []).map((i) => ({
        key: `${i.menuItem}|${i.portion || ''}|${(i.addons || []).slice().sort().join(',')}`,
        menuItem: i.menuItem,
        name: i.name,
        portion: i.portion || undefined,
        addons: i.addons || [],
        price: i.price,
        quantity: i.quantity,
      })),
    });
  };

  const addDishToEdit = (dish, opts) => {
    const portion = opts?.portion;
    const addons = opts?.addons || [];
    const price = opts?.unitPrice ?? dish.price;
    const addQty = Math.max(1, Number(opts?.quantity) || 1);
    const key = `${dish._id}|${portion || ''}|${addons.slice().sort().join(',')}`;
    setEditModal((prev) => {
      if (!prev) return prev;
      const hit = prev.lines.find((l) => l.key === key);
      const lines = hit
        ? prev.lines.map((l) => (l.key === key ? { ...l, quantity: l.quantity + addQty } : l))
        : [...prev.lines, { key, menuItem: dish._id, name: dish.name, portion, addons, price, quantity: addQty }];
      return { ...prev, lines };
    });
  };

  const updateEditQty = (key, qty) => {
    setEditModal((prev) => {
      if (!prev) return prev;
      const lines = qty <= 0
        ? prev.lines.filter((l) => l.key !== key)
        : prev.lines.map((l) => (l.key === key ? { ...l, quantity: qty } : l));
      return { ...prev, lines };
    });
  };

  const saveEditPosOrder = async (forceStock = false) => {
    if (!editModal || editModal.lines.length === 0) return;
    setError('');
    setEditBusy(true);
    try {
      await api(`/orders/${editModal.order._id}/items`, {
        method: 'PUT',
        token,
        body: {
          notes: editModal.notes,
          ...(forceStock && { forceStock: true }),
          items: editModal.lines.map((l) => ({
            menuItem: l.menuItem,
            quantity: l.quantity,
            ...(l.portion && { portion: l.portion }),
            ...(l.addons?.length > 0 && { addons: l.addons }),
          })),
        },
      });
      setEditModal(null);
      load();
    } catch (e) {
      if (e.data?.code === 'INSUFFICIENT_STOCK') {
        const reasons = (e.data.reasons || [e.message]).map((r) => `• ${r}`).join('\n');
        if (window.confirm(`Order cannot be completed cleanly due to the following reason(s):\n\n${reasons}\n\nStill want to continue?`)) {
          setEditBusy(false);
          return saveEditPosOrder(true);
        }
      } else {
        setError(e.message);
      }
    } finally {
      setEditBusy(false);
    }
  };

  const showBill = async (id) => {
    try {
      const b = await api(`/orders/${id}/bill`, { token });
      const w = window.open('', '_blank', 'width=380,height=720');
      const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const discountLine = b.discount > 0 ? `Discount (Dine-in): -Rs. ${b.discount}\n` : '';
      const feeLine = b.deliveryFee > 0 ? `Delivery: Rs. ${b.deliveryFee}\n` : '';
      const bothTaxLines =
        `Cash Tax (${b.cashTaxRate}%): Rs. ${b.cashTaxAmount}\n` +
        `TOTAL (CASH): Rs. ${b.cashTotal}\n` +
        `--------------------------------\n` +
        `Card Tax (${b.cardTaxRate}%): Rs. ${b.cardTaxAmount}\n` +
        `TOTAL (CARD): Rs. ${b.cardTotal}\n`;
      const paidSummary =
        b.payment?.status === 'paid' && ['cash', 'card'].includes(b.payment?.method)
          ? `--------------------------------\nPAID (${b.payment.method.toUpperCase()}): Rs. ${b.total}\n`
          : '';
      const qrBlock = b.feedback?.qrDataUrl
        ? `<div style="text-align:center;margin-top:14px;padding-top:12px;border-top:1px dashed #666;font-family:monospace">
            <div style="font-size:12px;font-weight:bold;margin-bottom:6px">Enjoyed your meal?</div>
            <img src="${b.feedback.qrDataUrl}" alt="Feedback QR" style="width:150px;height:150px" />
            <div style="font-size:11px;margin-top:4px">Scan to share your feedback</div>
          </div>`
        : '';
      w.document.write(`<pre style="font-family:monospace">${esc(b.restaurant.name)}\n${esc(b.restaurant.address || '')}\n${esc(b.restaurant.phone || '')}\n--------------------------------\nOrder: ${esc(b.reference)}\n${new Date(b.date).toLocaleString()}\n${esc(b.orderType)}\n--------------------------------\n${b.lines.map((l) => `${l.quantity} x ${esc(l.name)}  @${l.price} = ${l.amount}`).join('\n')}\n--------------------------------\nSubtotal: Rs. ${b.subtotal}\n${discountLine}${feeLine}${bothTaxLines}${paidSummary}Payment: ${esc(b.payment.method)} (${esc(b.payment.status)})</pre>${qrBlock}`);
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

          {(() => {
            const sub = Number(selected.subtotal) || 0;
            const disc = Number(selected.discount) || 0;
            const fee = Number(selected.deliveryFee) || 0;
            const base = Math.max(0, sub - disc) + fee;
            const cashTaxAmt = Math.round((sub * (tax.cash || 0)) / 100);
            const cardTaxAmt = Math.round((sub * (tax.card || 0)) / 100);
            const cashTot = base + cashTaxAmt;
            const cardTot = base + cardTaxAmt;
            return (
              <div className="detail-total-box">
                <div className="row" style={{ fontSize: '0.88rem' }}><span>Subtotal</span><span>Rs. {sub}</span></div>
                {disc > 0 && (
                  <div className="row" style={{ fontSize: '0.88rem', color: '#15803d' }}>
                    <span>Discount{selected.discountReason ? ` (${selected.discountReason})` : ''}</span>
                    <span>-Rs. {disc}</span>
                  </div>
                )}
                {fee > 0 && (
                  <div className="row" style={{ fontSize: '0.88rem' }}><span>Delivery Fee</span><span>Rs. {fee}</span></div>
                )}

                <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed var(--border)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div className="row" style={{ fontSize: '0.84rem' }}>
                    <span>Cash Tax ({tax.cash}%)</span>
                    <span>Rs. {cashTaxAmt}</span>
                  </div>
                  <div className="row" style={{ fontSize: '0.94rem', fontWeight: 700, color: selected.payment?.method === 'cash' ? 'var(--forest)' : 'inherit' }}>
                    <span>Total (Cash){selected.payment?.method === 'cash' && isPaid ? ' ✓' : ''}</span>
                    <span>Rs. {cashTot}</span>
                  </div>
                </div>

                <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed var(--border)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div className="row" style={{ fontSize: '0.84rem' }}>
                    <span>Card Tax ({tax.card}%)</span>
                    <span>Rs. {cardTaxAmt}</span>
                  </div>
                  <div className="row" style={{ fontSize: '0.94rem', fontWeight: 700, color: selected.payment?.method === 'card' ? 'var(--forest)' : 'inherit' }}>
                    <span>Total (Card){selected.payment?.method === 'card' && isPaid ? ' ✓' : ''}</span>
                    <span>Rs. {cardTot}</span>
                  </div>
                </div>
              </div>
            );
          })()}

          {canDiscount && selected.orderType === 'dine-in' && !isFinal && (
            <form className="detail-section" onSubmit={applyDiscount} style={{ marginTop: 10 }}>
              <div className="detail-label" style={{ marginBottom: 6 }}>Dine-in Bill Discount (Items total only; tax unchanged)</div>
              <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                <select
                  value={discType}
                  onChange={(e) => setDiscType(e.target.value)}
                  style={{ width: 78, margin: 0, padding: '6px 8px' }}
                  aria-label="Discount type"
                >
                  <option value="amount">Rs.</option>
                  <option value="percent">%</option>
                </select>
                <input
                  type="number"
                  min="0"
                  max={discType === 'percent' ? 100 : selected.subtotal}
                  placeholder={discType === 'percent' ? 'e.g. 10' : 'e.g. 200'}
                  value={discValue}
                  onChange={(e) => setDiscValue(e.target.value)}
                  style={{ margin: 0, padding: '6px 8px', flex: 1 }}
                />
                <button type="submit" className="sm" disabled={discBusy || discValue === ''}>
                  {discBusy ? '...' : 'Apply'}
                </button>
                {selected.discount > 0 && (
                  <button type="button" className="sm danger" disabled={discBusy} onClick={() => applyDiscount(null, 0)}>
                    Clear
                  </button>
                )}
              </div>
              <input
                placeholder="Reason (optional, e.g. VIP / Loyalty)"
                value={discReason}
                onChange={(e) => setDiscReason(e.target.value)}
                style={{ marginTop: 6, marginBottom: 0, padding: '6px 8px', fontSize: '0.82rem' }}
              />
            </form>
          )}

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

            {canDiscount && selected.source === 'pos' && !isPaid && selected.status !== 'cancelled' && (
              <button type="button" className="btn-outline" onClick={() => openEditPosOrder(selected)}>
                Edit / Add Items
              </button>
            )}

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
        <div className="orders-grid-full">
          {visibleOrders.map((o) => {
            const active = mobileOpen && selected && selected._id === o._id;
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
      )}

      {mobileOpen && selected && (
        <div className="modal-backdrop orders-modal-backdrop" onClick={() => setMobileOpen(false)}>
          <div className="modal-box orders-detail-card orders-modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ maxHeight: '88vh', overflowY: 'auto' }}>
              {renderDetailContent(true)}
            </div>
          </div>
        </div>
      )}

      {editModal && (
        <div className="modal-backdrop" onClick={() => !editBusy && setEditModal(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 760, width: '95vw' }}>
            <div className="row" style={{ marginBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0 }}>Edit POS Order — {editModal.order.reference}</h3>
                <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.84rem' }}>
                  Adjust quantities, remove items, or add new dishes before the bill is paid.
                </p>
              </div>
              <button type="button" className="sm danger" onClick={() => setEditModal(null)}>&times;</button>
            </div>

            <div className="two" style={{ gap: 16, alignItems: 'start' }}>
              <div>
                <strong style={{ display: 'block', marginBottom: 8 }}>Current Order Items ({editModal.lines.reduce((s, l) => s + l.quantity, 0)})</strong>
                {editModal.lines.length === 0 ? (
                  <p className="muted">Order must have at least 1 item (or cancel the order instead).</p>
                ) : (
                  <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {editModal.lines.map((l) => (
                      <div className="row line" key={l.key} style={{ gap: 8 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong>{l.name}</strong>
                          {l.portion && <span className="badge" style={{ marginLeft: 6 }}>{l.portion}</span>}
                          {l.addons?.length > 0 && <div className="muted" style={{ fontSize: '0.78rem' }}>+ {l.addons.join(', ')}</div>}
                          <div className="muted" style={{ fontSize: '0.8rem' }}>Rs. {l.price} each</div>
                        </div>
                        <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                          <button type="button" className="sm" onClick={() => updateEditQty(l.key, l.quantity - 1)}>−</button>
                          <span style={{ minWidth: 22, textAlign: 'center', fontWeight: 700 }}>{l.quantity}</span>
                          <button type="button" className="sm" onClick={() => updateEditQty(l.key, l.quantity + 1)}>+</button>
                          <button type="button" className="sm danger" onClick={() => updateEditQty(l.key, 0)}>&times;</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <label style={{ marginTop: 10 }}>
                  Order Notes
                  <input
                    value={editModal.notes}
                    onChange={(e) => setEditModal((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Optional kitchen notes..."
                  />
                </label>

                <div className="row" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                  <span>New Subtotal</span>
                  <strong>Rs. {editModal.lines.reduce((s, l) => s + l.price * l.quantity, 0)}</strong>
                </div>
              </div>

              <div>
                <strong style={{ display: 'block', marginBottom: 8 }}>Add More Dishes</strong>
                <input
                  type="search"
                  placeholder="Search menu..."
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                  style={{ marginBottom: 8 }}
                />
                <div style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {menuList
                    .filter((m) => !menuQuery.trim() || m.name.toLowerCase().includes(menuQuery.trim().toLowerCase()))
                    .map((m) => {
                      const hasCustom = (m.portions?.length || 0) > 0 || (m.addons?.length || 0) > 0;
                      const minP = m.portions?.length > 0 ? Math.min(...m.portions.map((p) => p.price)) : m.price;
                      return (
                        <div className="row line" key={m._id} style={{ gap: 8 }}>
                          <span>
                            <strong>{m.name}</strong>
                            <span className="muted" style={{ marginLeft: 6, fontSize: '0.82rem' }}>
                              {m.portions?.length > 0 ? `From Rs. ${minP}` : `Rs. ${m.price}`}
                            </span>
                          </span>
                          <button
                            type="button"
                            className="sm"
                            onClick={() => (hasCustom ? setCustomizingDish(m) : addDishToEdit(m))}
                          >
                            + Add
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end', gap: 10, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn-outline" onClick={() => setEditModal(null)} disabled={editBusy}>
                Cancel
              </button>
              <button
                type="button"
                disabled={editBusy || editModal.lines.length === 0}
                onClick={() => saveEditPosOrder(false)}
              >
                {editBusy ? 'Saving...' : 'Save Order Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {customizingDish && (
        <CustomizeModal
          item={customizingDish}
          actionLabel="Add to order"
          onClose={() => setCustomizingDish(null)}
          onConfirm={(opts) => {
            addDishToEdit(customizingDish, opts);
            setCustomizingDish(null);
          }}
        />
      )}

      {stockWarning && (
        <div className="modal-backdrop" onClick={() => setStockWarning(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0, color: '#92400e' }}>Insufficient Stock Warning</h3>
            <p style={{ marginTop: 4, fontSize: '0.92rem' }}>
              Order <strong>{stockWarning.order?.reference}</strong> cannot be completed cleanly due to the following reason(s):
            </p>
            <ul style={{ margin: '10px 0 14px', paddingLeft: 20, fontSize: '0.88rem', color: '#991b1b' }}>
              {stockWarning.reasons.map((r, idx) => (
                <li key={idx} style={{ marginBottom: 4 }}>{r}</li>
              ))}
            </ul>
            <p style={{ fontWeight: 600, marginBottom: 14 }}>Still want to continue?</p>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn-outline" onClick={() => setStockWarning(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="prof-btn-warn"
                onClick={() => update(stockWarning.id, { ...stockWarning.body, forceStock: true }, stockWarning.order)}
              >
                Yes, Continue Anyway
              </button>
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
