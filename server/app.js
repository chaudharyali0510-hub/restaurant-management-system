const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { sanitizeInput } = require('./middleware/sanitize');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();

// Trust reverse proxy headers when deployed behind Nginx / Cloudflare / PaaS
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : Number(process.env.TRUST_PROXY) || 1);
}

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:3000', credentials: true }));

// Route-specific 10mb body parser ONLY for category image uploads; 100kb global limit everywhere else.
app.use('/api/categories/upload', express.json({ limit: '10mb' }));
app.use(express.json({ limit: '100kb' }));
app.use(sanitizeInput);

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', require('./routes/auth'));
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

app.use(notFound);
app.use(errorHandler);
module.exports = app;
