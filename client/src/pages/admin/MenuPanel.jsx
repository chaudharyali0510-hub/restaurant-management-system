import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { api, assetUrl } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { toCsv } from '../../utils/csv';

const DRAFT_KEY = 'bazm_menu_item_draft_v1';
const emptyForm = {
  name: '',
  description: '',
  price: '',
  calories: '',
  image: '',
  category: '',
  portions: [],
  addons: [],
  ingredients: [],
};
const emptyCat = { name: '', description: '', image: '', sortOrder: 0 };

const fmtRs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;

/* Lightweight inline SVG icons matching the Menu Management mockup */
const SearchIco = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
  </svg>
);
const ExternalIco = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);
const DownloadIco = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);
const GripIco = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" />
    <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
    <circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" />
  </svg>
);
const CheckCircleIco = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="#14532d" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="m9 12 2 2 4-4" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const PencilIco = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><path d="m15 5 4 4" />
  </svg>
);
const TrashIco = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
  </svg>
);
const DotsIco = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" />
  </svg>
);
const ListIco = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" />
    <circle cx="3.5" cy="6" r="1" fill="currentColor" /><circle cx="3.5" cy="12" r="1" fill="currentColor" /><circle cx="3.5" cy="18" r="1" fill="currentColor" />
  </svg>
);
const GridIco = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" />
  </svg>
);
const CameraIco = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
    <circle cx="12" cy="13" r="3" />
  </svg>
);
const FilterIco = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="4" y1="6" x2="20" y2="6" /><line x1="7" y1="12" x2="17" y2="12" /><line x1="10" y1="18" x2="14" y2="18" />
  </svg>
);
const CloseIco = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 6 6 18" /><path d="m6 6 12 12" />
  </svg>
);

