// Render-time URL safety for untrusted values (image / logo / map URLs coming from the API).
// Defence in depth: the server validates on write, but legacy or tampered records must never reach the DOM unchecked.
// Only http(s) URLs and same-site root-relative paths are returned; everything else becomes ''.
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u0020\u007f-\u009f\\]/; // whitespace, control chars, backslash (browser-normalised to '/')

export function safeUrl(value, { allowRelative = true } = {}) {
  if (typeof value !== 'string' || value === '' || value.length > 2048) return '';
  const decodedSpace = value.replace(/%20/gi, '');
  if (BAD_CHARS.test(decodedSpace.replace(/ /g, ''))) return '';
  if (value.startsWith('/')) return allowRelative && !value.startsWith('//') && !value.split('/').includes('..') ? value : '';
  try {
    const u = new URL(value);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || !u.hostname) return '';
    return value;
  } catch {
    return '';
  }
}

// tel: links: accept only phone-like strings (digits, spaces, +, -, parentheses, dots) with >= 4 digits.
export const safeTel = (value) => {
  if (typeof value !== 'string' || !/^[+\d\s().-]+$/.test(value)) return undefined;
  const s = value.replace(/[^\d+]/g, '');
  return s.replace(/\D/g, '').length >= 4 ? `tel:${s}` : undefined;
};
