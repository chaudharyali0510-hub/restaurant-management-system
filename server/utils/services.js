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

// Resolve the ingredient recipe for a single ordered line:
// if a portion is selected and has its own ingredients configured, use those;
// otherwise fall back to the dish-level ingredients.
function getLineIngredients(menuItem, portionLabel) {
  if (!menuItem) return [];
  if (portionLabel && Array.isArray(menuItem.portions) && menuItem.portions.length > 0) {
    const matched = menuItem.portions.find((p) => p.label === portionLabel);
    if (matched && Array.isArray(matched.ingredients) && matched.ingredients.length > 0) {
      return matched.ingredients;
    }
  }
  return Array.isArray(menuItem.ingredients) ? menuItem.ingredients : [];
}

// Check whether an order (or list of { menuItem, portion, quantity } lines) has insufficient/expired stock.
// Returns an array of human-readable warning strings (empty array = all stock sufficient).
async function checkOrderStockIssues(items) {
  const list = Array.isArray(items) ? items : items?.items || [];
  if (!list.length) return [];

  const menuIds = [...new Set(list.map((l) => String(l.menuItem)).filter(Boolean))];
  const menuItems = await MenuItem.find({ _id: { $in: menuIds } })
    .populate('ingredients.ingredient', 'name unit quantity expiryDate')
    .populate('portions.ingredients.ingredient', 'name unit quantity expiryDate');
  const byId = new Map(menuItems.map((m) => [String(m._id), m]));

  const now = new Date();
  const issues = [];
  const required = new Map(); // ingredientId -> { doc, needed, dishes: Set }

  for (const line of list) {
    const item = byId.get(String(line.menuItem));
    if (!item) continue;
    const qty = Number(line.quantity) || 0;
    if (qty <= 0) continue;
    const dishLabel = line.portion ? `${item.name} (${line.portion})` : item.name;
    const recipe = getLineIngredients(item, line.portion);

    for (const reqIng of recipe) {
      const doc = reqIng.ingredient;
      if (!doc) {
        issues.push(`${dishLabel}: a linked ingredient no longer exists in Inventory`);
        continue;
      }
      if (doc.expiryDate && new Date(doc.expiryDate) < now) {
        issues.push(`${dishLabel}: "${doc.name}" is expired (expired ${new Date(doc.expiryDate).toLocaleDateString()})`);
        continue;
      }
      const id = String(doc._id);
      const prev = required.get(id) || { doc, needed: 0, dishes: new Set() };
      prev.needed += (Number(reqIng.quantity) || 0) * qty;
      prev.dishes.add(dishLabel);
      required.set(id, prev);
    }
  }

  for (const { doc, needed, dishes } of required.values()) {
    if (needed > 0 && (Number(doc.quantity) || 0) < needed) {
      const have = Number(doc.quantity) || 0;
      const unit = doc.unit ? ` ${doc.unit}` : '';
      const dishNames = [...dishes].join(', ');
      issues.push(
        `${dishNames}: needs ${Math.round(needed * 100) / 100}${unit} of "${doc.name}", but only ${Math.round(have * 100) / 100}${unit} in stock`
      );
    }
  }

  return issues;
}

// Deduct ingredient stock for an order exactly once (when preparation starts). Never goes below zero.
// Uses per-portion ingredients when defined, otherwise dish-level ingredients.
async function deductStock(order) {
  if (order.stockDeducted) return;
  const claim = await Order.updateOne({ _id: order._id, stockDeducted: { $ne: true } }, { $set: { stockDeducted: true } });
  if (claim.modifiedCount !== 1) {
    order.stockDeducted = true;
    return;
  }

  const menuIds = [...new Set(order.items.map((l) => String(l.menuItem)).filter(Boolean))];
  const menuItems = await MenuItem.find({ _id: { $in: menuIds } }).select('ingredients portions');
  const byId = new Map(menuItems.map((m) => [String(m._id), m]));
  const needs = new Map(); // ingredientId -> total amount
  for (const line of order.items) {
    const item = byId.get(String(line.menuItem));
    if (!item) continue;
    const recipe = getLineIngredients(item, line.portion);
    for (const ing of recipe) {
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

module.exports = { upsertCustomer, deductStock, supportsTransactions, getLineIngredients, checkOrderStockIssues };
