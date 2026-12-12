const router = require('express').Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Order = require('../models/Order');
const Customer = require('../models/Customer');
const { protect, COOKIE_NAME } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { upsertCustomer } = require('../utils/services');
const { audit } = require('../utils/audit');

const MAX_SAVED_ADDRESSES = 10;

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

function clearAuthCookie(res) {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'strict' : 'lax',
    path: '/',
  });
}

router.use(protect);

// GET /api/profile — returns current user profile + savedAddresses + hasPassword flag
router.get('/', async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+password');
    if (!user) throw new HttpError(404, 'User not found');
    const obj = user.toJSON();
    res.json({ ...obj, hasPassword: Boolean(user.password) });
  } catch (e) {
    next(e);
  }
});

// PUT /api/profile — update name / phone
router.put('/', async (req, res, next) => {
  try {
    const { name, phone } = req.body || {};
    const user = await User.findById(req.user._id).select('+password');
    if (!user) throw new HttpError(404, 'User not found');

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
        throw new HttpError(400, 'Name must be between 1 and 80 characters');
      }
      user.name = name.trim();
    }
    if (phone !== undefined) {
      const clean = String(phone || '').trim();
      if (clean && !/^[+\d][\d\s-]{6,18}$/.test(clean)) {
        throw new HttpError(400, 'Invalid phone number format');
      }
      user.phone = clean;
    }

    await user.save();
    if (user.role === 'customer' && user.phone) {
      await upsertCustomer({ name: user.name, phone: user.phone }).catch(() => {});
    }
    const obj = user.toJSON();
    res.json({ ...obj, hasPassword: Boolean(user.password) });
  } catch (e) {
    next(e);
  }
});

// GET /api/profile/orders — previous order history for the logged-in user
router.get('/orders', async (req, res, next) => {
  try {
    const clauses = [{ createdBy: req.user._id }];
    if (req.user.phone && req.user.phone.trim()) {
      clauses.push({ 'customer.phone': req.user.phone.trim() });
    }
    const orders = await Order.find({ $or: clauses })
      .sort('-createdAt')
      .limit(100)
      .select('reference source orderType status deliveryStatus customer items subtotal deliveryFee taxRate taxAmount total payment createdAt');
    res.json(orders);
  } catch (e) {
    next(e);
  }
});

// POST /api/profile/addresses — save a new delivery address
router.post('/addresses', async (req, res, next) => {
  try {
    const { label, address, phone, isDefault } = req.body || {};
    if (typeof address !== 'string' || !address.trim() || address.trim().length > 300) {
      throw new HttpError(400, 'Address is required (max 300 characters)');
    }
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    if (cleanPhone && !/^[+\d][\d\s-]{6,18}$/.test(cleanPhone)) {
      throw new HttpError(400, 'Invalid phone number format');
    }

    const user = await User.findById(req.user._id);
    if (!user) throw new HttpError(404, 'User not found');
    if ((user.savedAddresses || []).length >= MAX_SAVED_ADDRESSES) {
      throw new HttpError(400, `You can save up to ${MAX_SAVED_ADDRESSES} addresses`);
    }

    const makeDefault = Boolean(isDefault) || user.savedAddresses.length === 0;
    if (makeDefault) {
      user.savedAddresses.forEach((a) => { a.isDefault = false; });
    }

    user.savedAddresses.push({
      label: (typeof label === 'string' && label.trim() ? label.trim() : 'Home').slice(0, 40),
      address: address.trim(),
      phone: cleanPhone,
      isDefault: makeDefault,
    });
    await user.save();
    res.status(201).json(user.savedAddresses);
  } catch (e) {
    next(e);
  }
});

// PUT /api/profile/addresses/:addrId — update a saved address or set as default
router.put('/addresses/:addrId', async (req, res, next) => {
  try {
    const { label, address, phone, isDefault } = req.body || {};
    const user = await User.findById(req.user._id);
    if (!user) throw new HttpError(404, 'User not found');

    const item = user.savedAddresses.id(req.params.addrId);
    if (!item) throw new HttpError(404, 'Address not found');

    if (label !== undefined) {
      item.label = (typeof label === 'string' && label.trim() ? label.trim() : 'Home').slice(0, 40);
    }
    if (address !== undefined) {
      if (typeof address !== 'string' || !address.trim() || address.trim().length > 300) {
        throw new HttpError(400, 'Address is required (max 300 characters)');
      }
      item.address = address.trim();
    }
    if (phone !== undefined) {
      const cleanPhone = String(phone || '').trim();
      if (cleanPhone && !/^[+\d][\d\s-]{6,18}$/.test(cleanPhone)) {
        throw new HttpError(400, 'Invalid phone number format');
      }
      item.phone = cleanPhone;
    }
    if (isDefault === true) {
      user.savedAddresses.forEach((a) => { a.isDefault = false; });
      item.isDefault = true;
    }

    await user.save();
    res.json(user.savedAddresses);
  } catch (e) {
    next(e);
  }
});

