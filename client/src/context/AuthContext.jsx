import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { api } from '../services/api';
import { reconnectSocket } from '../services/socket';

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
    reconnectSocket();
    return data.user;
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    return saveSession(data);
  }, [saveSession]);

  const signup = useCallback(async ({ name, phone, email, password }) => {
    const data = await api('/auth/signup', { method: 'POST', body: { name, phone, email, password } });
    if (data?.requiresVerification) return data;
    return saveSession(data);
  }, [saveSession]);

  const verifyEmail = useCallback(async (email, otp) => {
    const data = await api('/auth/verify-email', { method: 'POST', body: { email, otp } });
    return saveSession(data);
  }, [saveSession]);

  const loginWithGoogle = useCallback(async (credential) => {
    const data = await api('/auth/google', { method: 'POST', body: { credential } });
    return saveSession(data);
  }, [saveSession]);

  const updateUser = useCallback((nextUser) => {
    localStorage.setItem('user', JSON.stringify(nextUser));
    setUser(nextUser);
  }, []);

  const clearLocalSession = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
    reconnectSocket();
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // ignore if session already expired
    }
    clearLocalSession();
  }, [clearLocalSession]);

  // Expose a sentinel 'cookie' value as `token` when authenticated so existing truthy checks keep working.
  const token = user ? 'cookie' : null;

  return (
    <AuthContext.Provider value={{ token, user, loading, login, signup, verifyEmail, loginWithGoogle, logout, updateUser, clearLocalSession }}>
      {children}
    </AuthContext.Provider>
  );
}
