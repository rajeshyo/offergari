const mongoose = require('mongoose');

/** A pre-saved pickup/drop point (mall gate, apartment gate, bus stop...). */
const landmarkSchema = new mongoose.Schema(
  {
    zone: { type: String, required: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    bnName: { type: String, trim: true, default: '' },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    isPopular: { type: Boolean, default: false, index: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

landmarkSchema.index({ zone: 1, name: 1 }, { unique: true });

// Any change refreshes the in-memory search list (services/landmarkSearch.js).
const refreshSearch = () => require('../services/landmarkSearch').invalidate();
landmarkSchema.post(['save', 'updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'insertMany', 'bulkWrite'], refreshSearch);
landmarkSchema.post('deleteOne', { document: true, query: false }, refreshSearch);

module.exports = mongoose.model('Landmark', landmarkSchema);
