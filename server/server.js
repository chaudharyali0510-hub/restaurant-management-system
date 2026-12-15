require('dotenv').config();
const dns = require('dns');
const http = require('http');
const mongoose = require('mongoose');
const { validateEnv } = require('./config');

// Mobile hotspots / ISP DNS servers often drop SRV queries needed by mongodb+srv:// URIs.
if (/^mongodb\+srv:\/\//i.test(process.env.MONGODB_URI || '')) {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {
    // ignore if environment restricts changing DNS resolvers
  }
}

// Fail fast (before the app or DB are touched) on missing/insecure configuration.
const problems = validateEnv();
if (problems.length) {
  console.error('FATAL: invalid server configuration:');
  problems.forEach((p) => console.error(` - ${p}`));
  process.exit(1);
}

const app = require('./app');
const { initRealtime } = require('./services/realtime');
const PORT = process.env.PORT || 5000;

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason && reason.name ? reason.name : 'unknown');
});

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('MongoDB connected');
    const server = http.createServer(app);
    initRealtime(server);
    server.listen(PORT, () => console.log(`Server listening on ${PORT} (Socket.io enabled)`));
  })
  .catch((err) => {
    // Do not print the full error: driver messages can include connection-string details.
    console.error('MongoDB connection error:', err.name);
    process.exit(1);
  });
