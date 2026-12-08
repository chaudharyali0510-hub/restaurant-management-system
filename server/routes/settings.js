const router = require('express').Router();
const Settings = require('../models/Settings');
const { protect, authorize } = require('../middleware/auth');
const { publicReadLimiter } = require('../middleware/rateLimiters');
const { audit } = require('../utils/audit');

router.get('/', publicReadLimiter, async (req, res, next) => {
  try {
    res.json(await Settings.get());
  } catch (e) {
    next(e);
  }
});

router.put('/', protect, authorize(), async (req, res, next) => {
  try {
    const s = await Settings.get();
    ['name', 'tagline', 'logo', 'phone', 'email', 'address', 'mapUrl', 'openingHours', 'services', 'deliveryFee', 'deliveryAreas'].forEach((k) => {
      if (req.body[k] !== undefined) s[k] = req.body[k];
    });
    if (req.body.tax && typeof req.body.tax === 'object') {
      if (req.body.tax.cash !== undefined) s.tax.cash = Number(req.body.tax.cash);
      if (req.body.tax.card !== undefined) s.tax.card = Number(req.body.tax.card);
    }
    await s.save();
    audit('admin.settings.updated', req, {});
    res.json(s);
  } catch (e) {
    next(e);
  }
});

module.exports = router;
