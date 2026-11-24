import { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);

const keyFor = (uid) => (uid ? `cart_${uid}` : null);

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

  const add = (item) =>
    update((cur) => {
      const found = cur.find((i) => i._id === item._id);
      if (found) return cur.map((i) => (i._id === item._id ? { ...i, quantity: i.quantity + 1 } : i));
      return [...cur, { _id: item._id, name: item.name, price: item.price, quantity: 1 }];
    });
  const setQty = (id, q) =>
    update((cur) => (q < 1 ? cur.filter((i) => i._id !== id) : cur.map((i) => (i._id === id ? { ...i, quantity: q } : i))));
  const remove = (id) => update((cur) => cur.filter((i) => i._id !== id));
  const clear = () => update(() => []);
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const count = items.reduce((s, i) => s + i.quantity, 0);

  return <CartContext.Provider value={{ items, add, setQty, remove, clear, subtotal, count }}>{children}</CartContext.Provider>;
}
