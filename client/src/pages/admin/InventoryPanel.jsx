import { useEffect, useState, useCallback, useMemo } from 'react';
import { api, assetUrl } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { SearchIcon, InventoryIcon, XCircleIcon } from '../../components/Icons';

const empty = {
  name: '',
  unit: 'kg',
  quantity: 0,
  reorderThreshold: 5,
  costPerUnit: '',
  storageLocation: 'Pantry',
  expiryDate: '',
  image: '',
};

const EditIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
  </svg>
);

const DotsIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </svg>
);

const GaugeIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 14l4-4" />
    <path d="M3.34 19a10 10 0 1 1 17.32 0" />
  </svg>
);

const ClockAlertIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7 12 12 15 14" />
  </svg>
);

export default function InventoryPanel({ onChange }) {
  const { token } = useAuth();
  const [data, setData] = useState({ items: [], summary: { total: 0, lowStock: 0, outOfStock: 0, expired: 0 } });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(empty);
  const [menuOpenId, setMenuOpenId] = useState(null);
  const [error, setError] = useState('');

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(() => {
    api('/inventory', { token }).then(setData).catch((e) => setError(e.message));
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const run = async (fn) => {
    setError('');
    try {
      await fn();
      await load();
      if (onChange) onChange();
    } catch (e) {
      setError(e.message);
    }
  };

  const openAdd = () => {
    setEditingId(null);
    setForm(empty);
    setModalOpen(true);
  };

  const openEdit = (item) => {
    setEditingId(item._id);
    setForm({
      name: item.name || '',
      unit: item.unit || 'kg',
      quantity: item.quantity ?? 0,
      reorderThreshold: item.reorderThreshold ?? 0,
      costPerUnit: item.costPerUnit ?? '',
      storageLocation: item.storageLocation || 'Pantry',
      expiryDate: item.expiryDate ? new Date(item.expiryDate).toISOString().slice(0, 10) : '',
      image: item.image || '',
    });
    setMenuOpenId(null);
    setModalOpen(true);
  };

  const saveItem = (e) => {
    e.preventDefault();
    const body = {
      name: form.name.trim(),
      unit: form.unit.trim() || 'unit',
      quantity: Number(form.quantity),
      reorderThreshold: Number(form.reorderThreshold),
      costPerUnit: form.costPerUnit === '' || form.costPerUnit === null ? null : Number(form.costPerUnit),
      storageLocation: form.storageLocation.trim() || 'Pantry',
      expiryDate: form.expiryDate || null,
      image: form.image.trim(),
    };
    run(async () => {
      await api(editingId ? `/inventory/${editingId}` : '/inventory', {
        method: editingId ? 'PUT' : 'POST',
        token,
        body,
      });
      setModalOpen(false);
      setEditingId(null);
      setForm(empty);
    });
  };

  const adjust = (item) => {
    setMenuOpenId(null);
    const v = window.prompt(`Adjust stock for ${item.name} (current: ${item.quantity} ${item.unit}).\nEnter e.g. 10 to add or -2 to subtract:`);
    if (v) run(() => api(`/inventory/${item._id}/adjust`, { method: 'POST', token, body: { delta: Number(v) } }));
  };

  const remove = (item) => {
    setMenuOpenId(null);
    if (window.confirm(`Delete "${item.name}" from inventory?`)) {
      run(() => api(`/inventory/${item._id}`, { method: 'DELETE', token }));
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data.items || []).filter((i) => {
      const st = i.status || (i.lowStock ? 'Low Stock' : 'Good');
      if (statusFilter !== 'All' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        (i.storageLocation || '').toLowerCase().includes(q)
      );
    });
  }, [data.items, search, statusFilter]);

  const statusClass = (st) => {
    if (st === 'Expired') return 'inv-pill inv-expired';
    if (st === 'Out of Stock') return 'inv-pill inv-out';
    if (st === 'Low Stock') return 'inv-pill inv-low';
    return 'inv-pill inv-good';
  };

  return (
    <div onClick={() => menuOpenId && setMenuOpenId(null)}>
      {error && <p className="error">{error}</p>}

      {/* 4 KPI Summary Cards matching mockup */}
      <div className="kpi-grid">
        <div className="kpi-card inv-kpi kpi-emerald">
          <div className="inv-kpi-head">
            <div className="kpi-icon"><InventoryIcon /></div>
            <strong>Total Items</strong>
          </div>
          <div className="inv-kpi-desc">Total items in stock</div>
          <div className="kpi-num">{data.summary?.total ?? 0}</div>
        </div>

        <div className="kpi-card inv-kpi kpi-gold">
          <div className="inv-kpi-head">
            <div className="kpi-icon"><GaugeIcon /></div>
            <strong>Low Stock Items</strong>
          </div>
          <div className="inv-kpi-desc">Number of items that are running low</div>
          <div className="kpi-num">{data.summary?.lowStock ?? 0}</div>
        </div>

        <div className="kpi-card inv-kpi kpi-coral">
          <div className="inv-kpi-head">
            <div className="kpi-icon"><ClockAlertIcon /></div>
            <strong>Expired Items</strong>
          </div>
          <div className="inv-kpi-desc">Number of items past their expiration date</div>
          <div className="kpi-num">{data.summary?.expired ?? 0}</div>
        </div>

        <div className="kpi-card inv-kpi kpi-teal">
          <div className="inv-kpi-head">
            <div className="kpi-icon"><XCircleIcon /></div>
            <strong>Out of Stock Items</strong>
          </div>
          <div className="inv-kpi-desc">Count of items currently out of stock</div>
          <div className="kpi-num">{data.summary?.outOfStock ?? 0}</div>
        </div>
      </div>

      {/* Inventory Overview Table Card */}
      <div className="panel inv-overview">
        <div className="row" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: '1.35rem' }}>Inventory Overview</h3>
          <div className="row" style={{ gap: 10 }}>
            <div className="search-box" style={{ minWidth: 210 }}>
              <SearchIcon />
              <input
                type="search"
                placeholder="Search item..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="sort-select"
              style={{ minWidth: 145 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter inventory by status"
            >
              <option value="All">Filter: All</option>
              <option value="Good">Good</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Out of Stock">Out of Stock</option>
              <option value="Expired">Expired</option>
            </select>
            <button type="button" onClick={openAdd}>+ Add Item</button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="muted" style={{ textAlign: 'center', padding: '24px 0' }}>
            No inventory items match this view. Click <strong>+ Add Item</strong> to add ingredients.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="inv-table">
              <thead>
                <tr>
                  <th>Item Name</th>
                  <th>Image</th>
                  <th>Quantity</th>
                  <th>Storage Location</th>
                  <th>Last Updated</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const st = item.status || 'Good';
                  return (
                    <tr key={item._id}>
                      <td>
                        <strong>{item.name}</strong>
                        <div className="muted" style={{ fontSize: '0.78rem' }}>
                          Reorder at {item.reorderThreshold} {item.unit}
                          {item.costPerUnit !== null && item.costPerUnit !== undefined && (
                            <> &middot; Rs. {item.costPerUnit}/{item.unit}</>
                          )}
                        </div>
                      </td>
                      <td>
                        {item.image ? (
                          <img src={assetUrl(item.image)} alt={item.name} className="inv-thumb" />
                        ) : (
                          <span className="inv-thumb-fallback">{item.name.slice(0, 2).toUpperCase()}</span>
                        )}
                      </td>
                      <td><strong>{item.quantity} {item.unit}</strong></td>
                      <td>{item.storageLocation || 'Pantry'}</td>
                      <td className="muted" style={{ fontSize: '0.84rem' }}>
                        {item.updatedAt
                          ? new Date(item.updatedAt).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}
                      </td>
                      <td><span className={statusClass(st)}>{st}</span></td>
                      <td style={{ textAlign: 'right', position: 'relative' }}>
                        <div className="inv-actions">
                          <button
                            type="button"
                            className="inv-icon-btn"
                            title="Edit item"
                            onClick={() => openEdit(item)}
                          >
                            <EditIcon />
                          </button>
                          <button
                            type="button"
                            className="inv-icon-btn"
                            title="More actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuOpenId((cur) => (cur === item._id ? null : item._id));
                            }}
                          >
                            <DotsIcon />
                          </button>
                          {menuOpenId === item._id && (
                            <div className="inv-menu" onClick={(e) => e.stopPropagation()}>
                              <button type="button" onClick={() => adjust(item)}>Adjust Stock (+/-)</button>
                              <button type="button" onClick={() => openEdit(item)}>Edit Details</button>
                              <button type="button" className="inv-menu-danger" onClick={() => remove(item)}>Delete</button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Ingredient Modal */}
      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>{editingId ? 'Edit Inventory Item' : 'Add Inventory Item'}</h3>
              <button type="button" className="sm danger" onClick={() => setModalOpen(false)}>&times;</button>
            </div>
            <form onSubmit={saveItem}>
              <label>Item Name<input required value={form.name} onChange={set('name')} placeholder="e.g. Chicken, Tomatoes" /></label>
              <div className="two">
                <label>Quantity<input type="number" min="0" step="any" required value={form.quantity} onChange={set('quantity')} /></label>
                <label>Unit<input required value={form.unit} onChange={set('unit')} placeholder="kg, pcs, L" /></label>
              </div>
              <div className="two">
                <label>Reorder Threshold<input type="number" min="0" step="any" required value={form.reorderThreshold} onChange={set('reorderThreshold')} /></label>
                <label>Cost / unit (Rs., optional)<input type="number" min="0" step="any" value={form.costPerUnit} onChange={set('costPerUnit')} placeholder="e.g. 650" /></label>
              </div>
              <div className="two">
                <label>Storage Location<input value={form.storageLocation} onChange={set('storageLocation')} placeholder="Freezer, Pantry, Chiller" /></label>
                <label>Expiry Date (optional)<input type="date" value={form.expiryDate} onChange={set('expiryDate')} /></label>
              </div>
              <label>Image URL (optional)<input value={form.image} onChange={set('image')} placeholder="https://..." /></label>
              <div className="row" style={{ marginTop: 14 }}>
                <button type="button" className="btn-outline" onClick={() => setModalOpen(false)}>Cancel</button>
                <button>{editingId ? 'Save Changes' : 'Add Item'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
