const mongoose = require('mongoose');

/**
 * One small row per finished ride (completed or cancelled). Rides themselves are deleted
 * after the last 20 (see services/rideHistory.js); this ledger stays, so driver earnings
 * reports and the admin "today" figures remain correct. Rows expire after ~13 months.
 */
const tripLogSchema = new mongoose.Schema(
  {
    rideId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
    driverId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    riderId: { type: mongoose.Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ['COMPLETED', 'CANCELLED'], required: true },
    cancelledBy: { type: String, default: null },
    fare: { type: Number, default: 0 },
    paymentMode: { type: String, default: 'CASH' },
    distanceKm: { type: Number, default: 0 },
    vehicleType: String,
    serviceType: String,
    day: { type: String, required: true }, // 'YYYY-MM-DD' in Kolkata time
    at: { type: Date, required: true },
  },
  { versionKey: false }
);

tripLogSchema.index({ day: 1, status: 1 });
tripLogSchema.index({ driverId: 1, status: 1, day: 1 });
tripLogSchema.index({ at: 1 }, { expireAfterSeconds: 400 * 24 * 3600 });

module.exports = mongoose.model('TripLog', tripLogSchema);
