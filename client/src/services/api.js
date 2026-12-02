const BASE = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';
export const ASSET_ORIGIN = BASE.replace(/\/api\/?$/, '');
export const assetUrl = (url) => (!url ? '' : url.startsWith('/uploads/') ? `${ASSET_ORIGIN}${url}` : url);

export async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}
