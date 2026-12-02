const mongoose = require('mongoose');
const { urlValidator } = require('../utils/url');

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, trim: true },
    image: { type: String, trim: true, default: '', validate: urlValidator('asset', 'Image URL') },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Category', categorySchema);
