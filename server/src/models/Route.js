const mongoose = require('mongoose');

/** Fixed Toto-sharing route: an ordered list of landmarks. */
const routeSchema = new mongoose.Schema(
  {
    routeName: { type: String, required: true, trim: true, unique: true },
    bnRouteName: { type: String, trim: true, default: '' },
    orderedLandmarks: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Landmark' }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Route', routeSchema);
