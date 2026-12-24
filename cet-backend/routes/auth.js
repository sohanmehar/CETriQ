const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const sendEmail = require('../utils/sendEmail');
const {
  isValidEmail,
  normalizeEmail,
  isValidOtp,
  isValidPassword,
  isValidPercentile,
  isValidMobile,
  isNonEmptyString,
  sanitizeUser
} = require('../utils/validators');

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many authentication attempts. Please try again in 15 minutes.'
});

const otpLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: 'Too many OTP verification attempts. Please try again in 10 minutes.'
});

function signToken(user) {
  return jwt.sign(
    { id: user._id, role: user.role || 'student' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '7d' }
  );
}

function safeOtpEquals(stored, provided) {
  if (typeof stored !== 'string' || typeof provided !== 'string') return false;
  const a = Buffer.from(stored, 'utf8');
  const b = Buffer.from(provided.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// -------------------------------------------------------------------------
// 1. SIGNUP ROUTE: Creates student account & triggers verification OTP
//    NOTE: `role` is NEVER accepted from request body (always 'student').
// -------------------------------------------------------------------------
router.post('/register', authLimiter, async (req, res) => {
  const { name, email, password } = req.body || {};

  if (!isNonEmptyString(name, 100)) {
    return res.status(400).json({ success: false, message: 'A valid name (1-100 characters) is required.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ success: false, message: 'A valid email address is required.' });
  }
  if (!isValidPassword(password)) {
    return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters.' });
  }

  const normalizedEmail = normalizeEmail(email);

  try {
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'User already exists. Please login or use a different email.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpExpires = Date.now() + 10 * 60 * 1000;

    const user = new User({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'student',
      otpCode: otp,
      otpExpires,
      isVerified: false
    });

    await user.save();

    try {
      await sendEmail({
        email: normalizedEmail,
        subject: 'MHT-CET Suite Registry Activation Key',
        otp
      });

      return res.status(201).json({ success: true, message: 'Verification OTP sent to your email mailbox.' });
    } catch (mailErr) {
      console.error('SMTP email delivery failed:', mailErr.message);
      if (process.env.NODE_ENV !== 'production') {
        console.log('[DEV ONLY] SMTP delivery failed; activation OTP generated for', normalizedEmail);
        return res.status(201).json({
          success: true,
          message: 'SMTP unavailable in development. Check backend server configuration.'
        });
      }

      return res.status(502).json({
        success: false,
        message: 'Failed to send verification email. Please try again later.'
      });
    }
  } catch {
    return res.status(500).json({ success: false, message: 'Internal registry script runtime crash.' });
  }
});

// -------------------------------------------------------------------------
// 2. VERIFY OTP ROUTE: Validates code & unlocks account space
// -------------------------------------------------------------------------
router.post('/verify-otp', otpLimiter, async (req, res) => {
  const { email, otp } = req.body || {};

  if (!isValidEmail(email)) {
    return res.status(400).json({ success: false, message: 'A valid email address is required.' });
  }
  if (!isValidOtp(otp)) {
    return res.status(400).json({ success: false, message: 'OTP must be a 6-digit numeric code.' });
  }

  try {
    const user = await User.findOne({ email: normalizeEmail(email) });
    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired activation token.' });
    }

    if (!user.otpCode || !user.otpExpires || Date.now() > user.otpExpires || !safeOtpEquals(user.otpCode, otp)) {
      return res.status(400).json({ success: false, message: 'Invalid or expired activation token.' });
    }

    user.isVerified = true;
    user.otpCode = null;
    user.otpExpires = null;
    await user.save();

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      token,
      user: sanitizeUser(user)
    });
  } catch {
    return res.status(500).json({ success: false, message: 'OTP handshake script failure.' });
  }
});

// -------------------------------------------------------------------------
// 3. LOGIN ROUTE: Email + Password session validation (students & admins)
// -------------------------------------------------------------------------
router.post('/login', authLimiter, async (req, res) => {
  const { email, password } = req.body || {};

  if (!isValidEmail(email) || typeof password !== 'string' || password.length === 0 || password.length > 128) {
    return res.status(400).json({ success: false, message: 'Valid email and password are required.' });
  }

  try {
    const user = await User.findOne({ email: normalizeEmail(email) });
    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!user.password && user.googleId) {
      return res.status(400).json({ success: false, message: 'Account registered via Google Sign-In. Please use Google Sign-In.' });
    }

    if (!user.isVerified) {
      return res.status(403).json({ success: false, message: 'Account is not verified. Complete OTP verification first.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Invalid email or password.' });
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      token,
      user: sanitizeUser(user)
    });
  } catch {
    return res.status(500).json({ success: false, message: 'System credential audit offline.' });
  }
});

// -------------------------------------------------------------------------
// 4. GOOGLE OAUTH ROUTE: Always provisions new accounts as 'student'
// -------------------------------------------------------------------------
router.post('/google', authLimiter, async (req, res) => {
  const { idToken } = req.body || {};
  if (!isNonEmptyString(idToken, 4096)) {
    return res.status(400).json({ success: false, message: 'A valid Google ID token is required.' });
  }

  try {
    const ticket = await client.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();
    const { sub: googleId, email, name, picture: avatar, email_verified: emailVerified } = payload;

    if (!email || !emailVerified) {
      return res.status(400).json({ success: false, message: 'Google account email must be verified.' });
    }

    const normalizedEmail = normalizeEmail(email);
    let user = await User.findOne({ email: normalizedEmail });

    if (user) {
      if (!user.googleId) {
        user.googleId = googleId;
        if (!user.avatar && avatar) user.avatar = avatar;
        await user.save();
      }
    } else {
      user = new User({
        name: name || normalizedEmail.split('@')[0],
        email: normalizedEmail,
        avatar,
        googleId,
        role: 'student',
        isVerified: true
      });
      await user.save();
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    console.error('Google verify token failure:', err.message);
    return res.status(400).json({ success: false, message: 'Google identification token rejected.' });
  }
});

// -------------------------------------------------------------------------
// 5. PROFILE ONBOARDING LAYER: Protected by JWT; never modifies `role`
// -------------------------------------------------------------------------
router.put('/onboard-profile', auth, async (req, res) => {
  const { mobileNumber, district, percentile, category } = req.body || {};

  if (mobileNumber !== undefined && mobileNumber !== null && mobileNumber !== '' && !isValidMobile(String(mobileNumber))) {
    return res.status(400).json({ success: false, message: 'Mobile number must be a valid 10-digit number.' });
  }
  if (!isNonEmptyString(district, 100)) {
    return res.status(400).json({ success: false, message: 'A valid district is required.' });
  }
  if (!isValidPercentile(percentile)) {
    return res.status(400).json({ success: false, message: 'Percentile must be a valid number between 0 and 100.' });
  }
  if (!isNonEmptyString(category, 50)) {
    return res.status(400).json({ success: false, message: 'A valid category is required.' });
  }

  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Authenticated user not found.' });
    }

    user.mobileNumber = mobileNumber ? String(mobileNumber).trim() : user.mobileNumber;
    user.district = district.trim();
    user.percentile = Number(percentile);
    user.category = category.trim().toUpperCase();
    user.isOnboarded = true;

    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Onboarding matrix successfully locked!',
      user: sanitizeUser(user)
    });
  } catch (err) {
    console.error('Onboarding endpoint failure:', err.message);
    return res.status(500).json({ success: false, message: 'Onboarding pipeline processing crash.' });
  }
});

module.exports = router;
