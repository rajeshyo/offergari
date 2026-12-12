const mongoose = require('mongoose');

/** Problem / compliment tags a rider can tick after a trip (all optional). */
const FEEDBACK_TAGS = [
  // problems
  'NO_HELMET',
  'NOT_CLEAN',
  'RUDE',
  'RASH_DRIVING',
  'LATE',
  'EXTRA_MONEY',
  'WRONG_ROUTE',
  'PHONE_WHILE_DRIVING',
  'SMOKING_ALCOHOL',
  'VEHICLE_DIFFERENT',
  // compliments
  'GOOD_DRIVING',
  'POLITE',
  'CLEAN_VEHICLE',
  'ON_TIME',
];
const PROBLEM_TAGS = FEEDBACK_TAGS.slice(0, 10);

/**
 * Rider's rating + feedback about a driver for one ride. Keeps its own copy of the ride and
 * the people involved, so the admin still has the evidence after old rides are cleaned up.
 */
const rideFeedbackSchema = new mongoose.Schema(
  {
    rideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride', required: true, unique: true },
    riderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    rating: { type: Number, min: 1, max: 5 },
    tags: [{ type: String, enum: FEEDBACK_TAGS }],
    comment: { type: String, trim: true, maxlength: 1000, default: '' },
    hasProblem: { type: Boolean, default: false, index: true },
    status: { type: String, enum: ['NEW', 'REVIEWED'], default: 'NEW', index: true },
    adminNote: { type: String, trim: true, maxlength: 500, default: '' },
    reviewedAt: Date,
    // snapshot of the trip and people at the time of the feedback
    ride: {
      pickup: String,
      drop: String,
      vehicleType: String,
      serviceType: String,
      fare: Number,
      paymentMode: String,
      distanceKm: Number,
      startedAt: Date,
      completedAt: Date,
    },
    rider: { name: String, phone: String },
    driver: { name: String, phone: String, vehicleNumber: String },
  },
  { timestamps: true }
);

module.exports = mongoose.model('RideFeedback', rideFeedbackSchema);
module.exports.FEEDBACK_TAGS = FEEDBACK_TAGS;
module.exports.PROBLEM_TAGS = PROBLEM_TAGS;
