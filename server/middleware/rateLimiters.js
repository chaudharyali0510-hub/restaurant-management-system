const rateLimit = require('express-rate-limit');

// Central rate-limit definitions. Every limiter returns the same JSON 429 shape and sends standard
// RateLimit-* / Retry-After headers. Client IPs come from Express "trust proxy" (see TRUST_PROXY in app.js),
// so limits apply per real client when behind a reverse proxy.
const num = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

function make({ windowMs, limit, message, ...rest }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ message }),
    ...rest,
  });
}

// Baseline for the whole API. Generous so shared restaurant Wi-Fi (POS + kitchen screens polling) is never throttled.
const globalLimiter = make({
  windowMs: 60 * 1000,
  limit: num('RATE_LIMIT_GLOBAL_PER_MIN', 600),
  message: 'Too many requests, please slow down',
  skip: (req) => req.path === '/health',
});

// Anonymous, unauthenticated lookups (order reference enumeration / scraping).
const trackLimiter = make({
  windowMs: 15 * 60 * 1000,
  limit: num('RATE_LIMIT_TRACK_PER_15MIN', 60),
  message: 'Too many tracking requests, try again later',
});

// Public catalogue reads (cheap, but unauthenticated).
const publicReadLimiter = make({
  windowMs: 60 * 1000,
  limit: num('RATE_LIMIT_PUBLIC_PER_MIN', 120),
  message: 'Too many requests, please slow down',
});

// Image uploads: mounted before the large-body JSON parser (see app.js), so it also throttles unauthenticated floods.
const uploadLimiter = make({
  windowMs: 15 * 60 * 1000,
  limit: num('RATE_LIMIT_UPLOAD_PER_15MIN', 20),
  message: 'Too many image uploads, try again later',
  skip: (req) => req.method !== 'POST',
});

// Expensive AI/analytics endpoint (manager only, still bounded).
const aiLimiter = make({
  windowMs: 60 * 1000,
  limit: num('RATE_LIMIT_AI_PER_MIN', 20),
  message: 'Too many assistant requests, try again shortly',
});

// Heavy report aggregation queries.
const reportLimiter = make({
  windowMs: 60 * 1000,
  limit: num('RATE_LIMIT_REPORTS_PER_MIN', 60),
  message: 'Too many report requests, try again shortly',
});

// Public customer chatbot: each message may call the paid Gemini API, so keep it tight per client IP.
const chatLimiter = make({
  windowMs: 60 * 1000,
  limit: num('RATE_LIMIT_CHAT_PER_MIN', 12),
  message: 'You are sending messages too quickly. Please wait a moment and try again.',
});

// Chatwoot Agent Bot webhook: comes from a single Chatwoot host IP for all customers, so allow higher burst.
const chatwootLimiter = make({
  windowMs: 60 * 1000,
  limit: num('RATE_LIMIT_CHATWOOT_PER_MIN', 60),
  message: 'Too many Chatwoot webhook requests, please slow down.',
});

module.exports = { make, globalLimiter, trackLimiter, publicReadLimiter, uploadLimiter, aiLimiter, reportLimiter, chatLimiter, chatwootLimiter };
