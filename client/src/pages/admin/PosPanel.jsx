import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { SearchIcon } from '../../components/Icons';
import CustomizeModal from '../../components/CustomizeModal';

const lineKey = (id, portion, addons) => `${id}|${portion || ''}|${[...(addons || [])].sort().join(',')}`;

export default function PosPanel() {
  const { token } = useAuth();
  const [categories, setCategories] = useState([]);
  const [menu, setMenu] = useState([]);
  const [activeCat, setActiveCat] = useState('all');
  const [query, setQuery] = useState('');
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
  useEffect(() => {
    Promise.all([api('/categories'), api('/menu')])
      .then(([c, m]) => { setCategories(c); setMenu(m); })
      .catch((e) => setError(e.message));
    loadTables();
  }, []); // eslint-disable-line

  const q = query.trim().toLowerCase();
  const matches = (item) =>
    !q ||
    item.name.toLowerCase().includes(q) ||
    (item.description || '').toLowerCase().includes(q);

  const filtered = menu.filter((i) => (activeCat === 'all' || i.category?._id === activeCat) && matches(i));

  const sections =
    activeCat === 'all'
      ? categories
          .map((c) => ({ id: c._id, name: c.name, items: filtered.filter((i) => i.category?._id === c._id) }))
          .filter((s) => s.items.length > 0)
      : [{ id: activeCat, name: categories.find((c) => c._id === activeCat)?.name || 'Menu', items: filtered }];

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

  const submit = async (forceStock = false) => {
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
          ...(forceStock && { forceStock: true }),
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
      if (e.data?.code === 'INSUFFICIENT_STOCK') {
        const list = (e.data.reasons || [e.message]).map((r) => `• ${r}`).join('\n');
        if (window.confirm(`Order cannot be completed due to the following reason(s):\n\n${list}\n\nStill want to continue?`)) {
          return submit(true);
        }
      } else {
        setError(e.message);
      }
    }
  };

  return (
    <div className="orders-split">
      <div className="panel">
        <div className="row" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>POS Menu</h3>
          <div className="search-box" style={{ minWidth: 200 }}>
            <SearchIcon />
            <input
              type="search"
              placeholder="Search dishes..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="chips" style={{ marginTop: 6, marginBottom: 16 }}>
          <button
            type="button"
            className={activeCat === 'all' ? 'chip on' : 'chip'}
            onClick={() => setActiveCat('all')}
          >
            All
          </button>
          {categories.map((c) => (
            <button
              type="button"
              key={c._id}
              className={activeCat === c._id ? 'chip on' : 'chip'}
              onClick={() => setActiveCat(c._id)}
            >
              {c.name}
            </button>
          ))}
        </div>

        {sections.map((sec) => (
          <div key={sec.id} style={{ marginBottom: 22 }}>
            <div className="section-head" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{sec.name}</h3>
              <span className="muted" style={{ fontSize: '0.84rem' }}>
                {sec.items.length} item{sec.items.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="pos-grid">
              {sec.items.map((m) => {
                const hasPortions = m.portions && m.portions.length > 0;
                const priceText = hasPortions
                  ? `From Rs. ${Math.min(...m.portions.map((p) => p.price))}`
                  : `Rs. ${m.price}`;
                return (
                  <button type="button" key={m._id} disabled={m.inStock === false} onClick={() => onMenuClick(m)}>
                    <strong>{m.name}</strong>
                    <br />
                    <span style={{ fontSize: '0.88rem' }}>{priceText}</span>
                    {m.inStock === false ? (
                      <div style={{ fontSize: '0.75rem', color: 'var(--terracotta)', fontWeight: 700 }}>Out of stock</div>
                    ) : hasPortions ? (
                      <div style={{ fontSize: '0.75rem', opacity: 0.78 }}>{m.portions.length} sizes</div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {filtered.length === 0 && <p className="muted">No matching menu items.</p>}
      </div>

      <div className="panel orders-detail">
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
              <button type="button" className="sm" onClick={() => bump(l.key, -1)}>-</button> {l.quantity}{' '}
              <button type="button" className="sm" onClick={() => bump(l.key, 1)}>+</button>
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
        <button disabled={lines.length === 0 || (type === 'dine-in' && !table)} onClick={() => submit(false)} style={{ width: '100%' }}>
          Create order
        </button>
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
