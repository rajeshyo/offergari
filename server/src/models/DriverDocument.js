const mongoose = require('mongoose');

/** Documents a driver must upload before an admin can approve them. */
const DOC_TYPES = ['DL', 'RC', 'ID', 'VEHICLE'];
const REQUIRED_DOCS = ['DL', 'RC', 'ID'];

/**
 * One uploaded document photo per (driver, type). The image is kept in MongoDB
 * (compressed JPEG from the app, max ~3 MB) so no extra file storage is needed.
 * Images are only ever served to the owning driver and to admins.
 */
const driverDocumentSchema = new mongoose.Schema(
  {
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: DOC_TYPES, required: true },
    image: { type: Buffer, required: true, select: false },
    mime: { type: String, default: 'image/jpeg' },
    size: Number,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
    note: { type: String, default: '' },
    reviewedAt: Date,
  },
  { timestamps: true }
);

driverDocumentSchema.index({ driverId: 1, type: 1 }, { unique: true });

driverDocumentSchema.statics.DOC_TYPES = DOC_TYPES;
driverDocumentSchema.statics.REQUIRED_DOCS = REQUIRED_DOCS;

module.exports = mongoose.model('DriverDocument', driverDocumentSchema);
