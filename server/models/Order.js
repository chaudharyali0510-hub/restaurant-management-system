const mongoose = require('mongoose');

const STATUSES = ['pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'];

const orderSchema = new mongoose.Schema(
  {
    reference: { type: String, unique: true, index: true },
    source: { type: String, enum: ['website', 'pos', 'whatsapp'], default: 'website' },
    whatsappChatId: { type: String, trim: true },
    whatsappSession: { type: String, trim: true },
    orderType: { type: String, enum: ['pickup', 'delivery', 'dine-in', 'takeaway'], required: true },
    customer: {
      name: { type: String, trim: true, required: function () { return this.source === 'website'; } },
      phone: { type: String, trim: true, required: function () { return this.source === 'website'; } },
      address: { type: String, trim: true },
    },
    items: [
      {
        menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
        name: String, // captured at order time
        portion: { type: String, trim: true },
        addons: [{ type: String, trim: true }],
        price: Number, // captured unit price (portion + addons) at order time
        quantity: { type: Number, required: true, min: 1 },
      },
    ],
    notes: { type: String, trim: true },
    table: { type: mongoose.Schema.Types.ObjectId, ref: 'Table' },
    waiter: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    deliveryStatus: { type: String, enum: ['unassigned', 'assigned', 'picked_up', 'delivered'], default: 'unassigned' },
    assignedAt: { type: Date, default: null },
    stockDeducted: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    subtotal: Number,
    discount: { type: Number, default: 0, min: 0 },
    discountReason: { type: String, trim: true, default: '' },
    deliveryFee: { type: Number, default: 0 },
    taxRate: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    total: Number,
    status: { type: String, enum: STATUSES, default: 'pending' },
    payment: {
      method: { type: String, enum: ['cash', 'card', 'unpaid'], default: 'unpaid' },
      status: { type: String, enum: ['unpaid', 'paid'], default: 'unpaid' },
    },
    feedbackToken: { type: String, unique: true, sparse: true, index: true },
    feedbackExpiresAt: { type: Date },
    feedbackSubmitted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
module.exports.STATUSES = STATUSES;



