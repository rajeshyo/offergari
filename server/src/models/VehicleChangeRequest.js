const mongoose = require('mongoose');
const { VEHICLE_TYPES } = require('../utils/pricing');

/**
 * A driver asks to switch vehicle (type and/or number). Registration details are
 * read-only in the app, so the change only happens when an admin approves it.
 */
const vehicleChangeRequestSchema = new mongoose.Schema(
  {
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    fromType: { type: String, enum: VEHICLE_TYPES },
    fromNumber: String,
    vehicleType: { type: String, enum: VEHICLE_TYPES, required: true },
    vehicleNumber: { type: String, required: true, trim: true, uppercase: true },
    reason: { type: String, trim: true, maxlength: 200, default: '' },
    rcImage: { type: Buffer, select: false },
    rcMime: { type: String, default: 'image/jpeg' },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING', index: true },
    note: { type: String, default: '' },
    reviewedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('VehicleChangeRequest', vehicleChangeRequestSchema);
