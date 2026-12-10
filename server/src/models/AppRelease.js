const mongoose = require('mongoose');

/**
 * An Android APK uploaded by the admin. The file itself lives in the GridFS bucket "apks"
 * (Render's disk is wiped on every deploy). The newest active release is what users download.
 */
const appReleaseSchema = new mongoose.Schema(
  {
    versionName: { type: String, required: true, trim: true, maxlength: 30 },
    versionCode: { type: Number, required: true, min: 1, index: true },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fileName: { type: String, default: 'OfferGari.apk' },
    size: { type: Number, default: 0 },
    downloads: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true, index: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AppRelease', appReleaseSchema);
