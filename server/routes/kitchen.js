const router = require('express').Router();
const Order = require('../models/Order');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { deductStock } = require('../utils/services');
const { emitOrderEvent } = require('../services/realtime');

router.use(protect, authorize('manager', 'kitchen'));

// Kitchen queue: accepted orders only (confirmed = received), oldest first.
router.get('/orders', async (req, res, next) => {
  try {
    const orders = await Order.find({ status: { $in: ['confirmed', 'preparing', 'ready'] } })
      .populate('table', 'number')
      .sort('createdAt');
    // Kitchen does not need customer contact/payment details.
    res.json(
      orders.map((o) => ({
        _id: o._id,
        reference: o.reference,
        source: o.source,
        orderType: o.orderType,
        table: o.table,
        status: o.status,
        notes: o.notes,
        items: o.items.map((i) => ({ name: i.name, portion: i.portion, addons: i.addons, quantity: i.quantity })),
        createdAt: o.createdAt,
      }))
    );
  } catch (e) {
    next(e);
  }
});

const NEXT = { confirmed: 'preparing', preparing: 'ready' };

router.patch('/orders/:id/status', async (req, res, next) => {
  try {
    if (req.user.role !== 'kitchen') {
      throw new HttpError(403, 'Only kitchen staff can mark orders as preparing or ready');
    }
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    if (NEXT[o.status] !== req.body.status) throw new HttpError(409, `Cannot move order from ${o.status} to ${req.body.status}`);
    o.status = req.body.status;
    await o.save();
    if (o.status === 'preparing') await deductStock(o);
    emitOrderEvent('kitchen_status', o);
    res.json({ _id: o._id, reference: o.reference, status: o.status });
  } catch (e) {
    next(e);
  }
});

module.exports = router;

