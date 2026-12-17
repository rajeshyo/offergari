const mongoose = require('mongoose');

/**
 * Partner coupon (a local shop / restaurant / clinic pays for the discount).
 * Riders unlock it by referring friends, by completing rides, or it is open to everyone (FREE).
 * The code is only shown to riders who unlocked it.
 */
const couponSchema = new mongoose.Schema(
  {
    partner: { type: String, required: true, trim: true, maxlength: 60 },
    title: { type: String, required: true, trim: true, maxlength: 80 }, // e.g. "10% off your bill"
    details: { type: String, trim: true, maxlength: 300, default: '' }, // where / how to use
    code: { type: String, required: true, trim: true, maxlength: 30 },
    unlockType: { type: String, enum: ['REFERRALS', 'RIDES', 'FREE'], default: 'RIDES' },
    unlockCount: { type: Number, default: 1, min: 0, max: 1000 },
    // RIDES only: a new voucher every unlockCount rides (5-ride streak), each used once at the shop
    repeat: { type: Boolean, default: false },
    validUntil: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Coupon', couponSchema);
