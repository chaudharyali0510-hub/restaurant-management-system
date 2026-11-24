const Customer = require('../models/Customer');
const Ingredient = require('../models/Ingredient');
const MenuItem = require('../models/MenuItem');

// Keep a customer record per phone number (name updated to the latest seen).
async function upsertCustomer(customer) {
  if (!customer || !customer.phone) return;
  const phone = customer.phone.trim();
  await Customer.updateOne({ phone }, { $set: { ...(customer.name && { name: customer.name }) }, $setOnInsert: { phone } }, { upsert: true });
}

// Deduct ingredient stock for an order once (when preparation starts). Never goes below zero.
async function deductStock(order) {
  if (order.stockDeducted) return;
  for (const line of order.items) {
    const item = await MenuItem.findById(line.menuItem);
    if (!item) continue;
    for (const ing of item.ingredients || []) {
      const amount = ing.quantity * line.quantity;
      const doc = await Ingredient.findById(ing.ingredient);
      if (doc) {
        doc.quantity = Math.max(0, doc.quantity - amount);
        await doc.save();
      }
    }
  }
  order.stockDeducted = true;
  await order.save();
}

module.exports = { upsertCustomer, deductStock };

