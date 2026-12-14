const mongoose = require('mongoose');

/**
 * Advertisement banner shown in the auto-sliding strip on the rider home and driver dashboard.
 * The image is stored in the document (admin uploads are resized to ~1200 px, well under 1 MB).
 */
const adBannerSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 80, default: '' }, // for the admin list / screen readers
    link: { type: String, trim: true, maxlength: 500, default: '' }, // opened in the phone's browser on tap
    image: { type: Buffer, required: true, select: false },
    mime: { type: String, required: true },
    audience: { type: String, enum: ['all', 'rider', 'driver'], default: 'all' }, // who sees it
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    startsAt: { type: Date, default: null }, // optional: show only from this date
    endsAt: { type: Date, default: null }, // optional: stop showing after this date
    clicks: { type: Number, default: 0 },
  },
  { timestamps: true }
);

adBannerSchema.index({ isActive: 1, sortOrder: 1 });

module.exports = mongoose.model('AdBanner', adBannerSchema);
