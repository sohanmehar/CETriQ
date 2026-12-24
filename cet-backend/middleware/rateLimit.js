/**
 * Zero-dependency in-memory sliding-window rate limiter middleware.
 * Suitable for single-instance deployments. For multi-instance scaling,
 * replace with a Redis-backed store (e.g., express-rate-limit + rate-limit-redis).
 */
function createRateLimiter({ windowMs, max, message, keyGenerator, maxKeys = 10_000 }) {
  const hits = new Map();

  // Periodically prune expired entries so memory stays bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) {
        hits.delete(key);
      }
    }
  }, Math.max(windowMs, 60_000));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimit(req, res, next) {
    const now = Date.now();
    const key = keyGenerator
      ? keyGenerator(req)
      : req.ip || req.socket?.remoteAddress || 'unknown';

    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      // Guard against unbounded memory growth under distributed IP floods
      if (hits.size >= maxKeys) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey !== undefined) hits.delete(oldestKey);
      }
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSeconds)));
      return res.status(429).json({
        success: false,
        message: message || 'Too many requests. Please try again later.'
      });
    }

    next();
  };
}

module.exports = { createRateLimiter };
