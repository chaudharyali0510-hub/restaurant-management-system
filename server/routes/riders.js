const router = require('express').Router();
const User = require('../models/User');
const Order = require('../models/Order');
const Settings = require('../models/Settings');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

// ---- Manager / Admin views & assignment ----
router.get('/', protect, authorize('manager'), async (req, res, next) => {
  try {
    const riders = await User.find({ role: 'rider', isActive: true }).sort('name');
    const deliveryOrders = await Order.find({
      orderType: 'delivery',
      status: { $nin: ['completed', 'cancelled'] },
    })
      .populate('rider', 'name phone')
      .sort('-createdAt')
      .limit(200);

    const activeCounts = {};
    for (const o of deliveryOrders) {
      if (o.rider) {
        const id = String(o.rider._id);
        activeCounts[id] = (activeCounts[id] || 0) + 1;
      }
    }

    const withCount = (r) => ({
      _id: r._id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      isAvailable: r.isAvailable !== false,
      unavailabilityReason: r.unavailabilityReason || '',
      unavailableSince: r.unavailableSince,
      activeOrders: activeCounts[String(r._id)] || 0,
    });

    const mapped = riders.map(withCount);
    res.json({
      available: mapped.filter((r) => r.isAvailable),
      unavailable: mapped.filter((r) => !r.isAvailable),
      unassignedOrders: deliveryOrders.filter((o) => !o.rider),
      assignedOrders: deliveryOrders.filter((o) => Boolean(o.rider)),
    });
  } catch (e) {
    next(e);
  }
});

// Atomically assign one delivery order to one available rider (prevents duplicates).
router.post('/assign', protect, authorize('manager'), async (req, res, next) => {
  try {
    const { orderId, riderId } = req.body;
    if (!orderId || !riderId) throw new HttpError(400, 'orderId and riderId are required');

    const rider = await User.findOne({ _id: riderId, role: 'rider', isActive: true }).catch(() => null);
    if (!rider) throw new HttpError(404, 'Rider not found');
    if (rider.isAvailable === false) throw new HttpError(409, `${rider.name} is currently unavailable`);

    const existing = await Order.findById(orderId).catch(() => null);
    if (!existing) throw new HttpError(404, 'Order not found');
    if (existing.orderType !== 'delivery') throw new HttpError(400, 'Only delivery orders can be assigned to a rider');
    if (['completed', 'cancelled'].includes(existing.status)) throw new HttpError(409, 'Completed or cancelled orders cannot be assigned');
    if (existing.rider) throw new HttpError(409, 'Order is already assigned to a rider');

    // Atomic conditional update guarantees no duplicate assignment under concurrent requests.
    const updated = await Order.findOneAndUpdate(
      { _id: orderId, orderType: 'delivery', rider: null, status: { $nin: ['completed', 'cancelled'] } },
      { $set: { rider: rider._id, deliveryStatus: 'assigned', assignedAt: new Date() } },
      { returnDocument: 'after' }
    ).populate('rider', 'name phone');

    if (!updated) throw new HttpError(409, 'Order was already assigned to another rider');
    res.json(updated);
  } catch (e) {
    next(e);
  }
});

// Unassign a delivery order before it is delivered (e.g., if rider becomes unavailable).
router.patch('/orders/:id/unassign', protect, authorize('manager'), async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    if (o.deliveryStatus === 'delivered') throw new HttpError(409, 'Delivered orders cannot be unassigned');
    o.rider = null;
    o.deliveryStatus = 'unassigned';
    o.assignedAt = null;
    await o.save();
    res.json(o);
  } catch (e) {
    next(e);
  }
});

// ---- Rider's own endpoints ----
router.get('/my-orders', protect, authorize('rider'), async (req, res, next) => {
  try {
    const orders = await Order.find({ rider: req.user._id, orderType: 'delivery' })
      .sort('-assignedAt -createdAt')
      .limit(100);
    res.json({
      rider: {
        name: req.user.name,
        isAvailable: req.user.isAvailable !== false,
        unavailabilityReason: req.user.unavailabilityReason || '',
        unavailableSince: req.user.unavailableSince,
      },
      orders,
    });
  } catch (e) {
    next(e);
  }
});

router.patch('/me/availability', protect, authorize('rider'), async (req, res, next) => {
  try {
    const { isAvailable, reason } = req.body;
    if (typeof isAvailable !== 'boolean') throw new HttpError(400, 'isAvailable (boolean) is required');
    if (!isAvailable && (typeof reason !== 'string' || !reason.trim())) {
      throw new HttpError(400, 'Please explain the situation/reason for marking yourself unavailable');
    }
    req.user.isAvailable = isAvailable;
    req.user.unavailabilityReason = isAvailable ? '' : reason.trim();
    req.user.unavailableSince = isAvailable ? null : new Date();
    await req.user.save();
    res.json({
      isAvailable: req.user.isAvailable,
      unavailabilityReason: req.user.unavailabilityReason,
      unavailableSince: req.user.unavailableSince,
    });
  } catch (e) {
    next(e);
  }
});

const NEXT_DELIVERY = { assigned: 'picked_up', picked_up: 'delivered' };

router.patch('/orders/:id/delivery-status', protect, authorize('rider'), async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    if (!o.rider || String(o.rider) !== String(req.user._id)) {
      throw new HttpError(403, 'This order is not assigned to you');
    }
    if (NEXT_DELIVERY[o.deliveryStatus] !== req.body.deliveryStatus) {
      throw new HttpError(409, `Cannot move delivery from ${o.deliveryStatus} to ${req.body.deliveryStatus}`);
    }
    if (req.body.deliveryStatus === 'picked_up' && o.status !== 'ready') {
      throw new HttpError(409, 'Order must be marked ready by the kitchen before pickup');
    }
    if (req.body.deliveryStatus === 'delivered') {
      if (o.status !== 'ready') {
        throw new HttpError(409, 'Order must be marked ready by the kitchen before delivery can be completed');
      }
      if (o.payment.status !== 'paid') {
        if (['cash', 'card'].includes(o.payment.method)) {
          // Website delivery already has the customer's chosen payment method & tax applied.
          o.payment.status = 'paid';
        } else {
          const pm = req.body.paymentMethod;
          if (!['cash', 'card'].includes(pm)) {
            throw new HttpError(400, 'Select payment method (cash or card) before completing delivery');
          }
          const settings = await Settings.get();
          const rate = pm === 'cash' ? (settings.tax?.cash || 0) : (settings.tax?.card || 0);
          o.payment = { method: pm, status: 'paid' };
          o.taxRate = rate;
          o.taxAmount = Math.round(((o.subtotal || 0) * rate) / 100);
          o.total = (o.subtotal || 0) + (o.deliveryFee || 0) + o.taxAmount;
        }
      }
      if (o.status !== 'cancelled') o.status = 'completed';
    }
    o.deliveryStatus = req.body.deliveryStatus;
    await o.save();
    res.json(o);
  } catch (e) {
    next(e);
  }
});

module.exports = router;
