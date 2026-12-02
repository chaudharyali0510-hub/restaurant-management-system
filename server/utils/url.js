// URL scheme validation for user-controlled URL fields (image / logo / map URLs).
// Only explicitly approved forms are accepted; everything else (javascript:, data:, vbscript:, file:, blob:,
// protocol-relative //host, embedded credentials, control chars, ...) is rejected.
const MAX_LEN = 2048;
// eslint-disable-next-line no-control-regex
const CONTROL_OR_SPACE_TAB = /[\u0000-\u001f\u007f\t\r\n]/;
const SAFE_ROOT_PATH = /^\/(?!\/)[A-Za-z0-9 _.\-/()%~+@,]*$/; // same-origin root-relative asset path

function isAbsoluteHttpUrl(value, { allowHttp = true } = {}) {
  let u;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && !(allowHttp && u.protocol === 'http:')) return false;
  if (u.username || u.password) return false; // no credentials embedded in URLs
  if (!u.hostname) return false;
  return true;
}

function isSafeRootPath(value) {
  return SAFE_ROOT_PATH.test(value) && !value.split('/').some((seg) => seg === '..' || seg === '.');
}

// kind: 'asset' (images/logos: http(s) or same-origin root-relative path) | 'link' (map links: http(s) only)
function isSafeUrl(value, kind = 'asset', opts = {}) {
  if (value === undefined || value === null || value === '') return true; // optional fields
  if (typeof value !== 'string') return false;
  if (value.length > MAX_LEN) return false;
  if (value !== value.trim() || CONTROL_OR_SPACE_TAB.test(value)) return false;
  if (value.startsWith('/')) return kind === 'asset' && isSafeRootPath(value);
  return isAbsoluteHttpUrl(value, opts);
}

const MESSAGES = {
  asset: 'must be an http(s) URL or a /path on this site',
  link: 'must be an http(s) URL',
};

// Mongoose validator factory: validate: urlValidator('asset', 'Image URL')
const urlValidator = (kind = 'asset', label = 'URL') => ({
  validator: (v) => isSafeUrl(v, kind),
  message: `${label} ${MESSAGES[kind]}`,
});

module.exports = { isSafeUrl, urlValidator };
