const mongoose = require('mongoose');

/**
 * A rider or driver suggests a place that is not in the landmark list.
 * Requests for (almost) the same spot are merged and counted as votes,
 * so the admin sees the most-wanted places first. Approving creates a Landmark.
 */
const placeRequestSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    bnName: { type: String, trim: true, maxlength: 80, default: '' },
    zone: { type: String, trim: true, maxlength: 60, default: '' },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    note: { type: String, trim: true, maxlength: 200, default: '' },
    requestedBy: [
      {
        _id: false,
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        role: String,
        at: { type: Date, default: Date.now },
      },
    ],
    votes: { type: Number, default: 1 },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING', index: true },
    landmarkId: { type: mongoose.Schema.Types.ObjectId, ref: 'Landmark', default: null },
    reviewNote: { type: String, default: '' },
    reviewedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('PlaceRequest', placeRequestSchema);
