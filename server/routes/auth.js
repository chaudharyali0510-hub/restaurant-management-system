const crypto = require('crypto');
const router = require('express').Router();
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { make: makeLimiter } = require('../middleware/rateLimiters');
const { audit, hashId } = require('../utils/audit');
const User = require('../models/User');
const { upsertCustomer } = require('../utils/services');
const mailer = require('../services/mailer');
const { protect, authorize, COOKIE_NAME } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const loginLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  skipSuccessfulRequests: true,
  message: 'Too many failed attempts from this IP, try again later',
});

const signupLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: 'Too many signup attempts, try again later',
});

// Progressive per-account cooldown (stops online guessing without permanent lockout DoS).
const failedAttempts = new Map(); // email -> { count, nextAllowedAt }
const MAX_FREE_ATTEMPTS = 5;
const MAX_COOLDOWN_MS = 5 * 60 * 1000;

function checkAccountCooldown(email) {
  const entry = failedAttempts.get(email);
  if (!entry) return;
  if (entry.nextAllowedAt && Date.now() < entry.nextAllowedAt) {
    const secs = Math.ceil((entry.nextAllowedAt - Date.now()) / 1000);
    throw new HttpError(429, `Too many failed login attempts for this account. Try again in ${secs}s`);
  }
}

function recordFailedLogin(email) {
  const entry = failedAttempts.get(email) || { count: 0, nextAllowedAt: 0 };
  entry.count += 1;
  if (entry.count >= MAX_FREE_ATTEMPTS) {
    const step = entry.count - MAX_FREE_ATTEMPTS;
    const delay = Math.min(MAX_COOLDOWN_MS, 30 * 1000 * Math.pow(2, step));
    entry.nextAllowedAt = Date.now() + delay;
  }
  failedAttempts.set(email, entry);
  // Cap memory growth in long-running processes
  if (failedAttempts.size > 5000) {
    const firstKey = failedAttempts.keys().next().value;
    failedAttempts.delete(firstKey);
  }
}

function clearFailedLogin(email) {
  failedAttempts.delete(email);
}

const sign = (user) =>
  jwt.sign(
    { id: user._id, role: user.role, tv: user.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES || '8h' }
  );

function setAuthCookie(res, token) {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'strict' : 'lax',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });
}

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'Email and password required');
    if (password.length > 72) throw new HttpError(400, 'Invalid credentials');
    const normalized = email.trim().toLowerCase();
    try {
      checkAccountCooldown(normalized);
    } catch (e) {
      audit('auth.login.blocked_cooldown', req, { account: hashId(normalized) });
      throw e;
    }

    const user = await User.findOne({ email: normalized }).select('+password');
    if (!user || !user.isActive || !(await user.matches(password))) {
      recordFailedLogin(normalized);
      audit('auth.login.failed', req, { account: hashId(normalized) });
      throw new HttpError(401, 'Invalid credentials');
    }
    if (user.isEmailVerified === false) {
      return res.status(403).json({
        message: 'Please verify your email with the 6-digit OTP first.',
        requiresVerification: true,
        email: user.email,
      });
    }
    clearFailedLogin(normalized);
    const token = sign(user);
    setAuthCookie(res, token);
    audit('auth.login.success', req, { userId: String(user._id), role: user.role });
    res.json({ token, user });
  } catch (e) {
    next(e);
  }
});

// Default Google ID-token verifier (overridable in automated tests).
let googleVerifier = async (idToken, clientId) => {
  const client = new OAuth2Client(clientId);
  const ticket = await client.verifyIdToken({ idToken, audience: clientId });
  return ticket.getPayload();
};

// Continue with Google (customer sign-in / auto-signup using verified Google ID token).
router.post('/google', loginLimiter, async (req, res, next) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) throw new HttpError(503, 'Google sign-in is not configured on the server');

    const { credential } = req.body || {};
    if (typeof credential !== 'string' || !credential.trim()) {
      throw new HttpError(400, 'Google credential is required');
    }

    let payload;
    try {
      payload = await googleVerifier(credential.trim(), clientId);
    } catch {
      audit('auth.google.invalid_token', req, {});
      throw new HttpError(401, 'Invalid or expired Google sign-in token');
    }

    const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const googleId = typeof payload?.sub === 'string' ? payload.sub.trim() : '';
    if (!email || !googleId || payload.email_verified !== true) {
      throw new HttpError(401, 'Google account must have a verified email address');
    }

    let user = await User.findOne({ $or: [{ googleId }, { email }] });
    let isNewUser = false;

    if (user) {
      if (!user.isActive) {
        audit('auth.google.inactive', req, { userId: String(user._id) });
        throw new HttpError(401, 'Account is disabled');
      }
      if (user.role !== 'customer') {
        audit('auth.google.staff_blocked', req, { userId: String(user._id), role: user.role });
        throw new HttpError(403, 'Staff accounts must sign in with email and password');
      }
      if (!user.googleId) {
        user.googleId = googleId;
        await user.save();
      }
    } else {
      const displayName = (typeof payload.name === 'string' && payload.name.trim()) || email.split('@')[0];
      user = await User.create({
        name: displayName.slice(0, 80),
        email,
        role: 'customer',
        authProvider: 'google',
        googleId,
      });
      isNewUser = true;
    }

    clearFailedLogin(email);
    const token = sign(user);
    setAuthCookie(res, token);
    audit(isNewUser ? 'auth.google.signup' : 'auth.google.login', req, { userId: String(user._id), role: user.role });
    res.status(isNewUser ? 201 : 200).json({ token, user });
  } catch (e) {
    next(e);
  }
});

