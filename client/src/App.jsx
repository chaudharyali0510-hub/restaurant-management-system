import { useEffect, useState } from 'react';
import { Routes, Route, Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useCart } from './context/CartContext';
import { api } from './services/api';
import { safeTel } from './utils/safeUrl';
import { TrackIcon, CartIcon, LoginIcon, LogoutIcon, StaffIcon } from './components/Icons';
import Home from './pages/customer/Home';
import Checkout from './pages/customer/Checkout';
import Track from './pages/customer/Track';
import Feedback from './pages/customer/Feedback';
import Profile from './pages/customer/Profile';
import Login from './pages/Login';
import Dashboard from './pages/admin/Dashboard';
import ChatWidget from './components/ChatWidget';
import ChatwootWidget from './components/ChatwootWidget';

const HAS_CHATWOOT_CONFIG =
  (import.meta.env.VITE_CHAT_PROVIDER === 'chatwoot' || import.meta.env.VITE_CHAT_PROVIDER === 'both') &&
  Boolean(import.meta.env.VITE_CHATWOOT_WEBSITE_TOKEN);
const CHAT_MODE_KEY = 'bazm_chat_mode';

const PinIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const PhoneIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
  </svg>
);

function StaffProtected({ children }) {
  const { token, user } = useAuth();
  if (!token || !user) return <Navigate to="/login" replace />;
  if (user.role === 'customer') return <Navigate to="/" replace />;
  return children;
}

function AuthProtected({ children }) {
  const { token, user } = useAuth();
  if (!token || !user) {
    return <Navigate to="/login" state={{ from: '/profile', message: 'Please log in to view your profile.' }} replace />;
  }
  return children;
}

function CustomerProtected({ children }) {
  const { token, user } = useAuth();
  if (!token || !user) {
    return <Navigate to="/login" state={{ from: '/checkout', message: 'Please log in to view your cart and place an order.' }} replace />;
  }
  if (user.role !== 'customer') return <Navigate to="/staff" replace />;
  return children;
}

