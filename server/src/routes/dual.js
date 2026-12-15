/** Dual mode (rider who also drives part-time): apply, upload documents, switch mode. */
const express = require('express');
const { DriverDocument } = require('../models');
const { requireAuth } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const verification = require('../services/verification');
const dual = require('../services/dualMode');

const router = express.Router();
router.use(requireAuth);
router.use((req, _res, next) => {
  if (!['RIDER', 'DRIVER'].includes(req.user.role)) throw new HttpError(403, 'Riders and drivers only');
  next();
});

/** GET /api/dual/status */
router.get('/status', async (req, res) => res.json(await dual.status(req.user)));

/** POST /api/dual/apply  { vehicleType, vehicleNumber, upiId, helmet } */
router.post('/apply', async (req, res) => res.json(await dual.apply(req.user, req.body || {})));

/** POST /api/dual/documents  { type, image } — same as /api/drivers/documents, for a part-timer in rider mode */
router.post('/documents', async (req, res) => {
  if (!req.user.partTime) throw new HttpError(403, 'Apply to drive part-time first', 'NOT_PART_TIME');
  const { type, image } = req.body || {};
  if (!verification.requiredFor(req.user).includes(type)) throw new HttpError(400, 'This document is not needed');
  res.status(201).json(await verification.uploadDocument(req.user, type, image));
});

/** GET /api/dual/documents — same shape as GET /api/drivers/documents */
router.get('/documents', async (req, res) => {
  const s = await dual.status(req.user);
  res.json({ status: s.status, note: s.note, required: s.required, documents: s.documents });
});

/** GET /api/dual/documents/:type/image */
router.get('/documents/:type/image', async (req, res) => {
  const doc = await DriverDocument.findOne({ driverId: req.user._id, type: req.params.type }).select('+image');
  if (!doc) throw new HttpError(404, 'Not uploaded');
  res.set('Cache-Control', 'private, no-store').type(doc.mime).send(doc.image);
});

/** POST /api/dual/switch  { to: 'DRIVER' | 'RIDER' } */
router.post('/switch', async (req, res) => {
  const user = await dual.switchMode(req.user, req.body?.to);
  res.json({ user: user.toPublic() });
});

module.exports = router;
