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
  searchWindowSec: num(process.env.SEARCH_WINDOW_SECONDS, 90),
  counterBidSec: num(process.env.COUNTER_BID_SECONDS, 20),
  driverAlertSec: num(process.env.DRIVER_ALERT_SECONDS, 25),
  lateCancelMinutes: num(process.env.LATE_CANCEL_MINUTES, 5),
  lateCancelPenalty: num(process.env.LATE_CANCEL_PENALTY, 30),
  // Driver waiting at pickup: first WAIT_FREE_MINUTES free, then WAIT_FEE_PER_MINUTE (₹) up to
  // WAIT_MAX_MINUTES; after that the driver may cancel as "passenger didn't come" (no-show fee = lateCancelPenalty).
  waitFreeMinutes: num(process.env.WAIT_FREE_MINUTES, 2),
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
