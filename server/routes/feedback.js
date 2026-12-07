const router = require('express').Router();
const Order = require('../models/Order');
const Feedback = require('../models/Feedback');
const Settings = require('../models/Settings');
const reports = require('../services/reports');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { make: makeLimiter } = require('../middleware/rateLimiters');

const feedbackReadLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  message: 'Too many requests, try again later',
});

const feedbackSubmitLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  message: 'Too many feedback submissions, try again later',
});

const TOKEN_RE = /^[a-f0-9]{16,64}$/i;

const validRating = (v) => Number.isInteger(v) && v >= 1 && v <= 5;

// Admin / Manager: list dine-in feedback with optional filters + summary.
router.get('/', protect, authorize('manager'), async (req, res, next) => {
  try {
    const range = reports.resolveRange(req.query.from, req.query.to);
    const filter = { createdAt: { $gte: range.from, $lte: range.to } };

    if (req.query.rating !== undefined && req.query.rating !== '') {
      const r = Number(req.query.rating);
      if (!validRating(r)) throw new HttpError(400, 'Invalid rating filter');
      filter.overallRating = r;
    }
    if (req.query.tag) {
      if (!Feedback.FEEDBACK_TAGS.includes(String(req.query.tag))) {
        throw new HttpError(400, 'Invalid tag filter');
      }
      filter.tags = String(req.query.tag);
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const [reviews, summary] = await Promise.all([
      Feedback.find(filter)
        .populate('waiter', 'name')
        .sort('-createdAt')
        .limit(limit),
      reports.feedbackSummary(range),
    ]);

    res.json({ reviews, summary });
  } catch (e) {
    next(e);
  }
});

// Public: fetch safe order details for a feedback QR token.
router.get('/token/:token', feedbackReadLimiter, async (req, res, next) => {
  try {
    const token = String(req.params.token || '');
    if (!TOKEN_RE.test(token)) throw new HttpError(404, 'Invalid feedback link');

    const order = await Order.findOne({ feedbackToken: token }).populate('table', 'number');
    if (!order || order.orderType !== 'dine-in') throw new HttpError(404, 'Invalid feedback link');

    const settings = await Settings.get();
    if (order.status === 'cancelled') {
      return res.json({ status: 'cancelled', restaurantName: settings.name, reference: order.reference });
    }

    const already = order.feedbackSubmitted || Boolean(await Feedback.exists({ order: order._id }));
    if (already) {
      return res.json({ status: 'submitted', restaurantName: settings.name, reference: order.reference });
    }

    if (order.feedbackExpiresAt && order.feedbackExpiresAt < new Date()) {
      return res.json({ status: 'expired', restaurantName: settings.name, reference: order.reference });
    }

    // Deduplicate dishes so customers rate each unique dish once.
    const seen = new Map();
    for (const item of order.items || []) {
      const id = String(item.menuItem);
      if (!seen.has(id)) {
        seen.set(id, { menuItem: item.menuItem, name: item.name });
      }
    }

    res.json({
      status: 'open',
      restaurantName: settings.name,
      reference: order.reference,
      tableNumber: order.table?.number || null,
      date: order.createdAt,
      items: Array.from(seen.values()),
      availableTags: {
        positive: Feedback.POSITIVE_TAGS,
        negative: Feedback.NEGATIVE_TAGS,
      },
    });
  } catch (e) {
    next(e);
  }
});

// Public: submit dine-in feedback for an order token (one-time).
router.post('/token/:token', feedbackSubmitLimiter, async (req, res, next) => {
  try {
    const token = String(req.params.token || '');
    if (!TOKEN_RE.test(token)) throw new HttpError(404, 'Invalid feedback link');

    const order = await Order.findOne({ feedbackToken: token }).populate('table', 'number');
    if (!order || order.orderType !== 'dine-in') throw new HttpError(404, 'Invalid feedback link');
    if (order.status === 'cancelled') throw new HttpError(410, 'This order was cancelled');
    if (order.feedbackSubmitted) throw new HttpError(409, 'Feedback has already been submitted for this order');
    if (order.feedbackExpiresAt && order.feedbackExpiresAt < new Date()) {
      throw new HttpError(410, 'This feedback link has expired');
    }

    const overallRating = Number(req.body.overallRating);
    if (!validRating(overallRating)) {
      throw new HttpError(400, 'Please provide an overall rating between 1 and 5');
    }

    const ratings = {};
    for (const key of ['food', 'service', 'ambience']) {
      const raw = req.body.ratings?.[key];
      if (raw !== undefined && raw !== null && raw !== '') {
        const val = Number(raw);
        if (!validRating(val)) throw new HttpError(400, `Invalid ${key} rating`);
        ratings[key] = val;
      }
    }

    const tags = [];
    if (Array.isArray(req.body.tags)) {
      const unique = new Set();
      for (const t of req.body.tags.slice(0, 12)) {
        if (typeof t === 'string' && Feedback.FEEDBACK_TAGS.includes(t)) unique.add(t);
      }
      tags.push(...unique);
    }

    // Only allow ratings for menu items actually in this order.
    const orderItemsById = new Map();
    for (const it of order.items || []) {
      orderItemsById.set(String(it.menuItem), { menuItem: it.menuItem, name: it.name });
    }

    const itemRatings = [];
    if (Array.isArray(req.body.itemRatings)) {
      const ratedIds = new Set();
      for (const ir of req.body.itemRatings) {
        const id = String(ir?.menuItem || '');
        const match = orderItemsById.get(id);
        if (!match || ratedIds.has(id)) continue;
        if (ir.sentiment !== 'up' && ir.sentiment !== 'down') continue;
        ratedIds.add(id);
        itemRatings.push({ menuItem: match.menuItem, name: match.name, sentiment: ir.sentiment });
      }
    }

    let comment = '';
    if (typeof req.body.comment === 'string') {
      comment = req.body.comment.trim().slice(0, 500);
    }

    let doc;
    try {
      doc = await Feedback.create({
        order: order._id,
        orderReference: order.reference,
        table: order.table?._id || order.table || undefined,
        tableNumber: order.table?.number != null ? String(order.table.number) : undefined,
        waiter: order.waiter || undefined,
        overallRating,
        ratings,
        tags,
        itemRatings,
        comment: comment || undefined,
      });
    } catch (err) {
      if (err && err.code === 11000) {
        throw new HttpError(409, 'Feedback has already been submitted for this order');
      }
      throw err;
    }

    order.feedbackSubmitted = true;
    await order.save();

    res.status(201).json({
      message: 'Thank you for your feedback!',
      feedbackId: doc._id,
    });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
