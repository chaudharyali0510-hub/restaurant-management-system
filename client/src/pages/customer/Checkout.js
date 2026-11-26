import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export default function Checkout() {
  const { items, setQty, remove, clear, subtotal } = useCart();
  const { token, user } = useAuth();
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    orderType: 'pickup',
    address: '',
    notes: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const nav = useNavigate();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => { api('/settings').then(setSettings).catch(() => {}); }, []);
  const fee = form.orderType === 'delivery' && settings ? settings.deliveryFee : 0;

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
        <p>Total: Rs. {done.total}</p>
        <button onClick={() => nav(`/track/${done.reference}`)}>Track order</button>
      </div>
    );

  if (items.length === 0) return <p className="muted">Your cart is empty.</p>;

  return (
    <div className="two">
      <div className="panel">
        <h2>Your cart</h2>
        {items.map((i) => {
          const k = i.key || i._id;
          return (
            <div className="row line" key={k}>
              <span>
                <strong>{i.name}</strong>
                {i.portion && <span className="badge" style={{ marginLeft: 6 }}>{i.portion}</span>}
                {i.addons?.length > 0 && (
                  <div className="muted" style={{ fontSize: '0.82rem' }}>+ {i.addons.join(', ')}</div>
                )}
              </span>
              <span>
                <button className="sm" onClick={() => setQty(k, i.quantity - 1)}>-</button>
                {' '}{i.quantity}{' '}
                <button className="sm" onClick={() => setQty(k, i.quantity + 1)}>+</button>
              </span>
              <span>Rs. {i.price * i.quantity}</span>
              <button className="sm danger" onClick={() => remove(k)}>x</button>
            </div>
          );
        })}
        <p>Subtotal: Rs. {subtotal}</p>
        {fee > 0 && <p>Delivery fee: Rs. {fee}</p>}
        <h3>Total: Rs. {subtotal + fee}</h3>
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
        {form.orderType === 'delivery' && <label>Address<input required value={form.address} onChange={set('address')} /></label>}
        <label>Notes<textarea value={form.notes} onChange={set('notes')} /></label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Placing...' : 'Place order'}</button>
      </form>
    </div>
  );
}
