// Deployment-oriented security middleware: CORS allowlist and HTTPS enforcement.

// CLIENT_URL may hold several comma-separated frontend origins, e.g. "https://app.example.com,https://admin.example.com".
function parseOrigins(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => s && s !== '*' && s !== 'null');
}

// Only explicitly configured origins get CORS headers. Requests with no Origin header (curl, server-to-server,
// same-origin) are unaffected; they are still subject to authentication. Credentials are enabled, so '*' is never allowed.
function corsOptions(allowed) {
  const set = new Set(allowed);
  return {
    credentials: true,
    origin: (origin, cb) => cb(null, !origin || set.has(origin)),
  };
}

// Reject plain-HTTP API traffic when TLS is terminated by a trusted reverse proxy (req.secure honours X-Forwarded-Proto
// only because TRUST_PROXY is configured). The health endpoint is exempt so platform probes keep working.
function enforceHttps(req, res, next) {
  if (req.secure || req.path === '/api/health') return next();
  return res.status(426).json({ message: 'HTTPS is required' });
}

module.exports = { parseOrigins, corsOptions, enforceHttps };
