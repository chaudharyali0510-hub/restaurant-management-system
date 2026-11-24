import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const empty = { name: '', unit: 'kg', quantity: 0, reorderThreshold: 0 };

export default function InventoryPanel({ onChange }) {
  const { token } = useAuth();
  const [data, setData] = useState({ items: [], summary: {} });
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(() => api('/inventory', { token }).then(setData).catch((e) => setError(e.message)), [token]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setError(''); try { await fn(); await load(); if (onChange) onChange(); } catch (e) { setError(e.message); } };
  const adjust = (id) => {
    const v = window.prompt('Change in stock (e.g. 5 to add, -2 to remove)');
    if (v) run(() => api(`/inventory/${id}/adjust`, { method: 'POST', token, body: { delta: Number(v) } }));
  };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {data.summary.lowStock > 0 && <p className="error"><strong>Low stock:</strong> {data.summary.lowStockNames.join(', ')}</p>}
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/inventory', { method: 'POST', token, body: { ...form, quantity: Number(form.quantity), reorderThreshold: Number(form.reorderThreshold) } }); setForm(empty); }); }}>
        <input placeholder="Ingredient" required value={form.name} onChange={set('name')} />
        <input placeholder="Unit" value={form.unit} onChange={set('unit')} style={{ width: 70 }} />
        <input type="number" min="0" step="any" placeholder="Qty" value={form.quantity} onChange={set('quantity')} style={{ width: 90 }} />
        <input type="number" min="0" step="any" placeholder="Reorder at" value={form.reorderThreshold} onChange={set('reorderThreshold')} style={{ width: 100 }} />
        <button>Add</button>
      </form>
      {data.items.map((i) => (
        <div className="panel row" key={i._id}>
          <span><strong>{i.name}</strong> · {i.quantity} {i.unit} (reorder at {i.reorderThreshold}) {i.lowStock && <span className="badge" style={{ background: '#fdd' }}>LOW</span>}</span>
          <span className="row">
            <button className="sm" onClick={() => adjust(i._id)}>Adjust</button>
            <button className="sm danger" onClick={() => window.confirm('Delete ingredient?') && run(() => api(`/inventory/${i._id}`, { method: 'DELETE', token }))}>Delete</button>
          </span>
        </div>
      ))}
      {data.items.length === 0 && <p className="muted">No ingredients yet. Link ingredients to menu items through the API (<code>ingredients</code> field) to auto-deduct stock when the kitchen starts an order.</p>}
    </div>
  );
}
