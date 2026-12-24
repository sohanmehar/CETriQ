const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const OTP_REGEX = /^\d{6}$/;
const MOBILE_REGEX = /^\d{10}$/;

function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 254 && EMAIL_REGEX.test(email.trim());
}

function normalizeEmail(email) {
  return String(email).trim().toLowerCase();
}

function isValidOtp(otp) {
  return typeof otp === 'string' && OTP_REGEX.test(otp.trim());
}

function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 6 && password.length <= 128;
}

function isValidPercentile(value) {
  if (value === null || value === undefined || value === '') return false;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 && num <= 100;
}

function isValidMobile(mobile) {
  return typeof mobile === 'string' && MOBILE_REGEX.test(mobile.trim());
}

function isNonEmptyString(value, maxLen = 200) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLen;
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    avatar: user.avatar || undefined,
    role: user.role || 'student',
    mobileNumber: user.mobileNumber || undefined,
    district: user.district || undefined,
    percentile: user.percentile ?? null,
    category: user.category || 'GOPENS',
    isOnboarded: Boolean(user.isOnboarded)
  };
}

module.exports = {
  isValidEmail,
  normalizeEmail,
  isValidOtp,
  isValidPassword,
  isValidPercentile,
  isValidMobile,
  isNonEmptyString,
  escapeRegex,
  sanitizeUser
};
