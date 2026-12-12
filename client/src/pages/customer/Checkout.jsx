import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export default function Checkout() {
  const { items, setQty, remove, clear, subtotal } = useCart();
  const { token, user } = useAuth();
  const [settings, setSettings] = useState(null);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [form, setForm] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    orderType: 'pickup',
    paymentMethod: 'cash',
    address: '',
    notes: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const nav = useNavigate();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    api('/settings').then(setSettings).catch(() => {});
    api('/profile')
      .then((p) => {
        const list = p?.savedAddresses || [];
        setSavedAddresses(list);
        const def = list.find((a) => a.isDefault) || list[0];
        if (def) {
          setForm((prev) => ({
            ...prev,
            address: prev.address || def.address,
            phone: prev.phone || def.phone || p.phone || '',
          }));
        }
      })
      .catch(() => {});
  }, []);

  const fee = form.orderType === 'delivery' && settings ? settings.deliveryFee || 0 : 0;
  const cashTax = settings?.tax?.cash || 0;
  const cardTax = settings?.tax?.card || 0;
  const taxRate = form.paymentMethod === 'card' ? cardTax : cashTax;
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const grandTotal = subtotal + fee + taxAmount;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api('/orders', {
        method: 'POST',
        token,
        body: {
          customer: { name: form.name, phone: form.phone, address: form.address },
          orderType: form.orderType,
          paymentMethod: form.paymentMethod,
          notes: form.notes,
          items: items.map((i) => ({
            menuItem: i._id,
            quantity: i.quantity,
            ...(i.portion && { portion: i.portion }),
            ...(i.addons?.length > 0 && { addons: i.addons }),
          })),
        },
      });
      clear();
      setDone(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="panel">
        <h2>Order placed</h2>
        <p>Your order reference: <strong>{done.reference}</strong></p>
        <p>Payment method: <strong style={{ textTransform: 'capitalize' }}>{done.paymentMethod}</strong></p>
        <p>Subtotal: Rs. {done.subtotal}</p>
        {done.deliveryFee > 0 && <p>Delivery fee: Rs. {done.deliveryFee}</p>}
        {done.taxAmount > 0 && <p>Tax ({done.taxRate}%): Rs. {done.taxAmount}</p>}
        <h3>Total: Rs. {done.total}</h3>
        <button onClick={() => nav(`/track/${done.reference}`)}>Track order</button>
      </div>
    );

  if (items.length === 0) {
    return (
      <div>
        <button type="button" className="btn-outline" style={{ marginBottom: 14 }} onClick={() => nav('/')}>
          &larr; Back to Menu
        </button>
        <p className="muted">Your cart is empty.</p>
      </div>
    );
  }

  return (
    <div>
      <button type="button" className="btn-outline" style={{ marginBottom: 14 }} onClick={() => nav('/')}>
        &larr; Back to Menu
      </button>
      <div className="two">
      <div className="panel">
        <h2>Your cart</h2>
        <div className="checkout-cart-list">
          {items.map((i) => {
            const k = i.key || i._id;
            return (
              <div className="checkout-cart-item" key={k}>
                <div className="checkout-item-info">
                  <div className="checkout-item-title">
                    <strong>{i.name}</strong>
                    {i.portion && <span className="badge">{i.portion}</span>}
                  </div>
                  {i.addons?.length > 0 && (
                    <div className="muted checkout-item-addons">+ {i.addons.join(', ')}</div>
                  )}
                </div>
                <div className="checkout-item-qty">
                  <button type="button" className="sm" aria-label={`Decrease ${i.name}`} onClick={() => setQty(k, i.quantity - 1)}>-</button>
                  <span className="checkout-qty-val">{i.quantity}</span>
                  <button type="button" className="sm" aria-label={`Increase ${i.name}`} onClick={() => setQty(k, i.quantity + 1)}>+</button>
                </div>
                <div className="checkout-item-price">Rs. {i.price * i.quantity}</div>
                <button type="button" className="sm danger checkout-item-remove" aria-label={`Remove ${i.name}`} onClick={() => remove(k)}>&times;</button>
              </div>
            );
          })}
        </div>
        <div className="checkout-totals">
          <div className="row"><span>Subtotal</span><span>Rs. {subtotal}</span></div>
          {fee > 0 && <div className="row"><span>Delivery fee</span><span>Rs. {fee}</span></div>}
          <div className="row">
            <span>Tax ({form.paymentMethod.toUpperCase()} — {taxRate}%)</span>
            <span>Rs. {taxAmount}</span>
          </div>
          <div className="row checkout-grand-total">
            <h3 style={{ margin: 0 }}>Total</h3>
            <h3 style={{ margin: 0, color: 'var(--terracotta)' }}>Rs. {grandTotal}</h3>
          </div>
        </div>
      </div>

      <form className="panel" onSubmit={submit}>
        <h2>Checkout</h2>
        <label>Name<input required value={form.name} onChange={set('name')} /></label>
        <label>Phone<input required value={form.phone} onChange={set('phone')} /></label>
        <label>Order type
          <select value={form.orderType} onChange={set('orderType')}>
            {(!settings || settings.services.pickup) && <option value="pickup">Pickup</option>}
            {(!settings || settings.services.delivery) && <option value="delivery">Delivery</option>}
          </select>
        </label>
        {form.orderType === 'delivery' && (
          <div>
            {savedAddresses.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <span className="muted" style={{ fontSize: '0.8rem', display: 'block', marginBottom: 4 }}>Saved addresses:</span>
                <div className="chips" style={{ marginTop: 0 }}>
                  {savedAddresses.map((a) => (
                    <button
                      type="button"
                      key={a._id}
                      className={form.address === a.address ? 'chip on' : 'chip'}
                      onClick={() => setForm((f) => ({ ...f, address: a.address, ...(a.phone && !f.phone ? { phone: a.phone } : {}) }))}
                    >
                      {a.label}{a.isDefault ? ' ★' : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label>Address<input required value={form.address} onChange={set('address')} /></label>
          </div>
        )}

        <div style={{ marginBottom: 14 }}>
          <label style={{ marginBottom: 6 }}>Payment Method</label>
          <div className="option-grid">
            <button
              type="button"
              className={form.paymentMethod === 'cash' ? 'option-pill on' : 'option-pill'}
              onClick={() => setForm({ ...form, paymentMethod: 'cash' })}
            >
              <span>Pay by Cash</span>
              <strong>{cashTax > 0 ? `${cashTax}% tax` : 'No tax'}</strong>
            </button>
            <button
              type="button"
              className={form.paymentMethod === 'card' ? 'option-pill on' : 'option-pill'}
              onClick={() => setForm({ ...form, paymentMethod: 'card' })}
            >
              <span>Pay by Card</span>
              <strong>{cardTax > 0 ? `${cardTax}% tax` : 'No tax'}</strong>
            </button>
          </div>
        </div>

        <label>Notes<textarea value={form.notes} onChange={set('notes')} /></label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy} style={{ width: '100%' }}>
          {busy ? 'Placing...' : `Place order — Rs. ${grandTotal}`}
        </button>
      </form>
      </div>
    </div>
  );
}
