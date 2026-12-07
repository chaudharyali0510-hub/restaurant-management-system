import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const todayStr = () => new Date().toISOString().slice(0, 10);
const daysAgoStr = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
const fmtTag = (t) => String(t || '').replace(/_/g, ' ');
const stars = (n) => '★'.repeat(Math.round(n || 0)) + '☆'.repeat(5 - Math.round(n || 0));

export default function FeedbackPanel() {
  const { token } = useAuth();
  const [from, setFrom] = useState(daysAgoStr(29));
  const [to, setTo] = useState(todayStr());
  const [rating, setRating] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const params = new URLSearchParams({ from, to });
      if (rating) params.set('rating', rating);
      setData(await api(`/feedback?${params.toString()}`, { token }));
    } catch (e) {
      setError(e.message);
    }
  }, [from, to, rating, token]);

  useEffect(() => { load(); }, [load]);

  const summary = data?.summary;
  const reviews = data?.reviews || [];

  return (
    <div>
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label>
            Rating
            <select value={rating} onChange={(e) => setRating(e.target.value)}>
              <option value="">All ratings</option>
              <option value="5">5 stars</option>
              <option value="4">4 stars</option>
              <option value="3">3 stars</option>
              <option value="2">2 stars</option>
              <option value="1">1 star</option>
            </select>
          </label>
          <button>Apply</button>
        </div>
      </form>

      {error && <p className="error">{error}</p>}

      {summary && (
        <>
          <div className="grid" style={{ marginBottom: 14 }}>
            <div className="card">
              <p className="muted">Dine-in Reviews</p>
              <h2>{summary.count}</h2>
            </div>
            <div className="card">
              <p className="muted">Average Rating</p>
              <h2>{summary.averageOverall !== null ? `${summary.averageOverall} / 5` : '—'}</h2>
            </div>
            <div className="card">
              <p className="muted">Food / Service</p>
              <h2>
                {summary.averageFood !== null ? summary.averageFood : '—'} / {summary.averageService !== null ? summary.averageService : '—'}
              </h2>
            </div>
            <div className="card">
              <p className="muted">Low Ratings (&le; 3★)</p>
              <h2>{summary.lowCount}</h2>
            </div>
          </div>

          <div className="two" style={{ marginBottom: 14 }}>
            <div className="panel">
              <h3>Top Praise &amp; Complaints</h3>
              {summary.topPositiveTags.length === 0 && summary.topNegativeTags.length === 0 && (
                <p className="muted">No tagged feedback yet in this range.</p>
              )}
              {summary.topPositiveTags.map((t) => (
                <div className="row line" key={`pos-${t.tag}`}>
                  <span style={{ color: '#075B46', fontWeight: 600 }}>+ {fmtTag(t.tag)}</span>
                  <span>{t.count}</span>
                </div>
              ))}
              {summary.topNegativeTags.map((t) => (
                <div className="row line" key={`neg-${t.tag}`}>
                  <span style={{ color: '#b42318', fontWeight: 600 }}>- {fmtTag(t.tag)}</span>
                  <span>{t.count}</span>
                </div>
              ))}
            </div>

            <div className="panel">
              <h3>Dish Sentiment</h3>
              {summary.topDishes.length === 0 && summary.flaggedDishes.length === 0 && (
                <p className="muted">No dish-level votes yet in this range.</p>
              )}
              {summary.flaggedDishes.length > 0 && (
                <div style={{ marginBottom: 10 }}>
                  <div className="muted" style={{ fontSize: '0.82rem', marginBottom: 4 }}>Needs attention</div>
                  {summary.flaggedDishes.map((d) => (
                    <div className="row line" key={`flag-${d.name}`}>
                      <span>{d.name}</span>
                      <span style={{ color: '#b42318' }}>👎 {d.down} · 👍 {d.up} ({d.approvalRate}%)</span>
                    </div>
                  ))}
                </div>
              )}
              {summary.topDishes.length > 0 && (
                <div>
                  <div className="muted" style={{ fontSize: '0.82rem', marginBottom: 4 }}>Customer favorites</div>
                  {summary.topDishes.map((d) => (
                    <div className="row line" key={`top-${d.name}`}>
                      <span>{d.name}</span>
                      <span style={{ color: '#075B46' }}>👍 {d.up} · 👎 {d.down} ({d.approvalRate}%)</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <div className="panel">
        <h3>Recent Dine-in Reviews</h3>
        {reviews.length === 0 && (
          <p className="muted">
            No reviews found. Print a dine-in bill or click <strong>Feedback QR</strong> on any dine-in order in Orders to collect customer feedback.
          </p>
        )}
        {reviews.map((rev) => (
          <div key={rev._id} style={{ padding: '12px 0', borderBottom: '1px solid #eee' }}>
            <div className="row" style={{ marginBottom: 4 }}>
              <div className="row" style={{ gap: 8 }}>
                <strong style={{ color: '#D99B32', fontSize: '1.05rem' }}>{stars(rev.overallRating)}</strong>
                <strong>{rev.orderReference}</strong>
                {rev.tableNumber && <span className="badge">Table {rev.tableNumber}</span>}
                {rev.waiter?.name && <span className="muted">Waiter: {rev.waiter.name}</span>}
              </div>
              <span className="muted" style={{ fontSize: '0.82rem' }}>
                {new Date(rev.createdAt).toLocaleString()}
              </span>
            </div>

            {(rev.ratings?.food || rev.ratings?.service || rev.ratings?.ambience) && (
              <div className="muted" style={{ fontSize: '0.83rem', marginBottom: 6 }}>
                {[
                  rev.ratings?.food ? `Food ${rev.ratings.food}/5` : null,
                  rev.ratings?.service ? `Service ${rev.ratings.service}/5` : null,
                  rev.ratings?.ambience ? `Ambience ${rev.ratings.ambience}/5` : null,
                ].filter(Boolean).join(' · ')}
              </div>
            )}

            {Array.isArray(rev.tags) && rev.tags.length > 0 && (
              <div className="chips" style={{ marginBottom: 6 }}>
                {rev.tags.map((t) => (
                  <span key={t} className="badge" style={{ textTransform: 'capitalize' }}>{fmtTag(t)}</span>
                ))}
              </div>
            )}

            {Array.isArray(rev.itemRatings) && rev.itemRatings.length > 0 && (
              <div className="muted" style={{ fontSize: '0.83rem', marginBottom: 6 }}>
                Dishes: {rev.itemRatings.map((ir) => `${ir.sentiment === 'up' ? '👍' : '👎'} ${ir.name}`).join(' · ')}
              </div>
            )}

            {rev.comment && <p style={{ margin: '6px 0 0' }}>&ldquo;{rev.comment}&rdquo;</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
