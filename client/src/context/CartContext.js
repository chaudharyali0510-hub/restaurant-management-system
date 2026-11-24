import { createContext, useContext, useState, useEffect } from 'react';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => JSON.parse(localStorage.getItem('cart') || '[]'));
  useEffect(() => localStorage.setItem('cart', JSON.stringify(items)), [items]);

  const add = (item) =>
    setItems((cur) => {
      const found = cur.find((i) => i._id === item._id);
      if (found) return cur.map((i) => (i._id === item._id ? { ...i, quantity: i.quantity + 1 } : i));
      return [...cur, { _id: item._id, name: item.name, price: item.price, quantity: 1 }];
    });
  const setQty = (id, q) =>
    setItems((cur) => (q < 1 ? cur.filter((i) => i._id !== id) : cur.map((i) => (i._id === id ? { ...i, quantity: q } : i))));
  const remove = (id) => setItems((cur) => cur.filter((i) => i._id !== id));
  const clear = () => setItems([]);
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const count = items.reduce((s, i) => s + i.quantity, 0);

  return <CartContext.Provider value={{ items, add, setQty, remove, clear, subtotal, count }}>{children}</CartContext.Provider>;
}
