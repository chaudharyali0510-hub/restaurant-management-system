const crypto = require('crypto');

// Structured security audit log: one JSON line per event on stdout (collect with your host's log shipper).
// Never logs passwords, JWTs, cookies, secrets or request bodies. Emails are logged only as a short hash
// so repeated attacks on one account can be correlated without storing customer PII in logs.
const SENSITIVE = /pass|token|secret|cookie|authorization|hash/i;
const ALLOWED_DETAIL_TYPES = new Set(['string', 'number', 'boolean']);

const hashId = (value) => crypto.createHash('sha256').update(String(value).trim().toLowerCase()).digest('hex').slice(0, 12);

function clientIp(req) {
  return (req && (req.ip || (req.socket && req.socket.remoteAddress))) || undefined;
}

function audit(event, req, details = {}) {
  if (process.env.AUDIT_LOG === 'off') return;
  const safe = {};
  for (const [k, v] of Object.entries(details)) {
    if (SENSITIVE.test(k) || v === undefined || !ALLOWED_DETAIL_TYPES.has(typeof v)) continue;
    safe[k] = typeof v === 'string' ? v.slice(0, 200) : v;
  }
  const entry = {
    ts: new Date().toISOString(),
    type: 'audit',
    event,
    actor: req && req.user ? { id: String(req.user._id || req.user.id), role: req.user.role } : undefined,
    ip: clientIp(req),
    ...safe,
  };
  try {
    console.log(JSON.stringify(entry));
  } catch {
    /* logging must never break a request */
  }
}

module.exports = { audit, hashId };
