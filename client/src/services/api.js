import { safeUrl } from '../utils/safeUrl';

// VITE_API_URL is the Vite name; REACT_APP_API_URL is still honoured so existing .env files keep working.
const BASE = import.meta.env.VITE_API_URL || import.meta.env.REACT_APP_API_URL || 'http://localhost:5000/api';
export const ASSET_ORIGIN = BASE.replace(/\/api\/?$/, '');
// Untrusted image URLs are scheme-checked before they reach an <img src>.
export const assetUrl = (raw) => {
  const url = safeUrl(raw);
  return url.startsWith('/uploads/') ? `${ASSET_ORIGIN}${url}` : url;
};

export async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token && token !== 'cookie') {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(BASE + path, {
    method,
    credentials: 'include',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
