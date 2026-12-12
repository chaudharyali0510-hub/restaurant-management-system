import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { SearchIcon } from '../../components/Icons';
import CustomizeModal from '../../components/CustomizeModal';

const HOME_VIEW_KEY = 'bazm_home_view_state';
let cachedCategories = [];
let cachedMenu = [];

function readSavedHomeView() {
  try {
    const raw = sessionStorage.getItem(HOME_VIEW_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveHomeView(state) {
  try {
    sessionStorage.setItem(HOME_VIEW_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function clearSavedHomeView() {
  try {
    sessionStorage.removeItem(HOME_VIEW_KEY);
  } catch {
    // ignore storage errors
  }
}

const HERO_SLIDES = [
  'Gemini_Generated_Image_xxmvahxxmvahxxmv.png',
  'Gemini_Generated_Image_xxmvahxxmvahxxmv (1).png',
  'Gemini_Generated_Image_xxmvahxxmvahxxmv (2).png',
  'Gemini_Generated_Image_xxmvahxxmvahxxmv (3).png',
  'Gemini_Generated_Image_xxmvahxxmvahxxmv (4).png',
  'Gemini_Generated_Image_xxmvahxxmvahxxmv (5).png',
].map((name) => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${encodeURIComponent(name)}`);

export default function Home() {
  const savedViewRef = useRef(readSavedHomeView());
  const [categories, setCategories] = useState(() => cachedCategories);
  const [menu, setMenu] = useState(() => cachedMenu);
  const [active, setActive] = useState(() => savedViewRef.current?.active || cachedCategories[0]?._id || '');
  const [query, setQuery] = useState(() => savedViewRef.current?.query || '');
  const [customizing, setCustomizing] = useState(null);
  const [slide, setSlide] = useState(0);
  const [error, setError] = useState('');
  const stripRef = useRef(null);
  const tabRefs = useRef({});
  const sectionsRef = useRef([]);
  const jumpLockRef = useRef(false);
  const jumpCleanupRef = useRef(null);
  const restoredScrollRef = useRef(false);
  const { items: cartItems, add, count, subtotal } = useCart();
  const { token, user } = useAuth();
  const nav = useNavigate();
  const isStaff = Boolean(user && user.role !== 'customer');

  const rememberPosition = () => {
    saveHomeView({
      scrollY: window.scrollY,
      active,
      query,
    });
  };

  useEffect(() => {
    const t = setInterval(() => setSlide((s) => (s + 1) % HERO_SLIDES.length), 4500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    Promise.all([api('/categories'), api('/menu')])
      .then(([c, m]) => {
        cachedCategories = c;
        cachedMenu = m;
        setCategories(c);
        setMenu(m);
        if (c.length > 0) setActive((prev) => prev || c[0]._id);
      })
      .catch((e) => setError(e.message));
  }, []);

  // Restore scroll position when returning from bag/checkout once menu sections are rendered
  useEffect(() => {
    if (restoredScrollRef.current) return;
    const saved = savedViewRef.current;
    if (!saved || typeof saved.scrollY !== 'number') return;
    if (categories.length === 0 || menu.length === 0) return;

    restoredScrollRef.current = true;
    clearSavedHomeView();
    savedViewRef.current = null;

    const targetY = saved.scrollY;
    requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'instant' });
      // Second pass in case images/layout settle slightly after first frame
      setTimeout(() => {
        if (Math.abs(window.scrollY - targetY) > 40) {
          window.scrollTo({ top: targetY, behavior: 'instant' });
        }
      }, 120);
    });
  }, [categories.length, menu.length]);

  const q = query.trim().toLowerCase();
  const matches = (item) =>
    !q ||
    item.name.toLowerCase().includes(q) ||
    (item.description || '').toLowerCase().includes(q);

  const filtered = menu.filter(matches);

  const sections = categories
    .map((c) => ({ id: c._id, name: c.name, image: c.image, items: filtered.filter((i) => i.category?._id === c._id) }))
    .filter((s) => s.items.length > 0);
  sectionsRef.current = sections;

  // Scroll-spy: update highlighted category as user scrolls through sections
  useEffect(() => {
    const onScroll = () => {
      if (jumpLockRef.current) return;
      const secs = sectionsRef.current;
      if (secs.length === 0) return;
      const offset = 105;
      let current = secs[0].id;
      for (const sec of secs) {
        const el = document.getElementById(`cat-sec-${sec.id}`);
        if (el && el.getBoundingClientRect().top <= offset) {
          current = sec.id;
        }
      }
      setActive((prev) => (prev === current ? prev : current));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (jumpCleanupRef.current) jumpCleanupRef.current();
    };
  }, []);

  // Keep the active category tab visible inside the horizontal strip
  // (scroll only the strip itself so it never cancels vertical window scrolling)
  useEffect(() => {
    const strip = stripRef.current;
    const btn = tabRefs.current[active];
    if (!strip || !btn) return;
    const stripRect = strip.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const targetLeft = strip.scrollLeft + (btnRect.left - stripRect.left) - (strip.clientWidth - btnRect.width) / 2;
    strip.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [active]);

  const jumpToCategory = (id) => {
    setActive(id);
    if (jumpCleanupRef.current) jumpCleanupRef.current();
    jumpLockRef.current = true;
    const unlock = () => {
      jumpLockRef.current = false;
      clearTimeout(timer);
      window.removeEventListener('scrollend', unlock);
      jumpCleanupRef.current = null;
    };
    const timer = setTimeout(unlock, 900);
    window.addEventListener('scrollend', unlock, { once: true });
    jumpCleanupRef.current = unlock;

    const el = document.getElementById(`cat-sec-${id}`);
    if (el) {
      const stripH = stripRef.current ? stripRef.current.offsetHeight : 60;
      const top = el.getBoundingClientRect().top + window.scrollY - stripH - 16;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    } else {
      unlock();
    }
  };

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

  return (
    <div className="storefront">
      {/* Clean Full-Width Rounded Banner Slideshow (Sweet Greens style) */}
      <section className="sg-banner-wrap">
        <div className="sg-banner">
          {HERO_SLIDES.map((src, idx) => (
            <img
              key={src}
              src={src}
              alt={`Bazm banner ${idx + 1}`}
              className={idx === slide ? 'sg-banner-img active' : 'sg-banner-img'}
            />
          ))}

          <button
            type="button"
            className="sg-arrow sg-prev"
            aria-label="Previous slide"
            onClick={() => setSlide((s) => (s - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
          >
            &lsaquo;
          </button>
          <button
            type="button"
            className="sg-arrow sg-next"
            aria-label="Next slide"
            onClick={() => setSlide((s) => (s + 1) % HERO_SLIDES.length)}
          >
            &rsaquo;
          </button>

          <div className="sg-dots">
            {HERO_SLIDES.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={idx === slide ? 'sg-dot on' : 'sg-dot'}
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setSlide(idx)}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Full-Width Emerald Category Strip right under banner */}
      <div className="sg-cat-strip">
        <div className="sg-cat-inner" role="tablist" ref={stripRef}>
          {categories.map((c) => (
            <button
              key={c._id}
              ref={(el) => { tabRefs.current[c._id] = el; }}
              className={active === c._id ? 'sg-cat-link on' : 'sg-cat-link'}
              onClick={() => jumpToCategory(c._id)}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {!token && (
        <div className="panel notice-banner row">
          <span>Sign in to add dishes to your bag and place an order.</span>
          <Link to="/login"><button className="sm gold">Sign in / Register</button></Link>
        </div>
      )}

      <div className="row" style={{ marginBottom: 22 }}>
        <div className="search-box" style={{ flex: '1 1 280px', maxWidth: 420 }}>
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
        <section className="menu-section" id={`cat-sec-${sec.id}`} key={sec.id}>
          {sec.image ? (
            <div className="cat-banner-wrap">
              <img src={assetUrl(sec.image)} alt={sec.name} className="cat-banner-img" loading="lazy" />
            </div>
          ) : (
            <div className="section-head">
              <h2>{sec.name}</h2>
              <span className="muted">{sec.items.length} item{sec.items.length !== 1 ? 's' : ''}</span>
            </div>
          )}
          <div className="menu-grid sg-dish-grid">
            {sec.items.map((i) => {
              const inCart = qtyInCart(i._id);
              const hasPortions = i.portions && i.portions.length > 0;
              const minPrice = hasPortions ? Math.min(...i.portions.map((p) => p.price)) : i.price;
              const outOfStock = i.inStock === false;
              return (
                <article
                  className={outOfStock ? 'sg-dish-card is-out' : 'sg-dish-card'}
                  key={i._id}
                  onClick={() => setCustomizing(i)}
                >
                  <div className="sg-dish-info">
                    <h3>{i.name}</h3>
                    <p className="sg-dish-desc">{i.description || 'Freshly prepared to order at Bazm.'}</p>
                    <div className="sg-dish-bottom">
                      <span className="sg-price-pill">
                        {hasPortions ? `From Rs. ${minPrice}` : `Rs. ${i.price}`}
                      </span>
                      {outOfStock ? (
                        <span className="inv-pill inv-out">Out of Stock</span>
                      ) : isCustomizable(i) ? (
                        <span className="badge">{hasPortions ? `${i.portions.length} sizes` : 'Custom'}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="sg-dish-media">
                    {i.image ? (
                      <img src={assetUrl(i.image)} alt={i.name} loading="lazy" />
                    ) : (
                      <div className="dish-placeholder">
                        <span>بزم</span>
                      </div>
                    )}
                    {token && !isStaff && inCart > 0 && <span className="sg-bag-pill">{inCart} in bag</span>}
                    {!isStaff && !outOfStock && (
                      <button
                        type="button"
                        className="sg-plus-btn"
                        title={token ? (isCustomizable(i) ? 'Customize & add' : 'Add to cart') : 'Log in to order'}
                        aria-label={`Add ${i.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAdd(i);
                        }}
                      >
                        +
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {!error && filtered.length === 0 && <p className="muted" style={{ textAlign: 'center', padding: '32px 0' }}>No matching dishes found.</p>}

      {token && !isStaff && count > 0 && (
        <Link to="/checkout" className="floating-cart" onClick={rememberPosition}>
          <span className="fc-badge">{count}</span>
          <span>View your bag</span>
          <strong>Rs. {subtotal}</strong>
        </Link>
      )}

      {customizing && (
        <CustomizeModal
          item={customizing}
          disabled={isStaff || customizing.inStock === false}
          disabledLabel={isStaff ? 'Staff preview' : 'Out of Stock'}
          actionLabel={token ? 'Add to bag' : 'Sign in to add'}
          onClose={() => setCustomizing(null)}
          onConfirm={(opts) => {
            if (!token) {
              setCustomizing(null);
              nav('/login', { state: { from: '/', message: 'Please log in or create an account before adding items to your cart.' } });
              return;
            }
            const qty = Math.max(1, Number(opts?.quantity) || 1);
            for (let k = 0; k < qty; k++) {
              add(customizing, opts);
            }
            setCustomizing(null);
          }}
        />
      )}
    </div>
  );
}
