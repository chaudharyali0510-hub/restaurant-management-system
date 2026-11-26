import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import CustomizeModal from '../../components/CustomizeModal';

const lineKey = (id, portion, addons) => `${id}|${portion || ''}|${[...(addons || [])].sort().join(',')}`;

export default function PosPanel() {
  const { token } = useAuth();
  const [menu, setMenu] = useState([]);
  const [lines, setLines] = useState([]);
  const [type, setType] = useState('dine-in');
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [notes, setNotes] = useState('');
  const [tables, setTables] = useState([]);
  const [table, setTable] = useState('');
  const [customizing, setCustomizing] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadTables = () => api('/tables', { token }).then(setTables).catch((e) => setError(e.message));
  useEffect(() => { api('/menu').then(setMenu).catch((e) => setError(e.message)); loadTables(); }, []); // eslint-disable-line

  const total = lines.reduce((s, l) => s + l.price * l.quantity, 0);

  const addLine = (item, opts = {}) => {
    const portion = opts.portion || undefined;
    const addons = Array.isArray(opts.addons) ? opts.addons : [];
    const price = opts.unitPrice ?? item.price;
    const key = lineKey(item._id, portion, addons);
    setLines((cur) => {
      const found = cur.find((l) => l.key === key);
      if (found) return cur.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      return [...cur, { key, menuItem: item._id, name: item.name, portion, addons, price, quantity: 1 }];
    });
  };

  const bump = (key, d) =>
    setLines((cur) => cur.map((l) => (l.key === key ? { ...l, quantity: l.quantity + d } : l)).filter((l) => l.quantity > 0));

  const onMenuClick = (m) => {
    if ((m.portions && m.portions.length > 0) || (m.addons && m.addons.length > 0)) {
      setCustomizing(m);
    } else {
      addLine(m);
    }
  };

  const submit = async () => {
    setError('');
    setMsg('');
    try {
      const o = await api('/orders/pos', {
        method: 'POST',
        token,
        body: {
          orderType: type,
          table: type === 'dine-in' ? table : undefined,
          customer,
          notes,
          items: lines.map((l) => ({
            menuItem: l.menuItem,
            quantity: l.quantity,
            ...(l.portion && { portion: l.portion }),
            ...(l.addons.length > 0 && { addons: l.addons }),
          })),
        },
      });
      setMsg(`Order ${o.reference} created (Rs. ${o.total}). Manage it in the Orders tab.`);
      setLines([]);
      setNotes('');
      setTable('');
      loadTables();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="two">
      <div className="panel">
        <h3>Menu</h3>
        <div className="pos-grid">
          {menu.map((m) => (
            <button key={m._id} onClick={() => onMenuClick(m)}>
              {m.name}
              <br />
              {m.portions?.length > 0 ? `From Rs. ${Math.min(...m.portions.map((p) => p.price))}` : `Rs. ${m.price}`}
            </button>
          ))}
        </div>
      </div>
      <div className="panel">
        <h3>New order</h3>
        <label>Type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="dine-in">Dine-in</option>
            <option value="takeaway">Takeaway</option>
          </select>
        </label>
        {type === 'dine-in' && (
          <label>Table
            <select value={table} onChange={(e) => setTable(e.target.value)}>
              <option value="">Select table...</option>
              {tables.filter((t) => t.status !== 'occupied').map((t) => (
                <option key={t._id} value={t._id}>Table {t.number} ({t.seats} seats, {t.status})</option>
              ))}
            </select>
          </label>
        )}
        {lines.map((l) => (
          <div className="row line" key={l.key}>
            <span>
              <strong>{l.name}</strong>
              {l.portion && <span className="badge" style={{ marginLeft: 6 }}>{l.portion}</span>}
              {l.addons.length > 0 && <div className="muted" style={{ fontSize: '0.8rem' }}>+ {l.addons.join(', ')}</div>}
            </span>
            <span>
              <button className="sm" onClick={() => bump(l.key, -1)}>-</button> {l.quantity}{' '}
              <button className="sm" onClick={() => bump(l.key, 1)}>+</button>
            </span>
            <span>Rs. {l.price * l.quantity}</span>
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

      {customizing && (
        <CustomizeModal
          item={customizing}
          actionLabel="Add to order"
          onClose={() => setCustomizing(null)}
          onConfirm={(opts) => {
            addLine(customizing, opts);
            setCustomizing(null);
          }}
        />
      )}
    </div>
  );
}
