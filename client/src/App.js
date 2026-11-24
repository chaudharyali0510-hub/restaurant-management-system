import { Routes, Route, Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useCart } from './context/CartContext';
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
  const isStaff = Boolean(user && user.role !== 'customer');

  const handleLogout = () => {
    logout();
    nav('/');
  };

  return (
    <div className="app-shell">
      <nav className="nav">
        <Link to="/" className="brand">
          Bazm <span className="urdu">بزم</span>
        </Link>
        <Link to="/track">Track order</Link>
        {!isStaff && <Link to="/checkout">Cart ({user ? count : 0})</Link>}
        {user ? (
          isStaff ? (
            <Link to="/staff">Staff</Link>
          ) : (
            <>
              <span className="nav-user">{user.name}</span>
              <button className="sm nav-logout" onClick={handleLogout}>Log out</button>
            </>
          )
        ) : (
          <Link to="/login">Login / Sign up</Link>
        )}
      </nav>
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
        <strong>Bazm</strong> <span className="urdu">بزم</span> · Crafted with warmth &amp; tradition
      </footer>
    </div>
  );
}
