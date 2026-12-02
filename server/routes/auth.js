const router = require('express').Router();
const jwt = require('jsonwebtoken');
const { make: makeLimiter } = require('../middleware/rateLimiters');
const { audit, hashId } = require('../utils/audit');
const User = require('../models/User');
const { upsertCustomer } = require('../utils/services');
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
    clearFailedLogin(normalized);
    const token = sign(user);
    setAuthCookie(res, token);
    audit('auth.login.success', req, { userId: String(user._id), role: user.role });
    res.json({ token, user });
  } catch (e) {
    next(e);
  }
});

// Public customer signup — always assigns role 'customer'.
router.post('/signup', signupLimiter, async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body;
    if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Name is required');
    if (typeof phone !== 'string' || !/^[+\d][\d\s-]{6,18}$/.test(phone.trim())) throw new HttpError(400, 'Valid phone number is required');
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required');
    if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
      throw new HttpError(400, 'Password must be between 8 and 72 characters');
    }
    const user = await User.create({ name: name.trim(), email: email.trim(), password, phone: phone.trim(), role: 'customer' });
    await upsertCustomer({ name: user.name, phone: user.phone });
    const token = sign(user);
    setAuthCookie(res, token);
    audit('auth.signup', req, { userId: String(user._id), role: 'customer' });
    res.status(201).json({ token, user });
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
