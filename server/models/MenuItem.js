const mongoose = require('mongoose');
const { urlValidator } = require('../utils/url');

const menuItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    price: { type: Number, required: true, min: 0 },
    // Optional energy value (kcal) for a standard serving. Used when the item has no portions.
    calories: { type: Number, min: 0, default: null },
    image: { type: String, trim: true, validate: urlValidator('asset', 'Image URL') }, // URL (file upload can be added later)
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    portions: [
      {
        label: { type: String, required: true, trim: true },
        price: { type: Number, required: true, min: 0 },
        calories: { type: Number, min: 0, default: null }, // optional kcal for this portion
        ingredients: [
          {
            ingredient: { type: mongoose.Schema.Types.ObjectId, ref: 'Ingredient', required: true },
            quantity: { type: Number, required: true, min: 0 },
            _id: false,
          },
        ],
        _id: false,
      },
    ],
    addons: [
      {
        group: { type: String, default: 'Add-ons', trim: true },
        name: { type: String, required: true, trim: true },
        price: { type: Number, default: 0, min: 0 },
        _id: false,
      },
    ],
    ingredients: [{ ingredient: { type: mongoose.Schema.Types.ObjectId, ref: 'Ingredient', required: true }, quantity: { type: Number, required: true, min: 0 }, _id: false }],
    isAvailable: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('MenuItem', menuItemSchema);

