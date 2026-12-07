import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../../services/api';

const TAG_LABELS = {
  great_taste: 'Great taste',
  fresh_food: 'Fresh food',
  fast_service: 'Fast service',
  friendly_staff: 'Friendly staff',
  great_ambience: 'Great ambience',
  good_value: 'Good value',
  slow_service: 'Slow service',
  cold_food: 'Cold food',
  small_portion: 'Small portion',
  too_salty_spicy: 'Too salty / spicy',
  cleanliness: 'Cleanliness',
  overpriced: 'Overpriced',
};

function StarPicker({ value, onChange, label, size = 32 }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
      {label && <span style={{ fontWeight: 600 }}>{label}</span>}
      <div style={{ display: 'flex', gap: 6 }} role="radiogroup" aria-label={label || 'Rating'}>
        {[1, 2, 3, 4, 5].map((n) => {
          const active = n <= value;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              aria-checked={value === n}
              role="radio"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 2,
                cursor: 'pointer',
                fontSize: size,
                lineHeight: 1,
                color: active ? '#D99B32' : '#d5d0c8',
                boxShadow: 'none',
              }}
            >
              ★
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function Feedback() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [overallRating, setOverallRating] = useState(0);
  const [food, setFood] = useState(0);
  const [service, setService] = useState(0);
  const [ambience, setAmbience] = useState(0);
  const [tags, setTags] = useState([]);
  const [itemRatings, setItemRatings] = useState({}); // menuItem -> 'up' | 'down'
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError('');
    api(`/feedback/token/${encodeURIComponent(token || '')}`)
      .then(setInfo)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token]);

  const toggleTag = (tag) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const toggleDish = (menuItem, sentiment) => {
    setItemRatings((prev) => ({
      ...prev,
      [menuItem]: prev[menuItem] === sentiment ? undefined : sentiment,
    }));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!overallRating) {
      setError('Please tap a star rating for your overall experience.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const ratings = {};
      if (food) ratings.food = food;
      if (service) ratings.service = service;
      if (ambience) ratings.ambience = ambience;

      const dishPayload = Object.entries(itemRatings)
        .filter(([, s]) => s === 'up' || s === 'down')
        .map(([menuItem, sentiment]) => ({ menuItem, sentiment }));

      await api(`/feedback/token/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: {
          overallRating,
          ratings,
          tags,
          itemRatings: dishPayload,
          comment: comment.trim(),
        },
      });
      setSubmitted(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ maxWidth: 560, margin: '32px auto' }}>
        <div className="panel" style={{ textAlign: 'center', padding: 32 }}>
          <p className="muted">Loading your dine-in order...</p>
        </div>
      </div>
    );
  }

  if (submitted || info?.status === 'submitted') {
    return (
      <div style={{ maxWidth: 560, margin: '32px auto' }}>
        <div className="panel" style={{ textAlign: 'center', padding: 32 }}>
          <div style={{ fontSize: 44, marginBottom: 8 }}>★</div>
          <h2 style={{ margin: '0 0 8px' }}>Thank you for your feedback!</h2>
          <p className="muted" style={{ marginBottom: 20 }}>
            {submitted
              ? 'Your review has been saved and helps our kitchen and service team improve every day.'
              : `Feedback for order ${info?.reference || ''} has already been submitted.`}
          </p>
          <Link to="/" className="btn-outline" style={{ display: 'inline-block', textDecoration: 'none' }}>
            Explore Menu
          </Link>
        </div>
      </div>
    );
  }

  if (error && !info) {
    return (
      <div style={{ maxWidth: 560, margin: '32px auto' }}>
        <div className="panel" style={{ textAlign: 'center', padding: 32 }}>
          <h2 style={{ margin: '0 0 8px' }}>Feedback link unavailable</h2>
          <p className="error">{error}</p>
          <Link to="/" className="btn-outline" style={{ display: 'inline-block', marginTop: 12, textDecoration: 'none' }}>
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (info?.status === 'expired' || info?.status === 'cancelled') {
    return (
      <div style={{ maxWidth: 560, margin: '32px auto' }}>
        <div className="panel" style={{ textAlign: 'center', padding: 32 }}>
          <h2 style={{ margin: '0 0 8px' }}>
            {info.status === 'expired' ? 'Feedback link expired' : 'Order cancelled'}
          </h2>
          <p className="muted" style={{ marginBottom: 16 }}>
            {info.status === 'expired'
              ? `The feedback window for order ${info.reference} has closed.`
              : `Order ${info.reference} was cancelled, so feedback is not collected.`}
          </p>
          <Link to="/" className="btn-outline" style={{ display: 'inline-block', textDecoration: 'none' }}>
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  const posTags = info?.availableTags?.positive || [];
  const negTags = info?.availableTags?.negative || [];

  return (
    <div style={{ maxWidth: 580, margin: '24px auto' }}>
      <form className="panel" onSubmit={submit} style={{ padding: 24 }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <p className="muted" style={{ margin: 0, fontSize: '0.85rem', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            {info?.restaurantName || 'Bazm'} · Dine-In Feedback
          </p>
          <h2 style={{ margin: '6px 0 4px' }}>How was your experience?</h2>
          <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
            Order <strong>{info?.reference}</strong>
            {info?.tableNumber ? ` · Table ${info.tableNumber}` : ''}
          </p>
        </div>

        <div style={{ textAlign: 'center', padding: '12px 0 18px', borderBottom: '1px solid #eee', marginBottom: 18 }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Overall Experience *</div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <StarPicker value={overallRating} onChange={setOverallRating} size={38} />
          </div>
        </div>

        <div style={{ marginBottom: 18, paddingBottom: 14, borderBottom: '1px solid #eee' }}>
          <div className="muted" style={{ fontSize: '0.85rem', marginBottom: 8 }}>Optional breakdown</div>
          <StarPicker label="Food quality" value={food} onChange={setFood} size={24} />
          <StarPicker label="Service" value={service} onChange={setService} size={24} />
          <StarPicker label="Ambience" value={ambience} onChange={setAmbience} size={24} />
        </div>

        <div style={{ marginBottom: 18 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>What stood out?</div>
          <div className="chips" style={{ marginBottom: 12 }}>
            {posTags.map((t) => {
              const active = tags.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  className={active ? 'chip active' : 'chip'}
                  onClick={() => toggleTag(t)}
                  style={active ? { background: '#075B46', color: '#fff', borderColor: '#075B46' } : undefined}
                >
                  {TAG_LABELS[t] || t}
                </button>
              );
            })}
          </div>

          <div style={{ fontWeight: 600, marginBottom: 8 }}>Anything we can improve?</div>
          <div className="chips">
            {negTags.map((t) => {
              const active = tags.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  className={active ? 'chip active' : 'chip'}
                  onClick={() => toggleTag(t)}
                  style={active ? { background: '#b42318', color: '#fff', borderColor: '#b42318' } : undefined}
                >
                  {TAG_LABELS[t] || t}
                </button>
              );
            })}
          </div>
        </div>

        {Array.isArray(info?.items) && info.items.length > 0 && (
          <div style={{ marginBottom: 18, paddingTop: 14, borderTop: '1px solid #eee' }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Quick dish vote (optional)</div>
            {info.items.map((it) => {
              const vote = itemRatings[it.menuItem];
              return (
                <div key={it.menuItem} className="row line" style={{ padding: '6px 0' }}>
                  <span>{it.name}</span>
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => toggleDish(it.menuItem, 'up')}
                      aria-label={`Liked ${it.name}`}
                      style={vote === 'up' ? { background: '#075B46', color: '#fff', borderColor: '#075B46' } : undefined}
                    >
                      👍 Loved it
                    </button>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => toggleDish(it.menuItem, 'down')}
                      aria-label={`Disliked ${it.name}`}
                      style={vote === 'down' ? { background: '#b42318', color: '#fff', borderColor: '#b42318' } : undefined}
                    >
                      👎 Needs work
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ marginBottom: 16 }}>
          <label style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>
            Additional comments (optional)
          </label>
          <textarea
            rows={3}
            maxLength={500}
            placeholder="Tell us anything about your dishes, service, or visit..."
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            style={{ width: '100%' }}
          />
          <div className="muted" style={{ fontSize: '0.78rem', textAlign: 'right' }}>
            {comment.length}/500
          </div>
        </div>

        {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}

        <button type="submit" disabled={busy} style={{ width: '100%', padding: '12px 16px' }}>
          {busy ? 'Submitting...' : 'Submit Feedback'}
        </button>
      </form>
    </div>
  );
}
