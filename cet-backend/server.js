const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();

const authRoutes = require('./routes/auth');
const preferenceRoutes = require('./routes/preference');
const predictorRoutes = require('./routes/predictor');
const adminRoutes = require('./routes/admin');
const { createRateLimiter } = require('./middleware/rateLimit');
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const app = express();

// Trust proxy configuration (explicit opt-in for reverse proxies like Render/Nginx)
// Leave unset locally so spoofed X-Forwarded-For headers cannot bypass rate limiting.
if (process.env.TRUST_PROXY !== undefined && process.env.TRUST_PROXY !== '') {
  const rawTrust = process.env.TRUST_PROXY.trim();
  const parsedTrust = Number.isInteger(Number(rawTrust))
    ? Number(rawTrust)
    : rawTrust === 'true'
      ? true
      : rawTrust === 'false'
        ? false
        : rawTrust;
  app.set('trust proxy', parsedTrust);
}

// Startup configuration checks
if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('FATAL: JWT_SECRET environment variable is required in production.');
    process.exit(1);
  } else {
    console.warn('⚠️ JWT_SECRET is not set. Auth endpoints will fail until configured.');
  }
}

// Security headers (minimal baseline without extra dependencies)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// CORS Configuration
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
  : null;

if (!allowedOrigins && process.env.NODE_ENV !== 'test') {
  console.warn('⚠️ ALLOWED_ORIGINS not set; CORS is currently open to all origins.');
}

app.use(cors(allowedOrigins ? { origin: allowedOrigins, credentials: true } : undefined));
app.use(express.json({ limit: '1mb' }));

// Global API rate limiter baseline
app.use('/api', createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: 'API rate limit exceeded. Please try again shortly.'
}));

// Health Check
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', dbState: mongoose.connection.readyState });
});

// Routes Configuration
app.use('/api', predictorRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/preferences', preferenceRoutes);
app.use('/api/admin', adminRoutes);

// 404 Handler for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'API endpoint not found.' });
});

// Global Error Handler (never leaks stack traces to clients)
app.use((err, req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Malformed JSON request body.' });
  }
  console.error('Unhandled server error:', err.message);
  return res.status(500).json({ success: false, message: 'Internal server error.' });
});

if (require.main === module) {
  if (!process.env.MONGO_URI) {
    console.error('FATAL: MONGO_URI environment variable is missing.');
    process.exit(1);
  }

  mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('🔌 Connected to MongoDB Atlas Cloud Cluster Success!'))
    .catch((err) => console.error('❌ Database Connection Error:', err.message));

  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`🚀 Server running smoothly on port ${PORT}`));
}

app.get('/', (req, res) => {
  res.json({ status: 'OK', service: 'CETriQ API is running' });
});

module.exports = app;
