import { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);

const keyFor = (uid) => (uid ? `cart_${uid}` : null);
const lineKey = (id, portion, addons) => `${id}|${portion || ''}|${[...(addons || [])].sort().join(',')}`;

export function CartProvider({ children }) {
  const { user } = useAuth();
  const uid = user?._id || null;
  const [items, setItems] = useState(() => {
    const k = keyFor(uid);
    return k ? JSON.parse(localStorage.getItem(k) || '[]') : [];
  });

  // Load this user's saved cart on login; keep it persisted in localStorage across logouts.
  useEffect(() => {
    const k = keyFor(uid);
    if (k) setItems(JSON.parse(localStorage.getItem(k) || '[]'));
    else setItems([]);
  }, [uid]);

  const persist = (next) => {
    const k = keyFor(uid);
    if (k) localStorage.setItem(k, JSON.stringify(next));
  };

  const update = (fn) =>
    setItems((cur) => {
      const next = fn(cur);
      persist(next);
      return next;
    });

  const add = (item, opts = {}) => {
    const portion = opts.portion || undefined;
    const addons = Array.isArray(opts.addons) ? opts.addons : [];
    const price = opts.unitPrice ?? item.price;
    const key = lineKey(item._id, portion, addons);
    update((cur) => {
      const found = cur.find((i) => (i.key || i._id) === key);
      if (found) return cur.map((i) => ((i.key || i._id) === key ? { ...i, quantity: i.quantity + 1 } : i));
      return [...cur, { key, _id: item._id, name: item.name, portion, addons, price, quantity: 1 }];
    });
  };

  const setQty = (key, q) =>
    update((cur) =>
      q < 1
        ? cur.filter((i) => (i.key || i._id) !== key)
        : cur.map((i) => ((i.key || i._id) === key ? { ...i, quantity: q } : i))
    );
  const remove = (key) => update((cur) => cur.filter((i) => (i.key || i._id) !== key));
  const clear = () => update(() => []);
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const count = items.reduce((s, i) => s + i.quantity, 0);

  return <CartContext.Provider value={{ items, add, setQty, remove, clear, subtotal, count }}>{children}</CartContext.Provider>;
}
