import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  // JWT is stored exclusively in an HttpOnly cookie (never in localStorage).
  // Clean up any legacy localStorage token left from earlier versions.
  const [user, setUser] = useState(() => {
    localStorage.removeItem('token');
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api('/auth/me')
      .then((u) => {
        localStorage.setItem('user', JSON.stringify(u));
        setUser(u);
      })
      .catch(() => {
        localStorage.removeItem('user');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const saveSession = useCallback((data) => {
    localStorage.removeItem('token');
    localStorage.setItem('user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    return saveSession(data);
  }, [saveSession]);

  const signup = useCallback(async ({ name, phone, email, password }) => {
    const data = await api('/auth/signup', { method: 'POST', body: { name, phone, email, password } });
    return saveSession(data);
  }, [saveSession]);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // ignore if session already expired
    }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  }, []);

  // Expose a sentinel 'cookie' value as `token` when authenticated so existing truthy checks keep working.
  const token = user ? 'cookie' : null;

  return (
    <AuthContext.Provider value={{ token, user, loading, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
