const mongoose = require('mongoose');
const { VEHICLE_TYPES } = require('../utils/pricing');

/** Snapshot of a landmark at booking time (landmarks may later be edited). */
const landmarkSnapshot = new mongoose.Schema(
  // pin: true = an exact map pin (lat/lng are the pin; name/zone come from the nearest saved place)
  { _id: mongoose.Schema.Types.ObjectId, zone: String, name: String, bnName: String, lat: Number, lng: Number, pin: Boolean },
  { _id: false }
);

/** A GPS fix from the rider's phone. */
const gpsPoint = new mongoose.Schema({ lat: Number, lng: Number, accuracy: Number, at: Date }, { _id: false });

/** Parcel delivery details (serviceType PARCEL). Receiver phone is only shown to the assigned driver. */
const parcelSchema = new mongoose.Schema(
  {
    itemType: { type: String, enum: ['DOCUMENTS', 'FOOD', 'CLOTHES', 'ELECTRONICS', 'MEDICINE', 'OTHER'], default: 'OTHER' },
    description: { type: String, trim: true, maxlength: 120, default: '' },
    receiverName: { type: String, trim: true, maxlength: 60 },
    receiverPhone: { type: String, trim: true },
  },
  { _id: false }
);

/** A driver's response to a ride request (counter bid). */
const bidSchema = new mongoose.Schema(
  {
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true },
    reason: { type: String, enum: ['FAR_PICKUP', 'PEAK_TRAFFIC', 'NIGHT_SURGE', 'DRIVER_RATE'], default: 'DRIVER_RATE' },
    distanceToPickupKm: Number,
    status: { type: String, enum: ['PENDING', 'DECLINED', 'ACCEPTED', 'EXPIRED'], default: 'PENDING' },
    expiresAt: Date,
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ACTIVE_STATUSES = ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'];

const rideSchema = new mongoose.Schema(
  {
    riderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    vehicleType: { type: String, enum: VEHICLE_TYPES, required: true },
    // RIDE = people; PARCEL = item delivery (Bike only).
    serviceType: { type: String, enum: ['RIDE', 'PARCEL'], default: 'RIDE' },
    // OUTSTATION = to another town (cabs only, one way or round trip); see services/outstation.js
    tripType: { type: String, enum: ['CITY', 'OUTSTATION'], default: 'CITY' },
    outstation: {
      type: new mongoose.Schema({ roundTrip: Boolean, returnAt: Date, nights: Number }, { _id: false }),
      default: undefined,
    },
    parcel: { type: parcelSchema, default: null },
    // Scheduled booking: stays SCHEDULED until shortly before this time, then drivers are searched.
    scheduledAt: { type: Date, default: null },
    dispatchedAt: Date,
    // Wave-by-wave search: current wave (index into config.searchWaves) and the pickup fuel bonus added.
    wave: { type: Number, default: 0 },
    fuelBonus: { type: Number, default: 0 },
    // Rider's saved driver, if inside the active wave; never bypasses wave radius or ranking.
    favoriteDriverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    favoriteUntil: { type: Date, default: null },
    pickupLandmark: { type: landmarkSnapshot, required: true },
    dropLandmark: { type: landmarkSnapshot, required: true },
    // Stops in between, in order (city trips, up to config.maxStops)
    viaStops: { type: [landmarkSnapshot], default: undefined },
    landmarkNote: { type: String, trim: true, maxlength: 120, default: '' },
    // Rider's exact GPS at booking (only kept when it is near the chosen pickup landmark),
    // and their live location while waiting for the driver. Shown to the assigned driver.
    pickupGps: { type: gpsPoint, default: null },
    riderLive: { type: gpsPoint, default: null },
    distanceKm: Number,
    recommendedFare: Number,
    offeredFare: Number,
    standardMeterFare: Number,
    memberPromoFare: Number,
    promoCode: { type: String, default: '' },
    promoPercent: { type: Number, default: null },
    promoExpiresAt: { type: Date, default: null },
    finalAgreedFare: Number,
    paymentMode: { type: String, enum: ['CASH', 'UPI'], default: 'CASH' },
    // Never sent to drivers: only the rider sees it (see services/rideService).
    startPin: { type: Number, select: false },
    status: {
      type: String,
      enum: ['SCHEDULED', 'BIDDING', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
      default: 'BIDDING',
      index: true,
    },
    isNightSurge: { type: Boolean, default: false },

    bids: [bidSchema],
    notifiedDriverIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    declinedByDriverIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    searchExpiresAt: Date,

    acceptedAt: Date,
    arrivedAt: Date,
    startedAt: Date,
    completedAt: Date,
    cancelledAt: Date,
    cancelledBy: { type: String, enum: ['RIDER', 'DRIVER', 'SYSTEM', 'ADMIN', null], default: null },
    cancelReason: { type: String, default: '' },
    penaltyApplied: { type: Boolean, default: false },
    noShow: { type: Boolean, default: false }, // driver waited the full time and the rider never came
    // Waiting at pickup, charged when the trip starts (already included in finalAgreedFare)
    waitingMinutes: { type: Number, default: 0 },
    waitingFee: { type: Number, default: 0 },

    riderRating: { type: Number, min: 1, max: 5 }, // rider's rating of the driver
  },
  { timestamps: true }
);

rideSchema.index({ status: 1, searchExpiresAt: 1 });
rideSchema.index({ driverId: 1, status: 1 });
rideSchema.index({ status: 1, scheduledAt: 1 });

rideSchema.statics.ACTIVE_STATUSES = ACTIVE_STATUSES;

module.exports = mongoose.model('Ride', rideSchema);
