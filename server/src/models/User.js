const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { VEHICLE_TYPES } = require('../utils/pricing');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    phone: {
      type: String,
      required: true,
      unique: true,
      match: [/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'],
    },
    password: { type: String, required: true, minlength: 6, select: false },
    role: { type: String, enum: ['RIDER', 'DRIVER', 'ADMIN'], default: 'RIDER', index: true },
    fcmToken: { type: String, default: '' },
    lang: { type: String, enum: ['en', 'bn'], default: 'en' }, // language of push messages
    termsAcceptedAt: { type: Date, default: null }, // ticked "I agree" at sign-up
    termsVersion: { type: String, default: '' },
    // Only one device may be logged in (riders + drivers): the JWT carries this id.
    activeSessionId: { type: String, default: null, select: false },
    photoUrl: { type: String, default: '' },
    rating: { type: Number, default: 5.0, min: 1, max: 5 },
    ratingCount: { type: Number, default: 0 },
    totalRides: { type: Number, default: 0 },
    isBlocked: { type: Boolean, default: false },

    // Late-cancellation penalty (riders): new bookings are locked while > 0
    pendingPenalty: { type: Number, default: 0 },
    penaltyDriverUpi: { type: String, default: '' },
    penaltyDriverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    penaltyRideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride', default: null },
    penaltyPaidClaimedAt: { type: Date, default: null },

    // ---- Driver-only fields ----
    vehicleType: { type: String, enum: VEHICLE_TYPES },
    vehicleNumber: { type: String, trim: true, uppercase: true },
    upiId: { type: String, trim: true },
    // isVerified is the gate for going online / receiving rides. It is only true once an
    // admin approves the uploaded documents (verificationStatus APPROVED).
    isVerified: { type: Boolean, default: false },
    verificationStatus: {
      type: String,
      enum: ['NOT_SUBMITTED', 'PENDING', 'APPROVED', 'REJECTED'],
      default: 'NOT_SUBMITTED',
    },
    verificationNote: { type: String, default: '' },
    isOnline: { type: Boolean, default: false },
    currentLat: Number,
    currentLng: Number,
    locationUpdatedAt: Date,
    assignedRouteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Route', default: null },
    passExpiryDate: Date, // free trial on signup (FREE_TRIAL_DAYS, default 15), extended by paid passes
    // Approved 4-hour shift passes not started yet: one starts when the driver goes online without a pass.
    shiftPasses: { type: Number, default: 0 },

    // ---- Referrals (riders and drivers; a code works for the same role) ----
    referralCode: { type: String, unique: true, sparse: true, uppercase: true, trim: true },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    // PENDING until the friend qualifies (driver: approved + 3 trips; rider: first trip), then REWARDED
    referralState: { type: String, enum: ['PENDING', 'REWARDED'], default: undefined },
    referralRewardedAt: { type: Date, default: null },
    referralBonusMonths: { type: [String], default: undefined }, // 'YYYY-MM' months a driver got the 7-friend bonus
    // Rider rewards
    cancelWaivers: { type: Number, default: 0 }, // free late-cancellations left
    vipUntil: { type: Date, default: null }, // VIP Rider badge (highlighted on driver screens)

    // ---- Dual mode: a rider who also drives part-time (one account, switches mode) ----
    partTime: { type: Boolean, default: false, index: true },
    partTimeAt: { type: Date, default: null }, // applied to drive
    partTimeTrialAt: { type: Date, default: null }, // free trial given on first approval
    helmetPledge: { type: Boolean, default: false },
    // Rating / trip count of the mode NOT in use (swapped with rating/ratingCount/totalRides on every switch)
    otherStats: {
      type: new mongoose.Schema({ rating: Number, ratingCount: Number, totalRides: Number }, { _id: false }),
      default: undefined,
    },
    // "On my way": only get rides along the way to this place (expires)
    heading: {
      type: new mongoose.Schema({ lat: Number, lng: Number, name: String, until: Date, home: Boolean }, { _id: false }),
      default: undefined,
    },
    // "Going home" place, saved once
    homePlace: {
      type: new mongoose.Schema({ lat: Number, lng: Number, name: String }, { _id: false }),
      default: undefined,
    },
    // Driver's own rate card (two profiles, 1-tap switch). Filled with the admin defaults when first read.
    myRate: {
      type: new mongoose.Schema(
        {
          mode: { type: String, enum: ['SAVER', 'PEAK'], default: 'SAVER' },
          saver: { base: Number, perKm: Number },
          peak: { base: Number, perKm: Number },
          outPerKm: Number, // outstation cabs
          outNight: Number, // night allowance
        },
        { _id: false }
      ),
      default: undefined,
    },
    // Rider: driver whose QR they joined / scanned (gets their requests first)
    favoriteDriverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    // Browser (website) push subscriptions
    webPushSubs: {
      type: [new mongoose.Schema({ endpoint: String, keys: { p256dh: String, auth: String }, at: Date }, { _id: false })],
      default: undefined,
      select: false,
    },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, isOnline: 1, vehicleType: 1 });

/** Matches full-time drivers and part-timers (in either mode). Use inside $and when the query has its own $or. */
userSchema.statics.DRIVER_Q = () => ({ $or: [{ role: 'DRIVER' }, { partTime: true }] });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.comparePassword = function comparePassword(plain) {
  return bcrypt.compare(plain, this.password);
};

userSchema.methods.hasActivePass = function hasActivePass() {
  return !!this.passExpiryDate && this.passExpiryDate.getTime() > Date.now();
};

/** Safe public shape returned to the owner of the account. */
userSchema.methods.toPublic = function toPublic() {
  const o = this.toObject({ virtuals: false });
  delete o.password;
  delete o.activeSessionId;
  delete o.__v;
  // Drivers verified before document upload existed count as approved.
  if ((o.role === 'DRIVER' || o.partTime) && o.isVerified) o.verificationStatus = 'APPROVED';
  return o;
};

module.exports = mongoose.model('User', userSchema);
