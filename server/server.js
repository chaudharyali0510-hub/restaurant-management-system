require('dotenv').config();
const mongoose = require('mongoose');
const { validateEnv } = require('./config');

// Fail fast (before the app or DB are touched) on missing/insecure configuration.
const problems = validateEnv();
if (problems.length) {
  console.error('FATAL: invalid server configuration:');
  problems.forEach((p) => console.error(` - ${p}`));
  process.exit(1);
}

const app = require('./app');
const PORT = process.env.PORT || 5000;

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason && reason.name ? reason.name : 'unknown');
});

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('MongoDB connected');
    app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
  })
  .catch((err) => {
    // Do not print the full error: driver messages can include connection-string details.
    console.error('MongoDB connection error:', err.name);
    process.exit(1);
  });
