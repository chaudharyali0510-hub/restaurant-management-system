require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./app');

const PORT = process.env.PORT || 5000;
const WEAK_SECRETS = new Set(['yourSecretHere', 'change-me-to-a-long-random-string', 'secret', 'test-secret']);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || WEAK_SECRETS.has(process.env.JWT_SECRET)) {
  console.error('FATAL: JWT_SECRET must be set to a strong random string of at least 32 characters in server/.env');
  process.exit(1);
}

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('MongoDB connected');
    app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    process.exit(1);
  });
