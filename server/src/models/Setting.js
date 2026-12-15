const mongoose = require('mongoose');

/**
 * Admin-editable app settings (one document, key "app").
 * Empty values fall back to the .env defaults in src/config.
 */
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    companyUpiId: { type: String, trim: true, default: '' },
    companyUpiName: { type: String, trim: true, default: '' },
    supportWhatsApp: { type: String, trim: true, default: '' },
    landmarkImport: { type: String, default: '' }, // hash of the bundled landmark lists last imported (key "landmark-import")
    bannerSeed: { type: String, default: '' }, // version of the bundled demo banners already added (key "banner-seed")
    pricing: { type: mongoose.Schema.Types.Mixed }, // admin prices (key "pricing"), see services/pricingConfig.js
    webPush: { type: mongoose.Schema.Types.Mixed }, // generated VAPID keys (key "web-push"), see services/webPush.js
    trialCap: { type: String, default: '' }, // one-time 15-day free-trial cut done (key "trial-cap-15")
  },
  { timestamps: true }
);

module.exports = mongoose.model('Setting', settingSchema);
