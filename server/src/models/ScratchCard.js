const mongoose = require('mongoose');

const scratchCardSchema = new mongoose.Schema(
  {
    riderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride', required: true, unique: true },
    code: { type: String, required: true, unique: true },
    percent: { type: Number, required: true, min: 20, max: 30 },
    status: { type: String, enum: ['READY', 'REVEALED', 'USED'], default: 'READY', index: true },
    revealedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },
    usedAt: { type: Date, default: null },
    usedRideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ScratchCard', scratchCardSchema);