// Public customer signup — always assigns role 'customer' and requires 6-digit email OTP verification.
router.post('/signup', signupLimiter, async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body;
    if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Name is required');
    if (typeof phone !== 'string' || !/^[+\d][\d\s-]{6,18}$/.test(phone.trim())) throw new HttpError(400, 'Valid phone number is required');
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required');
    if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
      throw new HttpError(400, 'Password must be between 8 and 72 characters');
    }

    const normalized = email.trim().toLowerCase();
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    let user = await User.findOne({ email: normalized });
    if (user) {
      if (user.isEmailVerified !== false) {
        throw new HttpError(409, 'An account with this email already exists. Please log in.');
      }
      // Refresh unverified pending signup so the customer can retry cleanly.
      user.name = name.trim();
      user.phone = phone.trim();
      user.password = password;
      user.emailOtpHash = otpHash;
      user.emailOtpExpiresAt = otpExpiresAt;
      await user.save();
    } else {
      user = await User.create({
        name: name.trim(),
        email: normalized,
        password,
        phone: phone.trim(),
        role: 'customer',
        isEmailVerified: false,
        emailOtpHash: otpHash,
        emailOtpExpiresAt: otpExpiresAt,
      });
    }

    let mailResult = { sent: false };
    try {
      mailResult = await mailer.sendSignupOtpEmail({ to: normalized, name: user.name, code: otp });
    } catch (mailErr) {
      console.error('[mailer] Failed to send signup OTP email:', mailErr.message);
      throw new HttpError(502, 'Could not send verification email. Please check Gmail SMTP settings and try again.');
    }

    audit('auth.signup.otp_sent', req, { userId: String(user._id), sent: mailResult.sent });

    if (!mailResult.sent && process.env.NODE_ENV !== 'production') {
      console.info(`[auth] Signup OTP for ${normalized}: ${otp}`);
      return res.status(201).json({
        requiresVerification: true,
        email: normalized,
        message: 'SMTP is not configured yet — use the local dev OTP shown below to verify.',
        devOtp: otp,
      });
    }

    res.status(201).json({
      requiresVerification: true,
      email: normalized,
      message: `We sent a 6-digit verification code to ${normalized}. Please check your inbox (and spam folder).`,
    });
  } catch (e) {
    next(e);
  }
});

// Verify 6-digit signup OTP and log the customer in.
router.post('/verify-email', loginLimiter, async (req, res, next) => {
  try {
    const { email, otp } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required');
    if (typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) throw new HttpError(400, 'Enter the 6-digit verification code');

    const normalized = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalized }).select('+emailOtpHash +emailOtpExpiresAt');
    if (!user || !user.isActive) throw new HttpError(400, 'Invalid or expired verification code');

    if (user.isEmailVerified !== false) {
      throw new HttpError(400, 'Email is already verified. Please log in.');
    }
    if (!user.emailOtpHash || !user.emailOtpExpiresAt || new Date(user.emailOtpExpiresAt).getTime() < Date.now()) {
      throw new HttpError(400, 'Verification code has expired. Please request a new code.');
    }

    const expected = Buffer.from(user.emailOtpHash, 'hex');
    const provided = crypto.createHash('sha256').update(otp.trim()).digest();
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      throw new HttpError(400, 'Invalid verification code');
    }

    user.isEmailVerified = true;
    user.emailOtpHash = null;
    user.emailOtpExpiresAt = null;
    await user.save();

    if (user.phone) {
      await upsertCustomer({ name: user.name, phone: user.phone }).catch(() => {});
    }

    const token = sign(user);
    setAuthCookie(res, token);
    audit('auth.signup.verified', req, { userId: String(user._id), role: user.role });
    res.json({ token, user });
  } catch (e) {
    next(e);
  }
});

