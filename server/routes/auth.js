const router = require('express').Router();
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { upsertCustomer } = require('../utils/services');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, message: { message: 'Too many attempts, try later' } });
const sign = (user) => jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES || '8h' });

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'Email and password required');
    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user || !user.isActive || !(await user.matches(password))) throw new HttpError(401, 'Invalid credentials');
    res.json({ token: sign(user), user });
  } catch (e) {
    next(e);
  }
});

// Public customer signup — always assigns role 'customer'.
router.post('/signup', loginLimiter, async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body;
    if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Name is required');
    if (typeof phone !== 'string' || !/^[+\d][\d\s-]{6,18}$/.test(phone.trim())) throw new HttpError(400, 'Valid phone number is required');
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required');
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    const user = await User.create({ name: name.trim(), email: email.trim(), password, phone: phone.trim(), role: 'customer' });
    await upsertCustomer({ name: user.name, phone: user.phone });
    res.status(201).json({ token: sign(user), user });
  } catch (e) {
    next(e);
  }
});

// Staff accounts are created by admins only.
router.post('/register', protect, authorize(), async (req, res, next) => {
  try {
    const { name, email, password, role, phone } = req.body;
    const user = await User.create({ name, email, password, role, phone });
    res.status(201).json(user);
  } catch (e) {
    next(e);
  }
});

router.get('/me', protect, (req, res) => res.json(req.user));

module.exports = router;
