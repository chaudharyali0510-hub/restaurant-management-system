import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

export default function CustomersPanel() {
  const { token } = useAuth();
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback((term) => api(`/customers?q=${encodeURIComponent(term || '')}`, { token }).then(setList).catch((e) => setError(e.message)), [token]);
  useEffect(() => { load(''); }, [load]);
  const view = async (id) => { try { setOpen(await api(`/customers/${id}`, { token })); } catch (e) { setError(e.message); } };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); load(q); }}>
        <input placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <button>Search</button>
      </form>
      {list.map((c) => (
        <div className="panel row" key={c._id}>
          <span>
            <strong>{c.name || '(no name)'}</strong>
            {c.accountStatus === 'deactivated' && (
              <span className="badge" style={{ marginLeft: 8, background: '#fef3c7', color: '#92400e' }}>
                Deactivated
              </span>
            )}
            {' · '}{c.phone} · {c.orders} orders · Rs. {c.totalSpent}
          </span>
          <button className="sm" onClick={() => view(c._id)}>History</button>
        </div>
      ))}
      {list.length === 0 && <p className="muted">No customers found. They are added automatically when an order includes a phone number.</p>}
      {open && (
        <div className="panel">
          <div className="row"><h3>{open.name} · {open.phone}</h3><button className="sm" onClick={() => setOpen(null)}>Close</button></div>
          {open.history.map((o) => <p key={o._id}>{o.reference} · {o.orderType} · {o.source} · {o.status} · Rs. {o.total} · {new Date(o.createdAt).toLocaleDateString()}</p>)}
        </div>
      )}
    </div>
  );
}
