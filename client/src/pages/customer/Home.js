import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useCart } from '../../context/CartContext';

export default function Home() {
  const [settings, setSettings] = useState(null);
  const [categories, setCategories] = useState([]);
  const [menu, setMenu] = useState([]);
  const [active, setActive] = useState('all');
  const [error, setError] = useState('');
  const { add } = useCart();

  useEffect(() => {
    Promise.all([api('/settings'), api('/categories'), api('/menu')])
      .then(([s, c, m]) => { setSettings(s); setCategories(c); setMenu(m); })
      .catch((e) => setError(e.message));
  }, []);

  const shown = active === 'all' ? menu : menu.filter((i) => i.category?._id === active);

  return (
    <>
      {settings && (
        <header className="hero">
          <h1>{settings.name}</h1>
          {settings.tagline && <p>{settings.tagline}</p>}
          <p className="muted">
            {[settings.address, settings.phone, settings.openingHours].filter(Boolean).join(' · ')}
          </p>
        </header>
      )}
      {error && <p className="error">{error}</p>}
      <div className="chips">
        <button className={active === 'all' ? 'chip on' : 'chip'} onClick={() => setActive('all')}>All</button>
        {categories.map((c) => (
          <button key={c._id} className={active === c._id ? 'chip on' : 'chip'} onClick={() => setActive(c._id)}>{c.name}</button>
        ))}
      </div>
      <div className="grid">
        {shown.map((i) => (
          <div className="card" key={i._id}>
            {i.image && <img src={i.image} alt={i.name} />}
            <h3>{i.name}</h3>
            <p className="muted">{i.description}</p>
            <div className="row">
              <strong>Rs. {i.price}</strong>
              <button onClick={() => add(i)}>Add to cart</button>
            </div>
          </div>
        ))}
        {!error && shown.length === 0 && <p className="muted">No items available.</p>}
      </div>
    </>
  );
}
