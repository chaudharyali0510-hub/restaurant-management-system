import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

export default function PosPanel() {
  const { token } = useAuth();
  const [menu, setMenu] = useState([]);
  const [cart, setCart] = useState({});
  const [type, setType] = useState('dine-in');
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [notes, setNotes] = useState('');
  const [tables, setTables] = useState([]);
  const [table, setTable] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadTables = () => api('/tables', { token }).then(setTables).catch((e) => setError(e.message));
  useEffect(() => { api('/menu').then(setMenu).catch((e) => setError(e.message)); loadTables(); }, []); // eslint-disable-line
  const lines = menu.filter((m) => cart[m._id]);
  const total = lines.reduce((s, m) => s + m.price * cart[m._id], 0);
  const bump = (id, d) => setCart((c) => { const q = (c[id] || 0) + d; const n = { ...c }; if (q < 1) delete n[id]; else n[id] = q; return n; });

  const submit = async () => {
    setError(''); setMsg('');
    try {
      const o = await api('/orders/pos', {
        method: 'POST', token,
        body: { orderType: type, table: type === 'dine-in' ? table : undefined, customer, notes, items: lines.map((m) => ({ menuItem: m._id, quantity: cart[m._id] })) },
      });
      setMsg(`Order ${o.reference} created (Rs. ${o.total}). Manage it in the Orders tab.`);
      setCart({}); setNotes(''); setTable(''); loadTables();
    } catch (e) { setError(e.message); }
  };

  return (
    <div className="two">
      <div className="panel">
        <h3>Menu</h3>
        <div className="pos-grid">
          {menu.map((m) => <button key={m._id} onClick={() => bump(m._id, 1)}>{m.name}<br />Rs. {m.price}</button>)}
        </div>
      </div>
      <div className="panel">
        <h3>New order</h3>
        <label>Type<select value={type} onChange={(e) => setType(e.target.value)}><option value="dine-in">Dine-in</option><option value="takeaway">Takeaway</option></select></label>
        {type === 'dine-in' && (
          <label>Table<select value={table} onChange={(e) => setTable(e.target.value)}>
            <option value="">Select table...</option>
            {tables.filter((t) => t.status !== 'occupied').map((t) => <option key={t._id} value={t._id}>Table {t.number} ({t.seats} seats, {t.status})</option>)}
          </select></label>
        )}
        {lines.map((m) => (
          <div className="row line" key={m._id}>
            <span>{m.name}</span>
            <span><button className="sm" onClick={() => bump(m._id, -1)}>-</button> {cart[m._id]} <button className="sm" onClick={() => bump(m._id, 1)}>+</button></span>
            <span>Rs. {m.price * cart[m._id]}</span>
          </div>
        ))}
        <h3>Total: Rs. {total}</h3>
        <label>Customer name (optional)<input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} /></label>
        <label>Phone (optional)<input value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} /></label>
        <label>Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        {error && <p className="error">{error}</p>}
        {msg && <p>{msg}</p>}
        <button disabled={lines.length === 0 || (type === 'dine-in' && !table)} onClick={submit}>Create order</button>
      </div>
    </div>
  );
}

