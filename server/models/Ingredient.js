const mongoose = require('mongoose');
const { urlValidator } = require('../utils/url');

const ingredientSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    unit: { type: String, default: 'unit', trim: true },
    quantity: { type: Number, default: 0, min: 0 },
    reorderThreshold: { type: Number, default: 0, min: 0 },
    costPerUnit: { type: Number, default: null, min: 0 },
    image: { type: String, trim: true, default: '', validate: urlValidator('asset', 'Image URL') },
    storageLocation: { type: String, trim: true, default: 'Pantry' },
    expiryDate: { type: Date, default: null },
  },
  { timestamps: true, toJSON: { virtuals: true } }
);

ingredientSchema.virtual('isExpired').get(function () {
  return Boolean(this.expiryDate && new Date(this.expiryDate) < new Date());
});

ingredientSchema.virtual('outOfStock').get(function () {
  return this.quantity <= 0;
});

ingredientSchema.virtual('lowStock').get(function () {
  return this.quantity <= this.reorderThreshold;
});

ingredientSchema.virtual('status').get(function () {
  if (this.isExpired) return 'Expired';
  if (this.quantity <= 0) return 'Out of Stock';
  if (this.quantity <= this.reorderThreshold) return 'Low Stock';
  return 'Good';
});

module.exports = mongoose.model('Ingredient', ingredientSchema);
