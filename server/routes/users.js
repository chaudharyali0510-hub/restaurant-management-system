const router = require('express').Router();
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { audit } = require('../utils/audit');

router.use(protect, authorize()); // admin only

router.get('/', async (req, res, next) => {
  try {
    res.json(await User.find().sort('name'));
  } catch (e) {
    next(e);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) throw new HttpError(404, 'User not found');
    if (user.id === req.user.id && (req.body.isActive === false || (req.body.role && req.body.role !== 'admin')))
      throw new HttpError(400, 'You cannot deactivate or demote yourself');
    const before = { role: user.role, isActive: user.isActive };
    ['name', 'phone', 'role', 'isActive', 'password'].forEach((k) => {
      if (req.body[k] !== undefined) user[k] = req.body[k];
    });
    await user.save();
    if (req.body.password !== undefined) audit('admin.user.password_changed', req, { targetId: String(user._id) });
    if (user.role !== before.role) audit('admin.user.role_changed', req, { targetId: String(user._id), from: before.role, to: user.role });
    if (before.isActive && !user.isActive) audit('admin.user.deactivated', req, { targetId: String(user._id) });
    if (!before.isActive && user.isActive) audit('admin.user.reactivated', req, { targetId: String(user._id) });
    res.json(user);
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (req.params.id === req.user.id) throw new HttpError(400, 'You cannot delete yourself');
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) throw new HttpError(404, 'User not found');
    audit('admin.user.deleted', req, { targetId: String(user._id), role: user.role });
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