export default function App() {
  const { user, logout } = useAuth();
  const { count } = useCart();
  const [settings, setSettings] = useState(null);
  const [introState, setIntroState] = useState('show'); // 'show' -> 'exit' -> 'done'
  const [chatMode, setChatMode] = useState(() => {
    if (!HAS_CHATWOOT_CONFIG) return 'custom';
    try {
      const saved = sessionStorage.getItem(CHAT_MODE_KEY);
      if (saved === 'custom' || saved === 'chatwoot') return saved;
    } catch {
      // ignore storage errors
    }
    return 'ask';
  });
  const [chatwootFallbackNote, setChatwootFallbackNote] = useState(false);

  const chooseChatMode = (mode) => {
    setChatMode(mode);
    setChatwootFallbackNote(false);
    try {
      sessionStorage.setItem(CHAT_MODE_KEY, mode);
    } catch {
      // ignore
    }
  };
  const nav = useNavigate();
  const location = useLocation();
  const isStaff = Boolean(user && user.role !== 'customer');
  const isStaffPage = location.pathname.startsWith('/staff');
  const isFeedbackPage = location.pathname.startsWith('/feedback');

  useEffect(() => {
    if (isStaffPage || isFeedbackPage) { setIntroState('done'); return; }
    const t1 = setTimeout(() => setIntroState('exit'), 900);
    const t2 = setTimeout(() => setIntroState('done'), 1650);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [isStaffPage, isFeedbackPage]);

  useEffect(() => {
    if (!isStaffPage) api('/settings').then(setSettings).catch(() => {});
  }, [isStaffPage]);

  const handleLogout = () => {
    logout();
    nav('/');
  };

  if (isStaffPage) {
    return (
      <Routes>
        <Route path="/staff/*" element={<StaffProtected><Dashboard /></StaffProtected>} />
      </Routes>
    );
  }

  return (
    <div className="app-shell">
      {introState !== 'done' && (
        <div className={introState === 'exit' ? 'bazm-intro exit' : 'bazm-intro'} aria-hidden="true">
          <div className="bazm-curtain bazm-curtain-top" />
          <div className="bazm-curtain bazm-curtain-bottom" />
          <div className="bazm-intro-center">
            <div className="bazm-intro-seal">
              <span className="bazm-intro-en">BAZM</span>
              <span className="bazm-intro-ur">بزم</span>
            </div>
            <div className="bazm-intro-line" />
            <p className="bazm-intro-tag">A gathering of heritage flavors</p>
          </div>
        </div>
      )}
      <header className="nav-wrap sg-header">
        <nav className="nav sg-nav">
          <div className="sg-pills">
            <div className="sg-info-pill">
              <span className="sg-pill-ico"><PinIcon /></span>
              <div>
                <div className="sg-pill-top">DELIVERY &amp; PICKUP</div>
                <div className="sg-pill-val">{settings?.address || settings?.openingHours || 'Open Daily'}</div>
              </div>
            </div>
            {settings?.phone && (
              <a href={safeTel(settings.phone)} className="sg-info-pill sg-phone-pill">
                <span className="sg-pill-ico"><PhoneIcon /></span>
                <span className="sg-pill-val">{settings.phone}</span>
              </a>
            )}
          </div>

          <Link to="/" className="sg-center-logo" title="Bazm بزم">
            <span className="sg-logo-en">BAZM</span>
            <span className="sg-logo-ur">بزم</span>
          </Link>

          <div className="nav-actions">
            <Link to="/track" className="icon-btn sg-white-btn" title="Track order" aria-label="Track order">
              <TrackIcon />
            </Link>
            {!isStaff && (
              <Link to="/checkout" className="icon-btn sg-white-btn" title="Cart" aria-label="Cart">
                <CartIcon />
                {user && count > 0 && <span className="cart-dot">{count}</span>}
              </Link>
            )}
            {user ? (
              <>
                {isStaff && (
                  <Link to="/staff" className="icon-btn sg-white-btn" title="Staff dashboard" aria-label="Staff dashboard">
                    <StaffIcon />
                  </Link>
                )}
                <Link to="/profile" className="icon-btn sg-white-btn" title={`Profile (${user.name})`} aria-label="Profile">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                </Link>
                <button className="icon-btn nav-logout" onClick={handleLogout} title={`Log out (${user.name})`} aria-label="Log out">
                  <LogoutIcon />
                </button>
              </>
            ) : (
              <Link to="/login" className="icon-btn sg-white-btn" title="Login / Sign up" aria-label="Login / Sign up">
                <LoginIcon />
              </Link>
            )}
          </div>
        </nav>
      </header>
      <main className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/checkout" element={<CustomerProtected><Checkout /></CustomerProtected>} />
          <Route path="/profile" element={<AuthProtected><Profile /></AuthProtected>} />
          <Route path="/track" element={<Track />} />
          <Route path="/track/:reference" element={<Track />} />
          <Route path="/feedback/:token" element={<Feedback />} />
          <Route path="/staff" element={<StaffProtected><Dashboard /></StaffProtected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <div>
            <strong>Bazm</strong> <span className="urdu">بزم</span>
            <p className="footer-sub">A gathering of heritage flavors &amp; warm hospitality.</p>
          </div>
          <div className="footer-links">
            <Link to="/">Menu</Link>
            <Link to="/track">Track Order</Link>
            {!user && <Link to="/login">Account</Link>}
          </div>
        </div>
      </footer>
      {!isStaff && !isFeedbackPage && chatMode === 'ask' && introState === 'done' && (
        <div
          role="dialog"
          aria-label="Choose chat assistant"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            zIndex: 999,
            width: 310,
            background: '#ffffff',
            border: '1.5px solid #d4a359',
            borderRadius: 16,
            padding: '14px 16px',
            boxShadow: '0 14px 36px rgba(7, 91, 70, 0.22)',
            fontFamily: 'inherit',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 14, color: '#075B46', marginBottom: 4 }}>
            Choose Chat Assistant
          </div>
          <div style={{ fontSize: 12, color: '#475569', marginBottom: 10, lineHeight: 1.4 }}>
            Select how you want to test the customer chatbot:
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              onClick={() => chooseChatMode('custom')}
              style={{
                background: '#075B46',
                color: '#fff',
                border: 'none',
                borderRadius: 10,
                padding: '9px 12px',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              Built-in Gemini AI Chat
              <span style={{ display: 'block', fontSize: 11, fontWeight: 400, opacity: 0.88 }}>
                Works immediately (no Docker needed)
              </span>
            </button>
            <button
              type="button"
              onClick={() => chooseChatMode('chatwoot')}
              style={{
                background: '#f8fafc',
                color: '#0f172a',
                border: '1px solid #cbd5e1',
                borderRadius: 10,
                padding: '9px 12px',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              Chatwoot Live + AI Bot
              <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: '#64748b' }}>
                Uses local Docker Chatwoot (:3001)
              </span>
            </button>
          </div>
        </div>
      )}
      {!isStaff && !isFeedbackPage && chatMode === 'chatwoot' && (
        <ChatwootWidget
          onUnavailable={() => {
            setChatwootFallbackNote(true);
            chooseChatMode('custom');
          }}
        />
      )}
      {!isStaff && !isFeedbackPage && chatMode === 'custom' && <ChatWidget />}
      {chatwootFallbackNote && !isStaff && !isFeedbackPage && (
        <div
          style={{
            position: 'fixed',
            right: 20,
            bottom: 84,
            zIndex: 998,
            background: '#0f172a',
            color: '#f8fafc',
            fontSize: 11.5,
            padding: '6px 10px',
            borderRadius: 8,
            boxShadow: '0 6px 18px rgba(0,0,0,0.2)',
          }}
          onClick={() => setChatwootFallbackNote(false)}
        >
          Chatwoot (:3001) not running — switched to Built-in Gemini AI.
        </div>
      )}
    </div>
  );
}
