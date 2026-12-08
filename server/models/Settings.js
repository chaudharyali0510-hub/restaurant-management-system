const mongoose = require('mongoose');
const { urlValidator } = require('../utils/url');

// Single-document collection: restaurantSettings
const settingsSchema = new mongoose.Schema(
  {
    name: { type: String, default: 'Bazm بزم' },
    tagline: { type: String, default: 'A gathering of heritage flavors & warm hospitality' },
    logo: { type: String, trim: true, validate: urlValidator('asset', 'Logo URL') },
    phone: String,
    email: String,
    address: String,
    mapUrl: { type: String, trim: true, validate: urlValidator('link', 'Map URL') },
    openingHours: { type: String, default: 'Mon-Sun 11:00 - 23:00' },
    services: {
      pickup: { type: Boolean, default: true },
      delivery: { type: Boolean, default: true },
    },
    deliveryFee: { type: Number, default: 0 },
    // Free-text list of areas served for delivery (e.g. "DHA, Gulberg, Model Town"). Shown to customers/chatbot.
    deliveryAreas: { type: String, trim: true, default: '', maxlength: 1000 },
    tax: {
      cash: { type: Number, default: 0, min: 0, max: 100 },
      card: { type: Number, default: 0, min: 0, max: 100 },
    },
  },
  { timestamps: true, collection: 'restaurantSettings' }
);

settingsSchema.statics.get = async function () {
  return (await this.findOne()) || this.create({});
};

module.exports = mongoose.model('Settings', settingsSchema);
