/**
 * One-time CLI script to safely provision or promote the first administrator account.
 * NEVER hardcode credentials in this file or commit them to source control.
 *
 * Usage:
 *   ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=StrongPassword! ADMIN_NAME="CETriQ Admin" node scripts/createAdmin.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { isValidEmail, normalizeEmail } = require('../utils/validators');
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

async function provisionAdmin() {
  const mongoUri = process.env.MONGO_URI;
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME || 'CETriQ Administrator';

  if (!mongoUri) {
    console.error('Error: MONGO_URI is required.');
    process.exit(1);
  }
  if (!isValidEmail(adminEmail)) {
    console.error('Error: Valid ADMIN_EMAIL environment variable is required.');
    process.exit(1);
  }
  if (typeof adminPassword !== 'string' || adminPassword.length < 10) {
    console.error('Error: ADMIN_PASSWORD must be at least 10 characters long.');
    process.exit(1);
  }

  try {
    await mongoose.connect(mongoUri);
    const email = normalizeEmail(adminEmail);
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(adminPassword, salt);

    let user = await User.findOne({ email });
    if (user) {
      if (user.role !== 'admin') {
        console.log(`Promoting existing account to admin role (preserving existing profile data): ${email}`);
      } else {
        console.log(`Updating password for existing admin account: ${email}`);
      }
      user.role = 'admin';
      user.password = hashedPassword;
      user.isVerified = true;
      await user.save();
    } else {
      user = new User({
        name: adminName.trim(),
        email,
        password: hashedPassword,
        role: 'admin',
        isVerified: true,
        isOnboarded: true
      });
      await user.save();
      console.log(`Created new admin account: ${email}`);
    }
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

provisionAdmin().catch((err) => {
  console.error('Admin provisioning failed:', err.message);
  process.exit(1);
});
