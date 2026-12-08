import { useEffect, useState, useCallback } from 'react';
import { api, assetUrl } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const empty = { name: '', description: '', price: '', calories: '', image: '', category: '', portions: [], addons: [], ingredients: [] };
const emptyCat = { name: '', description: '', image: '', sortOrder: 0 };

export default function MenuPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState([]);
  const [cats, setCats] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const [catForm, setCatForm] = useState(emptyCat);
  const [editingCat, setEditingCat] = useState(null);
  const [uploadingCat, setUploadingCat] = useState(false);
  const [error, setError] = useState('');

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setC = (k) => (e) => setCatForm({ ...catForm, [k]: e.target.value });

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

  // Portion sizes table helpers
  const addPortionRow = () => setForm((f) => ({ ...f, portions: [...f.portions, { label: '', price: '', calories: '' }] }));
  const updatePortionRow = (idx, field, value) =>
    setForm((f) => ({ ...f, portions: f.portions.map((r, i) => (i === idx ? { ...r, [field]: value } : r)) }));
  const removePortionRow = (idx) => setForm((f) => ({ ...f, portions: f.portions.filter((_, i) => i !== idx) }));
  const applyPreset = (preset) => {
    if (preset === 'desi') {
      setForm((f) => ({
        ...f,
        portions: [
          { label: '0.5 kg (Half)', price: '', calories: '' },
          { label: '1 kg (Full)', price: '', calories: '' },
          { label: '2 kg (Family)', price: '', calories: '' },
        ],
      }));
    } else if (preset === 'pizza') {
      setForm((f) => ({
        ...f,
        portions: [
          { label: 'Small (9")', price: '', calories: '' },
          { label: 'Medium (12")', price: '', calories: '' },
          { label: 'Large (15")', price: '', calories: '' },
        ],
        addons: f.addons.length > 0 ? f.addons : [
          { group: 'Stuffing / Crust', name: 'Cheese Stuffed Crust', price: 300 },
          { group: 'Toppings', name: 'Extra Cheese', price: 150 },
          { group: 'Toppings', name: 'Black Olives', price: 100 },
        ],
      }));
    }
  };

  // Add-ons / stuffing / toppings table helpers
  const addAddonRow = () => setForm((f) => ({ ...f, addons: [...f.addons, { group: 'Toppings', name: '', price: 0 }] }));
  const updateAddonRow = (idx, field, value) =>
    setForm((f) => ({ ...f, addons: f.addons.map((r, i) => (i === idx ? { ...r, [field]: value } : r)) }));
  const removeAddonRow = (idx) => setForm((f) => ({ ...f, addons: f.addons.filter((_, i) => i !== idx) }));

  // Ingredients table row helpers
  const addIngredientRow = () => setForm((f) => ({ ...f, ingredients: [...f.ingredients, { ingredient: '', quantity: '' }] }));
  const updateIngredientRow = (idx, field, value) =>
    setForm((f) => ({ ...f, ingredients: f.ingredients.map((row, i) => (i === idx ? { ...row, [field]: value } : row)) }));
  const removeIngredientRow = (idx) => setForm((f) => ({ ...f, ingredients: f.ingredients.filter((_, i) => i !== idx) }));

  // Optional kcal value: '' (blank) means "not provided" and is stored as null.
  const parseCalories = (v) => {
    if (v === '' || v === null || v === undefined) return { ok: true, value: null };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 20000) return { ok: false };
    return { ok: true, value: Math.round(n) };
  };

  const save = (e) => {
    e.preventDefault();
    const itemCalories = parseCalories(form.calories);
    if (!itemCalories.ok) {
      setError('Calories must be a number between 0 and 20000 (or left blank).');
      return;
    }
    const cleanedPortions = [];
    for (const row of form.portions) {
      if (!row.label && row.price === '') continue;
      const pr = Number(row.price);
      if (!row.label.trim() || !Number.isFinite(pr) || pr < 0) {
        setError('Each portion row needs a size label and a valid price.');
        return;
      }
      const kcal = parseCalories(row.calories);
      if (!kcal.ok) {
        setError(`Calories for portion "${row.label.trim()}" must be a number between 0 and 20000 (or left blank).`);
        return;
      }
      cleanedPortions.push({ label: row.label.trim(), price: pr, calories: kcal.value });
    }

    const cleanedAddons = [];
    for (const row of form.addons) {
      if (!row.name) continue;
      const pr = Number(row.price || 0);
      if (!Number.isFinite(pr) || pr < 0) {
        setError('Add-on price must be 0 or greater.');
        return;
      }
      cleanedAddons.push({ group: (row.group || 'Add-ons').trim(), name: row.name.trim(), price: pr });
    }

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

    if (cleanedPortions.length === 0 && (form.price === '' || Number(form.price) < 0)) {
      setError('Enter a base price or add at least one portion size.');
      return;
    }

    const basePrice = cleanedPortions.length > 0 && (form.price === '' || Number(form.price) <= 0)
      ? Math.min(...cleanedPortions.map((p) => p.price))
      : Number(form.price);

    run(async () => {
      const body = {
        ...form,
        price: basePrice,
        calories: itemCalories.value,
        portions: cleanedPortions,
        addons: cleanedAddons,
        ingredients: cleanedIngredients,
      };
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
      calories: i.calories ?? '',
      image: i.image || '',
      category: i.category?._id || '',
      portions: (i.portions || []).map((p) => ({ label: p.label, price: p.price, calories: p.calories ?? '' })),
      addons: (i.addons || []).map((a) => ({ group: a.group || 'Add-ons', name: a.name, price: a.price || 0 })),
      ingredients: (i.ingredients || []).map((row) => ({
        ingredient: row.ingredient?._id || row.ingredient || '',
        quantity: row.quantity,
      })),
    });
  };

  const unitFor = (id) => inventory.find((inv) => inv._id === id)?.unit || '—';

  const handleCatFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingCat(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await api('/categories/upload', { method: 'POST', token, body: { dataUrl: reader.result } });
        setCatForm((f) => ({ ...f, image: res.url }));
      } catch (err) {
        setError(err.message);
      } finally {
        setUploadingCat(false);
      }
    };
    reader.onerror = () => {
      setError('Could not read selected file');
      setUploadingCat(false);
    };
    reader.readAsDataURL(file);
  };

  const saveCat = (e) => {
    e.preventDefault();
    run(async () => {
      const body = {
        name: catForm.name.trim(),
        description: catForm.description.trim(),
        image: catForm.image || '',
        sortOrder: Number(catForm.sortOrder) || 0,
      };
      await api(editingCat ? `/categories/${editingCat}` : '/categories', {
        method: editingCat ? 'PUT' : 'POST',
        token,
        body,
      });
      setCatForm(emptyCat);
      setEditingCat(null);
    });
  };

  const editCat = (c) => {
    setEditingCat(c._id);
    setCatForm({ name: c.name, description: c.description || '', image: c.image || '', sortOrder: c.sortOrder || 0 });
  };

  const itemCountForCat = (catId) => items.filter((i) => (i.category?._id || i.category) === catId).length;

  return (
    <div>
      {error && <p className="error">{error}</p>}

      <div className="panel">
        <h3>Categories ({cats.length})</h3>
        <form style={{ marginBottom: 16 }} onSubmit={saveCat}>
          <div className="row" style={{ marginBottom: 10 }}>
            <input placeholder="Category name" required value={catForm.name} onChange={setC('name')} style={{ flex: '1 1 180px' }} />
            <input placeholder="Description (optional)" value={catForm.description} onChange={setC('description')} style={{ flex: '1 1 200px' }} />
            <input type="number" placeholder="Order" title="Sort order" value={catForm.sortOrder} onChange={setC('sortOrder')} style={{ width: 85 }} />
          </div>
          <div className="row" style={{ marginBottom: 10 }}>
            <label style={{ margin: 0, flex: '1 1 260px' }}>
              Category Banner Image {uploadingCat && <span className="muted">(uploading...)</span>}
              <input type="file" accept="image/*" onChange={handleCatFile} disabled={uploadingCat} />
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button disabled={uploadingCat}>{editingCat ? 'Update category' : 'Add category'}</button>
              {editingCat && (
                <button type="button" onClick={() => { setEditingCat(null); setCatForm(emptyCat); }}>
                  Cancel
                </button>
              )}
            </div>
          </div>
          {catForm.image && (
            <div className="cat-preview-wrap">
              <img src={assetUrl(catForm.image)} alt="Category preview" className="cat-banner-preview" />
              <button type="button" className="sm danger" onClick={() => setCatForm((f) => ({ ...f, image: '' }))}>
                Remove image
              </button>
            </div>
          )}
        </form>

        {cats.length === 0 ? (
          <p className="muted">No categories yet.</p>
        ) : (
          cats.map((c) => {
            const count = itemCountForCat(c._id);
            return (
              <div className="row line" key={c._id}>
                <div className="row" style={{ gap: 12 }}>
                  {c.image && <img src={assetUrl(c.image)} alt={c.name} className="cat-list-thumb" />}
                  <span>
                    <strong>{c.name}</strong>
                    {c.description && <span className="muted"> · {c.description}</span>}{' '}
                    <span className="badge">{count} item{count === 1 ? '' : 's'}</span>
                  </span>
                </div>
                <span className="row">
                  <button type="button" className="sm" onClick={() => editCat(c)}>Edit</button>
                  <button
                    type="button"
                    className="sm danger"
                    onClick={() =>
                      window.confirm(`Delete category "${c.name}"?`) &&
                      run(() => api(`/categories/${c._id}`, { method: 'DELETE', token }))
                    }
                  >
                    Delete
                  </button>
                </span>
              </div>
            );
          })
        )}
      </div>

      <form className="panel" onSubmit={save}>
        <h3>{editing ? 'Edit menu item' : 'New menu item'}</h3>
        <label>Name<input required value={form.name} onChange={set('name')} /></label>
        <label>Description<input value={form.description} onChange={set('description')} /></label>
        <label>
          Base Price (Rs.) {form.portions.length > 0 && <span className="muted">(auto-set from smallest portion if blank)</span>}
          <input type="number" min="0" required={form.portions.length === 0} value={form.price} onChange={set('price')} />
        </label>
        <label>
          Calories (kcal) <span className="muted">(optional{form.portions.length > 0 ? ' — used when a portion has no value of its own' : ''}; shown to customers by the chatbot)</span>
          <input type="number" min="0" max="20000" placeholder="e.g. 650" value={form.calories} onChange={set('calories')} />
        </label>
        <label>Image URL<input value={form.image} onChange={set('image')} /></label>
        <label>Category
          <select required value={form.category} onChange={set('category')}>
            <option value="">Select...</option>
            {cats.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
        </label>

        {/* Portion Sizes Table */}
        <div className="ing-section">
          <div className="row" style={{ marginBottom: 8 }}>
            <strong>Portion Sizes (e.g. 0.5kg / 1kg / 2kg for Karahi, or Small / Medium / Large for Pizza)</strong>
            <div className="row">
              <button type="button" className="sm" onClick={() => applyPreset('desi')}>Preset: Desi (kg)</button>
              <button type="button" className="sm" onClick={() => applyPreset('pizza')}>Preset: Pizza</button>
              <button type="button" className="sm gold" onClick={addPortionRow}>+ Add portion</button>
            </div>
          </div>
          {form.portions.length === 0 ? (
            <p className="muted" style={{ margin: '6px 0' }}>Single standard size (uses Base Price). Add portions or pick a preset above if this dish has sizes.</p>
          ) : (
            <div className="table-wrap">
              <table className="ing-table">
                <thead>
                  <tr>
                    <th>Portion / Size Label</th>
                    <th>Price (Rs.)</th>
                    <th>Calories (kcal)</th>
                    <th style={{ width: 90 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {form.portions.map((row, idx) => (
                    <tr key={idx}>
                      <td>
                        <input
                          required
                          placeholder="e.g. 1 kg (Full) or Large (15&quot;)"
                          value={row.label}
                          onChange={(e) => updatePortionRow(idx, 'label', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          required
                          placeholder="Price"
                          value={row.price}
                          onChange={(e) => updatePortionRow(idx, 'price', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          max="20000"
                          placeholder="Optional"
                          value={row.calories ?? ''}
                          onChange={(e) => updatePortionRow(idx, 'calories', e.target.value)}
                        />
                      </td>
                      <td>
                        <button type="button" className="sm danger" onClick={() => removePortionRow(idx)}>Remove</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Stuffing / Toppings / Add-ons Table */}
        <div className="ing-section">
          <div className="row" style={{ marginBottom: 8 }}>
            <strong>Customizations — Stuffing, Toppings &amp; Add-ons</strong>
            <button type="button" className="sm gold" onClick={addAddonRow}>+ Add option</button>
          </div>
          {form.addons.length === 0 ? (
            <p className="muted" style={{ margin: '6px 0' }}>Optional: add stuffing, toppings, spice levels, or extras customers can select.</p>
          ) : (
            <div className="table-wrap">
              <table className="ing-table">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Option Name</th>
                    <th>Extra Price (Rs.)</th>
                    <th style={{ width: 90 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {form.addons.map((row, idx) => (
                    <tr key={idx}>
                      <td>
                        <input
                          placeholder="e.g. Stuffing, Toppings"
                          value={row.group}
                          onChange={(e) => updateAddonRow(idx, 'group', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          required
                          placeholder="e.g. Cheese Crust, Olives"
                          value={row.name}
                          onChange={(e) => updateAddonRow(idx, 'name', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          value={row.price}
                          onChange={(e) => updateAddonRow(idx, 'price', e.target.value)}
                        />
                      </td>
                      <td>
                        <button type="button" className="sm danger" onClick={() => removeAddonRow(idx)}>Remove</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Ingredients Table */}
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
            <strong>{i.name}</strong> · {i.category?.name} ·{' '}
            {i.portions?.length > 0
              ? `From Rs. ${Math.min(...i.portions.map((p) => p.price))}`
              : `Rs. ${i.price}`}
            {i.calories != null && !(i.portions?.length > 0) && <span className="muted"> · {i.calories} kcal</span>}
            {i.portions?.length > 0 && (
              <div className="muted" style={{ fontSize: '0.85rem', marginTop: 4 }}>
                Sizes: {i.portions.map((p) => `${p.label} (Rs. ${p.price}${p.calories != null ? `, ${p.calories} kcal` : ''})`).join(', ')}
              </div>
            )}
            {i.addons?.length > 0 && (
              <div className="muted" style={{ fontSize: '0.85rem', marginTop: 2 }}>
                Options: {i.addons.map((a) => `${a.name}${a.price > 0 ? ` +Rs. ${a.price}` : ''}`).join(', ')}
              </div>
            )}
            {i.ingredients && i.ingredients.length > 0 && (
              <div className="muted" style={{ fontSize: '0.85rem', marginTop: 2 }}>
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
