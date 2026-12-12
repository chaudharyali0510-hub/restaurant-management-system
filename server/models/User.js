const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const ROLES = ['admin', 'manager', 'cashier', 'waiter', 'kitchen', 'rider', 'customer'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: {
      type: String,
      required: function () {
        return this.authProvider !== 'google';
      },
      minlength: 8,
      maxlength: 72,
      select: false,
    },
    authProvider: { type: String, enum: ['local', 'google'], default: 'local' },
    googleId: { type: String, unique: true, sparse: true, trim: true },
    role: { type: String, enum: ROLES, required: true },
    phone: { type: String, trim: true },
    savedAddresses: [
      {
        label: { type: String, trim: true, default: 'Home', maxlength: 40 },
        address: { type: String, required: true, trim: true, maxlength: 300 },
        phone: { type: String, trim: true, maxlength: 25 },
        isDefault: { type: Boolean, default: false },
      },
    ],
    position: { type: String, trim: true },
    hireDate: { type: Date },
    notes: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    isEmailVerified: { type: Boolean, default: true },
    deactivatedAt: { type: Date, default: null },
    isAvailable: { type: Boolean, default: true },
    unavailabilityReason: { type: String, trim: true, default: '' },
    unavailableSince: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    emailOtpHash: { type: String, select: false, default: null },
    emailOtpExpiresAt: { type: Date, select: false, default: null },
    resetCodeHash: { type: String, select: false, default: null },
    resetCodeExpiresAt: { type: Date, select: false, default: null },
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (!this.isNew && (this.isModified('password') || this.isModified('role') || (this.isModified('isActive') && !this.isActive))) {
    this.tokenVersion = (this.tokenVersion || 0) + 1;
  }
  if (this.isModified('password') && this.password) this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.matches = function (plain) {
  if (!this.password || typeof plain !== 'string') return Promise.resolve(false);
  return bcrypt.compare(plain, this.password);
};

userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.tokenVersion;
    delete ret.emailOtpHash;
    delete ret.emailOtpExpiresAt;
    delete ret.resetCodeHash;
    delete ret.resetCodeExpiresAt;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
module.exports.ROLES = ROLES;
