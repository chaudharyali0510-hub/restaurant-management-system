const router = require('express').Router();
const Customer = require('../models/Customer');
const Order = require('../models/Order');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

router.use(protect, authorize('manager', 'cashier'));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function withStats(customers) {
  const phones = customers.map((c) => c.phone);
  const [stats, users] = await Promise.all([
    Order.aggregate([
      { $match: { 'customer.phone': { $in: phones }, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$customer.phone', orders: { $sum: 1 }, totalSpent: { $sum: '$total' }, lastOrderAt: { $max: '$createdAt' } } },
    ]),
    User.find({ phone: { $in: phones }, role: 'customer' }).select('phone isActive deactivatedAt email'),
  ]);
  const by = Object.fromEntries(stats.map((s) => [s._id, s]));
  const userByPhone = Object.fromEntries(users.map((u) => [u.phone, u]));
  return customers.map((c) => {
    const linked = userByPhone[c.phone];
    return {
      ...c.toObject(),
      orders: by[c.phone]?.orders || 0,
      totalSpent: by[c.phone]?.totalSpent || 0,
      lastOrderAt: by[c.phone]?.lastOrderAt || null,
      accountStatus: linked ? (linked.isActive ? 'active' : 'deactivated') : 'guest',
      deactivatedAt: linked && !linked.isActive ? linked.deactivatedAt : null,
    };
  });
}

router.get('/', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.q) {
      const re = new RegExp(esc(String(req.query.q)), 'i');
      filter.$or = [{ name: re }, { phone: re }];
    }
    res.json(await withStats(await Customer.find(filter).sort('-updatedAt').limit(200)));
  } catch (e) {
    next(e);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const c = await Customer.findById(req.params.id);
    if (!c) throw new HttpError(404, 'Customer not found');
    const [withStat] = await withStats([c]);
    const orders = await Order.find({ 'customer.phone': c.phone }).sort('-createdAt').limit(50).select('reference status total orderType source createdAt');
    res.json({ ...withStat, history: orders });
  } catch (e) {
    next(e);
  }
});

router.put('/:id', authorize('manager'), async (req, res, next) => {
  try {
    const c = await Customer.findByIdAndUpdate(req.params.id, { name: req.body.name }, { returnDocument: 'after', omitUndefined: true });
    if (!c) throw new HttpError(404, 'Customer not found');
    res.json(c);
  } catch (e) {
    next(e);
  }
});

module.exports = router;

