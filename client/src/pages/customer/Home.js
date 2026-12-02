import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { SearchIcon } from '../../components/Icons';
import CustomizeModal from '../../components/CustomizeModal';

const HERO_SLIDES = [
  'Gemini_Generated_Image_olzgwholzgwholzg.png',
  'Gemini_Generated_Image_olzgwholzgwholzg (1).png',
  'Gemini_Generated_Image_olzgwholzgwholzg (2).png',
  'Gemini_Generated_Image_olzgwholzgwholzg (3).png',
  'Gemini_Generated_Image_olzgwholzgwholzg (4).png',
  'Gemini_Generated_Image_olzgwholzgwholzg (5).png',
].map((name) => `${process.env.PUBLIC_URL}/${encodeURIComponent(name)}`);

export default function Home() {
  const [settings, setSettings] = useState(null);
  const [categories, setCategories] = useState([]);
  const [menu, setMenu] = useState([]);
  const [active, setActive] = useState('all');
  const [query, setQuery] = useState('');
  const [customizing, setCustomizing] = useState(null);
  const [slide, setSlide] = useState(0);
  const [error, setError] = useState('');
  const { items: cartItems, add, count, subtotal } = useCart();
  const { token, user } = useAuth();
  const nav = useNavigate();
  const isStaff = Boolean(user && user.role !== 'customer');

  useEffect(() => {
    const t = setInterval(() => setSlide((s) => (s + 1) % HERO_SLIDES.length), 4500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    Promise.all([api('/settings'), api('/categories'), api('/menu')])
      .then(([s, c, m]) => { setSettings(s); setCategories(c); setMenu(m); })
      .catch((e) => setError(e.message));
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (item) =>
    !q ||
    item.name.toLowerCase().includes(q) ||
    (item.description || '').toLowerCase().includes(q);

  const filtered = menu.filter((i) => (active === 'all' || i.category?._id === active) && matches(i));

  const sections =
    active === 'all'
      ? categories
          .map((c) => ({ id: c._id, name: c.name, items: filtered.filter((i) => i.category?._id === c._id) }))
          .filter((s) => s.items.length > 0)
      : [{ id: active, name: categories.find((c) => c._id === active)?.name || 'Menu', items: filtered }];

  const qtyInCart = (id) => cartItems.filter((i) => i._id === id).reduce((s, i) => s + i.quantity, 0);
  const isCustomizable = (item) => (item.portions && item.portions.length > 0) || (item.addons && item.addons.length > 0);

  const handleAdd = (item) => {
    if (!token) {
      nav('/login', { state: { from: '/', message: 'Please log in or create an account before adding items to your cart.' } });
      return;
    }
    if (isCustomizable(item)) {
      setCustomizing(item);
    } else {
      add(item);
    }
  };

  const title = settings?.name || 'Bazm بزم';
  const hasUrdu = title.includes('بزم');

  return (
    <div className="storefront">
      <header className="hero hero-full">
        <div className="hero-slides" aria-hidden="true">
          {HERO_SLIDES.map((src, idx) => (
            <img
              key={src}
              src={src}
              alt=""
              className={idx === slide ? 'hero-slide active' : 'hero-slide'}
            />
          ))}
          <div className="hero-overlay" />
        </div>

        <button
          type="button"
          className="hero-arrow hero-prev"
          aria-label="Previous slide"
          onClick={() => setSlide((s) => (s - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
        >
          &lsaquo;
        </button>
        <button
          type="button"
          className="hero-arrow hero-next"
          aria-label="Next slide"
          onClick={() => setSlide((s) => (s + 1) % HERO_SLIDES.length)}
        >
          &rsaquo;
        </button>

        <div className="hero-content">
          <span className="hero-eyebrow">Heritage Dining &amp; Online Ordering</span>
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
            <div className="hero-pills">
              {settings.openingHours && <span className="hero-pill">{settings.openingHours}</span>}
              {settings.services?.pickup && <span className="hero-pill">Pickup Available</span>}
              {settings.services?.delivery && <span className="hero-pill">Delivery Available</span>}
              {settings.phone && <span className="hero-pill">{settings.phone}</span>}
            </div>
          )}
        </div>

        <div className="hero-dots">
          {HERO_SLIDES.map((_, idx) => (
            <button
              key={idx}
              type="button"
              className={idx === slide ? 'hero-dot on' : 'hero-dot'}
              aria-label={`Slide ${idx + 1}`}
              onClick={() => setSlide(idx)}
            />
          ))}
        </div>
      </header>

      {!token && (
        <div className="panel notice-banner row">
          <span>Sign in to add dishes to your bag and place an order.</span>
          <Link to="/login"><button className="sm gold">Sign in / Register</button></Link>
        </div>
      )}

      <div className="menu-toolbar">
        <div className="cat-tabs" role="tablist">
          <button className={active === 'all' ? 'cat-tab on' : 'cat-tab'} onClick={() => setActive('all')}>All Menu</button>
          {categories.map((c) => (
            <button key={c._id} className={active === c._id ? 'cat-tab on' : 'cat-tab'} onClick={() => setActive(c._id)}>
              {c.name}
            </button>
          ))}
        </div>
        <div className="search-box">
          <SearchIcon />
          <input
            type="search"
            placeholder="Search dishes..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {sections.map((sec) => (
        <section className="menu-section" key={sec.id}>
          <div className="section-head">
            <h2>{sec.name}</h2>
            <span className="muted">{sec.items.length} item{sec.items.length !== 1 ? 's' : ''}</span>
          </div>
          <div className="menu-grid">
            {sec.items.map((i) => {
              const inCart = qtyInCart(i._id);
              const hasPortions = i.portions && i.portions.length > 0;
              const minPrice = hasPortions ? Math.min(...i.portions.map((p) => p.price)) : i.price;
              return (
                <article className="dish-card" key={i._id}>
                  <div className="dish-media">
                    {i.image ? (
                      <img src={i.image} alt={i.name} loading="lazy" />
                    ) : (
                      <div className="dish-placeholder">
                        <span>بزم</span>
                      </div>
                    )}
                    {token && !isStaff && inCart > 0 && <span className="dish-qty">{inCart} in bag</span>}
                  </div>
                  <div className="dish-body">
                    <h3>{i.name}</h3>
                    <p className="muted">{i.description || 'Freshly prepared to order at Bazm.'}</p>
                    {isCustomizable(i) && (
                      <div style={{ marginBottom: 10 }}>
                        <span className="badge">
                          {hasPortions ? `${i.portions.length} sizes` : 'Customizable'}
                          {i.addons?.length > 0 ? ` · ${i.addons.length} add-ons` : ''}
                        </span>
                      </div>
                    )}
                    <div className="dish-foot">
                      <span className="price">{hasPortions ? `From Rs. ${minPrice}` : `Rs. ${i.price}`}</span>
                      {!isStaff && (
                        i.inStock === false ? (
                          <span className="inv-pill inv-out">Out of Stock</span>
                        ) : (
                          <button className="add-btn" onClick={() => handleAdd(i)}>
                            {token ? (isCustomizable(i) ? 'Customize' : '+ Add') : 'Sign in'}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {!error && filtered.length === 0 && <p className="muted" style={{ textAlign: 'center', padding: '32px 0' }}>No matching dishes found.</p>}

      {token && !isStaff && count > 0 && (
        <Link to="/checkout" className="floating-cart">
          <span className="fc-badge">{count}</span>
          <span>View your bag</span>
          <strong>Rs. {subtotal}</strong>
        </Link>
      )}

      {customizing && (
        <CustomizeModal
          item={customizing}
          onClose={() => setCustomizing(null)}
          onConfirm={(opts) => {
            add(customizing, opts);
            setCustomizing(null);
          }}
        />
      )}
    </div>
  );
}
