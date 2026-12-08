import { useState, useMemo } from 'react';

export default function CustomizeModal({ item, onClose, onConfirm, actionLabel = 'Add to bag' }) {
  const portions = useMemo(() => item.portions || [], [item.portions]);
  const addons = useMemo(() => item.addons || [], [item.addons]);

  const [selectedPortion, setSelectedPortion] = useState(portions[0]?.label || '');
  const [selectedAddons, setSelectedAddons] = useState([]);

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

  const basePrice = portions.length > 0
    ? (portions.find((p) => p.label === selectedPortion)?.price ?? item.price)
    : item.price;

  const addonsTotal = selectedAddons.reduce(
    (sum, name) => sum + (addons.find((a) => a.name === name)?.price || 0),
    0
  );
  const unitPrice = basePrice + addonsTotal;

  const confirm = () => {
    if (portions.length > 0 && !selectedPortion) return;
    onConfirm({
      portion: portions.length > 0 ? selectedPortion : undefined,
      addons: selectedAddons,
      unitPrice,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>{item.name}</h3>
          <button type="button" className="sm danger" onClick={onClose}>&times;</button>
        </div>
        {item.description && <p className="muted" style={{ marginTop: 0 }}>{item.description}</p>}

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
                  <strong>Rs. {p.price}</strong>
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
                    <strong>{a.price > 0 ? `+Rs. ${a.price}` : 'Free'}</strong>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        <div className="row" style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <strong className="price">Rs. {unitPrice}</strong>
          <button type="button" onClick={confirm}>
            {actionLabel} &mdash; Rs. {unitPrice}
          </button>
        </div>
      </div>
    </div>
  );
}
