import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);

export function CartProvider({ children }) {
  const { user } = useAuth();
  const [items, setItems] = useState(() => (user ? JSON.parse(localStorage.getItem('cart') || '[]') : []));
  const prevUserId = useRef(user?._id || null);

  // Clear cart automatically whenever a customer logs out or switches accounts.
  useEffect(() => {
    const uid = user?._id || null;
    if (!uid || (prevUserId.current && prevUserId.current !== uid)) {
      setItems([]);
      localStorage.removeItem('cart');
    }
    prevUserId.current = uid;
  }, [user]);

  useEffect(() => {
    if (user) localStorage.setItem('cart', JSON.stringify(items));
    else localStorage.removeItem('cart');
  }, [items, user]);

  const add = (item) =>
    setItems((cur) => {
      const found = cur.find((i) => i._id === item._id);
      if (found) return cur.map((i) => (i._id === item._id ? { ...i, quantity: i.quantity + 1 } : i));
      return [...cur, { _id: item._id, name: item.name, price: item.price, quantity: 1 }];
    });
  const setQty = (id, q) =>
    setItems((cur) => (q < 1 ? cur.filter((i) => i._id !== id) : cur.map((i) => (i._id === id ? { ...i, quantity: q } : i))));
  const remove = (id) => setItems((cur) => cur.filter((i) => i._id !== id));
  const clear = () => { setItems([]); localStorage.removeItem('cart'); };
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const count = items.reduce((s, i) => s + i.quantity, 0);

  return <CartContext.Provider value={{ items, add, setQty, remove, clear, subtotal, count }}>{children}</CartContext.Provider>;
}
