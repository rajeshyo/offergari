const mongoose = require('mongoose');

/** One use of a repeating ("every N rides") partner voucher by a rider. */
const couponUseSchema = new mongoose.Schema(
  {
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', required: true, index: true },
    riderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CouponUse', couponUseSchema);