// Resend a fresh 6-digit signup OTP for an unverified email.
router.post('/resend-otp', signupLimiter, async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required');

    const normalized = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalized });
    if (!user || !user.isActive || user.isEmailVerified !== false) {
      return res.json({ message: 'If an unverified account exists for that email, a new code has been sent.' });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    user.emailOtpHash = crypto.createHash('sha256').update(otp).digest('hex');
    user.emailOtpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    let mailResult = { sent: false };
    try {
      mailResult = await mailer.sendSignupOtpEmail({ to: normalized, name: user.name, code: otp });
    } catch (mailErr) {
      console.error('[mailer] Failed to resend signup OTP:', mailErr.message);
      throw new HttpError(502, 'Could not send verification email. Please check Gmail SMTP settings.');
    }

    audit('auth.signup.otp_resent', req, { userId: String(user._id), sent: mailResult.sent });
    if (!mailResult.sent && process.env.NODE_ENV !== 'production') {
      console.info(`[auth] Resent signup OTP for ${normalized}: ${otp}`);
      return res.json({ message: 'A new verification code has been generated.', devOtp: otp });
    }
    res.json({ message: `A new 6-digit verification code has been sent to ${normalized}.` });
  } catch (e) {
    next(e);
  }
});

// Staff accounts are created by admins only.
router.post('/register', protect, authorize(), async (req, res, next) => {
  try {
    const { name, email, password, role, phone } = req.body;
    if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
      throw new HttpError(400, 'Password must be between 8 and 72 characters');
    }
    const user = await User.create({ name, email, password, role, phone });
    audit('admin.staff.created', req, { targetId: String(user._id), role: user.role });
    res.status(201).json(user);
  } catch (e) {
    next(e);
  }
});

// Forgot password: generates a 6-digit one-time reset code (15 min expiry, SHA-256 hashed).
router.post('/forgot-password', loginLimiter, async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      throw new HttpError(400, 'Please enter your email address');
    }
    const normalized = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalized });

    // Always return a generic message to prevent account enumeration.
    const genericMsg = 'If an active account exists for that email, a 6-digit reset code has been generated.';
    if (!user || !user.isActive) {
      return res.json({ message: genericMsg });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    user.resetCodeHash = crypto.createHash('sha256').update(code).digest('hex');
    user.resetCodeExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    let mailResult = { sent: false };
    try {
      mailResult = await mailer.sendPasswordResetEmail({ to: normalized, name: user.name, code });
    } catch (mailErr) {
      console.error('[mailer] Failed to send password reset email:', mailErr.message);
    }

    audit('auth.password.reset_requested', req, { userId: String(user._id), sent: mailResult.sent });
    if (!mailResult.sent && process.env.NODE_ENV !== 'production') {
      console.info(`[auth] Password reset code for ${normalized}: ${code}`);
      return res.json({ message: genericMsg, devResetCode: code });
    }
    res.json({ message: genericMsg });
  } catch (e) {
    next(e);
  }
});

// Reset password using email + 6-digit code
router.post('/reset-password', loginLimiter, async (req, res, next) => {
  try {
    const { email, code, newPassword } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required');
    if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) throw new HttpError(400, 'Enter the 6-digit reset code');
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 72) {
      throw new HttpError(400, 'New password must be between 8 and 72 characters');
    }

    const normalized = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalized }).select('+resetCodeHash +resetCodeExpiresAt');
    if (!user || !user.isActive || !user.resetCodeHash || !user.resetCodeExpiresAt) {
      throw new HttpError(400, 'Invalid or expired reset code');
    }
    if (new Date(user.resetCodeExpiresAt).getTime() < Date.now()) {
      throw new HttpError(400, 'Reset code has expired. Please request a new one.');
    }

    const expected = Buffer.from(user.resetCodeHash, 'hex');
    const provided = crypto.createHash('sha256').update(code.trim()).digest();
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      throw new HttpError(400, 'Invalid or expired reset code');
    }

    user.password = newPassword;
    user.resetCodeHash = null;
    user.resetCodeExpiresAt = null;
    await user.save(); // auto-hashes password & increments tokenVersion
    clearFailedLogin(normalized);
    audit('auth.password.reset_completed', req, { userId: String(user._id) });
    res.json({ message: 'Password has been reset. You can now log in with your new password.' });
  } catch (e) {
    next(e);
  }
});

// Server-side logout: revokes all active tokens for this user and clears the HttpOnly cookie.
router.post('/logout', protect, async (req, res, next) => {
  try {
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save();
    audit('auth.logout', req, {});
    res.clearCookie(COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax',
      path: '/',
    });
    res.json({ message: 'Logged out' });
  } catch (e) {
    next(e);
  }
});

router.get('/me', protect, (req, res) => res.json(req.user));

module.exports = router;
module.exports._clearFailedAttempts = () => failedAttempts.clear();
module.exports._setGoogleVerifier = (fn) => { googleVerifier = fn; };
