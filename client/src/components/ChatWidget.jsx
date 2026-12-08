import { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api, assetUrl } from '../services/api';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import CustomizeModal from './CustomizeModal';

// Conversation lives only in this browser tab (sessionStorage). Nothing is saved on the server.
const STORAGE_KEY = 'bazm_chat_v1';
const MAX_STORED = 40;
const HISTORY_SENT = 8;

const QUICK_CHIPS = [
  'Spicy dishes under Rs. 1500',
  'Suggest a meal for 4 people',
  'Kuch meetha hai?',
  'How many calories in a burger?',
  'Track my order',
  'Timings & delivery areas',
];

const WELCOME = {
  id: 'welcome',
  role: 'bot',
  text: "Assalam o Alaikum! I'm Bazm Assistant. Ask me about our menu, calories, your order status, timings or delivery — in English or Roman Urdu.",
};

const STATUS_LABEL = {
  pending: 'Received',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
const DELIVERY_LABEL = { unassigned: 'Awaiting rider', assigned: 'Rider assigned', picked_up: 'Out for delivery', delivered: 'Delivered' };

const loadMessages = () => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) && parsed.length ? parsed : [WELCOME];
  } catch {
    return [WELCOME];
  }
};

const fmt = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const ChatIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    <path d="M8 9h8M8 13h5" />
  </svg>
);
const SendIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 2 11 13" />
    <path d="M22 2 15 22l-4-9-9-4 20-7z" />
  </svg>
);

function caloriesText(item) {
  if (item.portions?.length) {
    const known = item.portions.filter((p) => p.calories != null);
    if (!known.length) return null;
    return known.map((p) => `${p.label}: ${p.calories} kcal`).join(' · ');
  }
  return item.calories != null ? `${item.calories} kcal` : null;
}

function ItemCard({ item, onAdd }) {
  const hasPortions = item.portions?.length > 0;
  const price = hasPortions ? `From ${fmt(Math.min(...item.portions.map((p) => p.price)))}` : fmt(item.price);
  const kcal = caloriesText(item);
  return (
    <div className="chat-item">
      <div className="chat-item-media">
        {item.image ? <img src={assetUrl(item.image)} alt={item.name} loading="lazy" /> : <span>بزم</span>}
      </div>
      <div className="chat-item-info">
        <strong>{item.name}</strong>
        <span className="chat-item-price">{price}</span>
        {kcal && <span className="chat-item-kcal">🔥 {kcal}</span>}
      </div>
      <button type="button" className="chat-item-add" onClick={() => onAdd(item)} aria-label={`Add ${item.name} to bag`}>
        + Add
      </button>
    </div>
  );
}

