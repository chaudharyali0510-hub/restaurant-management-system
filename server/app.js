const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { sanitizeInput } = require('./middleware/sanitize');
const { notFound, errorHandler } = require('./middleware/error');
const { globalLimiter, uploadLimiter } = require('./middleware/rateLimiters');
const { parseOrigins, corsOptions, enforceHttps } = require('./middleware/security');

const app = express();
const isProd = process.env.NODE_ENV === 'production';

// Trust reverse proxy headers when deployed behind Nginx / Cloudflare / PaaS.
// TRUST_PROXY = number of proxy hops in front of the app (1 for Render/Railway/Heroku/Fly/Nginx; 2 for Cloudflare + Nginx).
// It is REQUIRED in production (see server.js) so req.ip, req.secure and rate limits reflect the real client.
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : Number(process.env.TRUST_PROXY) || 1);
}
app.disable('x-powered-by');

// HTTPS: in production, plain-HTTP requests are redirected/rejected (TLS is terminated by the reverse proxy).
// HSTS is only sent when HTTPS is guaranteed (production, or ENFORCE_HTTPS=true).
const httpsGuaranteed = isProd ? process.env.ENFORCE_HTTPS !== 'false' : process.env.ENFORCE_HTTPS === 'true';
if (httpsGuaranteed) app.use(enforceHttps);

app.use(
  helmet({
    // This process serves JSON and static images only; deny everything else and forbid framing.
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
    // Uploaded images are embedded by the separately hosted frontend.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: httpsGuaranteed ? { maxAge: 31536000, includeSubDomains: true, preload: false } : false,
  })
);
app.use(cors(corsOptions(parseOrigins(process.env.CLIENT_URL || 'http://localhost:3000'))));

// API responses can contain personal data: never cache them in shared caches / browser history.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Baseline limiter first, so abusive clients are throttled before any body is parsed.
app.use('/api', globalLimiter);

// Route-specific 10mb body parser ONLY for image uploads (rate-limited first); 100kb everywhere else.
app.use('/api/categories/upload', uploadLimiter, express.json({ limit: '10mb' }));
app.use('/api/menu/upload', uploadLimiter, express.json({ limit: '10mb' }));
app.use(express.json({ limit: '100kb' }));
app.use(sanitizeInput);

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/profile', require('./routes/profile'));
app.use('/api/users', require('./routes/users'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/menu', require('./routes/menu'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/tables', require('./routes/tables'));
app.use('/api/kitchen', require('./routes/kitchen'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/employees', require('./routes/employees'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/riders', require('./routes/riders'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/chatwoot', require('./routes/chatwoot'));
app.use('/api/whatsapp', require('./routes/whatsapp'));

app.use(notFound);
app.use(errorHandler);
module.exports = app;
