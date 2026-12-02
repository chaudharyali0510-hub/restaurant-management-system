const { parseOrigins } = require('./middleware/security');

const WEAK_SECRETS = new Set(['yourSecretHere', 'change-me-to-a-long-random-string', 'secret', 'test-secret']);

// Returns a list of configuration problems. Production is strict; development stays convenient.
function validateEnv(env = process.env) {
  const errors = [];
  const isProd = env.NODE_ENV === 'production';

  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || WEAK_SECRETS.has(env.JWT_SECRET)) {
    errors.push('JWT_SECRET must be set to a strong random string of at least 32 characters');
  }
  if (!env.MONGODB_URI) errors.push('MONGODB_URI must be set');

  if (isProd) {
    const uri = env.MONGODB_URI || '';
    if (/^mongodb(\+srv)?:\/\/([^/@]*@)?(localhost|127\.0\.0\.1|\[::1\])([:/?]|$)/i.test(uri)) {
      errors.push('MONGODB_URI must not point to localhost in production');
    }
    if (uri && !/^mongodb(\+srv)?:\/\/[^/@\s]+:[^/@\s]+@/i.test(uri)) {
      errors.push('MONGODB_URI must include database credentials (username:password) in production');
    }
    if (uri && /^mongodb:\/\//i.test(uri) && !/[?&]tls=true|[?&]ssl=true/i.test(uri)) {
      errors.push('MONGODB_URI (mongodb://) must enable TLS (tls=true) in production; mongodb+srv:// enables it by default');
    }
    const origins = parseOrigins(env.CLIENT_URL);
    if (origins.length === 0) errors.push('CLIENT_URL must list the trusted frontend origin(s) in production');
    if (origins.some((o) => !/^https:\/\//i.test(o))) errors.push('CLIENT_URL origins must use https:// in production');
    if (!env.TRUST_PROXY) errors.push('TRUST_PROXY (number of reverse-proxy hops, e.g. 1) must be set in production');
    if (env.N8N_WEBHOOK_URL && (!env.N8N_WEBHOOK_SECRET || env.N8N_WEBHOOK_SECRET.length < 32)) {
      errors.push('N8N_WEBHOOK_SECRET (min 32 chars) is required when N8N_WEBHOOK_URL is set');
    }
  }
  return errors;
}

module.exports = { validateEnv };
