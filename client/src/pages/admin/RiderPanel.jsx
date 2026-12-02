import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

export default function RiderPanel() {
  const { token } = useAuth();
  const [rider, setRider] = useState({ isAvailable: true, unavailabilityReason: '', unavailableSince: null });
  const [orders, setOrders] = useState([]);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    api('/riders/my-orders', { token })
      .then((d) => {
        setRider(d.rider);
        setOrders(d.orders || []);
      })
      .catch((e) => setError(e.message));
  }, [token]);

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  const setAvailability = async (isAvailable) => {
    setError('');
    setMsg('');
    try {
      const updated = await api('/riders/me/availability', {
        method: 'PATCH',
        token,
        body: { isAvailable, reason },
      });
      setRider((r) => ({ ...r, ...updated }));
      setReason('');
      setMsg(isAvailable ? 'You are now marked as Available.' : 'You are now marked as Unavailable.');
    } catch (e) {
      setError(e.message);
    }
  };

  const advance = async (orderId, deliveryStatus, paymentMethod) => {
    setError('');
    setMsg('');
    try {
      await api(`/riders/orders/${orderId}/delivery-status`, {
        method: 'PATCH',
        token,
        body: { deliveryStatus, ...(paymentMethod && { paymentMethod }) },
      });
      setMsg(`Order marked as ${deliveryStatus.replace('_', ' ')}.`);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {msg && <p>{msg}</p>}

      <div className="panel" style={{ borderLeft: `4px solid ${rider.isAvailable ? 'var(--emerald)' : 'var(--terracotta)'}` }}>
        <div className="row" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>My Availability</h3>
          <span className={`order-tag ${rider.isAvailable ? 'tag-source' : 'tag-table'}`}>
            {rider.isAvailable ? 'Available for Deliveries' : 'Unavailable'}
          </span>
        </div>

        {rider.isAvailable ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAvailability(false);
            }}
          >
            <label>
              Cannot deliver right now? Write the situation / reason:
              <textarea
                required
                rows={2}
                placeholder="e.g. Bike puncture, heavy rain, personal emergency..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <button className="danger">Mark Myself Unavailable</button>
          </form>
        ) : (
          <div>
            <p className="note" style={{ margin: '6px 0' }}>
              Recorded situation: {rider.unavailabilityReason}
            </p>
            {rider.unavailableSince && (
              <p className="muted" style={{ fontSize: '0.85rem' }}>
                Unavailable since {new Date(rider.unavailableSince).toLocaleString()}
              </p>
            )}
            <button onClick={() => setAvailability(true)}>Mark Myself Available Again</button>
          </div>
        )}
      </div>

      <h3>My Assigned Orders ({orders.length})</h3>
      {orders.length === 0 && <p className="muted">No orders assigned to you yet.</p>}
      {orders.map((o) => (
        <div className="panel order-card" key={o._id}>
          <div className="order-header">
            <div className="order-meta">
              <strong className="order-ref">{o.reference}</strong>
              <div className="order-tags">
                <span className="order-tag tag-type">{o.deliveryStatus.replace('_', ' ')}</span>
                <span className="order-tag tag-source">Order: {o.status}</span>
                <span className="order-tag tag-waiter">Payment: {o.payment?.status}</span>
              </div>
            </div>
            <strong className="order-total">Rs. {o.total}</strong>
          </div>

          <p style={{ margin: '10px 0 4px' }}>
            <strong>Customer:</strong> {o.customer?.name} · {o.customer?.phone}
          </p>
          <p style={{ margin: '0 0 10px' }}>
            <strong>Delivery Address:</strong> {o.customer?.address || 'Not provided'}
          </p>
          <ul className="order-items">
            {o.items.map((i, idx) => (
              <li key={idx}>
                <strong>{i.quantity} &times;</strong> {i.name}
                {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                {i.addons?.length > 0 && <span className="muted"> (+ {i.addons.join(', ')})</span>}
              </li>
            ))}
          </ul>
          {o.notes && <p className="note">Note: {o.notes}</p>}

          <div className="order-actions">
            {o.deliveryStatus === 'assigned' && (
              o.status === 'ready' ? (
                <button onClick={() => advance(o._id, 'picked_up')}>Mark Picked Up</button>
              ) : (
                <button disabled title="Waiting for kitchen staff to mark this order ready">
                  Waiting for Kitchen (Ready)
                </button>
              )
            )}
            {o.deliveryStatus === 'picked_up' && (
              o.status !== 'ready' ? (
                <span className="order-tag tag-table">Waiting for Kitchen (Ready)</span>
              ) : o.payment?.status === 'paid' ? (
                <button className="gold" onClick={() => advance(o._id, 'delivered')}>Mark Delivered</button>
              ) : ['cash', 'card'].includes(o.payment?.method) ? (
                <button className="gold" onClick={() => advance(o._id, 'delivered')}>
                  Confirm {o.payment.method.toUpperCase()} Collected &amp; Mark Delivered
                </button>
              ) : (
                <div className="row" style={{ gap: 10 }}>
                  <button onClick={() => advance(o._id, 'delivered', 'cash')}>
                    Collect Cash &amp; Mark Delivered
                  </button>
                  <button className="gold" onClick={() => advance(o._id, 'delivered', 'card')}>
                    Collect Card &amp; Mark Delivered
                  </button>
                </div>
              )
            )}
            {o.deliveryStatus === 'delivered' && (
              <span className="order-tag tag-source">Delivered · Paid ({o.payment?.method})</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
