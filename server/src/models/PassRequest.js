const mongoose = require('mongoose');

/**
 * Driver subscription-pass recharge. The driver pays the company UPI ID
 * directly, submits the UPI transaction reference (UTR), and an admin approves.
 */
const passRequestSchema = new mongoose.Schema(
  {
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plan: { type: String, enum: ['DAY', 'WEEK'], required: true },
    amount: { type: Number, required: true },
    utr: { type: String, required: true, trim: true, unique: true },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING', index: true },
    reviewedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('PassRequest', passRequestSchema);
