import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

export default function SettingsPanel() {
  const { token } = useAuth();
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api('/settings')
      .then((s) =>
        setForm({
          name: s.name || '',
          tagline: s.tagline || '',
          phone: s.phone || '',
          email: s.email || '',
          address: s.address || '',
          openingHours: s.openingHours || '',
          deliveryFee: s.deliveryFee ?? 0,
          deliveryAreas: s.deliveryAreas || '',
          services: { pickup: s.services?.pickup !== false, delivery: s.services?.delivery !== false },
          tax: { cash: s.tax?.cash ?? 0, card: s.tax?.card ?? 0 },
        })
      )
      .catch((e) => setError(e.message));
  }, []);

  if (!form) return error ? <p className="error">{error}</p> : <p className="muted">Loading settings...</p>;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api('/settings', {
        method: 'PUT',
        token,
        body: {
          ...form,
          deliveryFee: Number(form.deliveryFee) || 0,
          tax: { cash: Number(form.tax.cash) || 0, card: Number(form.tax.card) || 0 },
        },
      });
      setMsg('Settings & tax rates saved.');
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form onSubmit={save}>
      {error && <p className="error">{error}</p>}
      {msg && <p>{msg}</p>}

      <div className="panel" style={{ borderLeft: '4px solid var(--gold)' }}>
        <h3>Tax Rates (Admin Controlled)</h3>
        <p className="muted">Set different tax percentages applied automatically when Cash or Card payment is selected.</p>
        <div className="two">
          <label>
            Cash Payment Tax (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={form.tax.cash}
              onChange={(e) => setForm({ ...form, tax: { ...form.tax, cash: e.target.value } })}
            />
          </label>
          <label>
            Card Payment Tax (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={form.tax.card}
              onChange={(e) => setForm({ ...form, tax: { ...form.tax, card: e.target.value } })}
            />
          </label>
        </div>
      </div>

      <div className="panel">
        <h3>Restaurant Profile &amp; Services</h3>
        <div className="two">
          <label>Restaurant Name<input required value={form.name} onChange={set('name')} /></label>
          <label>Tagline<input value={form.tagline} onChange={set('tagline')} /></label>
          <label>Phone<input value={form.phone} onChange={set('phone')} /></label>
          <label>Email<input type="email" value={form.email} onChange={set('email')} /></label>
          <label>Address<input value={form.address} onChange={set('address')} /></label>
          <label>Opening Hours<input value={form.openingHours} onChange={set('openingHours')} /></label>
          <label>Delivery Fee (Rs.)<input type="number" min="0" value={form.deliveryFee} onChange={set('deliveryFee')} /></label>
          <label>Delivery Areas <span className="muted">(comma separated — used by the customer chatbot)</span><input maxLength={1000} placeholder="e.g. DHA, Gulberg, Model Town" value={form.deliveryAreas} onChange={set('deliveryAreas')} /></label>
        </div>
        <div className="row" style={{ justifyContent: 'flex-start', gap: 24, marginTop: 8 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0 }}>
            <input
              type="checkbox"
              style={{ width: 'auto', margin: 0 }}
              checked={form.services.pickup}
              onChange={(e) => setForm({ ...form, services: { ...form.services, pickup: e.target.checked } })}
            />
            Offer Pickup
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0 }}>
            <input
              type="checkbox"
              style={{ width: 'auto', margin: 0 }}
              checked={form.services.delivery}
              onChange={(e) => setForm({ ...form, services: { ...form.services, delivery: e.target.checked } })}
            />
            Offer Delivery
          </label>
        </div>
      </div>

      <button>Save Settings</button>
    </form>
  );
}
