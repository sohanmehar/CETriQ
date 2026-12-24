const User = require('../models/User');

/**
 * Verifies that the authenticated user currently holds the 'admin' role in MongoDB.
 * Re-checks the database on every request so role revocations take effect immediately.
 * Must be mounted AFTER `auth` middleware.
 */
module.exports = async function requireAdmin(req, res, next) {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const user = await User.findById(req.user.id).select('role email name');
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authenticated account not found.' });
    }

    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Administrator privileges required.' });
    }

    req.adminUser = user;
    next();
  } catch {
    return res.status(500).json({ success: false, message: 'Authorization verification failed.' });
  }
};