// DELETE /api/profile/addresses/:addrId — remove a saved address
router.delete('/addresses/:addrId', async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) throw new HttpError(404, 'User not found');

    const item = user.savedAddresses.id(req.params.addrId);
    if (!item) throw new HttpError(404, 'Address not found');

    const wasDefault = item.isDefault;
    item.deleteOne();
    if (wasDefault && user.savedAddresses.length > 0) {
      user.savedAddresses[0].isDefault = true;
    }
    await user.save();
    res.json(user.savedAddresses);
  } catch (e) {
    next(e);
  }
});

// POST /api/profile/change-password — change existing password (or set one for Google-only accounts)
router.post('/change-password', async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 72) {
      throw new HttpError(400, 'New password must be between 8 and 72 characters');
    }

    const user = await User.findById(req.user._id).select('+password');
    if (!user) throw new HttpError(404, 'User not found');

    if (user.password) {
      if (typeof currentPassword !== 'string' || !(await user.matches(currentPassword))) {
        throw new HttpError(401, 'Current password is incorrect');
      }
    }

    user.password = newPassword;
    await user.save(); // auto-hashes password & increments tokenVersion

    // Issue a fresh JWT cookie for this session so the user stays signed in here while other sessions expire.
    const token = sign(user);
    setAuthCookie(res, token);
    audit('auth.password.changed', req, { userId: String(user._id) });
    res.json({ message: 'Password updated successfully' });
  } catch (e) {
    next(e);
  }
});

// POST /api/profile/deactivate — disables login while preserving Customer & Order records in Admin
router.post('/deactivate', async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      throw new HttpError(403, 'Admin accounts cannot be self-deactivated');
    }
    const user = await User.findById(req.user._id);
    if (!user) throw new HttpError(404, 'User not found');

    // Ensure their Customer record exists in Admin Customers before deactivating.
    if (user.role === 'customer' && user.phone) {
      await upsertCustomer({ name: user.name, phone: user.phone }).catch(() => {});
    }

    user.isActive = false;
    user.deactivatedAt = new Date();
    await user.save(); // pre-save increments tokenVersion, revoking all sessions

    clearAuthCookie(res);
    audit('auth.account.deactivated', req, { userId: String(user._id), role: user.role });
    res.json({ message: 'Your account has been deactivated. Your order history remains in restaurant records.' });
  } catch (e) {
    next(e);
  }
});

// DELETE /api/profile — permanently deletes user account & removes customer PII (anonymizes historical orders)
router.delete('/', async (req, res, next) => {
  try {
    if (req.user.role === 'admin') {
      throw new HttpError(403, 'Admin accounts cannot be self-deleted');
    }
    const { password, confirm } = req.body || {};
    if (String(confirm || '').trim().toUpperCase() !== 'DELETE') {
      throw new HttpError(400, 'Please type DELETE to confirm permanent account deletion');
    }

    const user = await User.findById(req.user._id).select('+password');
    if (!user) throw new HttpError(404, 'User not found');

    if (user.password) {
      if (typeof password !== 'string' || !(await user.matches(password))) {
        throw new HttpError(401, 'Password is incorrect');
      }
    }

    const userId = user._id;
    const phone = (user.phone || '').trim();

    if (phone) {
      await Customer.deleteOne({ phone }).catch(() => {});
    }
    // Preserve order totals for restaurant accounting while anonymizing personal details.
    const orderClauses = [{ createdBy: userId }];
    if (phone) orderClauses.push({ 'customer.phone': phone });
    await Order.updateMany(
      { $or: orderClauses },
      { $set: { 'customer.name': 'Deleted User', 'customer.phone': 'deleted', 'customer.address': '' }, $unset: { createdBy: 1 } }
    ).catch(() => {});

    await User.deleteOne({ _id: userId });
    clearAuthCookie(res);
    audit('auth.account.deleted', req, { userId: String(userId), role: user.role });
    res.json({ message: 'Your account has been permanently deleted.' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
