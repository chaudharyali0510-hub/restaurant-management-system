import { Routes, Route, Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useCart } from './context/CartContext';
import { TrackIcon, CartIcon, LoginIcon, LogoutIcon, StaffIcon } from './components/Icons';
import Home from './pages/customer/Home';
import Checkout from './pages/customer/Checkout';
import Track from './pages/customer/Track';
import Login from './pages/Login';
import Dashboard from './pages/admin/Dashboard';

function StaffProtected({ children }) {
  const { token, user } = useAuth();
  if (!token || !user) return <Navigate to="/login" replace />;
  if (user.role === 'customer') return <Navigate to="/" replace />;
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
  const nav = useNavigate();
  const location = useLocation();
  const isStaff = Boolean(user && user.role !== 'customer');
  const isStaffPage = location.pathname.startsWith('/staff');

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
      <header className="nav-wrap">
        <nav className="nav">
          <Link to="/" className="brand">
            Bazm <span className="urdu">بزم</span>
          </Link>
          <div className="nav-actions">
            <Link to="/track" className="icon-btn" title="Track order" aria-label="Track order">
              <TrackIcon />
            </Link>
            {!isStaff && (
              <Link to="/checkout" className="icon-btn" title="Cart" aria-label="Cart">
                <CartIcon />
                {user && count > 0 && <span className="cart-dot">{count}</span>}
              </Link>
            )}
            {user ? (
              <>
                {isStaff && (
                  <Link to="/staff" className="icon-btn" title="Staff dashboard" aria-label="Staff dashboard">
                    <StaffIcon />
                  </Link>
                )}
                <span className="nav-user" title={user.name}>{user.name}</span>
                <button className="icon-btn nav-logout" onClick={handleLogout} title="Log out" aria-label="Log out">
                  <LogoutIcon />
                </button>
              </>
            ) : (
              <Link to="/login" className="icon-btn" title="Login / Sign up" aria-label="Login / Sign up">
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
          <Route path="/track" element={<Track />} />
          <Route path="/track/:reference" element={<Track />} />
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
    </div>
  );
}
