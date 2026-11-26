import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../services/api';

export default function Track() {
  const { reference } = useParams();
  const [ref, setRef] = useState(reference || '');
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');

  const lookup = async (r) => {
    setError('');
    setOrder(null);
    try {
      setOrder(await api(`/orders/track/${encodeURIComponent(r.trim())}`));
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => { if (reference) lookup(reference); }, [reference]); // eslint-disable-line

  return (
    <div className="panel">
      <h2>Track your order</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); lookup(ref); }}>
        <input placeholder="RMS-YYYYMMDD-XXXXXX" value={ref} onChange={(e) => setRef(e.target.value)} required />
        <button>Check</button>
      </form>
      {error && <p className="error">{error}</p>}
      {order && (
        <div>
          <h3>Status: <span className="badge">{order.status}</span></h3>
          <ul>
            {order.items.map((i, n) => (
              <li key={n}>
                {i.quantity} x {i.name}
                {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                {i.addons?.length > 0 && <span className="muted"> (+ {i.addons.join(', ')})</span>}
              </li>
            ))}
          </ul>
          <p>Total: Rs. {order.total}</p>
          <p className="muted">Auto-refreshes when you press Check.</p>
        </div>
      )}
    </div>
  );
}
