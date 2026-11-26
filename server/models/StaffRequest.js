const mongoose = require('mongoose');

const staffRequestSchema = new mongoose.Schema(
  {
    action: { type: String, enum: ['add', 'role', 'deactivate', 'activate', 'delete'], required: true },
    targetUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    payload: {
      name: { type: String, trim: true },
      email: { type: String, lowercase: true, trim: true },
      role: { type: String, enum: ['admin', 'manager', 'cashier', 'waiter', 'kitchen', 'rider'] },
      position: { type: String, trim: true },
      phone: { type: String, trim: true },
    },
    reason: { type: String, trim: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewNote: { type: String, trim: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('StaffRequest', staffRequestSchema);
