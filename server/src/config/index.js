/**
 * Central runtime configuration, read once from environment variables.
 */
require('dotenv').config({ quiet: true });

const num = (v, d) => (v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));

module.exports = {
  port: num(process.env.PORT, 4000),
  env: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/offergadi',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),

  dispatchRadiusKm: num(process.env.DISPATCH_RADIUS_KM, 3),
  // A request searches for up to 5 min in waves (see services/dispatch.js). A wave with no driver is skipped at once.
  searchWindowSec: num(process.env.SEARCH_TOTAL_SECONDS, 300),
  searchWaves: [
    { km: 0.5, fromSec: 0 }, // closest drivers first: pickup in 1-2 min
    { km: 1.2, fromSec: 12, fuelBonus: 10 }, // + Rs 10 pickup fuel bonus added to the rider's offer
    { km: 2.5, fromSec: 25 },
    { km: 3, fromSec: 60 },
  ],
  // The rider's favourite driver (joined through the driver's QR) sees the request alone first.
  favoriteFirstSec: num(process.env.FAVORITE_FIRST_SECONDS, 10),
  // A trip this long (or any outstation trip) is a gold "long trip" alert for drivers.
  longTripKm: 8,
  // Public website (driver QR / booking links)
  publicUrl: (process.env.PUBLIC_URL || 'https://offergari.onrender.com').replace(/\/+$/, ''),
  // "Counter with my rate" may ask at most this much above the rider's offer.
  myRateMaxAbove: 100,
  // A driver's counter offer waits up to 1 min for the rider.
  counterBidSec: num(process.env.COUNTER_OFFER_SECONDS, 60),
  // A driver who let a request time out sees it again after this long.
  realertSec: num(process.env.REALERT_SECONDS, 60),
  driverAlertSec: num(process.env.DRIVER_ALERT_SECONDS, 25),
  lateCancelMinutes: num(process.env.LATE_CANCEL_MINUTES, 5),
  lateCancelPenalty: num(process.env.LATE_CANCEL_PENALTY, 30),
  // Driver waiting at pickup: first WAIT_FREE_MINUTES free, then WAIT_FEE_PER_MINUTE (₹) up to
  // WAIT_MAX_MINUTES; after that the driver may cancel as "passenger didn't come" (no-show fee = lateCancelPenalty).
  waitFreeMinutes: num(process.env.WAIT_FREE_MINUTES_V2, 5),
  waitFeePerMinute: num(process.env.WAIT_FEE_PER_MINUTE, 2),
  waitMaxMinutes: num(process.env.WAIT_MAX_MINUTES, 15),
  maxStops: 2, // stops in between pickup and drop
  // Free trial for new drivers: 15 days at most (a higher FREE_TRIAL_DAYS on the host is ignored).
  freeTrialDays: Math.min(num(process.env.FREE_TRIAL_DAYS, 15), 15),

  companyUpiId: process.env.COMPANY_UPI_ID || 'offergadi@upi',
  companyUpiName: process.env.COMPANY_UPI_NAME || 'OfferGari',
  supportWhatsApp: process.env.SUPPORT_WHATSAPP || '919999999999',

  /** Driver subscription passes (paid by UPI, approved by admin). */
  passPlans: {
    DAY: { price: 35, days: 1, label: '1 Day Pass' },
    WEEK: { price: 199, days: 7, label: '7 Day Pass' },
  },
};
