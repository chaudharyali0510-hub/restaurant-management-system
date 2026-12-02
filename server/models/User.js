const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const ROLES = ['admin', 'manager', 'cashier', 'waiter', 'kitchen', 'rider', 'customer'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 8, maxlength: 72, select: false },
    role: { type: String, enum: ROLES, required: true },
    phone: { type: String, trim: true },
    position: { type: String, trim: true },
    hireDate: { type: Date },
    notes: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    isAvailable: { type: Boolean, default: true },
    unavailabilityReason: { type: String, trim: true, default: '' },
    unavailableSince: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (!this.isNew && (this.isModified('password') || this.isModified('role') || (this.isModified('isActive') && !this.isActive))) {
    this.tokenVersion = (this.tokenVersion || 0) + 1;
  }
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.matches = function (plain) {
  return bcrypt.compare(plain, this.password);
};

userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.tokenVersion;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
module.exports.ROLES = ROLES;
