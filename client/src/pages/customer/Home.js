import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export default function Home() {
  const [settings, setSettings] = useState(null);
  const [categories, setCategories] = useState([]);
  const [menu, setMenu] = useState([]);
  const [active, setActive] = useState('all');
  const [error, setError] = useState('');
  const { add } = useCart();
  const { token, user } = useAuth();
  const nav = useNavigate();
  const isStaff = Boolean(user && user.role !== 'customer');

  useEffect(() => {
    Promise.all([api('/settings'), api('/categories'), api('/menu')])
      .then(([s, c, m]) => { setSettings(s); setCategories(c); setMenu(m); })
      .catch((e) => setError(e.message));
  }, []);

  const shown = active === 'all' ? menu : menu.filter((i) => i.category?._id === active);

  const handleAdd = (item) => {
    if (!token) {
      nav('/login', { state: { from: '/', message: 'Please log in or create an account before adding items to your cart.' } });
      return;
    }
    add(item);
  };

  const title = settings?.name || 'Bazm بزم';
  const hasUrdu = title.includes('بزم');

  return (
    <>
      <header className="hero">
        <h1>
          {hasUrdu ? (
            <>
              {title.replace('بزم', '').trim()}
              <span className="urdu-hero">بزم</span>
            </>
          ) : (
            title
          )}
        </h1>
        <div className="hero-divider" />
        <p>{settings?.tagline || 'A gathering of heritage flavors & warm hospitality'}</p>
        {settings && (
          <p className="hero-meta">
            {[settings.address, settings.phone, settings.openingHours].filter(Boolean).join(' · ')}
          </p>
        )}
      </header>
      {!token && (
        <div className="panel notice-banner row">
          <span>Please log in to add items to your cart and place an order.</span>
          <Link to="/login"><button className="sm gold">Login / Sign up</button></Link>
        </div>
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
              <strong className="price">Rs. {i.price}</strong>
              {!isStaff && (
                <button onClick={() => handleAdd(i)}>{token ? 'Add to cart' : 'Log in to order'}</button>
              )}
            </div>
          </div>
        ))}
        {!error && shown.length === 0 && <p className="muted">No items available.</p>}
      </div>
    </>
  );
}
