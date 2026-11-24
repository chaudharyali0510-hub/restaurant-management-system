import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const empty = { name: '', description: '', price: '', image: '', category: '', ingredients: [] };

export default function MenuPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState([]);
  const [cats, setCats] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const [catName, setCatName] = useState('');
  const [error, setError] = useState('');

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(async () => {
    try {
      const [m, c, inv] = await Promise.all([
        api('/menu?all=true', { token }),
        api('/categories'),
        api('/inventory', { token }),
      ]);
      setItems(m);
      setCats(c);
      setInventory(inv.items || []);
    } catch (e) {
      setError(e.message);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const run = async (fn) => {
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e.message);
    }
  };

  // Ingredients table row helpers
  const addIngredientRow = () => {
    setForm((f) => ({ ...f, ingredients: [...f.ingredients, { ingredient: '', quantity: '' }] }));
  };

  const updateIngredientRow = (idx, field, value) => {
    setForm((f) => ({
      ...f,
      ingredients: f.ingredients.map((row, i) => (i === idx ? { ...row, [field]: value } : row)),
    }));
  };

  const removeIngredientRow = (idx) => {
    setForm((f) => ({
      ...f,
      ingredients: f.ingredients.filter((_, i) => i !== idx),
    }));
  };

  const save = (e) => {
    e.preventDefault();
    const cleanedIngredients = [];
    const seen = new Set();
    for (const row of form.ingredients) {
      if (!row.ingredient && !row.quantity) continue;
      const qty = Number(row.quantity);
      if (!row.ingredient || !Number.isFinite(qty) || qty <= 0) {
        setError('Each ingredient row must have an ingredient selected and a quantity greater than 0.');
        return;
      }
      if (seen.has(row.ingredient)) {
        setError('Duplicate ingredient in table — combine quantities into a single row.');
        return;
      }
      seen.add(row.ingredient);
      cleanedIngredients.push({ ingredient: row.ingredient, quantity: qty });
    }

    run(async () => {
      const body = { ...form, price: Number(form.price), ingredients: cleanedIngredients };
      await api(editing ? `/menu/${editing}` : '/menu', { method: editing ? 'PUT' : 'POST', token, body });
      setForm(empty);
      setEditing(null);
    });
  };

  const edit = (i) => {
    setEditing(i._id);
    setForm({
      name: i.name,
      description: i.description || '',
      price: i.price,
      image: i.image || '',
      category: i.category?._id || '',
      ingredients: (i.ingredients || []).map((row) => ({
        ingredient: row.ingredient?._id || row.ingredient || '',
        quantity: row.quantity,
      })),
    });
  };

  const unitFor = (id) => inventory.find((inv) => inv._id === id)?.unit || '—';

  return (
    <div>
      {error && <p className="error">{error}</p>}
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/categories', { method: 'POST', token, body: { name: catName } }); setCatName(''); }); }}>
        <input placeholder="New category" value={catName} onChange={(e) => setCatName(e.target.value)} required />
        <button>Add category</button>
        <span className="muted">{cats.map((c) => c.name).join(', ')}</span>
      </form>

      <form className="panel" onSubmit={save}>
        <h3>{editing ? 'Edit menu item' : 'New menu item'}</h3>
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

        <div className="ing-section">
          <div className="row" style={{ marginBottom: 8 }}>
            <strong>Ingredients per serving (auto-deducted when order is confirmed)</strong>
            <button type="button" className="sm gold" onClick={addIngredientRow} disabled={inventory.length === 0}>
              + Add ingredient
            </button>
          </div>

          {inventory.length === 0 ? (
            <p className="muted" style={{ margin: '6px 0' }}>
              No ingredients in Inventory yet. Add ingredients in the Inventory tab first to link them here.
            </p>
          ) : form.ingredients.length === 0 ? (
            <p className="muted" style={{ margin: '6px 0' }}>No ingredients linked yet. Click "+ Add ingredient" to add rows.</p>
          ) : (
            <div className="table-wrap">
              <table className="ing-table">
                <thead>
                  <tr>
                    <th>Ingredient</th>
                    <th>Quantity</th>
                    <th>Unit</th>
                    <th style={{ width: 90 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {form.ingredients.map((row, idx) => (
                    <tr key={idx}>
                      <td>
                        <select
                          required
                          value={row.ingredient}
                          onChange={(e) => updateIngredientRow(idx, 'ingredient', e.target.value)}
                        >
                          <option value="">Select ingredient...</option>
                          {inventory.map((inv) => (
                            <option key={inv._id} value={inv._id}>
                              {inv.name} (stock: {inv.quantity} {inv.unit})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          required
                          placeholder="e.g. 0.5"
                          value={row.quantity}
                          onChange={(e) => updateIngredientRow(idx, 'quantity', e.target.value)}
                        />
                      </td>
                      <td><span className="badge">{unitFor(row.ingredient)}</span></td>
                      <td>
                        <button type="button" className="sm danger" onClick={() => removeIngredientRow(idx)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="row" style={{ marginTop: 14 }}>
          <button>{editing ? 'Update item' : 'Create item'}</button>
          {editing && (
            <button type="button" onClick={() => { setEditing(null); setForm(empty); }}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {items.map((i) => (
        <div className="panel row" key={i._id}>
          <div>
            <strong>{i.name}</strong> · {i.category?.name} · Rs. {i.price}
            {i.ingredients && i.ingredients.length > 0 && (
              <div className="muted" style={{ fontSize: '0.85rem', marginTop: 4 }}>
                Ingredients:{' '}
                {i.ingredients
                  .map((r) => `${r.ingredient?.name || 'Ingredient'} (${r.quantity} ${r.ingredient?.unit || ''})`)
                  .join(', ')}
              </div>
            )}
          </div>
          <span className="row">
            <button className="sm" onClick={() => run(() => api(`/menu/${i._id}/availability`, { method: 'PATCH', token }))}>
              {i.isAvailable ? 'Available' : 'Unavailable'}
            </button>
            <button className="sm" onClick={() => edit(i)}>Edit</button>
            <button className="sm danger" onClick={() => window.confirm('Delete item?') && run(() => api(`/menu/${i._id}`, { method: 'DELETE', token }))}>
              Delete
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}
