const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const r = require('../services/reports');
const { reportLimiter } = require('../middleware/rateLimiters');

router.use(protect, authorize('manager'), reportLimiter);
const wrap = (fn) => async (req, res, next) => {
  try {
    res.json(await fn(r.resolveRange(req.query.from, req.query.to)));
  } catch (e) {
    next(e);
  }
};

router.get('/sales', wrap(r.salesSummary));
router.get('/orders', wrap(r.ordersBreakdown));
router.get('/items', wrap((range) => r.itemPerformance(range)));
router.get('/feedback', wrap(r.feedbackSummary));

module.exports = router;
