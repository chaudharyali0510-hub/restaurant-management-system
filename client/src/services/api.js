const BASE = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';
export const ASSET_ORIGIN = BASE.replace(/\/api\/?$/, '');
export const assetUrl = (url) => (!url ? '' : url.startsWith('/uploads/') ? `${ASSET_ORIGIN}${url}` : url);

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
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}
