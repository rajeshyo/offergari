const mongoose = require('mongoose');

/** Feedback / support request from a rider or driver; an admin reviews it and may act (e.g. block a fraud account). */
const CATEGORIES = ['APP_PROBLEM', 'PAYMENT', 'FARE', 'DRIVER_BEHAVIOUR', 'RIDER_BEHAVIOUR', 'FRAUD', 'SAFETY', 'SUGGESTION', 'OTHER'];

const supportTicketSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, enum: ['RIDER', 'DRIVER'], required: true },
    category: { type: String, enum: CATEGORIES, default: 'OTHER' },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    rideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride', default: null },
    // The other person on that ride (the one being reported, if any)
    againstUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['OPEN', 'RESOLVED', 'REJECTED'], default: 'OPEN', index: true },
    adminNote: { type: String, trim: true, maxlength: 500, default: '' },
    action: { type: String, enum: ['NONE', 'BLOCKED_REPORTED', 'BLOCKED_REPORTER'], default: 'NONE' },
    resolvedAt: Date,
  },
  { timestamps: true }
);

supportTicketSchema.statics.CATEGORIES = CATEGORIES;

module.exports = mongoose.model('SupportTicket', supportTicketSchema);
