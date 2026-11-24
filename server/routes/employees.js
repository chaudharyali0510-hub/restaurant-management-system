const router = require('express').Router();
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const PROFILE = ['name', 'phone', 'role', 'isActive', 'position', 'hireDate', 'notes'];

router.get('/', protect, authorize('manager'), async (req, res, next) => {
  try {
    const filter = { role: { $ne: 'customer' } };
    if (req.query.role) filter.role = req.query.role;
    if (req.query.active) filter.isActive = req.query.active === 'true';
    res.json(await User.find(filter).sort('name'));
  } catch (e) {
    next(e);
  }
});

// Creating accounts and changing roles/permissions is admin-only.
router.post('/', protect, authorize(), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const data = Object.fromEntries(PROFILE.filter((k) => req.body[k] !== undefined).map((k) => [k, req.body[k]]));
    res.status(201).json(await User.create({ ...data, email, password }));
  } catch (e) {
    next(e);
  }
});

router.put('/:id', protect, authorize(), async (req, res, next) => {
  try {
    const u = await User.findById(req.params.id);
    if (!u) throw new HttpError(404, 'Employee not found');
    if (u.id === req.user.id && (req.body.isActive === false || (req.body.role && req.body.role !== 'admin')))
      throw new HttpError(400, 'You cannot deactivate or demote yourself');
    PROFILE.forEach((k) => { if (req.body[k] !== undefined) u[k] = req.body[k]; });
    await u.save();
    res.json(u);
  } catch (e) {
    next(e);
  }
});

module.exports = router;
