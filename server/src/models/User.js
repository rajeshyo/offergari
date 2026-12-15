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
  },
  { timestamps: true }
);

userSchema.index({ role: 1, isOnline: 1, vehicleType: 1 });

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
  if (o.role === 'DRIVER' && o.isVerified) o.verificationStatus = 'APPROVED';
  return o;
};

module.exports = mongoose.model('User', userSchema);
