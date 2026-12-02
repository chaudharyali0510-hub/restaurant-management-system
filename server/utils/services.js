const mongoose = require('mongoose');
const Customer = require('../models/Customer');
const Order = require('../models/Order');
const Ingredient = require('../models/Ingredient');
const MenuItem = require('../models/MenuItem');

// Keep a customer record per phone number (name updated to the latest seen).
async function upsertCustomer(customer) {
  if (!customer || !customer.phone) return;
  const phone = customer.phone.trim();
  await Customer.updateOne({ phone }, { $set: { ...(customer.name && { name: customer.name }) }, $setOnInsert: { phone } }, { upsert: true });
}

let txSupport = null;
// Multi-document transactions need a replica set / mongos. Detect once so we never rely on them on a standalone mongod.
async function supportsTransactions() {
  if (txSupport !== null) return txSupport;
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    txSupport = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    txSupport = false;
  }
  return txSupport;
}

// Deduct ingredient stock for an order exactly once (when preparation starts). Never goes below zero.
// Concurrency-safe without requiring transactions:
//  1. The order is atomically "claimed" (stockDeducted false -> true) so two concurrent requests cannot both deduct.
//  2. Each ingredient is decremented with a single atomic pipeline update clamped at zero ($max), not read-modify-save.
//  3. If the deduction fails, the claim is released so it can be retried (and, on replica sets, all writes roll back).
async function deductStock(order) {
  if (order.stockDeducted) return;
  const claim = await Order.updateOne({ _id: order._id, stockDeducted: { $ne: true } }, { $set: { stockDeducted: true } });
  if (claim.modifiedCount !== 1) {
    order.stockDeducted = true; // another request already deducted for this order
    return;
  }

  const menuIds = [...new Set(order.items.map((l) => String(l.menuItem)).filter(Boolean))];
  const menuItems = await MenuItem.find({ _id: { $in: menuIds } }).select('ingredients');
  const byId = new Map(menuItems.map((m) => [String(m._id), m]));
  const needs = new Map(); // ingredientId -> total amount
  for (const line of order.items) {
    const item = byId.get(String(line.menuItem));
    if (!item) continue;
    for (const ing of item.ingredients || []) {
      const amount = Number(ing.quantity) * Number(line.quantity);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      needs.set(String(ing.ingredient), (needs.get(String(ing.ingredient)) || 0) + amount);
    }
  }
  const ops = [...needs].map(([id, amount]) => ({
    updateOne: {
      filter: { _id: new mongoose.Types.ObjectId(id) },
      update: [{ $set: { quantity: { $max: [0, { $subtract: ['$quantity', amount] }] } } }],
    },
  }));

  try {
    if (ops.length) {
      if (await supportsTransactions()) {
        const session = await mongoose.startSession();
        try {
          await session.withTransaction(() => Ingredient.collection.bulkWrite(ops, { session, ordered: true }));
        } finally {
          await session.endSession();
        }
      } else {
        await Ingredient.collection.bulkWrite(ops, { ordered: true });
      }
    }
  } catch (err) {
    await Order.updateOne({ _id: order._id }, { $set: { stockDeducted: false } }).catch(() => {});
    throw err;
  }
  order.stockDeducted = true;
}

module.exports = { upsertCustomer, deductStock, supportsTransactions };