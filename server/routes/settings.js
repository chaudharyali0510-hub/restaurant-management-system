const router = require('express').Router();
const Settings = require('../models/Settings');
const { protect, authorize } = require('../middleware/auth');

router.get('/', async (req, res, next) => {
  try {
    res.json(await Settings.get());
  } catch (e) {
    next(e);
  }
});

router.put('/', protect, authorize(), async (req, res, next) => {
  try {
    const s = await Settings.get();
    ['name', 'tagline', 'logo', 'phone', 'email', 'address', 'mapUrl', 'openingHours', 'services', 'deliveryFee'].forEach((k) => {
      if (req.body[k] !== undefined) s[k] = req.body[k];
    });
    await s.save();
    res.json(s);
  } catch (e) {
    next(e);
  }
});

module.exports = router;
