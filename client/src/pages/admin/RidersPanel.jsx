import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

export default function RidersPanel({ onChange }) {
  const { token } = useAuth();
  const [data, setData] = useState({ available: [], unavailable: [], unassignedOrders: [], assignedOrders: [] });
  const [subTab, setSubTab] = useState('available');
  const [picks, setPicks] = useState({});
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    api('/riders', { token })
      .then(setData)
      .catch((e) => setError(e.message));
  }, [token]);

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  const assign = async (riderId) => {
    const orderId = picks[riderId];
    if (!orderId) return;
    setError('');
    setMsg('');
    try {
      const updated = await api('/riders/assign', { method: 'POST', token, body: { orderId, riderId } });
      setMsg(`Order ${updated.reference} assigned to ${updated.rider?.name}.`);
      setPicks((p) => ({ ...p, [riderId]: '' }));
      load();
      if (onChange) onChange();
    } catch (e) {
      setError(e.message);
    }
  };

  const unassign = async (orderId) => {
    if (!window.confirm('Unassign this rider from the order?')) return;
    setError('');
    setMsg('');
    try {
      await api(`/riders/orders/${orderId}/unassign`, { method: 'PATCH', token });
      setMsg('Order unassigned and returned to the queue.');
      load();
      if (onChange) onChange();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {msg && <p>{msg}</p>}

      <div className="chips" style={{ marginTop: 0 }}>
        <button className={subTab === 'available' ? 'chip on' : 'chip'} onClick={() => setSubTab('available')}>
          Available Riders ({data.available.length})
        </button>
        <button className={subTab === 'unavailable' ? 'chip on' : 'chip'} onClick={() => setSubTab('unavailable')}>
          Unavailable Riders ({data.unavailable.length})
        </button>
      </div>

      {subTab === 'available' && (
        <div>
          {data.available.length === 0 && (
            <p className="muted">No available riders right now. Create accounts with role "rider" in the Staff tab.</p>
          )}
          {data.available.map((r) => (
            <div className="panel" key={r._id}>
              <div className="row">
                <div>
                  <strong>{r.name}</strong> {r.phone && `· ${r.phone}`}
                  <div className="order-tags" style={{ marginTop: 6 }}>
                    <span className="order-tag tag-source">Available</span>
                    <span className="order-tag tag-type">{r.activeOrders} active deliver{r.activeOrders === 1 ? 'y' : 'ies'}</span>
                  </div>
                </div>
                {data.unassignedOrders.length > 0 ? (
                  <div className="row">
                    <select
                      value={picks[r._id] || ''}
                      onChange={(e) => setPicks((p) => ({ ...p, [r._id]: e.target.value }))}
                    >
                      <option value="">Select delivery order...</option>
                      {data.unassignedOrders.map((o) => (
                        <option key={o._id} value={o._id}>
                          {o.reference} · {o.customer?.name} · Rs. {o.total}
                        </option>
                      ))}
                    </select>
                    <button disabled={!picks[r._id]} onClick={() => assign(r._id)}>Assign Order</button>
                  </div>
                ) : (
                  <span className="muted">No unassigned delivery orders</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'unavailable' && (
        <div>
          {data.unavailable.length === 0 && <p className="muted">No unavailable riders.</p>}
          {data.unavailable.map((r) => (
            <div className="panel" key={r._id} style={{ borderLeft: '4px solid var(--terracotta)' }}>
              <div className="row">
                <strong>{r.name}</strong>
                <span className="order-tag tag-table">Unavailable</span>
              </div>
              {r.phone && <p className="muted" style={{ margin: '4px 0' }}>{r.phone}</p>}
              <p className="note" style={{ margin: '8px 0 4px' }}>
                Situation: {r.unavailabilityReason || 'No reason provided'}
              </p>
              {r.unavailableSince && (
                <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
                  Since {new Date(r.unavailableSince).toLocaleString()}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="panel" style={{ marginTop: 20 }}>
        <h3>Unassigned Delivery Orders ({data.unassignedOrders.length})</h3>
        {data.unassignedOrders.length === 0 && <p className="muted">All active delivery orders have been assigned.</p>}
        {data.unassignedOrders.map((o) => (
          <div className="row line" key={o._id}>
            <span>
              <strong>{o.reference}</strong> · {o.customer?.name} ({o.customer?.phone})
              {o.customer?.address && <span className="muted"> · {o.customer.address}</span>}
            </span>
            <span className="order-tag tag-type">Rs. {o.total} · {o.status}</span>
          </div>
        ))}
      </div>

      <div className="panel">
        <h3>Assigned Delivery Orders ({data.assignedOrders.length})</h3>
        {data.assignedOrders.length === 0 && <p className="muted">No deliveries currently assigned.</p>}
        {data.assignedOrders.map((o) => (
          <div className="row line" key={o._id}>
            <span>
              <strong>{o.reference}</strong> · Rider: <strong>{o.rider?.name}</strong>{' '}
              <span className="order-tag tag-source">{o.deliveryStatus.replace('_', ' ')}</span>
              {o.customer?.address && <span className="muted"> · {o.customer.address}</span>}
            </span>
            {o.deliveryStatus !== 'delivered' && (
              <button className="sm danger" onClick={() => unassign(o._id)}>Unassign</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