export default function MenuPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState([]);
  const [cats, setCats] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Navigation, search, filter, sort, view & pagination
  const [selectedCat, setSelectedCat] = useState('all'); // 'all' or category _id
  const [globalSearch, setGlobalSearch] = useState('');
  const [catSearch, setCatSearch] = useState('');
  const [dishSearch, setDishSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | available | soldout
  const [sortBy, setSortBy] = useState('newest'); // newest | price_asc | price_desc | name_asc
  const [viewMode, setViewMode] = useState('table'); // table | grid
  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 900px)').matches : false
  );
  const [showMobFilters, setShowMobFilters] = useState(false);
  const [modalStep, setModalStep] = useState('details'); // details | portions | customizations | inventory
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [openMenuId, setOpenMenuId] = useState(null);

  // Dish modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [uploadingDish, setUploadingDish] = useState(false);
  const [dragOverDish, setDragOverDish] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [ingSearch, setIngSearch] = useState('');
  const [ingTarget, setIngTarget] = useState('default'); // 'default' or portion index (number)
  const [draftSavedAt, setDraftSavedAt] = useState('');
  const dishFileRef = useRef(null);
  const secDetailsRef = useRef(null);
  const secPortionsRef = useRef(null);
  const secCustomRef = useRef(null);
  const secInvRef = useRef(null);

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [catForm, setCatForm] = useState(emptyCat);
  const [uploadingCat, setUploadingCat] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, c, inv] = await Promise.all([
        api('/menu?all=true', { token }),
        api('/categories'),
        api('/inventory', { token }),
      ]);
      setItems(m || []);
      setCats(c || []);
      setInventory(inv?.items || []);
    } catch (e) {
      setError(e.message);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = (e) => setIsCompact(e.matches);
    setIsCompact(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const jumpToModalSection = (step) => {
    setModalStep(step);
    const refMap = { details: secDetailsRef, portions: secPortionsRef, customizations: secCustomRef, inventory: secInvRef };
    refMap[step]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Select first category by default once loaded (if user hasn't picked one yet and cats exist)
  useEffect(() => {
    if (selectedCat === 'all' && cats.length > 0 && !globalSearch) {
      // Keep 'all' or let user click any category; default to first category to match mockup
      setSelectedCat(cats[0]._id);
    }
  }, [cats]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close modals / dropdown on Escape
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
        if (catModalOpen) setCatModalOpen(false);
        else if (itemModalOpen) setItemModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [catModalOpen, itemModalOpen]);

  // Auto-save new-dish draft to sessionStorage
  useEffect(() => {
    if (!itemModalOpen || editing) return;
    if (!form.name && !form.description && !form.price && !form.image && form.portions.length === 0) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form));
      setDraftSavedAt('Draft saved just now');
    } catch {
      // ignore storage errors
    }
  }, [form, itemModalOpen, editing]);

  const run = async (fn) => {
    setError('');
    setSaving(true);
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const itemCountForCat = useCallback(
    (catId) => items.filter((i) => (i.category?._id || i.category) === catId).length,
    [items]
  );

  const visibleCats = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return cats;
    return cats.filter((c) => c.name.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q));
  }, [cats, catSearch]);

  const activeCategoryObj = useMemo(
    () => cats.find((c) => c._id === selectedCat) || null,
    [cats, selectedCat]
  );

  // Filtered + sorted dishes
  const filteredItems = useMemo(() => {
    const qGlobal = globalSearch.trim().toLowerCase();
    const qDish = dishSearch.trim().toLowerCase();
    const list = items.filter((i) => {
      if (!qGlobal && selectedCat !== 'all' && (i.category?._id || i.category) !== selectedCat) return false;
      if (statusFilter === 'available' && !i.isAvailable) return false;
      if (statusFilter === 'soldout' && i.isAvailable) return false;
      const hay = `${i.name} ${i.description || ''} ${i.category?.name || ''}`.toLowerCase();
      if (qGlobal && !hay.includes(qGlobal)) return false;
      if (qDish && !hay.includes(qDish)) return false;
      return true;
    });

    const priceOf = (i) =>
      i.portions?.length > 0 ? Math.min(...i.portions.map((p) => Number(p.price) || 0)) : Number(i.price) || 0;

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return priceOf(a) - priceOf(b);
      if (sortBy === 'price_desc') return priceOf(b) - priceOf(a);
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
  }, [items, selectedCat, globalSearch, dishSearch, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pagedItems = filteredItems.slice(pageStart, pageStart + pageSize);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [selectedCat, globalSearch, dishSearch, statusFilter, sortBy, pageSize]);

  // CSV Export (OWASP formula-safe)
  const exportMenuCsv = () => {
    const rows = [
      ['Dish Name', 'Category', 'Base Price (Rs.)', 'Calories (kcal)', 'Portions', 'Customizations', 'Ingredients', 'Status'],
      ...filteredItems.map((i) => [
        i.name,
        i.category?.name || '',
        i.portions?.length ? Math.min(...i.portions.map((p) => p.price)) : i.price,
        i.calories ?? '',
        (i.portions || []).map((p) => `${p.label}: Rs. ${p.price}`).join('; '),
        (i.addons || []).map((a) => `${a.name}${a.price ? ` (+Rs. ${a.price})` : ''}`).join('; '),
        (i.ingredients || []).map((r) => `${r.ingredient?.name || 'Ingredient'} (${r.quantity} ${r.ingredient?.unit || ''})`).join('; '),
        i.isAvailable ? 'Available' : 'Sold Out',
      ]),
    ];
    const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bazm-menu-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Selection helpers
  const allOnPageSelected = pagedItems.length > 0 && pagedItems.every((i) => selectedIds.has(i._id));
  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) pagedItems.forEach((i) => next.delete(i._id));
      else pagedItems.forEach((i) => next.add(i._id));
      return next;
    });
  };
  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const bulkToggleAvailability = () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    run(async () => {
      await Promise.all(ids.map((id) => api(`/menu/${id}/availability`, { method: 'PATCH', token })));
      setSelectedIds(new Set());
    });
  };

  const bulkDelete = () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} selected menu item${ids.length === 1 ? '' : 's'}?`)) return;
    run(async () => {
      await Promise.all(ids.map((id) => api(`/menu/${id}`, { method: 'DELETE', token })));
      setSelectedIds(new Set());
    });
  };

  // Open Add / Edit Dish Modal
  const openCreateItem = () => {
    setError('');
    setEditing(null);
    setShowUrlInput(false);
    setIngSearch('');
    setIngTarget('default');
    const defaultCat = activeCategoryObj?._id || cats[0]?._id || '';
    let restored = null;
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) restored = JSON.parse(raw);
    } catch {
      // ignore
    }
    setForm(
      restored && typeof restored === 'object'
        ? { ...emptyForm, ...restored, category: restored.category || defaultCat }
        : { ...emptyForm, category: defaultCat }
    );
    setDraftSavedAt(restored ? 'Restored unsaved draft' : '');
    setItemModalOpen(true);
  };

  const openEditItem = (i) => {
    setError('');
    setEditing(i._id);
    setShowUrlInput(false);
    setIngSearch('');
    setDraftSavedAt('');
    const mappedPortions = (i.portions || []).map((p) => ({
      label: p.label,
      price: p.price,
      calories: p.calories ?? '',
      ingredients: (p.ingredients || []).map((row) => ({
        ingredient: row.ingredient?._id || row.ingredient || '',
        quantity: row.quantity,
      })),
    }));
    setIngTarget(mappedPortions.length > 0 ? 0 : 'default');
    setForm({
      name: i.name,
      description: i.description || '',
      price: i.price,
      calories: i.calories ?? '',
      image: i.image || '',
      category: i.category?._id || i.category || '',
      portions: mappedPortions,
      addons: (i.addons || []).map((a) => ({ group: a.group || 'Add-ons', name: a.name, price: a.price || 0 })),
      ingredients: (i.ingredients || []).map((row) => ({
        ingredient: row.ingredient?._id || row.ingredient || '',
        quantity: row.quantity,
      })),
    });
    setItemModalOpen(true);
    setOpenMenuId(null);
  };

  const duplicateItem = (i) => {
    setError('');
    setEditing(null);
    setShowUrlInput(false);
    setIngSearch('');
    setDraftSavedAt('Duplicated from existing item');
    const mappedPortions = (i.portions || []).map((p) => ({
      label: p.label,
      price: p.price,
      calories: p.calories ?? '',
      ingredients: (p.ingredients || []).map((row) => ({
        ingredient: row.ingredient?._id || row.ingredient || '',
        quantity: row.quantity,
      })),
    }));
    setIngTarget(mappedPortions.length > 0 ? 0 : 'default');
    setForm({
      name: `${i.name} (Copy)`,
      description: i.description || '',
      price: i.price,
      calories: i.calories ?? '',
      image: i.image || '',
      category: i.category?._id || i.category || '',
      portions: mappedPortions,
      addons: (i.addons || []).map((a) => ({ group: a.group || 'Add-ons', name: a.name, price: a.price || 0 })),
      ingredients: (i.ingredients || []).map((row) => ({
        ingredient: row.ingredient?._id || row.ingredient || '',
        quantity: row.quantity,
      })),
    });
    setItemModalOpen(true);
    setOpenMenuId(null);
  };

  const setF = (k) => (e) => setForm((prev) => ({ ...prev, [k]: e.target.value }));
  const setC = (k) => (e) => setCatForm((prev) => ({ ...prev, [k]: e.target.value }));

  // Dish photo upload (click or drag & drop)
  const uploadDishFile = (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Dish photo must be under 5 MB.');
      return;
    }
    setError('');
    setUploadingDish(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await api('/menu/upload', { method: 'POST', token, body: { dataUrl: reader.result } });
        setForm((prev) => ({ ...prev, image: res.url }));
      } catch (err) {
        setError(err.message);
      } finally {
        setUploadingDish(false);
      }
    };
    reader.onerror = () => {
      setError('Could not read selected file');
      setUploadingDish(false);
    };
    reader.readAsDataURL(file);
  };

  // Portions helpers
  const addPortionRow = () =>
    setForm((f) => {
      const next = [...f.portions, { label: '', price: '', calories: '', ingredients: [] }];
      if (f.portions.length === 0) setIngTarget(0);
      return { ...f, portions: next };
    });
  const updatePortionRow = (idx, field, value) =>
    setForm((f) => ({ ...f, portions: f.portions.map((r, i) => (i === idx ? { ...r, [field]: value } : r)) }));
  const removePortionRow = (idx) => {
    setForm((f) => ({ ...f, portions: f.portions.filter((_, i) => i !== idx) }));
    setIngTarget((cur) => (typeof cur === 'number' && cur >= idx ? 'default' : cur));
  };

  const applyPreset = (preset) => {
    if (preset === 'desi') {
      setForm((f) => ({
        ...f,
        portions: [
          { label: 'Half (0.5kg)', price: '', calories: '', ingredients: [] },
          { label: 'Full (1kg)', price: '', calories: '', ingredients: [] },
          { label: 'Family (2kg)', price: '', calories: '', ingredients: [] },
        ],
      }));
      setIngTarget(0);
    } else if (preset === 'pizza') {
      setForm((f) => ({
        ...f,
        portions: [
          { label: 'Small (9")', price: '', calories: '', ingredients: [] },
          { label: 'Medium (12")', price: '', calories: '', ingredients: [] },
          { label: 'Large (15")', price: '', calories: '', ingredients: [] },
        ],
        addons:
          f.addons.length > 0
            ? f.addons
            : [
                { group: 'Stuffing / Crust', name: 'Cheese Stuffed Crust', price: 300 },
                { group: 'Toppings', name: 'Extra Cheese', price: 150 },
                { group: 'Toppings', name: 'Black Olives', price: 100 },
              ],
      }));
      setIngTarget(0);
    }
  };

  // Add-ons helpers
  const addAddonRow = (groupName = 'Add-ons') =>
    setForm((f) => ({ ...f, addons: [...f.addons, { group: groupName, name: '', price: 0 }] }));
  const updateAddonRow = (idx, field, value) =>
    setForm((f) => ({ ...f, addons: f.addons.map((r, i) => (i === idx ? { ...r, [field]: value } : r)) }));
  const removeAddonRow = (idx) =>
    setForm((f) => ({ ...f, addons: f.addons.filter((_, i) => i !== idx) }));

  const addonGroupSummary = useMemo(() => {
    const map = new Map();
    form.addons.forEach((a) => {
      const g = (a.group || 'Add-ons').trim() || 'Add-ons';
      map.set(g, (map.get(g) || 0) + 1);
    });
    return [...map.entries()];
  }, [form.addons]);

  // Ingredients helpers (supports dish-level 'default' OR per-portion index)
  const activeIngTarget =
    typeof ingTarget === 'number' && ingTarget >= 0 && ingTarget < form.portions.length ? ingTarget : 'default';

  const activeIngredients = useMemo(
    () => (activeIngTarget === 'default' ? form.ingredients : form.portions[activeIngTarget]?.ingredients || []),
    [activeIngTarget, form.ingredients, form.portions]
  );

  const setActiveIngredients = (updater) => {
    setForm((f) => {
      if (activeIngTarget === 'default') {
        return { ...f, ingredients: updater(f.ingredients || []) };
      }
      return {
        ...f,
        portions: f.portions.map((p, idx) =>
          idx === activeIngTarget ? { ...p, ingredients: updater(p.ingredients || []) } : p
        ),
      };
    });
  };

  const linkIngredientById = (invId) => {
    if (!invId) return;
    if (activeIngredients.some((r) => r.ingredient === invId)) return;
    setActiveIngredients((list) => [...list, { ingredient: invId, quantity: '1' }]);
    setIngSearch('');
  };
  const updateIngredientRow = (idx, field, value) =>
    setActiveIngredients((list) => list.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  const removeIngredientRow = (idx) =>
    setActiveIngredients((list) => list.filter((_, i) => i !== idx));

  const invById = (id) => inventory.find((inv) => inv._id === id);

  const matchingInventory = useMemo(() => {
    const linked = new Set(activeIngredients.map((r) => r.ingredient));
    const q = ingSearch.trim().toLowerCase();
    return inventory
      .filter((inv) => !linked.has(inv._id))
      .filter((inv) => !q || inv.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [inventory, activeIngredients, ingSearch]);

  // Validation & Save Dish
  const parseCalories = (v) => {
    if (v === '' || v === null || v === undefined) return { ok: true, value: null };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 20000) return { ok: false };
    return { ok: true, value: Math.round(n) };
  };

  const saveItem = async (e) => {
    e.preventDefault();
    const itemCalories = parseCalories(form.calories);
    if (!itemCalories.ok) {
      setError('Calories must be a number between 0 and 20000 (or left blank).');
      return;
    }

    const cleanIngredientList = (rows, contextLabel) => {
      const cleaned = [];
      const seen = new Set();
      for (const row of rows || []) {
        if (!row.ingredient && !row.quantity) continue;
        const qty = Number(row.quantity);
        if (!row.ingredient || !Number.isFinite(qty) || qty <= 0) {
          return { error: `Each linked ingredient (${contextLabel}) needs a quantity greater than 0.` };
        }
        if (seen.has(row.ingredient)) {
          return { error: `Duplicate ingredient linked in ${contextLabel} — combine quantities into a single row.` };
        }
        seen.add(row.ingredient);
        cleaned.push({ ingredient: row.ingredient, quantity: qty });
      }
      return { cleaned };
    };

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
        setError(`Calories for portion "${row.label.trim()}" must be between 0 and 20000.`);
        return;
      }
      const ingRes = cleanIngredientList(row.ingredients, `portion "${row.label.trim()}"`);
      if (ingRes.error) {
        setError(ingRes.error);
        return;
      }
      cleanedPortions.push({ label: row.label.trim(), price: pr, calories: kcal.value, ingredients: ingRes.cleaned });
    }

    const cleanedAddons = [];
    for (const row of form.addons) {
      if (!row.name || !row.name.trim()) continue;
      const pr = Number(row.price || 0);
      if (!Number.isFinite(pr) || pr < 0) {
        setError('Add-on price must be 0 or greater.');
        return;
      }
      cleanedAddons.push({ group: (row.group || 'Add-ons').trim(), name: row.name.trim(), price: pr });
    }

    const dishIngRes = cleanIngredientList(form.ingredients, 'default dish recipe');
    if (dishIngRes.error) {
      setError(dishIngRes.error);
      return;
    }
    const cleanedIngredients = dishIngRes.cleaned;

    if (cleanedPortions.length === 0 && (form.price === '' || Number(form.price) < 0)) {
      setError('Enter a base price or add at least one portion size.');
      return;
    }

    const basePrice =
      cleanedPortions.length > 0 && (form.price === '' || Number(form.price) <= 0)
        ? Math.min(...cleanedPortions.map((p) => p.price))
        : Number(form.price);

    const ok = await run(async () => {
      const body = {
        ...form,
        name: form.name.trim(),
        description: form.description.trim(),
        price: basePrice,
        calories: itemCalories.value,
        portions: cleanedPortions,
        addons: cleanedAddons,
        ingredients: cleanedIngredients,
      };
      await api(editing ? `/menu/${editing}` : '/menu', { method: editing ? 'PUT' : 'POST', token, body });
    });

    if (ok) {
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
      setForm(emptyForm);
      setEditing(null);
      setItemModalOpen(false);
    }
  };

  // Category modal handlers
  const openCreateCat = () => {
    setError('');
    setEditingCat(null);
    setCatForm({ ...emptyCat, sortOrder: cats.length });
    setCatModalOpen(true);
  };

  const openEditCat = (c, e) => {
    e?.stopPropagation();
    setError('');
    setEditingCat(c._id);
    setCatForm({ name: c.name, description: c.description || '', image: c.image || '', sortOrder: c.sortOrder || 0 });
    setCatModalOpen(true);
  };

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

  const saveCat = async (e) => {
    e.preventDefault();
    const ok = await run(async () => {
      const body = {
        name: catForm.name.trim(),
        description: catForm.description.trim(),
        image: catForm.image || '',
        sortOrder: Number(catForm.sortOrder) || 0,
      };
      const created = await api(editingCat ? `/categories/${editingCat}` : '/categories', {
        method: editingCat ? 'PUT' : 'POST',
        token,
        body,
      });
      if (!editingCat && created?._id) setSelectedCat(created._id);
    });
    if (ok) {
      setCatForm(emptyCat);
      setEditingCat(null);
      setCatModalOpen(false);
    }
  };

  const deleteCat = (c, e) => {
    e?.stopPropagation();
    if (!window.confirm(`Delete category "${c.name}"?`)) return;
    run(async () => {
      await api(`/categories/${c._id}`, { method: 'DELETE', token });
      if (selectedCat === c._id) setSelectedCat('all');
    });
  };

  const modalCatName = cats.find((c) => c._id === form.category)?.name || activeCategoryObj?.name || 'Menu';

  // Pagination page numbers
  const pageNumbers = useMemo(() => {
    const nums = [];
    for (let p = 1; p <= totalPages; p++) nums.push(p);
    return nums;
  }, [totalPages]);

  return (
    <div className="mm-root" onClick={() => openMenuId && setOpenMenuId(null)}>
      {/* Top Header Bar */}
      {isCompact ? (
        <div className="mm-mob-shell">
          <div className="mm-mob-header">
            <div>
              <h1 className="mm-mob-title">Menu Management</h1>
              <p className="mm-mob-sub">Manage categories &amp; items</p>
            </div>
            <div className="mm-mob-head-actions">
              <button type="button" className="mm-icon-btn" onClick={() => setShowMobFilters((v) => !v)} title="Filter & Export" aria-label="Toggle filters">
                <SearchIco />
              </button>
              <button type="button" className="mm-mob-add-cat" onClick={openCreateCat}>
                + Category
              </button>
            </div>
          </div>

          {error && (
            <div className="mm-alert" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button>
            </div>
          )}

          {/* Category pill chips */}
          <div className="mm-mob-cats">
            <button
              type="button"
              className={`mm-mob-cat-chip ${selectedCat === 'all' ? 'active' : ''}`}
              onClick={() => setSelectedCat('all')}
            >
              {selectedCat === 'all' && <span>✓</span>}
              <span>All ({items.length})</span>
            </button>
            {cats.map((c) => {
              const count = itemCountForCat(c._id);
              const active = selectedCat === c._id;
              return (
                <button
                  key={c._id}
                  type="button"
                  className={`mm-mob-cat-chip ${active ? 'active' : ''}`}
                  onClick={() => setSelectedCat(c._id)}
                >
                  {active && <span>✓</span>}
                  <span>{c.name} ({count})</span>
                </button>
              );
            })}
          </div>

          {/* Search + filter icon row */}
          <div className="mm-mob-search-row">
            <div className="mm-search-box mm-mob-search-input">
              <SearchIco />
              <input
                type="search"
                placeholder="Search dishes..."
                value={dishSearch}
                onChange={(e) => setDishSearch(e.target.value)}
                aria-label="Search dishes"
              />
            </div>
            <button
              type="button"
              className={`mm-mob-filter-btn ${showMobFilters ? 'active' : ''}`}
              onClick={() => setShowMobFilters((v) => !v)}
              aria-label="Filter and sort"
            >
              <FilterIco />
            </button>
          </div>

          {showMobFilters && (
            <div className="mm-mob-filter-drawer">
              <select className="mm-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">All Statuses</option>
                <option value="available">Available</option>
                <option value="soldout">Sold Out</option>
              </select>
              <select className="mm-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                <option value="newest">Newest First</option>
                <option value="name_asc">Name (A–Z)</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
              <button type="button" className="mm-btn mm-btn-outline mm-btn-sm" onClick={exportMenuCsv}>
                <DownloadIco /> Export CSV
              </button>
              {activeCategoryObj && (
                <button type="button" className="mm-btn mm-btn-outline mm-btn-sm" onClick={(e) => openEditCat(activeCategoryObj, e)}>
                  <PencilIco /> Edit Category
                </button>
              )}
            </div>
          )}

          <div className="mm-mob-count-line">
            Showing {filteredItems.length} dish{filteredItems.length === 1 ? '' : 'es'} in{' '}
            <strong>{activeCategoryObj ? activeCategoryObj.name : 'All Categories'}</strong>
          </div>

          {/* Horizontal mobile dish cards */}
          {pagedItems.length === 0 ? (
            <div className="mm-empty">
              <p>No dishes found.</p>
            </div>
          ) : (
            <div className="mm-mob-list">
              {pagedItems.map((i) => {
                const displayPrice =
                  i.portions?.length > 0 ? Math.min(...i.portions.map((p) => Number(p.price) || 0)) : Number(i.price) || 0;
                const addonLabels = [...new Set((i.addons || []).map((a) => a.name).filter(Boolean))];
                const sizeHint =
                  i.portions?.length > 0
                    ? `${i.portions.length} size${i.portions.length === 1 ? '' : 's'} (${i.portions.slice(0, 2).map((p) => p.label.split(' ')[0]).join(', ')})`
                    : 'Single Standard';
                return (
                  <div className="mm-mob-card" key={i._id}>
                    <div className="mm-mob-card-top">
                      <div className="mm-mob-thumb">
                        {i.image ? <img src={assetUrl(i.image)} alt={i.name} loading="lazy" /> : <span>بزم</span>}
                      </div>
                      <div className="mm-mob-info">
                        <div className="mm-mob-row1">
                          <strong className="mm-mob-dish-name">{i.name}</strong>
                          <strong className="mm-mob-price">{fmtRs(displayPrice)}</strong>
                        </div>
                        <div className="mm-mob-row2">
                          <span className="mm-mob-desc">{i.description || '\u00A0'}</span>
                          <span className="mm-mob-sizes">{sizeHint}</span>
                        </div>
                        {addonLabels.length > 0 && (
                          <div className="mm-mob-tags">
                            {addonLabels.slice(0, 3).map((lbl, idx) => (
                              <span className="mm-mob-tag" key={idx}>{lbl}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mm-mob-card-foot">
                      <div className="mm-status-cell">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(i.isAvailable)}
                          className={`mm-switch ${i.isAvailable ? 'on' : ''}`}
                          onClick={() => run(() => api(`/menu/${i._id}/availability`, { method: 'PATCH', token }))}
                        >
                          <span className="mm-switch-knob" />
                        </button>
                        <span className={`mm-status-text ${i.isAvailable ? 'on' : 'off'}`}>
                          {i.isAvailable ? 'Available' : 'Sold Out'}
                        </span>
                      </div>
                      <div className="mm-mob-foot-right">
                        {i.ingredients?.length > 0 && i.inStock === false && (
                          <span className="mm-mob-low-badge">Low stock</span>
                        )}
                        <button type="button" className="mm-icon-btn" title="Edit dish" onClick={() => openEditItem(i)}>
                          <PencilIco />
                        </button>
                        <button
                          type="button"
                          className="mm-icon-btn danger"
                          title="Delete dish"
                          onClick={() =>
                            window.confirm(`Delete "${i.name}"?`) &&
                            run(() => api(`/menu/${i._id}`, { method: 'DELETE', token }))
                          }
                        >
                          <TrashIco />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="mm-pagination" style={{ paddingBottom: 72 }}>
              <div className="mm-page-controls">
                <button type="button" className="mm-page-btn" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  ‹ Prev
                </button>
                <span className="mm-page-info">Page {safePage} of {totalPages}</span>
                <button type="button" className="mm-page-btn" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Next ›
                </button>
              </div>
            </div>
          )}

          <button type="button" className="mm-mob-fab" onClick={openCreateItem}>
            + Add Menu Item
          </button>
        </div>
      ) : (
      <>
      <div className="mm-header">
        <div>
          <h1 className="mm-title">Menu Management</h1>
          <p className="mm-subtitle">Manage categories, dishes, portions, add-ons &amp; ingredients</p>
        </div>
        <div className="mm-header-actions">
          <div className="mm-search-box mm-search-global">
            <SearchIco />
            <input
              type="search"
              placeholder="Search menu..."
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              aria-label="Search entire menu"
            />
          </div>
          <a href="/" target="_blank" rel="noreferrer" className="mm-btn mm-btn-outline">
            <ExternalIco />
            <span>View Live Menu</span>
          </a>
          <button type="button" className="mm-btn mm-btn-outline" onClick={exportMenuCsv}>
            <DownloadIco />
            <span>Export Menu</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mm-alert" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button>
        </div>
      )}

      {/* Two-column workspace */}
      <div className="mm-layout">
        {/* Left Sidebar: Categories */}
        <aside className="mm-card mm-cat-card">
          <div className="mm-cat-head">
            <h2 className="mm-card-title">Categories ({cats.length})</h2>
            <button type="button" className="mm-btn mm-btn-outline mm-btn-sm" onClick={openCreateCat}>
              + Add Category
            </button>
          </div>

          <div className="mm-search-box mm-cat-search">
            <SearchIco />
            <input
              type="search"
              placeholder="Search categories..."
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
              aria-label="Search categories"
            />
          </div>

          <div className="mm-cat-list">
            <div
              role="button"
              tabIndex={0}
              className={`mm-cat-item ${selectedCat === 'all' && !globalSearch ? 'active' : ''}`}
              onClick={() => {
                setSelectedCat('all');
                setGlobalSearch('');
              }}
              onKeyDown={(e) => e.key === 'Enter' && setSelectedCat('all')}
            >
              <span className="mm-cat-grip"><GripIco /></span>
              <div className="mm-cat-meta">
                <div className="mm-cat-name">All Categories</div>
                <div className="mm-cat-count">{items.length} item{items.length === 1 ? '' : 's'}</div>
              </div>
              {selectedCat === 'all' && !globalSearch && <CheckCircleIco />}
            </div>

            {visibleCats.map((c) => {
              const count = itemCountForCat(c._id);
              const isActive = selectedCat === c._id && !globalSearch;
              return (
                <div
                  key={c._id}
                  role="button"
                  tabIndex={0}
                  className={`mm-cat-item ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedCat(c._id);
                    setGlobalSearch('');
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedCat(c._id)}
                >
                  <span className="mm-cat-grip"><GripIco /></span>
                  <div className="mm-cat-meta">
                    <div className="mm-cat-name">{c.name}</div>
                    <div className="mm-cat-count">{count} item{count === 1 ? '' : 's'}</div>
                  </div>
                  <div className="mm-cat-right">
                    <div className="mm-cat-hover-actions">
                      <button type="button" className="mm-icon-btn" title="Edit category" onClick={(e) => openEditCat(c, e)}>
                        <PencilIco />
                      </button>
                      <button type="button" className="mm-icon-btn danger" title="Delete category" onClick={(e) => deleteCat(c, e)}>
                        <TrashIco />
                      </button>
                    </div>
                    {isActive && <span className="mm-cat-check"><CheckCircleIco /></span>}
                  </div>
                </div>
              );
            })}

            {visibleCats.length === 0 && (
              <p className="mm-empty-sm">No matching categories.</p>
            )}
          </div>

          <button type="button" className="mm-new-cat-dashed" onClick={openCreateCat}>
            + New Category
          </button>
        </aside>

        {/* Right Main Card: Current Menu Items */}
        <section className="mm-card mm-items-card">
          <div className="mm-items-top">
            <h2 className="mm-card-title">Current Menu Items</h2>
          </div>

          <div className="mm-toolbar">
            <div className="mm-toolbar-left">
              <strong className="mm-active-cat-label">
                {globalSearch ? `Search: "${globalSearch}"` : activeCategoryObj ? activeCategoryObj.name : 'All Categories'}
              </strong>
              <span className="mm-count-pill">{filteredItems.length} item{filteredItems.length === 1 ? '' : 's'}</span>
            </div>

            <div className="mm-toolbar-right">
              <div className="mm-search-box mm-search-dish">
                <SearchIco />
                <input
                  type="search"
                  placeholder="Search dishes..."
                  value={dishSearch}
                  onChange={(e) => setDishSearch(e.target.value)}
                  aria-label="Search dishes in current category"
                />
              </div>

              <select className="mm-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
                <option value="all">All Statuses</option>
                <option value="available">Available</option>
                <option value="soldout">Sold Out</option>
              </select>

              <select className="mm-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort dishes">
                <option value="newest">Newest First</option>
                <option value="name_asc">Name (A–Z)</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>

              <div className="mm-view-toggle" role="group" aria-label="View mode">
                <button
                  type="button"
                  className={viewMode === 'table' ? 'active' : ''}
                  onClick={() => setViewMode('table')}
                  title="Table view"
                >
                  <ListIco />
                </button>
                <button
                  type="button"
                  className={viewMode === 'grid' ? 'active' : ''}
                  onClick={() => setViewMode('grid')}
                  title="Grid view"
                >
                  <GridIco />
                </button>
              </div>

              <button type="button" className="mm-btn mm-btn-primary" onClick={openCreateItem}>
                + Add Menu Item
              </button>
            </div>
          </div>

          {selectedIds.size > 0 && (
            <div className="mm-bulk-bar">
              <span><strong>{selectedIds.size}</strong> selected</span>
              <div className="mm-bulk-actions">
                <button type="button" className="mm-btn mm-btn-outline mm-btn-sm" onClick={bulkToggleAvailability} disabled={saving}>
                  Toggle Status
                </button>
                <button type="button" className="mm-btn mm-btn-danger-outline mm-btn-sm" onClick={bulkDelete} disabled={saving}>
                  Delete Selected
                </button>
                <button type="button" className="mm-link-btn" onClick={() => setSelectedIds(new Set())}>
                  Clear
                </button>
              </div>
            </div>
          )}

          {pagedItems.length === 0 ? (
            <div className="mm-empty">
              <p>No dishes found in this view.</p>
              <button type="button" className="mm-btn mm-btn-primary" onClick={openCreateItem}>
                + Add Menu Item
              </button>
            </div>
          ) : viewMode === 'table' ? (
            <div className="mm-table-wrap">
              <table className="mm-table">
                <thead>
                  <tr>
                    <th className="mm-col-check">
                      <input type="checkbox" checked={allOnPageSelected} onChange={toggleSelectAll} aria-label="Select all dishes on page" />
                    </th>
                    <th>Dish Name</th>
                    <th>Base Price</th>
                    <th>Portions &amp; Sizes</th>
                    <th>Customizations</th>
                    <th>Ingredients (Inventory)</th>
                    <th>Status</th>
                    <th className="mm-col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.map((i) => {
                    const displayPrice =
                      i.portions?.length > 0 ? Math.min(...i.portions.map((p) => Number(p.price) || 0)) : Number(i.price) || 0;
                    const portionIngCount = (i.portions || []).reduce((s, p) => s + (p.ingredients || []).length, 0);
                    const ingCount = (i.ingredients || []).length + portionIngCount;
                    const addonLabels = [...new Set((i.addons || []).map((a) => a.name).filter(Boolean))];
                    return (
                      <tr key={i._id} className={selectedIds.has(i._id) ? 'selected' : ''}>
                        <td className="mm-col-check">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(i._id)}
                            onChange={() => toggleSelectOne(i._id)}
                            aria-label={`Select ${i.name}`}
                          />
                        </td>
                        <td>
                          <div className="mm-dish-cell">
                            <div className="mm-dish-thumb">
                              {i.image ? (
                                <img src={assetUrl(i.image)} alt={i.name} loading="lazy" />
                              ) : (
                                <span className="mm-thumb-placeholder">بزم</span>
                              )}
                            </div>
                            <div className="mm-dish-info">
                              <div className="mm-dish-name">{i.name}</div>
                              {i.description && <div className="mm-dish-desc">{i.description}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="mm-price-cell">
                          <strong>{fmtRs(displayPrice)}</strong>
                          {i.calories != null && !(i.portions?.length > 0) && (
                            <div className="mm-sub-note">{i.calories} kcal</div>
                          )}
                        </td>
                        <td>
                          <div className="mm-pill-stack">
                            {i.portions?.length > 0 ? (
                              i.portions.slice(0, 3).map((p, idx) => (
                                <span className="mm-tag-pill" key={idx} title={`${fmtRs(p.price)}${p.calories != null ? ` · ${p.calories} kcal` : ''}`}>
                                  {p.label}
                                </span>
                              ))
                            ) : (
                              <span className="mm-tag-pill muted">Single Standard</span>
                            )}
                            {i.portions?.length > 3 && (
                              <span className="mm-tag-pill muted">+{i.portions.length - 3} more</span>
                            )}
                          </div>
                        </td>
                        <td>
                          {addonLabels.length > 0 ? (
                            <div className="mm-pill-stack">
                              {addonLabels.slice(0, 2).map((lbl, idx) => (
                                <span className="mm-tag-pill" key={idx}>{lbl}</span>
                              ))}
                              {addonLabels.length > 2 && (
                                <span className="mm-tag-pill muted">+{addonLabels.length - 2} more</span>
                              )}
                            </div>
                          ) : (
                            <span className="mm-none-text">None</span>
                          )}
                        </td>
                        <td>
                          {ingCount === 0 ? (
                            <div className="mm-inv-status">
                              <span className="mm-dot gray" />
                              <span className="mm-inv-muted">Not Linked</span>
                            </div>
                          ) : i.inStock === false ? (
                            <div className="mm-inv-status">
                              <span className="mm-dot amber" />
                              <div>
                                <div className="mm-inv-label">Out of stock</div>
                                <div className="mm-inv-sub">in Inventory</div>
                              </div>
                            </div>
                          ) : (
                            <div className="mm-inv-status">
                              <span className="mm-dot green" />
                              <div>
                                <div className="mm-inv-label">Linked</div>
                                <div className="mm-inv-sub">({ingCount} ingredient{ingCount === 1 ? '' : 's'})</div>
                              </div>
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="mm-status-cell">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(i.isAvailable)}
                              aria-label={`Toggle availability for ${i.name}`}
                              className={`mm-switch ${i.isAvailable ? 'on' : ''}`}
                              onClick={() => run(() => api(`/menu/${i._id}/availability`, { method: 'PATCH', token }))}
                            >
                              <span className="mm-switch-knob" />
                            </button>
                            <span className={`mm-status-text ${i.isAvailable ? 'on' : 'off'}`}>
                              {i.isAvailable ? 'Available' : 'Sold Out'}
                            </span>
                          </div>
                        </td>
                        <td className="mm-col-actions">
                          <div className="mm-row-actions">
                            <button type="button" className="mm-icon-btn" title="Edit dish" onClick={() => openEditItem(i)}>
                              <PencilIco />
                            </button>
                            <button
                              type="button"
                              className="mm-icon-btn danger"
                              title="Delete dish"
                              onClick={() =>
                                window.confirm(`Delete "${i.name}"?`) &&
                                run(() => api(`/menu/${i._id}`, { method: 'DELETE', token }))
                              }
                            >
                              <TrashIco />
                            </button>
                            <div className="mm-more-wrap">
                              <button
                                type="button"
                                className="mm-icon-btn"
                                title="More actions"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuId(openMenuId === i._id ? null : i._id);
                                }}
                              >
                                <DotsIco />
                              </button>
                              {openMenuId === i._id && (
                                <div className="mm-dropdown" onClick={(e) => e.stopPropagation()}>
                                  <button type="button" onClick={() => openEditItem(i)}>Edit Dish</button>
                                  <button type="button" onClick={() => duplicateItem(i)}>Duplicate Dish</button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      run(() => api(`/menu/${i._id}/availability`, { method: 'PATCH', token }));
                                    }}
                                  >
                                    Mark as {i.isAvailable ? 'Sold Out' : 'Available'}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mm-grid-view">
              {pagedItems.map((i) => {
                const displayPrice =
                  i.portions?.length > 0 ? Math.min(...i.portions.map((p) => Number(p.price) || 0)) : Number(i.price) || 0;
                const ingCount = (i.ingredients || []).length;
                return (
                  <div className="mm-grid-card" key={i._id}>
                    <div className="mm-grid-media">
                      {i.image ? <img src={assetUrl(i.image)} alt={i.name} loading="lazy" /> : <span>بزم</span>}
                      <span className={`mm-grid-badge ${i.isAvailable ? 'on' : 'off'}`}>
                        {i.isAvailable ? 'Available' : 'Sold Out'}
                      </span>
                    </div>
                    <div className="mm-grid-body">
                      <div className="mm-grid-top">
                        <strong>{i.name}</strong>
                        <span className="mm-grid-price">{fmtRs(displayPrice)}</span>
                      </div>
                      {i.description && <p className="mm-dish-desc">{i.description}</p>}
                      <div className="mm-pill-stack" style={{ marginTop: 8 }}>
                        {i.portions?.length > 0 ? (
                          i.portions.slice(0, 2).map((p, idx) => <span className="mm-tag-pill" key={idx}>{p.label}</span>)
                        ) : (
                          <span className="mm-tag-pill muted">Single Standard</span>
                        )}
                        <span className="mm-tag-pill muted">
                          {ingCount === 0 ? 'No ingredients' : `${ingCount} ingredient${ingCount === 1 ? '' : 's'}`}
                        </span>
                      </div>
                    </div>
                    <div className="mm-grid-foot">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(i.isAvailable)}
                        className={`mm-switch ${i.isAvailable ? 'on' : ''}`}
                        onClick={() => run(() => api(`/menu/${i._id}/availability`, { method: 'PATCH', token }))}
                      >
                        <span className="mm-switch-knob" />
                      </button>
                      <div className="mm-row-actions">
                        <button type="button" className="mm-icon-btn" title="Edit" onClick={() => openEditItem(i)}><PencilIco /></button>
                        <button
                          type="button"
                          className="mm-icon-btn danger"
                          title="Delete"
                          onClick={() =>
                            window.confirm(`Delete "${i.name}"?`) &&
                            run(() => api(`/menu/${i._id}`, { method: 'DELETE', token }))
                          }
                        >
                          <TrashIco />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Footer */}
          <div className="mm-pagination">
            <div className="mm-page-info">
              {filteredItems.length === 0
                ? 'Showing 0 dishes'
                : `Showing ${pageStart + 1}–${Math.min(pageStart + pageSize, filteredItems.length)} of ${filteredItems.length} dishes`}
            </div>
            <div className="mm-page-controls">
              <button
                type="button"
                className="mm-page-btn"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ‹ Previous
              </button>
              {pageNumbers.map((num) => (
                <button
                  type="button"
                  key={num}
                  className={`mm-page-num ${num === safePage ? 'active' : ''}`}
                  onClick={() => setPage(num)}
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                className="mm-page-btn"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next ›
              </button>
            </div>
            <div className="mm-page-size">
              <span>Items per page:</span>
              <select className="mm-select mm-select-sm" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>
        </section>
      </div>
      </>
      )}

      {/* Add / Edit Menu Item Modal (3-column layout matching uploaded mockup) */}
      {itemModalOpen && (
        <div className="mm-backdrop" onClick={() => setItemModalOpen(false)}>
          <div className="mm-modal" role="dialog" aria-modal="true" aria-labelledby="mm-modal-title" onClick={(e) => e.stopPropagation()}>
            <div className="mm-modal-head">
              <div>
                <h2 id="mm-modal-title" className="mm-modal-title">
                  {editing ? 'Edit Menu Item' : 'Add New Menu Item'}
                </h2>
                <p className="mm-modal-sub">
                  {editing ? `Update details for "${form.name || 'this dish'}"` : `Add a new dish to ${modalCatName} category`}
                </p>
              </div>
              <div className="mm-modal-head-right">
                <span className="mm-modal-cat-pill">{modalCatName}</span>
                <button type="button" className="mm-icon-btn" onClick={() => setItemModalOpen(false)} aria-label="Close modal">
                  <CloseIco />
                </button>
              </div>
            </div>

            <form onSubmit={saveItem}>
              {isCompact && (
                <div className="mm-mob-steps">
                  {[
                    ['details', '1. Details'],
                    ['portions', '2. Portions'],
                    ['customizations', '3. Customizations'],
                    ['inventory', '4. Inventory'],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`mm-mob-step-pill ${modalStep === key ? 'active' : ''}`}
                      onClick={() => jumpToModalSection(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="mm-modal-body">
                {error && <div className="mm-alert" style={{ marginBottom: 14 }}><span>{error}</span></div>}

                <div className="mm-modal-grid">
                  {/* Column 1: Basic Details */}
                  <div className="mm-col" ref={secDetailsRef}>
                    <h3 className="mm-sec-title">1. Basic Details</h3>

                    <label className="mm-field">
                      <span>Dish Name</span>
                      <input required placeholder="e.g., Chicken Karahi" value={form.name} onChange={setF('name')} />
                    </label>

                    <label className="mm-field">
                      <span>Category</span>
                      <select required value={form.category} onChange={setF('category')}>
                        <option value="">Select category...</option>
                        {cats.map((c) => (
                          <option key={c._id} value={c._id}>{c.name}</option>
                        ))}
                      </select>
                    </label>

                    <div className="mm-field-row">
                      <label className="mm-field">
                        <span>Base Price (Rs.)</span>
                        <input
                          type="number"
                          min="0"
                          required={form.portions.length === 0}
                          placeholder="e.g., 1,250"
                          value={form.price}
                          onChange={setF('price')}
                        />
                      </label>
                      <label className="mm-field">
                        <span>Calories (kcal, optional)</span>
                        <input
                          type="number"
                          min="0"
                          max="20000"
                          placeholder="e.g., 650"
                          value={form.calories}
                          onChange={setF('calories')}
                        />
                      </label>
                    </div>

                    <label className="mm-field">
                      <span>Description</span>
                      <textarea
                        rows={4}
                        placeholder="Describe the dish, preparation style, and key flavors..."
                        value={form.description}
                        onChange={setF('description')}
                      />
                    </label>
                  </div>

                  {/* Column 2: Media & Portions */}
                  <div className="mm-col" ref={secPortionsRef}>
                    <h3 className="mm-sec-title">2. Media &amp; Portions</h3>

                    <div className="mm-field">
                      <div className="mm-field-head">
                        <span>Dish Photo</span>
                        <button type="button" className="mm-link-btn" onClick={() => setShowUrlInput((v) => !v)}>
                          {showUrlInput ? 'Hide URL' : 'Use image URL'}
                        </button>
                      </div>

                      <input
                        ref={dishFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        style={{ display: 'none' }}
                        onChange={(e) => uploadDishFile(e.target.files?.[0])}
                      />

                      {form.image ? (
                        <div className="mm-photo-preview">
                          <img src={assetUrl(form.image)} alt="Dish preview" />
                          <div className="mm-photo-actions">
                            <button type="button" className="mm-btn mm-btn-outline mm-btn-sm" onClick={() => dishFileRef.current?.click()} disabled={uploadingDish}>
                              {uploadingDish ? 'Uploading...' : 'Change Photo'}
                            </button>
                            <button type="button" className="mm-btn mm-btn-danger-outline mm-btn-sm" onClick={() => setForm((f) => ({ ...f, image: '' }))}>
                              Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`mm-dropzone ${dragOverDish ? 'dragover' : ''}`}
                          onClick={() => !uploadingDish && dishFileRef.current?.click()}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragOverDish(true);
                          }}
                          onDragLeave={() => setDragOverDish(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverDish(false);
                            uploadDishFile(e.dataTransfer.files?.[0]);
                          }}
                        >
                          <CameraIco />
                          <strong>{uploadingDish ? 'Uploading photo...' : 'Drag & drop dish photo or click to browse'}</strong>
                          <span>PNG, JPG up to 5MB</span>
                        </div>
                      )}

                      {showUrlInput && (
                        <input
                          style={{ marginTop: 8 }}
                          placeholder="https://... or /uploads/..."
                          value={form.image}
                          onChange={setF('image')}
                        />
                      )}
                    </div>

                    <div className="mm-field" style={{ marginTop: 14 }}>
                      <span>Portion Sizes &amp; Variations</span>
                      <div className="mm-preset-row">
                        <button type="button" className="mm-preset-btn" onClick={() => applyPreset('desi')}>
                          Preset: Desi (kg)
                        </button>
                        <button type="button" className="mm-preset-btn" onClick={() => applyPreset('pizza')}>
                          Preset: Pizza
                        </button>
                      </div>

                      <div className="mm-mini-list">
                        {form.portions.map((row, idx) => (
                          <div className="mm-portion-row" key={idx}>
                            <input
                              required
                              placeholder="Half (0.5kg)"
                              value={row.label}
                              onChange={(e) => updatePortionRow(idx, 'label', e.target.value)}
                            />
                            <input
                              type="number"
                              min="0"
                              required
                              placeholder="Rs."
                              value={row.price}
                              onChange={(e) => updatePortionRow(idx, 'price', e.target.value)}
                              className="mm-num-sm"
                            />
                            <input
                              type="number"
                              min="0"
                              max="20000"
                              placeholder="kcal"
                              title="Optional calories (kcal)"
                              value={row.calories ?? ''}
                              onChange={(e) => updatePortionRow(idx, 'calories', e.target.value)}
                              className="mm-num-xs"
                            />
                            <button type="button" className="mm-icon-btn danger" onClick={() => removePortionRow(idx)} title="Remove portion">
                              <TrashIco />
                            </button>
                          </div>
                        ))}
                      </div>

                      <button type="button" className="mm-add-inline" onClick={addPortionRow}>
                        + Add Portion
                      </button>
                    </div>
                  </div>

                  {/* Column 3: Customizations & Ingredients */}
                  <div className="mm-col" ref={secCustomRef}>
                    <h3 className="mm-sec-title">3. Customizations &amp; Extras</h3>
                    <div className="mm-field">
                      <span>Customizations &amp; Add-ons</span>
                      <p className="mm-hint">Toppings, stuffing, extra spice levels, or extras</p>

                      {addonGroupSummary.length > 0 && (
                        <div className="mm-chip-row">
                          {addonGroupSummary.map(([grp, count]) => (
                            <span className="mm-group-chip" key={grp}>
                              {grp} ({count})
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mm-mini-list">
                        {form.addons.map((row, idx) => (
                          <div className="mm-addon-row" key={idx}>
                            <input
                              placeholder="Group"
                              value={row.group}
                              onChange={(e) => updateAddonRow(idx, 'group', e.target.value)}
                              className="mm-addon-grp"
                            />
                            <input
                              required
                              placeholder="Option name"
                              value={row.name}
                              onChange={(e) => updateAddonRow(idx, 'name', e.target.value)}
                            />
                            <input
                              type="number"
                              min="0"
                              placeholder="+Rs"
                              value={row.price}
                              onChange={(e) => updateAddonRow(idx, 'price', e.target.value)}
                              className="mm-num-xs"
                            />
                            <button type="button" className="mm-icon-btn danger" onClick={() => removeAddonRow(idx)} title="Remove option">
                              <TrashIco />
                            </button>
                          </div>
                        ))}
                      </div>

                      <button type="button" className="mm-add-inline" onClick={() => addAddonRow()}>
                        + Add Customization Group
                      </button>
                    </div>

                    <h3 className="mm-sec-title" ref={secInvRef} style={{ marginTop: 18 }}>4. Ingredients &amp; Inventory</h3>
                    <div className="mm-field">
                      <span>Ingredients per Serving</span>
                      <div className="mm-auto-pill">Auto-deducted from inventory</div>

                      {form.portions.length > 0 && (
                        <div className="mm-chip-row" style={{ marginBottom: 8 }}>
                          {form.portions.map((p, idx) => (
                            <button
                              type="button"
                              key={idx}
                              className={`mm-preset-btn ${activeIngTarget === idx ? 'active' : ''}`}
                              style={activeIngTarget === idx ? { background: '#14532d', color: '#fff', borderColor: '#14532d' } : undefined}
                              onClick={() => setIngTarget(idx)}
                            >
                              {p.label.trim() || `Portion ${idx + 1}`} ({(p.ingredients || []).length})
                            </button>
                          ))}
                          <button
                            type="button"
                            className={`mm-preset-btn ${activeIngTarget === 'default' ? 'active' : ''}`}
                            style={activeIngTarget === 'default' ? { background: '#14532d', color: '#fff', borderColor: '#14532d' } : undefined}
                            onClick={() => setIngTarget('default')}
                          >
                            Default ({form.ingredients.length})
                          </button>
                        </div>
                      )}

                      {inventory.length === 0 ? (
                        <p className="mm-hint">No ingredients in Inventory yet. Add them in the Inventory tab first.</p>
                      ) : (
                        <>
                          <div className="mm-ing-picker">
                            <input
                              placeholder={
                                activeIngTarget === 'default'
                                  ? 'Search & link default ingredients...'
                                  : `Search & link for ${form.portions[activeIngTarget]?.label || `Portion ${activeIngTarget + 1}`}...`
                              }
                              value={ingSearch}
                              onChange={(e) => setIngSearch(e.target.value)}
                            />
                            {(ingSearch.trim() || matchingInventory.length > 0) && ingSearch.trim() !== '' && (
                              <div className="mm-ing-suggestions">
                                {matchingInventory.length === 0 ? (
                                  <div className="mm-ing-empty">No matching unlinked ingredients</div>
                                ) : (
                                  matchingInventory.map((inv) => (
                                    <button
                                      type="button"
                                      key={inv._id}
                                      onClick={() => linkIngredientById(inv._id)}
                                    >
                                      <span>{inv.name}</span>
                                      <small>{inv.quantity} {inv.unit} in stock</small>
                                    </button>
                                  ))
                                )}
                              </div>
                            )}
                          </div>

                          <div className="mm-ing-quick-row">
                            <select
                              className="mm-select mm-select-sm"
                              value=""
                              onChange={(e) => linkIngredientById(e.target.value)}
                              aria-label="Quick link ingredient"
                            >
                              <option value="">+ Link Ingredient...</option>
                              {inventory
                                .filter((inv) => !activeIngredients.some((r) => r.ingredient === inv._id))
                                .map((inv) => (
                                  <option key={inv._id} value={inv._id}>
                                    {inv.name} ({inv.quantity} {inv.unit})
                                  </option>
                                ))}
                            </select>
                          </div>

                          {activeIngredients.length > 0 && (
                            <div className="mm-mini-list" style={{ marginTop: 8 }}>
                              {activeIngredients.map((row, idx) => {
                                const inv = invById(row.ingredient);
                                return (
                                  <div className="mm-ing-linked-row" key={row.ingredient || idx}>
                                    <span className="mm-ing-linked-name" title={inv?.name}>
                                      {inv?.name || 'Ingredient'}
                                    </span>
                                    <input
                                      type="number"
                                      min="0.01"
                                      step="any"
                                      required
                                      value={row.quantity}
                                      onChange={(e) => updateIngredientRow(idx, 'quantity', e.target.value)}
                                      className="mm-num-xs"
                                    />
                                    <span className="mm-unit-chip">{inv?.unit || 'unit'}</span>
                                    <button type="button" className="mm-icon-btn danger" onClick={() => removeIngredientRow(idx)} title="Unlink ingredient">
                                      <TrashIco />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mm-modal-foot">
                <span className="mm-draft-note">
                  {editing ? 'Changes apply immediately to live menu & POS' : draftSavedAt || 'Fill details to create a new dish'}
                </span>
                <div className="mm-modal-foot-btns">
                  <button type="button" className="mm-btn mm-btn-outline" onClick={() => setItemModalOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="mm-btn mm-btn-primary" disabled={saving || uploadingDish}>
                    {saving ? 'Saving...' : editing ? 'Save Changes' : '+ Create Menu Item'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Category Modal */}
      {catModalOpen && (
        <div className="mm-backdrop" onClick={() => setCatModalOpen(false)}>
          <div className="mm-modal mm-modal-sm" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="mm-modal-head">
              <div>
                <h2 className="mm-modal-title">{editingCat ? 'Edit Category' : 'Add New Category'}</h2>
                <p className="mm-modal-sub">Organize dishes into clear sections on your menu</p>
              </div>
              <button type="button" className="mm-icon-btn" onClick={() => setCatModalOpen(false)} aria-label="Close modal">
                <CloseIco />
              </button>
            </div>
            <form onSubmit={saveCat}>
              <div className="mm-modal-body">
                <label className="mm-field">
                  <span>Category Name</span>
                  <input required placeholder="e.g., Desi Specialties" value={catForm.name} onChange={setC('name')} />
                </label>
                <label className="mm-field">
                  <span>Description (optional)</span>
                  <input placeholder="Short subtitle for storefront" value={catForm.description} onChange={setC('description')} />
                </label>
                <label className="mm-field">
                  <span>Sort Order</span>
                  <input type="number" value={catForm.sortOrder} onChange={setC('sortOrder')} />
                </label>
                <label className="mm-field">
                  <span>Category Banner Image {uploadingCat && <small>(uploading...)</small>}</span>
                  <input type="file" accept="image/*" onChange={handleCatFile} disabled={uploadingCat} />
                </label>
                {catForm.image && (
                  <div className="mm-photo-preview" style={{ marginTop: 8 }}>
                    <img src={assetUrl(catForm.image)} alt="Category banner" />
                    <button type="button" className="mm-btn mm-btn-danger-outline mm-btn-sm" onClick={() => setCatForm((f) => ({ ...f, image: '' }))}>
                      Remove Banner
                    </button>
                  </div>
                )}
              </div>
              <div className="mm-modal-foot">
                <span />
                <div className="mm-modal-foot-btns">
                  <button type="button" className="mm-btn mm-btn-outline" onClick={() => setCatModalOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="mm-btn mm-btn-primary" disabled={saving || uploadingCat}>
                    {saving ? 'Saving...' : editingCat ? 'Save Category' : '+ Create Category'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
