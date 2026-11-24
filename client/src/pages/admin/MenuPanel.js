import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const empty = { name: '', description: '', price: '', image: '', category: '' };

export default function MenuPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState([]);
  const [cats, setCats] = useState([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const [catName, setCatName] = useState('');
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([api('/menu?all=true', { token }), api('/categories')]);
      setItems(m); setCats(c);
    } catch (e) { setError(e.message); }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn) => { setError(''); try { await fn(); await load(); } catch (e) { setError(e.message); } };

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { ...form, price: Number(form.price) };
      await api(editing ? `/menu/${editing}` : '/menu', { method: editing ? 'PUT' : 'POST', token, body });
      setForm(empty); setEditing(null);
    });
  };
  const edit = (i) => { setEditing(i._id); setForm({ name: i.name, description: i.description || '', price: i.price, image: i.image || '', category: i.category?._id || '' }); };

  return (
    <div>
      {error && <p className="error">{error}</p>}
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/categories', { method: 'POST', token, body: { name: catName } }); setCatName(''); }); }}>
        <input placeholder="New category" value={catName} onChange={(e) => setCatName(e.target.value)} required />
        <button>Add category</button>
        <span className="muted">{cats.map((c) => c.name).join(', ')}</span>
      </form>
      <form className="panel" onSubmit={save}>
        <h3>{editing ? 'Edit item' : 'New item'}</h3>
        <label>Name<input required value={form.name} onChange={set('name')} /></label>
        <label>Description<input value={form.description} onChange={set('description')} /></label>
        <label>Price<input type="number" min="0" required value={form.price} onChange={set('price')} /></label>
        <label>Image URL<input value={form.image} onChange={set('image')} /></label>
        <label>Category
          <select required value={form.category} onChange={set('category')}>
            <option value="">Select...</option>
            {cats.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
        </label>
        <div className="row"><button>{editing ? 'Update' : 'Create'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setForm(empty); }}>Cancel</button>}</div>
      </form>
      {items.map((i) => (
        <div className="panel row" key={i._id}>
          <span><strong>{i.name}</strong> · {i.category?.name} · Rs. {i.price}</span>
          <span className="row">
            <button className="sm" onClick={() => run(() => api(`/menu/${i._id}/availability`, { method: 'PATCH', token }))}>{i.isAvailable ? 'Available' : 'Unavailable'}</button>
            <button className="sm" onClick={() => edit(i)}>Edit</button>
            <button className="sm danger" onClick={() => window.confirm('Delete item?') && run(() => api(`/menu/${i._id}`, { method: 'DELETE', token }))}>Delete</button>
          </span>
        </div>
      ))}
    </div>
  );
}