function OrderCard({ order }) {
  return (
    <div className="chat-order">
      <div className="chat-order-head">
        <strong>{order.reference}</strong>
        <span className={`chat-status chat-status-${order.status}`}>{STATUS_LABEL[order.status] || order.status}</span>
      </div>
      <div className="chat-order-meta">
        {order.orderType}
        {order.deliveryStatus && !['completed', 'cancelled'].includes(order.status) && ` · ${DELIVERY_LABEL[order.deliveryStatus] || order.deliveryStatus}`}
        {` · ${fmt(order.total)}`}
      </div>
      <ul>
        {order.items.map((i, idx) => (
          <li key={idx}>
            {i.quantity} × {i.name}
            {i.portion ? ` (${i.portion})` : ''}
          </li>
        ))}
      </ul>
      <Link to={`/track/${encodeURIComponent(order.reference)}`} className="chat-link">Open tracking page →</Link>
    </div>
  );
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(loadMessages);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [customizing, setCustomizing] = useState(null);
  const [toast, setToast] = useState('');
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const { items: cartItems, add } = useCart();
  const { token } = useAuth();
  const nav = useNavigate();

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED)));
    } catch {
      // storage full / disabled: chat still works in memory
    }
  }, [messages]);

  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, open, loading]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const send = async (raw) => {
    const text = String(raw ?? input).trim().slice(0, 500);
    if (!text || loading) return;
    const userMsg = { id: newId(), role: 'user', text };
    const history = messages
      .filter((m) => m.id !== 'welcome' && !m.error)
      .slice(-HISTORY_SENT)
      .map((m) => ({ role: m.role, text: m.text }));
    setMessages((cur) => [...cur, userMsg]);
    setInput('');
    setLoading(true);
    try {
      const res = await api('/chat', {
        method: 'POST',
        body: {
          message: text,
          history,
          cart: token ? cartItems.map((i) => ({ menuItem: i._id, portion: i.portion, quantity: i.quantity })) : [],
        },
      });
      setMessages((cur) => [
        ...cur,
        {
          id: newId(),
          role: 'bot',
          text: res.reply,
          items: Array.isArray(res.items) ? res.items : [],
          order: res.order || null,
          checkout: Boolean(res.showCheckout),
        },
      ]);
    } catch (e) {
      setMessages((cur) => [...cur, { id: newId(), role: 'bot', error: true, text: e.message || 'Sorry, something went wrong. Please try again.' }]);
    } finally {
      setLoading(false);
    }
  };

  const isCustomizable = (item) => item.portions?.length > 0 || item.addons?.length > 0;

  const handleAdd = (item) => {
    if (!token) {
      setOpen(false);
      nav('/login', { state: { from: '/', message: 'Please log in or create an account before adding items to your cart.' } });
      return;
    }
    if (isCustomizable(item)) setCustomizing(item);
    else {
      add(item);
      setToast(`${item.name} added to your bag`);
    }
  };

  const goCheckout = () => {
    setOpen(false);
    nav(token ? '/checkout' : '/login', token ? undefined : { state: { from: '/checkout', message: 'Please log in to view your cart and place an order.' } });
  };

  const clearChat = () => {
    setMessages([WELCOME]);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const onlyWelcome = messages.length === 1 && messages[0].id === 'welcome';

  return (
    <>
      {!open && (
        <button type="button" className="chat-fab" onClick={() => setOpen(true)} aria-label="Open Bazm Assistant chat">
          <ChatIcon />
          <span className="chat-fab-label">Ask Bazm</span>
        </button>
      )}

      {open && (
        <section className="chat-panel" role="dialog" aria-label="Bazm Assistant">
          <header className="chat-head">
            <div className="chat-head-title">
              <span className="chat-avatar">ب</span>
              <div>
                <strong>Bazm Assistant</strong>
                <span>Menu · Calories · Orders · Info</span>
              </div>
            </div>
            <div className="chat-head-actions">
              {!onlyWelcome && (
                <button type="button" className="chat-head-btn" onClick={clearChat} title="Clear chat">Clear</button>
              )}
              <button type="button" className="chat-head-btn chat-close" onClick={() => setOpen(false)} aria-label="Close chat">×</button>
            </div>
          </header>

          <div className="chat-body" ref={listRef} aria-live="polite">
            {messages.map((m) => (
              <div key={m.id} className={`chat-msg ${m.role === 'user' ? 'from-user' : 'from-bot'}${m.error ? ' is-error' : ''}`}>
                <div className="chat-bubble">{m.text}</div>
                {m.order && <OrderCard order={m.order} />}
                {m.items?.length > 0 && (
                  <div className="chat-items">
                    {m.items.map((it) => <ItemCard key={it._id} item={it} onAdd={handleAdd} />)}
                  </div>
                )}
                {m.checkout && (
                  <button type="button" className="chat-checkout" onClick={goCheckout}>Go to checkout →</button>
                )}
              </div>
            ))}
            {loading && (
              <div className="chat-msg from-bot">
                <div className="chat-bubble chat-typing" aria-label="Assistant is typing"><span /><span /><span /></div>
              </div>
            )}
            {onlyWelcome && !loading && (
              <div className="chat-chips">
                {QUICK_CHIPS.map((c) => (
                  <button type="button" key={c} className="chat-chip" onClick={() => send(c)}>{c}</button>
                ))}
              </div>
            )}
          </div>

          {toast && <div className="chat-toast">{toast}</div>}

          <form
            className="chat-input"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <input
              ref={inputRef}
              value={input}
              maxLength={500}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type in English or Roman Urdu…"
              aria-label="Message"
              disabled={loading}
            />
            <button type="submit" disabled={loading || !input.trim()} aria-label="Send message"><SendIcon /></button>
          </form>
        </section>
      )}

      {customizing && (
        <CustomizeModal
          item={customizing}
          onClose={() => setCustomizing(null)}
          onConfirm={(opts) => {
            add(customizing, opts);
            setToast(`${customizing.name}${opts.portion ? ` (${opts.portion})` : ''} added to your bag`);
            setCustomizing(null);
          }}
        />
      )}
    </>
  );
}
