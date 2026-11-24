const mongoose = require('mongoose');

const ingredientSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    unit: { type: String, default: 'unit', trim: true },
    quantity: { type: Number, default: 0, min: 0 },
    reorderThreshold: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, toJSON: { virtuals: true } }
);

ingredientSchema.virtual('lowStock').get(function () {
  return this.quantity <= this.reorderThreshold;
});

module.exports = mongoose.model('Ingredient', ingredientSchema);
