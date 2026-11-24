import { Routes, Route, Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useCart } from './context/CartContext';
import Home from './pages/customer/Home';
import Checkout from './pages/customer/Checkout';
import Track from './pages/customer/Track';
import CustomerAuth from './pages/customer/CustomerAuth';
import Login from './pages/Login';
import Dashboard from './pages/admin/Dashboard';

function StaffProtected({ children }) {
  const { token, user } = useAuth();
  if (!token || !user) return <Navigate to="/login" replace />;
  if (user.role === 'customer') return <Navigate to="/" replace />;
  return children;
}

function CustomerProtected({ children }) {
  const { token } = useAuth();
  return token ? children : <Navigate to="/customer-login" state={{ from: '/checkout', message: 'Please log in to view your cart and place an order.' }} replace />;
}

export default function App() {
  const { user, logout } = useAuth();
  const { count, clear } = useCart();
  const nav = useNavigate();

  const handleLogout = () => {
    clear();
    logout();
    nav('/');
  };

  return (
    <>
      <nav className="nav">
        <Link to="/" className="brand">Restaurant</Link>
        <Link to="/track">Track order</Link>
        <Link to="/checkout">Cart ({user ? count : 0})</Link>
        {user ? (
          user.role === 'customer' ? (
            <>
              <span style={{ color: '#fff', fontSize: '.9rem' }}>{user.name}</span>
              <button className="sm" onClick={handleLogout} style={{ background: 'rgba(255,255,255,.2)' }}>Log out</button>
            </>
          ) : (
            <Link to="/staff">Staff</Link>
          )
        ) : (
          <>
            <Link to="/customer-login">Login / Sign up</Link>
            <Link to="/login">Staff login</Link>
          </>
        )}
      </nav>
      <main className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/customer-login" element={<CustomerAuth />} />
          <Route path="/checkout" element={<CustomerProtected><Checkout /></CustomerProtected>} />
          <Route path="/track" element={<Track />} />
          <Route path="/track/:reference" element={<Track />} />
          <Route path="/login" element={<Login />} />
          <Route path="/staff" element={<StaffProtected><Dashboard /></StaffProtected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
