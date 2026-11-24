import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const todayStr = () => new Date().toISOString().slice(0, 10);
const daysAgoStr = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);

export default function ReportsPanel() {
  const { token } = useAuth();
  const [from, setFrom] = useState(daysAgoStr(29));
  const [to, setTo] = useState(todayStr());
  const [sales, setSales] = useState(null);
  const [orders, setOrders] = useState(null);
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const qs = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const [s, o, i] = await Promise.all([
        api(`/reports/sales${qs}`, { token }),
        api(`/reports/orders${qs}`, { token }),
        api(`/reports/items${qs}`, { token }),
      ]);
      setSales(s);
      setOrders(o);
      setItems(i);
    } catch (e) {
      setError(e.message);
    }
  }, [from, to, token]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button>Apply</button>
      </form>
      {error && <p className="error">{error}</p>}
      {sales && (
        <div className="grid" style={{ marginBottom: 14 }}>
          <div className="card"><p className="muted">Orders</p><h2>{sales.orders}</h2></div>
          <div className="card"><p className="muted">Revenue</p><h2>Rs. {sales.revenue}</h2></div>
          <div className="card"><p className="muted">Paid revenue</p><h2>Rs. {sales.paidRevenue}</h2></div>
          <div className="card"><p className="muted">Avg order</p><h2>Rs. {sales.averageOrder}</h2></div>
        </div>
      )}
      {orders && (
        <div className="two">
          <div className="panel">
            <h3>By source</h3>
            {Object.entries(orders.bySource).length === 0 && <p className="muted">No orders.</p>}
            {Object.entries(orders.bySource).map(([k, v]) => (
              <div className="row line" key={k}><span><strong>{k}</strong></span><span>{v.count} orders · Rs. {v.revenue}</span></div>
            ))}
          </div>
          <div className="panel">
            <h3>By order type</h3>
            {Object.entries(orders.byType).length === 0 && <p className="muted">No orders.</p>}
            {Object.entries(orders.byType).map(([k, v]) => (
              <div className="row line" key={k}><span><strong>{k}</strong></span><span>{v.count} orders · Rs. {v.revenue}</span></div>
            ))}
          </div>
        </div>
      )}
      {items && (
        <div className="two">
          <div className="panel">
            <h3>Popular items</h3>
            {items.popular.length === 0 && <p className="muted">No sales yet.</p>}
            {items.popular.map((i) => (
              <div className="row line" key={i.name}><span>{i.name}</span><span>{i.quantity} sold · Rs. {i.revenue}</span></div>
            ))}
          </div>
          <div className="panel">
            <h3>Weakest items</h3>
            {items.weak.map((i) => (
              <div className="row line" key={i.name}><span>{i.name}</span><span>{i.quantity} sold · Rs. {i.revenue}</span></div>
            ))}
          </div>
        </div>
      )}
      {sales && sales.byDay.length > 0 && (
        <div className="panel">
          <h3>Daily sales</h3>
          {sales.byDay.map((d) => (
            <div className="row line" key={d.date}><span>{d.date}</span><span>{d.orders} orders · Rs. {d.revenue}</span></div>
          ))}
        </div>
      )}
    </div>
  );
}
