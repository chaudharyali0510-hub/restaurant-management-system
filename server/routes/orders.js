const router = require('express').Router();
const crypto = require('crypto');
const QRCode = require('qrcode');
const { make: makeLimiter, trackLimiter } = require('../middleware/rateLimiters');
const Order = require('../models/Order');
const MenuItem = require('../models/MenuItem');
const Settings = require('../models/Settings');
const Table = require('../models/Table');
const User = require('../models/User');
const { upsertCustomer, deductStock, checkOrderStockIssues } = require('../utils/services');
const { emitOrderEvent } = require('../services/realtime');
const { sendBillPdfViaWaha } = require('../services/whatsappOrder');
const { notifyOrder } = require('../integrations/n8n/notify');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const placeLimiter = makeLimiter({ windowMs: 60 * 1000, limit: 20, message: 'Too many orders, slow down' });
const staff = [protect, authorize('manager', 'cashier', 'waiter')];

const makeReference = () => {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `RMS-${d}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
};

const FEEDBACK_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours

const makeFeedbackToken = () => crypto.randomBytes(16).toString('hex');

const getClientBaseUrl = (req) => {
  const configured = (process.env.CLIENT_URL || '')
    .split(',')
    .map((s) => s.trim())
    .find(Boolean);
  const base = configured || req?.headers?.origin || 'http://localhost:3000';
  return base.replace(/\/+$/, '');
};

async function ensureFeedbackToken(order) {
  if (order.orderType !== 'dine-in') return null;
  if (!order.feedbackToken) {
    order.feedbackToken = makeFeedbackToken();
    order.feedbackExpiresAt = new Date(Date.now() + FEEDBACK_TTL_MS);
    await order.save();
  }
  return order.feedbackToken;
}

async function buildFeedbackQr(order, req) {
  if (order.orderType !== 'dine-in' || order.status === 'cancelled') return null;
  await ensureFeedbackToken(order);
  const url = `${getClientBaseUrl(req)}/feedback/${order.feedbackToken}`;
  const qrDataUrl = await QRCode.toDataURL(url, { width: 220, margin: 1 });
  return {
    url,
    qrDataUrl,
    expiresAt: order.feedbackExpiresAt,
    submitted: Boolean(order.feedbackSubmitted),
  };
}

// Authenticated customer places a website order. Prices/availability are validated on the server.
router.post('/', protect, placeLimiter, async (req, res, next) => {
  try {
    const { orderType, items, notes } = req.body;
    const paymentMethod = req.body.paymentMethod || 'cash';
    if (!['cash', 'card'].includes(paymentMethod)) throw new HttpError(400, 'paymentMethod must be cash or card');
    const customer = {
      name: req.body.customer?.name || req.user.name,
      phone: req.body.customer?.phone || req.user.phone,
      address: req.body.customer?.address,
    };
    if (!customer.name || !customer.phone) throw new HttpError(400, 'Customer name and phone are required');
    if (!/^[+\d][\d\s-]{6,18}$/.test(customer.phone)) throw new HttpError(400, 'Invalid phone number');
    if (!['pickup', 'delivery'].includes(orderType)) throw new HttpError(400, 'orderType must be pickup or delivery');
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) throw new HttpError(400, 'Order must contain items');

    const settings = await Settings.get();
    if (!settings.services[orderType]) throw new HttpError(400, `${orderType} is not offered`);
    if (orderType === 'delivery' && !customer.address) throw new HttpError(400, 'Delivery address is required');

    const lines = await priceLines(items);
    const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
    const deliveryFee = orderType === 'delivery' ? settings.deliveryFee : 0;
    const taxRate = paymentMethod === 'card' ? (settings.tax?.card || 0) : (settings.tax?.cash || 0);
    const taxAmount = Math.round((subtotal * taxRate) / 100);
    const total = subtotal + deliveryFee + taxAmount;

    const order = await Order.create({
      reference: makeReference(),
      source: 'website',
      orderType,
      customer: { name: customer.name, phone: customer.phone, address: customer.address },
      items: lines,
      notes,
      subtotal,
      deliveryFee,
      taxRate,
      taxAmount,
      total,
      payment: { method: paymentMethod, status: 'unpaid' },
      createdBy: req.user._id,
    });
    await upsertCustomer(order.customer);
    notifyOrder(order, 'order.created');
    emitOrderEvent('created', order);
    res.status(201).json({
      reference: order.reference,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      taxRate: order.taxRate,
      taxAmount: order.taxAmount,
      total: order.total,
      paymentMethod,
      status: order.status,
    });
  } catch (e) {
    next(e);
  }
});

// Logged-in customer's own order history.
router.get('/my', protect, async (req, res, next) => {
  try {
    res.json(await Order.find({ createdBy: req.user._id }).sort('-createdAt').limit(50));
  } catch (e) {
    next(e);
  }
});

// Recompute tax and total.
// Rule: dine-in discount applies to items subtotal only; tax remains calculated on the original pre-discount subtotal.
function recomputeOrderTotals(o) {
  const subtotal = Number(o.subtotal) || 0;
  const discount = o.orderType === 'dine-in' ? Math.min(subtotal, Math.max(0, Math.round(Number(o.discount) || 0))) : 0;
  o.discount = discount;
  o.taxAmount = Math.round((subtotal * (o.taxRate || 0)) / 100);
  o.total = Math.max(0, subtotal - discount) + (o.deliveryFee || 0) + o.taxAmount;
}

// Validates item ids/quantities/availability, portion sizes & add-ons, and captures current prices.
// Never blocks customer orders due to ingredient stock — stock warnings are shown to staff/managers instead.
async function priceLines(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) throw new HttpError(400, 'Order must contain items');
  const lines = [];

  for (const it of items) {
    const qty = Number(it.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new HttpError(400, 'Invalid quantity');
    const menu = await MenuItem.findById(it.menuItem).catch(() => null);
    if (!menu) throw new HttpError(400, 'A menu item no longer exists');
    if (!menu.isAvailable) throw new HttpError(400, `${menu.name} is currently unavailable`);

    let unitPrice = menu.price;
    let portion = undefined;
    if (Array.isArray(menu.portions) && menu.portions.length > 0) {
      const matched = menu.portions.find((p) => p.label === it.portion);
      if (!matched) throw new HttpError(400, `Please select a valid portion size for ${menu.name}`);
      unitPrice = matched.price;
      portion = matched.label;
    }

    const addons = [];
    if (Array.isArray(it.addons) && it.addons.length > 0) {
      const avail = menu.addons || [];
      for (const name of it.addons) {
        const found = avail.find((a) => a.name === name);
        if (!found) throw new HttpError(400, `Invalid add-on "${name}" for ${menu.name}`);
        unitPrice += found.price || 0;
        addons.push(found.name);
      }
    }

    lines.push({
      menuItem: menu._id,
      name: menu.name,
      ...(portion && { portion }),
      ...(addons.length > 0 && { addons }),
      price: unitPrice,
      quantity: qty,
    });
  }

  return lines;
}

// Staff POS: create dine-in / takeaway orders (source = pos).
router.post('/pos', staff, async (req, res, next) => {
  try {
    const { orderType, items, notes, customer = {} } = req.body;
    if (!['dine-in', 'takeaway'].includes(orderType)) throw new HttpError(400, 'orderType must be dine-in or takeaway');
    const lines = await priceLines(items);
    if (!req.body.forceStock) {
      const stockIssues = await checkOrderStockIssues(lines);
      if (stockIssues.length > 0) {
        return res.status(409).json({
          message: 'Order cannot be completed due to insufficient stock.',
          code: 'INSUFFICIENT_STOCK',
          reasons: stockIssues,
        });
      }
    }
    let table = null;
    if (orderType === 'dine-in') {
      table = await Table.findById(req.body.table).catch(() => null);
      if (!table) throw new HttpError(400, 'A valid table is required for dine-in orders');
      if (table.status === 'occupied') throw new HttpError(409, 'Table is already occupied');
    }
    let waiter = req.user.role === 'waiter' ? req.user._id : undefined;
    if (req.body.waiter && req.user.role !== 'waiter') {
      const w = await User.findOne({ _id: req.body.waiter, role: 'waiter', isActive: true }).catch(() => null);
      if (!w) throw new HttpError(400, 'Invalid waiter');
      waiter = w._id;
    }
    const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
    const order = await Order.create({
      reference: makeReference(),
      source: 'pos',
      table: table ? table._id : undefined,
      waiter,
      orderType,
      customer: { name: customer.name, phone: customer.phone },
      items: lines,
      notes,
      subtotal,
      total: subtotal,
      status: 'confirmed',
      createdBy: req.user._id,
      ...(orderType === 'dine-in' && {
        feedbackToken: makeFeedbackToken(),
        feedbackExpiresAt: new Date(Date.now() + FEEDBACK_TTL_MS),
      }),
    });
    if (table) {
      table.status = 'occupied';
      table.currentOrder = order._id;
      await table.save();
    }
    await upsertCustomer(order.customer);
    await deductStock(order);
    notifyOrder(order, 'order.created');
    emitOrderEvent('created', order);
    res.status(201).json(order);
  } catch (e) {
    next(e);
  }
});

// Replace/edit items on an order.
// Managers/Admins can edit or add items to any unpaid, non-cancelled POS order until the bill is paid.
// Other roles / website orders can only edit while pending or confirmed.
router.put('/:id/items', staff, async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    if (req.user.role === 'waiter' && o.source === 'website') throw new HttpError(403, 'Waiters cannot access website orders');
    if (o.status === 'cancelled') throw new HttpError(409, 'Cancelled orders cannot be edited');
    if (o.payment.status === 'paid') throw new HttpError(409, 'Paid orders cannot be edited');

    const isManagerPosEdit = o.source === 'pos' && ['admin', 'manager'].includes(req.user.role);
    if (!isManagerPosEdit && !['pending', 'confirmed'].includes(o.status)) {
      throw new HttpError(409, 'Order can no longer be edited');
    }

    const newLines = await priceLines(req.body.items);
    if (!req.body.forceStock) {
      const stockIssues = await checkOrderStockIssues(newLines);
      if (stockIssues.length > 0) {
        return res.status(409).json({
          message: 'Updated order has insufficient stock.',
          code: 'INSUFFICIENT_STOCK',
          reasons: stockIssues,
        });
      }
    }

    o.items = newLines;
    if (typeof req.body.notes === 'string') o.notes = req.body.notes.trim();
    o.subtotal = o.items.reduce((s, l) => s + l.price * l.quantity, 0);
    recomputeOrderTotals(o);
    await o.save();
    emitOrderEvent('items_updated', o);
    res.json(o);
  } catch (e) {
    next(e);
  }
});

// Manager/Admin only: apply or update discount on dine-in orders.
// Discount applies to items subtotal only; tax remains calculated on the original pre-discount subtotal.
router.patch('/:id/discount', protect, authorize('manager'), async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    if (o.orderType !== 'dine-in') {
      throw new HttpError(400, 'Discounts can only be applied to dine-in orders');
    }
    if (['completed', 'cancelled'].includes(o.status)) {
      throw new HttpError(409, 'Discount cannot be changed on completed or cancelled orders');
    }

    const type = req.body.type === 'percent' ? 'percent' : 'amount';
    const rawVal = req.body.value !== undefined ? req.body.value : req.body.discount;
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 0) {
      throw new HttpError(400, 'Discount value must be 0 or greater');
    }

    const subtotal = Number(o.subtotal) || 0;
    let discountAmount = 0;
    if (type === 'percent') {
      if (num > 100) throw new HttpError(400, 'Percentage discount cannot exceed 100%');
      discountAmount = Math.round((subtotal * num) / 100);
    } else {
      if (num > subtotal) throw new HttpError(400, `Discount cannot exceed items subtotal (Rs. ${subtotal})`);
      discountAmount = Math.round(num);
    }

    o.discount = discountAmount;
    o.discountReason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 120) : '';
    recomputeOrderTotals(o);
    await o.save();
    emitOrderEvent('discount_updated', o);
    res.json(o);
  } catch (e) {
    next(e);
  }
});

// Printable bill data.
router.get('/:id/bill', staff, async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    if (req.user.role === 'waiter' && o.source === 'website') throw new HttpError(403, 'Waiters cannot access website orders');
    const settings = await Settings.get();
    const feedback = await buildFeedbackQr(o, req);

    const subtotal = Number(o.subtotal) || 0;
    const discount = Number(o.discount) || 0;
    const deliveryFee = Number(o.deliveryFee) || 0;
    const baseAfterDiscount = Math.max(0, subtotal - discount) + deliveryFee;

    const cashTaxRate = settings.tax?.cash || 0;
    const cardTaxRate = settings.tax?.card || 0;
    const cashTaxAmount = Math.round((subtotal * cashTaxRate) / 100);
    const cardTaxAmount = Math.round((subtotal * cardTaxRate) / 100);
    const cashTotal = baseAfterDiscount + cashTaxAmount;
    const cardTotal = baseAfterDiscount + cardTaxAmount;

    res.json({
      restaurant: { name: settings.name, address: settings.address, phone: settings.phone },
      reference: o.reference,
      date: o.createdAt,
      orderType: o.orderType,
      lines: o.items.map((i) => ({
        name: [i.name, i.portion ? `(${i.portion})` : '', i.addons?.length ? `+ ${i.addons.join(', ')}` : ''].filter(Boolean).join(' '),
        price: i.price,
        quantity: i.quantity,
        amount: i.price * i.quantity,
      })),
      subtotal,
      discount,
      discountReason: o.discountReason || '',
      deliveryFee,
      taxRate: o.taxRate || 0,
      taxAmount: o.taxAmount || 0,
      total: o.total,
      cashTaxRate,
      cashTaxAmount,
      cashTotal,
      cardTaxRate,
      cardTaxAmount,
      cardTotal,
      payment: o.payment,
      feedback,
    });
  } catch (e) {
    next(e);
  }
});

// Staff: generate or retrieve on-screen feedback QR for a dine-in order.
router.get('/:id/feedback-qr', staff, async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id).populate('table', 'number');
    if (!o) throw new HttpError(404, 'Order not found');
    if (req.user.role === 'waiter' && o.source === 'website') throw new HttpError(403, 'Waiters cannot access website orders');
    if (o.orderType !== 'dine-in') throw new HttpError(400, 'Feedback QR codes are only available for dine-in orders');
    if (o.status === 'cancelled') throw new HttpError(409, 'Cancelled orders cannot collect feedback');
    const feedback = await buildFeedbackQr(o, req);
    res.json({
      reference: o.reference,
      tableNumber: o.table?.number || null,
      ...feedback,
    });
  } catch (e) {
    next(e);
  }
});

// Public: status lookup by reference (limited fields only).
router.get('/track/:reference', trackLimiter, async (req, res, next) => {
  try {
    const o = await Order.findOne({ reference: req.params.reference });
    if (!o) throw new HttpError(404, 'Order not found');
    res.json({
      reference: o.reference,
      status: o.status,
      orderType: o.orderType,
      total: o.total,
      items: o.items.map((i) => ({ name: i.name, portion: i.portion, addons: i.addons, quantity: i.quantity })),
      createdAt: o.createdAt,
    });
  } catch (e) {
    next(e);
  }
});

const ALLOWED_SOURCES = ['website', 'pos', 'whatsapp'];

router.get('/', staff, async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status !== undefined) {
      if (typeof req.query.status !== 'string' || !Order.STATUSES.includes(req.query.status)) {
        throw new HttpError(400, 'Invalid status filter');
      }
      filter.status = req.query.status;
    }
    if (req.query.source !== undefined) {
      if (typeof req.query.source !== 'string' || !ALLOWED_SOURCES.includes(req.query.source)) {
        throw new HttpError(400, 'Invalid source filter');
      }
      filter.source = req.query.source;
    }
    // Waiters only handle in-house POS orders, never website orders.
    if (req.user.role === 'waiter') filter.source = 'pos';
    res.json(
      await Order.find(filter)
        .populate('table', 'number')
        .populate('waiter', 'name')
        .populate('rider', 'name phone')
        .sort('-createdAt')
        .limit(200)
    );
  } catch (e) {
    next(e);
  }
});

router.get('/:id', staff, async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    if (req.user.role === 'waiter' && o.source === 'website') throw new HttpError(403, 'Waiters cannot access website orders');
    res.json(o);
  } catch (e) {
    next(e);
  }
});

// Status / payment update by staff.
router.put('/:id', staff, async (req, res, next) => {
  try {
    const o = await Order.findById(req.params.id);
    if (!o) throw new HttpError(404, 'Order not found');
    const prevStatus = o.status;
    if (req.user.role === 'waiter' && o.source === 'website') throw new HttpError(403, 'Waiters cannot access website orders');
    const isWebsiteDelivery = o.source === 'website' && o.orderType === 'delivery';
    if (req.body.payment) {
      if (!['admin', 'manager', 'cashier'].includes(req.user.role)) throw new HttpError(403, 'Only cashier/manager can record payments');
      if (isWebsiteDelivery) {
        throw new HttpError(403, 'Payment option for website delivery orders is already chosen by the customer');
      }
      if (req.body.payment.method) o.payment.method = req.body.payment.method;
      if (req.body.payment.status) o.payment.status = req.body.payment.status;
      const settings = await Settings.get();
      const method = o.payment.method;
      const rate = method === 'cash' ? (settings.tax?.cash || 0) : method === 'card' ? (settings.tax?.card || 0) : 0;
      o.taxRate = rate;
      recomputeOrderTotals(o);
    }
    if (req.body.status) {
      if (!['admin', 'manager', 'cashier'].includes(req.user.role)) {
        throw new HttpError(403, 'Only admin, manager, or cashier can confirm, complete, or cancel orders');
      }
      if (!Order.STATUSES.includes(req.body.status)) throw new HttpError(400, 'Invalid status');
      if (['preparing', 'ready'].includes(req.body.status)) {
        throw new HttpError(403, 'Only kitchen staff can mark orders as preparing or ready');
      }
      if (!['confirmed', 'completed', 'cancelled'].includes(req.body.status)) {
        throw new HttpError(400, 'Allowed status updates are confirmed, completed, or cancelled');
      }
      if (req.body.status === 'cancelled' && o.payment.status === 'paid') {
        throw new HttpError(409, 'Paid orders cannot be cancelled');
      }
      if (req.body.status === 'completed') {
        if (isWebsiteDelivery) {
          throw new HttpError(403, 'Website delivery orders must be assigned to a rider and completed by the rider');
        }
        if (o.status !== 'ready') {
          throw new HttpError(409, 'Order must be marked ready by the kitchen before it can be completed');
        }
        if (o.payment.status !== 'paid' || !['cash', 'card'].includes(o.payment.method)) {
          throw new HttpError(400, 'Select payment method (cash or card) before marking the order completed');
        }
      }
      // Warn manager/staff if stock is insufficient before confirming/completing (unless forceStock is confirmed).
      if (['confirmed', 'completed'].includes(req.body.status) && !o.stockDeducted && !req.body.forceStock) {
        const stockIssues = await checkOrderStockIssues(o);
        if (stockIssues.length > 0) {
          return res.status(409).json({
            message: 'Order cannot be completed due to insufficient stock.',
            code: 'INSUFFICIENT_STOCK',
            reasons: stockIssues,
          });
        }
      }
      o.status = req.body.status;
    }
    await o.save();
    if (o.table && ['completed', 'cancelled'].includes(o.status)) {
      await Table.updateOne({ _id: o.table, currentOrder: o._id }, { status: 'available', currentOrder: null });
    }
    if (['confirmed', 'preparing', 'ready', 'completed'].includes(o.status)) await deductStock(o);
    if (o.source === 'whatsapp' && prevStatus !== 'confirmed' && o.status === 'confirmed') {
      const fallbackPhone = String(o.customer?.phone || '').replace(/[^\d]/g, '');
      const targetChatId = o.whatsappChatId || (fallbackPhone ? `${fallbackPhone}@c.us` : '');
      const targetSession = o.whatsappSession || process.env.WAHA_SESSION || 'default';
      if (targetChatId) {
        Settings.get()
          .then((settings) => sendBillPdfViaWaha({ chatId: targetChatId, sessionName: targetSession, order: o, settings }))
          .catch(() => {});
      }
    }
    emitOrderEvent('updated', o);
    res.json(o);
  } catch (e) {
    next(e);
  }
});

module.exports = router;


