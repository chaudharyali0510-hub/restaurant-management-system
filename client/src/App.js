import { Routes, Route, Link, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useCart } from './context/CartContext';
import Home from './pages/customer/Home';
import Checkout from './pages/customer/Checkout';
import Track from './pages/customer/Track';
import Login from './pages/Login';
import Dashboard from './pages/admin/Dashboard';

function Protected({ children }) {
  const { token } = useAuth();
  return token ? children : <Navigate to="/login" replace />;
}

export default function App() {
  const { user } = useAuth();
  const { count } = useCart();
  return (
    <>
      <nav className="nav">
        <Link to="/" className="brand">Restaurant</Link>
        <Link to="/track">Track order</Link>
        <Link to="/checkout">Cart ({count})</Link>
        <Link to={user ? '/staff' : '/login'}>{user ? 'Staff' : 'Staff login'}</Link>
      </nav>
      <main className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/track" element={<Track />} />
          <Route path="/track/:reference" element={<Track />} />
          <Route path="/login" element={<Login />} />
          <Route path="/staff" element={<Protected><Dashboard /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
