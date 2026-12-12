import { useEffect, useState, useMemo } from 'react';
import { assetUrl } from '../services/api';

const fmtRs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;

export default function CustomizeModal({ item, onClose, onConfirm, actionLabel = 'Add to bag', disabled = false, disabledLabel = 'Out of Stock' }) {
  const portions = useMemo(() => item.portions || [], [item.portions]);
  const addons = useMemo(() => item.addons || [], [item.addons]);

  const [selectedPortion, setSelectedPortion] = useState(portions[0]?.label || '');
  const [selectedAddons, setSelectedAddons] = useState([]);
  const [qty, setQty] = useState(1);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const groupedAddons = useMemo(() => {
    const map = {};
    for (const a of addons) {
      const g = a.group || 'Add-ons';
      if (!map[g]) map[g] = [];
      map[g].push(a);
    }
    return Object.entries(map);
  }, [addons]);

  const toggleAddon = (name) => {
    setSelectedAddons((cur) => (cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]));
  };

  const activePortionObj = portions.find((p) => p.label === selectedPortion);
  const basePrice = portions.length > 0 ? (activePortionObj?.price ?? item.price) : item.price;
  const activeCalories = portions.length > 0 ? (activePortionObj?.calories ?? item.calories) : item.calories;

  const addonsTotal = selectedAddons.reduce(
    (sum, name) => sum + (addons.find((a) => a.name === name)?.price || 0),
    0
  );
  const unitPrice = (Number(basePrice) || 0) + addonsTotal;
  const lineTotal = unitPrice * qty;

  const confirm = () => {
    if (disabled) return;
    if (portions.length > 0 && !selectedPortion) return;
    onConfirm({
      portion: portions.length > 0 ? selectedPortion : undefined,
      addons: selectedAddons,
      unitPrice,
      quantity: qty,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="dish-modal" role="dialog" aria-modal="true" aria-labelledby="dish-modal-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="dish-modal-close" onClick={onClose} aria-label="Close">
          &times;
        </button>

        {/* Left: Dish Image */}
        <div className="dish-modal-media">
          {item.image ? (
            <img src={assetUrl(item.image)} alt={item.name} />
          ) : (
            <div className="dish-modal-placeholder">
              <span>بزم</span>
              <small>Freshly prepared</small>
            </div>
          )}
          {item.category?.name && <span className="dish-modal-cat">{item.category.name}</span>}
        </div>

        {/* Right: Details, Options & Add to Bag */}
        <div className="dish-modal-body">
          <div className="dish-modal-scroll">
            <h2 id="dish-modal-title" className="dish-modal-title">{item.name}</h2>

            <div className="dish-modal-price-row">
              <strong className="dish-modal-price">{fmtRs(unitPrice)}</strong>
              {activeCalories != null && <span className="dish-modal-kcal">🔥 {activeCalories} kcal</span>}
              {disabled && <span className="inv-pill inv-out">{disabledLabel}</span>}
            </div>

            <p className="dish-modal-desc">
              {item.description || 'Freshly prepared to order with heritage spices at Bazm.'}
            </p>

            {portions.length > 0 && (
              <div className="modal-section">
                <div className="row" style={{ marginBottom: 8 }}>
                  <strong>Select Portion / Size</strong>
                  <span className="badge">Required</span>
                </div>
                <div className="option-grid">
                  {portions.map((p) => (
                    <button
                      type="button"
                      key={p.label}
                      className={selectedPortion === p.label ? 'option-pill on' : 'option-pill'}
                      onClick={() => setSelectedPortion(p.label)}
                    >
                      <span>{p.label}</span>
                      <strong>{fmtRs(p.price)}</strong>
                      {p.calories != null && <small style={{ opacity: 0.75 }}>{p.calories} kcal</small>}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {groupedAddons.map(([group, opts]) => (
              <div className="modal-section" key={group}>
                <div className="row" style={{ marginBottom: 8 }}>
                  <strong>{group}</strong>
                  <span className="muted" style={{ fontSize: '0.82rem' }}>Optional</span>
                </div>
                <div className="option-grid">
                  {opts.map((a) => {
                    const on = selectedAddons.includes(a.name);
                    return (
                      <button
                        type="button"
                        key={`${group}-${a.name}`}
                        className={on ? 'option-pill on' : 'option-pill'}
                        onClick={() => toggleAddon(a.name)}
                      >
                        <span>{a.name}</span>
                        <strong>{a.price > 0 ? `+${fmtRs(a.price)}` : 'Free'}</strong>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="dish-modal-foot">
            <div className="dish-modal-qty" aria-label="Quantity">
              <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={disabled || qty <= 1} aria-label="Decrease quantity">−</button>
              <span>{qty}</span>
              <button type="button" onClick={() => setQty((q) => Math.min(20, q + 1))} disabled={disabled} aria-label="Increase quantity">+</button>
            </div>
            <button type="button" className="dish-modal-cta" onClick={confirm} disabled={disabled}>
              {disabled ? disabledLabel : `${actionLabel} — ${fmtRs(lineTotal)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
