import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';

export default function Track() {
  const { reference } = useParams();
  const [ref, setRef] = useState(reference || '');
  const [activeRef, setActiveRef] = useState(reference || '');
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');

  const lookup = useCallback(async (r) => {
    const clean = r.trim();
    if (!clean) return;
    setError('');
    try {
      setOrder(await api(`/orders/track/${encodeURIComponent(clean)}`));
      setActiveRef(clean);
    } catch (e) {
      setOrder(null);
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (reference) lookup(reference);
  }, [reference, lookup]);

  // Subscribe to real-time Socket.io updates for the tracked order reference (with 30s fallback poll).
  useEffect(() => {
    if (!activeRef) return undefined;
    const socket = getSocket();
    const cleanRef = activeRef.trim().toUpperCase();
    const joinRoom = () => socket.emit('track:join', cleanRef);
    const onTrackUpdate = (payload) => {
      if (payload?.reference && payload.reference.toUpperCase() === cleanRef) {
        setOrder((prev) => (prev ? { ...prev, ...payload } : prev));
      }
    };

    joinRoom();
    socket.on('connect', joinRoom);
    socket.on('order:track', onTrackUpdate);
    const t = setInterval(() => lookup(activeRef), 30000);

    return () => {
      socket.emit('track:leave', cleanRef);
      socket.off('connect', joinRoom);
      socket.off('order:track', onTrackUpdate);
      clearInterval(t);
    };
  }, [activeRef, lookup]);

  return (
    <div className="panel">
      <h2>Track your order</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); lookup(ref); }}>
        <input placeholder="RMS-YYYYMMDD-XXXXXX" value={ref} onChange={(e) => setRef(e.target.value)} required style={{ flex: 1 }} />
        <button>Check</button>
      </form>
      {error && <p className="error">{error}</p>}
      {order && (
        <div style={{ marginTop: 16 }}>
          <h3>Status: <span className="order-tag tag-source">{order.status}</span></h3>
          <ul>
            {order.items.map((i, n) => (
              <li key={n}>
                {i.quantity} x {i.name}
                {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                {i.addons?.length > 0 && <span className="muted"> (+ {i.addons.join(', ')})</span>}
              </li>
            ))}
          </ul>
          <p><strong>Total: Rs. {order.total}</strong></p>
          <p className="muted">Live status updates automatically in real time.</p>
        </div>
      )}
    </div>
  );
}
